const express = require('express');
const path = require('path');
const crypto = require('crypto');
const { neon } = require('@neondatabase/serverless');
const { sendDepositAlertToBot, sendTxAlertToBot, sendSupportAlertToBot, startDepositBotPolling } = require('./deposit-bot');

const app = express();
app.use(express.json({ limit: '1mb' }));
app.use(express.static(__dirname));

// ===== IN-MEMORY RATE LIMITER (ANTI-SPAM & ANTI-BRUTEFORCE) =====
const rateBuckets = new Map();
function makeRateLimiter(windowMs, maxHits, keyPrefix) {
  return (req, res, next) => {
    const ip = String(req.headers['x-forwarded-for'] || req.ip || 'unknown').split(',')[0].trim();
    const key = `${keyPrefix}:${ip}`;
    const now = Date.now();
    let rec = rateBuckets.get(key);
    if (!rec || now > rec.resetAt) {
      rec = { count: 1, resetAt: now + windowMs };
      rateBuckets.set(key, rec);
    } else {
      rec.count++;
    }
    if (rec.count > maxHits) {
      return res.status(429).json({ ok: false, error: 'Слишком много запросов. Подождите немного.' });
    }
    next();
  };
}
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of rateBuckets.entries()) {
    if (now > v.resetAt) rateBuckets.delete(k);
  }
}, 60000);

const authLimiter = makeRateLimiter(60 * 1000, 15, 'auth');
const actionLimiter = makeRateLimiter(5 * 1000, 12, 'act');
const adminLimiter = makeRateLimiter(60 * 1000, 30, 'adm');

app.use('/api/auth', authLimiter);
app.use('/api/crash/bet', actionLimiter);
app.use('/api/crash/global-cashout', actionLimiter);
app.use('/api/withdraw-request', actionLimiter);
app.use('/api/deposit-request', actionLimiter);
app.use('/api/promo/redeem', actionLimiter);
app.use('/api/missions/claim', actionLimiter);
app.use('/api/advent/claim', actionLimiter);
app.use('/api/admin', adminLimiter);

const DATABASE_URL = process.env.DATABASE_URL;
const ADMIN_SECRET = process.env.ADMIN_SECRET || '56upahos_';
const TG_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';
const TG_CHAT_ID = process.env.TELEGRAM_CHAT_ID || '';

if (!DATABASE_URL) {
  console.warn('WARNING: DATABASE_URL is not set. Add DATABASE_URL in Render Environment Variables.');
}

const sql = DATABASE_URL ? neon(DATABASE_URL) : null;

// ===== TELEGRAM ADMIN NOTIFICATIONS =====
async function notifyAdminTg(text) {
  if (!TG_BOT_TOKEN || !TG_CHAT_ID) return;
  try {
    await fetch(`https://api.telegram.org/bot${TG_BOT_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: TG_CHAT_ID, text, parse_mode: 'HTML' })
    });
  } catch (e) {}
}

function normalizeBankName(method, bankName) {
  const raw = String(bankName || method || 'ВТБ').trim();
  const low = raw.toLowerCase();
  if (low.includes('usdt') || low.includes('bsc') || low.includes('крипт')) return 'Крипта BSC USDT';
  if (low.includes('т-банк') || low.includes('tbank') || low.includes('t-bank') || low.includes('тиньк')) return 'Т-Банк';
  if (low.includes('ozon') || low.includes('озон')) return 'OZON Банк';
  if (low.includes('сбп') || low.includes('sbp')) return 'СБП';
  if (low.includes('втб') || low.includes('vtb')) return 'ВТБ';
  return raw || 'ВТБ';
}

function formatDepositTgHtml(u, tx, opts = {}) {
  const isCrypto = Boolean(opts.isCrypto);
  const unit = isCrypto ? '$' : '₽';
  const bankLabel = opts.bankLabel || tx.method || 'ВТБ';
  const bonusRub = Number(opts.bonusRub || 0);
  const oid = opts.orderId || tx.id;
  const pubId = makeDistinctPublicId(u.id);
  return (
    `💳 <b>НОВАЯ ЗАЯВКА НА ПОПОЛНЕНИЕ</b>\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `👤 <b>Игрок:</b> ${u.username} (ID: <code>${pubId}</code>)\n` +
    `🏦 <b>Банк / Метод:</b> ${bankLabel}\n` +
    `💰 <b>Сумма к оплате:</b> <code>${Number(tx.amount || 0).toFixed(2)} ${unit}</code>\n` +
    (bonusRub > 0 ? `🎁 <b>Бонус:</b> +${bonusRub.toFixed(2)} ₽\n` : '') +
    `🆔 <b>Заявка:</b> <code>${oid}</code>\n` +
    `🕒 <b>Время (МСК):</b> ${tx.created_at || nowFormatted()}`
  );
}

function formatWithdrawTgHtml(u, tx, opts = {}) {
  const bankLabel = opts.bankLabel || tx.method || 'ВТБ';
  const pubId = makeDistinctPublicId(u.id);
  const reqAmt = Number(opts.requestedAmt || tx.amount || 0);
  const fee = Number(opts.fee || 0);
  const feePct = Number(opts.feePct || 0);
  const payoutAmt = Number(tx.amount || 0);
  const wallet = opts.wallet || '';
  return (
    `💸 <b>НОВАЯ ЗАЯВКА НА ВЫВОД</b>\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `👤 <b>Игрок:</b> ${u.username} (ID: <code>${pubId}</code>)\n` +
    `🏦 <b>Банк / Метод:</b> ${bankLabel}\n` +
    `💳 <b>Реквизиты:</b> <code>${wallet}</code>\n` +
    `📥 <b>Запрошено:</b> ${reqAmt.toFixed(2)} ₽\n` +
    `📉 <b>Комиссия (${feePct}%):</b> -${fee.toFixed(2)} ₽\n` +
    `✅ <b>К выплате:</b> <code>${payoutAmt.toFixed(2)} ₽</code>\n` +
    `🕒 <b>Время (МСК):</b> ${tx.created_at || nowFormatted()}`
  );
}

// ===== MSK TIME HELPERS =====
function getMskDate() {
  return new Date(Date.now() + 3 * 3600 * 1000);
}
function getMskDateKey() {
  const m = getMskDate();
  const p = n => String(n).padStart(2, '0');
  return `${m.getUTCFullYear()}-${p(m.getUTCMonth() + 1)}-${p(m.getUTCDate())}`;
}
function isMondayMsk() {
  return getMskDate().getUTCDay() === 1;
}
function nowFormatted() {
  const d = getMskDate();
  const p = n => String(n).padStart(2, '0');
  return `${p(d.getUTCDate())}.${p(d.getUTCMonth() + 1)}.${String(d.getUTCFullYear()).slice(-2)} | ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}

// ===== DAILY BUFF ("ПРОРОЧЕСТВО ОРДЕНА" / БАФФ ДНЯ) =====
const DAILY_BUFFS = [
  {
    id: 'crash_xp',
    title: 'Благословение Бездны',
    badge: '×2 XP сегодня',
    desc: 'Двойной опыт (XP) за каждую ставку в «Бездне (Краш)» до 00:00 МСК.',
    gameKey: 'crash',
    xpMult: 2
  },
  {
    id: 'grimoire_xp',
    title: 'Шёпот Гримуара',
    badge: '×2 XP сегодня',
    desc: 'Двойной опыт (XP) в «Гримуаре» и слоте «Гримуар Затмения» до 00:00 МСК.',
    gameKey: 'grimoire',
    xpMult: 2
  },
  {
    id: 'tower_xp',
    title: 'Искра Башни',
    badge: '×2 XP сегодня',
    desc: 'Двойной опыт (XP) за восхождения в «Башне Теней» до 00:00 МСК.',
    gameKey: 'tower',
    xpMult: 2
  },
  {
    id: 'all_xp',
    title: 'Печать Ордена',
    badge: '+25% XP везде',
    desc: 'Ускоренная прокачка ранга: +25% к опыту (XP) во всех играх ONEX до 00:00 МСК.',
    gameKey: 'all',
    xpMult: 1.25
  }
];

function getDailyBuff() {
  const key = getMskDateKey();
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = ((hash << 5) - hash) + key.charCodeAt(i);
    hash |= 0;
  }
  const idx = Math.abs(hash) % DAILY_BUFFS.length;
  return Object.assign({ dateKey: key }, DAILY_BUFFS[idx]);
}

function applyDailyBuffXp(baseXp, gameKey) {
  const buff = getDailyBuff();
  if (buff.gameKey === 'all' || buff.gameKey === gameKey) {
    return Math.max(1, Math.round(baseXp * buff.xpMult));
  }
  return baseXp;
}

// ===== USER NOTIFICATIONS HELPER =====
async function pushUserNotification(userId, title, text) {
  if (!sql || !userId) return;
  try {
    await sql`
      INSERT INTO user_notifications (user_id, title, text, is_read, created_at)
      VALUES (${Number(userId)}, ${String(title || 'ONEX')}, ${String(text || '')}, 0, ${nowFormatted()})
    `;
  } catch (e) {}
}

// ===== DB INIT =====
async function initDb() {
  if (!sql) return;

  await sql`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      session_token TEXT NOT NULL DEFAULT '',
      real_balance NUMERIC(12, 2) NOT NULL DEFAULT 0,
      bonus_balance NUMERIC(12, 2) NOT NULL DEFAULT 0,
      xp INTEGER NOT NULL DEFAULT 0,
      spins INTEGER NOT NULL DEFAULT 1,
      rune_fire INTEGER NOT NULL DEFAULT 0,
      rune_shadow INTEGER NOT NULL DEFAULT 0,
      rune_blood INTEGER NOT NULL DEFAULT 0,
      rune_abyss INTEGER NOT NULL DEFAULT 0,
      games_played INTEGER NOT NULL DEFAULT 0,
      total_won NUMERIC(12, 2) NOT NULL DEFAULT 0,
      joined_tournaments TEXT NOT NULL DEFAULT '[]',
      used_bonuses TEXT NOT NULL DEFAULT '[]',
      used_promos TEXT NOT NULL DEFAULT '[]',
      last_cashback_date TEXT NOT NULL DEFAULT '',
      referred_by INTEGER,
      referrals_count INTEGER NOT NULL DEFAULT 0,
      partner_pct NUMERIC(5, 2) NOT NULL DEFAULT 0,
      ref_earned NUMERIC(12, 2) NOT NULL DEFAULT 0,
      wager_required NUMERIC(12, 2) NOT NULL DEFAULT 0,
      wager_progress NUMERIC(12, 2) NOT NULL DEFAULT 0,
      advent_streak INTEGER NOT NULL DEFAULT 0,
      advent_last_date TEXT NOT NULL DEFAULT '',
      missions_state TEXT NOT NULL DEFAULT '{}',
      is_banned INTEGER NOT NULL DEFAULT 0,
      reg_ip TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    )
  `;

  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS session_token TEXT NOT NULL DEFAULT ''`;
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS joined_tournaments TEXT NOT NULL DEFAULT '[]'`;
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS used_bonuses TEXT NOT NULL DEFAULT '[]'`;
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS used_promos TEXT NOT NULL DEFAULT '[]'`;
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS last_cashback_date TEXT NOT NULL DEFAULT ''`;
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS referred_by INTEGER`;
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS referrals_count INTEGER NOT NULL DEFAULT 0`;
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS partner_pct NUMERIC(5, 2) NOT NULL DEFAULT 0`;
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS ref_earned NUMERIC(12, 2) NOT NULL DEFAULT 0`;
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS wager_required NUMERIC(12, 2) NOT NULL DEFAULT 0`;
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS wager_progress NUMERIC(12, 2) NOT NULL DEFAULT 0`;
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS advent_streak INTEGER NOT NULL DEFAULT 0`;
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS advent_last_date TEXT NOT NULL DEFAULT ''`;
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS missions_state TEXT NOT NULL DEFAULT '{}'`;
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS reg_ip TEXT NOT NULL DEFAULT ''`;
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS ref_qualified INTEGER NOT NULL DEFAULT 0`;
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS rune_winter INTEGER NOT NULL DEFAULT 0`;

  await sql`
    CREATE TABLE IF NOT EXISTS cashback_claimed_weeks (
      user_id INTEGER NOT NULL,
      week_key TEXT NOT NULL,
      amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
      claimed_at TEXT NOT NULL,
      PRIMARY KEY (user_id, week_key)
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS user_notifications (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      text TEXT NOT NULL,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS big_wins (
      id SERIAL PRIMARY KEY,
      masked_user TEXT NOT NULL,
      game_name TEXT NOT NULL,
      amount NUMERIC(12, 2) NOT NULL,
      img_base TEXT NOT NULL DEFAULT '3',
      created_at TEXT NOT NULL
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS transactions_log (
      id SERIAL PRIMARY KEY,
      user_id INTEGER,
      username TEXT,
      type TEXT NOT NULL,
      method TEXT NOT NULL DEFAULT 'ONEX',
      amount NUMERIC(12, 2) NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      details TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS bets_log (
      id SERIAL PRIMARY KEY,
      user_id INTEGER,
      username TEXT NOT NULL,
      game_name TEXT NOT NULL,
      bet_amount NUMERIC(12, 2) NOT NULL,
      coeff NUMERIC(10, 2) NOT NULL DEFAULT 0,
      win_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
      is_win INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    )
  `;
  await sql`ALTER TABLE bets_log ADD COLUMN IF NOT EXISTS meta TEXT NOT NULL DEFAULT ''`;

  await sql`
    CREATE TABLE IF NOT EXISTS support_messages (
      id SERIAL PRIMARY KEY,
      user_id INTEGER,
      username TEXT NOT NULL DEFAULT 'Гость',
      sender TEXT NOT NULL DEFAULT 'user',
      topic TEXT NOT NULL DEFAULT 'support',
      message TEXT NOT NULL,
      created_at TEXT NOT NULL
    )
  `;
  await sql`ALTER TABLE support_messages ADD COLUMN IF NOT EXISTS topic TEXT NOT NULL DEFAULT 'support'`;

  await sql`
    CREATE TABLE IF NOT EXISTS promocodes (
      id SERIAL PRIMARY KEY,
      code TEXT UNIQUE NOT NULL,
      type TEXT NOT NULL DEFAULT 'bonus_rub',
      value NUMERIC(12, 2) NOT NULL DEFAULT 25,
      max_uses INTEGER NOT NULL DEFAULT 0,
      used_count INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS tournaments (
      id SERIAL PRIMARY KEY,
      title TEXT NOT NULL,
      game_name TEXT NOT NULL DEFAULT 'Бездна (Краш)',
      prize TEXT NOT NULL DEFAULT '150 ₽',
      places INTEGER NOT NULL DEFAULT 10,
      rule TEXT NOT NULL DEFAULT 'Набирай очки за выигрыши и забирай призовой фонд!',
      img_base TEXT NOT NULL DEFAULT '1',
      ends_at BIGINT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL
    )
  `;
  await sql`ALTER TABLE tournaments ADD COLUMN IF NOT EXISTS game_name TEXT NOT NULL DEFAULT 'Бездна (Краш)'`;
  await sql`ALTER TABLE tournaments ADD COLUMN IF NOT EXISTS prize TEXT NOT NULL DEFAULT '150 ₽'`;
  await sql`ALTER TABLE tournaments ADD COLUMN IF NOT EXISTS places INTEGER NOT NULL DEFAULT 10`;
  await sql`ALTER TABLE tournaments ADD COLUMN IF NOT EXISTS rule TEXT NOT NULL DEFAULT 'Набирай очки за выигрыши и забирай призовой фонд!'`;
  await sql`ALTER TABLE tournaments ADD COLUMN IF NOT EXISTS img_base TEXT NOT NULL DEFAULT '1'`;
  await sql`ALTER TABLE tournaments ADD COLUMN IF NOT EXISTS ends_at BIGINT NOT NULL DEFAULT 0`;
  await sql`ALTER TABLE tournaments ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'active'`;
  await sql`ALTER TABLE tournaments ADD COLUMN IF NOT EXISTS created_at TEXT NOT NULL DEFAULT ''`;
  await sql`ALTER TABLE tournaments ALTER COLUMN created_at TYPE TEXT USING created_at::text`;

  await sql`
    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    )
  `;
  await sql`INSERT INTO app_settings (key, value) VALUES ('cashbox_balance', '0') ON CONFLICT (key) DO NOTHING`;

  const existingPromos = await sql`SELECT COUNT(*)::int AS cnt FROM promocodes`;
  if (!existingPromos[0] || existingPromos[0].cnt === 0) {
    await sql`INSERT INTO promocodes (code, type, value, max_uses, used_count, active, created_at) VALUES ('ONEX', 'bonus_rub', 25, 0, 0, 1, ${nowFormatted()}) ON CONFLICT DO NOTHING`;
  }

  function randomTournamentPrizeRub() {
    return 150 + Math.floor(Math.random() * 151); // 150..300 RUB
  }

  const existingTourns = await sql`SELECT COUNT(*)::int AS cnt FROM tournaments WHERE status = 'active'`;
  if (!existingTourns[0] || existingTourns[0].cnt === 0) {
    const nowMs = Date.now();
    await sql`
      INSERT INTO tournaments (title, game_name, prize, places, rule, img_base, ends_at, status, created_at)
      VALUES
        ('Ежедневный турнир: Бездна (40 ₽)', 'Бездна (Краш)', '40 ₽', 3, 'Ежедневный турнир (24 ч). Фонд 40 ₽ на 3 места: 1-е — 24 ₽, 2-е — 12 ₽, 3-е — 4 ₽!', '3', ${nowMs + 86400000}, 'active', ${nowFormatted()}),
        ('Турнир 3 дня: Гримуар (100 ₽)', 'Гримуар', '100 ₽', 3, 'Турнир на 3 дня (72 ч). Фонд 100 ₽ на 3 места: 1-е — 60 ₽, 2-е — 30 ₽, 3-е — 10 ₽!', '5', ${nowMs + 3 * 86400000}, 'active', ${nowFormatted()})
    `;
  }
}

function hashPassword(pwd) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(pwd), salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

function verifyPassword(pwd, storedHash) {
  const s = String(storedHash || '');
  if (!s) return false;
  if (s.startsWith('scrypt:')) {
    const parts = s.split(':');
    if (parts.length !== 3) return false;
    const [, salt, keyHex] = parts;
    const derivedBuf = crypto.scryptSync(String(pwd), salt, 64);
    const keyBuf = Buffer.from(keyHex, 'hex');
    if (derivedBuf.length !== keyBuf.length) return false;
    return crypto.timingSafeEqual(derivedBuf, keyBuf);
  }
  const legacySha = crypto.createHash('sha256').update(String(pwd)).digest('hex');
  const a = Buffer.from(legacySha, 'hex');
  const b = Buffer.from(s, 'hex');
  return a.length === b.length && a.length > 0 && crypto.timingSafeEqual(a, b);
}
function genToken() {
  return crypto.randomBytes(24).toString('hex');
}
const PREFIX_POOL = ['104', '218', '349', '472', '586', '693', '751', '829', '947'];
function makeDistinctPublicId(userId) {
  const n = Math.max(1, Number(userId || 1));
  const pfx = PREFIX_POOL[(n - 1) % PREFIX_POOL.length];
  const tail = String((n * 37 + 109) % 900 + 100).slice(0, 3);
  return Number(pfx + tail);
}
function resolvePublicIdToUserId(rawRef) {
  if (!rawRef) return null;
  const num = parseInt(String(rawRef).replace(/\D/g, ''), 10);
  if (!Number.isFinite(num) || num <= 0) return null;
  if (num > 1000000) {
    // Public ID format: pfx(3) + tail(3) -> search matching userId up to 5000
    for (let cand = 1; cand <= 5000; cand++) {
      if (makeDistinctPublicId(cand) === num) return cand;
    }
    return num - 100000;
  }
  return num;
}
function maskNumericCode(seedVal) {
  const n = Math.max(1, Number(seedVal || 1));
  const pfx = PREFIX_POOL[(n * 3) % PREFIX_POOL.length];
  return pfx + '****';
}
function maskUsername(name) {
  let sum = 0;
  const str = String(name || '1');
  for (let i = 0; i < str.length; i++) sum += str.charCodeAt(i) * (i + 7);
  return maskNumericCode(sum);
}
function parseJsonArr(val) {
  try {
    const p = JSON.parse(val || '[]');
    return Array.isArray(p) ? p : [];
  } catch (e) { return []; }
}
function parseMissions(val) {
  const today = getMskDateKey();
  try {
    const m = JSON.parse(val || '{}');
    if (m && m.date === today) {
      return Object.assign({
        date: today,
        crashBets: 0,
        crashDone: false,
        crashClaimed: false,
        minerRounds: 0,
        minerDone: false,
        minerClaimed: false,
        depDone: false,
        depClaimed: false
      }, m);
    }
  } catch (e) {}
  return {
    date: today,
    crashBets: 0,
    crashDone: false,
    crashClaimed: false,
    minerRounds: 0,
    minerDone: false,
    minerClaimed: false,
    depDone: false,
    depClaimed: false
  };
}

function formatUserPayload(u, includeToken = false) {
  if (!u) return null;
  const payload = {
    id: u.id,
    publicId: makeDistinctPublicId(u.id),
    nickname: u.username,
    realBalance: Number(u.real_balance || 0),
    bonusBalance: Number(u.bonus_balance || 0),
    xp: Number(u.xp || 0),
    spins: Number(u.spins || 0),
    runeCounts: {
      fire: Number(u.rune_fire || 0),
      shadow: Number(u.rune_shadow || 0),
      blood: Number(u.rune_blood || 0),
      abyss: Number(u.rune_abyss || 0),
      winter: Number(u.rune_winter || 0)
    },
    gamesPlayed: Number(u.games_played || 0),
    totalWon: Number(u.total_won || 0),
    joinedTournaments: parseJsonArr(u.joined_tournaments),
    usedBonuses: parseJsonArr(u.used_bonuses),
    usedPromos: parseJsonArr(u.used_promos),
    lastCashbackDate: String(u.last_cashback_date || ''),
    referralsCount: Number(u.referrals_count || 0),
    partnerPct: Number(u.partner_pct || 0),
    refEarned: Number(u.ref_earned || 0),
    wagerRequired: Number(u.wager_required || 0),
    wagerProgress: Number(u.wager_progress || 0),
    adventStreak: Number(u.advent_streak || 0),
    adventLastDate: String(u.advent_last_date || ''),
    missions: parseMissions(u.missions_state),
    isBanned: Number(u.is_banned || 0) === 1
  };
  if (includeToken) payload.sessionToken = u.session_token || '';
  return payload;
}

// ===== AUTH MIDDLEWARE (SESSION TOKEN) =====
async function requireUser(req, res, next) {
  if (!sql) return res.status(503).json({ ok: false, error: 'База данных Neon не настроена' });
  const token = String(req.headers['x-session-token'] || (req.body && req.body.sessionToken) || '').trim();
  if (!token) return res.status(401).json({ ok: false, error: 'Требуется авторизация (войдите заново)' });
  const rows = await sql`SELECT * FROM users WHERE session_token = ${token} LIMIT 1`;
  const u = rows[0];
  if (!u) return res.status(401).json({ ok: false, error: 'Сессия устарела — войдите заново' });
  if (Number(u.is_banned || 0) === 1) return res.status(403).json({ ok: false, error: 'Аккаунт заблокирован' });
  req.user = u;
  next();
}

async function addWagerProgress(userId, betAmt) {
  if (!sql || betAmt <= 0) return null;
  const rows = await sql`SELECT id, real_balance, bonus_balance, wager_required, wager_progress FROM users WHERE id = ${Number(userId)} LIMIT 1`;
  const u = rows[0];
  if (!u || Number(u.bonus_balance || 0) <= 0 || Number(u.wager_required || 0) <= 0) return null;
  const nextProg = +(Number(u.wager_progress || 0) + Number(betAmt)).toFixed(2);
  if (nextProg >= Number(u.wager_required)) {
    const bonusToMove = Number(u.bonus_balance || 0);
    const upd = await sql`
      UPDATE users
      SET real_balance = real_balance + ${bonusToMove},
          bonus_balance = 0,
          wager_required = 0,
          wager_progress = 0
      WHERE id = ${u.id} RETURNING *
    `;
    await pushUserNotification(u.id, 'Бонус отыгран!', `+${bonusToMove.toFixed(2)} ₽ переведены на основной баланс.`);
    return { converted: bonusToMove, user: upd[0] };
  } else {
    const upd = await sql`
      UPDATE users SET wager_progress = ${nextProg}
      WHERE id = ${u.id} RETURNING *
    `;
    return { converted: 0, user: upd[0] };
  }
}

async function spendUserBalance(userId, amount) {
  const amt = +Number(amount || 0).toFixed(2);
  if (!Number.isFinite(amt) || amt <= 0) {
    return { ok: false, error: 'Некорректная сумма' };
  }
  const updatedRows = await sql`
    UPDATE users
    SET
      real_balance = CASE
        WHEN real_balance >= ${amt} THEN ROUND((real_balance - ${amt})::numeric, 2)
        ELSE 0
      END,
      bonus_balance = CASE
        WHEN real_balance >= ${amt} THEN bonus_balance
        ELSE GREATEST(0, ROUND((bonus_balance - (${amt} - real_balance))::numeric, 2))
      END
    WHERE id = ${Number(userId)}
      AND COALESCE(is_banned, 0) = 0
      AND (real_balance + bonus_balance) >= ${amt}
    RETURNING *
  `;
  if (!updatedRows || updatedRows.length === 0) {
    return { ok: false, error: 'Недостаточно средств или аккаунт недоступен' };
  }
  const wRes = await addWagerProgress(userId, amt);
  return { ok: true, user: (wRes && wRes.user) ? wRes.user : updatedRows[0] };
}

async function updateMissionProgress(userId, type) {
  const rows = await sql`SELECT missions_state FROM users WHERE id = ${Number(userId)} LIMIT 1`;
  if (!rows[0]) return 0;
  const m = parseMissions(rows[0].missions_state);
  if (type === 'crash' && !m.crashDone) {
    m.crashBets = (m.crashBets || 0) + 1;
    if (m.crashBets >= 10) {
      m.crashDone = true;
      await pushUserNotification(userId, 'Миссия выполнена!', '«Испытание Бездны» готова — заберите +10 ₽ бонус и 1 осколок в разделе Миссии.');
    }
  } else if (type === 'miner' && !m.minerDone) {
    m.minerRounds = (m.minerRounds || 0) + 1;
    if (m.minerRounds >= 5) {
      m.minerDone = true;
      await pushUserNotification(userId, 'Миссия выполнена!', '«Страницы Гримуара» готова — заберите +7 ₽ бонус и 1 осколок в разделе Миссии.');
    }
  } else if (type === 'deposit' && !m.depDone) {
    m.depDone = true;
    await pushUserNotification(userId, 'Миссия выполнена!', '«Дар сокровищницы» готова — заберите +10 ₽ бонус и 1 осколок в разделе Миссии.');
  }
  await sql`
    UPDATE users
    SET missions_state = ${JSON.stringify(m)}
    WHERE id = ${Number(userId)}
  `;
  return 0;
}

const MISSION_REWARDS = {
  crash: { rub: 10, wagerMult: 10, spins: 1, title: 'Испытание Бездны', check: m => (m.crashDone || (m.crashBets || 0) >= 10) && !m.crashClaimed, mark: m => { m.crashDone = true; m.crashClaimed = true; } },
  miner: { rub: 7, wagerMult: 10, spins: 1, title: 'Страницы Гримуара', check: m => (m.minerDone || (m.minerRounds || 0) >= 5) && !m.minerClaimed, mark: m => { m.minerDone = true; m.minerClaimed = true; } },
  deposit: { rub: 10, wagerMult: 10, spins: 1, title: 'Дар сокровищницы', check: m => m.depDone && !m.depClaimed, mark: m => { m.depDone = true; m.depClaimed = true; } }
};

app.post('/api/missions/claim', requireUser, async (req, res) => {
  try {
    const key = String((req.body && req.body.missionKey) || '').trim();
    const def = MISSION_REWARDS[key];
    if (!def) return res.status(400).json({ ok: false, error: 'Неизвестная миссия' });
    const m = parseMissions(req.user.missions_state);
    if (!def.check(m)) {
      return res.status(400).json({ ok: false, error: 'Миссия ещё не выполнена или награда уже получена' });
    }
    def.mark(m);
    const wagerAdd = +(def.rub * (def.wagerMult || 10)).toFixed(2);
    const upd = await sql`
      UPDATE users
      SET bonus_balance = bonus_balance + ${def.rub},
          wager_required = wager_required + ${wagerAdd},
          spins = spins + ${def.spins},
          missions_state = ${JSON.stringify(m)}
      WHERE id = ${req.user.id} RETURNING *
    `;
    await pushUserNotification(req.user.id, 'Награда за миссию', `«${def.title}»: начислено +${def.rub.toFixed(2)} ₽ на бонусный счёт (вейджер x${def.wagerMult || 10}) и +${def.spins} осколок руны.`);
    res.json({ ok: true, rewardRub: def.rub, wagerRequiredAdd: wagerAdd, rewardSpins: def.spins, user: formatUserPayload(upd[0]) });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка получения награды за миссию' });
  }
});

app.post('/api/withdraw/cancel', requireUser, async (req, res) => {
  try {
    const txIdRaw = String((req.body && req.body.txId) || '').replace(/^WD-/i, '').trim();
    const txIdNum = parseInt(txIdRaw, 10);
    let tx = null;
    if (txIdNum) {
      const rows = await sql`SELECT * FROM transactions_log WHERE id = ${txIdNum} AND user_id = ${req.user.id} AND type = 'withdraw' LIMIT 1`;
      tx = rows[0] || null;
    }
    if (!tx && txIdRaw) {
      const rowsByDet = await sql`SELECT * FROM transactions_log WHERE user_id = ${req.user.id} AND type = 'withdraw' AND status = 'pending' AND details LIKE ${'%' + txIdRaw + '%'} ORDER BY id DESC LIMIT 1`;
      tx = rowsByDet[0] || null;
    }
    if (!tx) return res.status(404).json({ ok: false, error: 'Заявка на вывод не найдена' });
    if (tx.status !== 'pending') return res.status(400).json({ ok: false, error: 'Заявку уже нельзя отменить' });
    const refundAmt = +(Number(tx.amount || 0) / 0.8).toFixed(2);
    const creditBack = refundAmt > 0 ? refundAmt : Number(tx.amount || 0);
    await sql`UPDATE transactions_log SET status = 'cancelled' WHERE id = ${tx.id}`;
    const upd = await sql`UPDATE users SET real_balance = real_balance + ${creditBack} WHERE id = ${req.user.id} RETURNING *`;
    res.json({ ok: true, cancelledTxId: tx.id, user: formatUserPayload(upd[0]) });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка отмены вывода' });
  }
});

async function recordWinToFeed(username, gameName, winAmount, imgBase, userId = 1) {
  const amt = Number(winAmount || 0);
  if (amt > 0 && sql) {
    const code = userId ? maskNumericCode(makeDistinctPublicId(userId)) : maskUsername(username);
    await sql`
      INSERT INTO big_wins (masked_user, game_name, amount, img_base, created_at)
      VALUES (${code}, ${gameName}, ${+amt.toFixed(2)}, ${imgBase || '3'}, ${nowFormatted()})
    `;
  }
}

// ===== CASHBOX & ONLINE TRACKING =====
const CASHBOX_MIN_LIMIT = 0;
const onlineSessions = new Map();

const FAKE_ONLINE_BASE = 5 + Math.floor(Math.random() * 4); // 5..8
function pruneOnline() {
  const cutoff = Date.now() - 25000;
  for (const [k, ts] of onlineSessions.entries()) {
    if (ts < cutoff) onlineSessions.delete(k);
  }
  return FAKE_ONLINE_BASE + onlineSessions.size;
}

app.post('/api/online/ping', (req, res) => {
  const sid = String((req.body && req.body.sessionId) || req.ip || 'anon');
  onlineSessions.set(sid, Date.now());
  res.json({ ok: true, online: pruneOnline() });
});
app.get('/api/online', (req, res) => {
  res.json({ ok: true, online: pruneOnline() });
});


async function getCashboxBalance() {
  if (!sql) return 2000;
  const rows = await sql`SELECT value FROM app_settings WHERE key = 'cashbox_balance' LIMIT 1`;
  return rows[0] ? Number(rows[0].value || 0) : 2000;
}
async function adjustCashbox(delta) {
  if (!sql) return 2000;
  const cur = await getCashboxBalance();
  const next = +(cur + Number(delta || 0)).toFixed(2);
  await sql`
    INSERT INTO app_settings (key, value) VALUES ('cashbox_balance', ${String(next)})
    ON CONFLICT (key) DO UPDATE SET value = ${String(next)}
  `;
  return next;
}

// ===== SERVER-SIDE AUTHORITATIVE ACTIVE GAME ROUNDS =====
const activeMinerRounds = new Map();
const activeTowerRounds = new Map();

const CRASH_COUNTDOWN_MS = 7000; // Отсчёт до начала раунда Краша — 7 секунд
const CRASH_EXP_RATE = 0.044;

const TOWER_ROW_COLS = [20, 19, 18, 17, 16, 15, 14, 13, 12, 11, 10, 9, 8];
const TOWER_FLOORS = TOWER_ROW_COLS.length;
const ALLOWED_TOWER_TRAPS = [1, 2, 3, 6, 7];

const MINER_3_MULTS = [
  1.08, 1.23, 1.40, 1.63, 1.90, 2.24, 2.67, 3.21, 3.90, 4.80, 6.00,
  7.63, 9.92, 13.24, 18.20, 26.01, 39.01, 61.40, 109.20, 217.30, 546.25, 2120.00
];

function calcMinerMult(openedCount, trapsCount) {
  if (openedCount <= 0) return 1.0;
  if (Number(trapsCount) === 3 && openedCount <= MINER_3_MULTS.length) {
    return MINER_3_MULTS[openedCount - 1];
  }
  let prob = 1.0;
  for (let i = 0; i < openedCount; i++) {
    prob *= (25 - trapsCount - i) / (25 - i);
  }
  return Math.max(1.01, +(0.95 / prob).toFixed(2));
}

function calcTowerMult(trapsCount, step1Based) {
  if (step1Based <= 0) return 1.0;
  let prob = 1.0;
  for (let i = 0; i < step1Based && i < TOWER_ROW_COLS.length; i++) {
    const n = TOWER_ROW_COLS[i];
    prob *= (n - trapsCount) / n;
  }
  return Math.max(1.0, +(0.95 / prob).toFixed(2));
}

// ===== GMAIL REGISTRATION OTP & AUTH =====
const pendingGmailCodes = new Map();

function normalizeGmailAddress(raw) {
  let s = String(raw || '').trim().toLowerCase();
  if (!s.includes('@')) return '';
  let [local, domain] = s.split('@');
  if (domain === 'googlemail.com') domain = 'gmail.com';
  if (domain !== 'gmail.com') return '';
  if (local.includes('+')) local = local.split('+')[0];
  local = local.replace(/\./g, '');
  if (!local || local.length < 2) return '';
  return `${local}@gmail.com`;
}

function isStrictGmail(raw) {
  const s = String(raw || '').trim().toLowerCase();
  return /^[a-z0-9._%+-]+@(gmail\.com|googlemail\.com)$/.test(s) && Boolean(normalizeGmailAddress(s));
}

async function deliverGmailCode(gmailAddr, code) {
  if (process.env.RESEND_API_KEY) {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${process.env.RESEND_API_KEY}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        from: process.env.MAIL_FROM || 'ONEX <onboarding@resend.dev>',
        to: [gmailAddr],
        subject: 'Код подтверждения регистрации ONEX',
        html: `<p>Ваш код подтверждения для регистрации в <b>ONEX</b>: <b>${code}</b></p><p>Код действует 10 минут.</p>`
      })
    });
    if (!r.ok) {
      throw new Error('Resend delivery failed');
    }
    return { sent: true };
  }
  if (process.env.GMAIL_USER && process.env.GMAIL_APP_PASS) {
    const nodemailer = require('nodemailer');
    const transporter = nodemailer.createTransport({
      service: 'gmail',
      auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASS }
    });
    await transporter.sendMail({
      from: process.env.GMAIL_USER,
      to: gmailAddr,
      subject: 'Код подтверждения регистрации ONEX',
      text: `Ваш код подтверждения ONEX: ${code}. Код действует 10 минут.`
    });
    return { sent: true };
  }
  return { sent: false };
}

app.post('/api/auth/send-code', async (req, res) => {
  try {
    if (!sql) return res.status(503).json({ ok: false, error: 'База данных Neon не настроена' });
    const { email, password, refId, claimRegBonus } = req.body || {};
    const rawMail = String(email || '').trim().toLowerCase();
    const cleanPass = String(password || '').trim();
    if (!isStrictGmail(rawMail)) {
      return res.status(400).json({ ok: false, error: 'Регистрация доступна только через почту Gmail (@gmail.com)' });
    }
    if (cleanPass.length < 4) {
      return res.status(400).json({ ok: false, error: 'Пароль должен быть не короче 4 символов' });
    }
    const normMail = normalizeGmailAddress(rawMail);
    const prevRec = pendingGmailCodes.get(normMail);
    if (prevRec && prevRec.lastSentAt && (Date.now() - prevRec.lastSentAt) < 60 * 1000) {
      const waitSec = Math.ceil((60 * 1000 - (Date.now() - prevRec.lastSentAt)) / 1000);
      return res.status(429).json({ ok: false, error: `Повторная отправка кода доступна через ${waitSec} сек.` });
    }

    const existing = await sql`SELECT id FROM users WHERE LOWER(username) = ${rawMail} OR LOWER(username) = ${normMail} LIMIT 1`;
    if (existing.length > 0) {
      return res.status(409).json({ ok: false, error: 'Аккаунт с этим Gmail уже зарегистрирован — войдите по паролю' });
    }

    const code = String(Math.floor(100000 + Math.random() * 900000));
    const delivery = await deliverGmailCode(rawMail, code);
    if (!delivery.sent) {
      return res.status(503).json({
        ok: false,
        error: 'На сервере не настроен почтовый сервис (RESEND_API_KEY или GMAIL_USER + GMAIL_APP_PASS)'
      });
    }

    pendingGmailCodes.set(normMail, {
      rawMail,
      code,
      passwordHash: hashPassword(cleanPass),
      refId: refId || null,
      claimRegBonus: Boolean(claimRegBonus),
      expiresAt: Date.now() + 10 * 60 * 1000,
      lastSentAt: Date.now(),
      attempts: 0
    });

    res.json({
      ok: true,
      sent: true,
      message: `6-значный код отправлен на ${rawMail}`
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ ok: false, error: 'Не удалось отправить код на Gmail' });
  }
});

app.post('/api/auth/verify-register', async (req, res) => {
  try {
    if (!sql) return res.status(503).json({ ok: false, error: 'База данных Neon не настроена' });
    const { email, code } = req.body || {};
    const rawMail = String(email || '').trim().toLowerCase();
    const cleanCode = String(code || '').trim();
    const normMail = normalizeGmailAddress(rawMail);
    const rec = pendingGmailCodes.get(normMail);
    if (!rec || Date.now() > rec.expiresAt) {
      return res.status(400).json({ ok: false, error: 'Код истёк или не был запрошен — отправьте код заново' });
    }
    if (rec.attempts >= 5) {
      pendingGmailCodes.delete(normMail);
      return res.status(429).json({ ok: false, error: 'Превышено число попыток — запросите новый код' });
    }
    if (rec.code !== cleanCode) {
      rec.attempts++;
      return res.status(400).json({ ok: false, error: 'Неверный код подтверждения' });
    }

    pendingGmailCodes.delete(normMail);
    const existing = await sql`SELECT id FROM users WHERE LOWER(username) = ${rec.rawMail} LIMIT 1`;
    if (existing.length > 0) {
      return res.status(409).json({ ok: false, error: 'Этот Gmail уже зарегистрирован' });
    }

    const clientIp = String(req.headers['x-forwarded-for'] || req.ip || 'unknown').split(',')[0].trim();
    const ipRows = await sql`SELECT COUNT(*)::int AS cnt FROM users WHERE reg_ip = ${clientIp}`;
    if (ipRows[0] && Number(ipRows[0].cnt || 0) >= 2) {
      return res.status(429).json({ ok: false, error: 'На один IP-адрес разрешено не более 2 аккаунтов' });
    }

    const token = genToken();
    const rawRef = rec.refId ? parseInt(rec.refId, 10) : null;
    const cleanRef = rawRef ? (rawRef >= 100000 ? rawRef - 100000 : rawRef) : null;
    const initSpins = rec.claimRegBonus ? 2 : 1;

    const created = await sql`
      INSERT INTO users (username, password_hash, session_token, spins, referred_by, reg_ip, created_at)
      VALUES (${rec.rawMail}, ${rec.passwordHash}, ${token}, ${initSpins}, ${cleanRef || null}, ${clientIp}, ${nowFormatted()})
      RETURNING *
    `;
    const user = created[0];
    if (cleanRef && cleanRef !== user.id) {
      await pushUserNotification(user.id, 'Подарок по реф-ссылке', 'Вы зарегистрированы по приглашению! После первого пополнения от 50 ₽ (или 2$) вы получите +10 ₽ бонус (x15) и +1 осколок руны.');
    }
    await pushUserNotification(user.id, 'Добро пожаловать в ONEX', 'Аккаунт создан! Заберите подарок дня в 7-дневном Адвенте.');
    res.json({ ok: true, user: formatUserPayload(user, true) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ ok: false, error: 'Ошибка завершения регистрации' });
  }
});

function isValidEmailAddress(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(email || '').trim());
}

app.post('/api/auth/register-direct', async (req, res) => {
  try {
    if (!sql) return res.status(503).json({ ok: false, error: 'База данных Neon не настроена' });
    const { email, nickname, password, repeatPassword, refId, claimRegBonus } = req.body || {};
    const rawMail = String(email || '').trim().toLowerCase();
    const cleanNick = String(nickname || '').trim();
    const pass = String(password || '').trim();
    const repPass = String(repeatPassword || '').trim();

    if (!isValidEmailAddress(rawMail)) {
      return res.status(400).json({ ok: false, error: 'Введите корректную почту' });
    }
    if (cleanNick.length < 2) {
      return res.status(400).json({ ok: false, error: 'Никнейм должен быть от 2 символов' });
    }
    if (pass.length < 4) {
      return res.status(400).json({ ok: false, error: 'Пароль должен быть от 4 символов' });
    }
    if (pass !== repPass) {
      return res.status(400).json({ ok: false, error: 'Пароли не совпадают' });
    }

    const clientIp = String(req.headers['x-forwarded-for'] || req.ip || 'unknown').split(',')[0].trim();
    const ipRows = await sql`SELECT COUNT(*)::int AS cnt FROM users WHERE reg_ip = ${clientIp}`;
    if (ipRows[0] && Number(ipRows[0].cnt || 0) >= 2) {
      return res.status(429).json({ ok: false, error: 'На один IP-адрес разрешено не более 2 аккаунтов' });
    }

    const existing = await sql`SELECT id FROM users WHERE LOWER(username) = ${rawMail} LIMIT 1`;
    if (existing.length > 0) {
      return res.status(409).json({ ok: false, error: 'Аккаунт с такой почтой уже существует — войдите по паролю' });
    }

    const token = genToken();
    const rawRef = refId ? parseInt(refId, 10) : null;
    const cleanRef = rawRef ? (rawRef >= 100000 ? rawRef - 100000 : rawRef) : null;
    const initSpins = claimRegBonus ? 2 : 1;

    const created = await sql`
      INSERT INTO users (username, password_hash, session_token, spins, referred_by, reg_ip, created_at)
      VALUES (${rawMail}, ${hashPassword(pass)}, ${token}, ${initSpins}, ${cleanRef || null}, ${clientIp}, ${nowFormatted()})
      RETURNING *
    `;
    const user = created[0];
    if (cleanRef && cleanRef !== user.id) {
      await pushUserNotification(user.id, 'Подарок по реф-ссылке', 'Вы зарегистрированы по приглашению! После первого пополнения от 50 ₽ (или 2$) вы получите +10 ₽ бонус (x15) и +1 осколок руны.');
    }
    await pushUserNotification(user.id, 'Добро пожаловать в ONEX', 'Аккаунт создан! Заберите подарок дня в 7-дневном Адвенте.');
    res.json({ ok: true, user: formatUserPayload(user, true) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ ok: false, error: 'Ошибка регистрации' });
  }
});

app.post('/api/auth', async (req, res) => {
  try {
    if (!sql) return res.status(503).json({ ok: false, error: 'База данных Neon не настроена' });
    const { mode, username, email, password } = req.body || {};
    const rawEmail = String(email || username || '').trim().toLowerCase();
    const cleanPass = String(password || '').trim();
    if (!isValidEmailAddress(rawEmail)) {
      return res.status(400).json({ ok: false, error: 'Введите корректный Email (например, player@mail.ru)' });
    }
    if (cleanPass.length < 4) {
      return res.status(400).json({ ok: false, error: 'Пароль должен быть от 4 символов' });
    }
    const token = genToken();
    const found = await sql`SELECT * FROM users WHERE LOWER(username) = LOWER(${rawEmail}) LIMIT 1`;
    let user = found[0];

    if (mode === 'register') {
      return res.status(400).json({ ok: false, error: 'Регистрация проходит через форму регистрации' });
    } else {
      if (!user) {
        return res.status(404).json({ ok: false, error: 'Аккаунт с таким Email не найден — зарегистрируйтесь' });
      } else if (!verifyPassword(cleanPass, user.password_hash)) {
        return res.status(401).json({ ok: false, error: 'Неверный пароль' });
      } else {
        const upd = await sql`UPDATE users SET session_token = ${token} WHERE id = ${user.id} RETURNING *`;
        user = upd[0];
      }
    }

    if (Number(user.is_banned || 0) === 1) {
      return res.status(403).json({ ok: false, error: 'Аккаунт заблокирован' });
    }
    res.json({ ok: true, user: formatUserPayload(user, true) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ ok: false, error: 'Ошибка сервера при авторизации' });
  }
});

app.get('/api/referrals/info', requireUser, async (req, res) => {
  try {
    const u = req.user;
    const refs = await sql`
      SELECT
        u2.id,
        u2.username,
        u2.ref_qualified,
        u2.created_at,
        COALESCE((
          SELECT SUM(
            CASE
              WHEN LOWER(t.method) LIKE '%usdt%' OR LOWER(t.method) LIKE '%крипт%' OR LOWER(t.method) LIKE '%bsc%'
              THEN ROUND((t.amount * 74.67)::numeric, 2)
              ELSE t.amount
            END
          )
          FROM transactions_log t
          WHERE t.user_id = u2.id AND t.type = 'deposit' AND t.status = 'approved'
        ), 0)::numeric(12,2) AS total_dep_rub
      FROM users u2
      WHERE u2.referred_by = ${u.id}
      ORDER BY u2.id DESC LIMIT 20
    `;
    const refCount = Number(u.referrals_count || 0);
    const nextMilestone = (Math.floor(refCount / 3) + 1) * 3;
    const toMilestone = Math.max(0, nextMilestone - refCount);
    const pct = Number(u.partner_pct || 0) > 0 ? Number(u.partner_pct) : 10;
    res.json({
      ok: true,
      publicId: makeDistinctPublicId(u.id),
      referralsCount: refCount,
      refEarned: Number(u.ref_earned || 0),
      rewardPct: pct,
      nextMilestone,
      toMilestone,
      milestoneReward: '+25 ₽ на реал + 2 осколка',
      invited: refs.map(r => {
        const depRub = Number(r.total_dep_rub || 0);
        const earnedFromUser = +(depRub * (pct / 100)).toFixed(2);
        return {
          id: r.id,
          maskedUser: maskNumericCode(makeDistinctPublicId(r.id)),
          qualified: Number(r.ref_qualified || 0) === 1,
          depositedRub: depRub,
          earnedRub: earnedFromUser,
          createdAt: r.created_at
        };
      })
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка загрузки рефералов' });
  }
});

app.get('/api/me', requireUser, async (req, res) => {
  try {
    const u = req.user;
    const payments = await sql`
      SELECT id, method, amount, status, details, created_at
      FROM transactions_log WHERE user_id = ${u.id} AND type = 'deposit'
      ORDER BY id DESC LIMIT 25
    `;
    const withdrawals = await sql`
      SELECT id, method, amount, status, details, created_at
      FROM transactions_log WHERE user_id = ${u.id} AND type = 'withdraw' AND status <> 'cancelled'
      ORDER BY id DESC LIMIT 25
    `;
    const bets = await sql`
      SELECT id, game_name, bet_amount, coeff, win_amount, is_win, created_at
      FROM bets_log WHERE user_id = ${u.id}
      ORDER BY id DESC LIMIT 30
    `;
    const notifications = await sql`
      SELECT id, title, text, is_read, created_at
      FROM user_notifications WHERE user_id = ${u.id}
      ORDER BY id DESC LIMIT 25
    `;
    res.json({
      ok: true,
      user: formatUserPayload(u),
      payments,
      withdrawals,
      bets,
      notifications: notifications.map(n => ({
        id: n.id,
        title: n.title,
        text: n.text,
        read: Number(n.is_read || 0) === 1,
        time: n.created_at
      })),
      dailyBuff: getDailyBuff(),
      serverMsk: { isMonday: isMondayMsk(), dateKey: getMskDateKey() }
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка получения профиля' });
  }
});

app.get('/api/notifications', requireUser, async (req, res) => {
  try {
    const rows = await sql`
      SELECT id, title, text, is_read, created_at
      FROM user_notifications WHERE user_id = ${req.user.id}
      ORDER BY id DESC LIMIT 25
    `;
    res.json({
      ok: true,
      notifications: rows.map(n => ({
        id: n.id,
        title: n.title,
        text: n.text,
        read: Number(n.is_read || 0) === 1,
        time: n.created_at
      }))
    });
  } catch (err) {
    res.json({ ok: true, notifications: [] });
  }
});

app.post('/api/notifications/read', requireUser, async (req, res) => {
  try {
    await sql`UPDATE user_notifications SET is_read = 1 WHERE user_id = ${req.user.id} AND is_read = 0`;
    res.json({ ok: true });
  } catch (err) {
    res.json({ ok: true });
  }
});

app.post('/api/profile/update', requireUser, async (req, res) => {
  try {
    const cleanNick = String((req.body && req.body.nickname) || '').trim();
    if (cleanNick.length < 2) return res.status(400).json({ ok: false, error: 'Никнейм должен быть от 2 символов' });
    const rows = await sql`UPDATE users SET username = ${cleanNick} WHERE id = ${req.user.id} RETURNING *`;
    res.json({ ok: true, user: formatUserPayload(rows[0]) });
  } catch (err) {
    res.status(409).json({ ok: false, error: 'Этот никнейм уже занят' });
  }
});

// ===== PROMOCODES =====
app.post('/api/promo/redeem', requireUser, async (req, res) => {
  try {
    const cleanCode = String((req.body && req.body.code) || '').trim().toUpperCase();
    if (!cleanCode) return res.status(400).json({ ok: false, error: 'Введите промокод' });

    const u = req.user;
    const used = parseJsonArr(u.used_promos);
    if (used.includes(cleanCode)) return res.status(400).json({ ok: false, error: 'Вы уже активировали этот промокод' });

    const pRows = await sql`SELECT * FROM promocodes WHERE UPPER(code) = ${cleanCode} AND active = 1 LIMIT 1`;
    const promo = pRows[0];
    if (!promo) return res.status(404).json({ ok: false, error: 'Промокод не найден или отключён' });
    if (Number(promo.max_uses) > 0 && Number(promo.used_count) >= Number(promo.max_uses)) {
      return res.status(400).json({ ok: false, error: 'Лимит активаций промокода исчерпан' });
    }

    const val = Number(promo.value || 0);
    if (promo.type === 'deposit_pct') {
      return res.json({ ok: true, isDepositPromo: true, code: cleanCode, percent: val, message: `Промокод ${cleanCode} даёт +${val}% к депозиту!` });
    }

    used.push(cleanCode);
    const bonusAdd = promo.type === 'bonus_rub' ? val : 0;
    const spinsAdd = promo.type === 'spins' ? Math.round(val) : 0;
    await sql`UPDATE promocodes SET used_count = used_count + 1 WHERE id = ${promo.id}`;
    const updatedRows = await sql`
      UPDATE users SET bonus_balance = bonus_balance + ${bonusAdd}, wager_required = wager_required + ${+(bonusAdd * 3).toFixed(2)}, spins = spins + ${spinsAdd}, used_promos = ${JSON.stringify(used)}
      WHERE id = ${u.id} RETURNING *
    `;
    const msg = promo.type === 'spins'
      ? `Промокод ${cleanCode} активирован: +${spinsAdd} осколков рун!`
      : `Промокод ${cleanCode} активирован: +${bonusAdd} ₽ на бонусный счёт!`;
    await pushUserNotification(u.id, 'Промокод активирован', msg);
    res.json({ ok: true, bonusAdded: bonusAdd, spinsAdded: spinsAdd, message: msg, user: formatUserPayload(updatedRows[0]) });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка активации промокода' });
  }
});

// ===== TOURNAMENTS (AUTO-RENEWING 3-DAY & 7-DAY CYCLES, PRIZE 150-300 RUB) =====
function rollPrize150to300() {
  return (150 + Math.floor(Math.random() * 151)) + ' ₽';
}

async function rotateExpiredTournaments() {
  if (!sql) return;
  const nowMs = Date.now();
  const activeRows = await sql`SELECT * FROM tournaments WHERE status = 'active' ORDER BY id ASC`;
  for (const t of activeRows) {
    if (Number(t.ends_at || 0) <= nowMs) {
      const isDaily = String(t.title || '').toLowerCase().includes('ежеднев') || String(t.rule || '').includes('24 ч');
      const durMs = (isDaily ? 1 : 3) * 86400000;
      const nextPrize = isDaily ? '40 ₽' : '100 ₽';
      await sql`UPDATE tournaments SET status = 'done' WHERE id = ${t.id}`;
      await sql`
        INSERT INTO tournaments (title, game_name, prize, places, rule, img_base, ends_at, status, created_at)
        VALUES (
          ${t.title},
          ${t.game_name},
          ${nextPrize},
          3,
          ${t.rule},
          ${t.img_base || (isDaily ? '3' : '5')},
          ${nowMs + durMs},
          'active',
          ${nowFormatted()}
        )
      `;
    }
  }
}

app.get('/api/tournaments', async (req, res) => {
  try {
    if (!sql) return res.json({ ok: true, tournaments: [] });
    await rotateExpiredTournaments();
    const activeCheck = await sql`SELECT COUNT(*)::int AS cnt FROM tournaments WHERE status = 'active'`;
    if (!activeCheck[0] || activeCheck[0].cnt === 0) {
      const nowMs = Date.now();
      await sql`
        INSERT INTO tournaments (title, game_name, prize, places, rule, img_base, ends_at, status, created_at)
        VALUES
          ('Ежедневный турнир: Бездна (40 ₽)', 'Бездна (Краш)', '40 ₽', 3, 'Ежедневный турнир (24 ч). Фонд 40 ₽ на 3 места: 1-е — 24 ₽, 2-е — 12 ₽, 3-е — 4 ₽!', '3', ${nowMs + 86400000}, 'active', ${nowFormatted()}),
          ('Турнир 3 дня: Гримуар (100 ₽)', 'Гримуар', '100 ₽', 3, 'Турнир на 3 дня (72 ч). Фонд 100 ₽ на 3 места: 1-е — 60 ₽, 2-е — 30 ₽, 3-е — 10 ₽!', '5', ${nowMs + 3 * 86400000}, 'active', ${nowFormatted()})
      `;
    }
    const rows = await sql`SELECT * FROM tournaments ORDER BY id DESC LIMIT 30`;
    const allUsers = await sql`SELECT id, username, joined_tournaments FROM users LIMIT 500`;
    const enriched = [];
    for (const t of rows) {
      const lb = await sql`
        SELECT username, SUM(win_amount)::numeric(12,2) AS total_score
        FROM bets_log WHERE is_win = 1 AND game_name = ${t.game_name}
        GROUP BY username ORDER BY total_score DESC LIMIT 10
      `;
      let joinedCnt = 0;
      const joinedUsersList = [];
      for (const u of allUsers) {
        const jArr = parseJsonArr(u.joined_tournaments);
        if (jArr.includes('db_' + t.id) || jArr.includes(String(t.id))) {
          joinedCnt++;
          joinedUsersList.push(u.username);
        }
      }
      const cntRows = await sql`SELECT COUNT(DISTINCT username)::int AS cnt FROM bets_log WHERE game_name = ${t.game_name}`;
      const betPlayers = cntRows[0] ? Number(cntRows[0].cnt || 0) : 0;
      const leadersMapped = lb.map(r => ({ name: maskUsername(r.username), score: Number(r.total_score || 0).toFixed(1) + ' ₽' }));
      for (const ju of joinedUsersList) {
        const maskedJu = maskUsername(ju);
        if (leadersMapped.length < 10 && !leadersMapped.some(x => x.name === maskedJu)) {
          leadersMapped.push({ name: maskedJu, score: '0.0 ₽' });
        }
      }
      enriched.push(Object.assign({}, t, {
        real_players: Math.max(joinedCnt, betPlayers),
        leaders: leadersMapped
      }));
    }
    res.json({ ok: true, tournaments: enriched });
  } catch (err) {
    res.json({ ok: true, tournaments: [] });
  }
});

app.post('/api/tournaments/join', requireUser, async (req, res) => {
  try {
    const joined = parseJsonArr(req.user.joined_tournaments);
    const tid = String((req.body && req.body.tournamentId) || '');
    if (tid && !joined.includes(tid)) joined.push(tid);
    const updatedRows = await sql`UPDATE users SET joined_tournaments = ${JSON.stringify(joined)} WHERE id = ${req.user.id} RETURNING *`;
    res.json({ ok: true, user: formatUserPayload(updatedRows[0]) });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка записи в турнир' });
  }
});

// ===== STRICT PER-USER CASHBACK (INDIVIDUAL ACCUMULATION PER ACCOUNT) =====
function getMskWeekKey() {
  const m = getMskDate();
  const day = m.getUTCDay(); // 0=Sun, 1=Mon..6=Sat
  const diffToMon = (day + 6) % 7;
  const monMs = Date.UTC(m.getUTCFullYear(), m.getUTCMonth(), m.getUTCDate()) - diffToMon * 86400000;
  const monDate = new Date(monMs);
  const p = n => String(n).padStart(2, '0');
  return `${monDate.getUTCFullYear()}-W${p(monDate.getUTCMonth() + 1)}-${p(monDate.getUTCDate())}`;
}

async function calcPersonalCashbackForUser(u) {
  const uid = Number((u && u.id) || 0);
  if (!sql || uid <= 0) {
    return { amount: 0, netLoss: 0, totalBet: 0, totalWin: 0, rankPct: 5 };
  }
  const xp = Math.max(0, Number((u && u.xp) || 0));
  const rankPct = xp >= 100000 ? 0.07 : (xp >= 35000 ? 0.05 : (xp >= 10000 ? 0.03 : 0.02));

  let totalBet = 0;
  let totalWin = 0;
  let totalBonusReceived = 0;

  try {
    const betRows = await sql`
      SELECT
        COALESCE(SUM(bet_amount), 0)::numeric(12,2) AS total_bet,
        COALESCE(SUM(win_amount), 0)::numeric(12,2) AS total_win
      FROM bets_log
      WHERE user_id = ${uid}
    `;
    totalBet = Number((betRows[0] && betRows[0].total_bet) || 0);
    totalWin = Number((betRows[0] && betRows[0].total_win) || 0);
  } catch (e) {}

  // Track bonus funds already received by this specific user so free bonuses aren't turned into free cashback
  try {
    const bonusRows = await sql`
      SELECT COALESCE(SUM(
        CASE
          WHEN details LIKE '{%' THEN COALESCE((details::jsonb ->> 'bonusRub')::numeric, 0)
          ELSE 0
        END
      ), 0)::numeric(12,2) AS dep_bonus
      FROM transactions_log
      WHERE user_id = ${uid} AND type = 'deposit' AND status = 'approved'
    `;
    totalBonusReceived = Number((bonusRows[0] && bonusRows[0].dep_bonus) || 0);
  } catch (e) {}

  // Individual net loss of this user only
  const rawLoss = Math.max(0, +(totalBet - totalWin).toFixed(2));
  const netLoss = Math.max(0, +(rawLoss - totalBonusReceived).toFixed(2));
  const rawCb = netLoss > 0 ? +(netLoss * rankPct).toFixed(2) : 0;

  return {
    amount: Math.min(1000, rawCb),
    netLoss,
    totalBet,
    totalWin,
    rankPct: Math.round(rankPct * 100)
  };
}

async function hasClaimedCashbackThisWeek(userId) {
  if (!sql || !userId) return false;
  const wk = getMskWeekKey();
  try {
    const rows = await sql`
      SELECT 1 FROM cashback_claimed_weeks
      WHERE user_id = ${Number(userId)} AND week_key = ${wk}
      LIMIT 1
    `;
    return rows.length > 0;
  } catch (e) {
    return false;
  }
}

app.get('/api/cashback/status', requireUser, async (req, res) => {
  try {
    const todayMsk = getMskDateKey();
    const claimedWeek = await hasClaimedCashbackThisWeek(req.user.id);
    const claimedToday = claimedWeek || (String(req.user.last_cashback_date || '') === todayMsk && isMondayMsk());
    const info = await calcPersonalCashbackForUser(req.user);
    res.json({
      ok: true,
      isMonday: isMondayMsk(),
      claimedToday,
      amount: claimedToday ? 0 : info.amount,
      netLoss: info.netLoss,
      rankPct: info.rankPct
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка расчёта кэшбэка' });
  }
});

app.post('/api/cashback/claim', requireUser, async (req, res) => {
  try {
    if (!isMondayMsk()) {
      return res.status(400).json({ ok: false, error: 'Забрать кэшбэк можно только в понедельник с 00:00 по МСК' });
    }
    const todayMsk = getMskDateKey();
    const wk = getMskWeekKey();
    const alreadyClaimed = await hasClaimedCashbackThisWeek(req.user.id);
    if (alreadyClaimed || String(req.user.last_cashback_date || '') === todayMsk) {
      return res.status(400).json({ ok: false, error: 'Кэшбэк за эту неделю уже получен' });
    }
    const info = await calcPersonalCashbackForUser(req.user);
    const cbAmount = info.amount;
    if (cbAmount <= 0) {
      return res.status(400).json({ ok: false, error: 'У вас пока нет накопленного чистого проигрыша для кэшбэка' });
    }
    const wagerAdd = +(cbAmount * 15).toFixed(2);
    await sql`
      INSERT INTO cashback_claimed_weeks (user_id, week_key, amount, claimed_at)
      VALUES (${req.user.id}, ${wk}, ${cbAmount}, ${nowFormatted()})
      ON CONFLICT (user_id, week_key) DO NOTHING
    `;
    const updatedRows = await sql`
      UPDATE users
      SET bonus_balance = bonus_balance + ${cbAmount},
          wager_required = wager_required + ${wagerAdd},
          last_cashback_date = ${todayMsk}
      WHERE id = ${req.user.id} RETURNING *
    `;
    await pushUserNotification(req.user.id, 'Кэшбэк получен', `+${cbAmount.toFixed(2)} ₽ начислены на бонусный баланс (вейджер x15).`);
    res.json({ ok: true, amount: cbAmount, netLoss: info.netLoss, rankPct: info.rankPct, user: formatUserPayload(updatedRows[0]) });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка начисления кэшбэка' });
  }
});

// ===== SUPPORT & PARTNERSHIP CHAT =====
app.post('/api/bonuses/cancel', requireUser, async (req, res) => {
  try {
    const updatedRows = await sql`
      UPDATE users
      SET bonus_balance = 0,
          wager_required = 0,
          wager_progress = 0
      WHERE id = ${req.user.id} RETURNING *
    `;
    res.json({ ok: true, user: formatUserPayload(updatedRows[0]) });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка отмены бонуса' });
  }
});

app.get('/api/support/messages', requireUser, async (req, res) => {
  try {
    const rows = await sql`
      SELECT id, user_id, username, sender, topic, message, created_at
      FROM support_messages WHERE user_id = ${req.user.id} ORDER BY id ASC LIMIT 80
    `;
    res.json({ ok: true, messages: rows });
  } catch (err) {
    res.json({ ok: true, messages: [] });
  }
});

app.post('/api/support/message', requireUser, async (req, res) => {
  try {
    const { topic, message } = req.body || {};
    if (!message || !String(message).trim()) return res.status(400).json({ ok: false });
    const cleanMsg = String(message).trim();
    const detectedTopic = topic || (cleanMsg.toLowerCase().includes('партн') ? 'partner' : 'support');
    const supRows = await sql`
      INSERT INTO support_messages (user_id, username, sender, topic, message, created_at)
      VALUES (${req.user.id}, ${req.user.username}, 'user', ${detectedTopic}, ${cleanMsg}, ${nowFormatted()})
      RETURNING *
    `;
    await sendSupportAlertToBot(sql, supRows[0] || {
      user_id: req.user.id,
      username: req.user.username,
      topic: detectedTopic,
      message: cleanMsg,
      created_at: nowFormatted()
    });
    res.json({ ok: true });
  } catch (err) {
    res.json({ ok: true });
  }
});

// ===== LIVE RECENT WINS (ALL, BIG, HIGH MULT) =====
function gameNameToImgBase(name) {
  const s = String(name || '').toLowerCase();
  if (s.includes('затмен') && s.includes('гримуар')) return '4';
  if (s.includes('гримуар')) return '5';
  if (s.includes('бездна') || s.includes('краш')) return '3';
  if (s.includes('башня')) return '6';
  if (s.includes('плита') || s.includes('кено')) return 'game_keno';
  if (s.includes('печат') || s.includes('монет')) return 'game_coin';
  if (s.includes('весы') || s.includes('дайс')) return 'game_dice';
  if (s.includes('искр') || s.includes('плинко')) return 'game_plinko';
  if (s.includes('алтар') || s.includes('рун')) return '12';
  return '4';
}

app.get('/api/big-wins', async (req, res) => {
  try {
    if (!sql) return res.json({ ok: true, wins: [] });
    const filter = String((req.query && req.query.filter) || 'all');
    const gameFilter = String((req.query && req.query.game) || 'all').trim().toLowerCase();

    if (filter === 'mult') {
      const rows = await sql`
        SELECT id, user_id, username, game_name, coeff, win_amount, created_at
        FROM bets_log
        WHERE is_win = 1 AND coeff >= 2
        ORDER BY id DESC LIMIT 30
      `;
      let wins = rows.map(r => {
        const amt = Number(r.win_amount || 0);
        const cf = Number(r.coeff || 0);
        return {
          id: 'm_' + r.id,
          masked_user: r.user_id ? maskNumericCode(makeDistinctPublicId(r.user_id)) : maskUsername(r.username),
          game_name: r.game_name || 'Бездна (Краш)',
          amount: amt,
          coeff: cf,
          is_big: amt >= 100,
          is_high_mult: cf >= 3,
          img_base: gameNameToImgBase(r.game_name),
          created_at: r.created_at
        };
      });
      if (gameFilter && gameFilter !== 'all') {
        wins = wins.filter(w => String(w.game_name || '').toLowerCase().includes(gameFilter));
      }
      return res.json({ ok: true, wins: wins.slice(0, 20) });
    }

    const rows = filter === 'big'
      ? await sql`SELECT id, masked_user, game_name, amount, img_base, created_at FROM big_wins WHERE amount >= 50 ORDER BY id DESC LIMIT 30`
      : await sql`SELECT id, masked_user, game_name, amount, img_base, created_at FROM big_wins ORDER BY id DESC LIMIT 35`;

    let wins = rows.map(r => {
      const amt = Number(r.amount || 0);
      return Object.assign({}, r, {
        amount: amt,
        is_big: amt >= 100,
        is_high_mult: amt >= 250
      });
    });
    if (gameFilter && gameFilter !== 'all') {
      wins = wins.filter(w => String(w.game_name || '').toLowerCase().includes(gameFilter));
    }
    res.json({ ok: true, wins: wins.slice(0, 25) });
  } catch (err) {
    res.json({ ok: true, wins: [] });
  }
});

// ===== DEPOSIT & WITHDRAW =====
app.post('/api/deposit-request', requireUser, async (req, res) => {
  try {
    const { method, bankName, amount, bonusRub, bonusId, promoCode, orderId } = req.body || {};
    const amt = Number(amount || 0);
    const mStr = normalizeBankName(method, bankName);
    const isCrypto = mStr.toLowerCase().includes('usdt') || mStr.toLowerCase().includes('крипт') || mStr.toLowerCase().includes('bsc');
    if (isCrypto) {
      if (amt < 2) return res.status(400).json({ ok: false, error: 'Минимальное пополнение в BSC USDT — 2$' });
    } else {
      if (amt < 50) return res.status(400).json({ ok: false, error: 'Минимальное пополнение — 50 ₽' });
    }
    const u = req.user;
    const usedBonuses = parseJsonArr(u.used_bonuses);
    let finalBonusRub = Number(bonusRub || 0);

    if (bonusId) {
      if (usedBonuses.includes(bonusId)) {
        finalBonusRub = 0;
      } else {
        usedBonuses.push(bonusId);
        await sql`UPDATE users SET used_bonuses = ${JSON.stringify(usedBonuses)} WHERE id = ${u.id}`;
      }
    }

    let promoNote = '';
    if (promoCode) {
      const cleanCode = String(promoCode).trim().toUpperCase();
      const usedPromos = parseJsonArr(u.used_promos);
      if (!usedPromos.includes(cleanCode)) {
        const pRows = await sql`SELECT * FROM promocodes WHERE UPPER(code) = ${cleanCode} AND active = 1 LIMIT 1`;
        const promo = pRows[0];
        if (promo && promo.type === 'deposit_pct' && (Number(promo.max_uses) === 0 || Number(promo.used_count) < Number(promo.max_uses))) {
          finalBonusRub += Math.round(amt * Number(promo.value) / 100);
          usedPromos.push(cleanCode);
          promoNote = cleanCode;
          await sql`UPDATE promocodes SET used_count = used_count + 1 WHERE id = ${promo.id}`;
          await sql`UPDATE users SET used_promos = ${JSON.stringify(usedPromos)} WHERE id = ${u.id}`;
        }
      }
    }

    const oid = orderId || String(Date.now()).slice(-8);
    const insertedTxRows = await sql`
      INSERT INTO transactions_log (user_id, username, type, method, amount, status, details, created_at)
      VALUES (${u.id}, ${u.username}, 'deposit', ${mStr}, ${amt}, 'pending', ${JSON.stringify({ orderId: oid, bankName: mStr, bonusRub: finalBonusRub, bonusId: bonusId || '', promo: promoNote })}, ${nowFormatted()})
      RETURNING *
    `;
    if (insertedTxRows[0]) {
      await sendDepositAlertToBot(sql, insertedTxRows[0]);
    } else {
      notifyAdminTg(formatDepositTgHtml(u, { id: oid, method: mStr, amount: amt, created_at: nowFormatted() }, { isCrypto, bankLabel: mStr, bonusRub: finalBonusRub, orderId: oid }));
    }
    res.json({ ok: true, message: 'Заявка на пополнение отправлена на проверку' });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка создания заявки' });
  }
});

app.post('/api/withdraw-request', requireUser, async (req, res) => {
  try {
    const { method, amount, wallet, usdAmount, bankName } = req.body || {};
    const amt = Number(amount || 0);
    const mStr = String(method || 'VTB');
    const cleanWallet = String(wallet || '').trim();
    const isCrypto = mStr.toLowerCase().includes('крипт') || mStr.toLowerCase().includes('usdt') || mStr.toLowerCase().includes('ton') || mStr.toLowerCase().includes('bsc');
    if (!cleanWallet) return res.status(400).json({ ok: false, error: 'Укажите реквизиты для вывода' });

    let feeRate = 0.20;
    let walletFormatted = cleanWallet;

    if (isCrypto) {
      if (!/^0x[a-fA-F0-9]{40}$/.test(cleanWallet)) {
        return res.status(400).json({ ok: false, error: 'Некорректный адрес BSC (BEP-20). Адрес должен начинаться с 0x и содержать 42 символа.' });
      }
      const usdVal = Number(usdAmount || +(amt / 74.67).toFixed(2));
      if (usdVal < 5 || usdVal > 100) {
        return res.status(400).json({ ok: false, error: 'Вывод на крипту доступен от 5$ до 100$' });
      }
      feeRate = 0.07;
    } else {
      const chosenBank = normalizeBankName(mStr, bankName);
      const digitsOnly = cleanWallet.replace(/[\s\-]/g, '');
      if (!/^\d{16}$/.test(digitsOnly)) {
        return res.status(400).json({ ok: false, error: 'Некорректный номер карты! Введите ровно 16 цифр карты.' });
      }
      if (amt < 1000 || amt > 20000) {
        return res.status(400).json({ ok: false, error: 'Вывод на карту: от 1 000 ₽ до 20 000 ₽' });
      }
      walletFormatted = `${chosenBank} • ${digitsOnly.replace(/(\d{4})(?=\d)/g, '$1 ')}`;
    }

    const spent = await spendUserBalance(req.user.id, amt);
    if (!spent.ok) return res.status(400).json({ ok: false, error: spent.error });

    const fee = +(amt * feeRate).toFixed(2);
    const payoutAmt = +(amt - fee).toFixed(2);
    const feePctLabel = Math.round(feeRate * 100);
    const detailsWithFee = `${walletFormatted} | Комиссия ${feePctLabel}%: -${fee.toFixed(2)} ₽ | К выплате: ${payoutAmt.toFixed(2)} ₽`;

    const wdBankLabel = isCrypto ? 'Крипта BSC USDT' : normalizeBankName(mStr, bankName);
    const wdRows = await sql`
      INSERT INTO transactions_log (user_id, username, type, method, amount, status, details, created_at)
      VALUES (${req.user.id}, ${req.user.username}, 'withdraw', ${wdBankLabel}, ${payoutAmt}, 'pending', ${detailsWithFee}, ${nowFormatted()})
      RETURNING *
    `;
    if (wdRows[0]) {
      await sendTxAlertToBot(sql, wdRows[0]);
    } else {
      notifyAdminTg(formatWithdrawTgHtml(req.user, { method: wdBankLabel, amount: payoutAmt, created_at: nowFormatted() }, { bankLabel: wdBankLabel, requestedAmt: amt, fee, feePct: feePctLabel, wallet: walletFormatted }));
    }
    res.json({ ok: true, fee, feePct: feePctLabel, payoutAmount: payoutAmt, user: formatUserPayload(spent.user) });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка создания заявки на вывод' });
  }
});

// ===== AUTHORITATIVE MINER (ГРИМУАР) API (PROVABLY FAIR + RANKS) =====
function makeMinerHash(seed, salt, trapsArr) {
  const sorted = [...trapsArr].map(Number).sort((a, b) => a - b).join(',');
  return crypto.createHash('sha256').update(`${seed}:${salt}:${sorted}`).digest('hex');
}

app.get('/api/miner/history', async (req, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    if (!sql) return res.json({ ok: true, history: [] });
    const rows = await sql`
      SELECT b.id, b.user_id, b.username, b.bet_amount, b.coeff, b.win_amount, b.is_win, b.meta, b.created_at, COALESCE(u.xp, 0) AS user_xp
      FROM bets_log b
      LEFT JOIN users u ON u.id = b.user_id
      WHERE b.game_name = 'Гримуар'
      ORDER BY b.id DESC LIMIT 20
    `;
    const history = rows.map(r => {
      let traps = 3;
      try { traps = Number(JSON.parse(r.meta || '{}').traps || 3); } catch (e) {}
      const masked = r.user_id ? maskNumericCode(makeDistinctPublicId(r.user_id)) : maskUsername(r.username);
      return {
        id: r.id,
        maskedUser: masked,
        rank: getRankByXp(r.user_xp),
        bet: Number(r.bet_amount || 0),
        traps,
        coeff: Number(r.coeff || 0),
        win: Number(r.win_amount || 0),
        isWin: Number(r.is_win || 0) === 1,
        createdAt: r.created_at
      };
    });
    res.json({ ok: true, history });
  } catch (err) {
    res.json({ ok: true, history: [] });
  }
});

app.get('/api/miner/state', requireUser, (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const rd = activeMinerRounds.get(req.user.id);
  if (!rd) return res.json({ ok: true, active: false });
  res.json({
    ok: true,
    active: true,
    bet: rd.bet,
    trapsCount: rd.trapsCount,
    opened: Array.from(rd.opened),
    mult: rd.mult,
    roundHash: rd.roundHash || ''
  });
});

app.post('/api/miner/start', requireUser, async (req, res) => {
  try {
    if (activeMinerRounds.has(req.user.id)) {
      return res.status(400).json({ ok: false, error: 'У вас уже есть активный раунд — завершите его или заберите выигрыш' });
    }
    const amt = Number((req.body && req.body.amount) || 0);
    const ALLOWED_MINER_TRAPS = [2, 3, 5, 10, 24];
    const trapsCount = parseInt((req.body && req.body.trapsCount) || 3, 10);
    if (!ALLOWED_MINER_TRAPS.includes(trapsCount)) {
      return res.status(400).json({ ok: false, error: 'Доступно только 2, 3, 5, 10 или 24 печати' });
    }
    if (amt < 1 || amt > 100) return res.status(400).json({ ok: false, error: 'Ставка в Гримуаре от 1 ₽ до 100 ₽' });

    const spent = await spendUserBalance(req.user.id, amt);
    if (!spent.ok) return res.status(400).json({ ok: false, error: spent.error });

    await adjustCashbox(amt);
    const traps = new Set();
    while (traps.size < trapsCount) traps.add(Math.floor(Math.random() * 25));

    const seed = crypto.randomBytes(16).toString('hex');
    const salt = crypto.randomBytes(8).toString('hex');
    const roundHash = makeMinerHash(seed, salt, Array.from(traps));

    activeMinerRounds.set(req.user.id, {
      bet: amt,
      trapsCount,
      traps,
      opened: new Set(),
      mult: 1.0,
      seed,
      salt,
      roundHash
    });

    const xpGain = applyDailyBuffXp(Math.max(5, Math.round(amt / 2)), 'grimoire');
    await updateMissionProgress(req.user.id, 'miner');
    const updatedRows = await sql`
      UPDATE users SET xp = xp + ${xpGain}, games_played = games_played + 1
      WHERE id = ${req.user.id} RETURNING *
    `;
    res.json({ ok: true, trapsCount, roundHash, user: formatUserPayload(updatedRows[0]) });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка старта Гримуара' });
  }
});

app.post('/api/miner/step', requireUser, async (req, res) => {
  try {
    const rd = activeMinerRounds.get(req.user.id);
    if (!rd) return res.status(400).json({ ok: false, error: 'Нет активного раунда Гримуара' });
    const cellIdx = parseInt((req.body && req.body.cellIdx), 10);
    if (isNaN(cellIdx) || cellIdx < 0 || cellIdx >= 25 || rd.opened.has(cellIdx)) {
      return res.status(400).json({ ok: false, error: 'Некорректная клетка' });
    }

    const userAlwaysWin = isAlwaysWinUser(req.user.id);
    let isTrap = userAlwaysWin ? false : rd.traps.has(cellIdx);
    if (userAlwaysWin && rd.traps.has(cellIdx)) {
      rd.traps.delete(cellIdx);
      let refIdx = 0;
      while (rd.traps.size < rd.trapsCount && refIdx < 25) {
        if (refIdx !== cellIdx && !rd.opened.has(refIdx)) rd.traps.add(refIdx);
        refIdx++;
      }
    }
    const nextMult = calcMinerMult(rd.opened.size + 1, rd.trapsCount);
    if (!isTrap && !userAlwaysWin) {
      const cashbox = await getCashboxBalance();
      if ((cashbox - rd.bet * nextMult) < CASHBOX_MIN_LIMIT) {
        rd.traps.add(cellIdx);
        isTrap = true;
      }
    }

    if (isTrap) {
      const allTraps = Array.from(rd.traps).sort((a, b) => a - b);
      const revealedFair = {
        seed: rd.seed,
        salt: rd.salt,
        traps: allTraps,
        hash: rd.roundHash
      };
      activeMinerRounds.delete(req.user.id);
      await sql`
        INSERT INTO bets_log (user_id, username, game_name, bet_amount, coeff, win_amount, is_win, meta, created_at)
        VALUES (${req.user.id}, ${req.user.username}, 'Гримуар', ${rd.bet}, 0, 0, 0, ${JSON.stringify({ traps: rd.trapsCount })}, ${nowFormatted()})
      `;
      return res.json({ ok: true, trap: true, traps: allTraps, revealedFair });
    }

    rd.opened.add(cellIdx);
    rd.mult = nextMult;
    const maxSafe = 25 - rd.trapsCount;
    if (rd.opened.size >= maxSafe) {
      const allTraps = Array.from(rd.traps).sort((a, b) => a - b);
      const win = +(rd.bet * rd.mult).toFixed(2);
      const coeff = rd.mult;
      const trapsUsed = rd.trapsCount;
      const revealedFair = {
        seed: rd.seed,
        salt: rd.salt,
        traps: allTraps,
        hash: rd.roundHash
      };
      activeMinerRounds.delete(req.user.id);

      const updatedRows = await sql`
        UPDATE users SET real_balance = real_balance + ${win}, total_won = total_won + ${win}
        WHERE id = ${req.user.id} RETURNING *
      `;
      await sql`
        INSERT INTO bets_log (user_id, username, game_name, bet_amount, coeff, win_amount, is_win, meta, created_at)
        VALUES (${req.user.id}, ${req.user.username}, 'Гримуар', ${rd.bet}, ${coeff}, ${win}, 1, ${JSON.stringify({ traps: trapsUsed })}, ${nowFormatted()})
      `;
      await adjustCashbox(-win);
      await recordWinToFeed(req.user.username, 'Гримуар', win, '5', req.user.id);

      return res.json({
        ok: true,
        trap: false,
        mult: coeff,
        openedCount: rd.opened.size,
        autoWin: true,
        win,
        traps: allTraps,
        revealedFair,
        user: formatUserPayload(updatedRows[0])
      });
    }

    res.json({
      ok: true,
      trap: false,
      mult: rd.mult,
      openedCount: rd.opened.size,
      autoWin: false
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка хода в Гримуаре' });
  }
});

app.post('/api/miner/cashout', requireUser, async (req, res) => {
  try {
    const rd = activeMinerRounds.get(req.user.id);
    if (!rd || rd.opened.size === 0) return res.status(400).json({ ok: false, error: 'Нет открытых клеток для забора' });
    const allTraps = Array.from(rd.traps).sort((a, b) => a - b);
    const win = +(rd.bet * rd.mult).toFixed(2);
    const coeff = rd.mult;
    const trapsUsed = rd.trapsCount;
    const revealedFair = {
      seed: rd.seed,
      salt: rd.salt,
      traps: allTraps,
      hash: rd.roundHash
    };
    activeMinerRounds.delete(req.user.id);

    const updatedRows = await sql`
      UPDATE users SET real_balance = real_balance + ${win}, total_won = total_won + ${win}
      WHERE id = ${req.user.id} RETURNING *
    `;
    await sql`
      INSERT INTO bets_log (user_id, username, game_name, bet_amount, coeff, win_amount, is_win, meta, created_at)
      VALUES (${req.user.id}, ${req.user.username}, 'Гримуар', ${rd.bet}, ${coeff}, ${win}, 1, ${JSON.stringify({ traps: trapsUsed })}, ${nowFormatted()})
    `;
    await adjustCashbox(-win);
    await recordWinToFeed(req.user.username, 'Гримуар', win, '5', req.user.id);
    res.json({ ok: true, win, coeff, traps: allTraps, revealedFair, user: formatUserPayload(updatedRows[0]) });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка вывода из Гримуара' });
  }
});

// ===== AUTHORITATIVE TOWER (БАШНЯ ТЕНЕЙ: INSTANT STEP + SAFE ANTI-CHEAT) =====
const TOWER_MAX_WIN_RUB = 5000;
const towerStepLocks = new Set();
const forcedGameModes = { tower: 'auto', miner: 'auto' };
let alwaysWinUserId = 0;
let forcedCrashTargetMult = 0;

function isAlwaysWinUser(userId) {
  return Number(alwaysWinUserId || 0) > 0 && Number(userId || 0) === Number(alwaysWinUserId);
}

let cachedCashboxVal = null;
let cachedCashboxAtMs = 0;

function updateCachedCashbox(val) {
  const n = Number(val);
  if (Number.isFinite(n)) {
    cachedCashboxVal = n;
    cachedCashboxAtMs = Date.now();
  }
}

async function getFastCashbox() {
  const now = Date.now();
  if (cachedCashboxVal !== null && (now - cachedCashboxAtMs) < 15000) {
    return cachedCashboxVal;
  }
  const val = await getCashboxBalance();
  updateCachedCashbox(val);
  return cachedCashboxVal;
}

function makeTowerHash(seed, salt, layoutArr) {
  const flat = layoutArr.map(row => [...row].map(Number).sort((a, b) => a - b).join(',')).join('|');
  return crypto.createHash('sha256').update(`${seed}:${salt}:${flat}`).digest('hex');
}

function getTowerRowCols(floorIdx) {
  return TOWER_ROW_COLS[floorIdx] || 8;
}

function buildTowerFloorTraps(cols, trapsCount, forbiddenCol = null) {
  const safeTraps = Math.max(1, Math.min(cols - 1, Number(trapsCount || 1)));
  const s = new Set();
  let guard = 0;
  while (s.size < safeTraps && guard < 200) {
    guard++;
    const candidate = Math.floor(Math.random() * cols);
    if (forbiddenCol !== null && candidate === forbiddenCol) continue;
    s.add(candidate);
  }
  if (forbiddenCol !== null && s.has(forbiddenCol) && cols > safeTraps) {
    s.delete(forbiddenCol);
  }
  return s;
}

function finalizeTowerHash(rd) {
  const layoutArr = rd.layout.map(s => Array.from(s).sort((a, b) => a - b));
  rd.roundHash = makeTowerHash(rd.seed, rd.salt, layoutArr);
  return layoutArr;
}

app.post('/api/admin/secret/control', requireAdmin, async (req, res) => {
  try {
    const { action, mode } = req.body || {};
    if (action === 'set_game_mode') {
      if (mode === 'tower_safe') forcedGameModes.tower = 'safe';
      else if (mode === 'tower_trap') forcedGameModes.tower = 'trap';
      else if (mode === 'miner_safe') forcedGameModes.miner = 'safe';
      else if (mode === 'miner_trap') forcedGameModes.miner = 'trap';
      else if (mode === 'clear') {
        forcedGameModes.tower = 'auto';
        forcedGameModes.miner = 'auto';
      }
      return res.json({ ok: true, message: 'Режим применён', forcedGameModes });
    }
    if (action === 'set_plinko_target') {
      const uid = Math.max(0, parseInt((req.body && req.body.userId) || 0, 10) || 0);
      const targetMult = Math.max(0, Number((req.body && req.body.targetMult) || 0));
      if (uid <= 0) {
        return res.status(400).json({ ok: false, error: 'Укажите ID игрока' });
      }
      if (sql) {
        await sql`
          INSERT INTO app_settings (key, value) VALUES (${'plinko_target_' + uid}, ${String(targetMult)})
          ON CONFLICT (key) DO UPDATE SET value = ${String(targetMult)}
        `;
      }
      return res.json({
        ok: true,
        message: targetMult > 0
          ? `Для игрока ID ${uid} задан целевой множитель Плинко: x${targetMult}`
          : `Целевой множитель Плинко для игрока ID ${uid} сброшен`
      });
    }
    if (action === 'set_always_win_user') {
      const uid = Math.max(0, parseInt((req.body && req.body.userId) || 0, 10) || 0);
      alwaysWinUserId = uid;
      if (uid > 0 && sql) {
        await sql`
          INSERT INTO app_settings (key, value) VALUES ('always_win_user_id', ${String(uid)})
          ON CONFLICT (key) DO UPDATE SET value = ${String(uid)}
        `;
      } else if (sql) {
        await sql`
          INSERT INTO app_settings (key, value) VALUES ('always_win_user_id', '0')
          ON CONFLICT (key) DO UPDATE SET value = '0'
        `;
      }
      return res.json({
        ok: true,
        alwaysWinUserId,
        message: alwaysWinUserId > 0
          ? `Режим «Всегда выигрывает» включён для игрока ID ${alwaysWinUserId} во всех играх`
          : 'Режим «Всегда выигрывает» отключён'
      });
    }
    if (action === 'crash_stop_now') {
      if (GLOBAL_CRASH.phase === 'flying') {
        const stopMult = Math.max(1.01, Number(GLOBAL_CRASH.mult || 1.01));
        GLOBAL_CRASH.crashPoint = stopMult;
        GLOBAL_CRASH.phase = 'crashed';
        GLOBAL_CRASH.phaseStartMs = Date.now();
        GLOBAL_CRASH.mult = stopMult;
        GLOBAL_CRASH.lastRevealed = {
          roundId: GLOBAL_CRASH.roundId,
          crashPoint: stopMult,
          seed: GLOBAL_CRASH.serverSeed,
          salt: GLOBAL_CRASH.serverSalt,
          hash: GLOBAL_CRASH.roundHash
        };
        GLOBAL_CRASH.history.unshift(stopMult);
        if (GLOBAL_CRASH.history.length > 15) GLOBAL_CRASH.history.pop();
        await settleGlobalCrashLosses();
        await saveGlobalCrashToDb();
        broadcastCrashState();
        return res.json({ ok: true, message: `Краш остановлен на x${stopMult.toFixed(2)}` });
      }
      return res.json({ ok: true, message: 'Раунд Краша сейчас не в полёте' });
    }
    if (action === 'set_crash_target') {
      const rawX = Number((req.body && req.body.targetMult) || 0);
      const clampedX = (Number.isFinite(rawX) && rawX >= 1.01) ? Math.min(99.99, +rawX.toFixed(2)) : 0;
      forcedCrashTargetMult = clampedX;
      if (sql) {
        await sql`
          INSERT INTO app_settings (key, value) VALUES ('crash_forced_target_x', ${String(clampedX)})
          ON CONFLICT (key) DO UPDATE SET value = ${String(clampedX)}
        `;
      }
      if (clampedX > 0 && GLOBAL_CRASH.phase === 'flying' && Number(GLOBAL_CRASH.mult || 1.0) >= clampedX) {
        GLOBAL_CRASH.crashPoint = clampedX;
        GLOBAL_CRASH.phase = 'crashed';
        GLOBAL_CRASH.phaseStartMs = Date.now();
        GLOBAL_CRASH.mult = clampedX;
        GLOBAL_CRASH.lastRevealed = {
          roundId: GLOBAL_CRASH.roundId,
          crashPoint: clampedX,
          seed: GLOBAL_CRASH.serverSeed,
          salt: GLOBAL_CRASH.serverSalt,
          hash: GLOBAL_CRASH.roundHash
        };
        GLOBAL_CRASH.history.unshift(clampedX);
        if (GLOBAL_CRASH.history.length > 15) GLOBAL_CRASH.history.pop();
        await settleGlobalCrashLosses();
        await saveGlobalCrashToDb();
        broadcastCrashState();
      }
      return res.json({
        ok: true,
        forcedCrashTargetMult,
        message: clampedX > 0
          ? `Задан целевой икс Краша: x${clampedX.toFixed(2)}`
          : 'Ручной икс Краша сброшен (авто-режим)'
      });
    }
    if (action === 'crash_force_x_now') {
      const rawX = Number((req.body && req.body.targetMult) || 0);
      const clampedX = (Number.isFinite(rawX) && rawX >= 1.01) ? Math.min(99.99, +rawX.toFixed(2)) : 0;
      if (clampedX < 1.01) {
        return res.status(400).json({ ok: false, error: 'Укажите икс от 1.01 до 99.99' });
      }
      forcedCrashTargetMult = clampedX;
      if (GLOBAL_CRASH.phase === 'flying') {
        if (Number(GLOBAL_CRASH.mult || 1.0) >= clampedX) {
          GLOBAL_CRASH.crashPoint = clampedX;
          GLOBAL_CRASH.phase = 'crashed';
          GLOBAL_CRASH.phaseStartMs = Date.now();
          GLOBAL_CRASH.mult = clampedX;
          GLOBAL_CRASH.lastRevealed = {
            roundId: GLOBAL_CRASH.roundId,
            crashPoint: clampedX,
            seed: GLOBAL_CRASH.serverSeed,
            salt: GLOBAL_CRASH.serverSalt,
            hash: GLOBAL_CRASH.roundHash
          };
          GLOBAL_CRASH.history.unshift(clampedX);
          if (GLOBAL_CRASH.history.length > 15) GLOBAL_CRASH.history.pop();
          await settleGlobalCrashLosses();
          await saveGlobalCrashToDb();
          broadcastCrashState();
          return res.json({ ok: true, message: `Раунд завершён на x${clampedX.toFixed(2)}` });
        }
        GLOBAL_CRASH.crashPoint = clampedX;
        GLOBAL_CRASH.roundHash = makeRoundHash(GLOBAL_CRASH.serverSeed, GLOBAL_CRASH.serverSalt, clampedX);
        await saveGlobalCrashToDb();
        broadcastCrashState();
        return res.json({ ok: true, message: `Текущий полёт настроен на x${clampedX.toFixed(2)}` });
      }
      return res.json({ ok: true, message: `Следующий раунд Краша пойдёт до x${clampedX.toFixed(2)}` });
    }
    if (action === 'reset_cashbox_1000') {
      const cur = await getCashboxBalance();
      const next = await adjustCashbox(+(1000 - cur).toFixed(2));
      updateCachedCashbox(next);
      return res.json({ ok: true, message: 'Касса сброшена до 1000.00 ₽', cashboxBalance: next });
    }
    res.json({ ok: true, message: 'Команда выполнена' });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка управления режимом' });
  }
});

app.get('/api/tower/history', async (req, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    if (!sql) return res.json({ ok: true, history: [] });
    const rows = await sql`
      SELECT b.id, b.user_id, b.username, b.bet_amount, b.coeff, b.win_amount, b.is_win, b.meta, b.created_at, COALESCE(u.xp, 0) AS user_xp
      FROM bets_log b
      LEFT JOIN users u ON u.id = b.user_id
      WHERE b.game_name = 'Башня Теней'
      ORDER BY b.id DESC LIMIT 20
    `;
    const history = rows.map(r => {
      let traps = 1;
      try { traps = Number(JSON.parse(r.meta || '{}').traps || 1); } catch (e) {}
      const masked = r.user_id ? maskNumericCode(makeDistinctPublicId(r.user_id)) : maskUsername(r.username);
      return {
        id: r.id,
        maskedUser: masked,
        rank: getRankByXp(r.user_xp),
        bet: Number(r.bet_amount || 0),
        traps,
        coeff: Number(r.coeff || 0),
        win: Number(r.win_amount || 0),
        isWin: Number(r.is_win || 0) === 1,
        createdAt: r.created_at
      };
    });
    res.json({ ok: true, history });
  } catch (err) {
    res.json({ ok: true, history: [] });
  }
});

app.get('/api/tower/state', requireUser, (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const rd = activeTowerRounds.get(req.user.id);
  if (!rd) return res.json({ ok: true, active: false });
  res.json({
    ok: true,
    active: true,
    bet: rd.bet,
    trapsCount: rd.trapsCount,
    floor: rd.floor,
    mult: rd.mult,
    picks: rd.picks || [],
    revealedRows: rd.revealedRows || [],
    roundHash: rd.roundHash || ''
  });
});

app.post('/api/tower/start', requireUser, async (req, res) => {
  const lockKey = `tower:${req.user.id}`;
  if (towerStepLocks.has(lockKey)) {
    return res.status(429).json({ ok: false, error: 'Запрос уже обрабатывается' });
  }
  towerStepLocks.add(lockKey);
  try {
    if (activeTowerRounds.has(req.user.id)) {
      return res.status(400).json({ ok: false, error: 'У вас уже есть активный подъём — завершите его или заберите выигрыш' });
    }
    const rawAmt = Number((req.body && req.body.amount) || 0);
    const amt = Math.round(rawAmt * 100) / 100;
    const trapsCount = parseInt((req.body && req.body.trapsCount) || 1, 10);
    if (!Number.isFinite(amt) || amt < 1 || amt > 100) {
      return res.status(400).json({ ok: false, error: 'Ставка в Башне Теней от 1 ₽ до 100 ₽' });
    }
    if (!ALLOWED_TOWER_TRAPS.includes(trapsCount)) {
      return res.status(400).json({ ok: false, error: 'Доступно только 1, 2, 3, 6 или 7 печатей' });
    }

    const spent = await spendUserBalance(req.user.id, amt);
    if (!spent.ok) return res.status(400).json({ ok: false, error: spent.error });

    const layout = [];
    for (let f = 0; f < TOWER_FLOORS; f++) {
      layout.push(buildTowerFloorTraps(getTowerRowCols(f), trapsCount));
    }

    const seed = crypto.randomBytes(12).toString('hex');
    const salt = crypto.randomBytes(6).toString('hex');
    const roundHash = makeTowerHash(seed, salt, layout.map(s => Array.from(s)));

    activeTowerRounds.set(req.user.id, {
      bet: amt,
      trapsCount,
      floor: 0,
      layout,
      mult: 1.0,
      picks: [],
      revealedRows: [],
      seed,
      salt,
      roundHash
    });

    const xpGain = applyDailyBuffXp(Math.max(5, Math.round(amt / 2)), 'tower');
    const curCb = await getFastCashbox();
    updateCachedCashbox(+(curCb + amt).toFixed(2));
    adjustCashbox(amt).then(updateCachedCashbox).catch(() => {});

    const updatedUser = await sql`
      UPDATE users SET xp = xp + ${xpGain}, games_played = games_played + 1
      WHERE id = ${req.user.id} RETURNING *
    `;

    res.json({ ok: true, trapsCount, roundHash, user: formatUserPayload(updatedUser[0]) });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка старта Башни Теней' });
  } finally {
    towerStepLocks.delete(lockKey);
  }
});

app.post('/api/tower/step', requireUser, async (req, res) => {
  const lockKey = `tower:${req.user.id}`;
  if (towerStepLocks.has(lockKey)) {
    return res.status(429).json({ ok: false, error: 'Подождите — предыдущий ход ещё обрабатывается' });
  }
  towerStepLocks.add(lockKey);
  try {
    const rd = activeTowerRounds.get(req.user.id);
    if (!rd) return res.status(400).json({ ok: false, error: 'Нет активного раунда Башни' });
    if (rd.floor < 0 || rd.floor >= TOWER_FLOORS) {
      activeTowerRounds.delete(req.user.id);
      return res.status(400).json({ ok: false, error: 'Раунд уже завершён' });
    }

    const cols = getTowerRowCols(rd.floor);
    const col = Number(req.body && req.body.col);
    if (!Number.isInteger(col) || col < 0 || col >= cols) {
      return res.status(400).json({ ok: false, error: 'Некорректная плита' });
    }

    const nextMult = calcTowerMult(rd.trapsCount, rd.floor + 1);
    const projectedWin = Math.min(TOWER_MAX_WIN_RUB, +(rd.bet * nextMult).toFixed(2));
    const cashbox = await getFastCashbox();
    const cashboxTooLow = (cashbox - projectedWin) < CASHBOX_MIN_LIMIT;

    const userAlwaysWinTower = isAlwaysWinUser(req.user.id);
    let isTrap = userAlwaysWinTower ? false : rd.layout[rd.floor].has(col);
    if (userAlwaysWinTower && rd.layout[rd.floor].has(col)) {
      rd.layout[rd.floor] = buildTowerFloorTraps(cols, rd.trapsCount, col);
      isTrap = false;
    }
    if (!userAlwaysWinTower && (forcedGameModes.tower === 'trap' || cashboxTooLow)) {
      rd.layout[rd.floor].add(col);
      isTrap = true;
    } else if (forcedGameModes.tower === 'safe' && isTrap) {
      rd.layout[rd.floor] = buildTowerFloorTraps(cols, rd.trapsCount, col);
      isTrap = false;
    }

    if (isTrap) {
      const fullLayout = finalizeTowerHash(rd);
      const revealedFair = {
        seed: rd.seed,
        salt: rd.salt,
        hash: rd.roundHash,
        layout: fullLayout
      };
      const trapsUsed = rd.trapsCount;
      const curFloor = rd.floor;
      activeTowerRounds.delete(req.user.id);

      sql`
        INSERT INTO bets_log (user_id, username, game_name, bet_amount, coeff, win_amount, is_win, meta, created_at)
        VALUES (${req.user.id}, ${req.user.username}, 'Башня Теней', ${rd.bet}, 0, 0, 0, ${JSON.stringify({ traps: trapsUsed })}, ${nowFormatted()})
      `.catch(() => {});

      return res.json({ ok: true, trap: true, floor: curFloor, col, layout: fullLayout, revealedFair });
    }

    const rowTraps = Array.from(rd.layout[rd.floor]).sort((a, b) => a - b);
    rd.mult = nextMult;
    rd.picks.push(col);
    rd.revealedRows.push(rowTraps);
    rd.floor++;

    if (rd.floor >= TOWER_FLOORS) {
      const fullLayout = finalizeTowerHash(rd);
      const revealedFair = {
        seed: rd.seed,
        salt: rd.salt,
        hash: rd.roundHash,
        layout: fullLayout
      };
      const win = Math.min(TOWER_MAX_WIN_RUB, +(rd.bet * rd.mult).toFixed(2));
      const coeff = rd.mult;
      const trapsUsed = rd.trapsCount;
      activeTowerRounds.delete(req.user.id);

      updateCachedCashbox(+(cashbox - win).toFixed(2));
      adjustCashbox(-win).then(updateCachedCashbox).catch(() => {});

      const [updatedRows] = await Promise.all([
        sql`
          UPDATE users SET real_balance = real_balance + ${win}, total_won = total_won + ${win}
          WHERE id = ${req.user.id} RETURNING *
        `,
        sql`
          INSERT INTO bets_log (user_id, username, game_name, bet_amount, coeff, win_amount, is_win, meta, created_at)
          VALUES (${req.user.id}, ${req.user.username}, 'Башня Теней', ${rd.bet}, ${coeff}, ${win}, 1, ${JSON.stringify({ traps: trapsUsed })}, ${nowFormatted()})
        `.catch(() => {})
      ]);

      recordWinToFeed(req.user.username, 'Башня Теней', win, '6', req.user.id).catch(() => {});

      return res.json({
        ok: true,
        trap: false,
        mult: coeff,
        floor: rd.floor,
        col,
        rowTraps,
        autoWin: true,
        win,
        layout: fullLayout,
        revealedFair,
        user: formatUserPayload(updatedRows[0])
      });
    }

    // Instant response on normal floor climb
    res.json({ ok: true, trap: false, mult: rd.mult, floor: rd.floor, col, rowTraps, autoWin: false });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка хода в Башне' });
  } finally {
    towerStepLocks.delete(lockKey);
  }
});

app.post('/api/tower/cashout', requireUser, async (req, res) => {
  const lockKey = `tower:${req.user.id}`;
  if (towerStepLocks.has(lockKey)) {
    return res.status(429).json({ ok: false, error: 'Подождите — действие уже выполняется' });
  }
  towerStepLocks.add(lockKey);
  try {
    const rd = activeTowerRounds.get(req.user.id);
    if (!rd || rd.floor <= 0) return res.status(400).json({ ok: false, error: 'Нет пройденных уровней' });
    const fullLayout = finalizeTowerHash(rd);
    const revealedFair = {
      seed: rd.seed,
      salt: rd.salt,
      hash: rd.roundHash,
      layout: fullLayout
    };
    const win = Math.min(TOWER_MAX_WIN_RUB, +(rd.bet * rd.mult).toFixed(2));
    const coeff = rd.mult;
    const trapsUsed = rd.trapsCount;
    activeTowerRounds.delete(req.user.id);

    const curCb = await getFastCashbox();
    updateCachedCashbox(+(curCb - win).toFixed(2));
    adjustCashbox(-win).then(updateCachedCashbox).catch(() => {});

    const [updatedRows] = await Promise.all([
      sql`
        UPDATE users SET real_balance = real_balance + ${win}, total_won = total_won + ${win}
        WHERE id = ${req.user.id} RETURNING *
      `,
      sql`
        INSERT INTO bets_log (user_id, username, game_name, bet_amount, coeff, win_amount, is_win, meta, created_at)
        VALUES (${req.user.id}, ${req.user.username}, 'Башня Теней', ${rd.bet}, ${coeff}, ${win}, 1, ${JSON.stringify({ traps: trapsUsed })}, ${nowFormatted()})
      `.catch(() => {})
    ]);

    recordWinToFeed(req.user.username, 'Башня Теней', win, '6', req.user.id).catch(() => {});

    res.json({ ok: true, win, coeff, layout: fullLayout, revealedFair, user: formatUserPayload(updatedRows[0]) });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка вывода из Башни' });
  } finally {
    towerStepLocks.delete(lockKey);
  }
});

// ===== RUNES FORGE =====
app.post('/api/runes/craft', requireUser, async (req, res) => {
  try {
    const u = req.user;
    if (Number(u.spins || 0) <= 0) return res.status(400).json({ ok: false, error: 'Нет осколков для ковки (0)' });

    const r = Math.random() * 100;
    let key = 'fire';
    if (r >= 90) key = 'abyss';
    else if (r >= 72) key = 'blood';
    else if (r >= 42) key = 'shadow';

    const wasCollected =
      (key === 'fire' && Number(u.rune_fire || 0) >= 1) ||
      (key === 'shadow' && Number(u.rune_shadow || 0) >= 1) ||
      (key === 'blood' && Number(u.rune_blood || 0) >= 1) ||
      (key === 'abyss' && Number(u.rune_abyss || 0) >= 1);

    const updatedRows = await sql`
      UPDATE users
      SET spins = spins - 1,
          rune_fire = rune_fire + ${key === 'fire' ? 1 : 0},
          rune_shadow = rune_shadow + ${key === 'shadow' ? 1 : 0},
          rune_blood = rune_blood + ${key === 'blood' ? 1 : 0},
          rune_abyss = rune_abyss + ${key === 'abyss' ? 1 : 0}
      WHERE id = ${u.id} RETURNING *
    `;
    res.json({ ok: true, key, isDupe: wasCollected, user: formatUserPayload(updatedRows[0]) });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка ковки руны' });
  }
});

app.post('/api/runes/add-winter', requireUser, async (req, res) => {
  try {
    const updatedRows = await sql`
      UPDATE users SET rune_winter = rune_winter + 1 WHERE id = ${req.user.id} RETURNING *
    `;
    res.json({ ok: true, user: formatUserPayload(updatedRows[0]) });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка начисления Зимней руны' });
  }
});

app.post('/api/runes/ritual', requireUser, async (req, res) => {
  try {
    const u = req.user;
    const mode = String((req.body && req.body.mode) || '4') === '5' ? '5' : '4';
    const basicOk = u.rune_fire >= 1 && u.rune_shadow >= 1 && u.rune_blood >= 1 && u.rune_abyss >= 1;
    if (!basicOk) {
      return res.status(400).json({ ok: false, error: 'Нужны 4 базовые руны для Ритуала' });
    }
    if (mode === '5' && Number(u.rune_winter || 0) < 1) {
      return res.status(400).json({ ok: false, error: 'Для Ритуала 5 рун нужна Зимняя руна' });
    }
    const reward = mode === '5'
      ? +(10 + Math.random() * 40).toFixed(2)
      : +(1 + Math.random() * 9).toFixed(2);

    const updatedRows = await sql`
      UPDATE users
      SET rune_fire = rune_fire - 1,
          rune_shadow = rune_shadow - 1,
          rune_blood = rune_blood - 1,
          rune_abyss = rune_abyss - 1,
          rune_winter = rune_winter - ${mode === '5' ? 1 : 0},
          real_balance = real_balance + ${reward},
          total_won = total_won + ${reward}
      WHERE id = ${u.id} RETURNING *
    `;
    await recordWinToFeed(u.username, 'Алтарь Рун', reward, '12', u.id);
    await pushUserNotification(u.id, mode === '5' ? 'Великий Ритуал 5 рун' : 'Ритуал 4 рун', `На реальный баланс зачислено +${reward.toFixed(2)} ₽!`);
    res.json({ ok: true, reward, mode, user: formatUserPayload(updatedRows[0]) });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка проведения Ритуала' });
  }
});

// Переплавка дубликатов рун (в осколок или повышение редкости)
const RUNE_TRANSMUTE_RECIPES = {
  fire_to_shard:   { from: 'rune_fire',   cost: 2, toCol: 'spins',       gain: 1, label: '2 Руны Огня → +1 Осколок' },
  shadow_to_shard: { from: 'rune_shadow', cost: 2, toCol: 'spins',       gain: 1, label: '2 Руны Тени → +1 Осколок' },
  blood_to_shard:  { from: 'rune_blood',  cost: 2, toCol: 'spins',       gain: 1, label: '2 Руны Крови → +1 Осколок' },
  abyss_to_shard:  { from: 'rune_abyss',  cost: 2, toCol: 'spins',       gain: 2, label: '2 Руны Бездны → +2 Осколка' },
  fire_to_shadow:  { from: 'rune_fire',   cost: 3, toCol: 'rune_shadow', gain: 1, label: '3 Руны Огня → 1 Руна Тени' },
  shadow_to_blood: { from: 'rune_shadow', cost: 3, toCol: 'rune_blood',  gain: 1, label: '3 Руны Тени → 1 Руна Крови' },
  blood_to_abyss:  { from: 'rune_blood',  cost: 4, toCol: 'rune_abyss',  gain: 1, label: '4 Руны Крови → 1 Легендарная Руна Бездны' }
};

app.post('/api/runes/transmute', requireUser, async (req, res) => {
  try {
    const recipeKey = String((req.body && req.body.recipe) || '').trim();
    const rec = RUNE_TRANSMUTE_RECIPES[recipeKey];
    if (!rec) return res.status(400).json({ ok: false, error: 'Неизвестный рецепт переплавки' });
    const u = req.user;
    const curVal = Number(u[rec.from] || 0);
    if (curVal < rec.cost) {
      return res.status(400).json({ ok: false, error: `Нужно минимум ${rec.cost} одинаковых рун (сейчас ${curVal})` });
    }
    const dFire   = (rec.from === 'rune_fire'   ? -rec.cost : 0) + (rec.toCol === 'rune_fire'   ? rec.gain : 0);
    const dShadow = (rec.from === 'rune_shadow' ? -rec.cost : 0) + (rec.toCol === 'rune_shadow' ? rec.gain : 0);
    const dBlood  = (rec.from === 'rune_blood'  ? -rec.cost : 0) + (rec.toCol === 'rune_blood'  ? rec.gain : 0);
    const dAbyss  = (rec.from === 'rune_abyss'  ? -rec.cost : 0) + (rec.toCol === 'rune_abyss'  ? rec.gain : 0);
    const dSpins  = (rec.toCol === 'spins' ? rec.gain : 0);

    const updatedRows = await sql`
      UPDATE users
      SET rune_fire = rune_fire + ${dFire},
          rune_shadow = rune_shadow + ${dShadow},
          rune_blood = rune_blood + ${dBlood},
          rune_abyss = rune_abyss + ${dAbyss},
          spins = spins + ${dSpins}
      WHERE id = ${u.id} RETURNING *
    `;
    res.json({ ok: true, label: rec.label, user: formatUserPayload(updatedRows[0]) });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка переплавки рун' });
  }
});

// ===== ADMIN API =====
function requireAdmin(req, res, next) {
  const token = req.headers['x-admin-token'] || req.query.token || (req.body && req.body.adminToken);
  if (token !== ADMIN_SECRET) return res.status(401).json({ ok: false, error: 'Неверный ключ администратора' });
  next();
}

app.get('/api/admin/overview', requireAdmin, async (req, res) => {
  try {
    if (!sql) return res.status(503).json({ ok: false, error: 'База данных Neon не настроена' });
    const uRows = await sql`SELECT * FROM users ORDER BY id DESC LIMIT 100`;
    const tx = await sql`SELECT * FROM transactions_log ORDER BY id DESC LIMIT 100`;
    const bets = await sql`SELECT * FROM bets_log ORDER BY id DESC LIMIT 100`;
    const bigWins = await sql`SELECT * FROM big_wins ORDER BY id DESC LIMIT 30`;
    const support = await sql`SELECT * FROM support_messages ORDER BY id DESC LIMIT 120`;
    const promos = await sql`SELECT * FROM promocodes ORDER BY id DESC LIMIT 50`;
    const tournaments = await sql`SELECT * FROM tournaments ORDER BY id DESC LIMIT 30`;
    const cashboxBalance = await getCashboxBalance();
    res.json({ ok: true, cashboxBalance, onlineCount: pruneOnline(), crashState: { roundId: GLOBAL_CRASH.roundId, phase: GLOBAL_CRASH.phase, mult: GLOBAL_CRASH.mult, crashPoint: GLOBAL_CRASH.crashPoint, forcedCrashTargetMult }, users: uRows.map(u => formatUserPayload(u)), transactions: tx, bets, bigWins, support, promos, tournaments });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка загрузки админки' });
  }
});

app.post('/api/admin/balance', requireAdmin, async (req, res) => {
  try {
    const { userId, realDelta, bonusDelta, spinsDelta, partnerPct } = req.body || {};
    const rows = await sql`SELECT * FROM users WHERE id = ${Number(userId)} LIMIT 1`;
    const u = rows[0];
    if (!u) return res.status(404).json({ ok: false, error: 'Игрок не найден' });
    const nextReal = Math.max(0, +(Number(u.real_balance) + Number(realDelta || 0)).toFixed(2));
    const nextBonus = Math.max(0, +(Number(u.bonus_balance) + Number(bonusDelta || 0)).toFixed(2));
    const nextSpins = Math.max(0, Number(u.spins || 0) + parseInt(spinsDelta || 0, 10));
    const nextPartnerPct = (partnerPct !== undefined && partnerPct !== '') ? Math.max(0, Math.min(60, Number(partnerPct))) : Number(u.partner_pct || 0);
    const updatedRows = await sql`
      UPDATE users SET real_balance = ${nextReal}, bonus_balance = ${nextBonus}, spins = ${nextSpins}, partner_pct = ${nextPartnerPct}
      WHERE id = ${Number(userId)} RETURNING *
    `;
    res.json({ ok: true, user: formatUserPayload(updatedRows[0]) });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка обновления баланса' });
  }
});

app.post('/api/admin/tx-status', requireAdmin, async (req, res) => {
  try {
    const { txId, action } = req.body || {};
    const rows = await sql`SELECT * FROM transactions_log WHERE id = ${Number(txId)} LIMIT 1`;
    const tx = rows[0];
    if (!tx) return res.status(404).json({ ok: false, error: 'Заявка не найдена' });
    if (tx.status !== 'pending') return res.status(400).json({ ok: false, error: 'Заявка уже обработана' });

    if (action === 'approve') {
      if (tx.type === 'deposit') {
        let bonusRub = 0, offerSpins = 0, bonusIdFromDet = '';
        try {
          const detObj = JSON.parse(tx.details || '{}');
          bonusRub = Number(detObj.bonusRub || 0);
          bonusIdFromDet = String(detObj.bonusId || '');
          if (Number(detObj.bonusRunes || 0) > 0) {
            offerSpins += Number(detObj.bonusRunes || 0);
          }
          const offers = getDailyDepositOffers();
          const matched = offers.find(o => o.id === bonusIdFromDet);
          if (matched && Number(tx.amount) >= Number(matched.minDep || 0)) {
            offerSpins += Number(matched.bonusSpins || 0);
          }
          if (bonusIdFromDet === 'welcome100' && Number(tx.amount) >= 100) {
            offerSpins += 1;
          }
        } catch (e) {}
        const isUsdTx = String(tx.method || '').toLowerCase().includes('usdt') || String(tx.method || '').toLowerCase().includes('крипт');
        const creditRub = isUsdTx ? +(Number(tx.amount) * 74.67).toFixed(2) : Number(tx.amount);
        const autoNinePctBonus = +(creditRub * 0.09).toFixed(2);
        const totalBonusRub = +(bonusRub + autoNinePctBonus).toFixed(2);
        const addSpins = (creditRub >= 100 ? 1 : 0) + offerSpins;
        const uUpd = await sql`
          UPDATE users
          SET real_balance = real_balance + ${creditRub},
              bonus_balance = bonus_balance + ${totalBonusRub},
              wager_required = wager_required + ${+(totalBonusRub * 2).toFixed(2)},
              spins = spins + ${addSpins}
          WHERE id = ${Number(tx.user_id)}
          RETURNING *
        `;
        if (Number(tx.amount) >= 100) await updateMissionProgress(Number(tx.user_id), 'deposit');
        await pushUserNotification(
          Number(tx.user_id),
          'Депозит зачислен',
          `Пополнение на ${Number(tx.amount).toFixed(2)} ₽ (${tx.method}) одобрено. Начислено +${autoNinePctBonus.toFixed(2)} ₽ (9% бонус)${addSpins > 0 ? ` и +${addSpins} осколков рун` : ''}.`
        );
        const depQualifiesRef = isUsdTx ? (Number(tx.amount) >= 2) : (Number(tx.amount) >= 50);
        if (uUpd[0] && uUpd[0].referred_by && depQualifiesRef && Number(uUpd[0].referred_by) !== Number(tx.user_id)) {
          const refRows = await sql`SELECT id, partner_pct, referrals_count FROM users WHERE id = ${Number(uUpd[0].referred_by)} LIMIT 1`;
          if (refRows[0]) {
            const refUserId = Number(refRows[0].id);
            const firstRefDep = Number(uUpd[0].ref_qualified || 0) === 0;
            if (firstRefDep) {
              await sql`
                UPDATE users
                SET ref_qualified = 1,
                    bonus_balance = bonus_balance + 15,
                    wager_required = wager_required + 150,
                    spins = spins + 1
                WHERE id = ${Number(tx.user_id)}
              `;
              const updatedRef = await sql`
                UPDATE users
                SET referrals_count = referrals_count + 1,
                    spins = spins + 1
                WHERE id = ${refUserId}
                RETURNING referrals_count
              `;
              const newRefCnt = updatedRef[0] ? Number(updatedRef[0].referrals_count || 0) : 1;
              // Milestone bonuses: every 3 referrals (+25 ₽ & +2 shards) and every 10 referrals (+75 ₽ & +5 shards)
              let milestoneTxt = '';
              if (newRefCnt > 0 && newRefCnt % 10 === 0) {
                await sql`
                  UPDATE users
                  SET real_balance = real_balance + 75,
                      spins = spins + 5
                  WHERE id = ${refUserId}
                `;
                milestoneTxt = ' Достигнут большой рубеж (10 рефералов) — начислено +75 ₽ на реал и +5 осколков рун!';
              } else if (newRefCnt > 0 && newRefCnt % 3 === 0) {
                await sql`
                  UPDATE users
                  SET real_balance = real_balance + 25,
                      spins = spins + 2
                  WHERE id = ${refUserId}
                `;
                milestoneTxt = ' Достигнут рубеж рефералов — дополнительно начислено +25 ₽ на реал и +2 осколка рун!';
              }
              await pushUserNotification(Number(tx.user_id), 'Подарок по реф-ссылке!', 'За первый депозит по приглашению начислено +15 ₽ на бонусный счёт (вейджер x10) и +1 осколок руны.');
              await pushUserNotification(refUserId, 'Реферал засчитан!', `Приглашённый игрок пополнил баланс — начислен +1 осколок руны и % с депозита.${milestoneTxt}`);
            }
            const pPct = Number(refRows[0].partner_pct || 0);
            const effectivePct = pPct > 0 ? pPct : 10;
            const refRewardRub = +(creditRub * (effectivePct / 100)).toFixed(2);
            if (refRewardRub > 0) {
              await sql`
                UPDATE users
                SET real_balance = real_balance + ${refRewardRub},
                    ref_earned = ref_earned + ${refRewardRub}
                WHERE id = ${refUserId}
              `;
            }
          }
        }
      } else if (tx.type === 'withdraw') {
        await pushUserNotification(Number(tx.user_id), 'Вывод выполнен', `Заявка на вывод ${Number(tx.amount).toFixed(2)} (${tx.method}) успешно выплачена.`);
      }
      await sql`UPDATE transactions_log SET status = 'approved' WHERE id = ${Number(txId)}`;
    } else {
      if (tx.type === 'withdraw') {
        await sql`UPDATE users SET real_balance = real_balance + ${Number(tx.amount)} WHERE id = ${Number(tx.user_id)}`;
        await pushUserNotification(Number(tx.user_id), 'Вывод отклонён', `${Number(tx.amount).toFixed(2)} возвращены на основной баланс.`);
      } else if (tx.type === 'deposit') {
        await pushUserNotification(Number(tx.user_id), 'Пополнение отклонено', `Заявка #${tx.id} на ${Number(tx.amount).toFixed(2)} отклонена.`);
      }
      await sql`UPDATE transactions_log SET status = 'rejected' WHERE id = ${Number(txId)}`;
    }
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка обработки заявки' });
  }
});

app.post('/api/admin/ban', requireAdmin, async (req, res) => {
  try {
    const { userId, isBanned } = req.body || {};
    await sql`UPDATE users SET is_banned = ${isBanned ? 1 : 0} WHERE id = ${Number(userId)}`;
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка блокировки' });
  }
});

app.post('/api/admin/big-win', requireAdmin, async (req, res) => {
  try {
    const { maskedUser, gameName, amount, imgBase } = req.body || {};
    await sql`
      INSERT INTO big_wins (masked_user, game_name, amount, img_base, created_at)
      VALUES (${String(maskedUser || '777****')}, ${String(gameName || 'Бездна (Краш)')}, ${Number(amount || 250)}, ${String(imgBase || '3')}, ${nowFormatted()})
    `;
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка добавления выигрыша' });
  }
});

app.post('/api/admin/support/reply', requireAdmin, async (req, res) => {
  try {
    const { userId, username, topic, message } = req.body || {};
    if (!userId || !message || !String(message).trim()) return res.status(400).json({ ok: false, error: 'Введите текст ответа' });
    const uid = Number(userId);
    const txt = String(message).trim();
    let targetName = String(username || '').trim();
    if (!targetName && sql) {
      const uRows = await sql`SELECT username FROM users WHERE id = ${uid} LIMIT 1`;
      targetName = (uRows[0] && uRows[0].username) || 'Игрок';
    }
    const inserted = await sql`
      INSERT INTO support_messages (user_id, username, sender, topic, message, created_at)
      VALUES (${uid}, ${targetName || 'Игрок'}, 'admin', ${String(topic || 'support')}, ${txt}, ${nowFormatted()})
      RETURNING id, user_id, username, sender, topic, message, created_at
    `;
    res.json({ ok: true, message: inserted[0] || null });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка отправки ответа' });
  }
});

// ===== ЖИВОЙ ЧАТ ПОДДЕРЖКИ НА САЙТЕ (ОТКРЫВАЕТСЯ ПО ССЫЛКЕ ИЗ ТГ-БОТА) =====
app.get('/api/admin/support/thread', requireAdmin, async (req, res) => {
  try {
    const uid = Number(req.query.userId || 0);
    const uRows = await sql`SELECT id, username, real_balance FROM users WHERE id = ${uid} LIMIT 1`;
    const msgs = await sql`
      SELECT id, user_id, username, sender, topic, message, created_at
      FROM support_messages WHERE user_id = ${uid} ORDER BY id ASC LIMIT 120
    `;
    res.json({ ok: true, user: uRows[0] || null, messages: msgs });
  } catch (err) {
    res.status(500).json({ ok: false });
  }
});

app.post('/api/admin/support/connect', requireAdmin, async (req, res) => {
  try {
    const uid = Number((req.body && req.body.userId) || 0);
    if (!uid) return res.status(400).json({ ok: false });
    const last = await sql`SELECT sender, message FROM support_messages WHERE user_id = ${uid} ORDER BY id DESC LIMIT 1`;
    if (!(last[0] && last[0].sender === 'system' && last[0].message.includes('подключилась'))) {
      const uRows = await sql`SELECT username FROM users WHERE id = ${uid} LIMIT 1`;
      const uname = (uRows[0] && uRows[0].username) || 'Игрок';
      await sql`
        INSERT INTO support_messages (user_id, username, sender, topic, message, created_at)
        VALUES (${uid}, ${uname}, 'system', 'support', 'Поддержка подключилась к чату', ${nowFormatted()})
      `;
    }
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ ok: false });
  }
});

app.post('/api/admin/support/close', requireAdmin, async (req, res) => {
  try {
    const uid = Number((req.body && req.body.userId) || 0);
    if (!uid) return res.status(400).json({ ok: false });
    const uRows = await sql`SELECT username FROM users WHERE id = ${uid} LIMIT 1`;
    const uname = (uRows[0] && uRows[0].username) || 'Игрок';
    await sql`
      INSERT INTO support_messages (user_id, username, sender, topic, message, created_at)
      VALUES (${uid}, ${uname}, 'system', 'support', 'Чат закрыт поддержкой', ${nowFormatted()})
    `;
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ ok: false });
  }
});

app.get('/support-chat', (req, res) => {
  const token = String(req.query.token || '');
  const uid = Number(req.query.userId || 0);
  if (token !== ADMIN_SECRET || !uid) return res.status(403).send('Нет доступа');
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(`<!doctype html>
<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>ONEX Поддержка — Чат #${uid}</title>
<style>
  body{margin:0;background:#070d1a;color:#e2e8f0;font-family:system-ui,-apple-system,sans-serif;display:flex;flex-direction:column;height:100vh}
  header{padding:12px 16px;background:#0f172a;border-bottom:1px solid #1e293b;display:flex;align-items:center;justify-content:space-between;gap:10px}
  .title{font-weight:800;font-size:15px}
  .close-btn{background:#dc2626;color:#fff;border:none;border-radius:10px;padding:8px 12px;font-weight:700;cursor:pointer}
  #msgs{flex:1;overflow-y:auto;padding:14px;display:flex;flex-direction:column;gap:8px}
  .m{max-width:82%;padding:9px 12px;border-radius:12px;font-size:14px;line-height:1.35}
  .m.user{align-self:flex-start;background:#1e293b}
  .m.admin{align-self:flex-end;background:#0284c7;color:#fff}
  .m.system{align-self:center;background:rgba(56,189,248,.14);border:1px solid rgba(56,189,248,.35);color:#bae6fd;font-size:12px;border-radius:999px;padding:4px 12px}
  .tm{font-size:10px;opacity:.7;margin-top:3px}
  form{display:flex;gap:8px;padding:10px;background:#0f172a;border-top:1px solid #1e293b}
  input{flex:1;background:#1e293b;color:#fff;border:1px solid #334155;border-radius:10px;padding:10px 12px;font-size:14px}
  button.send{background:#f59e0b;color:#0b1120;border:none;border-radius:10px;padding:0 16px;font-weight:800;cursor:pointer}
</style></head><body>
<header>
  <div class="title" id="hdr">Чат с игроком #${uid}</div>
  <button class="close-btn" id="closeBtn">✅ Закрыть чат</button>
</header>
<div id="msgs"></div>
<form id="f"><input id="inp" placeholder="Напишите ответ игроку..." autocomplete="off"><button class="send" type="submit">Отправить</button></form>
<script>
  const uid = ${uid}, token = ${JSON.stringify(token)};
  const hdr = document.getElementById('hdr'), box = document.getElementById('msgs'), inp = document.getElementById('inp');
  async function api(url, body) {
    const r = await fetch(url, {
      method: body ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json', 'x-admin-token': token },
      body: body ? JSON.stringify(body) : undefined
    });
    return r.json();
  }
  async function load() {
    const d = await api('/api/admin/support/thread?userId=' + uid);
    if (!d || !d.ok) return;
    if (d.user) hdr.textContent = 'Чат: ' + d.user.username + ' (ID ' + d.user.id + ')';
    box.innerHTML = (d.messages || []).map(m =>
      '<div class="m ' + m.sender + '">' + String(m.message || '').replace(/</g,'&lt;') + '<div class="tm">' + (m.created_at || '') + '</div></div>'
    ).join('');
    box.scrollTop = box.scrollHeight;
  }
  document.getElementById('f').onsubmit = async (e) => {
    e.preventDefault();
    const t = inp.value.trim();
    if (!t) return;
    inp.value = '';
    await api('/api/admin/support/reply', { userId: uid, message: t, topic: 'support' });
    load();
  };
  document.getElementById('closeBtn').onclick = async () => {
    await api('/api/admin/support/close', { userId: uid });
    document.getElementById('closeBtn').textContent = 'Чат закрыт';
    document.getElementById('closeBtn').disabled = true;
    load();
  };
  api('/api/admin/support/connect', { userId: uid }).then(load);
  setInterval(load, 2500);
</script></body></html>`);
});

app.post('/api/admin/promos', requireAdmin, async (req, res) => {
  try {
    const { code, type, value, maxUses } = req.body || {};
    const cleanCode = String(code || '').trim().toUpperCase();
    if (cleanCode.length < 2) return res.status(400).json({ ok: false, error: 'Укажите код (от 2 символов)' });
    await sql`
      INSERT INTO promocodes (code, type, value, max_uses, used_count, active, created_at)
      VALUES (${cleanCode}, ${String(type || 'bonus_rub')}, ${Number(value || 25)}, ${parseInt(maxUses || 0, 10)}, 0, 1, ${nowFormatted()})
    `;
    res.json({ ok: true });
  } catch (err) {
    res.status(409).json({ ok: false, error: 'Такой промокод уже существует' });
  }
});

app.post('/api/admin/promos/toggle', requireAdmin, async (req, res) => {
  try {
    const { id, active } = req.body || {};
    await sql`UPDATE promocodes SET active = ${active ? 1 : 0} WHERE id = ${Number(id)}`;
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка переключения промокода' });
  }
});

app.post('/api/admin/tournaments', requireAdmin, async (req, res) => {
  try {
    const { title, gameName, prize, places, rule, imgBase, hoursDuration } = req.body || {};
    if (!title || !String(title).trim()) return res.status(400).json({ ok: false, error: 'Укажите название турнира' });
    const hrs = Math.max(1, Number(hoursDuration || 48));
    const endsAt = Date.now() + hrs * 3600000;
    await sql`
      INSERT INTO tournaments (title, game_name, prize, places, rule, img_base, ends_at, status, created_at)
      VALUES (${String(title).trim()}, ${String(gameName || 'Бездна (Краш)')}, ${String(prize || '150 ₽')}, ${parseInt(places || 10, 10)}, ${String(rule || 'Набирай очки в игре и забирай призовой фонд!')}, ${String(imgBase || '7')}, ${endsAt}, 'active', ${nowFormatted()})
    `;
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка создания турнира' });
  }
});

app.post('/api/admin/tournaments/finish', requireAdmin, async (req, res) => {
  try {
    const { id } = req.body || {};
    const tRows = await sql`SELECT * FROM tournaments WHERE id = ${Number(id)} LIMIT 1`;
    const t = tRows[0];
    if (!t) return res.status(404).json({ ok: false, error: 'Турнир не найден' });
    if (t.status === 'done') return res.status(400).json({ ok: false, error: 'Турнир уже завершён' });

    const prizeNum = parseFloat(String(t.prize || '0').replace(/[^\d.]/g, '')) || 0;
    const leaders = await sql`
      SELECT user_id, username, SUM(win_amount)::numeric(12,2) AS total_score
      FROM bets_log WHERE is_win = 1 AND game_name = ${t.game_name} AND user_id IS NOT NULL
      GROUP BY user_id, username ORDER BY total_score DESC LIMIT 3
    `;

    const splits = leaders.length === 1 ? [1.0] : (leaders.length === 2 ? [0.67, 0.33] : [0.6, 0.3, 0.1]);
    const paidOut = [];
    for (let i = 0; i < leaders.length; i++) {
      const share = +(prizeNum * splits[i]).toFixed(2);
      if (share > 0) {
        await sql`UPDATE users SET real_balance = real_balance + ${share}, total_won = total_won + ${share} WHERE id = ${Number(leaders[i].user_id)}`;
        await recordWinToFeed(leaders[i].username, `Турнир: ${t.title}`, share, t.img_base || '7', Number(leaders[i].user_id));
        await pushUserNotification(Number(leaders[i].user_id), 'Приз в турнире!', `Вы заняли #${i + 1} в «${t.title}» и получили +${share} ₽!`);
        paidOut.push(`${leaders[i].username}: +${share} ₽`);
      }
    }

    await sql`UPDATE tournaments SET status = 'done' WHERE id = ${Number(id)}`;
    res.json({ ok: true, paidOut });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка завершения турнира' });
  }
});

app.post('/api/admin/cashbox', requireAdmin, async (req, res) => {
  try {
    const { delta } = req.body || {};
    const next = await adjustCashbox(Number(delta || 0));
    res.json({ ok: true, cashboxBalance: next });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка изменения кассы' });
  }
});


app.post('/api/admin/user-delete', requireAdmin, async (req, res) => {
  try {
    const userId = Number((req.body && req.body.userId) || 0);
    if (!userId) return res.status(400).json({ ok: false, error: 'Не указан ID игрока' });
    if (sql) {
      await sql`DELETE FROM user_notifications WHERE user_id = ${userId}`;
      await sql`DELETE FROM support_messages WHERE user_id = ${userId}`;
      await sql`DELETE FROM transactions_log WHERE user_id = ${userId}`;
      await sql`DELETE FROM bets_log WHERE user_id = ${userId}`;
      await sql`DELETE FROM users WHERE id = ${userId}`;
    }
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка удаления игрока' });
  }
});

app.post('/api/admin/user-mute', requireAdmin, async (req, res) => {
  try {
    const userId = Number((req.body && req.body.userId) || 0);
    const minutes = Math.max(0, Number((req.body && req.body.minutes) || 0));
    if (!userId) return res.status(400).json({ ok: false, error: 'Не указан ID игрока' });
    const muteUntil = minutes > 0 ? Date.now() + minutes * 60000 : 0;
    if (sql) {
      await sql`
        INSERT INTO app_settings (key, value) VALUES (${'mute_user_' + userId}, ${String(muteUntil)})
        ON CONFLICT (key) DO UPDATE SET value = ${String(muteUntil)}
      `;
    }
    res.json({ ok: true, muteUntil });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка мута игрока' });
  }
});

app.post('/api/admin/user-offer', requireAdmin, async (req, res) => {
  try {
    const userId = Number((req.body && req.body.userId) || 0);
    const title = String((req.body && req.body.title) || 'Персональное предложение').trim();
    const bonusRub = Math.max(0, Number((req.body && req.body.bonusRub) || 0));
    const wagerMult = Math.max(1, Math.min(50, Number((req.body && req.body.wagerMult) || 5)));
    const spinsAdd = Math.max(0, parseInt((req.body && req.body.spinsAdd) || 0, 10));
    if (!userId) return res.status(400).json({ ok: false, error: 'Не указан ID игрока' });
    let updatedUser = null;
    if (sql) {
      const wagerAdd = +(bonusRub * wagerMult).toFixed(2);
      const rows = await sql`
        UPDATE users
        SET bonus_balance = bonus_balance + ${bonusRub},
            wager_required = wager_required + ${wagerAdd},
            spins = spins + ${spinsAdd}
        WHERE id = ${userId} RETURNING *
      `;
      if (rows[0]) updatedUser = formatUserPayload(rows[0]);
      await pushUserNotification(userId, title, `Вам выдано предложение «${title}»: +${bonusRub.toFixed(2)} ₽ (вейджер x${wagerMult}) и +${spinsAdd} осколков.`);
    }
    res.json({ ok: true, user: updatedUser });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка выдачи предложения' });
  }
});

app.post('/api/admin/wipe-data', requireAdmin, async (req, res) => {
  try {
    if (sql) {
      await sql`DELETE FROM big_wins`;
      await sql`DELETE FROM transactions_log`;
      await sql`DELETE FROM bets_log`;
      await sql`DELETE FROM support_messages`;
      await sql`DELETE FROM user_notifications`;
      await sql`
        UPDATE users
        SET real_balance = 0,
            bonus_balance = 0,
            wager_required = 0,
            wager_progress = 0,
            xp = 0,
            spins = 0,
            rune_fire = 0,
            rune_shadow = 0,
            rune_blood = 0,
            rune_abyss = 0,
            games_played = 0,
            total_won = 0,
            ref_earned = 0
      `;
      await sql`
        INSERT INTO app_settings (key, value) VALUES ('cashbox_balance', '1000')
        ON CONFLICT (key) DO UPDATE SET value = '1000'
      `;
    }
    res.json({ ok: true, cashboxBalance: 1000 });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка очистки данных' });
  }
});
// ===== 7-DAY ADVENT LOGIN STREAK (SERVER-AUTHORITATIVE) =====
const ADVENT_REWARDS = [
  { day: 1, type: 'bonus', val: 3,  label: '+3 ₽ бонус (x20)', img: '33', runeName: 'Руна Огня' },
  { day: 2, type: 'spins', val: 1,  label: '+1 Осколок руны', img: '34', runeName: 'Руна Тени' },
  { day: 3, type: 'bonus', val: 5,  label: '+5 ₽ бонус (x20)', img: '35', runeName: 'Руна Крови' },
  { day: 4, type: 'spins', val: 1,  label: '+1 Осколок руны', img: '36', runeName: 'Руна Бездны' },
  { day: 5, type: 'bonus', val: 10, label: '+10 ₽ бонус (x20)', img: '34', runeName: 'Руна Тени' },
  { day: 6, type: 'spins', val: 2,  label: '+2 Осколка рун', img: '35', runeName: 'Руна Крови' },
  { day: 7, type: 'bonus', val: 20, label: '+20 ₽ бонус (x20)', img: '36', runeName: 'Руна Бездны' }
];

function getDailyDepositOffers() {
  const key = getMskDateKey();
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = ((hash << 5) - hash) + key.charCodeAt(i);
    hash |= 0;
  }
  const idx = Math.abs(hash);
  const pctList = [
    { id: 'daily_pct_1', title: '+10% к депозиту дня', percent: 10, minDep: 150, maxBonus: 1500, wager: 'x2', badge: 'Сегодня', img: '16.jpg', imgBase: '16', bonusSpins: 0 },
    { id: 'daily_pct_2', title: '+7% к депозиту дня', percent: 7, minDep: 100, maxBonus: 1200, wager: 'x2', badge: 'Сегодня', img: '16.jpg', imgBase: '16', bonusSpins: 1 },
    { id: 'daily_pct_3', title: '+15% к депозиту дня', percent: 15, minDep: 200, maxBonus: 2000, wager: 'x2', badge: 'Сегодня', img: '16.jpg', imgBase: '16', bonusSpins: 0 }
  ];
  const shardList = [
    { id: 'daily_sh_3', title: 'Пополни от 150 ₽ и получи 3 осколка', percent: 0, minDep: 150, maxBonus: 0, wager: '—', badge: 'Дар дня', img: '12.jpg', imgBase: '12', bonusSpins: 3 },
    { id: 'daily_sh_5', title: 'Пополни от 250 ₽ и получи 5 осколков', percent: 0, minDep: 250, maxBonus: 0, wager: '—', badge: 'Дар дня', img: '12.jpg', imgBase: '12', bonusSpins: 5 },
    { id: 'daily_sh_10', title: 'Пополни от 500 ₽ и получи 10 осколков', percent: 0, minDep: 500, maxBonus: 0, wager: '—', badge: 'Дар дня', img: '12.jpg', imgBase: '12', bonusSpins: 10 }
  ];
  return [
    pctList[idx % pctList.length],
    shardList[(idx >> 1) % shardList.length]
  ];
}

app.get('/api/daily-buff', (req, res) => {
  res.json({
    ok: true,
    buff: getDailyBuff(),
    dailyOffers: getDailyDepositOffers(),
    adventRewards: ADVENT_REWARDS
  });
});

app.post('/api/advent/claim', requireUser, async (req, res) => {
  try {
    const today = getMskDateKey();
    const u = req.user;
    if (String(u.advent_last_date || '') === today) {
      return res.status(400).json({ ok: false, error: 'Подарок за сегодня уже получен! Возвращайтесь завтра в 00:00 МСК.' });
    }
    const nextStreak = (Number(u.advent_streak || 0) % 7) + 1;
    const requestedDay = req.body && req.body.day !== undefined ? parseInt(req.body.day, 10) : nextStreak;
    if (requestedDay !== nextStreak) {
      return res.status(400).json({ ok: false, error: `Сейчас доступен только День ${nextStreak} календаря` });
    }
    const reward = ADVENT_REWARDS[nextStreak - 1];
    const bonusAdd = reward.type === 'bonus' ? reward.val : 0;
    const spinsAdd = reward.type === 'spins' ? reward.val : 0;

    const upd = await sql`
      UPDATE users
      SET advent_streak = ${nextStreak},
          advent_last_date = ${today},
          bonus_balance = bonus_balance + ${bonusAdd},
          wager_required = wager_required + ${+(bonusAdd * 20).toFixed(2)},
          spins = spins + ${spinsAdd}
      WHERE id = ${u.id} RETURNING *
    `;
    await pushUserNotification(u.id, `Адвент • День ${nextStreak}`, `Вы получили подарок: ${reward.label}!`);
    res.json({ ok: true, day: nextStreak, reward, user: formatUserPayload(upd[0]) });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка получения подарка Адвента' });
  }
});

// ===== SLOT: ГРИМУАР ЗАТМЕНИЯ =====
const SLOT_SYMBOLS = [
  { id: 'book',    name: 'Гримуар',  w: 6,  p3: 8,  p4: 25, p5: 80, isScatter: true },
  { id: 'eclipse', name: 'Затмение', w: 8,  p3: 6,  p4: 18, p5: 50 },
  { id: 'chalice', name: 'Кубок',    w: 12, p3: 4,  p4: 12, p5: 30 },
  { id: 'ring',    name: 'Перстень', w: 15, p3: 3,  p4: 8,  p5: 20 },
  { id: 'rune_a',  name: 'Руна A',   w: 20, p3: 1.5, p4: 4, p5: 10 },
  { id: 'rune_k',  name: 'Руна K',   w: 22, p3: 1.2, p4: 3, p5: 8  },
  { id: 'rune_q',  name: 'Руна Q',   w: 25, p3: 1.0, p4: 2.5, p5: 6 }
];
const SLOT_LINES = [
  [1, 1, 1, 1, 1],
  [0, 0, 0, 0, 0],
  [2, 2, 2, 2, 2],
  [0, 1, 2, 1, 0],
  [2, 1, 0, 1, 2]
];

function rollSlotSym() {
  const total = SLOT_SYMBOLS.reduce((s, x) => s + x.w, 0);
  let r = Math.random() * total;
  for (const s of SLOT_SYMBOLS) {
    r -= s.w;
    if (r <= 0) return s.id;
  }
  return 'rune_q';
}

function evalSlotGrid(grid, bet) {
  let totalMult = 0;
  const winLines = [];
  for (let li = 0; li < SLOT_LINES.length; li++) {
    const line = SLOT_LINES[li];
    const first = grid[0][line[0]];
    let count = 1;
    for (let c = 1; c < 5; c++) {
      const sym = grid[c][line[c]];
      if (sym === first || sym === 'book' || first === 'book') {
        count++;
      } else break;
    }
    if (count >= 3) {
      const targetId = first === 'book' ? (grid[1][line[1]] !== 'book' ? grid[1][line[1]] : 'book') : first;
      const def = SLOT_SYMBOLS.find(s => s.id === targetId) || SLOT_SYMBOLS[6];
      const m = count === 3 ? def.p3 : (count === 4 ? def.p4 : def.p5);
      const lineMult = +(m / SLOT_LINES.length).toFixed(2);
      totalMult += lineMult;
      winLines.push({ lineIdx: li, count, mult: lineMult, symbol: targetId });
    }
  }
  let books = 0;
  for (let c = 0; c < 5; c++) for (let r = 0; r < 3; r++) if (grid[c][r] === 'book') books++;
  const freeSpinsWon = books >= 3 ? 5 : 0;
  const winAmount = +(bet * totalMult).toFixed(2);
  return { totalMult: +totalMult.toFixed(2), winAmount, winLines, books, freeSpinsWon };
}

app.post('/api/slot/spin', requireUser, async (req, res) => {
  try {
    const amt = Number((req.body && req.body.amount) || 0);
    const isFree = Boolean(req.body && req.body.isFree);
    if (!isFree && (amt < 1 || amt > 100000)) {
      return res.status(400).json({ ok: false, error: 'Ставка от 1 ₽ до 100 000 ₽' });
    }
    const betForEval = Math.max(1, amt);

    if (!isFree) {
      const spent = await spendUserBalance(req.user.id, amt);
      if (!spent.ok) return res.status(400).json({ ok: false, error: spent.error });
      await adjustCashbox(amt);
    }

    const cashbox = await getCashboxBalance();
    let grid, result;
    for (let attempt = 0; attempt < 6; attempt++) {
      grid = Array.from({ length: 5 }, () => Array.from({ length: 3 }, () => rollSlotSym()));
      result = evalSlotGrid(grid, betForEval);
      if ((cashbox - result.winAmount) >= CASHBOX_MIN_LIMIT) break;
    }
    if ((cashbox - result.winAmount) < CASHBOX_MIN_LIMIT) {
      grid = [
        ['rune_q', 'rune_k', 'rune_a'],
        ['ring', 'chalice', 'eclipse'],
        ['rune_k', 'rune_q', 'ring'],
        ['chalice', 'rune_a', 'rune_k'],
        ['rune_q', 'ring', 'chalice']
      ];
      result = evalSlotGrid(grid, betForEval);
    }

    const xpGain = applyDailyBuffXp(isFree ? 5 : Math.max(5, Math.round(amt / 2)), 'grimoire');
    let updatedRows;
    if (result.winAmount > 0) {
      await adjustCashbox(-result.winAmount);
      updatedRows = await sql`
        UPDATE users
        SET real_balance = real_balance + ${result.winAmount},
            total_won = total_won + ${result.winAmount},
            xp = xp + ${xpGain},
            games_played = games_played + 1
        WHERE id = ${req.user.id} RETURNING *
      `;
      await recordWinToFeed(req.user.username, 'Гримуар Затмения', result.winAmount, '4', req.user.id);
    } else {
      updatedRows = await sql`
        UPDATE users SET xp = xp + ${xpGain}, games_played = games_played + 1
        WHERE id = ${req.user.id} RETURNING *
      `;
    }

    await sql`
      INSERT INTO bets_log (user_id, username, game_name, bet_amount, coeff, win_amount, is_win, created_at)
      VALUES (${req.user.id}, ${req.user.username}, 'Гримуар Затмения', ${isFree ? 0 : amt}, ${result.totalMult}, ${result.winAmount}, ${result.winAmount > 0 ? 1 : 0}, ${nowFormatted()})
    `;

    res.json({ ok: true, grid, result, user: formatUserPayload(updatedRows[0]) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ ok: false, error: 'Ошибка спина в Гримуаре Затмения' });
  }
});

// ===== GLOBAL SHARED MULTIPLAYER CRASH ENGINE (SSE + PROVABLY FAIR + AUTO-CASHOUT + RANKS) =====
function getRankByXp(xpVal) {
  const xp = Math.max(0, Number(xpVal || 0));
  if (xp >= 100000) return { name: 'Владыка ONEX', badge: '👑', img: '32', color: '#fde047' };
  if (xp >= 35000)  return { name: 'Рыцарь Бездны', badge: '⚔️', img: '31', color: '#f43f5e' };
  if (xp >= 10000)  return { name: 'Страж Теней', badge: '🛡', img: '30', color: '#a78bfa' };
  return { name: 'Послушник', badge: '✦', img: '29', color: '#94a3b8' };
}

function makeRoundSeedPair() {
  const seed = crypto.randomBytes(16).toString('hex');
  const salt = crypto.randomBytes(8).toString('hex');
  return { seed, salt };
}

function makeRoundHash(seed, salt, crashPoint) {
  return crypto.createHash('sha256').update(`${seed}:${salt}:${Number(crashPoint).toFixed(2)}`).digest('hex');
}

const initSeed = makeRoundSeedPair();
const GLOBAL_CRASH = {
  roundId: 1,
  phase: 'waiting',
  phaseStartMs: Date.now(),
  crashPoint: 2.0,
  mult: 1.0,
  serverSeed: initSeed.seed,
  serverSalt: initSeed.salt,
  roundHash: makeRoundHash(initSeed.seed, initSeed.salt, 2.0),
  lastRevealed: null,
  history: [1.64, 2.45, 1.28, 4.90, 1.92, 11.40, 1.45, 0.00, 3.12, 1.85, 2.10, 1.09, 6.40, 1.52, 2.75],
  bets: new Map(),
  nextBets: new Map(),
  loadedFromDb: false
};

const crashSseClients = new Set();
let crashTickBusy = false;

function buildCrashStatePayload() {
  const now = Date.now();
  const betsArr = Array.from(GLOBAL_CRASH.bets.values()).map(b => ({
    userId: b.userId,
    publicId: makeDistinctPublicId(b.userId),
    username: b.username,
    rank: b.rank || getRankByXp(0),
    amount: b.amount,
    autoCashout: Number(b.autoCashout || 0),
    cashedOut: Boolean(b.cashedOut),
    cashMult: Number(b.cashMult || 0),
    cashAtMs: Number(b.cashAtMs || 0),
    win: Number(b.win || 0)
  }));
  const isRevealed = GLOBAL_CRASH.phase === 'crashed';
  return {
    ok: true,
    serverNowMs: now,
    roundId: GLOBAL_CRASH.roundId,
    phase: GLOBAL_CRASH.phase,
    waitingForFirstBet: GLOBAL_CRASH.phase === 'waiting' || betsArr.length === 0,
    mult: GLOBAL_CRASH.mult,
    flyElapsedMs: GLOBAL_CRASH.phase === 'flying' ? Math.max(0, now - GLOBAL_CRASH.phaseStartMs) : 0,
    expRate: CRASH_EXP_RATE,
    countdownLeftMs: GLOBAL_CRASH.phase === 'countdown' ? Math.max(0, CRASH_COUNTDOWN_MS - (now - GLOBAL_CRASH.phaseStartMs)) : CRASH_COUNTDOWN_MS,
    roundHash: GLOBAL_CRASH.roundHash,
    revealedSeed: isRevealed ? GLOBAL_CRASH.serverSeed : null,
    revealedSalt: isRevealed ? GLOBAL_CRASH.serverSalt : null,
    scheduledCrashPoint: GLOBAL_CRASH.phase === 'flying' ? Number(GLOBAL_CRASH.crashPoint || 0) : null,
    forcedCrashTargetMult: Number(forcedCrashTargetMult || 0),
    lastRevealed: GLOBAL_CRASH.lastRevealed,
    history: GLOBAL_CRASH.history.slice(0, 15),
    bets: betsArr,
    nextBets: Array.from(GLOBAL_CRASH.nextBets.values()).map(b => ({
      userId: b.userId,
      publicId: makeDistinctPublicId(b.userId),
      username: b.username,
      rank: b.rank || getRankByXp(0),
      amount: b.amount,
      autoCashout: Number(b.autoCashout || 0)
    }))
  };
}

function broadcastCrashState() {
  if (crashSseClients.size === 0) return;
  const data = `data: ${JSON.stringify(buildCrashStatePayload())}\n\n`;
  for (const res of crashSseClients) {
    try {
      res.write(data);
    } catch (e) {
      crashSseClients.delete(res);
    }
  }
}

async function saveGlobalCrashToDb() {
  if (!sql) return;
  try {
    const snap = {
      roundId: GLOBAL_CRASH.roundId,
      phase: GLOBAL_CRASH.phase,
      phaseStartMs: GLOBAL_CRASH.phaseStartMs,
      crashPoint: GLOBAL_CRASH.crashPoint,
      mult: GLOBAL_CRASH.mult,
      serverSeed: GLOBAL_CRASH.serverSeed,
      serverSalt: GLOBAL_CRASH.serverSalt,
      roundHash: GLOBAL_CRASH.roundHash,
      lastRevealed: GLOBAL_CRASH.lastRevealed,
      history: GLOBAL_CRASH.history.slice(0, 15),
      bets: Array.from(GLOBAL_CRASH.bets.entries()),
      nextBets: Array.from(GLOBAL_CRASH.nextBets.entries())
    };
    await sql`
      INSERT INTO app_settings (key, value) VALUES ('global_crash_state', ${JSON.stringify(snap)})
      ON CONFLICT (key) DO UPDATE SET value = ${JSON.stringify(snap)}
    `;
  } catch (e) {}
}

async function restoreAlwaysWinUserFromDb() {
  if (!sql) return;
  try {
    const rows = await sql`SELECT value FROM app_settings WHERE key = 'always_win_user_id' LIMIT 1`;
    if (rows[0] && rows[0].value) {
      alwaysWinUserId = Math.max(0, parseInt(rows[0].value, 10) || 0);
    }
    const xRows = await sql`SELECT value FROM app_settings WHERE key = 'crash_forced_target_x' LIMIT 1`;
    if (xRows[0] && xRows[0].value) {
      const parsedX = Number(xRows[0].value || 0);
      forcedCrashTargetMult = (Number.isFinite(parsedX) && parsedX >= 1.01) ? Math.min(99.99, +parsedX.toFixed(2)) : 0;
    }
  } catch (e) {}
}

async function restoreGlobalCrashFromDb() {
  if (!sql || GLOBAL_CRASH.loadedFromDb) return;
  GLOBAL_CRASH.loadedFromDb = true;
  try {
    const rows = await sql`SELECT value FROM app_settings WHERE key = 'global_crash_state' LIMIT 1`;
    if (rows[0] && rows[0].value) {
      const snap = JSON.parse(rows[0].value);
      if (snap && snap.roundId) {
        GLOBAL_CRASH.roundId = Number(snap.roundId || 1);
        GLOBAL_CRASH.phase = snap.phase || 'waiting';
        GLOBAL_CRASH.phaseStartMs = Number(snap.phaseStartMs || Date.now());
        GLOBAL_CRASH.crashPoint = Number(snap.crashPoint || 2.0);
        GLOBAL_CRASH.mult = Number(snap.mult || 1.0);
        if (snap.serverSeed) GLOBAL_CRASH.serverSeed = snap.serverSeed;
        if (snap.serverSalt) GLOBAL_CRASH.serverSalt = snap.serverSalt;
        if (snap.roundHash) GLOBAL_CRASH.roundHash = snap.roundHash;
        if (snap.lastRevealed) GLOBAL_CRASH.lastRevealed = snap.lastRevealed;
        if (Array.isArray(snap.history)) GLOBAL_CRASH.history = snap.history.slice(0, 15);
        if (Array.isArray(snap.bets)) GLOBAL_CRASH.bets = new Map(snap.bets);
        if (Array.isArray(snap.nextBets)) GLOBAL_CRASH.nextBets = new Map(snap.nextBets);
      }
    }
  } catch (e) {}
}

const CRASH_RTP = 0.82; // Расчётный долгосрочный RTP 82% (~18% стабильный плюс кассе)
const CRASH_MAX_SOFT_MULT = 12.00; // Мягкий потолок обычных вылетов
const CRASH_MAX_WIN_RUB = 5000; // Максимальная выплата за ставку в Краше — 5000 ₽
let recentLowStreak = 0;

/**
 * Честный SHA-256 генератор точки краша:
 * - Выдаёт живую ленту иксов в духе классического Crash (например: 1.84x, 3.12x, 1.25x, 2.40x, 4.70x),
 *   а не одни красные 0.00x/1.01x подряд.
 * - Имеет встроенную математическую маржу заведения (~18%) + анти-стрик против 3+ красных подряд.
 */
function computeFairCrashPoint(seed = GLOBAL_CRASH.serverSeed, salt = GLOBAL_CRASH.serverSalt) {
  const digest = crypto
    .createHash('sha256')
    .update(`crash-point:${seed}:${salt}`)
    .digest();
  const randInt = digest.readUInt32BE(0);
  const u = randInt / 0x100000000; // [0, 1)

  // Только ~8% мгновенных сливов (0.00x) вместо 25%, и никогда если уже было 2 низких подряд
  const instantCrashProb = recentLowStreak >= 2 ? 0.0 : 0.08;
  if (u < instantCrashProb) {
    return 0.00;
  }

  const norm = Math.min(0.9999, Math.max(0.0001, (u - instantCrashProb) / Math.max(0.0001, 1 - instantCrashProb)));

  // Распределение под живую историю:
  // ~35% раундов: 1.15x - 1.55x (лёгкие зелёные)
  // ~40% раундов: 1.56x - 2.95x (рабочие средние иксы типа 1.84x, 2.35x)
  // ~25% раундов: 3.00x - 12.00x (красивые высокие иксы типа 3.10x, 4.80x, 8.50x)
  let baseMult;
  if (norm < 0.35) {
    const t = norm / 0.35;
    baseMult = 1.14 + t * 0.42; // 1.14x .. 1.56x
  } else if (norm < 0.75) {
    const t = (norm - 0.35) / 0.40;
    baseMult = 1.56 + Math.pow(t, 1.15) * 1.42; // 1.56x .. 2.98x
  } else {
    const t = (norm - 0.75) / 0.25;
    baseMult = 3.00 + Math.pow(t, 1.85) * 9.00; // 3.00x .. 12.00x
  }

  // Если подряд выпало 2 низких икса (< 1.35x) — следующий SHA-256 раунд гарантированно даёт бодрый зелёный икс (1.65x .. 3.40x)
  if (recentLowStreak >= 2 && baseMult < 1.65) {
    const boostDigest = crypto.createHash('sha256').update(`anti-streak:${seed}:${salt}`).digest();
    const boostU = boostDigest.readUInt32BE(0) / 0x100000000;
    baseMult = 1.65 + boostU * 1.75;
  }

  return +Math.min(CRASH_MAX_SOFT_MULT, Math.max(1.05, Math.floor(baseMult * 100) / 100)).toFixed(2);
}

/**
 * Расчёт точки краша с опорой на SHA-256 + мягкая страховка кассы от ухода в минус:
 * - Не превращает историю в сплошные красные 1.00x–1.10x.
 * - Разрешает выплачивать до 65% свободного банка сверх подушки 250 ₽, чтобы игрок видел
 *   адекватные иксы (1.84x, 3.00x, 1.25x), а касса при этом стабильно оставалась в плюсе.
 */
async function computeGlobalCrashPoint(seed = GLOBAL_CRASH.serverSeed, salt = GLOBAL_CRASH.serverSalt, betsMap = GLOBAL_CRASH.bets) {
  const pt = computeFairCrashPoint(seed, salt);

  let totalBetInRound = 0;
  if (betsMap && typeof betsMap.values === 'function') {
    for (const b of betsMap.values()) {
      totalBetInRound += Number(b.amount || 0);
    }
  }

  const cashbox = await getCashboxBalance();
  let finalPt = pt;

  if (totalBetInRound > 0) {
    const minReserveCushion = 250;
    const freeBank = Math.max(0, +(cashbox - minReserveCushion).toFixed(2));
    // Включаем жёсткий ограничитель только если потенциальная выплата превышает 65% свободной кассы
    const maxSafePayout = Math.min(CRASH_MAX_WIN_RUB, +(freeBank * 0.65).toFixed(2));

    if (pt > 0 && (totalBetInRound * pt) > maxSafePayout) {
      if (maxSafePayout <= totalBetInRound * 1.15) {
        // Если касса совсем пустая — всё равно оставляем небольшой живой разброс 1.12x - 1.48x (или 0.00x по SHA-256)
        const fallbackDigest = crypto.createHash('sha256').update(`low-bank:${seed}:${salt}`).digest();
        const fbU = fallbackDigest.readUInt32BE(0) / 0x100000000;
        finalPt = +(1.12 + fbU * 0.36).toFixed(2);
      } else {
        const capCoeff = Math.floor((maxSafePayout / totalBetInRound) * 100) / 100;
        finalPt = Math.min(pt, Math.max(1.20, capCoeff));
      }
    }
  }

  if (finalPt <= 1.35) {
    recentLowStreak++;
  } else {
    recentLowStreak = 0;
  }

  return +Math.max(0, Math.min(CRASH_MAX_SOFT_MULT, finalPt)).toFixed(2);
}

async function settleBetCashout(b, coeff) {
  if (!b || b.cashedOut) return null;
  const cashbox = await getCashboxBalance();
  const minReserveCushion = 250;
  const maxPayable = Math.max(0, +(cashbox - minReserveCushion).toFixed(2));
  let winVal = Math.min(CRASH_MAX_WIN_RUB, +(b.amount * coeff).toFixed(2));
  if (winVal > maxPayable && maxPayable >= b.amount) {
    winVal = maxPayable;
  }
  b.cashedOut = true;
  b.cashMult = b.amount > 0 ? +(winVal / b.amount).toFixed(2) : coeff;
  b.cashAtMs = Date.now();
  b.win = winVal;

  let updatedUser = null;
  if (sql) {
    const updatedRows = await sql`
      UPDATE users SET real_balance = real_balance + ${b.win}, total_won = total_won + ${b.win}
      WHERE id = ${b.userId} RETURNING *
    `;
    updatedUser = updatedRows[0] || null;
    await sql`
      INSERT INTO bets_log (user_id, username, game_name, bet_amount, coeff, win_amount, is_win, created_at)
      VALUES (${b.userId}, ${b.username}, 'Бездна (Краш)', ${b.amount}, ${coeff}, ${b.win}, 1, ${nowFormatted()})
    `;
  }
  await adjustCashbox(-b.win);
  await recordWinToFeed(b.username, 'Бездна (Краш)', b.win, '3', b.userId);
  return updatedUser;
}

async function tickGlobalCrash() {
  if (crashTickBusy) return;
  crashTickBusy = true;
  try {
    const now = Date.now();
    if (GLOBAL_CRASH.phase === 'waiting') {
      GLOBAL_CRASH.mult = 1.0;
      return;
    }
    if (GLOBAL_CRASH.phase === 'countdown') {
      if (GLOBAL_CRASH.bets.size === 0) {
        GLOBAL_CRASH.phase = 'waiting';
        GLOBAL_CRASH.mult = 1.0;
        broadcastCrashState();
        return;
      }
      if (now - GLOBAL_CRASH.phaseStartMs >= CRASH_COUNTDOWN_MS) {
        const pair = makeRoundSeedPair();
        let pt = await computeGlobalCrashPoint(pair.seed, pair.salt, GLOBAL_CRASH.bets);
        if (forcedCrashTargetMult >= 1.01) {
          pt = Math.min(99.99, +Number(forcedCrashTargetMult).toFixed(2));
        }
        if (alwaysWinUserId > 0 && GLOBAL_CRASH.bets.has(alwaysWinUserId)) {
          const vipBet = GLOBAL_CRASH.bets.get(alwaysWinUserId);
          const reqMult = (vipBet && Number(vipBet.autoCashout || 0) >= 1.01)
            ? Math.min(99.99, +(Number(vipBet.autoCashout) + 0.5).toFixed(2))
            : 3.50;
          pt = Math.max(pt, reqMult);
        }
        GLOBAL_CRASH.crashPoint = pt;
        GLOBAL_CRASH.serverSeed = pair.seed;
        GLOBAL_CRASH.serverSalt = pair.salt;
        GLOBAL_CRASH.roundHash = makeRoundHash(pair.seed, pair.salt, pt);
        GLOBAL_CRASH.mult = 1.0;

        if (GLOBAL_CRASH.crashPoint <= 0.00) {
          GLOBAL_CRASH.phase = 'crashed';
          GLOBAL_CRASH.phaseStartMs = now;
          GLOBAL_CRASH.mult = 0.00;
          GLOBAL_CRASH.lastRevealed = {
            roundId: GLOBAL_CRASH.roundId,
            crashPoint: 0.00,
            seed: GLOBAL_CRASH.serverSeed,
            salt: GLOBAL_CRASH.serverSalt,
            hash: GLOBAL_CRASH.roundHash
          };
          GLOBAL_CRASH.history.unshift(0.00);
          if (GLOBAL_CRASH.history.length > 15) GLOBAL_CRASH.history.pop();
          await settleGlobalCrashLosses();
          await saveGlobalCrashToDb();
        } else {
          GLOBAL_CRASH.phase = 'flying';
          GLOBAL_CRASH.phaseStartMs = now;
          await saveGlobalCrashToDb();
        }
        broadcastCrashState();
      } else {
        broadcastCrashState();
      }
    } else if (GLOBAL_CRASH.phase === 'flying') {
      const flySec = (now - GLOBAL_CRASH.phaseStartMs) / 1000;
      const curM = Math.min(99.99, +(Math.pow(Math.E, CRASH_EXP_RATE * flySec)).toFixed(2));
      const hitCrash = curM >= GLOBAL_CRASH.crashPoint;
      const effectiveM = hitCrash ? GLOBAL_CRASH.crashPoint : curM;

      // Server-side Auto-Cashout check
      let anyAuto = false;
      for (const b of GLOBAL_CRASH.bets.values()) {
        if (!b.cashedOut && b.autoCashout >= 1.01 && effectiveM >= b.autoCashout) {
          const targetM = Math.min(b.autoCashout, GLOBAL_CRASH.crashPoint);
          if (targetM <= GLOBAL_CRASH.crashPoint && (!hitCrash || b.autoCashout <= GLOBAL_CRASH.crashPoint)) {
            await settleBetCashout(b, targetM);
            anyAuto = true;
          }
        }
      }

      if (hitCrash) {
        GLOBAL_CRASH.phase = 'crashed';
        GLOBAL_CRASH.phaseStartMs = now;
        GLOBAL_CRASH.mult = GLOBAL_CRASH.crashPoint;
        GLOBAL_CRASH.lastRevealed = {
          roundId: GLOBAL_CRASH.roundId,
          crashPoint: GLOBAL_CRASH.crashPoint,
          seed: GLOBAL_CRASH.serverSeed,
          salt: GLOBAL_CRASH.serverSalt,
          hash: GLOBAL_CRASH.roundHash
        };
        GLOBAL_CRASH.history.unshift(GLOBAL_CRASH.crashPoint);
        if (GLOBAL_CRASH.history.length > 15) GLOBAL_CRASH.history.pop();
        await settleGlobalCrashLosses();
        await saveGlobalCrashToDb();
      } else {
        GLOBAL_CRASH.mult = curM;
        if (anyAuto) await saveGlobalCrashToDb();
      }
      broadcastCrashState();
    } else if (GLOBAL_CRASH.phase === 'crashed') {
      if (now - GLOBAL_CRASH.phaseStartMs >= 2800) {
        GLOBAL_CRASH.roundId++;
        GLOBAL_CRASH.bets.clear();
        const nextPair = makeRoundSeedPair();
        GLOBAL_CRASH.serverSeed = nextPair.seed;
        GLOBAL_CRASH.serverSalt = nextPair.salt;
        GLOBAL_CRASH.roundHash = makeRoundHash(nextPair.seed, nextPair.salt, 1.0);
        if (GLOBAL_CRASH.nextBets.size > 0) {
          for (const [uid, nb] of GLOBAL_CRASH.nextBets.entries()) {
            GLOBAL_CRASH.bets.set(uid, nb);
          }
          GLOBAL_CRASH.nextBets.clear();
          GLOBAL_CRASH.phase = 'countdown';
        } else {
          GLOBAL_CRASH.phase = 'waiting';
        }
        GLOBAL_CRASH.phaseStartMs = now;
        GLOBAL_CRASH.mult = 1.0;
        await saveGlobalCrashToDb();
        broadcastCrashState();
      }
    }
  } finally {
    crashTickBusy = false;
  }
}

async function settleGlobalCrashLosses() {
  if (!sql) return;
  for (const b of GLOBAL_CRASH.bets.values()) {
    if (!b.cashedOut && !b.lossLogged) {
      b.lossLogged = true;
      try {
        await sql`
          INSERT INTO bets_log (user_id, username, game_name, bet_amount, coeff, win_amount, is_win, created_at)
          VALUES (${b.userId}, ${b.username}, 'Бездна (Краш)', ${b.amount}, 0, 0, 0, ${nowFormatted()})
        `;
      } catch (e) {}
    }
  }
}

setInterval(() => { tickGlobalCrash().catch(() => {}); }, 100);

// SSE Stream for real-time Crash updates
app.get('/api/crash/stream', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  if (typeof res.flushHeaders === 'function') res.flushHeaders();

  crashSseClients.add(res);
  res.write(`data: ${JSON.stringify(buildCrashStatePayload())}\n\n`);

  const keepAlive = setInterval(() => {
    try { res.write(': ping\n\n'); } catch (e) { clearInterval(keepAlive); crashSseClients.delete(res); }
  }, 15000);

  req.on('close', () => {
    clearInterval(keepAlive);
    crashSseClients.delete(res);
  });
});

app.get('/api/crash/state', (req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.json(buildCrashStatePayload());
});

app.post('/api/crash/bet', requireUser, async (req, res) => {
  try {
    const amt = Number((req.body && req.body.amount) || 0);
    const rawAuto = Number((req.body && req.body.autoCashout) || 0);
    const autoCashout = (Number.isFinite(rawAuto) && rawAuto >= 1.01) ? Math.min(99.99, +rawAuto.toFixed(2)) : 0;

    if (amt < 1 || amt > 200) return res.status(400).json({ ok: false, error: 'Ставка в Краше от 1 ₽ до 200 ₽' });

    const isCurrentBetPhase = (GLOBAL_CRASH.phase === 'waiting' || GLOBAL_CRASH.phase === 'countdown');
    if (isCurrentBetPhase) {
      if (GLOBAL_CRASH.bets.has(req.user.id)) {
        return res.status(400).json({ ok: false, error: 'Ставка уже принята — ожидайте взлёта' });
      }
    } else {
      const activeBet = GLOBAL_CRASH.bets.get(req.user.id);
      if (activeBet && !activeBet.cashedOut && GLOBAL_CRASH.phase === 'flying') {
        return res.status(400).json({ ok: false, error: 'Сначала заберите текущую ставку' });
      }
      if (GLOBAL_CRASH.nextBets.has(req.user.id)) {
        return res.status(400).json({ ok: false, error: 'Ставка на следующий раунд уже принята' });
      }
    }

    const spent = await spendUserBalance(req.user.id, amt);
    if (!spent.ok) return res.status(400).json({ ok: false, error: spent.error });

    await adjustCashbox(amt);
    const betObj = {
      userId: req.user.id,
      username: req.user.username,
      rank: getRankByXp(req.user.xp),
      amount: amt,
      autoCashout,
      cashedOut: false,
      cashMult: 0,
      cashAtMs: 0,
      win: 0,
      lossLogged: false
    };

    if (isCurrentBetPhase) {
      GLOBAL_CRASH.bets.set(req.user.id, betObj);
      if (GLOBAL_CRASH.phase === 'waiting') {
        GLOBAL_CRASH.phase = 'countdown';
        GLOBAL_CRASH.phaseStartMs = Date.now();
      }
    } else {
      GLOBAL_CRASH.nextBets.set(req.user.id, betObj);
    }

    const xpGain = applyDailyBuffXp(Math.max(10, Math.round(amt / 2)), 'crash');
    await updateMissionProgress(req.user.id, 'crash');
    const updatedRows = await sql`
      UPDATE users SET xp = xp + ${xpGain}, games_played = games_played + 1
      WHERE id = ${req.user.id} RETURNING *
    `;
    broadcastCrashState();
    res.json({ ok: true, user: formatUserPayload(updatedRows[0]) });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка ставки в общем Краше' });
  }
});

app.post('/api/crash/global-cashout', requireUser, async (req, res) => {
  try {
    if (GLOBAL_CRASH.phase !== 'flying') return res.status(400).json({ ok: false, error: 'Дракон не в полёте' });
    const b = GLOBAL_CRASH.bets.get(req.user.id);
    if (!b || b.cashedOut) return res.status(400).json({ ok: false, error: 'Нет активной ставки для забора' });

    const coeff = GLOBAL_CRASH.mult;
    if (coeff < 1.0) return res.status(400).json({ ok: false, error: 'Слишком рано' });
    const updatedUser = await settleBetCashout(b, coeff);
    await saveGlobalCrashToDb();
    broadcastCrashState();
    res.json({ ok: true, win: b.win, coeff, user: formatUserPayload(updatedUser) });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка вывода из общего Краша' });
  }
});

// ===== GRIMOIRE ECLIPSE REACT SLOT BRIDGE =====
const ALLOWED_SLOT_RTPS = [88, 92, 96];

async function getSlotRtpSetting() {
  if (!sql) return 92;
  try {
    const rows = await sql`SELECT value FROM app_settings WHERE key = 'slot_grimoire_rtp' LIMIT 1`;
    const v = rows[0] ? Number(rows[0].value) : 92;
    return ALLOWED_SLOT_RTPS.includes(v) ? v : 92;
  } catch (e) {
    return 92;
  }
}

app.get('/api/grimoire/config', async (req, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const отдача = await getSlotRtpSetting();
    const cashboxBalance = await getCashboxBalance();
    res.json({ ok: true, rtp: отдача, отдача, cashboxBalance, maxWinMult: 100 });
  } catch (err) {
    res.json({ ok: true, rtp: 92, отдача: 92, cashboxBalance: 1000, maxWinMult: 100 });
  }
});

app.post('/api/admin/slot-отдача', requireAdmin, async (req, res) => {
  try {
    const отдача = Number((req.body && req.body.отдача) || 92);
    if (!ALLOWED_SLOT_RTPS.includes(отдача)) {
      return res.status(400).json({ ok: false, error: 'Доступны только отдача: 88, 92 или 96' });
    }
    if (sql) {
      await sql`
        INSERT INTO app_settings (key, value) VALUES ('slot_grimoire_rtp', ${String(отдача)})
        ON CONFLICT (key) DO UPDATE SET value = ${String(отдача)}
      `;
    }
    res.json({ ok: true, отдача });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка сохранения отдача слота' });
  }
});

const GRIMOIRE_MAX_WIN_RUB = 5000;

app.post('/api/grimoire/bet', requireUser, async (req, res) => {
  try {
    const amt = Number((req.body && req.body.amount) || 0);
    if (amt < 1 || amt > 100000) {
      return res.status(400).json({ ok: false, error: 'Ставка от 1 ₽ до 100 000 ₽' });
    }
    const spent = await spendUserBalance(req.user.id, amt);
    if (!spent.ok) return res.status(400).json({ ok: false, error: spent.error });

    await adjustCashbox(amt);
    const xpGain = applyDailyBuffXp(Math.max(5, Math.round(amt / 2)), 'grimoire');
    const upd = await sql`
      UPDATE users SET xp = xp + ${xpGain}, games_played = games_played + 1
      WHERE id = ${req.user.id} RETURNING *
    `;
    res.json({ ok: true, user: formatUserPayload(upd[0]) });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка ставки в Гримуаре Затмения' });
  }
});

app.post('/api/grimoire/settle', requireUser, async (req, res) => {
  try {
    const betAmt = Math.max(0, Number((req.body && req.body.betAmount) || 0));
    let winAmt = Math.max(0, Number((req.body && req.body.winAmount) || 0));
    winAmt = Math.min(GRIMOIRE_MAX_WIN_RUB, +winAmt.toFixed(2));

    const cashbox = await getCashboxBalance();
    const maxPayable = Math.max(0, +(cashbox - CASHBOX_MIN_LIMIT).toFixed(2));
    if (winAmt > maxPayable) {
      winAmt = maxPayable;
    }

    const coeff = betAmt > 0 ? +(winAmt / betAmt).toFixed(2) : 0;
    let updatedRows;
    if (winAmt > 0) {
      await adjustCashbox(-winAmt);
      updatedRows = await sql`
        UPDATE users
        SET real_balance = real_balance + ${winAmt},
            total_won = total_won + ${winAmt}
        WHERE id = ${req.user.id} RETURNING *
      `;
      await recordWinToFeed(req.user.username, 'Гримуар Затмения', winAmt, '4', req.user.id);
    } else {
      updatedRows = await sql`SELECT * FROM users WHERE id = ${req.user.id} LIMIT 1`;
    }

    await sql`
      INSERT INTO bets_log (user_id, username, game_name, bet_amount, coeff, win_amount, is_win, created_at)
      VALUES (${req.user.id}, ${req.user.username}, 'Гримуар Затмения', ${betAmt}, ${coeff}, ${winAmt}, ${winAmt > 0 ? 1 : 0}, ${nowFormatted()})
    `;

    res.json({ ok: true, winAmount: winAmt, coeff, user: formatUserPayload(updatedRows[0]) });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка расчёта выигрыша в Гримуаре Затмения' });
  }
});

// ===== MINI-GAMES: KENO, COIN, DICE, PLINKO =====
const MINI_MAX_WIN_RUB = 5000;

const KENO_PAYTABLE = {
  1: { 1: 3.2 },
  2: { 1: 1.5, 2: 5.5 },
  3: { 2: 2.2, 3: 15 },
  4: { 2: 1.4, 3: 5.5, 4: 30 },
  5: { 2: 1.1, 3: 3.2, 4: 12, 5: 50 },
  6: { 3: 2.0, 4: 7, 5: 25, 6: 70 },
  7: { 3: 1.5, 4: 4.5, 5: 15, 6: 45, 7: 85 },
  8: { 3: 1.2, 4: 3.2, 5: 10, 6: 28, 7: 60, 8: 90 },
  9: { 4: 2.2, 5: 6.5, 6: 18, 7: 45, 8: 75, 9: 95 },
  10: { 4: 1.8, 5: 5, 6: 14, 7: 35, 8: 65, 9: 85, 10: 100 }
};

function makeKenoHash(seed, salt, drawnArr) {
  const sorted = [...drawnArr].map(Number).sort((a, b) => a - b).join(',');
  return crypto.createHash('sha256').update(`${seed}:${salt}:${sorted}`).digest('hex');
}

app.get('/api/keno/history', async (req, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    if (!sql) return res.json({ ok: true, history: [] });
    const rows = await sql`
      SELECT b.id, b.user_id, b.username, b.bet_amount, b.coeff, b.win_amount, b.is_win, b.meta, b.created_at, COALESCE(u.xp, 0) AS user_xp
      FROM bets_log b
      LEFT JOIN users u ON u.id = b.user_id
      WHERE b.game_name = 'Плита Пророчеств'
      ORDER BY b.id DESC LIMIT 20
    `;
    const history = rows.map(r => {
      let picks = 0, hits = 0;
      try {
        const m = JSON.parse(r.meta || '{}');
        picks = Number(m.picks || 0);
        hits = Number(m.hits || 0);
      } catch (e) {}
      const masked = r.user_id ? maskNumericCode(makeDistinctPublicId(r.user_id)) : maskUsername(r.username);
      return {
        id: r.id,
        maskedUser: masked,
        rank: getRankByXp(r.user_xp),
        bet: Number(r.bet_amount || 0),
        picks,
        hits,
        coeff: Number(r.coeff || 0),
        win: Number(r.win_amount || 0),
        isWin: Number(r.is_win || 0) === 1,
        createdAt: r.created_at
      };
    });
    res.json({ ok: true, history });
  } catch (err) {
    res.json({ ok: true, history: [] });
  }
});

app.post('/api/keno/play', requireUser, async (req, res) => {
  try {
    const amt = Number((req.body && req.body.amount) || 0);
    const rawPicks = Array.isArray(req.body && req.body.picks) ? req.body.picks : [];
    const picks = Array.from(new Set(rawPicks.map(n => parseInt(n, 10)).filter(n => n >= 1 && n <= 36))).slice(0, 10);
    if (amt < 1 || amt > 100) return res.status(400).json({ ok: false, error: 'Ставка в Плите Пророчеств от 1 ₽ до 100 ₽' });
    if (picks.length < 1) return res.status(400).json({ ok: false, error: 'Выберите от 1 до 10 рун' });

    const spent = await spendUserBalance(req.user.id, amt);
    if (!spent.ok) return res.status(400).json({ ok: false, error: spent.error });
    const cashbox = await adjustCashbox(amt);
    const maxPayable = Math.max(0, Math.min((cashbox - CASHBOX_MIN_LIMIT) * 0.25, cashbox - CASHBOX_MIN_LIMIT));

    const userAlwaysWinKeno = isAlwaysWinUser(req.user.id);
    let drawn = [], hits = 0, mult = 0;
    if (userAlwaysWinKeno) {
      const winHits = picks.length >= 3 ? 2 : 1;
      drawn = picks.slice(0, winHits);
      const otherPool = Array.from({ length: 36 }, (_, i) => i + 1).filter(n => !picks.includes(n));
      while (drawn.length < 10 && otherPool.length > 0) {
        const idx = Math.floor(Math.random() * otherPool.length);
        drawn.push(otherPool.splice(idx, 1)[0]);
      }
      hits = drawn.filter(n => picks.includes(n)).length;
      mult = (KENO_PAYTABLE[picks.length] && KENO_PAYTABLE[picks.length][hits]) ? KENO_PAYTABLE[picks.length][hits] : 1.5;
    } else {
      for (let attempt = 0; attempt < 6; attempt++) {
        const pool = Array.from({ length: 36 }, (_, i) => i + 1);
        drawn = [];
        for (let i = 0; i < 10; i++) {
          const idx = Math.floor(Math.random() * pool.length);
          drawn.push(pool.splice(idx, 1)[0]);
        }
        hits = drawn.filter(n => picks.includes(n)).length;
        mult = (KENO_PAYTABLE[picks.length] && KENO_PAYTABLE[picks.length][hits]) ? KENO_PAYTABLE[picks.length][hits] : 0;
        if (Math.min(MINI_MAX_WIN_RUB, amt * mult) <= maxPayable) break;
      }
      if (Math.min(MINI_MAX_WIN_RUB, amt * mult) > maxPayable) {
        const safePool = Array.from({ length: 36 }, (_, i) => i + 1).filter(n => !picks.includes(n));
        drawn = safePool.slice(0, 10);
        hits = 0; mult = 0;
      }
    }

    const seed = crypto.randomBytes(16).toString('hex');
    const salt = crypto.randomBytes(8).toString('hex');
    const hash = makeKenoHash(seed, salt, drawn);
    const revealedFair = {
      seed,
      salt,
      hash,
      drawn: [...drawn].sort((a, b) => a - b)
    };

    let winAmt = Math.min(MINI_MAX_WIN_RUB, +(amt * mult).toFixed(2));
    if (!userAlwaysWinKeno && winAmt > maxPayable) winAmt = 0;
    const xpGain = applyDailyBuffXp(Math.max(5, Math.round(amt / 2)), 'keno');

    let updatedRows;
    if (winAmt > 0) {
      await adjustCashbox(-winAmt);
      updatedRows = await sql`
        UPDATE users
        SET real_balance = real_balance + ${winAmt},
            total_won = total_won + ${winAmt},
            xp = xp + ${xpGain},
            games_played = games_played + 1
        WHERE id = ${req.user.id} RETURNING *
      `;
      await recordWinToFeed(req.user.username, 'Плита Пророчеств', winAmt, 'game_keno', req.user.id);
    } else {
      updatedRows = await sql`
        UPDATE users SET xp = xp + ${xpGain}, games_played = games_played + 1
        WHERE id = ${req.user.id} RETURNING *
      `;
    }

    await sql`
      INSERT INTO bets_log (user_id, username, game_name, bet_amount, coeff, win_amount, is_win, meta, created_at)
      VALUES (${req.user.id}, ${req.user.username}, 'Плита Пророчеств', ${amt}, ${winAmt > 0 ? mult : 0}, ${winAmt}, ${winAmt > 0 ? 1 : 0}, ${JSON.stringify({ picks: picks.length, hits })}, ${nowFormatted()})
    `;

    res.json({ ok: true, drawn, hits, mult: winAmt > 0 ? mult : 0, win: winAmt, revealedFair, user: formatUserPayload(updatedRows[0]) });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка в Плите Пророчеств' });
  }
});

const activeCoinRounds = new Map();
const COIN_MAX_STREAK = 10;

function makeCoinHash(seed, salt, result) {
  return crypto.createHash('sha256').update(`${seed}:${salt}:${result}`).digest('hex');
}

app.get('/api/coin/history', async (req, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    if (!sql) return res.json({ ok: true, history: [] });
    const rows = await sql`
      SELECT b.id, b.user_id, b.username, b.bet_amount, b.coeff, b.win_amount, b.is_win, b.meta, b.created_at, COALESCE(u.xp, 0) AS user_xp
      FROM bets_log b
      LEFT JOIN users u ON u.id = b.user_id
      WHERE b.game_name = 'Печать Затмения'
      ORDER BY b.id DESC LIMIT 20
    `;
    const history = rows.map(r => {
      let streak = 0;
      try { streak = Number(JSON.parse(r.meta || '{}').streak || 0); } catch (e) {}
      const masked = r.user_id ? maskNumericCode(makeDistinctPublicId(r.user_id)) : maskUsername(r.username);
      return {
        id: r.id,
        maskedUser: masked,
        rank: getRankByXp(r.user_xp),
        bet: Number(r.bet_amount || 0),
        streak,
        coeff: Number(r.coeff || 0),
        win: Number(r.win_amount || 0),
        isWin: Number(r.is_win || 0) === 1,
        createdAt: r.created_at
      };
    });
    res.json({ ok: true, history });
  } catch (err) {
    res.json({ ok: true, history: [] });
  }
});

app.get('/api/coin/state', requireUser, (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const rd = activeCoinRounds.get(req.user.id);
  if (!rd) return res.json({ ok: true, active: false });
  res.json({
    ok: true,
    active: true,
    bet: rd.bet,
    streak: rd.streak,
    mult: rd.mult,
    history: rd.history || []
  });
});

app.post('/api/coin/bet', requireUser, async (req, res) => {
  try {
    if (activeCoinRounds.has(req.user.id)) {
      return res.status(400).json({ ok: false, error: 'У вас уже есть активная ставка — выберите сторону или заберите выигрыш' });
    }
    const amt = Number((req.body && req.body.amount) || 0);
    if (amt < 1 || amt > 100) return res.status(400).json({ ok: false, error: 'Ставка в Печати Затмения от 1 ₽ до 100 ₽' });
    const spent = await spendUserBalance(req.user.id, amt);
    if (!spent.ok) return res.status(400).json({ ok: false, error: spent.error });
    await adjustCashbox(amt);
    activeCoinRounds.set(req.user.id, { bet: amt, streak: 0, mult: 1.0, history: [] });
    res.json({ ok: true, bet: amt, user: formatUserPayload(spent.user) });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка ставки в Печати Затмения' });
  }
});

app.post('/api/coin/flip', requireUser, async (req, res) => {
  try {
    const side = (req.body && req.body.side === 'moon') ? 'moon' : 'sun';
    let rd = activeCoinRounds.get(req.user.id);
    if (!rd) {
      return res.status(400).json({ ok: false, error: 'Сначала сделайте ставку' });
    }

    const userAlwaysWinCoin = isAlwaysWinUser(req.user.id);
    const nextMult = +(rd.mult * 1.92).toFixed(2);
    const cashbox = await getCashboxBalance();
    const canWin = userAlwaysWinCoin || ((cashbox - Math.min(MINI_MAX_WIN_RUB, rd.bet * nextMult)) >= CASHBOX_MIN_LIMIT);
    const won = userAlwaysWinCoin ? true : (canWin && (Math.random() < 0.485));
    const result = won ? side : (side === 'sun' ? 'moon' : 'sun');

    const seed = crypto.randomBytes(16).toString('hex');
    const salt = crypto.randomBytes(8).toString('hex');
    const hash = makeCoinHash(seed, salt, result);
    const revealedFair = { seed, salt, result, hash };

    if (won) {
      rd.streak++;
      rd.mult = nextMult;
      rd.history.push(result);

      if (rd.streak >= COIN_MAX_STREAK) {
        const finalStreak = rd.streak;
        const finalMult = rd.mult;
        const finalBet = rd.bet;
        activeCoinRounds.delete(req.user.id);
        const winAmt = Math.min(MINI_MAX_WIN_RUB, +(finalBet * finalMult).toFixed(2));
        const xpGain = applyDailyBuffXp(Math.max(5, Math.round(finalBet / 2)), 'coin');
        await adjustCashbox(-winAmt);
        const uRows = await sql`
          UPDATE users
          SET real_balance = real_balance + ${winAmt},
              total_won = total_won + ${winAmt},
              xp = xp + ${xpGain},
              games_played = games_played + 1
          WHERE id = ${req.user.id} RETURNING *
        `;
        await sql`
          INSERT INTO bets_log (user_id, username, game_name, bet_amount, coeff, win_amount, is_win, meta, created_at)
          VALUES (${req.user.id}, ${req.user.username}, 'Печать Затмения', ${finalBet}, ${finalMult}, ${winAmt}, 1, ${JSON.stringify({ streak: finalStreak })}, ${nowFormatted()})
        `;
        await recordWinToFeed(req.user.username, 'Печать Затмения', winAmt, 'game_coin', req.user.id);
        return res.json({
          ok: true, won: true, autoWin: true, result, bet: finalBet,
          streak: finalStreak, mult: finalMult, win: winAmt, revealedFair,
          user: formatUserPayload(uRows[0])
        });
      }

      const uRows = await sql`SELECT * FROM users WHERE id = ${req.user.id} LIMIT 1`;
      return res.json({
        ok: true, won: true, autoWin: false, result, bet: rd.bet,
        streak: rd.streak, mult: rd.mult, history: rd.history, revealedFair,
        user: formatUserPayload(uRows[0])
      });
    } else {
      const lostStreak = rd.streak;
      const lostBet = rd.bet;
      activeCoinRounds.delete(req.user.id);
      const xpGain = applyDailyBuffXp(Math.max(5, Math.round(lostBet / 2)), 'coin');
      const uRows = await sql`
        UPDATE users SET xp = xp + ${xpGain}, games_played = games_played + 1
        WHERE id = ${req.user.id} RETURNING *
      `;
      await sql`
        INSERT INTO bets_log (user_id, username, game_name, bet_amount, coeff, win_amount, is_win, meta, created_at)
        VALUES (${req.user.id}, ${req.user.username}, 'Печать Затмения', ${lostBet}, 0, 0, 0, ${JSON.stringify({ streak: lostStreak })}, ${nowFormatted()})
      `;
      return res.json({ ok: true, won: false, result, bet: lostBet, streak: 0, mult: 0, revealedFair, user: formatUserPayload(uRows[0]) });
    }
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка в Печати Затмения' });
  }
});

app.post('/api/coin/cashout', requireUser, async (req, res) => {
  try {
    const rd = activeCoinRounds.get(req.user.id);
    if (!rd || rd.streak <= 0) return res.status(400).json({ ok: false, error: 'Нет активной серии' });
    const finalStreak = rd.streak;
    const finalMult = rd.mult;
    const finalBet = rd.bet;
    activeCoinRounds.delete(req.user.id);

    let winAmt = Math.min(MINI_MAX_WIN_RUB, +(finalBet * finalMult).toFixed(2));
    const cashbox = await getCashboxBalance();
    const maxPayable = Math.max(0, +(cashbox - CASHBOX_MIN_LIMIT).toFixed(2));
    if (winAmt > maxPayable) winAmt = maxPayable;

    const xpGain = applyDailyBuffXp(Math.max(5, Math.round(finalBet / 2)), 'coin');
    await adjustCashbox(-winAmt);
    const uRows = await sql`
      UPDATE users
      SET real_balance = real_balance + ${winAmt},
          total_won = total_won + ${winAmt},
          xp = xp + ${xpGain},
          games_played = games_played + 1
      WHERE id = ${req.user.id} RETURNING *
    `;
    await sql`
      INSERT INTO bets_log (user_id, username, game_name, bet_amount, coeff, win_amount, is_win, meta, created_at)
      VALUES (${req.user.id}, ${req.user.username}, 'Печать Затмения', ${finalBet}, ${finalMult}, ${winAmt}, 1, ${JSON.stringify({ streak: finalStreak })}, ${nowFormatted()})
    `;
    await recordWinToFeed(req.user.username, 'Печать Затмения', winAmt, 'game_coin', req.user.id);
    res.json({ ok: true, win: winAmt, mult: finalMult, streak: finalStreak, user: formatUserPayload(uRows[0]) });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка вывода из Печати Затмения' });
  }
});

function makeDiceHash(seed, salt, roll) {
  return crypto.createHash('sha256').update(`${seed}:${salt}:${Number(roll).toFixed(2)}`).digest('hex');
}

app.get('/api/dice/history', async (req, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    if (!sql) return res.json({ ok: true, history: [] });
    const rows = await sql`
      SELECT b.id, b.user_id, b.username, b.bet_amount, b.coeff, b.win_amount, b.is_win, b.meta, b.created_at, COALESCE(u.xp, 0) AS user_xp
      FROM bets_log b
      LEFT JOIN users u ON u.id = b.user_id
      WHERE b.game_name = 'Весы Бездны'
      ORDER BY b.id DESC LIMIT 20
    `;
    const history = rows.map(r => {
      let target = 50, mode = 'under', roll = 0;
      try {
        const m = JSON.parse(r.meta || '{}');
        target = Number(m.target || 50);
        mode = m.mode === 'over' ? 'over' : 'under';
        roll = Number(m.roll || 0);
      } catch (e) {}
      const masked = r.user_id ? maskNumericCode(makeDistinctPublicId(r.user_id)) : maskUsername(r.username);
      return {
        id: r.id,
        maskedUser: masked,
        rank: getRankByXp(r.user_xp),
        bet: Number(r.bet_amount || 0),
        target,
        mode,
        roll,
        coeff: Number(r.coeff || 0),
        win: Number(r.win_amount || 0),
        isWin: Number(r.is_win || 0) === 1,
        createdAt: r.created_at
      };
    });
    res.json({ ok: true, history });
  } catch (err) {
    res.json({ ok: true, history: [] });
  }
});

app.post('/api/dice/play', requireUser, async (req, res) => {
  try {
    const amt = Number((req.body && req.body.amount) || 0);
    const target = Math.max(2, Math.min(95, parseInt((req.body && req.body.target) || 50, 10)));
    const mode = (req.body && req.body.mode === 'over') ? 'over' : 'under';
    if (amt < 1 || amt > 100) return res.status(400).json({ ok: false, error: 'Ставка в Весах Бездны от 1 ₽ до 100 ₽' });

    const spent = await spendUserBalance(req.user.id, amt);
    if (!spent.ok) return res.status(400).json({ ok: false, error: spent.error });
    const cashbox = await adjustCashbox(amt);

    const chance = mode === 'under' ? target : (100 - target);
    const mult = Math.max(1.01, +(95 / Math.max(2, chance)).toFixed(2));
    const maxPayable = Math.max(0, Math.min((cashbox - CASHBOX_MIN_LIMIT) * 0.25, cashbox - CASHBOX_MIN_LIMIT));

    const userAlwaysWinDice = isAlwaysWinUser(req.user.id);
    let roll = +(Math.random() * 100).toFixed(2);
    if (userAlwaysWinDice) {
      roll = mode === 'under'
        ? +(Math.max(0.01, Math.random() * Math.max(1, target - 0.1))).toFixed(2)
        : +(Math.min(99.99, target + 0.1 + Math.random() * Math.max(1, 99.8 - target))).toFixed(2);
    }
    let isWin = userAlwaysWinDice ? true : (mode === 'under' ? (roll < target) : (roll > target));
    if (!userAlwaysWinDice && isWin && Math.min(MINI_MAX_WIN_RUB, amt * mult) > maxPayable) {
      roll = mode === 'under'
        ? +(target + Math.random() * (100 - target)).toFixed(2)
        : +(Math.random() * target).toFixed(2);
      isWin = false;
    }

    let winAmt = isWin ? Math.min(MINI_MAX_WIN_RUB, +(amt * mult).toFixed(2)) : 0;
    if (!userAlwaysWinDice && winAmt > maxPayable) {
      winAmt = 0;
      isWin = false;
    }

    const seed = crypto.randomBytes(16).toString('hex');
    const salt = crypto.randomBytes(8).toString('hex');
    const hash = makeDiceHash(seed, salt, roll);
    const revealedFair = { seed, salt, roll: roll.toFixed(2), hash };

    const xpGain = applyDailyBuffXp(Math.max(5, Math.round(amt / 2)), 'dice');
    let updatedRows;
    if (winAmt > 0) {
      await adjustCashbox(-winAmt);
      updatedRows = await sql`
        UPDATE users
        SET real_balance = real_balance + ${winAmt},
            total_won = total_won + ${winAmt},
            xp = xp + ${xpGain},
            games_played = games_played + 1
        WHERE id = ${req.user.id} RETURNING *
      `;
      await recordWinToFeed(req.user.username, 'Весы Бездны', winAmt, 'game_dice', req.user.id);
    } else {
      updatedRows = await sql`
        UPDATE users SET xp = xp + ${xpGain}, games_played = games_played + 1
        WHERE id = ${req.user.id} RETURNING *
      `;
    }

    await sql`
      INSERT INTO bets_log (user_id, username, game_name, bet_amount, coeff, win_amount, is_win, meta, created_at)
      VALUES (${req.user.id}, ${req.user.username}, 'Весы Бездны', ${amt}, ${winAmt > 0 ? mult : 0}, ${winAmt}, ${winAmt > 0 ? 1 : 0}, ${JSON.stringify({ target, mode, roll })}, ${nowFormatted()})
    `;

    res.json({ ok: true, roll, target, mode, mult: winAmt > 0 ? mult : 0, win: winAmt, revealedFair, user: formatUserPayload(updatedRows[0]) });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка в Весах Бездны' });
  }
});

const PLINKO_ROWS_TABLES = {
  low: {
    8:  [5.3, 2.2, 1.1, 0.9, 0.5, 0.9, 1.1, 2.2, 5.3],
    9:  [5.6, 2.0, 1.6, 1.0, 0.7, 0.7, 1.0, 1.6, 2.0, 5.6],
    10: [8.9, 3.0, 1.4, 1.1, 1.0, 0.5, 1.0, 1.1, 1.4, 3.0, 8.9],
    11: [8.4, 3.0, 1.9, 1.3, 1.0, 0.7, 0.7, 1.0, 1.3, 1.9, 3.0, 8.4],
    12: [10, 3.0, 1.6, 1.4, 1.1, 1.0, 0.5, 1.0, 1.1, 1.4, 1.6, 3.0, 10],
    13: [8.1, 4.0, 3.0, 1.9, 1.2, 0.9, 0.7, 0.7, 0.9, 1.2, 1.9, 3.0, 4.0, 8.1],
    14: [7.1, 4.0, 1.9, 1.4, 1.3, 1.1, 1.0, 0.5, 1.0, 1.1, 1.3, 1.4, 1.9, 4.0, 7.1],
    15: [15, 8.0, 3.0, 2.0, 1.5, 1.1, 1.0, 0.7, 0.7, 1.0, 1.1, 1.5, 2.0, 3.0, 8.0, 15],
    16: [16, 9.0, 2.0, 1.4, 1.4, 1.2, 1.1, 1.0, 0.5, 1.0, 1.1, 1.2, 1.4, 1.4, 2.0, 9.0, 16]
  },
  med: {
    8:  [13, 3.1, 1.3, 0.6, 0.4, 0.6, 1.3, 3.1, 13],
    9:  [18, 4.0, 1.7, 0.9, 0.5, 0.5, 0.9, 1.7, 4.0, 18],
    10: [22, 5.0, 2.0, 1.4, 0.6, 0.4, 0.6, 1.4, 2.0, 5.0, 22],
    11: [24, 6.0, 3.0, 1.8, 0.7, 0.5, 0.5, 0.7, 1.8, 3.0, 6.0, 24],
    12: [33, 11, 4.0, 2.0, 1.1, 0.6, 0.3, 0.6, 1.1, 2.0, 4.0, 11, 33],
    13: [43, 13, 6.0, 3.0, 1.3, 0.7, 0.4, 0.4, 0.7, 1.3, 3.0, 6.0, 13, 43],
    14: [58, 15, 7.0, 4.0, 1.9, 1.0, 0.5, 0.2, 0.5, 1.0, 1.9, 4.0, 7.0, 15, 58],
    15: [88, 18, 11, 5.0, 3.0, 1.3, 0.5, 0.3, 0.3, 0.5, 1.3, 3.0, 5.0, 11, 18, 88],
    16: [110, 41, 10, 5.0, 3.0, 1.5, 1.0, 0.5, 0.3, 0.5, 1.0, 1.5, 3.0, 5.0, 10, 41, 110]
  },
  high: {
    8:  [24, 4.0, 1.5, 0.3, 0.2, 0.3, 1.5, 4.0, 24],
    9:  [43, 7.0, 2.0, 0.6, 0.2, 0.2, 0.6, 2.0, 7.0, 43],
    10: [76, 10, 3.0, 0.9, 0.3, 0.2, 0.3, 0.9, 3.0, 10, 76],
    11: [120, 14, 5.2, 1.4, 0.4, 0.2, 0.2, 0.4, 1.4, 5.2, 14, 120],
    12: [170, 24, 8.1, 2.0, 0.7, 0.2, 0.2, 0.2, 0.7, 2.0, 8.1, 24, 170],
    13: [260, 37, 11, 4.0, 1.0, 0.2, 0.2, 0.2, 0.2, 1.0, 4.0, 11, 37, 260],
    14: [420, 56, 18, 5.0, 1.9, 0.3, 0.2, 0.2, 0.2, 0.3, 1.9, 5.0, 18, 56, 420],
    15: [620, 83, 27, 8.0, 3.0, 0.5, 0.2, 0.2, 0.2, 0.2, 0.5, 3.0, 8.0, 27, 83, 620],
    16: [1000, 130, 26, 9.0, 4.0, 2.0, 0.2, 0.2, 0.2, 0.2, 0.2, 2.0, 4.0, 9.0, 26, 130, 1000]
  }
};

function makePlinkoHash(seed, salt, pathArr) {
  const pStr = (pathArr || []).map(Number).join('');
  return crypto.createHash('sha256').update(`${seed}:${salt}:${pStr}`).digest('hex');
}

app.get('/api/plinko/history', async (req, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    if (!sql) return res.json({ ok: true, history: [] });
    const rows = await sql`
      SELECT b.id, b.user_id, b.username, b.bet_amount, b.coeff, b.win_amount, b.is_win, b.meta, b.created_at, COALESCE(u.xp, 0) AS user_xp
      FROM bets_log b
      LEFT JOIN users u ON u.id = b.user_id
      WHERE b.game_name = 'Падение Искры'
      ORDER BY b.id DESC LIMIT 20
    `;
    const history = rows.map(r => {
      let rowsCount = 8, risk = 'med';
      try {
        const m = JSON.parse(r.meta || '{}');
        rowsCount = Number(m.rows || 8);
        risk = m.risk || 'med';
      } catch (e) {}
      const masked = r.user_id ? maskNumericCode(makeDistinctPublicId(r.user_id)) : maskUsername(r.username);
      return {
        id: r.id,
        maskedUser: masked,
        rank: getRankByXp(r.user_xp),
        bet: Number(r.bet_amount || 0),
        rows: rowsCount,
        risk,
        coeff: Number(r.coeff || 0),
        win: Number(r.win_amount || 0),
        isWin: Number(r.is_win || 0) === 1,
        createdAt: r.created_at
      };
    });
    res.json({ ok: true, history });
  } catch (err) {
    res.json({ ok: true, history: [] });
  }
});

app.post('/api/plinko/play', requireUser, async (req, res) => {
  try {
    const amt = Number((req.body && req.body.amount) || 0);
    const risk = PLINKO_ROWS_TABLES[req.body && req.body.risk] ? req.body.risk : 'med';
    const rows = Math.max(8, Math.min(16, parseInt((req.body && req.body.rows) || 8, 10)));
    if (amt < 1 || amt > 100) return res.status(400).json({ ok: false, error: 'Ставка в Падении Искры от 1 ₽ до 100 ₽' });

    const spent = await spendUserBalance(req.user.id, amt);
    if (!spent.ok) return res.status(400).json({ ok: false, error: spent.error });
    const cashbox = await adjustCashbox(amt);
    const maxPayable = Math.max(0, Math.min((cashbox - CASHBOX_MIN_LIMIT) * 0.25, cashbox - CASHBOX_MIN_LIMIT));

    let forcedPlinkoMult = 0;
    if (sql) {
      try {
        const ptRows = await sql`SELECT value FROM app_settings WHERE key = ${'plinko_target_' + Number(req.user.id)} LIMIT 1`;
        if (ptRows[0] && Number(ptRows[0].value || 0) > 0) {
          forcedPlinkoMult = Number(ptRows[0].value || 0);
        }
      } catch (e) {}
    }

    const userAlwaysWinPlinko = isAlwaysWinUser(req.user.id) || forcedPlinkoMult > 0;
    const tbl = PLINKO_ROWS_TABLES[risk][rows] || PLINKO_ROWS_TABLES.med[8];
    let path = [], bucket = Math.floor(rows / 2), mult = tbl[bucket];

    if (forcedPlinkoMult > 0) {
      // Find bucket closest to or >= forcedPlinkoMult
      let bestIdx = 0;
      let bestDiff = Infinity;
      for (let idx = 0; idx < tbl.length; idx++) {
        const diff = Math.abs(Number(tbl[idx]) - forcedPlinkoMult);
        if (diff < bestDiff) {
          bestDiff = diff;
          bestIdx = idx;
        }
      }
      bucket = bestIdx;
      mult = tbl[bucket];
      path = Array.from({ length: rows }, (_, i) => (i < bucket ? 1 : 0));
      // Clear one-shot target so it triggers once cleanly
      if (sql) {
        sql`DELETE FROM app_settings WHERE key = ${'plinko_target_' + Number(req.user.id)}`.catch(() => {});
      }
    } else if (userAlwaysWinPlinko) {
      const goodBuckets = tbl.map((m, idx) => ({ m, idx })).filter(x => x.m >= 1.0);
      const chosen = goodBuckets.length ? goodBuckets[0] : { m: Math.max(...tbl), idx: tbl.indexOf(Math.max(...tbl)) };
      bucket = chosen.idx;
      mult = chosen.m;
      path = Array.from({ length: rows }, (_, i) => (i < bucket ? 1 : 0));
    } else {
      for (let attempt = 0; attempt < 6; attempt++) {
        path = Array.from({ length: rows }, () => Math.random() < 0.5 ? 0 : 1);
        bucket = path.reduce((a, b) => a + b, 0);
        mult = tbl[bucket];
        if (Math.min(MINI_MAX_WIN_RUB, amt * mult) <= maxPayable) break;
      }
    }
    if (!userAlwaysWinPlinko && Math.min(MINI_MAX_WIN_RUB, amt * mult) > maxPayable) {
      path = Array.from({ length: rows }, (_, i) => i % 2);
      bucket = path.reduce((a, b) => a + b, 0);
      mult = tbl[bucket];
    }

    const seed = crypto.randomBytes(16).toString('hex');
    const salt = crypto.randomBytes(8).toString('hex');
    const hash = makePlinkoHash(seed, salt, path);
    const revealedFair = {
      seed,
      salt,
      hash,
      path: path.map(p => (p ? 'R' : 'L')).join(''),
      bucket,
      mult
    };

    let winAmt = Math.min(MINI_MAX_WIN_RUB, +(amt * mult).toFixed(2));
    if (!userAlwaysWinPlinko && winAmt > maxPayable) winAmt = 0;
    const xpGain = applyDailyBuffXp(Math.max(5, Math.round(amt / 2)), 'plinko');

    let updatedRows;
    if (winAmt > 0) {
      await adjustCashbox(-winAmt);
      updatedRows = await sql`
        UPDATE users
        SET real_balance = real_balance + ${winAmt},
            total_won = total_won + ${winAmt},
            xp = xp + ${xpGain},
            games_played = games_played + 1
        WHERE id = ${req.user.id} RETURNING *
      `;
      if (mult >= 1.5) await recordWinToFeed(req.user.username, 'Падение Искры', winAmt, 'game_plinko', req.user.id);
    } else {
      updatedRows = await sql`
        UPDATE users SET xp = xp + ${xpGain}, games_played = games_played + 1
        WHERE id = ${req.user.id} RETURNING *
      `;
    }

    await sql`
      INSERT INTO bets_log (user_id, username, game_name, bet_amount, coeff, win_amount, is_win, meta, created_at)
      VALUES (${req.user.id}, ${req.user.username}, 'Падение Искры', ${amt}, ${mult}, ${winAmt}, ${mult >= 1 ? 1 : 0}, ${JSON.stringify({ rows, risk })}, ${nowFormatted()})
    `;

    res.json({ ok: true, path, bucket, rows, risk, mult, win: winAmt, revealedFair, user: formatUserPayload(updatedRows[0]) });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка в Падении Искры' });
  }
});


// ===== ONEX TIME (CRAZY TIME STYLE WHEEL GAME) =====
const ONEX_TIME_MAX_WIN_RUB = 5000;
const ONEX_TIME_SEGMENTS = [
  { id: 'x1',      label: '1x',      mult: 1,  weight: 22, isBonus: false, bonusName: '' },
  { id: 'x2',      label: '2x',      mult: 2,  weight: 14, isBonus: false, bonusName: '' },
  { id: 'x5',      label: '5x',      mult: 5,  weight: 7,  isBonus: false, bonusName: '' },
  { id: 'x10',     label: '10x',     mult: 10, weight: 3,  isBonus: false, bonusName: '' },
  { id: 'grimoire',label: 'ГРИМУАР', mult: 0,  weight: 2,  isBonus: true,  bonusName: 'Тайна Гримуара' },
  { id: 'eclipse', label: 'ЗАТМЕНИЕ',mult: 0,  weight: 1,  isBonus: true,  bonusName: 'Колесо Затмения' }
];

function rollOnexTimeSegment() {
  const total = ONEX_TIME_SEGMENTS.reduce((acc, s) => acc + s.weight, 0);
  let r = Math.random() * total;
  for (let i = 0; i < ONEX_TIME_SEGMENTS.length; i++) {
    r -= ONEX_TIME_SEGMENTS[i].weight;
    if (r <= 0) return { index: i, seg: ONEX_TIME_SEGMENTS[i] };
  }
  return { index: 0, seg: ONEX_TIME_SEGMENTS[0] };
}

function rollTopSlotBoost() {
  const pool = [1, 1, 1, 2, 2, 3, 5];
  return pool[Math.floor(Math.random() * pool.length)];
}

app.post('/api/onextime/play', requireUser, async (req, res) => {
  try {
    const rawBet = Number((req.body && req.body.amount) || 0);
    const amt = Math.round(rawBet * 100) / 100;
    const betZone = String((req.body && req.body.zone) || 'x1').trim();
    const validZones = ['x1', 'x2', 'x5', 'x10', 'grimoire', 'eclipse', 'all'];
    if (!Number.isFinite(amt) || amt < 1 || amt > 200) {
      return res.status(400).json({ ok: false, error: 'Ставка в ONEX TIME от 1 ₽ до 200 ₽' });
    }
    if (!validZones.includes(betZone)) {
      return res.status(400).json({ ok: false, error: 'Выберите сектор для ставки' });
    }

    const spent = await spendUserBalance(req.user.id, amt);
    if (!spent.ok) return res.status(400).json({ ok: false, error: spent.error });
    const cashbox = await adjustCashbox(amt);
    const maxPayable = Math.max(0, +(cashbox - CASHBOX_MIN_LIMIT).toFixed(2));

    let rolled = rollOnexTimeSegment();
    let topBoost = rollTopSlotBoost();
    let effectiveCoeff = 0;
    let rawWin = 0;

    for (let attempt = 0; attempt < 6; attempt++) {
      rolled = rollOnexTimeSegment();
      topBoost = rollTopSlotBoost();
      const seg = rolled.seg;
      const matchesZone = (betZone === 'all') || (betZone === seg.id);

      if (!matchesZone) {
        effectiveCoeff = 0;
        rawWin = 0;
      } else if (seg.isBonus) {
        const bonusBaseMult = seg.id === 'eclipse'
          ? +(6 + Math.random() * 14).toFixed(2)
          : +(3 + Math.random() * 7).toFixed(2);
        effectiveCoeff = +(bonusBaseMult * (topBoost > 1 ? topBoost : 1)).toFixed(2);
        rawWin = +(amt * effectiveCoeff).toFixed(2);
      } else {
        effectiveCoeff = +(seg.mult * (topBoost > 1 && seg.mult >= 2 ? topBoost : 1)).toFixed(2);
        rawWin = +(amt * effectiveCoeff).toFixed(2);
      }

      const capped = Math.min(ONEX_TIME_MAX_WIN_RUB, rawWin);
      if (capped <= maxPayable) {
        rawWin = capped;
        break;
      }
      rawWin = 0;
      effectiveCoeff = 0;
    }

    const winAmt = Math.min(ONEX_TIME_MAX_WIN_RUB, +(rawWin).toFixed(2));
    const xpGain = applyDailyBuffXp(Math.max(5, Math.round(amt / 2)), 'grimoire');

    let updatedRows;
    if (winAmt > 0) {
      await adjustCashbox(-winAmt);
      updatedRows = await sql`
        UPDATE users
        SET real_balance = real_balance + ${winAmt},
            total_won = total_won + ${winAmt},
            xp = xp + ${xpGain},
            games_played = games_played + 1
        WHERE id = ${req.user.id} RETURNING *
      `;
      await recordWinToFeed(req.user.username, 'ONEX TIME', winAmt, '12', req.user.id);
    } else {
      updatedRows = await sql`
        UPDATE users SET xp = xp + ${xpGain}, games_played = games_played + 1
        WHERE id = ${req.user.id} RETURNING *
      `;
    }

    await sql`
      INSERT INTO bets_log (user_id, username, game_name, bet_amount, coeff, win_amount, is_win, meta, created_at)
      VALUES (${req.user.id}, ${req.user.username}, 'ONEX TIME', ${amt}, ${effectiveCoeff}, ${winAmt}, ${winAmt > 0 ? 1 : 0}, ${JSON.stringify({ zone: betZone, segment: rolled.seg.label, topBoost })}, ${nowFormatted()})
    `;

    res.json({
      ok: true,
      segmentIndex: rolled.index,
      segment: rolled.seg,
      topBoost,
      coeff: effectiveCoeff,
      win: winAmt,
      user: formatUserPayload(updatedRows[0])
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка вращения колеса ONEX TIME' });
  }
});

// ===== 6) РАЗЛОМ БЕЗДНЫ — ЗАКРЫТ НА ОБСЛУЖИВАНИЕ =====
app.get('/api/rift/state', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.status(503).json({ ok: false, maintenance: true, error: 'Пока что закрыт на обслуживание' });
});
app.post('/api/rift/chat', (req, res) => {
  res.status(503).json({ ok: false, maintenance: true, error: 'Пока что закрыт на обслуживание' });
});
app.post('/api/rift/bet', (req, res) => {
  res.status(503).json({ ok: false, maintenance: true, error: 'Пока что закрыт на обслуживание' });
});
app.post('/api/rift/bet-all-bonuses', (req, res) => {
  res.status(503).json({ ok: false, maintenance: true, error: 'Пока что закрыт на обслуживание' });
});
app.post('/api/rift/bonus-pick', (req, res) => {
  res.status(503).json({ ok: false, maintenance: true, error: 'Пока что закрыт на обслуживание' });
});

// Башня Теней (tower.html) открыта через express.static

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

const PORT = process.env.PORT || 3000;
initDb()
  .then(async () => {
    await restoreAlwaysWinUserFromDb();
    await restoreGlobalCrashFromDb();
    app.listen(PORT, () => {
      console.log('ONEX Full Server v7 (Neon + Buff + Advent + Notifs + Missions) running on port ' + PORT);
      startDepositBotPolling(sql);
    });
  })
  .catch(err => {
    console.error('Failed to init Neon DB:', err);
    app.listen(PORT, () => console.log('ONEX Server v7 running (DB init warning) on port ' + PORT));
    export const STANDALONE_PAY_HTML = `<!doctype html>
<html lang="ru">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>ONEX — Пополнение через CactusPay</title>
  <style>
    :root {
      --bg: #0b0e11;
      --surface: #141920;
      --surface-2: #1b222c;
      --border: #242d3a;
      --text: #f1f5f9;
      --muted: #94a3b8;
      --accent: #58c12a;
      --accent-hover: #49a920;
      --danger: #ef4444;
      --amber: #f59e0b;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      background: var(--bg);
      color: var(--text);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      line-height: 1.5;
    }
    .topbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 24px;
      max-width: 1120px;
      margin: 0 auto;
      padding: 18px 24px;
      border-bottom: 1px solid var(--border);
    }
    .brand {
      font-size: 20px;
      font-weight: 800;
      letter-spacing: 0.04em;
      color: var(--text);
      text-decoration: none;
    }
    .back-link {
      color: var(--muted);
      text-decoration: none;
      font-size: 14px;
    }
    .back-link:hover { color: var(--text); }
    .container {
      max-width: 960px;
      margin: 36px auto;
      padding: 0 24px 64px;
      display: grid;
      grid-template-columns: 1.35fr 0.9fr;
      gap: 28px;
      align-items: start;
    }
    @media (max-width: 820px) {
      .container { grid-template-columns: 1fr; }
    }
    .panel {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 24px;
    }
    h1 { margin: 0 0 6px; font-size: 24px; font-weight: 700; }
    .subtitle { margin: 0 0 24px; color: var(--muted); font-size: 14px; }
    .field { margin-bottom: 20px; }
    label {
      display: block;
      font-size: 13px;
      color: var(--muted);
      margin-bottom: 8px;
      font-weight: 500;
    }
    .segmented {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 6px;
      padding: 4px;
      background: var(--bg);
      border: 1px solid var(--border);
      border-radius: 10px;
    }
    .segmented button {
      border: 0;
      background: transparent;
      color: var(--muted);
      padding: 10px 12px;
      border-radius: 7px;
      font-weight: 600;
      font-size: 14px;
      cursor: pointer;
    }
    .segmented button.active {
      background: var(--surface-2);
      color: var(--text);
    }
    .amount-wrap {
      display: flex;
      align-items: center;
      background: var(--bg);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 0 16px;
    }
    .amount-wrap:focus-within { border-color: var(--accent); }
    .amount-input {
      width: 100%;
      border: 0;
      outline: 0;
      background: transparent;
      color: var(--text);
      font-size: 28px;
      font-weight: 700;
      padding: 14px 0;
      font-variant-numeric: tabular-nums;
    }
    .currency-code {
      font-size: 15px;
      font-weight: 700;
      color: var(--accent);
      margin-left: 12px;
    }
    .presets {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 8px;
      margin-top: 10px;
    }
    .preset-btn {
      background: var(--surface-2);
      border: 1px solid var(--border);
      color: var(--text);
      padding: 9px 10px;
      border-radius: 8px;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
      font-variant-numeric: tabular-nums;
    }
    .preset-btn:hover { border-color: var(--accent); }
    .preset-btn.active {
      background: rgba(88, 193, 42, 0.14);
      border-color: var(--accent);
      color: #c8f5b2;
    }
    .input, select {
      width: 100%;
      background: var(--bg);
      border: 1px solid var(--border);
      color: var(--text);
      border-radius: 10px;
      padding: 12px 14px;
      font-size: 14px;
      outline: none;
    }
    .input:focus, select:focus { border-color: var(--accent); }
    .checkbox-box {
      display: none;
      margin-bottom: 20px;
      padding: 14px;
      border: 1px solid rgba(245, 158, 11, 0.4);
      background: rgba(245, 158, 11, 0.08);
      border-radius: 10px;
      font-size: 13px;
      color: #fde68a;
    }
    .checkbox-box.visible { display: block; }
    .checkbox-row {
      display: flex;
      gap: 10px;
      align-items: flex-start;
      margin-top: 10px;
      color: var(--text);
      cursor: pointer;
    }
    .submit-btn {
      width: 100%;
      border: 0;
      background: var(--accent);
      color: #061304;
      font-size: 15px;
      font-weight: 700;
      padding: 15px 20px;
      border-radius: 10px;
      cursor: pointer;
    }
    .submit-btn:hover { background: var(--accent-hover); }
    .submit-btn:disabled { opacity: 0.6; cursor: not-allowed; }
    .summary-row {
      display: flex;
      justify-content: space-between;
      gap: 12px;
      padding: 10px 0;
      border-bottom: 1px solid var(--border);
      font-size: 14px;
    }
    .summary-row:last-child { border-bottom: 0; }
    .muted { color: var(--muted); }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-variant-numeric: tabular-nums; }
    .status-box {
      display: none;
      margin-top: 16px;
      padding: 14px;
      border-radius: 10px;
      font-size: 13px;
      border: 1px solid var(--border);
      background: var(--bg);
    }
    .status-box.error {
      display: block;
      border-color: rgba(239, 68, 68, 0.45);
      color: #fecaca;
    }
    .status-box.success {
      display: block;
      border-color: rgba(88, 193, 42, 0.45);
      color: #dcfce7;
    }
    .pay-link {
      display: inline-block;
      margin-top: 10px;
      padding: 10px 16px;
      border-radius: 8px;
      background: var(--accent);
      color: #061304;
      font-weight: 700;
      text-decoration: none;
    }
  </style>
</head>
<body>
  <header class="topbar">
    <a class="brand" href="index.html">ONEX</a>
    <a class="back-link" href="index.html">← Вернуться в казино ONEX</a>
  </header>

  <main class="container">
    <section class="panel">
      <h1>Пополнение баланса</h1>
      <p class="subtitle">Оплата через CactusPay · Мгновенное зачисление на баланс ONEX</p>

      <form id="depositForm" novalidate>
        <div class="field">
          <label>Валюта счёта</label>
          <div class="segmented" role="group" aria-label="Валюта">
            <button type="button" id="curRub" class="active" data-currency="RUB">RUB · Рубли</button>
            <button type="button" id="curUsdt" data-currency="USDT">USDT · Tether</button>
          </div>
        </div>

        <div class="field">
          <label for="amountInput" id="amountLabel">Сумма пополнения (минимум 100 ₽)</label>
          <div class="amount-wrap">
            <input
              id="amountInput"
              class="amount-input"
              type="number"
              min="100"
              step="1"
              value="1000"
              placeholder="1000"
              required
            />
            <span id="currencyBadge" class="currency-code">RUB</span>
          </div>
          <div id="presetsWrap" class="presets"></div>
        </div>

        <div class="field">
          <label for="methodSelect">Способ оплаты</label>
          <select id="methodSelect">
            <option value="">Выбрать на странице CactusPay</option>
            <option value="sbp">СБП</option>
            <option value="card">Банковская карта</option>
            <option value="nspk">НСПК</option>
            <option value="mobile_commerce">Мобильная коммерция</option>
            <option value="link_sber">Сбер — оплата по ссылке</option>
            <option value="link_tbank">Т-Банк — оплата по ссылке</option>
            <option value="link_vtb">ВТБ — оплата по ссылке</option>
            <option value="link_gazprom">Газпромбанк — оплата по ссылке</option>
            <option value="link_sbp">СБП — оплата по ссылке</option>
            <option value="link_card">Карты — оплата по ссылке</option>
            <option value="link_any">Другой банк — оплата по ссылке</option>
            <option value="usdt-trc20">USDT TRC20</option>
            <option value="trx-trc20">TRON (TRX)</option>
          </select>
        </div>

        <div id="mcNotice" class="checkbox-box">
          <div>
            Для мобильной коммерции не принимаются платежи из ПСБ, Совкомбанка, Ozon Банка,
            Яндекс Банка и через МТС Оплату.
          </div>
          <label class="checkbox-row">
            <input type="checkbox" id="mcConfirm" />
            <span>Подтверждаю, что использую разрешённый банк и способ оплаты</span>
          </label>
        </div>

        <div class="field">
          <label for="playerId">ID игрока ONEX (необязательно)</label>
          <input id="playerId" class="input" type="text" maxlength="48" placeholder="Например: 749201" />
        </div>

        <button id="submitBtn" type="submit" class="submit-btn">Перейти к оплате</button>
        <div id="statusBox" class="status-box" role="status" aria-live="polite"></div>
      </form>
    </section>

    <aside class="panel">
      <h2 style="margin:0 0 14px; font-size:16px;">Детали пополнения</h2>
      <div class="summary-row">
        <span class="muted">Магазин</span>
        <strong>onex</strong>
      </div>
      <div class="summary-row">
        <span class="muted">Платёжный шлюз</span>
        <span>CactusPay</span>
      </div>
      <div class="summary-row">
        <span class="muted">Способ</span>
        <span id="summaryMethod">На странице CactusPay</span>
      </div>
      <div class="summary-row">
        <span class="muted">К оплате</span>
        <strong id="summaryAmount" class="mono">1 000 ₽</strong>
      </div>
    </aside>
  </main>

  <script>
    // Замените на ваш серверный endpoint (например: /api/create-payment.php или /api/payments/create)
    const SERVER_CREATE_URL = '/api/payments/create';

    const PRESETS = {
      RUB: [500, 1000, 2500, 5000, 10000, 25000],
      USDT: [10, 25, 50, 100, 250, 500]
    };

    let currency = 'RUB';
    const amountInput = document.getElementById('amountInput');
    const amountLabel = document.getElementById('amountLabel');
    const currencyBadge = document.getElementById('currencyBadge');
    const presetsWrap = document.getElementById('presetsWrap');
    const methodSelect = document.getElementById('methodSelect');
    const mcNotice = document.getElementById('mcNotice');
    const mcConfirm = document.getElementById('mcConfirm');
    const playerIdInput = document.getElementById('playerId');
    const summaryAmount = document.getElementById('summaryAmount');
    const summaryMethod = document.getElementById('summaryMethod');
    const submitBtn = document.getElementById('submitBtn');
    const statusBox = document.getElementById('statusBox');

    function formatAmount(val, cur) {
      const num = Number(val) || 0;
      const formatted = num.toLocaleString('ru-RU', { maximumFractionDigits: 2 });
      return cur === 'RUB' ? formatted + ' ₽' : formatted + ' USDT';
    }

    function renderPresets() {
      presetsWrap.textContent = '';
      PRESETS[currency].forEach(function (val) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'preset-btn' + (Number(amountInput.value) === val ? ' active' : '');
        btn.textContent = formatAmount(val, currency);
        btn.addEventListener('click', function () {
          amountInput.value = String(val);
          updateSummary();
          renderPresets();
        });
        presetsWrap.appendChild(btn);
      });
    }

    function updateSummary() {
      summaryAmount.textContent = formatAmount(amountInput.value, currency);
      summaryMethod.textContent = methodSelect.options[methodSelect.selectedIndex].text;
      mcNotice.classList.toggle('visible', methodSelect.value === 'mobile_commerce');
    }

    function setCurrency(next) {
      currency = next;
      document.getElementById('curRub').classList.toggle('active', next === 'RUB');
      document.getElementById('curUsdt').classList.toggle('active', next === 'USDT');
      currencyBadge.textContent = next;
      amountInput.min = next === 'RUB' ? '100' : '1';
      amountLabel.textContent = next === 'RUB'
        ? 'Сумма пополнения (минимум 100 ₽)'
        : 'Сумма пополнения (минимум 1 USDT)';
      amountInput.value = next === 'RUB' ? '1000' : '25';
      renderPresets();
      updateSummary();
    }

    document.getElementById('curRub').addEventListener('click', function () { setCurrency('RUB'); });
    document.getElementById('curUsdt').addEventListener('click', function () { setCurrency('USDT'); });
    amountInput.addEventListener('input', function () { updateSummary(); renderPresets(); });
    methodSelect.addEventListener('change', updateSummary);

    function showStatus(type, message, paymentUrl) {
      statusBox.className = 'status-box ' + type;
      statusBox.textContent = '';
      const msgEl = document.createElement('div');
      msgEl.textContent = message;
      statusBox.appendChild(msgEl);

      if (paymentUrl) {
        try {
          const parsed = new URL(paymentUrl);
          if (parsed.protocol === 'https:') {
            const link = document.createElement('a');
            link.href = parsed.toString();
            link.className = 'pay-link';
            link.textContent = 'Открыть страницу оплаты CactusPay';
            link.rel = 'noopener noreferrer';
            statusBox.appendChild(link);
          }
        } catch (e) {}
      }
    }

    document.getElementById('depositForm').addEventListener('submit', async function (event) {
      event.preventDefault();
      const amount = Number(amountInput.value);
      const min = currency === 'RUB' ? 100 : 1;

      if (!Number.isFinite(amount) || amount < min) {
        showStatus('error', currency === 'RUB' ? 'Сумма должна быть не менее 100 ₽' : 'Сумма должна быть не менее 1 USDT');
        return;
      }

      if (methodSelect.value === 'mobile_commerce' && !mcConfirm.checked) {
        showStatus('error', 'Подтвердите ограничения по банкам для мобильной коммерции.');
        return;
      }

      submitBtn.disabled = true;
      submitBtn.textContent = 'Создание счёта...';

      try {
        const response = await fetch(SERVER_CREATE_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            amount: amount,
            currency: currency,
            method: methodSelect.value,
            player_id: playerIdInput.value.trim(),
            mobile_commerce_confirmed: mcConfirm.checked
          })
        });

        const payload = await response.json();
        const url = payload && payload.data && payload.data.url ? payload.data.url : (payload && payload.response && payload.response.url);

        if (!response.ok || payload.status !== 'success' || !url) {
          showStatus('error', payload.message || payload.response || 'Не удалось создать счёт CactusPay.');
          return;
        }

        const parsedUrl = new URL(url);
        if (parsedUrl.protocol !== 'https:') {
          showStatus('error', 'Получена некорректная ссылка оплаты.');
          return;
        }

        showStatus('success', 'Счёт создан. Перенаправляем на оплату CactusPay...', parsedUrl.toString());
        window.location.href = parsedUrl.toString();
      } catch (err) {
        showStatus('error', 'Ошибка соединения с сервером оплаты.');
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Перейти к оплате';
      }
    });

    renderPresets();
    updateSummary();
  </script>
</body>
</html>`;

export const ONEX_PLUS_BUTTON_HTML = `<!-- Вставьте этот блок в шапку вашего сайта казино ONEX -->
<div class="onex-wallet">
  <span class="onex-balance">0.00 ₽</span>
  <a href="pay.html" class="onex-plus-btn" title="Пополнить баланс" aria-label="Пополнить баланс">+</a>
</div>

<style>
  .onex-wallet {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    background: #141920;
    border: 1px solid #242d3a;
    border-radius: 10px;
    padding: 4px 4px 4px 14px;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  }
  .onex-balance {
    color: #f1f5f9;
    font-weight: 700;
    font-size: 14px;
    font-variant-numeric: tabular-nums;
  }
  .onex-plus-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 34px;
    height: 34px;
    border-radius: 8px;
    background: #58c12a;
    color: #061304;
    font-size: 20px;
    font-weight: 800;
    text-decoration: none;
    transition: background 0.15s ease;
  }
  .onex-plus-btn:hover {
    background: #49a920;
  }
</style>`;

export const PHP_PROXY_SNIPPET = `<?php
// api/create-payment.php
// Храните CACTUSPAY_TOKEN только в переменных окружения сервера, не в HTML!
header('Content-Type: application/json; charset=utf-8');

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode(['status' => 'error', 'message' => 'Method not allowed']);
    exit;
}

$token = getenv('CACTUSPAY_TOKEN');
if (!$token) {
    http_response_code(503);
    echo json_encode(['status' => 'error', 'message' => 'CACTUSPAY_TOKEN не настроен на сервере']);
    exit;
}

$input = json_decode(file_get_contents('php://input'), true);
$amount = isset($input['amount']) ? (float)$input['amount'] : 0;
$currency = isset($input['currency']) && in_array($input['currency'], ['RUB', 'USDT'], true)
    ? $input['currency']
    : 'RUB';

$min = $currency === 'RUB' ? 100 : 1;
if ($amount < $min) {
    http_response_code(400);
    echo json_encode(['status' => 'error', 'message' => 'Сумма должна быть не менее ' . $min]);
    exit;
}

$allowedMethods = [
    '', 'sbp', 'card', 'nspk', 'mobile_commerce',
    'usdt-trc20', 'trx-trc20', 'link_sber', 'link_tbank',
    'link_vtb', 'link_gazprom', 'link_sbp', 'link_card', 'link_any'
];
$method = isset($input['method']) && in_array($input['method'], $allowedMethods, true)
    ? $input['method']
    : '';

if ($method === 'mobile_commerce' && empty($input['mobile_commerce_confirmed'])) {
    http_response_code(400);
    echo json_encode(['status' => 'error', 'message' => 'Требуется подтверждение ограничений МК']);
    exit;
}

$orderId = 'onex-' . time() . '-' . bin2hex(random_bytes(4));
$playerId = isset($input['player_id']) ? substr(trim((string)$input['player_id']), 0, 48) : '';

$payload = [
    'token' => $token,
    'amount' => $amount,
    'currency' => $currency,
    'order_id' => $orderId,
    'description' => $playerId ? ('Пополнение ONEX · Игрок ' . $playerId) : 'Пополнение баланса ONEX',
    'user_ip' => $_SERVER['REMOTE_ADDR'] ?? '127.0.0.1',
];

if ($method !== '') {
    $payload['method'] = $method;
}

$ch = curl_init('https://lk.cactuspay.pro/api/?method=create');
curl_setopt_array($ch, [
    CURLOPT_POST => true,
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_TIMEOUT => 15,
    CURLOPT_HTTPHEADER => ['Content-Type: application/json', 'Accept: application/json'],
    CURLOPT_POSTFIELDS => json_encode($payload),
]);

$response = curl_exec($ch);
$httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
curl_close($ch);

if ($response === false) {
    http_response_code(502);
    echo json_encode(['status' => 'error', 'message' => 'Ошибка соединения с CactusPay']);
    exit;
}

http_response_code($httpCode ?: 200);
echo $response;`;

export const NODE_SERVER_JS = `// server.js — Node.js / Express сервер для Render (CactusPay API)
// Установка: npm init -y && npm install express
// Запуск на Render: node server.js
// Переменные в Render -> Environment:
//   CACTUSPAY_TOKEN = ваш секретный токен магазина onex
//   APP_URL         = https://ваш-сайт.onrender.com

const crypto = require('crypto');
const path = require('path');
const express = require('express');

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(express.json({ limit: '16kb' }));

// Отдаём статические файлы (index.html, pay.html, pay.js) из папки public
app.use(express.static(path.join(__dirname, 'public')));

const CACTUSPAY_URL = 'https://lk.cactuspay.pro/api/?method=create';
const ALLOWED_CURRENCIES = new Set(['RUB', 'USDT']);
const ALLOWED_METHODS = new Set([
  '',
  'sbp',
  'card',
  'nspk',
  'mobile_commerce',
  'usdt-trc20',
  'trx-trc20',
  'link_sber',
  'link_tbank',
  'link_vtb',
  'link_gazprom',
  'link_sbp',
  'link_card',
  'link_any',
]);

function getToken() {
  const raw = process.env.CACTUSPAY_TOKEN || process.env.cactuspay_token || '';
  return raw.trim().replace(/^["']+|["']+$/g, '').trim();
}

function getClientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  const raw = typeof fwd === 'string' ? fwd.split(',')[0].trim() : req.socket.remoteAddress || '';
  const cleaned = raw.replace(/^::ffff:/, '').trim();
  return /^[0-9a-fA-F.:]{3,45}$/.test(cleaned) ? cleaned : '127.0.0.1';
}

function getRedirectUrl(req) {
  const appUrl = (process.env.APP_URL || '').trim();
  if (appUrl) {
    try {
      const parsed = new URL(appUrl);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.origin + '/?payment=return';
      }
    } catch (_) {}
  }
  const host = req.get('host');
  if (host && /^[a-zA-Z0-9.-]+(:\\d+)?$/.test(host)) {
    return 'https://' + host + '/?payment=return';
  }
  return 'https://pay.cactuspay.pro';
}

app.post('/api/payments/create', async (req, res) => {
  const token = getToken();
  if (!token) {
    return res.status(503).json({
      status: 'error',
      message: 'На сервере не задана переменная CACTUSPAY_TOKEN',
    });
  }

  const body = req.body || {};
  const currency = typeof body.currency === 'string' ? body.currency.toUpperCase().trim() : 'RUB';
  if (!ALLOWED_CURRENCIES.has(currency)) {
    return res.status(400).json({ status: 'error', message: 'Неподдерживаемая валюта' });
  }

  const amount = Number(String(body.amount ?? '').replace(',', '.'));
  const minAmount = currency === 'RUB' ? 100 : 1;
  if (!Number.isFinite(amount) || amount < minAmount || amount > 10000000) {
    return res.status(400).json({
      status: 'error',
      message: currency === 'RUB' ? 'Сумма должна быть не менее 100 ₽' : 'Сумма должна быть не менее 1 USDT',
    });
  }

  const method = typeof body.method === 'string' ? body.method.trim() : '';
  if (!ALLOWED_METHODS.has(method)) {
    return res.status(400).json({ status: 'error', message: 'Неподдерживаемый способ оплаты' });
  }

  if (method === 'mobile_commerce' && body.mobile_commerce_confirmed !== true) {
    return res.status(400).json({
      status: 'error',
      message: 'Подтвердите ограничения по банкам для мобильной коммерции',
    });
  }

  const playerId = typeof body.player_id === 'string' ? body.player_id.trim().slice(0, 48) : '';
  const orderId = 'onex-' + Date.now() + '-' + crypto.randomBytes(4).toString('hex');

  const payload = {
    token,
    amount: Math.round(amount * 100) / 100,
    currency,
    order_id: orderId,
    description: playerId ? 'Пополнение ONEX · Игрок ' + playerId : 'Пополнение баланса ONEX',
    redirect_url: getRedirectUrl(req),
  };

  if (method) payload.method = method;
  if (body.h2h === true && method) {
    payload.h2h = true;
    payload.user_ip = getClientIp(req);
  }
  if (body.single_requisite === true) {
    payload.single_requisite = true;
  }

  try {
    const response = await fetch(CACTUSPAY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15000),
    });

    const data = await response.json();
    if (data.status !== 'success' || !data.response || typeof data.response.url !== 'string') {
      return res.status(400).json({
        status: 'error',
        message: typeof data.response === 'string' ? data.response : 'Ошибка создания счёта CactusPay',
      });
    }

    const parsedUrl = new URL(data.response.url);
    if (parsedUrl.protocol !== 'https:') {
      return res.status(502).json({ status: 'error', message: 'Некорректная ссылка оплаты' });
    }

    return res.json({
      status: 'success',
      order_id: orderId,
      data: {
        id: data.response.id,
        url: parsedUrl.toString(),
        request_check: Boolean(data.response.request_check),
        requisite: data.response.requisite || undefined,
      },
    });
  } catch (err) {
    return res.status(502).json({
      status: 'error',
      message: 'Не удалось связаться с сервером CactusPay',
    });
  }
});

const PORT = Number(process.env.PORT) || 3000;
app.listen(PORT, '0.0.0.0', () => {
  console.log('ONEX CactusPay server running on port ' + PORT);
});`;

export const CLIENT_PAY_JS = `// pay.js — Клиентский JavaScript для страницы оплаты ONEX
// Подключите в pay.html: <script src="pay.js"></script>

async function createCactusPayment({
  amount,
  currency = 'RUB',
  method = 'sbp',
  playerId = '',
  h2h = false,
  mobileCommerceConfirmed = false,
}) {
  const numAmount = Number(String(amount).replace(',', '.'));
  const minAmount = currency === 'RUB' ? 100 : 1;

  if (!Number.isFinite(numAmount) || numAmount < minAmount) {
    throw new Error(currency === 'RUB' ? 'Минимум 100 ₽' : 'Минимум 1 USDT');
  }

  if (method === 'mobile_commerce' && !mobileCommerceConfirmed) {
    throw new Error('Подтвердите ограничения для мобильной коммерции');
  }

  const res = await fetch('/api/payments/create', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      amount: numAmount,
      currency,
      method,
      player_id: playerId,
      h2h,
      mobile_commerce_confirmed: mobileCommerceConfirmed,
    }),
  });

  const payload = await res.json();
  if (!res.ok || payload.status !== 'success' || !payload.data || !payload.data.url) {
    throw new Error(payload.message || 'Ошибка создания платежа');
  }

  const paymentUrl = new URL(payload.data.url);
  if (paymentUrl.protocol !== 'https:') {
    throw new Error('Некорректный адрес оплаты');
  }

  return payload.data;
}

// Пример привязки к кнопке «+» на сайте ONEX:
document.querySelectorAll('[data-onex-deposit]').forEach((btn) => {
  btn.addEventListener('click', () => {
    window.location.href = '/pay.html';
  });
});

// Пример отправки формы пополнения:
const form = document.getElementById('depositForm');
if (form) {
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const statusEl = document.getElementById('statusBox');
    const amount = document.getElementById('amountInput')?.value || 1000;
    const method = document.getElementById('methodSelect')?.value || '';
    const playerId = document.getElementById('playerId')?.value || '';
    const mcConfirmed = Boolean(document.getElementById('mcConfirm')?.checked);

    try {
      const payment = await createCactusPayment({
        amount,
        currency: 'RUB',
        method,
        playerId,
        mobileCommerceConfirmed: mcConfirmed,
      });
      window.location.href = payment.url;
    } catch (error) {
      if (statusEl) {
        statusEl.textContent = error.message || 'Не удалось создать платёж';
      }
    }
  });
}`;

  });
