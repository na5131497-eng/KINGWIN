const express = require('express');
const path = require('path');
const crypto = require('crypto');
const { neon } = require('@neondatabase/serverless');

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

  await sql`
    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    )
  `;
  await sql`INSERT INTO app_settings (key, value) VALUES ('cashbox_balance', '2000') ON CONFLICT (key) DO NOTHING`;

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
    const p3d = randomTournamentPrizeRub();
    const p7d = randomTournamentPrizeRub();
    await sql`
      INSERT INTO tournaments (title, game_name, prize, places, rule, img_base, ends_at, status, created_at)
      VALUES
        ('Турнир 3 дня: Бездна', 'Бездна (Краш)', ${p3d + ' ₽'}, 10, 'Турнир на 3 дня — набери максимум выигрышей и раздели фонд (150–300 ₽)!', '7', ${nowMs + 3 * 86400000}, 'active', ${nowFormatted()}),
        ('Турнир 7 дней: Алтарь', 'Алтарь Рун', ${p7d + ' ₽'}, 10, 'Турнир на 7 дней — борись за топ весь цикл и раздели фонд (150–300 ₽)!', '8', ${nowMs + 7 * 86400000}, 'active', ${nowFormatted()})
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
    if (m && m.date === today) return m;
  } catch (e) {}
  return { date: today, crashBets: 0, crashDone: false, minerRounds: 0, minerDone: false, depDone: false };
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
      abyss: Number(u.rune_abyss || 0)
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
  // Атомарное списание на уровне PostgreSQL — полностью исключает гонку запросов (Race Condition)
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
  let spinsReward = 0;
  if (type === 'crash' && !m.crashDone) {
    m.crashBets++;
    if (m.crashBets >= 10) { m.crashDone = true; spinsReward += 1; }
  } else if (type === 'miner' && !m.minerDone) {
    m.minerRounds++;
    if (m.minerRounds >= 5) { m.minerDone = true; spinsReward += 1; }
  } else if (type === 'deposit' && !m.depDone) {
    m.depDone = true;
    spinsReward += 1;
  }
  await sql`
    UPDATE users
    SET missions_state = ${JSON.stringify(m)},
        spins = spins + ${spinsReward}
    WHERE id = ${Number(userId)}
  `;
  return spinsReward;
}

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
const CASHBOX_MIN_LIMIT = -300;
const onlineSessions = new Map();

function pruneOnline() {
  const cutoff = Date.now() - 25000;
  for (const [k, ts] of onlineSessions.entries()) {
    if (ts < cutoff) onlineSessions.delete(k);
  }
  return Math.max(1, onlineSessions.size);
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
const activeCrashRounds = new Map(); // userId -> { bet, crashPoint, flyStartMs, settled }
const activeMinerRounds = new Map(); // userId -> { bet, trapsCount, traps: Set, opened: Set, mult }
const activeTowerRounds = new Map(); // userId -> { bet, diff, cols, trapsCount, maxX, floor, layout: Array<Set>, mult }

const CRASH_COUNTDOWN_MS = 12000;
const CRASH_EXP_RATE = 0.044;

const TOWER_ROW_COLS = [20, 19, 18, 17, 16, 15, 14, 13, 12, 11, 10, 9, 8];
const TOWER_FLOORS = TOWER_ROW_COLS.length; // 13 уровней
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

// ===== AUTH & PROFILE =====

// ===== GMAIL REGISTRATION OTP & AUTH =====
const pendingGmailCodes = new Map(); // normalizedGmail -> { code, passwordHash, refId, claimRegBonus, expiresAt, attempts }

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

    const token = genToken();
    const rawRef = rec.refId ? parseInt(rec.refId, 10) : null;
    const cleanRef = rawRef ? (rawRef >= 100000 ? rawRef - 100000 : rawRef) : null;
    const initSpins = rec.claimRegBonus ? 2 : 1;

    const created = await sql`
      INSERT INTO users (username, password_hash, session_token, spins, referred_by, created_at)
      VALUES (${rec.rawMail}, ${rec.passwordHash}, ${token}, ${initSpins}, ${cleanRef || null}, ${nowFormatted()})
      RETURNING *
    `;
    const user = created[0];
    if (cleanRef && cleanRef !== user.id) {
      await sql`UPDATE users SET referrals_count = referrals_count + 1 WHERE id = ${cleanRef}`;
    }
    res.json({ ok: true, user: formatUserPayload(user, true) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ ok: false, error: 'Ошибка завершения регистрации' });
  }
});

function isValidEmailAddress(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(email || '').trim());
}

app.post('/api/auth', async (req, res) => {
  try {
    if (!sql) return res.status(503).json({ ok: false, error: 'База данных Neon не настроена' });
    const { mode, username, email, password, refId, claimRegBonus } = req.body || {};
    const rawEmail = String(email || username || '').trim().toLowerCase();
    const cleanPass = String(password || '').trim();
    if (!isValidEmailAddress(rawEmail)) {
      return res.status(400).json({ ok: false, error: 'Введите корректный Email (например, player@mail.ru)' });
    }
    if (cleanPass.length < 4) {
      return res.status(400).json({ ok: false, error: 'Пароль должен быть от 4 символов' });
    }
    const pHash = hashPassword(cleanPass);
    const token = genToken();
    const found = await sql`SELECT * FROM users WHERE LOWER(username) = LOWER(${rawEmail}) LIMIT 1`;
    let user = found[0];
    const rawRef = refId ? parseInt(refId, 10) : null;
    const cleanRef = rawRef ? (rawRef >= 100000 ? rawRef - 100000 : rawRef) : null;

    if (mode === 'register') {
      return res.status(400).json({ ok: false, error: 'Регистрация проходит через код подтверждения на Gmail' });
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
      FROM transactions_log WHERE user_id = ${u.id} AND type = 'withdraw'
      ORDER BY id DESC LIMIT 25
    `;
    const bets = await sql`
      SELECT id, game_name, bet_amount, coeff, win_amount, is_win, created_at
      FROM bets_log WHERE user_id = ${u.id}
      ORDER BY id DESC LIMIT 30
    `;
    res.json({
      ok: true,
      user: formatUserPayload(u),
      payments,
      withdrawals,
      bets,
      serverMsk: { isMonday: isMondayMsk(), dateKey: getMskDateKey() }
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка получения профиля' });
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
      const isWeekly = String(t.title || '').toLowerCase().includes('недел') || String(t.rule || '').includes('7 дней');
      const durMs = (isWeekly ? 7 : 3) * 86400000;
      const nextPrize = rollPrize150to300();
      await sql`UPDATE tournaments SET status = 'done' WHERE id = ${t.id}`;
      await sql`
        INSERT INTO tournaments (title, game_name, prize, places, rule, img_base, ends_at, status, created_at)
        VALUES (
          ${t.title},
          ${t.game_name},
          ${nextPrize},
          ${Number(t.places || 10)},
          ${t.rule},
          ${t.img_base || '7'},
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
          ('Турнир 3 дня: Бездна', 'Бездна (Краш)', ${rollPrize150to300()}, 10, 'Турнир на 3 дня — набери максимум выигрышей и раздели фонд (150–300 ₽)!', '7', ${nowMs + 3 * 86400000}, 'active', ${nowFormatted()}),
          ('Турнир 7 дней: Алтарь', 'Алтарь Рун', ${rollPrize150to300()}, 10, 'Турнир на 7 дней — борись за топ весь цикл и раздели фонд (150–300 ₽)!', '8', ${nowMs + 7 * 86400000}, 'active', ${nowFormatted()})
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
      for (const u of allUsers) {
        const jArr = parseJsonArr(u.joined_tournaments);
        if (jArr.includes('db_' + t.id) || jArr.includes(String(t.id))) joinedCnt++;
      }
      const cntRows = await sql`SELECT COUNT(DISTINCT username)::int AS cnt FROM bets_log WHERE game_name = ${t.game_name}`;
      const betPlayers = cntRows[0] ? Number(cntRows[0].cnt || 0) : 0;
      enriched.push(Object.assign({}, t, {
        real_players: Math.max(joinedCnt, betPlayers),
        leaders: lb.map(r => ({ name: maskUsername(r.username), score: Number(r.total_score || 0).toFixed(1) + ' ₽' }))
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

// ===== CASHBACK (MONDAY 00:00 MSK) =====
app.post('/api/cashback/claim', requireUser, async (req, res) => {
  try {
    if (!isMondayMsk()) return res.status(400).json({ ok: false, error: 'Забрать кэшбэк можно только в понедельник с 00:00 по МСК' });
    const todayMsk = getMskDateKey();
    if (String(req.user.last_cashback_date || '') === todayMsk) {
      return res.status(400).json({ ok: false, error: 'Кэшбэк за этот понедельник уже получен' });
    }
    const cbAmount = 35 + Math.min(500, Math.round(Number(req.user.xp || 0) / 1000));
    const wagerAdd = +(cbAmount * 2).toFixed(2);
    const updatedRows = await sql`
      UPDATE users
      SET bonus_balance = bonus_balance + ${cbAmount},
          wager_required = wager_required + ${wagerAdd},
          last_cashback_date = ${todayMsk}
      WHERE id = ${req.user.id} RETURNING *
    `;
    res.json({ ok: true, amount: cbAmount, user: formatUserPayload(updatedRows[0]) });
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
    await sql`
      INSERT INTO support_messages (user_id, username, sender, topic, message, created_at)
      VALUES (${req.user.id}, ${req.user.username}, 'user', ${detectedTopic}, ${cleanMsg}, ${nowFormatted()})
    `;
    notifyAdminTg(`💬 <b>${detectedTopic === 'partner' ? 'Заявка в Партнёрку' : 'Чат поддержки'}</b>\nИгрок: <b>${req.user.username}</b> (ID ${req.user.id})\nСообщение: ${cleanMsg}`);
    res.json({ ok: true });
  } catch (err) {
    res.json({ ok: true });
  }
});

// ===== LIVE RECENT WINS =====
app.get('/api/big-wins', async (req, res) => {
  try {
    if (!sql) return res.json({ ok: true, wins: [] });
    const rows = await sql`SELECT id, masked_user, game_name, amount, img_base, created_at FROM big_wins ORDER BY id DESC LIMIT 15`;
    res.json({ ok: true, wins: rows });
  } catch (err) {
    res.json({ ok: true, wins: [] });
  }
});

// ===== DEPOSIT & WITHDRAW =====
app.post('/api/deposit-request', requireUser, async (req, res) => {
  try {
    const { method, amount, bonusRub, bonusId, promoCode, orderId } = req.body || {};
    const amt = Number(amount || 0);
    if (amt < 50) return res.status(400).json({ ok: false, error: 'Минимальное пополнение — 50 ₽' });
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
    await sql`
      INSERT INTO transactions_log (user_id, username, type, method, amount, status, details, created_at)
      VALUES (${u.id}, ${u.username}, 'deposit', ${String(method || 'T-Pay')}, ${amt}, 'pending', ${JSON.stringify({ orderId: oid, bonusRub: finalBonusRub, promo: promoNote })}, ${nowFormatted()})
    `;
    notifyAdminTg(`💰 <b>Новая заявка на ПОПОЛНЕНИЕ</b>\nИгрок: <b>${u.username}</b> (ID ${u.id})\nСумма: <b>${amt} ₽</b> (${method || 'T-Pay'})\nБонус: ${finalBonusRub} ₽`);
    res.json({ ok: true, message: 'Заявка на пополнение отправлена на проверку' });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка создания заявки' });
  }
});

app.post('/api/withdraw-request', requireUser, async (req, res) => {
  try {
    const { method, amount, wallet } = req.body || {};
    const amt = Number(amount || 0);
    const mStr = String(method || 'T-Pay');
    const isCrypto = mStr.toLowerCase().includes('крипт') || mStr.toLowerCase().includes('usdt') || mStr.toLowerCase().includes('ton');
    if (!wallet) return res.status(400).json({ ok: false, error: 'Укажите реквизиты для вывода' });
    if (isCrypto) {
      if (amt < 2 || amt > 1000) return res.status(400).json({ ok: false, error: 'Вывод на крипту: от 2$ до 1000$' });
    } else {
      if (amt < 2000 || amt > 20000) return res.status(400).json({ ok: false, error: 'Вывод на банк: от 2 000 ₽ до 20 000 ₽' });
    }
    const spent = await spendUserBalance(req.user.id, amt);
    if (!spent.ok) return res.status(400).json({ ok: false, error: spent.error });

    await sql`
      INSERT INTO transactions_log (user_id, username, type, method, amount, status, details, created_at)
      VALUES (${req.user.id}, ${req.user.username}, 'withdraw', ${mStr}, ${amt}, 'pending', ${String(wallet)}, ${nowFormatted()})
    `;
    notifyAdminTg(`💸 <b>Новая заявка на ВЫВОД</b>\nИгрок: <b>${req.user.username}</b> (ID ${req.user.id})\nСумма: <b>${amt}</b> (${mStr})\nРеквизиты: <code>${wallet}</code>`);
    res.json({ ok: true, user: formatUserPayload(spent.user) });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка создания заявки на вывод' });
  }
});

// ===== SHARED MULTIPLAYER CRASH ENGINE IS BELOW (/api/crash/state, /api/crash/bet, /api/crash/global-cashout) =====

// ===== AUTHORITATIVE MINER (ГРИМУАР) API (1-100 RUB, 2-24 SEALS, EXACT 97% RTP) =====
app.get('/api/miner/history', async (req, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    if (!sql) return res.json({ ok: true, history: [] });
    const rows = await sql`
      SELECT id, user_id, username, bet_amount, coeff, win_amount, is_win, meta, created_at
      FROM bets_log
      WHERE game_name = 'Гримуар'
      ORDER BY id DESC LIMIT 20
    `;
    const history = rows.map(r => {
      let traps = 3;
      try { traps = Number(JSON.parse(r.meta || '{}').traps || 3); } catch (e) {}
      const masked = r.user_id ? maskNumericCode(makeDistinctPublicId(r.user_id)) : maskUsername(r.username);
      return {
        id: r.id,
        maskedUser: masked,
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
    mult: rd.mult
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

    activeMinerRounds.set(req.user.id, { bet: amt, trapsCount, traps, opened: new Set(), mult: 1.0 });

    const xpGain = Math.max(5, Math.round(amt / 2));
    await updateMissionProgress(req.user.id, 'miner');
    const updatedRows = await sql`
      UPDATE users SET xp = xp + ${xpGain}, games_played = games_played + 1
      WHERE id = ${req.user.id} RETURNING *
    `;
    res.json({ ok: true, trapsCount, user: formatUserPayload(updatedRows[0]) });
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

    let isTrap = rd.traps.has(cellIdx);
    const nextMult = calcMinerMult(rd.opened.size + 1, rd.trapsCount);
    if (!isTrap) {
      const cashbox = await getCashboxBalance();
      if ((cashbox - rd.bet * nextMult) < CASHBOX_MIN_LIMIT) {
        rd.traps.add(cellIdx);
        isTrap = true;
      }
    }

    if (isTrap) {
      const allTraps = Array.from(rd.traps);
      activeMinerRounds.delete(req.user.id);
      await sql`
        INSERT INTO bets_log (user_id, username, game_name, bet_amount, coeff, win_amount, is_win, meta, created_at)
        VALUES (${req.user.id}, ${req.user.username}, 'Гримуар', ${rd.bet}, 0, 0, 0, ${JSON.stringify({ traps: rd.trapsCount })}, ${nowFormatted()})
      `;
      return res.json({ ok: true, trap: true, traps: allTraps });
    }

    rd.opened.add(cellIdx);
    rd.mult = nextMult;
    const maxSafe = 25 - rd.trapsCount;
    if (rd.opened.size >= maxSafe) {
      const allTraps = Array.from(rd.traps);
      const win = +(rd.bet * rd.mult).toFixed(2);
      const coeff = rd.mult;
      const trapsUsed = rd.trapsCount;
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
    const allTraps = Array.from(rd.traps);
    const win = +(rd.bet * rd.mult).toFixed(2);
    const coeff = rd.mult;
    const trapsUsed = rd.trapsCount;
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
    res.json({ ok: true, win, coeff, traps: allTraps, user: formatUserPayload(updatedRows[0]) });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка вывода из Гримуара' });
  }
});

// ===== AUTHORITATIVE TOWER (БАШНЯ ТЕНЕЙ / ЛЕСЕНКА: 13 УРОВНЕЙ, 1/2/3/6/7 ПЕЧАТЕЙ) =====
app.get('/api/tower/history', async (req, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    if (!sql) return res.json({ ok: true, history: [] });
    const rows = await sql`
      SELECT id, user_id, username, bet_amount, coeff, win_amount, is_win, meta, created_at
      FROM bets_log
      WHERE game_name = 'Башня Теней'
      ORDER BY id DESC LIMIT 20
    `;
    const history = rows.map(r => {
      let traps = 1;
      try { traps = Number(JSON.parse(r.meta || '{}').traps || 1); } catch (e) {}
      const masked = r.user_id ? maskNumericCode(makeDistinctPublicId(r.user_id)) : maskUsername(r.username);
      return {
        id: r.id,
        maskedUser: masked,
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
    revealedRows: (rd.revealedRows || [])
  });
});

app.post('/api/tower/start', requireUser, async (req, res) => {
  try {
    if (activeTowerRounds.has(req.user.id)) {
      return res.status(400).json({ ok: false, error: 'У вас уже есть активный подъём — завершите его или заберите выигрыш' });
    }
    const amt = Number((req.body && req.body.amount) || 0);
    const trapsCount = parseInt((req.body && req.body.trapsCount) || 1, 10);
    if (!ALLOWED_TOWER_TRAPS.includes(trapsCount)) {
      return res.status(400).json({ ok: false, error: 'Доступно только 1, 2, 3, 6 или 7 печатей' });
    }
    if (amt < 1 || amt > 100) return res.status(400).json({ ok: false, error: 'Ставка в Башне Теней от 1 ₽ до 100 ₽' });

    const spent = await spendUserBalance(req.user.id, amt);
    if (!spent.ok) return res.status(400).json({ ok: false, error: spent.error });

    await adjustCashbox(amt);
    const layout = [];
    for (let f = 0; f < TOWER_FLOORS; f++) {
      const cols = TOWER_ROW_COLS[f];
      const s = new Set();
      while (s.size < trapsCount) s.add(Math.floor(Math.random() * cols));
      layout.push(s);
    }

    activeTowerRounds.set(req.user.id, {
      bet: amt,
      trapsCount,
      floor: 0,
      layout,
      mult: 1.0,
      picks: [],
      revealedRows: []
    });

    const xpGain = Math.max(5, Math.round(amt / 2));
    const updatedRows = await sql`
      UPDATE users SET xp = xp + ${xpGain}, games_played = games_played + 1
      WHERE id = ${req.user.id} RETURNING *
    `;
    res.json({ ok: true, trapsCount, user: formatUserPayload(updatedRows[0]) });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка старта Башни Теней' });
  }
});

app.post('/api/tower/step', requireUser, async (req, res) => {
  try {
    const rd = activeTowerRounds.get(req.user.id);
    if (!rd) return res.status(400).json({ ok: false, error: 'Нет активного раунда Башни' });
    const cols = TOWER_ROW_COLS[rd.floor];
    const col = parseInt((req.body && req.body.col), 10);
    if (isNaN(col) || col < 0 || col >= cols) return res.status(400).json({ ok: false, error: 'Некорректная плита' });

    let isTrap = rd.layout[rd.floor].has(col);
    const nextMult = calcTowerMult(rd.trapsCount, rd.floor + 1);
    if (!isTrap) {
      const cashbox = await getCashboxBalance();
      if ((cashbox - rd.bet * nextMult) < CASHBOX_MIN_LIMIT) {
        rd.layout[rd.floor].add(col);
        isTrap = true;
      }
    }

    if (isTrap) {
      const fullLayout = rd.layout.map(s => Array.from(s));
      const trapsUsed = rd.trapsCount;
      const curFloor = rd.floor;
      activeTowerRounds.delete(req.user.id);
      await sql`
        INSERT INTO bets_log (user_id, username, game_name, bet_amount, coeff, win_amount, is_win, meta, created_at)
        VALUES (${req.user.id}, ${req.user.username}, 'Башня Теней', ${rd.bet}, 0, 0, 0, ${JSON.stringify({ traps: trapsUsed })}, ${nowFormatted()})
      `;
      return res.json({ ok: true, trap: true, floor: curFloor, col, layout: fullLayout });
    }

    const rowTraps = Array.from(rd.layout[rd.floor]);
    rd.mult = nextMult;
    rd.picks.push(col);
    rd.revealedRows.push(rowTraps);
    rd.floor++;

    if (rd.floor >= TOWER_FLOORS) {
      const fullLayout = rd.layout.map(s => Array.from(s));
      const win = +(rd.bet * rd.mult).toFixed(2);
      const coeff = rd.mult;
      const trapsUsed = rd.trapsCount;
      activeTowerRounds.delete(req.user.id);

      const updatedRows = await sql`
        UPDATE users SET real_balance = real_balance + ${win}, total_won = total_won + ${win}
        WHERE id = ${req.user.id} RETURNING *
      `;
      await sql`
        INSERT INTO bets_log (user_id, username, game_name, bet_amount, coeff, win_amount, is_win, meta, created_at)
        VALUES (${req.user.id}, ${req.user.username}, 'Башня Теней', ${rd.bet}, ${coeff}, ${win}, 1, ${JSON.stringify({ traps: trapsUsed })}, ${nowFormatted()})
      `;
      await adjustCashbox(-win);
      await recordWinToFeed(req.user.username, 'Башня Теней', win, '6', req.user.id);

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
        user: formatUserPayload(updatedRows[0])
      });
    }

    res.json({ ok: true, trap: false, mult: rd.mult, floor: rd.floor, col, rowTraps, autoWin: false });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка хода в Башне' });
  }
});

app.post('/api/tower/cashout', requireUser, async (req, res) => {
  try {
    const rd = activeTowerRounds.get(req.user.id);
    if (!rd || rd.floor === 0) return res.status(400).json({ ok: false, error: 'Нет пройденных уровней' });
    const fullLayout = rd.layout.map(s => Array.from(s));
    const win = +(rd.bet * rd.mult).toFixed(2);
    const coeff = rd.mult;
    const trapsUsed = rd.trapsCount;
    activeTowerRounds.delete(req.user.id);

    const updatedRows = await sql`
      UPDATE users SET real_balance = real_balance + ${win}, total_won = total_won + ${win}
      WHERE id = ${req.user.id} RETURNING *
    `;
    await sql`
      INSERT INTO bets_log (user_id, username, game_name, bet_amount, coeff, win_amount, is_win, meta, created_at)
      VALUES (${req.user.id}, ${req.user.username}, 'Башня Теней', ${rd.bet}, ${coeff}, ${win}, 1, ${JSON.stringify({ traps: trapsUsed })}, ${nowFormatted()})
    `;
    await adjustCashbox(-win);
    await recordWinToFeed(req.user.username, 'Башня Теней', win, '6', req.user.id);
    res.json({ ok: true, win, coeff, layout: fullLayout, user: formatUserPayload(updatedRows[0]) });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка вывода из Башни' });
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

app.post('/api/runes/ritual', requireUser, async (req, res) => {
  try {
    const u = req.user;
    if (u.rune_fire < 1 || u.rune_shadow < 1 || u.rune_blood < 1 || u.rune_abyss < 1) {
      return res.status(400).json({ ok: false, error: 'Нужны все 4 руны для Ритуала' });
    }
    const reward = 50;
    const updatedRows = await sql`
      UPDATE users
      SET rune_fire = rune_fire - 1, rune_shadow = rune_shadow - 1, rune_blood = rune_blood - 1, rune_abyss = rune_abyss - 1,
          real_balance = real_balance + ${reward}, total_won = total_won + ${reward}
      WHERE id = ${u.id} RETURNING *
    `;
    await recordWinToFeed(u.username, 'Кузница Рун', reward, '12');
    res.json({ ok: true, reward, user: formatUserPayload(updatedRows[0]) });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка проведения Ритуала' });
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
    res.json({ ok: true, cashboxBalance, onlineCount: pruneOnline(), users: uRows.map(u => formatUserPayload(u)), transactions: tx, bets, bigWins, support, promos, tournaments });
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
        let bonusRub = 0;
        try { bonusRub = Number(JSON.parse(tx.details || '{}').bonusRub || 0); } catch (e) {}
        const addSpins = Number(tx.amount) >= 100 ? 1 : 0;
        const uUpd = await sql`
          UPDATE users
          SET real_balance = real_balance + ${Number(tx.amount)},
              bonus_balance = bonus_balance + ${bonusRub},
              wager_required = wager_required + ${+(bonusRub * 3).toFixed(2)},
              spins = spins + ${addSpins}
          WHERE id = ${Number(tx.user_id)}
          RETURNING *
        `;
        if (Number(tx.amount) >= 100) await updateMissionProgress(Number(tx.user_id), 'deposit');
        // Partner (% straight to REAL balance) vs Regular Referral (10% BONUS + 1 shard)
        if (uUpd[0] && uUpd[0].referred_by) {
          const refRows = await sql`SELECT id, partner_pct FROM users WHERE id = ${Number(uUpd[0].referred_by)} LIMIT 1`;
          if (refRows[0]) {
            const pPct = Number(refRows[0].partner_pct || 0);
            if (pPct > 0) {
              const partnerCut = +(Number(tx.amount) * (pPct / 100)).toFixed(2);
              await sql`
                UPDATE users SET real_balance = real_balance + ${partnerCut}, ref_earned = ref_earned + ${partnerCut}
                WHERE id = ${Number(refRows[0].id)}
              `;
            } else {
              const refBonus = +(Number(tx.amount) * 0.10).toFixed(2);
              await sql`
                UPDATE users SET bonus_balance = bonus_balance + ${refBonus}, ref_earned = ref_earned + ${refBonus}, spins = spins + 1
                WHERE id = ${Number(refRows[0].id)}
              `;
            }
          }
        }
      }
      await sql`UPDATE transactions_log SET status = 'approved' WHERE id = ${Number(txId)}`;
    } else {
      if (tx.type === 'withdraw') {
        await sql`UPDATE users SET real_balance = real_balance + ${Number(tx.amount)} WHERE id = ${Number(tx.user_id)}`;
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
    await sql`
      INSERT INTO support_messages (user_id, username, sender, topic, message, created_at)
      VALUES (${Number(userId)}, ${String(username || 'Игрок')}, 'admin', ${String(topic || 'support')}, ${String(message).trim()}, ${nowFormatted()})
    `;
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка отправки ответа' });
  }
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

// Auto-payout tournament prizes to top 3 real players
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

    const splits = leaders.length === 1 ? [1.0] : (leaders.length === 2 ? [0.65, 0.35] : [0.5, 0.3, 0.2]);
    const paidOut = [];
    for (let i = 0; i < leaders.length; i++) {
      const share = +(prizeNum * splits[i]).toFixed(2);
      if (share > 0) {
        await sql`UPDATE users SET real_balance = real_balance + ${share}, total_won = total_won + ${share} WHERE id = ${Number(leaders[i].user_id)}`;
        await recordWinToFeed(leaders[i].username, `Турнир: ${t.title}`, share, t.img_base || '7');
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


// ===== 7-DAY ADVENT LOGIN STREAK =====
const ADVENT_REWARDS = [
  { day: 1, type: 'bonus', val: 15, label: '+15 ₽ бонус' },
  { day: 2, type: 'spins', val: 1,  label: '+1 Осколок руны' },
  { day: 3, type: 'bonus', val: 25, label: '+25 ₽ бонус' },
  { day: 4, type: 'spins', val: 1,  label: '+1 Осколок руны' },
  { day: 5, type: 'bonus', val: 40, label: '+40 ₽ бонус' },
  { day: 6, type: 'spins', val: 2,  label: '+2 Осколка рун' },
  { day: 7, type: 'bonus', val: 75, label: '+75 ₽ бонус' }
];

app.post('/api/advent/claim', requireUser, async (req, res) => {
  try {
    const today = getMskDateKey();
    const u = req.user;
    if (String(u.advent_last_date || '') === today) {
      return res.status(400).json({ ok: false, error: 'Подарок за сегодня уже получен! Возвращайтесь завтра в 00:00 МСК.' });
    }
    const nextStreak = (Number(u.advent_streak || 0) % 7) + 1;
    const reward = ADVENT_REWARDS[nextStreak - 1];
    const bonusAdd = reward.type === 'bonus' ? reward.val : 0;
    const spinsAdd = reward.type === 'spins' ? reward.val : 0;

    const upd = await sql`
      UPDATE users
      SET advent_streak = ${nextStreak},
          advent_last_date = ${today},
          bonus_balance = bonus_balance + ${bonusAdd},
          wager_required = wager_required + ${+(bonusAdd * 3).toFixed(2)},
          spins = spins + ${spinsAdd}
      WHERE id = ${u.id} RETURNING *
    `;
    res.json({ ok: true, day: nextStreak, reward, user: formatUserPayload(upd[0]) });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка получения подарка Адвента' });
  }
});

// ===== SLOT: ГРИМУАР ЗАТМЕНИЯ (5x3 REELS, 5 PAYLINES, FREE SPINS, CASHBOX) =====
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

    const xpGain = isFree ? 5 : Math.max(5, Math.round(amt / 2));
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
      await recordWinToFeed(req.user.username, 'Гримуар Затмения', result.winAmount, 'slot_grimoire');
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

// ===== GLOBAL SHARED MULTIPLAYER CRASH ENGINE (LIVE SYNC + PERSISTENT STATE) =====
const GLOBAL_CRASH = {
  roundId: 1,
  phase: 'waiting', // 'waiting' | 'countdown' | 'flying' | 'crashed'
  phaseStartMs: Date.now(),
  crashPoint: 2.0,
  mult: 1.0,
  history: [1.64, 2.45, 1.28, 4.90, 1.92, 11.40, 1.45],
  bets: new Map(),
  nextBets: new Map(),
  loadedFromDb: false
};

async function saveGlobalCrashToDb() {
  if (!sql) return;
  try {
    const snap = {
      roundId: GLOBAL_CRASH.roundId,
      phase: GLOBAL_CRASH.phase,
      phaseStartMs: GLOBAL_CRASH.phaseStartMs,
      crashPoint: GLOBAL_CRASH.crashPoint,
      mult: GLOBAL_CRASH.mult,
      history: GLOBAL_CRASH.history,
      bets: Array.from(GLOBAL_CRASH.bets.entries()),
      nextBets: Array.from(GLOBAL_CRASH.nextBets.entries())
    };
    await sql`
      INSERT INTO app_settings (key, value) VALUES ('global_crash_state', ${JSON.stringify(snap)})
      ON CONFLICT (key) DO UPDATE SET value = ${JSON.stringify(snap)}
    `;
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
        if (Array.isArray(snap.history)) GLOBAL_CRASH.history = snap.history;
        if (Array.isArray(snap.bets)) GLOBAL_CRASH.bets = new Map(snap.bets);
        if (Array.isArray(snap.nextBets)) GLOBAL_CRASH.nextBets = new Map(snap.nextBets);
      }
    }
  } catch (e) {}
}

function computeGlobalCrashPoint(totalBank, cashbox) {
  const maxPayout = Math.max(0, cashbox - CASHBOX_MIN_LIMIT);
  const maxAllowedMult = totalBank > 0 ? Math.floor((maxPayout / totalBank) * 100) / 100 : 99.99;
  if (totalBank > 0 && maxAllowedMult < 1.05) return 0.00;
  const u = Math.random();
  if (u < 0.07) return 0.00;
  const scaled = Math.min(0.999, Math.max(0.001, (u - 0.07) / 0.93));
  const raw = 0.93 / (1 - scaled);
  return Math.min(99.99, maxAllowedMult, Math.max(1.01, Math.floor(raw * 100) / 100));
}

async function tickGlobalCrash() {
  const now = Date.now();
  if (GLOBAL_CRASH.phase === 'waiting') {
    // Строго ждём первую ставку — раунд не начинается
    GLOBAL_CRASH.mult = 1.0;
    return;
  }
  if (GLOBAL_CRASH.phase === 'countdown') {
    if (GLOBAL_CRASH.bets.size === 0) {
      GLOBAL_CRASH.phase = 'waiting';
      GLOBAL_CRASH.mult = 1.0;
      return;
    }
    if (now - GLOBAL_CRASH.phaseStartMs >= CRASH_COUNTDOWN_MS) {
      let totalBank = 0;
      for (const b of GLOBAL_CRASH.bets.values()) totalBank += b.amount;
      const cashbox = await getCashboxBalance();
      GLOBAL_CRASH.crashPoint = computeGlobalCrashPoint(totalBank, cashbox);
      GLOBAL_CRASH.mult = 1.0;
      if (GLOBAL_CRASH.crashPoint <= 0.00) {
        GLOBAL_CRASH.phase = 'crashed';
        GLOBAL_CRASH.phaseStartMs = now;
        GLOBAL_CRASH.mult = 0.00;
        GLOBAL_CRASH.history.unshift(0.00);
        if (GLOBAL_CRASH.history.length > 14) GLOBAL_CRASH.history.pop();
        await settleGlobalCrashLosses();
        await saveGlobalCrashToDb();
      } else {
        GLOBAL_CRASH.phase = 'flying';
        GLOBAL_CRASH.phaseStartMs = now;
        await saveGlobalCrashToDb();
      }
    }
  } else if (GLOBAL_CRASH.phase === 'flying') {
    const flySec = (now - GLOBAL_CRASH.phaseStartMs) / 1000;
    const curM = Math.min(99.99, +(Math.pow(Math.E, CRASH_EXP_RATE * flySec)).toFixed(2));
    if (curM >= GLOBAL_CRASH.crashPoint) {
      GLOBAL_CRASH.phase = 'crashed';
      GLOBAL_CRASH.phaseStartMs = now;
      GLOBAL_CRASH.mult = GLOBAL_CRASH.crashPoint;
      GLOBAL_CRASH.history.unshift(GLOBAL_CRASH.crashPoint);
      if (GLOBAL_CRASH.history.length > 14) GLOBAL_CRASH.history.pop();
      await settleGlobalCrashLosses();
      await saveGlobalCrashToDb();
    } else {
      GLOBAL_CRASH.mult = curM;
    }
  } else if (GLOBAL_CRASH.phase === 'crashed') {
    if (now - GLOBAL_CRASH.phaseStartMs >= 2800) {
      GLOBAL_CRASH.roundId++;
      GLOBAL_CRASH.bets.clear();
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
    }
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

app.get('/api/crash/state', (req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  const now = Date.now();
  const betsArr = Array.from(GLOBAL_CRASH.bets.values()).map(b => ({
    userId: b.userId,
    publicId: makeDistinctPublicId(b.userId),
    username: b.username,
    amount: b.amount,
    cashedOut: b.cashedOut,
    cashMult: b.cashMult,
    win: b.win
  }));
  res.json({
    ok: true,
    serverNowMs: now,
    roundId: GLOBAL_CRASH.roundId,
    phase: GLOBAL_CRASH.phase,
    waitingForFirstBet: GLOBAL_CRASH.phase === 'waiting' || betsArr.length === 0,
    mult: GLOBAL_CRASH.mult,
    flyElapsedMs: GLOBAL_CRASH.phase === 'flying' ? Math.max(0, now - GLOBAL_CRASH.phaseStartMs) : 0,
    expRate: CRASH_EXP_RATE,
    countdownLeftMs: GLOBAL_CRASH.phase === 'countdown' ? Math.max(0, CRASH_COUNTDOWN_MS - (now - GLOBAL_CRASH.phaseStartMs)) : CRASH_COUNTDOWN_MS,
    history: GLOBAL_CRASH.history,
    bets: betsArr,
    nextBets: Array.from(GLOBAL_CRASH.nextBets.values()).map(b => ({
      userId: b.userId,
      publicId: makeDistinctPublicId(b.userId),
      username: b.username,
      amount: b.amount
    }))
  });
});

app.post('/api/crash/bet', requireUser, async (req, res) => {
  try {
    const amt = Number((req.body && req.body.amount) || 0);
    if (amt < 1 || amt > 500) return res.status(400).json({ ok: false, error: 'Ставка в Краше от 1 ₽ до 500 ₽' });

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
      amount: amt,
      cashedOut: false,
      cashMult: 0,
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

    const xpGain = Math.max(10, Math.round(amt / 2));
    await updateMissionProgress(req.user.id, 'crash');
    const updatedRows = await sql`
      UPDATE users SET xp = xp + ${xpGain}, games_played = games_played + 1
      WHERE id = ${req.user.id} RETURNING *
    `;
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
    b.cashedOut = true;
    b.cashMult = coeff;
    b.win = +(b.amount * coeff).toFixed(2);

    const updatedRows = await sql`
      UPDATE users SET real_balance = real_balance + ${b.win}, total_won = total_won + ${b.win}
      WHERE id = ${req.user.id} RETURNING *
    `;
    await sql`
      INSERT INTO bets_log (user_id, username, game_name, bet_amount, coeff, win_amount, is_win, created_at)
      VALUES (${req.user.id}, ${req.user.username}, 'Бездна (Краш)', ${b.amount}, ${coeff}, ${b.win}, 1, ${nowFormatted()})
    `;
    await saveGlobalCrashToDb();
    await adjustCashbox(-b.win);
    await recordWinToFeed(req.user.username, 'Бездна (Краш)', b.win, '3');
    res.json({ ok: true, win: b.win, coeff, user: formatUserPayload(updatedRows[0]) });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка вывода из общего Краша' });
  }
});


// ===== GRIMOIRE ECLIPSE REACT SLOT BRIDGE (CASHBOX + 5000 RUB MAX WIN CAP) =====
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
    const xpGain = Math.max(5, Math.round(amt / 2));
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
      await recordWinToFeed(req.user.username, 'Гримуар Затмения', winAmt, 'slot_grimoire');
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


// ===== NEW MINI-GAMES: ПЛИТА ПРОРОЧЕСТВ (KENO), ПЕЧАТЬ ЗАТМЕНИЯ (COIN), ВЕСЫ БЕЗДНЫ (DICE), ПАДЕНИЕ ИСКРЫ (PLINKO), ОРАКУЛ ТЬМЫ (WHEEL) =====
const MINI_MAX_WIN_RUB = 5000;

async function settleInstantMiniGame(user, gameName, imgBase, betAmt, mult) {
  let winAmt = Math.min(MINI_MAX_WIN_RUB, +(betAmt * mult).toFixed(2));
  const cashbox = await getCashboxBalance();
  const maxPayable = Math.max(0, +(cashbox - CASHBOX_MIN_LIMIT).toFixed(2));
  if (winAmt > maxPayable) winAmt = 0;

  const xpGain = Math.max(5, Math.round(betAmt / 2));
  let updatedRows;
  if (winAmt > 0) {
    await adjustCashbox(-winAmt);
    updatedRows = await sql`
      UPDATE users
      SET real_balance = real_balance + ${winAmt},
          total_won = total_won + ${winAmt},
          xp = xp + ${xpGain},
          games_played = games_played + 1
      WHERE id = ${user.id} RETURNING *
    `;
    await recordWinToFeed(user.username, gameName, winAmt, imgBase);
  } else {
    updatedRows = await sql`
      UPDATE users SET xp = xp + ${xpGain}, games_played = games_played + 1
      WHERE id = ${user.id} RETURNING *
    `;
  }
  await sql`
    INSERT INTO bets_log (user_id, username, game_name, bet_amount, coeff, win_amount, is_win, created_at)
    VALUES (${user.id}, ${user.username}, ${gameName}, ${betAmt}, ${winAmt > 0 ? mult : 0}, ${winAmt}, ${winAmt > 0 ? 1 : 0}, ${nowFormatted()})
  `;
  return { winAmt, user: updatedRows[0] };
}

// 1) Плита Пророчеств (Keno: 1-100 RUB, 6x6 board, 1-10 picks, history)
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

app.get('/api/keno/history', async (req, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    if (!sql) return res.json({ ok: true, history: [] });
    const rows = await sql`
      SELECT id, user_id, username, bet_amount, coeff, win_amount, is_win, meta, created_at
      FROM bets_log
      WHERE game_name = 'Плита Пророчеств'
      ORDER BY id DESC LIMIT 20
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
    const maxPayable = Math.max(0, cashbox - CASHBOX_MIN_LIMIT);

    let drawn = [], hits = 0, mult = 0;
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

    let winAmt = Math.min(MINI_MAX_WIN_RUB, +(amt * mult).toFixed(2));
    if (winAmt > maxPayable) winAmt = 0;
    const xpGain = Math.max(5, Math.round(amt / 2));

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

    res.json({ ok: true, drawn, hits, mult: winAmt > 0 ? mult : 0, win: winAmt, user: formatUserPayload(updatedRows[0]) });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка в Плите Пророчеств' });
  }
});

// 2) Печать Затмения (Coin Flip: 1-100 RUB, state restore, history, streak ladder)
const activeCoinRounds = new Map();
const COIN_MAX_STREAK = 10;

app.get('/api/coin/history', async (req, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    if (!sql) return res.json({ ok: true, history: [] });
    const rows = await sql`
      SELECT id, user_id, username, bet_amount, coeff, win_amount, is_win, meta, created_at
      FROM bets_log
      WHERE game_name = 'Печать Затмения'
      ORDER BY id DESC LIMIT 20
    `;
    const history = rows.map(r => {
      let streak = 0;
      try { streak = Number(JSON.parse(r.meta || '{}').streak || 0); } catch (e) {}
      const masked = r.user_id ? maskNumericCode(makeDistinctPublicId(r.user_id)) : maskUsername(r.username);
      return {
        id: r.id,
        maskedUser: masked,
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

    const nextMult = +(rd.mult * 1.92).toFixed(2);
    const cashbox = await getCashboxBalance();
    const canWin = ((cashbox - Math.min(MINI_MAX_WIN_RUB, rd.bet * nextMult)) >= CASHBOX_MIN_LIMIT);
    const won = canWin && (Math.random() < 0.485);
    const result = won ? side : (side === 'sun' ? 'moon' : 'sun');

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
        const xpGain = Math.max(5, Math.round(finalBet / 2));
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
          streak: finalStreak, mult: finalMult, win: winAmt,
          user: formatUserPayload(uRows[0])
        });
      }

      const uRows = await sql`SELECT * FROM users WHERE id = ${req.user.id} LIMIT 1`;
      return res.json({
        ok: true, won: true, autoWin: false, result, bet: rd.bet,
        streak: rd.streak, mult: rd.mult, history: rd.history,
        user: formatUserPayload(uRows[0])
      });
    } else {
      const lostStreak = rd.streak;
      const lostBet = rd.bet;
      activeCoinRounds.delete(req.user.id);
      const xpGain = Math.max(5, Math.round(lostBet / 2));
      const uRows = await sql`
        UPDATE users SET xp = xp + ${xpGain}, games_played = games_played + 1
        WHERE id = ${req.user.id} RETURNING *
      `;
      await sql`
        INSERT INTO bets_log (user_id, username, game_name, bet_amount, coeff, win_amount, is_win, meta, created_at)
        VALUES (${req.user.id}, ${req.user.username}, 'Печать Затмения', ${lostBet}, 0, 0, 0, ${JSON.stringify({ streak: lostStreak })}, ${nowFormatted()})
      `;
      return res.json({ ok: true, won: false, result, bet: lostBet, streak: 0, mult: 0, user: formatUserPayload(uRows[0]) });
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

    const xpGain = Math.max(5, Math.round(finalBet / 2));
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

// 3) Весы Бездны (Dice: 1-100 RUB, target 2..95, under/over, history)
app.get('/api/dice/history', async (req, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    if (!sql) return res.json({ ok: true, history: [] });
    const rows = await sql`
      SELECT id, user_id, username, bet_amount, coeff, win_amount, is_win, meta, created_at
      FROM bets_log
      WHERE game_name = 'Весы Бездны'
      ORDER BY id DESC LIMIT 20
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
    const maxPayable = Math.max(0, cashbox - CASHBOX_MIN_LIMIT);

    let roll = +(Math.random() * 100).toFixed(2);
    let isWin = mode === 'under' ? (roll < target) : (roll > target);
    if (isWin && Math.min(MINI_MAX_WIN_RUB, amt * mult) > maxPayable) {
      roll = mode === 'under'
        ? +(target + Math.random() * (100 - target)).toFixed(2)
        : +(Math.random() * target).toFixed(2);
      isWin = false;
    }

    let winAmt = isWin ? Math.min(MINI_MAX_WIN_RUB, +(amt * mult).toFixed(2)) : 0;
    if (winAmt > maxPayable) {
      winAmt = 0;
      isWin = false;
    }

    const xpGain = Math.max(5, Math.round(amt / 2));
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

    res.json({ ok: true, roll, target, mode, mult: winAmt > 0 ? mult : 0, win: winAmt, user: formatUserPayload(updatedRows[0]) });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка в Весах Бездны' });
  }
});

// 4) Падение Искры (Plinko: 1-100 RUB, 8-16 rows, low/med/high risk, history)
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

app.get('/api/plinko/history', async (req, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    if (!sql) return res.json({ ok: true, history: [] });
    const rows = await sql`
      SELECT id, user_id, username, bet_amount, coeff, win_amount, is_win, meta, created_at
      FROM bets_log
      WHERE game_name = 'Падение Искры'
      ORDER BY id DESC LIMIT 20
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
    const maxPayable = Math.max(0, cashbox - CASHBOX_MIN_LIMIT);

    const tbl = PLINKO_ROWS_TABLES[risk][rows] || PLINKO_ROWS_TABLES.med[8];
    let path = [], bucket = Math.floor(rows / 2), mult = tbl[bucket];
    for (let attempt = 0; attempt < 6; attempt++) {
      path = Array.from({ length: rows }, () => Math.random() < 0.5 ? 0 : 1);
      bucket = path.reduce((a, b) => a + b, 0);
      mult = tbl[bucket];
      if (Math.min(MINI_MAX_WIN_RUB, amt * mult) <= maxPayable) break;
    }
    if (Math.min(MINI_MAX_WIN_RUB, amt * mult) > maxPayable) {
      path = Array.from({ length: rows }, (_, i) => i % 2);
      bucket = path.reduce((a, b) => a + b, 0);
      mult = tbl[bucket];
    }

    let winAmt = Math.min(MINI_MAX_WIN_RUB, +(amt * mult).toFixed(2));
    if (winAmt > maxPayable) winAmt = 0;
    const xpGain = Math.max(5, Math.round(amt / 2));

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

    res.json({ ok: true, path, bucket, rows, risk, mult, win: winAmt, user: formatUserPayload(updatedRows[0]) });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка в Падении Искры' });
  }
});

// 5) Оракул Тьмы — GLOBAL SHARED MULTIPLAYER ROUND FOR ALL PLAYERS
const SHARED_WHEEL_SECTORS = [0, 1.5, 0, 2.0, 0, 3.0, 0, 1.5, 0, 2.0, 0, 5.0];
const WHEEL_COUNTDOWN_MS = 10000;
const WHEEL_SPIN_MS = 2800;
const WHEEL_RESULT_MS = 2200;

const GLOBAL_WHEEL = {
  roundId: 1,
  phase: 'countdown', // 'countdown' | 'spinning' | 'result'
  phaseStartMs: Date.now(),
  sector: 1,
  mult: 1.5,
  settled: false,
  bets: new Map()
};

async function settleSharedWheelRound() {
  if (GLOBAL_WHEEL.settled) return;
  GLOBAL_WHEEL.settled = true;
  const mult = GLOBAL_WHEEL.mult;
  for (const b of GLOBAL_WHEEL.bets.values()) {
    const rawWin = +(b.amount * mult).toFixed(2);
    const winAmt = Math.min(MINI_MAX_WIN_RUB, rawWin);
    b.win = winAmt;
    if (sql) {
      try {
        if (winAmt > 0) {
          await adjustCashbox(-winAmt);
          await sql`
            UPDATE users
            SET real_balance = real_balance + ${winAmt},
                total_won = total_won + ${winAmt}
            WHERE id = ${b.userId}
          `;
          await recordWinToFeed(b.username, 'Оракул Тьмы', winAmt, 'game_wheel');
        }
        await sql`
          INSERT INTO bets_log (user_id, username, game_name, bet_amount, coeff, win_amount, is_win, created_at)
          VALUES (${b.userId}, ${b.username}, 'Оракул Тьмы', ${b.amount}, ${winAmt > 0 ? mult : 0}, ${winAmt}, ${winAmt > 0 ? 1 : 0}, ${nowFormatted()})
        `;
      } catch (e) {}
    }
  }
}

async function tickGlobalWheel() {
  const now = Date.now();
  if (GLOBAL_WHEEL.phase === 'countdown') {
    if (now - GLOBAL_WHEEL.phaseStartMs >= WHEEL_COUNTDOWN_MS) {
      const cashbox = await getCashboxBalance();
      const maxPayable = Math.max(0, cashbox - CASHBOX_MIN_LIMIT);
      let totalBank = 0;
      for (const b of GLOBAL_WHEEL.bets.values()) totalBank += b.amount;

      let chosen = Math.floor(Math.random() * SHARED_WHEEL_SECTORS.length);
      let chosenMult = SHARED_WHEEL_SECTORS[chosen];
      if (totalBank > 0 && Math.min(MINI_MAX_WIN_RUB, totalBank * chosenMult) > maxPayable) {
        chosen = SHARED_WHEEL_SECTORS.indexOf(0);
        chosenMult = 0;
      }
      GLOBAL_WHEEL.sector = chosen;
      GLOBAL_WHEEL.mult = chosenMult;
      GLOBAL_WHEEL.phase = 'spinning';
      GLOBAL_WHEEL.phaseStartMs = now;
      GLOBAL_WHEEL.settled = false;
    }
  } else if (GLOBAL_WHEEL.phase === 'spinning') {
    if (now - GLOBAL_WHEEL.phaseStartMs >= WHEEL_SPIN_MS) {
      await settleSharedWheelRound();
      GLOBAL_WHEEL.phase = 'result';
      GLOBAL_WHEEL.phaseStartMs = now;
    }
  } else if (GLOBAL_WHEEL.phase === 'result') {
    if (now - GLOBAL_WHEEL.phaseStartMs >= WHEEL_RESULT_MS) {
      GLOBAL_WHEEL.roundId++;
      GLOBAL_WHEEL.phase = 'countdown';
      GLOBAL_WHEEL.phaseStartMs = now;
      GLOBAL_WHEEL.settled = false;
      GLOBAL_WHEEL.bets.clear();
    }
  }
}

setInterval(() => { tickGlobalWheel().catch(() => {}); }, 100);

app.get('/api/wheel/state', (req, res) => {
  const now = Date.now();
  res.json({
    ok: true,
    roundId: GLOBAL_WHEEL.roundId,
    phase: GLOBAL_WHEEL.phase,
    sector: GLOBAL_WHEEL.sector,
    mult: GLOBAL_WHEEL.mult,
    countdownLeftMs: GLOBAL_WHEEL.phase === 'countdown' ? Math.max(0, WHEEL_COUNTDOWN_MS - (now - GLOBAL_WHEEL.phaseStartMs)) : 0,
    bets: Array.from(GLOBAL_WHEEL.bets.values())
  });
});

app.post('/api/wheel/bet', requireUser, async (req, res) => {
  try {
    if (GLOBAL_WHEEL.phase !== 'countdown') {
      return res.status(400).json({ ok: false, error: 'Ставки принимаются только во время отсчёта' });
    }
    const amt = Number((req.body && req.body.amount) || 0);
    if (amt < 1 || amt > 100000) return res.status(400).json({ ok: false, error: 'Ставка от 1 ₽ до 100 000 ₽' });

    const spent = await spendUserBalance(req.user.id, amt);
    if (!spent.ok) return res.status(400).json({ ok: false, error: spent.error });
    await adjustCashbox(amt);

    const existing = GLOBAL_WHEEL.bets.get(req.user.id);
    if (existing) {
      existing.amount = +(existing.amount + amt).toFixed(2);
    } else {
      GLOBAL_WHEEL.bets.set(req.user.id, {
        userId: req.user.id,
        username: req.user.username,
        amount: amt,
        win: 0
      });
    }

    const xpGain = Math.max(5, Math.round(amt / 2));
    const upd = await sql`
      UPDATE users SET xp = xp + ${xpGain}, games_played = games_played + 1
      WHERE id = ${req.user.id} RETURNING *
    `;
    res.json({ ok: true, user: formatUserPayload(upd[0]) });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка ставки в Оракуле Тьмы' });
  }
});


// ===== 6) РАЗЛОМ БЕЗДНЫ (LIVE SHARED MULTIPLAYER WHEEL: 4 BLUE, 2 ORANGE, 1 RED, PER-SEGMENT BOOSTS, 5-20s SPIN) =====
const RIFT_WHEEL_SEGMENTS = [
  'red',
  'shard1', 'shard2', 'shard1', 'shard2', 'shard1',
  'blue',
  'shard2', 'shard1', 'shard2', 'shard1', 'shard2',
  'orange',
  'shard1', 'shard2', 'shard1', 'shard2', 'shard1',
  'blue',
  'shard2', 'shard1', 'shard2', 'shard1', 'shard2',
  'blue',
  'shard1', 'shard2', 'shard1', 'shard2', 'shard1',
  'orange',
  'shard2', 'shard1', 'shard2', 'shard1', 'shard2',
  'blue',
  'shard1', 'shard2', 'shard1', 'shard2', 'shard1'
]; // 42 segments: 7 bonus sectors spaced evenly (~7 sectors apart) + 35 shard1/shard2

const RIFT_ALLOWED_SECTORS = ['shard1', 'shard2', 'blue', 'orange', 'red'];
const RIFT_MAX_BET = { shard1: 500, shard2: 500, blue: 100, orange: 100, red: 100 };
const RIFT_BET_MS = 10000;
const RIFT_LIGHTNING_MS = 3400;
const RIFT_BONUS_PICK_MS = 15000;
const RIFT_BONUS_REVEAL_MS = 3500;
const RIFT_BONUS_MS = RIFT_BONUS_PICK_MS + RIFT_BONUS_REVEAL_MS;
const RIFT_RESULT_MS = 3400;

const RIFT_CHAT_MAX_MSGS = 60;
const RIFT_24H_MS = 24 * 3600 * 1000;

const GLOBAL_RIFT = {
  roundId: 1,
  phase: 'betting', // 'betting' | 'lightning' | 'spinning' | 'bonus' | 'result'
  phaseStartMs: Date.now(),
  segmentBoosts: {}, // exact wheel index -> total mult (e.g. { "4": 4, "19": 10 }) ONLY for shard1/shard2
  bonusBoosts: {},   // bonus sector -> mult (e.g. { "red": 3 }) applies to ALL segments of that bonus
  spinDurationMs: 9000,
  spinExtraTurns: 6,
  suspenseMode: 'clean', // 'clean' | 'creep_forward' | 'bounce_back'
  winIndex: 1,
  winSector: 'shard1',
  bonusBaseMult: 2,
  bonusBoostMult: 1,
  bonusRelic: '',
  bonusCases: [], // 10 cases: [{ id, mult }]
  bonusPicks: new Map(), // userId -> caseIndex (0..9)
  finalMult: 2,
  settled: false,
  history: [
    { sector: 'shard1', boost: 0 },
    { sector: 'blue', boost: 0 },
    { sector: 'shard2', boost: 4 },
    { sector: 'orange', boost: 2 },
    { sector: 'shard1', boost: 0 },
    { sector: 'red', boost: 0 }
  ],
  multEvents24h: [
    { sector: 'red', mult: 65, ts: Date.now() - 3600 * 1000 },
    { sector: 'orange', mult: 28, ts: Date.now() - 7200 * 1000 },
    { sector: 'blue', mult: 14, ts: Date.now() - 10800 * 1000 }
  ],
  chatMessages: [
    {
      id: 1,
      sender: 'mod',
      author: 'Хранитель Бездны',
      text: 'Чат Разлома открыт! Каждые 2 минуты я публикую последние выпавшие осколки и рекордный x за 24 часа.',
      time: nowFormatted().slice(-5)
    }
  ],
  nextChatId: 2,
  lastModReportMs: Date.now(),
  bets: new Map()
};

function pushRiftChat(sender, author, text) {
  const clean = String(text || '').trim().slice(0, 260);
  if (!clean) return;
  GLOBAL_RIFT.chatMessages.push({
    id: GLOBAL_RIFT.nextChatId++,
    sender,
    author,
    text: clean,
    time: nowFormatted().slice(-5)
  });
  if (GLOBAL_RIFT.chatMessages.length > RIFT_CHAT_MAX_MSGS) {
    GLOBAL_RIFT.chatMessages.shift();
  }
}

function getRift24hStats() {
  const cutoff = Date.now() - RIFT_24H_MS;
  GLOBAL_RIFT.multEvents24h = (GLOBAL_RIFT.multEvents24h || []).filter(e => Number(e.ts || 0) >= cutoff);
  let maxMult = 2;
  let maxSector = 'shard1';
  for (const e of GLOBAL_RIFT.multEvents24h) {
    const m = Number(e.mult || 0);
    if (m > maxMult) {
      maxMult = m;
      maxSector = e.sector || 'shard1';
    }
  }
  const latestBySector = { shard1: null, shard2: null, blue: null, orange: null, red: null };
  for (const h of (GLOBAL_RIFT.history || [])) {
    if (h && h.sector && latestBySector[h.sector] === null) {
      latestBySector[h.sector] = h;
    }
  }
  return { maxMult, maxSector, latestBySector };
}

async function tickRiftModeratorDigest() {
  const now = Date.now();
  if (now - GLOBAL_RIFT.lastModReportMs < 120000) return; // every 2 minutes
  GLOBAL_RIFT.lastModReportMs = now;

  const { maxMult, maxSector, latestBySector } = getRift24hStats();
  const secLabel = {
    shard1: 'Осколок I',
    shard2: 'Осколок II',
    blue: 'Синий Осколок',
    orange: 'Оранжевый Осколок',
    red: 'Красный Осколок'
  };

  const parts = ['blue', 'orange', 'red', 'shard1', 'shard2'].map(s => {
    const item = latestBySector[s];
    if (!item) return `${secLabel[s]}: —`;
    const bTxt = Number(item.boost || 0) > 0 ? ` (молния x${item.boost})` : '';
    return `${secLabel[s]}${bTxt}`;
  });

  const digest = `Сводка за 2 мин — Последние осколки: ${parts.join(' • ')}. Макс. x за 24ч: x${maxMult} (${secLabel[maxSector] || 'Разлом'})`;
  pushRiftChat('mod', 'Хранитель Бездны', digest);
}

function rollRiftBonus(sector) {
  const r = Math.random();
  let mult = 5;
  if (sector === 'blue') {
    if (r < 0.55) mult = 3 + Math.floor(Math.random() * 23);       // 3..25 (рука человека)
    else if (r < 0.85) mult = 26 + Math.floor(Math.random() * 17); // 26..42 (человек с тросом)
    else if (r < 0.96) mult = 43 + Math.floor(Math.random() * 10); // 43..52 (кран)
    else mult = 53 + Math.floor(Math.random() * 48);              // 53..100 (вертолёт)
  } else if (sector === 'orange') {
    if (r < 0.35) mult = 5 + Math.floor(Math.random() * 21);       // 5..25
    else if (r < 0.68) mult = 26 + Math.floor(Math.random() * 17); // 26..42
    else if (r < 0.88) mult = 43 + Math.floor(Math.random() * 10); // 43..52
    else mult = 53 + Math.floor(Math.random() * 148);             // 53..200
  } else {
    // red: can reach up to 2000x (Divine Hand)
    if (r < 0.25) mult = 10 + Math.floor(Math.random() * 16);      // 10..25
    else if (r < 0.52) mult = 26 + Math.floor(Math.random() * 17); // 26..42
    else if (r < 0.74) mult = 43 + Math.floor(Math.random() * 10); // 43..52
    else if (r < 0.94) mult = 53 + Math.floor(Math.random() * 148); // 53..200
    else mult = 201 + Math.floor(Math.random() * 1800);           // 201..2000 (Божья рука!)
  }

  let relic = 'Рука Человека';
  if (mult >= 201) relic = 'Божья Рука • МАКСВИН';
  else if (mult >= 53) relic = 'Вертолёт Бездны';
  else if (mult >= 43) relic = 'Подъёмный Кран';
  else if (mult >= 26) relic = 'Тяга на Тросе';

  return { mult, relic };
}

async function settleGlobalRiftRound() {
  if (GLOBAL_RIFT.settled) return;
  GLOBAL_RIFT.settled = true;
  const winSec = GLOBAL_RIFT.winSector;
  const finalM = GLOBAL_RIFT.finalMult;

  const isBonusWin = (winSec === 'blue' || winSec === 'orange' || winSec === 'red');
  let histBoost = 0;
  if (isBonusWin) {
    histBoost = Number(GLOBAL_RIFT.bonusBoostMult || 1) > 1 ? Number(GLOBAL_RIFT.bonusBoostMult) : 0;
  } else {
    const segM = Number((GLOBAL_RIFT.segmentBoosts && GLOBAL_RIFT.segmentBoosts[GLOBAL_RIFT.winIndex]) || 0);
    histBoost = segM > 0 ? segM : 0;
  }
  GLOBAL_RIFT.history.unshift({ sector: winSec, boost: histBoost });
  if (GLOBAL_RIFT.history.length > 20) GLOBAL_RIFT.history.pop();
  GLOBAL_RIFT.multEvents24h.push({ sector: winSec, mult: Number(finalM || 2), ts: Date.now() });

  for (const b of GLOBAL_RIFT.bets.values()) {
    const stakeOnWin = Number((b.sectors && b.sectors[winSec]) || 0);
    const rawWin = stakeOnWin > 0 ? +(stakeOnWin * finalM).toFixed(2) : 0;
    const winAmt = Math.min(MINI_MAX_WIN_RUB, rawWin);
    b.win = winAmt;
    if (sql) {
      try {
        if (winAmt > 0) {
          await adjustCashbox(-winAmt);
          await sql`
            UPDATE users
            SET real_balance = real_balance + ${winAmt},
                total_won = total_won + ${winAmt}
            WHERE id = ${b.userId}
          `;
          await recordWinToFeed(b.username, 'Разлом Бездны', winAmt, 'game_wheel', b.userId);
        }
        await sql`
          INSERT INTO bets_log (user_id, username, game_name, bet_amount, coeff, win_amount, is_win, meta, created_at)
          VALUES (${b.userId}, ${b.username}, 'Разлом Бездны', ${b.totalBet}, ${winAmt > 0 ? finalM : 0}, ${winAmt}, ${winAmt > 0 ? 1 : 0}, ${JSON.stringify({ sector: winSec, relic: GLOBAL_RIFT.bonusRelic })}, ${nowFormatted()})
        `;
      } catch (e) {}
    }
  }
}

async function tickGlobalRift() {
  const now = Date.now();
  if (GLOBAL_RIFT.phase === 'betting') {
    if (now - GLOBAL_RIFT.phaseStartMs >= RIFT_BET_MS) {
      const segBoosts = {};
      const bonBoosts = {};

      // ~20% of rounds have NO multipliers at all; otherwise up to 10 multipliers (normal + bonus)
      if (Math.random() >= 0.20) {
        const normalIndices = [];
        RIFT_WHEEL_SEGMENTS.forEach((s, i) => {
          if (s === 'shard1' || s === 'shard2') normalIndices.push(i);
        });
        // Up to 7 normal segments + up to all 3 bonus types = max 10 total boosts; 10x is given AT MOST ONCE per round!
        let tenXUsedInRound = false;
        const normCnt = 2 + Math.floor(Math.random() * 6); // 2..7
        const normPool = [3, 4, 4, 5, 7, 10];
        for (let i = 0; i < normCnt && normalIndices.length; i++) {
          const pickPos = Math.floor(Math.random() * normalIndices.length);
          const idx = normalIndices.splice(pickPos, 1)[0];
          let mVal = normPool[Math.floor(Math.random() * normPool.length)];
          if (mVal === 10) {
            if (tenXUsedInRound) mVal = [3, 4, 5, 7][Math.floor(Math.random() * 4)];
            else tenXUsedInRound = true;
          }
          segBoosts[idx] = mVal;
        }
        // 0, 1, 2, or ALL 3 bonus shards can be under multipliers at the same time!
        const bonTypes = ['blue', 'orange', 'red'];
        const bonRoll = Math.random();
        const bonCnt = bonRoll < 0.20 ? 0 : (bonRoll < 0.52 ? 1 : (bonRoll < 0.80 ? 2 : 3));
        const bPool = [2, 2, 3, 5, 10];
        for (let i = 0; i < bonCnt && bonTypes.length; i++) {
          const bIdx = Math.floor(Math.random() * bonTypes.length);
          const bSec = bonTypes.splice(bIdx, 1)[0];
          let bVal = bPool[Math.floor(Math.random() * bPool.length)];
          if (bVal === 10) {
            if (tenXUsedInRound) bVal = [2, 3, 5][Math.floor(Math.random() * 3)];
            else tenXUsedInRound = true;
          }
          bonBoosts[bSec] = bVal;
        }
      }

      GLOBAL_RIFT.segmentBoosts = segBoosts;
      GLOBAL_RIFT.bonusBoosts = bonBoosts;
      GLOBAL_RIFT.phase = 'lightning';
      GLOBAL_RIFT.phaseStartMs = now;
    }
  } else if (GLOBAL_RIFT.phase === 'lightning') {
    const hasAnyBoost = Object.keys(GLOBAL_RIFT.segmentBoosts).length > 0 || Object.keys(GLOBAL_RIFT.bonusBoosts).length > 0;
    const waitMs = hasAnyBoost ? RIFT_LIGHTNING_MS : 900;
    if (now - GLOBAL_RIFT.phaseStartMs >= waitMs) {
      const cashbox = await getCashboxBalance();
      const maxPayable = Math.max(0, cashbox - CASHBOX_MIN_LIMIT);

      let chosenIdx = Math.floor(Math.random() * RIFT_WHEEL_SEGMENTS.length);
      let chosenSec = RIFT_WHEEL_SEGMENTS[chosenIdx];
      let isBonus = (chosenSec === 'blue' || chosenSec === 'orange' || chosenSec === 'red');

      let baseMult = 2;
      let boostMult = 1;
      let relicName = '';
      let finalM = 2;

      const cases10 = [];
      if (isBonus) {
        const minC = chosenSec === 'blue' ? 3 : (chosenSec === 'orange' ? 4 : 10);
        const maxC = chosenSec === 'blue' ? 100 : (chosenSec === 'orange' ? 200 : 2000);
        for (let ci = 0; ci < 10; ci++) {
          const rVal = Math.random();
          let mVal = minC;
          if (rVal < 0.45) mVal = minC + Math.floor(Math.random() * Math.max(2, Math.min(22, maxC - minC)));
          else if (rVal < 0.78) mVal = Math.min(maxC, Math.max(minC + 1, Math.round(minC + (maxC - minC) * (0.18 + Math.random() * 0.25))));
          else if (rVal < 0.95) mVal = Math.min(maxC, Math.max(minC + 2, Math.round(minC + (maxC - minC) * (0.45 + Math.random() * 0.35))));
          else mVal = Math.min(maxC, Math.max(minC + 3, Math.round(minC + (maxC - minC) * (0.8 + Math.random() * 0.2))));
          cases10.push({ id: ci + 1, mult: mVal });
        }
        const bRes = rollRiftBonus(chosenSec);
        cases10[0].mult = bRes.mult;
        baseMult = bRes.mult;
        relicName = `Кейс #1 • ${bRes.relic}`;
        boostMult = Number(GLOBAL_RIFT.bonusBoosts[chosenSec] || 1);
        finalM = +(baseMult * boostMult).toFixed(2);
      } else {
        const segM = Number(GLOBAL_RIFT.segmentBoosts[chosenIdx] || 0);
        baseMult = segM > 0 ? segM : 2;
        boostMult = 1;
        finalM = baseMult;
      }

      // Cashbox safety protection
      let potentialPayout = 0;
      for (const b of GLOBAL_RIFT.bets.values()) {
        const sAmt = Number((b.sectors && b.sectors[chosenSec]) || 0);
        potentialPayout += Math.min(MINI_MAX_WIN_RUB, sAmt * finalM);
      }
      if (potentialPayout > maxPayable && GLOBAL_RIFT.bets.size > 0) {
        const safeIndices = [];
        RIFT_WHEEL_SEGMENTS.forEach((s, i) => {
          if ((s === 'shard1' || s === 'shard2') && !GLOBAL_RIFT.segmentBoosts[i]) safeIndices.push(i);
        });
        if (safeIndices.length > 0) {
          chosenIdx = safeIndices[Math.floor(Math.random() * safeIndices.length)];
          chosenSec = RIFT_WHEEL_SEGMENTS[chosenIdx];
          isBonus = false;
          baseMult = 2;
          boostMult = 1;
          relicName = '';
          finalM = 2;
        }
      }

      // Variable spin duration: 5s to 20s + suspense stop mode
      const spinDur = 5000 + Math.floor(Math.random() * 15001);
      const extraTurns = Math.max(4, Math.min(11, Math.round(spinDur / 1800) + 1));
      const sr = Math.random();
      const sMode = sr < 0.25 ? 'clean' : (sr < 0.48 ? 'sharp_stop' : (sr < 0.74 ? 'creep_forward' : 'bounce_back'));

      GLOBAL_RIFT.winIndex = chosenIdx;
      GLOBAL_RIFT.winSector = chosenSec;
      GLOBAL_RIFT.bonusCases = cases10;
      GLOBAL_RIFT.bonusPicks = new Map();
      GLOBAL_RIFT.bonusBaseMult = baseMult;
      GLOBAL_RIFT.bonusBoostMult = boostMult;
      GLOBAL_RIFT.bonusRelic = relicName;
      GLOBAL_RIFT.finalMult = finalM;
      GLOBAL_RIFT.spinDurationMs = spinDur;
      GLOBAL_RIFT.spinExtraTurns = extraTurns;
      GLOBAL_RIFT.suspenseMode = sMode;
      GLOBAL_RIFT.phase = 'spinning';
      GLOBAL_RIFT.phaseStartMs = now;
      GLOBAL_RIFT.settled = false;
    }
  } else if (GLOBAL_RIFT.phase === 'spinning') {
    if (now - GLOBAL_RIFT.phaseStartMs >= GLOBAL_RIFT.spinDurationMs + 350) {
      const isBonus = (GLOBAL_RIFT.winSector === 'blue' || GLOBAL_RIFT.winSector === 'orange' || GLOBAL_RIFT.winSector === 'red');
      if (isBonus) {
        GLOBAL_RIFT.phase = 'bonus';
        GLOBAL_RIFT.phaseStartMs = now;
      } else {
        await settleGlobalRiftRound();
        GLOBAL_RIFT.phase = 'result';
        GLOBAL_RIFT.phaseStartMs = now;
      }
    }
  } else if (GLOBAL_RIFT.phase === 'bonus') {
    if (now - GLOBAL_RIFT.phaseStartMs >= RIFT_BONUS_MS) {
      const winSec = GLOBAL_RIFT.winSector;
      const bBoost = Number(GLOBAL_RIFT.bonusBoostMult || 1);
      for (const b of GLOBAL_RIFT.bets.values()) {
        const stakeOnWin = Number((b.sectors && b.sectors[winSec]) || 0);
        if (stakeOnWin > 0) {
          const pickedIdx = GLOBAL_RIFT.bonusPicks.has(b.userId) ? GLOBAL_RIFT.bonusPicks.get(b.userId) : 0;
          const chosenCase = (GLOBAL_RIFT.bonusCases && GLOBAL_RIFT.bonusCases[pickedIdx]) || { id: pickedIdx + 1, mult: GLOBAL_RIFT.bonusBaseMult };
          const playerFinalMult = +(Number(chosenCase.mult || 2) * bBoost).toFixed(2);
          const rawWin = +(stakeOnWin * playerFinalMult).toFixed(2);
          b.win = Math.min(MINI_MAX_WIN_RUB, rawWin);
          b.pickedCaseId = chosenCase.id;
          b.pickedMult = playerFinalMult;
        }
      }
      if (GLOBAL_RIFT.bets.size > 0) {
        const firstWinner = Array.from(GLOBAL_RIFT.bets.values()).find(x => Number((x.sectors && x.sectors[winSec]) || 0) > 0);
        if (firstWinner && firstWinner.pickedMult) {
          GLOBAL_RIFT.finalMult = firstWinner.pickedMult;
          GLOBAL_RIFT.bonusRelic = `Кейс #${firstWinner.pickedCaseId}`;
        }
      }
      await settleGlobalRiftRound();
      GLOBAL_RIFT.phase = 'result';
      GLOBAL_RIFT.phaseStartMs = now;
    }
  } else if (GLOBAL_RIFT.phase === 'result') {
    if (now - GLOBAL_RIFT.phaseStartMs >= RIFT_RESULT_MS) {
      GLOBAL_RIFT.roundId++;
      GLOBAL_RIFT.phase = 'betting';
      GLOBAL_RIFT.phaseStartMs = now;
      GLOBAL_RIFT.segmentBoosts = {};
      GLOBAL_RIFT.bonusBoosts = {};
      GLOBAL_RIFT.bonusRelic = '';
      GLOBAL_RIFT.settled = false;
      GLOBAL_RIFT.bets.clear();
    }
  }
}

setInterval(() => {
  tickGlobalRift().catch(() => {});
  tickRiftModeratorDigest().catch(() => {});
}, 100);

app.get('/api/rift/state', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const now = Date.now();
  const elapsed = Math.max(0, now - GLOBAL_RIFT.phaseStartMs);
  const revealOutcome = (GLOBAL_RIFT.phase === 'result');
  const isBonusPhase = (GLOBAL_RIFT.phase === 'bonus');
  const betsArr = Array.from(GLOBAL_RIFT.bets.values()).map(b => ({
    userId: b.userId,
    publicId: b.publicId,
    sectors: b.sectors,
    totalBet: b.totalBet,
    win: revealOutcome ? b.win : 0
  }));
  res.json({
    ok: true,
    roundId: GLOBAL_RIFT.roundId,
    phase: GLOBAL_RIFT.phase,
    phaseElapsedMs: elapsed,
    betLeftMs: GLOBAL_RIFT.phase === 'betting' ? Math.max(0, RIFT_BET_MS - elapsed) : 0,
    segmentBoosts: GLOBAL_RIFT.segmentBoosts,
    bonusBoosts: GLOBAL_RIFT.bonusBoosts,
    spinDurationMs: GLOBAL_RIFT.spinDurationMs,
    spinExtraTurns: GLOBAL_RIFT.spinExtraTurns,
    suspenseMode: revealOutcome ? GLOBAL_RIFT.suspenseMode : 'clean',
    winIndex: revealOutcome ? GLOBAL_RIFT.winIndex : -1,
    winSector: (revealOutcome || isBonusPhase) ? GLOBAL_RIFT.winSector : '',
    bonusBaseMult: revealOutcome ? GLOBAL_RIFT.bonusBaseMult : 0,
    bonusBoostMult: (revealOutcome || isBonusPhase) ? GLOBAL_RIFT.bonusBoostMult : 1,
    bonusRelic: revealOutcome ? GLOBAL_RIFT.bonusRelic : '',
    bonusPickMs: RIFT_BONUS_PICK_MS,
    bonusRevealMs: RIFT_BONUS_REVEAL_MS,
    bonusCaseCount: isBonusPhase ? 10 : 0,
    bonusCasesRevealed: (revealOutcome || (isBonusPhase && elapsed >= RIFT_BONUS_PICK_MS))
      ? (GLOBAL_RIFT.bonusCases || [])
      : [],
    finalMult: revealOutcome ? GLOBAL_RIFT.finalMult : 0,
    history: GLOBAL_RIFT.history,
    bets: betsArr,
    chatMessages: GLOBAL_RIFT.chatMessages,
    stats24h: getRift24hStats()
  });
});

app.post('/api/rift/chat', requireUser, async (req, res) => {
  try {
    const rawMsg = String((req.body && req.body.message) || '').trim();
    if (!rawMsg) return res.status(400).json({ ok: false, error: 'Введите сообщение' });
    const pubAuthor = 'Игрок #' + makeDistinctPublicId(req.user.id);
    pushRiftChat('user', pubAuthor, rawMsg);
    res.json({ ok: true, messages: GLOBAL_RIFT.chatMessages });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка отправки сообщения' });
  }
});

app.post('/api/rift/bet', requireUser, async (req, res) => {
  try {
    if (GLOBAL_RIFT.phase !== 'betting') {
      return res.status(400).json({ ok: false, error: 'Ставки принимаются только во время отсчёта' });
    }
    const sector = String((req.body && req.body.sector) || '');
    const amt = Number((req.body && req.body.amount) || 0);
    if (!RIFT_ALLOWED_SECTORS.includes(sector)) {
      return res.status(400).json({ ok: false, error: 'Некорректный сектор' });
    }
    const maxLim = RIFT_MAX_BET[sector] || 100;
    if (amt < 1 || amt > maxLim) {
      return res.status(400).json({ ok: false, error: `Ставка на этот сектор от 1 ₽ до ${maxLim} ₽` });
    }

    const existing = GLOBAL_RIFT.bets.get(req.user.id);
    const prevOnSector = existing ? Number(existing.sectors[sector] || 0) : 0;
    if (prevOnSector + amt > maxLim) {
      return res.status(400).json({ ok: false, error: `Максимум ${maxLim} ₽ на этот сектор` });
    }

    const spent = await spendUserBalance(req.user.id, amt);
    if (!spent.ok) return res.status(400).json({ ok: false, error: spent.error });
    await adjustCashbox(amt);

    if (existing) {
      existing.sectors[sector] = +(prevOnSector + amt).toFixed(2);
      existing.totalBet = +(existing.totalBet + amt).toFixed(2);
    } else {
      const sectors = { shard1: 0, shard2: 0, blue: 0, orange: 0, red: 0 };
      sectors[sector] = amt;
      GLOBAL_RIFT.bets.set(req.user.id, {
        userId: req.user.id,
        publicId: makeDistinctPublicId(req.user.id),
        username: req.user.username,
        sectors,
        totalBet: amt,
        win: 0
      });
    }

    const xpGain = Math.max(5, Math.round(amt / 2));
    const upd = await sql`
      UPDATE users SET xp = xp + ${xpGain}, games_played = games_played + 1
      WHERE id = ${req.user.id} RETURNING *
    `;
    res.json({ ok: true, user: formatUserPayload(upd[0]) });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка ставки в Разломе Бездны' });
  }
});

app.post('/api/rift/bet-all-bonuses', requireUser, async (req, res) => {
  try {
    if (GLOBAL_RIFT.phase !== 'betting') {
      return res.status(400).json({ ok: false, error: 'Ставки принимаются только во время отсчёта' });
    }
    const amt = Number((req.body && req.body.amount) || 0);
    if (amt < 1 || amt > 100) {
      return res.status(400).json({ ok: false, error: 'Ставка на бонус от 1 ₽ до 100 ₽' });
    }
    const bonusSecs = ['blue', 'orange', 'red'];
    const existing = GLOBAL_RIFT.bets.get(req.user.id);
    let totalToSpend = 0;
    const toAdd = {};
    for (const s of bonusSecs) {
      const prev = existing ? Number(existing.sectors[s] || 0) : 0;
      const room = Math.max(0, 100 - prev);
      const add = Math.min(amt, room);
      toAdd[s] = add;
      totalToSpend += add;
    }
    if (totalToSpend <= 0) {
      return res.status(400).json({ ok: false, error: 'Лимит 100 ₽ на все бонусы уже достигнут' });
    }

    const spent = await spendUserBalance(req.user.id, totalToSpend);
    if (!spent.ok) return res.status(400).json({ ok: false, error: spent.error });
    await adjustCashbox(totalToSpend);

    if (existing) {
      for (const s of bonusSecs) existing.sectors[s] = +(Number(existing.sectors[s] || 0) + toAdd[s]).toFixed(2);
      existing.totalBet = +(existing.totalBet + totalToSpend).toFixed(2);
    } else {
      const sectors = { shard1: 0, shard2: 0, blue: toAdd.blue, orange: toAdd.orange, red: toAdd.red };
      GLOBAL_RIFT.bets.set(req.user.id, {
        userId: req.user.id,
        publicId: makeDistinctPublicId(req.user.id),
        username: req.user.username,
        sectors,
        totalBet: totalToSpend,
        win: 0
      });
    }

    const xpGain = Math.max(5, Math.round(totalToSpend / 2));
    const upd = await sql`
      UPDATE users SET xp = xp + ${xpGain}, games_played = games_played + 1
      WHERE id = ${req.user.id} RETURNING *
    `;
    res.json({ ok: true, added: totalToSpend, user: formatUserPayload(upd[0]) });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка ставки на все бонусы' });
  }
});


app.post('/api/rift/bonus-pick', requireUser, async (req, res) => {
  try {
    if (GLOBAL_RIFT.phase !== 'bonus') {
      return res.status(400).json({ ok: false, error: 'Сейчас нет активного выбора кейса' });
    }
    const elapsed = Math.max(0, Date.now() - GLOBAL_RIFT.phaseStartMs);
    if (elapsed >= RIFT_BONUS_PICK_MS) {
      return res.status(400).json({ ok: false, error: 'Время выбора кейса (15 сек) вышло' });
    }
    const caseIndex = parseInt((req.body && req.body.caseIndex), 10);
    if (isNaN(caseIndex) || caseIndex < 0 || caseIndex > 9) {
      return res.status(400).json({ ok: false, error: 'Выберите кейс от 1 до 10' });
    }
    GLOBAL_RIFT.bonusPicks.set(req.user.id, caseIndex);
    res.json({ ok: true, caseIndex });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка выбора кейса' });
  }
});

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

const PORT = process.env.PORT || 3000;
initDb()
  .then(async () => {
    await restoreGlobalCrashFromDb();
    app.listen(PORT, () => console.log('ONEX Full Server v6 (Neon + AntiCheat + TG) running on port ' + PORT));
  })
  .catch(err => {
    console.error('Failed to init Neon DB:', err);
    app.listen(PORT, () => console.log('ONEX Server v6 running (DB init warning) on port ' + PORT));
  });
