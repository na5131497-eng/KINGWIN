const express = require('express');
const path = require('path');
const crypto = require('crypto');
const { neon } = require('@neondatabase/serverless');

const app = express();
app.use(express.json({ limit: '1mb' }));
app.use(express.static(__dirname));

const DATABASE_URL = process.env.DATABASE_URL;
const ADMIN_SECRET = process.env.ADMIN_SECRET || 'onex_admin_2026';

if (!DATABASE_URL) {
  console.warn('WARNING: DATABASE_URL is not set. Add DATABASE_URL in Render Environment Variables.');
}

const sql = DATABASE_URL ? neon(DATABASE_URL) : null;

async function initDb() {
  if (!sql) return;

  await sql`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      real_balance NUMERIC(12, 2) NOT NULL DEFAULT 0,
      bonus_balance NUMERIC(12, 2) NOT NULL DEFAULT 0,
      xp INTEGER NOT NULL DEFAULT 12560,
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
      is_banned INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    )
  `;

  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS joined_tournaments TEXT NOT NULL DEFAULT '[]'`;
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS used_bonuses TEXT NOT NULL DEFAULT '[]'`;
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS used_promos TEXT NOT NULL DEFAULT '[]'`;
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS last_cashback_date TEXT NOT NULL DEFAULT ''`;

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
      message TEXT NOT NULL,
      created_at TEXT NOT NULL
    )
  `;

  const existingWins = await sql`SELECT COUNT(*)::int AS cnt FROM big_wins`;
  if (!existingWins[0] || existingWins[0].cnt === 0) {
    const nowStr = nowFormatted();
    await sql`INSERT INTO big_wins (masked_user, game_name, amount, img_base, created_at) VALUES ('915****', 'Бездна (Краш)', 410.0, '3', ${nowStr})`;
    await sql`INSERT INTO big_wins (masked_user, game_name, amount, img_base, created_at) VALUES ('482****', 'Гримуар', 285.5, '5', ${nowStr})`;
    await sql`INSERT INTO big_wins (masked_user, game_name, amount, img_base, created_at) VALUES ('703****', 'Бездна (Краш)', 195.0, '3', ${nowStr})`;
  }
}

function hashPassword(pwd) {
  return crypto.createHash('sha256').update(String(pwd)).digest('hex');
}

function maskUsername(name) {
  const s = String(name || 'Player');
  if (s.length <= 3) return s + '****';
  return s.slice(0, 3) + '****';
}

function nowFormatted() {
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${String(d.getFullYear()).slice(-2)} | ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function parseJsonArr(val) {
  try {
    const parsed = JSON.parse(val || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    return [];
  }
}

function formatUserPayload(u) {
  if (!u) return null;
  return {
    id: u.id,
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
    isBanned: Number(u.is_banned || 0) === 1
  };
}

async function spendUserBalance(userId, amount) {
  const rows = await sql`SELECT * FROM users WHERE id = ${Number(userId)} LIMIT 1`;
  const u = rows[0];
  if (!u || Number(u.is_banned || 0) === 1) return { ok: false, error: 'Аккаунт недоступен' };
  const total = Number(u.real_balance) + Number(u.bonus_balance);
  if (amount <= 0 || amount > total) {
    return { ok: false, error: 'Недостаточно средств' };
  }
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
    UPDATE users
    SET real_balance = ${newReal}, bonus_balance = ${newBonus}
    WHERE id = ${Number(userId)}
    RETURNING *
  `;
  return { ok: true, user: updatedRows[0] };
}

async function recordRecentWin(username, gameName, winAmount, imgBase) {
  const amt = Number(winAmount || 0);
  if (amt > 0 && sql) {
    await sql`
      INSERT INTO big_wins (masked_user, game_name, amount, img_base, created_at)
      VALUES (${maskUsername(username)}, ${gameName}, ${+amt.toFixed(2)}, ${imgBase || '3'}, ${nowFormatted()})
    `;
  }
}

// ===== SHARED WORLD CRASH ENGINE ON SERVER =====
function mulberry32(a) {
  return function () {
    let t = a += 0x6D2B79F5;
    t = Math.imul(t ^ t >>> 15, t | 1);
    t ^= t + Math.imul(t ^ t >>> 7, t | 61);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

const WAIT_MS = 4000;
const CRASH_PAUSE_MS = 2500;
const ROUND_SPAN_MS = 14000;
const GROWTH_PER_SEC = 0.95;
const GLOBAL_WORLD_EPOCH = 1765350000000;

function computeRoundSpec(roundNum) {
  const rng = mulberry32(roundNum * 2654435761 + 1048291);
  const r1 = rng();
  let crashPoint;
  if (r1 < 0.04) {
    crashPoint = 1.00;
  } else if (r1 < 0.88) {
    crashPoint = +(1.15 + ((r1 - 0.04) / 0.84) * 3.85).toFixed(2);
  } else {
    crashPoint = +(5.01 + ((r1 - 0.88) / 0.12) * 3.49).toFixed(2);
  }

  const maxFlyMs = ROUND_SPAN_MS - WAIT_MS - CRASH_PAUSE_MS;
  const flyMs = crashPoint <= 1.01
    ? 350
    : Math.min(maxFlyMs, Math.max(400, Math.round(((crashPoint - 1.0) / GROWTH_PER_SEC) * 1000)));

  const names = ['299*...', '191*...', '234*...', '319*...', '656*...', '674*...'];
  const amts = [50, 100, 200, 350, 500, 1000, 1750];
  const bots = names.map(nm => {
    const amt = amts[Math.floor(rng() * amts.length)];
    const tgt = +(1.2 + rng() * 3.2).toFixed(2);
    const canCash = tgt <= crashPoint;
    const cashTimeMs = canCash ? Math.round(((tgt - 1.0) / GROWTH_PER_SEC) * 1000) : Infinity;
    return { name: nm, amount: amt, target: tgt, canCash, cashTimeMs, win: +(amt * tgt).toFixed(1) };
  });

  return { roundNum, crashPoint, flyMs, bots };
}

function getWorldCrashState(nowMs = Date.now()) {
  const diffMs = Math.max(0, nowMs - GLOBAL_WORLD_EPOCH);
  const rNum = Math.floor(diffMs / ROUND_SPAN_MS) + 1;
  const elapsedInRound = diffMs % ROUND_SPAN_MS;
  const spec = computeRoundSpec(rNum);

  let phase = 'waiting';
  let mult = 1.0;
  let waitLeftMs = 0;
  let flyElapsedMs = 0;

  if (elapsedInRound < WAIT_MS) {
    phase = 'waiting';
    mult = 1.0;
    waitLeftMs = WAIT_MS - elapsedInRound;
  } else if (elapsedInRound < WAIT_MS + spec.flyMs) {
    phase = 'flying';
    flyElapsedMs = elapsedInRound - WAIT_MS;
    mult = Math.min(spec.crashPoint, Math.max(1.0, +(1.0 + GROWTH_PER_SEC * (flyElapsedMs / 1000)).toFixed(2)));
  } else {
    phase = 'crashed';
    mult = spec.crashPoint;
    flyElapsedMs = spec.flyMs;
  }

  const history = [];
  for (let i = 1; i <= 14; i++) {
    const prevR = rNum - i;
    if (prevR >= 1) history.push(computeRoundSpec(prevR).crashPoint);
  }

  return {
    serverTime: nowMs,
    roundNum: rNum,
    phase,
    mult,
    crashPoint: spec.crashPoint,
    waitLeftMs,
    flyElapsedMs,
    flyMs: spec.flyMs,
    bots: spec.bots,
    history
  };
}

// ===== AUTH & PROFILE ROUTES =====
app.post('/api/auth', async (req, res) => {
  try {
    if (!sql) return res.status(503).json({ ok: false, error: 'База данных Neon не настроена' });
    const { mode, username, password } = req.body || {};
    const cleanUser = String(username || '').trim();
    const cleanPass = String(password || '').trim();
    if (cleanUser.length < 2 || cleanPass.length < 4) {
      return res.status(400).json({ ok: false, error: 'Укажите логин (от 2 символов) и пароль (от 4 символов)' });
    }
    const pHash = hashPassword(cleanPass);
    const found = await sql`SELECT * FROM users WHERE LOWER(username) = LOWER(${cleanUser}) LIMIT 1`;
    let user = found[0];

    if (mode === 'register') {
      if (user) return res.status(409).json({ ok: false, error: 'Такой логин уже занят' });
      const created = await sql`
        INSERT INTO users (username, password_hash, created_at)
        VALUES (${cleanUser}, ${pHash}, ${nowFormatted()})
        RETURNING *
      `;
      user = created[0];
    } else {
      if (!user) {
        const created = await sql`
          INSERT INTO users (username, password_hash, created_at)
          VALUES (${cleanUser}, ${pHash}, ${nowFormatted()})
          RETURNING *
        `;
        user = created[0];
      } else if (user.password_hash !== pHash) {
        return res.status(401).json({ ok: false, error: 'Неверный пароль' });
      }
    }

    if (Number(user.is_banned || 0) === 1) {
      return res.status(403).json({ ok: false, error: 'Аккаунт заблокирован' });
    }

    res.json({ ok: true, message: 'Аккаунт успешно активирован', user: formatUserPayload(user) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ ok: false, error: 'Ошибка сервера при авторизации' });
  }
});

app.get('/api/user/:id', async (req, res) => {
  try {
    if (!sql) return res.status(503).json({ ok: false, error: 'База данных Neon не настроена' });
    const rows = await sql`SELECT * FROM users WHERE id = ${Number(req.params.id)} LIMIT 1`;
    if (!rows[0]) return res.status(404).json({ ok: false, error: 'Пользователь не найден' });
    const u = rows[0];
    const payments = await sql`
      SELECT id, method, amount, status, details, created_at
      FROM transactions_log
      WHERE user_id = ${u.id} AND type = 'deposit'
      ORDER BY id DESC LIMIT 25
    `;
    const withdrawals = await sql`
      SELECT id, method, amount, status, details, created_at
      FROM transactions_log
      WHERE user_id = ${u.id} AND type = 'withdraw'
      ORDER BY id DESC LIMIT 25
    `;
    const bets = await sql`
      SELECT id, game_name, bet_amount, coeff, win_amount, is_win, created_at
      FROM bets_log
      WHERE user_id = ${u.id}
      ORDER BY id DESC LIMIT 30
    `;
    res.json({ ok: true, user: formatUserPayload(u), payments, withdrawals, bets });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка получения профиля' });
  }
});

app.post('/api/profile/update', async (req, res) => {
  try {
    if (!sql) return res.status(503).json({ ok: false, error: 'База данных Neon не настроена' });
    const { userId, nickname } = req.body || {};
    const cleanNick = String(nickname || '').trim();
    if (!userId || cleanNick.length < 2) {
      return res.status(400).json({ ok: false, error: 'Никнейм должен быть от 2 символов' });
    }
    const rows = await sql`
      UPDATE users SET username = ${cleanNick}
      WHERE id = ${Number(userId)}
      RETURNING *
    `;
    if (!rows[0]) return res.status(404).json({ ok: false, error: 'Игрок не найден' });
    res.json({ ok: true, user: formatUserPayload(rows[0]) });
  } catch (err) {
    res.status(409).json({ ok: false, error: 'Этот никнейм уже занят' });
  }
});

// ===== PROMO, TOURNAMENTS & CASHBACK =====
app.post('/api/promo/redeem', async (req, res) => {
  try {
    if (!sql) return res.status(503).json({ ok: false, error: 'База данных Neon не настроена' });
    const { userId, code } = req.body || {};
    const cleanCode = String(code || '').trim().toUpperCase();
    if (!userId || !cleanCode) return res.status(400).json({ ok: false, error: 'Введите промокод' });

    const rows = await sql`SELECT * FROM users WHERE id = ${Number(userId)} LIMIT 1`;
    const u = rows[0];
    if (!u) return res.status(404).json({ ok: false, error: 'Игрок не найден' });

    const used = parseJsonArr(u.used_promos);
    if (used.includes(cleanCode)) {
      return res.status(400).json({ ok: false, error: 'Этот промокод уже активирован' });
    }

    if (!['ONEX', 'DARK', 'START'].includes(cleanCode)) {
      return res.status(404).json({ ok: false, error: 'Промокод не найден (доступен: ONEX)' });
    }

    used.push(cleanCode);
    const updatedRows = await sql`
      UPDATE users
      SET bonus_balance = bonus_balance + 25,
          spins = spins + 1,
          used_promos = ${JSON.stringify(used)}
      WHERE id = ${Number(userId)}
      RETURNING *
    `;
    res.json({ ok: true, bonusAdded: 25, spinsAdded: 1, user: formatUserPayload(updatedRows[0]) });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка активации промокода' });
  }
});

app.post('/api/tournaments/join', async (req, res) => {
  try {
    if (!sql) return res.status(503).json({ ok: false, error: 'База данных Neon не настроена' });
    const { userId, tournamentId } = req.body || {};
    const rows = await sql`SELECT * FROM users WHERE id = ${Number(userId)} LIMIT 1`;
    const u = rows[0];
    if (!u) return res.status(404).json({ ok: false, error: 'Игрок не найден' });

    const joined = parseJsonArr(u.joined_tournaments);
    if (!joined.includes(tournamentId)) joined.push(tournamentId);

    const updatedRows = await sql`
      UPDATE users
      SET joined_tournaments = ${JSON.stringify(joined)}
      WHERE id = ${Number(userId)}
      RETURNING *
    `;
    res.json({ ok: true, user: formatUserPayload(updatedRows[0]) });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка записи в турнир' });
  }
});

app.post('/api/cashback/claim', async (req, res) => {
  try {
    if (!sql) return res.status(503).json({ ok: false, error: 'База данных Neon не настроена' });
    const { userId, dateKey } = req.body || {};
    const rows = await sql`SELECT * FROM users WHERE id = ${Number(userId)} LIMIT 1`;
    const u = rows[0];
    if (!u) return res.status(404).json({ ok: false, error: 'Игрок не найден' });

    if (new Date().getDay() !== 1) {
      return res.status(400).json({ ok: false, error: 'Забрать кэшбэк можно только в понедельник' });
    }
    if (String(u.last_cashback_date || '') === String(dateKey || '')) {
      return res.status(400).json({ ok: false, error: 'Кэшбэк за этот понедельник уже получен' });
    }

    const cbAmount = 35;
    const updatedRows = await sql`
      UPDATE users
      SET bonus_balance = bonus_balance + ${cbAmount},
          last_cashback_date = ${String(dateKey || '')}
      WHERE id = ${Number(userId)}
      RETURNING *
    `;
    res.json({ ok: true, amount: cbAmount, user: formatUserPayload(updatedRows[0]) });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка начисления кэшбэка' });
  }
});

// ===== SUPPORT CHAT =====
app.post('/api/support/message', async (req, res) => {
  try {
    if (!sql) return res.json({ ok: true });
    const { userId, username, sender, message } = req.body || {};
    if (!message || !String(message).trim()) return res.status(400).json({ ok: false });
    await sql`
      INSERT INTO support_messages (user_id, username, sender, message, created_at)
      VALUES (${userId ? Number(userId) : null}, ${String(username || 'Гость')}, ${String(sender || 'user')}, ${String(message).trim()}, ${nowFormatted()})
    `;
    res.json({ ok: true });
  } catch (err) {
    res.json({ ok: true });
  }
});

// ===== BIG WINS LIVE FEED =====
app.get('/api/big-wins', async (req, res) => {
  try {
    if (!sql) return res.json({ ok: true, wins: [] });
    const rows = await sql`SELECT id, masked_user, game_name, amount, img_base, created_at FROM big_wins ORDER BY id DESC LIMIT 12`;
    res.json({ ok: true, wins: rows });
  } catch (err) {
    res.json({ ok: true, wins: [] });
  }
});

// ===== DEPOSIT & WITHDRAW REQUESTS =====
app.post('/api/deposit-request', async (req, res) => {
  try {
    if (!sql) return res.status(503).json({ ok: false, error: 'База данных Neon не настроена' });
    const { userId, method, amount, bonusRub, bonusId, orderId } = req.body || {};
    const amt = Number(amount || 0);
    if (!userId || amt < 50) return res.status(400).json({ ok: false, error: 'Некорректная сумма пополнения' });
    const rows = await sql`SELECT * FROM users WHERE id = ${Number(userId)} LIMIT 1`;
    const u = rows[0];
    if (!u) return res.status(404).json({ ok: false, error: 'Игрок не найден' });

    const usedBonuses = parseJsonArr(u.used_bonuses);
    if (bonusId && !usedBonuses.includes(bonusId)) {
      usedBonuses.push(bonusId);
      await sql`UPDATE users SET used_bonuses = ${JSON.stringify(usedBonuses)} WHERE id = ${Number(userId)}`;
    }

    await sql`
      INSERT INTO transactions_log (user_id, username, type, method, amount, status, details, created_at)
      VALUES (${u.id}, ${u.username}, 'deposit', ${String(method || 'T-Pay')}, ${amt}, 'pending', ${JSON.stringify({ orderId: orderId || String(Date.now()), bonusRub: Number(bonusRub || 0) })}, ${nowFormatted()})
    `;
    res.json({ ok: true, message: 'Заявка на пополнение отправлена на проверку' });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка создания заявки' });
  }
});

app.post('/api/withdraw-request', async (req, res) => {
  try {
    if (!sql) return res.status(503).json({ ok: false, error: 'База данных Neon не настроена' });
    const { userId, method, amount, wallet } = req.body || {};
    const amt = Number(amount || 0);
    const isCrypto = String(method || '').toLowerCase().includes('крипт') || String(method || '').toLowerCase().includes('usdt') || String(method || '').toLowerCase().includes('ton');
    if (!userId || !wallet) {
      return res.status(400).json({ ok: false, error: 'Укажите реквизиты для вывода' });
    }
    if (isCrypto) {
      if (amt < 2 || amt > 1000) {
        return res.status(400).json({ ok: false, error: 'Вывод на крипту от 2$ до 1000$' });
      }
    } else {
      if (amt < 2000 || amt > 20000) {
        return res.status(400).json({ ok: false, error: 'Вывод на банк от 2 000 ₽ до 20 000 ₽' });
      }
    }
    const spent = await spendUserBalance(userId, amt);
    if (!spent.ok) return res.status(400).json({ ok: false, error: spent.error });

    await sql`
      INSERT INTO transactions_log (user_id, username, type, method, amount, status, details, created_at)
      VALUES (${spent.user.id}, ${spent.user.username}, 'withdraw', ${String(method || 'T-Pay')}, ${amt}, 'pending', ${String(wallet)}, ${nowFormatted()})
    `;

    res.json({ ok: true, user: formatUserPayload(spent.user) });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка создания заявки на вывод' });
  }
});

// ===== CRASH WORLD STATE & BET/CASHOUT =====
app.get('/api/crash/state', (req, res) => {
  res.json({ ok: true, crash: getWorldCrashState(Date.now()) });
});

app.post('/api/crash/bet', async (req, res) => {
  try {
    if (!sql) return res.status(503).json({ ok: false, error: 'База данных Neon не настроена' });
    const { userId, amount, roundNum } = req.body || {};
    const amt = Number(amount || 0);
    const st = getWorldCrashState(Date.now());
    if (st.phase !== 'waiting' || Number(roundNum) !== st.roundNum) {
      return res.status(400).json({ ok: false, error: 'Приём ставок на этот раунд закрыт' });
    }
    if (amt < 10 || amt > 100000) {
      return res.status(400).json({ ok: false, error: 'Ставка от 10 ₽ до 100 000 ₽' });
    }
    const spent = await spendUserBalance(userId, amt);
    if (!spent.ok) return res.status(400).json({ ok: false, error: spent.error });

    const xpGain = Math.max(10, Math.round(amt / 2));
    const updatedRows = await sql`
      UPDATE users
      SET xp = xp + ${xpGain}, games_played = games_played + 1
      WHERE id = ${Number(userId)}
      RETURNING *
    `;
    await sql`
      INSERT INTO bets_log (user_id, username, game_name, bet_amount, coeff, win_amount, is_win, created_at)
      VALUES (${spent.user.id}, ${spent.user.username}, 'Бездна (Краш)', ${amt}, 0, 0, 0, ${nowFormatted()})
    `;
    res.json({ ok: true, roundNum: st.roundNum, user: formatUserPayload(updatedRows[0]) });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка ставки в Краше' });
  }
});

app.post('/api/crash/cashout', async (req, res) => {
  try {
    if (!sql) return res.status(503).json({ ok: false, error: 'База данных Neon не настроена' });
    const { userId, amount, roundNum } = req.body || {};
    const amt = Number(amount || 0);
    const st = getWorldCrashState(Date.now());
    if (st.phase !== 'flying' || Number(roundNum) !== st.roundNum) {
      return res.status(400).json({ ok: false, error: 'Забор недоступен в этой фазе раунда' });
    }
    const rows = await sql`SELECT * FROM users WHERE id = ${Number(userId)} LIMIT 1`;
    const u = rows[0];
    if (!u || Number(u.is_banned || 0) === 1) return res.status(403).json({ ok: false, error: 'Аккаунт недоступен' });

    const win = +(amt * st.mult).toFixed(2);
    const updatedRows = await sql`
      UPDATE users
      SET real_balance = real_balance + ${win}, total_won = total_won + ${win}
      WHERE id = ${Number(userId)}
      RETURNING *
    `;
    await sql`
      INSERT INTO bets_log (user_id, username, game_name, bet_amount, coeff, win_amount, is_win, created_at)
      VALUES (${u.id}, ${u.username}, 'Бездна (Краш)', ${amt}, ${st.mult}, ${win}, 1, ${nowFormatted()})
    `;
    await recordRecentWin(u.username, 'Бездна (Краш)', win, '3');
    res.json({ ok: true, win, coeff: st.mult, user: formatUserPayload(updatedRows[0]) });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка вывода из Краша' });
  }
});

// ===== MINER / GRIMOIRE START & CASHOUT =====
app.post('/api/miner/start', async (req, res) => {
  try {
    if (!sql) return res.status(503).json({ ok: false, error: 'База данных Neon не настроена' });
    const { userId, amount, trapsCount } = req.body || {};
    const amt = Number(amount || 0);
    const traps = Math.max(2, Math.min(12, parseInt(trapsCount || 3, 10)));
    if (amt < 10 || amt > 100000) {
      return res.status(400).json({ ok: false, error: 'Ставка от 10 ₽ до 100 000 ₽' });
    }
    const spent = await spendUserBalance(userId, amt);
    if (!spent.ok) return res.status(400).json({ ok: false, error: spent.error });

    const xpGain = Math.max(10, Math.round(amt / 2));
    const updatedRows = await sql`
      UPDATE users
      SET xp = xp + ${xpGain}, games_played = games_played + 1
      WHERE id = ${Number(userId)}
      RETURNING *
    `;
    res.json({ ok: true, trapsCount: traps, user: formatUserPayload(updatedRows[0]) });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка старта Гримуара' });
  }
});

app.post('/api/miner/cashout', async (req, res) => {
  try {
    if (!sql) return res.status(503).json({ ok: false, error: 'База данных Neon не настроена' });
    const { userId, betAmount, mult } = req.body || {};
    const bet = Number(betAmount || 0);
    const coeff = Number(mult || 1);
    if (!userId || bet <= 0 || coeff < 1) {
      return res.status(400).json({ ok: false, error: 'Некорректные данные вывода из Гримуара' });
    }
    const rows = await sql`SELECT * FROM users WHERE id = ${Number(userId)} LIMIT 1`;
    const u = rows[0];
    if (!u || Number(u.is_banned || 0) === 1) return res.status(403).json({ ok: false, error: 'Аккаунт недоступен' });

    const win = +(bet * coeff).toFixed(2);
    const updatedRows = await sql`
      UPDATE users
      SET real_balance = real_balance + ${win}, total_won = total_won + ${win}
      WHERE id = ${Number(userId)}
      RETURNING *
    `;
    await sql`
      INSERT INTO bets_log (user_id, username, game_name, bet_amount, coeff, win_amount, is_win, created_at)
      VALUES (${u.id}, ${u.username}, 'Гримуар', ${bet}, ${coeff}, ${win}, 1, ${nowFormatted()})
    `;
    await recordRecentWin(u.username, 'Гримуар', win, '5');
    res.json({ ok: true, win, coeff, user: formatUserPayload(updatedRows[0]) });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка вывода из Гримуара' });
  }
});

app.post('/api/miner/loss', async (req, res) => {
  try {
    if (!sql) return res.json({ ok: true });
    const { userId, betAmount } = req.body || {};
    if (!userId) return res.json({ ok: true });
    const rows = await sql`SELECT * FROM users WHERE id = ${Number(userId)} LIMIT 1`;
    const u = rows[0];
    if (u) {
      await sql`
        INSERT INTO bets_log (user_id, username, game_name, bet_amount, coeff, win_amount, is_win, created_at)
        VALUES (${u.id}, ${u.username}, 'Гримуар', ${Number(betAmount || 0)}, 0, 0, 0, ${nowFormatted()})
      `;
    }
    res.json({ ok: true });
  } catch (err) {
    res.json({ ok: true });
  }
});

// ===== RUNES CRAFT & RITUAL =====
app.post('/api/runes/craft', async (req, res) => {
  try {
    if (!sql) return res.status(503).json({ ok: false, error: 'База данных Neon не настроена' });
    const { userId } = req.body || {};
    const rows = await sql`SELECT * FROM users WHERE id = ${Number(userId)} LIMIT 1`;
    const u = rows[0];
    if (!u) return res.status(404).json({ ok: false, error: 'Игрок не найден' });
    if (Number(u.spins || 0) <= 0) {
      return res.status(400).json({ ok: false, error: 'Нет осколков для крафта (0)' });
    }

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
      WHERE id = ${Number(userId)}
      RETURNING *
    `;
    res.json({ ok: true, key, isDupe: wasCollected, user: formatUserPayload(updatedRows[0]) });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка крафта руны' });
  }
});

app.post('/api/runes/ritual', async (req, res) => {
  try {
    if (!sql) return res.status(503).json({ ok: false, error: 'База данных Neon не настроена' });
    const { userId } = req.body || {};
    const rows = await sql`SELECT * FROM users WHERE id = ${Number(userId)} LIMIT 1`;
    const u = rows[0];
    if (!u) return res.status(404).json({ ok: false, error: 'Игрок не найден' });
    if (u.rune_fire < 1 || u.rune_shadow < 1 || u.rune_blood < 1 || u.rune_abyss < 1) {
      return res.status(400).json({ ok: false, error: 'Нужны все 4 руны для Ритуала' });
    }

    const reward = 50;
    const updatedRows = await sql`
      UPDATE users
      SET rune_fire = rune_fire - 1,
          rune_shadow = rune_shadow - 1,
          rune_blood = rune_blood - 1,
          rune_abyss = rune_abyss - 1,
          real_balance = real_balance + ${reward},
          total_won = total_won + ${reward}
      WHERE id = ${Number(userId)}
      RETURNING *
    `;

    await recordRecentWin(u.username, 'Алтарь Рун', reward, '4');
    res.json({ ok: true, reward, user: formatUserPayload(updatedRows[0]) });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка проведения Ритуала' });
  }
});

// ===== ADMIN PANEL API =====
function requireAdmin(req, res, next) {
  const token = req.headers['x-admin-token'] || req.query.token || (req.body && req.body.adminToken);
  if (token !== ADMIN_SECRET) {
    return res.status(401).json({ ok: false, error: 'Неверный ключ администратора' });
  }
  next();
}

app.get('/api/admin/overview', requireAdmin, async (req, res) => {
  try {
    if (!sql) return res.status(503).json({ ok: false, error: 'База данных Neon не настроена' });
    const uRows = await sql`SELECT * FROM users ORDER BY id DESC LIMIT 100`;
    const tx = await sql`SELECT * FROM transactions_log ORDER BY id DESC LIMIT 100`;
    const bets = await sql`SELECT * FROM bets_log ORDER BY id DESC LIMIT 100`;
    const bigWins = await sql`SELECT * FROM big_wins ORDER BY id DESC LIMIT 30`;
    const support = await sql`SELECT * FROM support_messages ORDER BY id DESC LIMIT 50`;
    res.json({ ok: true, users: uRows.map(formatUserPayload), transactions: tx, bets, bigWins, support });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка загрузки админки' });
  }
});

app.post('/api/admin/balance', requireAdmin, async (req, res) => {
  try {
    if (!sql) return res.status(503).json({ ok: false, error: 'База данных Neon не настроена' });
    const { userId, realDelta, bonusDelta, spinsDelta } = req.body || {};
    const rows = await sql`SELECT * FROM users WHERE id = ${Number(userId)} LIMIT 1`;
    const u = rows[0];
    if (!u) return res.status(404).json({ ok: false, error: 'Игрок не найден' });

    const nextReal = Math.max(0, +(Number(u.real_balance) + Number(realDelta || 0)).toFixed(2));
    const nextBonus = Math.max(0, +(Number(u.bonus_balance) + Number(bonusDelta || 0)).toFixed(2));
    const nextSpins = Math.max(0, Number(u.spins || 0) + parseInt(spinsDelta || 0, 10));

    const updatedRows = await sql`
      UPDATE users
      SET real_balance = ${nextReal}, bonus_balance = ${nextBonus}, spins = ${nextSpins}
      WHERE id = ${Number(userId)}
      RETURNING *
    `;
    res.json({ ok: true, user: formatUserPayload(updatedRows[0]) });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка обновления баланса' });
  }
});

app.post('/api/admin/tx-status', requireAdmin, async (req, res) => {
  try {
    if (!sql) return res.status(503).json({ ok: false, error: 'База данных Neon не настроена' });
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
        await sql`
          UPDATE users
          SET real_balance = real_balance + ${Number(tx.amount)},
              bonus_balance = bonus_balance + ${bonusRub},
              spins = spins + ${addSpins}
          WHERE id = ${Number(tx.user_id)}
        `;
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
    if (!sql) return res.status(503).json({ ok: false, error: 'База данных Neon не настроена' });
    const { userId, isBanned } = req.body || {};
    await sql`UPDATE users SET is_banned = ${isBanned ? 1 : 0} WHERE id = ${Number(userId)}`;
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка блокировки' });
  }
});

app.post('/api/admin/big-win', requireAdmin, async (req, res) => {
  try {
    if (!sql) return res.status(503).json({ ok: false, error: 'База данных Neon не настроена' });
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

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

const PORT = process.env.PORT || 3000;
initDb()
  .then(() => {
    app.listen(PORT, () => console.log('ONEX Full Server (Neon) running on port ' + PORT));
  })
  .catch(err => {
    console.error('Failed to init Neon DB:', err);
    app.listen(PORT, () => console.log('ONEX Server running (DB init warning) on port ' + PORT));
  });
