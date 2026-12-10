const express = require('express');
const path = require('path');
const crypto = require('crypto');
const { neon } = require('@neondatabase/serverless');

const app = express();
app.use(express.json({ limit: '1mb' }));
app.use(express.static(__dirname));

const DATABASE_URL = process.env.DATABASE_URL;
const ADMIN_SECRET = process.env.ADMIN_SECRET || 'onex_admin_2026';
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

  const existingTourns = await sql`SELECT COUNT(*)::int AS cnt FROM tournaments`;
  if (!existingTourns[0] || existingTourns[0].cnt === 0) {
    const nowMs = Date.now();
    await sql`
      INSERT INTO tournaments (title, game_name, prize, places, rule, img_base, ends_at, status, created_at)
      VALUES
        ('Книга Тайн: Гримуар', 'Гримуар', '150 ₽', 10, 'Выиграй больше всех в Гримуаре — займи 1 место и забери главную награду!', '7', ${nowMs + 5 * 86400000}, 'active', ${nowFormatted()}),
        ('Клинок Сумерек: Бездна', 'Бездна (Краш)', '100 ₽', 10, 'Лови высокие множители в Бездне — учитывается сумма всех выигрышей.', '8', ${nowMs + 2 * 86400000}, 'active', ${nowFormatted()})
    `;
  }
}

function hashPassword(pwd) {
  return crypto.createHash('sha256').update(String(pwd)).digest('hex');
}
function genToken() {
  return crypto.randomBytes(24).toString('hex');
}
function maskUsername(name) {
  const s = String(name || 'Player');
  if (s.length <= 3) return s + '****';
  return s.slice(0, 3) + '****';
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
    publicId: 100000 + Number(u.id),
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

async function spendUserBalance(userId, amount) {
  const rows = await sql`SELECT * FROM users WHERE id = ${Number(userId)} LIMIT 1`;
  const u = rows[0];
  if (!u || Number(u.is_banned || 0) === 1) return { ok: false, error: 'Аккаунт недоступен' };
  const total = Number(u.real_balance) + Number(u.bonus_balance);
  if (amount <= 0 || amount > total) return { ok: false, error: 'Недостаточно средств' };
  let newReal = Number(u.real_balance);
  let newBonus = Number(u.bonus_balance);
  if (newReal >= amount) {
    newReal = +(newReal - amount).toFixed(2);
  } else {
    const rem = amount - newReal;
    newReal = 0;
    newBonus = Math.max(0, +(newBonus - rem).toFixed(2));
  }
  const updatedRows = await sql`
    UPDATE users SET real_balance = ${newReal}, bonus_balance = ${newBonus}
    WHERE id = ${Number(userId)} RETURNING *
  `;
  return { ok: true, user: updatedRows[0] };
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

async function recordWinToFeed(username, gameName, winAmount, imgBase) {
  const amt = Number(winAmount || 0);
  if (amt > 0 && sql) {
    await sql`
      INSERT INTO big_wins (masked_user, game_name, amount, img_base, created_at)
      VALUES (${maskUsername(username)}, ${gameName}, ${+amt.toFixed(2)}, ${imgBase || '3'}, ${nowFormatted()})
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
const CRASH_EXP_RATE = 0.068;

const TOWER_FLOORS = 8;
const TOWER_DIFFS = {
  easy: { cols: 3, traps: 1, maxX: 25 },
  med:  { cols: 2, traps: 1, maxX: 50 },
  hard: { cols: 3, traps: 2, maxX: 100 }
};

function calcMinerMult(openedCount, trapsCount) {
  if (openedCount <= 0) return 1.0;
  let prob = 1.0;
  for (let i = 0; i < openedCount; i++) {
    prob *= (25 - trapsCount - i) / (25 - i);
  }
  return Math.max(1.01, +(0.93 / prob).toFixed(2));
}

function calcTowerMult(diffKey, step1Based) {
  const cfg = TOWER_DIFFS[diffKey] || TOWER_DIFFS.easy;
  if (step1Based >= TOWER_FLOORS) return cfg.maxX;
  return Math.max(1.10, +(Math.pow(cfg.maxX, step1Based / TOWER_FLOORS)).toFixed(2));
}

// ===== AUTH & PROFILE =====
app.post('/api/auth', async (req, res) => {
  try {
    if (!sql) return res.status(503).json({ ok: false, error: 'База данных Neon не настроена' });
    const { mode, username, password, refId } = req.body || {};
    const cleanUser = String(username || '').trim();
    const cleanPass = String(password || '').trim();
    if (cleanUser.length < 2 || cleanPass.length < 4) {
      return res.status(400).json({ ok: false, error: 'Укажите логин (от 2 символов) и пароль (от 4 символов)' });
    }
    const pHash = hashPassword(cleanPass);
    const token = genToken();
    const found = await sql`SELECT * FROM users WHERE LOWER(username) = LOWER(${cleanUser}) LIMIT 1`;
    let user = found[0];
    const rawRef = refId ? parseInt(refId, 10) : null;
    const cleanRef = rawRef ? (rawRef >= 100000 ? rawRef - 100000 : rawRef) : null;

    if (mode === 'register') {
      if (user) return res.status(409).json({ ok: false, error: 'Такой логин уже занят' });
      const created = await sql`
        INSERT INTO users (username, password_hash, session_token, referred_by, created_at)
        VALUES (${cleanUser}, ${pHash}, ${token}, ${cleanRef || null}, ${nowFormatted()})
        RETURNING *
      `;
      user = created[0];
      if (cleanRef && cleanRef !== user.id) {
        await sql`UPDATE users SET referrals_count = referrals_count + 1 WHERE id = ${cleanRef}`;
      }
    } else {
      if (!user) {
        const created = await sql`
          INSERT INTO users (username, password_hash, session_token, referred_by, created_at)
          VALUES (${cleanUser}, ${pHash}, ${token}, ${cleanRef || null}, ${nowFormatted()})
          RETURNING *
        `;
        user = created[0];
        if (cleanRef && cleanRef !== user.id) {
          await sql`UPDATE users SET referrals_count = referrals_count + 1 WHERE id = ${cleanRef}`;
        }
      } else if (user.password_hash !== pHash) {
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
      UPDATE users SET bonus_balance = bonus_balance + ${bonusAdd}, spins = spins + ${spinsAdd}, used_promos = ${JSON.stringify(used)}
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

// ===== TOURNAMENTS =====
app.get('/api/tournaments', async (req, res) => {
  try {
    if (!sql) return res.json({ ok: true, tournaments: [] });
    const rows = await sql`SELECT * FROM tournaments ORDER BY CASE WHEN status = 'active' THEN 0 ELSE 1 END, id DESC LIMIT 30`;
    const enriched = [];
    for (const t of rows) {
      const lb = await sql`
        SELECT username, SUM(win_amount)::numeric(12,2) AS total_score
        FROM bets_log WHERE is_win = 1 AND game_name = ${t.game_name}
        GROUP BY username ORDER BY total_score DESC LIMIT 10
      `;
      const cntRows = await sql`SELECT COUNT(DISTINCT username)::int AS cnt FROM bets_log WHERE game_name = ${t.game_name}`;
      enriched.push(Object.assign({}, t, {
        real_players: cntRows[0] ? Number(cntRows[0].cnt || 0) : 0,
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
    const updatedRows = await sql`
      UPDATE users SET bonus_balance = bonus_balance + ${cbAmount}, last_cashback_date = ${todayMsk}
      WHERE id = ${req.user.id} RETURNING *
    `;
    res.json({ ok: true, amount: cbAmount, user: formatUserPayload(updatedRows[0]) });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка начисления кэшбэка' });
  }
});

// ===== SUPPORT & PARTNERSHIP CHAT =====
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

// ===== AUTHORITATIVE CRASH API (12s COUNTDOWN, NO CANCEL, ANTI-CHEAT) =====
app.post('/api/crash/start', requireUser, async (req, res) => {
  try {
    const amt = Number((req.body && req.body.amount) || 0);
    if (amt < 10 || amt > 100000) return res.status(400).json({ ok: false, error: 'Ставка от 10 ₽ до 100 000 ₽' });
    if (activeCrashRounds.has(req.user.id)) {
      const existing = activeCrashRounds.get(req.user.id);
      if (!existing.settled && Date.now() < existing.flyStartMs + 120000) {
        return res.status(400).json({ ok: false, error: 'У вас уже есть активная ставка в этом раунде' });
      }
    }

    const spent = await spendUserBalance(req.user.id, amt);
    if (!spent.ok) return res.status(400).json({ ok: false, error: spent.error });

    const prevGames = Number(spent.user.games_played || 0);
    const cashbox = await adjustCashbox(amt);
    const maxPayout = Math.max(0, cashbox - CASHBOX_MIN_LIMIT);
    const maxAllowedMult = amt > 0 ? Math.floor((maxPayout / amt) * 100) / 100 : 0;

    let crashPoint = 0.00;
    if (maxAllowedMult < 1.05) {
      crashPoint = 0.00;
    } else {
      const u = Math.random();
      const isNewbie = prevGames < 5;
      if (!isNewbie && u < 0.08) {
        crashPoint = 0.00;
      } else if (isNewbie && u < 0.35) {
        crashPoint = Math.min(maxAllowedMult, +(1.8 + Math.random() * 2.8).toFixed(2));
      } else {
        const scaled = Math.min(0.999, Math.max(0.001, u));
        const raw = 0.93 / (1 - scaled);
        crashPoint = Math.min(99.99, maxAllowedMult, Math.max(1.01, Math.floor(raw * 100) / 100));
      }
    }

    const nowMs = Date.now();
    activeCrashRounds.set(req.user.id, {
      bet: amt,
      crashPoint,
      flyStartMs: nowMs + CRASH_COUNTDOWN_MS,
      settled: false
    });

    const xpGain = Math.max(10, Math.round(amt / 2));
    await updateMissionProgress(req.user.id, 'crash');
    const updatedRows = await sql`
      UPDATE users SET xp = xp + ${xpGain}, games_played = games_played + 1
      WHERE id = ${req.user.id} RETURNING *
    `;
    res.json({ ok: true, crashPoint, countdownMs: CRASH_COUNTDOWN_MS, user: formatUserPayload(updatedRows[0]) });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка ставки в Краше' });
  }
});

app.post('/api/crash/cashout', requireUser, async (req, res) => {
  try {
    const rd = activeCrashRounds.get(req.user.id);
    if (!rd || rd.settled) return res.status(400).json({ ok: false, error: 'Нет активного полёта' });

    const nowMs = Date.now();
    if (nowMs < rd.flyStartMs) return res.status(400).json({ ok: false, error: 'Дракон ещё не взлетел' });

    const flySec = (nowMs - rd.flyStartMs) / 1000;
    const serverMult = Math.min(99.99, +(Math.pow(Math.E, CRASH_EXP_RATE * flySec)).toFixed(2));
    if (rd.crashPoint <= 0 || serverMult >= rd.crashPoint) {
      rd.settled = true;
      activeCrashRounds.delete(req.user.id);
      return res.status(400).json({ ok: false, error: 'Раунд уже завершился крашем' });
    }

    rd.settled = true;
    activeCrashRounds.delete(req.user.id);

    const win = +(rd.bet * serverMult).toFixed(2);
    const updatedRows = await sql`
      UPDATE users SET real_balance = real_balance + ${win}, total_won = total_won + ${win}
      WHERE id = ${req.user.id} RETURNING *
    `;
    await sql`
      INSERT INTO bets_log (user_id, username, game_name, bet_amount, coeff, win_amount, is_win, created_at)
      VALUES (${req.user.id}, ${req.user.username}, 'Бездна (Краш)', ${rd.bet}, ${serverMult}, ${win}, 1, ${nowFormatted()})
    `;
    await adjustCashbox(-win);
    await recordWinToFeed(req.user.username, 'Бездна (Краш)', win, '3');
    res.json({ ok: true, win, coeff: serverMult, user: formatUserPayload(updatedRows[0]) });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка вывода из Краша' });
  }
});

app.post('/api/crash/loss', requireUser, async (req, res) => {
  try {
    const rd = activeCrashRounds.get(req.user.id);
    if (rd && !rd.settled) {
      rd.settled = true;
      activeCrashRounds.delete(req.user.id);
      await sql`
        INSERT INTO bets_log (user_id, username, game_name, bet_amount, coeff, win_amount, is_win, created_at)
        VALUES (${req.user.id}, ${req.user.username}, 'Бездна (Краш)', ${rd.bet}, 0, 0, 0, ${nowFormatted()})
      `;
    }
    res.json({ ok: true });
  } catch (err) {
    res.json({ ok: true });
  }
});

// ===== AUTHORITATIVE MINER (ГРИМУАР) API =====
app.post('/api/miner/start', requireUser, async (req, res) => {
  try {
    const amt = Number((req.body && req.body.amount) || 0);
    const trapsCount = Math.max(2, Math.min(12, parseInt((req.body && req.body.trapsCount) || 3, 10)));
    if (amt < 1 || amt > 100000) return res.status(400).json({ ok: false, error: 'Ставка от 1 ₽ до 100 000 ₽' });

    const spent = await spendUserBalance(req.user.id, amt);
    if (!spent.ok) return res.status(400).json({ ok: false, error: spent.error });

    await adjustCashbox(amt);
    const traps = new Set();
    while (traps.size < trapsCount) traps.add(Math.floor(Math.random() * 25));

    activeMinerRounds.set(req.user.id, { bet: amt, trapsCount, traps, opened: new Set(), mult: 1.0 });

    const xpGain = Math.max(10, Math.round(amt / 2));
    await updateMissionProgress(req.user.id, 'miner');
    const updatedRows = await sql`
      UPDATE users SET xp = xp + ${xpGain}, games_played = games_played + 1
      WHERE id = ${req.user.id} RETURNING *
    `;
    res.json({ ok: true, user: formatUserPayload(updatedRows[0]) });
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
        INSERT INTO bets_log (user_id, username, game_name, bet_amount, coeff, win_amount, is_win, created_at)
        VALUES (${req.user.id}, ${req.user.username}, 'Гримуар', ${rd.bet}, 0, 0, 0, ${nowFormatted()})
      `;
      return res.json({ ok: true, trap: true, traps: allTraps });
    }

    rd.opened.add(cellIdx);
    rd.mult = nextMult;
    const maxSafe = 25 - rd.trapsCount;
    res.json({ ok: true, trap: false, mult: rd.mult, openedCount: rd.opened.size, autoWin: rd.opened.size >= maxSafe });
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
    activeMinerRounds.delete(req.user.id);

    const updatedRows = await sql`
      UPDATE users SET real_balance = real_balance + ${win}, total_won = total_won + ${win}
      WHERE id = ${req.user.id} RETURNING *
    `;
    await sql`
      INSERT INTO bets_log (user_id, username, game_name, bet_amount, coeff, win_amount, is_win, created_at)
      VALUES (${req.user.id}, ${req.user.username}, 'Гримуар', ${rd.bet}, ${coeff}, ${win}, 1, ${nowFormatted()})
    `;
    await adjustCashbox(-win);
    await recordWinToFeed(req.user.username, 'Гримуар', win, '5');
    res.json({ ok: true, win, coeff, traps: allTraps, user: formatUserPayload(updatedRows[0]) });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка вывода из Гримуара' });
  }
});

// ===== AUTHORITATIVE TOWER (БАШНЯ ТЕНЕЙ) API =====
app.post('/api/tower/start', requireUser, async (req, res) => {
  try {
    const amt = Number((req.body && req.body.amount) || 0);
    const diff = TOWER_DIFFS[req.body && req.body.diff] ? req.body.diff : 'easy';
    if (amt < 1 || amt > 100000) return res.status(400).json({ ok: false, error: 'Ставка от 1 ₽ до 100 000 ₽' });

    const spent = await spendUserBalance(req.user.id, amt);
    if (!spent.ok) return res.status(400).json({ ok: false, error: spent.error });

    await adjustCashbox(amt);
    const cfg = TOWER_DIFFS[diff];
    const layout = [];
    for (let f = 0; f < TOWER_FLOORS; f++) {
      const s = new Set();
      while (s.size < cfg.traps) s.add(Math.floor(Math.random() * cfg.cols));
      layout.push(s);
    }

    activeTowerRounds.set(req.user.id, { bet: amt, diff, cols: cfg.cols, trapsCount: cfg.traps, maxX: cfg.maxX, floor: 0, layout, mult: 1.0 });

    const xpGain = Math.max(10, Math.round(amt / 2));
    const updatedRows = await sql`
      UPDATE users SET xp = xp + ${xpGain}, games_played = games_played + 1
      WHERE id = ${req.user.id} RETURNING *
    `;
    res.json({ ok: true, user: formatUserPayload(updatedRows[0]) });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка старта Башни Теней' });
  }
});

app.post('/api/tower/step', requireUser, async (req, res) => {
  try {
    const rd = activeTowerRounds.get(req.user.id);
    if (!rd) return res.status(400).json({ ok: false, error: 'Нет активного раунда Башни' });
    const col = parseInt((req.body && req.body.col), 10);
    if (isNaN(col) || col < 0 || col >= rd.cols) return res.status(400).json({ ok: false, error: 'Некорректная плита' });

    let isTrap = rd.layout[rd.floor].has(col);
    const nextMult = calcTowerMult(rd.diff, rd.floor + 1);
    if (!isTrap) {
      const cashbox = await getCashboxBalance();
      if ((cashbox - rd.bet * nextMult) < CASHBOX_MIN_LIMIT) {
        rd.layout[rd.floor].add(col);
        isTrap = true;
      }
    }

    if (isTrap) {
      const fullLayout = rd.layout.map(s => Array.from(s));
      activeTowerRounds.delete(req.user.id);
      await sql`
        INSERT INTO bets_log (user_id, username, game_name, bet_amount, coeff, win_amount, is_win, created_at)
        VALUES (${req.user.id}, ${req.user.username}, 'Башня Теней', ${rd.bet}, 0, 0, 0, ${nowFormatted()})
      `;
      return res.json({ ok: true, trap: true, layout: fullLayout });
    }

    const rowTraps = Array.from(rd.layout[rd.floor]);
    rd.mult = nextMult;
    rd.floor++;
    res.json({ ok: true, trap: false, mult: rd.mult, floor: rd.floor, rowTraps, autoWin: rd.floor >= TOWER_FLOORS });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка хода в Башне' });
  }
});

app.post('/api/tower/cashout', requireUser, async (req, res) => {
  try {
    const rd = activeTowerRounds.get(req.user.id);
    if (!rd || rd.floor === 0) return res.status(400).json({ ok: false, error: 'Нет пройденных этажей' });
    const fullLayout = rd.layout.map(s => Array.from(s));
    const win = +(rd.bet * rd.mult).toFixed(2);
    const coeff = rd.mult;
    activeTowerRounds.delete(req.user.id);

    const updatedRows = await sql`
      UPDATE users SET real_balance = real_balance + ${win}, total_won = total_won + ${win}
      WHERE id = ${req.user.id} RETURNING *
    `;
    await sql`
      INSERT INTO bets_log (user_id, username, game_name, bet_amount, coeff, win_amount, is_win, created_at)
      VALUES (${req.user.id}, ${req.user.username}, 'Башня Теней', ${rd.bet}, ${coeff}, ${win}, 1, ${nowFormatted()})
    `;
    await adjustCashbox(-win);
    await recordWinToFeed(req.user.username, 'Башня Теней', win, '6');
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

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

const PORT = process.env.PORT || 3000;
initDb()
  .then(() => {
    app.listen(PORT, () => console.log('ONEX Full Server v6 (Neon + AntiCheat + TG) running on port ' + PORT));
  })
  .catch(err => {
    console.error('Failed to init Neon DB:', err);
    app.listen(PORT, () => console.log('ONEX Server v6 running (DB init warning) on port ' + PORT));
  });
