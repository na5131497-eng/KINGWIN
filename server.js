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
      rule TEXT NOT NULL DEFAULT 'Набирай очки за выигрыши и забирай призовые места!',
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

  // Real player wins only — no fake seed wins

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

function maskUsername(name) {
  const s = String(name || 'Player');
  if (s.length <= 3) return s + '****';
  return s.slice(0, 3) + '****';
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

async function recordWinToFeed(username, gameName, winAmount, imgBase) {
  const amt = Number(winAmount || 0);
  if (amt > 0 && sql) {
    await sql`
      INSERT INTO big_wins (masked_user, game_name, amount, img_base, created_at)
      VALUES (${maskUsername(username)}, ${gameName}, ${+amt.toFixed(2)}, ${imgBase || '3'}, ${nowFormatted()})
    `;
  }
}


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

// ===== AUTH & PROFILE =====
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

    res.json({ ok: true, user: formatUserPayload(user) });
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
    res.json({ ok: true, user: formatUserPayload(u), payments, withdrawals, bets, serverMsk: { isMonday: isMondayMsk(), dateKey: getMskDateKey() } });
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
    const rows = await sql`UPDATE users SET username = ${cleanNick} WHERE id = ${Number(userId)} RETURNING *`;
    if (!rows[0]) return res.status(404).json({ ok: false, error: 'Игрок не найден' });
    res.json({ ok: true, user: formatUserPayload(rows[0]) });
  } catch (err) {
    res.status(409).json({ ok: false, error: 'Этот никнейм уже занят' });
  }
});

// ===== PROMOCODES (FROM ADMIN PANEL, WORKS IN BONUSES & DEPOSIT) =====
app.post('/api/promo/redeem', async (req, res) => {
  try {
    if (!sql) return res.status(503).json({ ok: false, error: 'База данных Neon не настроена' });
    const { userId, code } = req.body || {};
    const cleanCode = String(code || '').trim().toUpperCase();
    if (!userId || !cleanCode) return res.status(400).json({ ok: false, error: 'Введите промокод' });

    const uRows = await sql`SELECT * FROM users WHERE id = ${Number(userId)} LIMIT 1`;
    const u = uRows[0];
    if (!u) return res.status(404).json({ ok: false, error: 'Игрок не найден' });

    const used = parseJsonArr(u.used_promos);
    if (used.includes(cleanCode)) {
      return res.status(400).json({ ok: false, error: 'Вы уже активировали этот промокод' });
    }

    const pRows = await sql`SELECT * FROM promocodes WHERE UPPER(code) = ${cleanCode} AND active = 1 LIMIT 1`;
    const promo = pRows[0];
    if (!promo) return res.status(404).json({ ok: false, error: 'Промокод не найден или отключён' });
    if (Number(promo.max_uses) > 0 && Number(promo.used_count) >= Number(promo.max_uses)) {
      return res.status(400).json({ ok: false, error: 'Лимит активаций промокода исчерпан' });
    }

    const val = Number(promo.value || 0);
    if (promo.type === 'deposit_pct') {
      return res.json({
        ok: true,
        isDepositPromo: true,
        code: cleanCode,
        percent: val,
        message: `Промокод ${cleanCode} даёт +${val}% к депозиту!`
      });
    }

    used.push(cleanCode);
    const bonusAdd = promo.type === 'bonus_rub' ? val : 0;
    const spinsAdd = promo.type === 'spins' ? Math.round(val) : 0;

    await sql`UPDATE promocodes SET used_count = used_count + 1 WHERE id = ${promo.id}`;
    const updatedRows = await sql`
      UPDATE users
      SET bonus_balance = bonus_balance + ${bonusAdd},
          spins = spins + ${spinsAdd},
          used_promos = ${JSON.stringify(used)}
      WHERE id = ${Number(userId)}
      RETURNING *
    `;

    const msg = promo.type === 'spins'
      ? `Промокод ${cleanCode} активирован: +${spinsAdd} осколков рун!`
      : `Промокод ${cleanCode} активирован: +${bonusAdd} ₽ на бонусный счёт!`;

    res.json({ ok: true, bonusAdded: bonusAdd, spinsAdded: spinsAdd, message: msg, user: formatUserPayload(updatedRows[0]) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ ok: false, error: 'Ошибка активации промокода' });
  }
});

// ===== TOURNAMENTS (PUBLIC + JOIN) =====
app.get('/api/tournaments', async (req, res) => {
  try {
    if (!sql) return res.json({ ok: true, tournaments: [] });
    const rows = await sql`SELECT * FROM tournaments ORDER BY CASE WHEN status = 'active' THEN 0 ELSE 1 END, id DESC LIMIT 30`;
    const enriched = [];
    for (const t of rows) {
      const lb = await sql`
        SELECT username, SUM(win_amount)::numeric(12,2) AS total_score
        FROM bets_log
        WHERE is_win = 1 AND game_name = ${t.game_name}
        GROUP BY username
        ORDER BY total_score DESC
        LIMIT 10
      `;
      const cntRows = await sql`
        SELECT COUNT(DISTINCT username)::int AS cnt
        FROM bets_log
        WHERE game_name = ${t.game_name}
      `;
      enriched.push(Object.assign({}, t, {
        real_players: cntRows[0] ? Number(cntRows[0].cnt || 0) : 0,
        leaders: lb.map(r => ({
          name: maskUsername(r.username),
          score: Number(r.total_score || 0).toFixed(1) + ' ₽'
        }))
      }));
    }
    res.json({ ok: true, tournaments: enriched });
  } catch (err) {
    res.json({ ok: true, tournaments: [] });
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
    const tid = String(tournamentId);
    if (!joined.includes(tid)) joined.push(tid);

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

// ===== CASHBACK (STRICTLY MONDAY 00:00 MSK) =====
app.post('/api/cashback/claim', async (req, res) => {
  try {
    if (!sql) return res.status(503).json({ ok: false, error: 'База данных Neon не настроена' });
    const { userId } = req.body || {};
    if (!isMondayMsk()) {
      return res.status(400).json({ ok: false, error: 'Забрать кэшбэк можно только в понедельник с 00:00 по МСК' });
    }
    const todayMsk = getMskDateKey();
    const rows = await sql`SELECT * FROM users WHERE id = ${Number(userId)} LIMIT 1`;
    const u = rows[0];
    if (!u) return res.status(404).json({ ok: false, error: 'Игрок не найден' });

    if (String(u.last_cashback_date || '') === todayMsk) {
      return res.status(400).json({ ok: false, error: 'Кэшбэк за этот понедельник уже получен' });
    }

    const cbAmount = 35 + Math.min(500, Math.round(Number(u.xp || 0) / 1000));
    const updatedRows = await sql`
      UPDATE users
      SET bonus_balance = bonus_balance + ${cbAmount},
          last_cashback_date = ${todayMsk}
      WHERE id = ${Number(userId)}
      RETURNING *
    `;
    res.json({ ok: true, amount: cbAmount, user: formatUserPayload(updatedRows[0]) });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка начисления кэшбэка' });
  }
});

// ===== SUPPORT & PARTNERSHIP CHAT =====
app.get('/api/support/messages/:userId', async (req, res) => {
  try {
    if (!sql) return res.json({ ok: true, messages: [] });
    const rows = await sql`
      SELECT id, user_id, username, sender, topic, message, created_at
      FROM support_messages
      WHERE user_id = ${Number(req.params.userId)}
      ORDER BY id ASC LIMIT 80
    `;
    res.json({ ok: true, messages: rows });
  } catch (err) {
    res.json({ ok: true, messages: [] });
  }
});

app.post('/api/support/message', async (req, res) => {
  try {
    if (!sql) return res.json({ ok: true });
    const { userId, username, sender, topic, message } = req.body || {};
    if (!message || !String(message).trim()) return res.status(400).json({ ok: false });
    const cleanMsg = String(message).trim();
    const detectedTopic = topic || (cleanMsg.toLowerCase().includes('партн') ? 'partner' : 'support');
    await sql`
      INSERT INTO support_messages (user_id, username, sender, topic, message, created_at)
      VALUES (${userId ? Number(userId) : null}, ${String(username || 'Гость')}, ${String(sender || 'user')}, ${detectedTopic}, ${cleanMsg}, ${nowFormatted()})
    `;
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

// ===== DEPOSIT (+100% STRICTLY 1 TIME PER ACCOUNT + DEPOSIT PROMOCODE) & WITHDRAW =====
app.post('/api/deposit-request', async (req, res) => {
  try {
    if (!sql) return res.status(503).json({ ok: false, error: 'База данных Neon не настроена' });
    const { userId, method, amount, bonusRub, bonusId, promoCode, orderId } = req.body || {};
    const amt = Number(amount || 0);
    if (!userId || amt < 50) return res.status(400).json({ ok: false, error: 'Минимальное пополнение — 50 ₽' });
    const rows = await sql`SELECT * FROM users WHERE id = ${Number(userId)} LIMIT 1`;
    const u = rows[0];
    if (!u) return res.status(404).json({ ok: false, error: 'Игрок не найден' });

    const usedBonuses = parseJsonArr(u.used_bonuses);
    let finalBonusRub = Number(bonusRub || 0);
    let appliedBonusId = bonusId || null;

    if (appliedBonusId) {
      if (usedBonuses.includes(appliedBonusId)) {
        finalBonusRub = 0;
        appliedBonusId = null;
      } else {
        usedBonuses.push(appliedBonusId);
        await sql`UPDATE users SET used_bonuses = ${JSON.stringify(usedBonuses)} WHERE id = ${Number(userId)}`;
      }
    }

    // Apply deposit_pct promocode if provided
    let promoNote = '';
    if (promoCode) {
      const cleanCode = String(promoCode).trim().toUpperCase();
      const usedPromos = parseJsonArr(u.used_promos);
      if (!usedPromos.includes(cleanCode)) {
        const pRows = await sql`SELECT * FROM promocodes WHERE UPPER(code) = ${cleanCode} AND active = 1 LIMIT 1`;
        const promo = pRows[0];
        if (promo && promo.type === 'deposit_pct' && (Number(promo.max_uses) === 0 || Number(promo.used_count) < Number(promo.max_uses))) {
          const pctBonus = Math.round(amt * Number(promo.value) / 100);
          finalBonusRub += pctBonus;
          usedPromos.push(cleanCode);
          promoNote = cleanCode;
          await sql`UPDATE promocodes SET used_count = used_count + 1 WHERE id = ${promo.id}`;
          await sql`UPDATE users SET used_promos = ${JSON.stringify(usedPromos)} WHERE id = ${Number(userId)}`;
        }
      }
    }

    await sql`
      INSERT INTO transactions_log (user_id, username, type, method, amount, status, details, created_at)
      VALUES (${u.id}, ${u.username}, 'deposit', ${String(method || 'T-Pay')}, ${amt}, 'pending', ${JSON.stringify({ orderId: orderId || String(Date.now()), bonusRub: finalBonusRub, promo: promoNote })}, ${nowFormatted()})
    `;
    res.json({ ok: true, message: 'Заявка на пополнение отправлена на проверку' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ ok: false, error: 'Ошибка создания заявки' });
  }
});

app.post('/api/withdraw-request', async (req, res) => {
  try {
    if (!sql) return res.status(503).json({ ok: false, error: 'База данных Neon не настроена' });
    const { userId, method, amount, wallet } = req.body || {};
    const amt = Number(amount || 0);
    const mStr = String(method || 'T-Pay');
    const isCrypto = mStr.toLowerCase().includes('крипт') || mStr.toLowerCase().includes('usdt') || mStr.toLowerCase().includes('ton');
    if (!userId || !wallet) {
      return res.status(400).json({ ok: false, error: 'Укажите реквизиты для вывода' });
    }
    if (isCrypto) {
      if (amt < 2 || amt > 1000) return res.status(400).json({ ok: false, error: 'Вывод на крипту: от 2$ до 1000$' });
    } else {
      if (amt < 2000 || amt > 20000) return res.status(400).json({ ok: false, error: 'Вывод на банк: от 2 000 ₽ до 20 000 ₽' });
    }
    const spent = await spendUserBalance(userId, amt);
    if (!spent.ok) return res.status(400).json({ ok: false, error: spent.error });

    await sql`
      INSERT INTO transactions_log (user_id, username, type, method, amount, status, details, created_at)
      VALUES (${spent.user.id}, ${spent.user.username}, 'withdraw', ${mStr}, ${amt}, 'pending', ${String(wallet)}, ${nowFormatted()})
    `;

    res.json({ ok: true, user: formatUserPayload(spent.user) });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка создания заявки на вывод' });
  }
});

// ===== DEDICATED CRASH ENDPOINTS (LOGS AS 'Бездна (Краш)') =====
app.post('/api/crash/start', async (req, res) => {
  try {
    if (!sql) return res.status(503).json({ ok: false, error: 'База данных Neon не настроена' });
    const { userId, amount } = req.body || {};
    const amt = Number(amount || 0);
    if (amt < 10 || amt > 100000) return res.status(400).json({ ok: false, error: 'Ставка от 10 ₽ до 100 000 ₽' });
    const spent = await spendUserBalance(userId, amt);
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
        // Newcomer sometimes gets a nice early hit, sometimes loses
        crashPoint = Math.min(maxAllowedMult, +(1.8 + Math.random() * 2.8).toFixed(2));
      } else {
        const scaled = Math.min(0.999, Math.max(0.001, u));
        const raw = 0.93 / (1 - scaled);
        crashPoint = Math.min(99.99, maxAllowedMult, Math.max(1.01, Math.floor(raw * 100) / 100));
      }
    }

    const xpGain = Math.max(10, Math.round(amt / 2));
    const updatedRows = await sql`
      UPDATE users SET xp = xp + ${xpGain}, games_played = games_played + 1
      WHERE id = ${Number(userId)} RETURNING *
    `;
    res.json({ ok: true, crashPoint, user: formatUserPayload(updatedRows[0]) });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка ставки в Краше' });
  }
});

app.post('/api/crash/cashout', async (req, res) => {
  try {
    if (!sql) return res.status(503).json({ ok: false, error: 'База данных Neon не настроена' });
    const { userId, betAmount, mult } = req.body || {};
    const bet = Number(betAmount || 0);
    const coeff = Number(mult || 1);
    if (!userId || bet <= 0 || coeff < 1) return res.status(400).json({ ok: false, error: 'Некорректные данные вывода из Краша' });

    const rows = await sql`SELECT * FROM users WHERE id = ${Number(userId)} LIMIT 1`;
    const u = rows[0];
    if (!u || Number(u.is_banned || 0) === 1) return res.status(403).json({ ok: false, error: 'Аккаунт недоступен' });

    const win = +(bet * coeff).toFixed(2);
    const updatedRows = await sql`
      UPDATE users SET real_balance = real_balance + ${win}, total_won = total_won + ${win}
      WHERE id = ${Number(userId)} RETURNING *
    `;
    await sql`
      INSERT INTO bets_log (user_id, username, game_name, bet_amount, coeff, win_amount, is_win, created_at)
      VALUES (${u.id}, ${u.username}, 'Бездна (Краш)', ${bet}, ${coeff}, ${win}, 1, ${nowFormatted()})
    `;
    await adjustCashbox(-win);
    await recordWinToFeed(u.username, 'Бездна (Краш)', win, '3');
    res.json({ ok: true, win, coeff, user: formatUserPayload(updatedRows[0]) });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка вывода из Краша' });
  }
});

app.post('/api/crash/loss', async (req, res) => {
  try {
    if (!sql) return res.json({ ok: true });
    const { userId, betAmount } = req.body || {};
    if (!userId) return res.json({ ok: true });
    const rows = await sql`SELECT * FROM users WHERE id = ${Number(userId)} LIMIT 1`;
    const u = rows[0];
    if (u) {
      await sql`
        INSERT INTO bets_log (user_id, username, game_name, bet_amount, coeff, win_amount, is_win, created_at)
        VALUES (${u.id}, ${u.username}, 'Бездна (Краш)', ${Number(betAmount || 0)}, 0, 0, 0, ${nowFormatted()})
      `;
    }
    res.json({ ok: true });
  } catch (err) {
    res.json({ ok: true });
  }
});

// ===== MINER (ГРИМУАР) ENDPOINTS =====
app.post('/api/miner/start', async (req, res) => {
  try {
    if (!sql) return res.status(503).json({ ok: false, error: 'База данных Neon не настроена' });
    const { userId, amount } = req.body || {};
    const amt = Number(amount || 0);
    if (amt < 10 || amt > 100000) return res.status(400).json({ ok: false, error: 'Ставка от 10 ₽ до 100 000 ₽' });
    const spent = await spendUserBalance(userId, amt);
    if (!spent.ok) return res.status(400).json({ ok: false, error: spent.error });

    await adjustCashbox(amt);
    const xpGain = Math.max(10, Math.round(amt / 2));
    const updatedRows = await sql`
      UPDATE users SET xp = xp + ${xpGain}, games_played = games_played + 1
      WHERE id = ${Number(userId)} RETURNING *
    `;
    res.json({ ok: true, user: formatUserPayload(updatedRows[0]) });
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
    if (!userId || bet <= 0 || coeff < 1) return res.status(400).json({ ok: false, error: 'Некорректные данные вывода из Гримуара' });
    const rows = await sql`SELECT * FROM users WHERE id = ${Number(userId)} LIMIT 1`;
    const u = rows[0];
    if (!u || Number(u.is_banned || 0) === 1) return res.status(403).json({ ok: false, error: 'Аккаунт недоступен' });

    const win = +(bet * coeff).toFixed(2);
    const updatedRows = await sql`
      UPDATE users SET real_balance = real_balance + ${win}, total_won = total_won + ${win}
      WHERE id = ${Number(userId)} RETURNING *
    `;
    await sql`
      INSERT INTO bets_log (user_id, username, game_name, bet_amount, coeff, win_amount, is_win, created_at)
      VALUES (${u.id}, ${u.username}, 'Гримуар', ${bet}, ${coeff}, ${win}, 1, ${nowFormatted()})
    `;
    await adjustCashbox(-win);
    await recordWinToFeed(u.username, 'Гримуар', win, '5');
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

// ===== TOWER OF SHADOWS (БАШНЯ ТЕНЕЙ) ENDPOINTS =====
app.post('/api/tower/start', async (req, res) => {
  try {
    if (!sql) return res.status(503).json({ ok: false, error: 'База данных Neon не настроена' });
    const { userId, amount } = req.body || {};
    const amt = Number(amount || 0);
    if (amt < 10 || amt > 100000) return res.status(400).json({ ok: false, error: 'Ставка от 10 ₽ до 100 000 ₽' });
    const spent = await spendUserBalance(userId, amt);
    if (!spent.ok) return res.status(400).json({ ok: false, error: spent.error });

    await adjustCashbox(amt);
    const xpGain = Math.max(10, Math.round(amt / 2));
    const updatedRows = await sql`
      UPDATE users SET xp = xp + ${xpGain}, games_played = games_played + 1
      WHERE id = ${Number(userId)} RETURNING *
    `;
    res.json({ ok: true, user: formatUserPayload(updatedRows[0]) });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка старта Башни Теней' });
  }
});

app.post('/api/tower/cashout', async (req, res) => {
  try {
    if (!sql) return res.status(503).json({ ok: false, error: 'База данных Neon не настроена' });
    const { userId, betAmount, mult } = req.body || {};
    const bet = Number(betAmount || 0);
    const coeff = Number(mult || 1);
    if (!userId || bet <= 0 || coeff < 1) return res.status(400).json({ ok: false, error: 'Некорректные данные вывода из Башни' });
    const rows = await sql`SELECT * FROM users WHERE id = ${Number(userId)} LIMIT 1`;
    const u = rows[0];
    if (!u || Number(u.is_banned || 0) === 1) return res.status(403).json({ ok: false, error: 'Аккаунт недоступен' });

    const win = +(bet * coeff).toFixed(2);
    const updatedRows = await sql`
      UPDATE users SET real_balance = real_balance + ${win}, total_won = total_won + ${win}
      WHERE id = ${Number(userId)} RETURNING *
    `;
    await sql`
      INSERT INTO bets_log (user_id, username, game_name, bet_amount, coeff, win_amount, is_win, created_at)
      VALUES (${u.id}, ${u.username}, 'Башня Теней', ${bet}, ${coeff}, ${win}, 1, ${nowFormatted()})
    `;
    await adjustCashbox(-win);
    await recordWinToFeed(u.username, 'Башня Теней', win, '6');
    res.json({ ok: true, win, coeff, user: formatUserPayload(updatedRows[0]) });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка вывода из Башни' });
  }
});

app.post('/api/tower/loss', async (req, res) => {
  try {
    if (!sql) return res.json({ ok: true });
    const { userId, betAmount } = req.body || {};
    if (!userId) return res.json({ ok: true });
    const rows = await sql`SELECT * FROM users WHERE id = ${Number(userId)} LIMIT 1`;
    const u = rows[0];
    if (u) {
      await sql`
        INSERT INTO bets_log (user_id, username, game_name, bet_amount, coeff, win_amount, is_win, created_at)
        VALUES (${u.id}, ${u.username}, 'Башня Теней', ${Number(betAmount || 0)}, 0, 0, 0, ${nowFormatted()})
      `;
    }
    res.json({ ok: true });
  } catch (err) {
    res.json({ ok: true });
  }
});


app.post('/api/game/check-step', async (req, res) => {
  try {
    const { betAmount, nextMult } = req.body || {};
    const potentialWin = Number(betAmount || 0) * Number(nextMult || 1);
    const cashbox = await getCashboxBalance();
    const forceTrap = (cashbox - potentialWin) < CASHBOX_MIN_LIMIT;
    res.json({ ok: true, forceTrap });
  } catch (err) {
    res.json({ ok: true, forceTrap: false });
  }
});

// ===== RUNES FORGE =====
app.post('/api/runes/craft', async (req, res) => {
  try {
    if (!sql) return res.status(503).json({ ok: false, error: 'База данных Neon не настроена' });
    const { userId } = req.body || {};
    const rows = await sql`SELECT * FROM users WHERE id = ${Number(userId)} LIMIT 1`;
    const u = rows[0];
    if (!u) return res.status(404).json({ ok: false, error: 'Игрок не найден' });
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
      WHERE id = ${Number(userId)} RETURNING *
    `;
    res.json({ ok: true, key, isDupe: wasCollected, user: formatUserPayload(updatedRows[0]) });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка ковки руны' });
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
      SET rune_fire = rune_fire - 1, rune_shadow = rune_shadow - 1, rune_blood = rune_blood - 1, rune_abyss = rune_abyss - 1,
          real_balance = real_balance + ${reward}, total_won = total_won + ${reward}
      WHERE id = ${Number(userId)} RETURNING *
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
    res.json({ ok: true, cashboxBalance, onlineCount: pruneOnline(), users: uRows.map(formatUserPayload), transactions: tx, bets, bigWins, support, promos, tournaments });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка загрузки админки' });
  }
});

app.post('/api/admin/balance', requireAdmin, async (req, res) => {
  try {
    const { userId, realDelta, bonusDelta, spinsDelta } = req.body || {};
    const rows = await sql`SELECT * FROM users WHERE id = ${Number(userId)} LIMIT 1`;
    const u = rows[0];
    if (!u) return res.status(404).json({ ok: false, error: 'Игрок не найден' });
    const nextReal = Math.max(0, +(Number(u.real_balance) + Number(realDelta || 0)).toFixed(2));
    const nextBonus = Math.max(0, +(Number(u.bonus_balance) + Number(bonusDelta || 0)).toFixed(2));
    const nextSpins = Math.max(0, Number(u.spins || 0) + parseInt(spinsDelta || 0, 10));
    const updatedRows = await sql`
      UPDATE users SET real_balance = ${nextReal}, bonus_balance = ${nextBonus}, spins = ${nextSpins}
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

// Admin Support & Partner Reply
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

// Admin Promocodes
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

// Admin Tournaments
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
    await sql`UPDATE tournaments SET status = 'done' WHERE id = ${Number(id)}`;
    res.json({ ok: true });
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
    app.listen(PORT, () => console.log('ONEX Full Server v4 (Neon) running on port ' + PORT));
  })
  .catch(err => {
    console.error('Failed to init Neon DB:', err);
    app.listen(PORT, () => console.log('ONEX Server v4 running (DB init warning) on port ' + PORT));
  });
