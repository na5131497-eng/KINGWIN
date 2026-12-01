const http = require('http');
const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');

const PORT = process.env.PORT || 3000;
const ADMIN_PASS = process.env.ADMIN_PASS || '56UpahoS';

let DATABASE_URL = process.env.DATABASE_URL
  || 'postgresql://neondb_owner:npg_ClW25VuNgUSc@ep-delicate-sea-beqrez4i.c-9.us-east-2.aws.neon.tech/neondb?sslmode=require';
if (DATABASE_URL.includes('sslmode=require')) DATABASE_URL = DATABASE_URL.replace('sslmode=require', 'sslmode=verify-full');
if (!DATABASE_URL.includes('sslmode=')) DATABASE_URL += (DATABASE_URL.includes('?') ? '&' : '?') + 'sslmode=verify-full';

const pool = new Pool({
  connectionString: DATABASE_URL,
  ssl: { rejectUnauthorized: false },
  connectionTimeoutMillis: 15000,
  idleTimeoutMillis: 30000,
  max: 10
});
pool.on('error', (err) => console.error('PG Pool error:', err.message));

function todayStr(){ return new Date().toISOString().slice(0, 10); }

const RED_NUMS_ARR = [1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36];
const RED_NUMS = new Set(RED_NUMS_ARR);

function getRouletteColor(n) {
  if (n === 0) return 'green';
  if (RED_NUMS.has(n)) return 'red';
  return 'black';
}

// ============================================================
// РУЛЕТКА — РАСЧЁТ ВЫПЛАТ
// ============================================================
function calcRoulettePayout(betType, betValue, amount, result) {
  if (result === 0) {
    if (betType === 'straight' && parseInt(betValue) === 0) return amount * 36;
    return 0;
  }
  const isRed = RED_NUMS.has(result);
  const isEven = result % 2 === 0;
  switch (betType) {
    case 'straight': return parseInt(betValue) === result ? amount * 36 : 0;
    case 'red':      return isRed ? amount * 2 : 0;
    case 'black':    return !isRed ? amount * 2 : 0;
    case 'even':     return isEven ? amount * 2 : 0;
    case 'odd':      return !isEven ? amount * 2 : 0;
    case 'low':      return (result >= 1 && result <= 12) ? amount * 3 : 0;
    case 'mid':      return (result >= 13 && result <= 24) ? amount * 3 : 0;
    case 'high':     return (result >= 25 && result <= 36) ? amount * 3 : 0;
    default: return 0;
  }
}

// ============================================================
// КОД КАРТЫ — генератор
// ============================================================
function generateCardCode() {
  const seg = () => Math.floor(1000 + Math.random() * 9000);
  return `${seg()}-${seg()}-${seg()}-${seg()}`;
}

async function generateUniqueCardCode() {
  for (let i = 0; i < 20; i++) {
    const code = generateCardCode();
    const r = await pool.query('SELECT 1 FROM guests WHERE card_code=$1 LIMIT 1', [code]);
    if (!r.rows.length) return code;
  }
  return `KW-${Date.now().toString().slice(-8)}`;
}

// ============================================================
// АУДИТ ДЕЙСТВИЙ АДМИНА
// ============================================================
async function logAdminAction(action, target, details) {
  try {
    await pool.query(
      `INSERT INTO admin_actions (action, target, details) VALUES ($1,$2,$3)`,
      [action, target || null, details || null]
    );
  } catch(e) { /* silent */ }
}

// ============================================================
// RTP ENGINE
// ============================================================
const BASE_RTP = 0.80, MIN_RTP = 0.50, FEEDBACK_K = 0.5, MAX_WIN = 5000, DRAIN_RTP_MAX = 0.95;

async function getHouseBalance() {
  try {
    const r = await pool.query(`
      SELECT
        COALESCE(SUM(CASE WHEN type='доход' THEN sum ELSE 0 END),0)::numeric AS income,
        COALESCE(SUM(CASE WHEN type='расход' THEN sum ELSE 0 END),0)::numeric AS expense
      FROM online`);
    const income = parseFloat(r.rows[0].income) || 0;
    const expense = parseFloat(r.rows[0].expense) || 0;
    return { income, expense, balance: income - expense };
  } catch(e) { return { income: 0, expense: 0, balance: 0 }; }
}

async function applyDrain(rtp) {
  const house = await getHouseBalance();
  if (house.balance >= 0) return rtp;
  const deficit = Math.abs(house.balance);
  const boost = Math.min(0.15, deficit / 1000 * 0.15);
  return Math.min(DRAIN_RTP_MAX, Math.max(rtp, rtp + boost));
}

async function getPlayerRTP(guestId) {
  const r = await pool.query('SELECT rtp, session_profit, session_turnover FROM guests WHERE id=$1', [guestId]);
  if (!r.rows.length) return BASE_RTP;
  const g = r.rows[0];
  const profit = parseFloat(g.session_profit) || 0;
  const turnover = parseFloat(g.session_turnover) || 0;
  let rtp = BASE_RTP;
  if (turnover >= 100) {
    const realRTP = 0.5 + (profit / turnover) * 0.5;
    rtp = BASE_RTP - (realRTP - BASE_RTP) * FEEDBACK_K;
    rtp = Math.min(BASE_RTP, Math.max(MIN_RTP, rtp));
  }
  rtp = await applyDrain(rtp);
  try { await pool.query('UPDATE guests SET rtp=$1, last_rtp_update=NOW() WHERE id=$2', [rtp, guestId]); } catch(e){}
  return rtp;
}

async function recordSession(guestId, bet, win) {
  try {
    await pool.query(
      `UPDATE guests SET session_turnover = COALESCE(session_turnover,0) + $1,
       session_profit = COALESCE(session_profit,0) + $2 WHERE id=$3`,
      [bet, win - bet, guestId]
    );
  } catch(e){}
}

// ============================================================
// ДЖЕКПОТ
// ============================================================
const JACKPOT_BASE = 1000;
const JACKPOT_CONTRIBUTION = 0.01;

async function addToJackpot(amount) {
  try {
    const contribute = Math.round(amount * JACKPOT_CONTRIBUTION * 100) / 100;
    if (contribute <= 0) return;
    await pool.query(`UPDATE jackpot SET amount = amount + $1 WHERE id = 1`, [contribute]);
  } catch(e) { console.error('jackpot add error:', e.message); }
}

async function getJackpotAmount() {
  try {
    const r = await pool.query('SELECT amount FROM jackpot WHERE id = 1');
    return parseFloat(r.rows[0].amount) || JACKPOT_BASE;
  } catch(e) { return JACKPOT_BASE; }
}

// ============================================================
// ГЛОБАЛЬНЫЙ РАУНД КРАША
// ============================================================
const CRASH_WAIT_MS = 7000, CRASH_FLY_MAX_MS = 60000, CRASH_PAUSE_MS = 3000;
const MIN_CRASH = 1.00, MAX_CONSEC_ZERO = 2;

const crashState = {
  roundId: 0, status: 'waiting', crashPoint: 0,
  startTime: 0, waitStart: Date.now(), history: [],
  bets: new Map()
};

let lowCrashStreak = 0;

function nextRound() {
  crashState.roundId++;
  crashState.status = 'waiting';
  crashState.crashPoint = 0;
  crashState.startTime = 0;
  crashState.waitStart = Date.now();
  crashState.bets.clear();

  const numBots = Math.floor(Math.random() * 6) + 5;
  for (let i = 0; i < numBots; i++) {
    const digits = Math.floor(1000 + Math.random() * 9000);
    const botId = `${digits}***`;
    const amount = Math.floor(Math.random() * 49) * 10 + 10;
    const betId = -Math.floor(Math.random() * 1000000);
    const botTarget = 1.1 + Math.random() * 6.9;
    crashState.bets.set(betId, {
      guestId: botId, amount, cashed_out: false, cashout_mult: 0, botTarget
    });
  }
  setTimeout(() => startFlying(), CRASH_WAIT_MS);
}

async function startFlying() {
  const house = await getHouseBalance();
  let rtp = BASE_RTP;
  if (house.balance < 0) {
    const deficit = Math.abs(house.balance);
    const boost = Math.min(0.15, deficit / 1000 * 0.15);
    rtp = Math.min(DRAIN_RTP_MAX, BASE_RTP + boost);
  }
  let avgPlayerRtp = rtp;
  try {
    const ids = [];
    crashState.bets.forEach(b => { if (!b.guestId.includes('***')) ids.push(b.guestId); });
    if (ids.length) {
      const rr = await pool.query('SELECT rtp FROM guests WHERE id = ANY($1)', [ids]);
      if (rr.rows.length) {
        const sum = rr.rows.reduce((s, x) => s + (parseFloat(x.rtp) || BASE_RTP), 0);
        avgPlayerRtp = sum / rr.rows.length;
      }
    }
  } catch(e) {}
  const targetRtp = Math.min(DRAIN_RTP_MAX, Math.max(0.5, rtp * 0.5 + avgPlayerRtp * 0.5));
  const u = Math.max(Math.random(), 1e-9);
  let crash = targetRtp / u;
  if (crash < 1.2) {
    if (lowCrashStreak >= MAX_CONSEC_ZERO) crash = 1.2 + Math.random() * 0.8;
    else lowCrashStreak++;
  } else lowCrashStreak = 0;
  crash = Math.max(MIN_CRASH, Math.min(crash, 100));
  crashState.crashPoint = Math.round(crash * 100) / 100;
  crashState.status = 'flying';
  crashState.startTime = Date.now();
  setTimeout(() => { if (crashState.status === 'flying') crashNow(); }, CRASH_FLY_MAX_MS);
}

async function crashNow() {
  if (crashState.status !== 'flying') return;
  crashState.status = 'crashed';
  const v = crashState.crashPoint;
  crashState.history.unshift(v);
  if (crashState.history.length > 10) crashState.history.pop();
  try {
    const active = await pool.query(`SELECT * FROM crash_bets WHERE cashed_out=FALSE AND round_id=$1`, [crashState.roundId]);
    for (const bet of active.rows) {
      await pool.query('UPDATE crash_bets SET cashed_out=TRUE, crash_point=$1 WHERE id=$2', [v, bet.id]);
      await recordSession(bet.guest_id, parseFloat(bet.amount), 0);
      await pool.query(`INSERT INTO online (date, type, sum, note) VALUES ($1, 'доход', $2, $3)`, [todayStr(), parseFloat(bet.amount), `Crash crash r#${crashState.roundId} (${bet.guest_id})`]);
    }
  } catch(e){ console.error('crashNow:', e.message); }
  crashState.bets.clear();
  setTimeout(() => nextRound(), CRASH_PAUSE_MS);
}

function getPublicCrashState() {
  const now = Date.now();
  if (crashState.status === 'flying') {
    const elapsed = (now - crashState.startTime) / 1000;
    const currentMult = Math.max(1, Math.pow(1.06, elapsed));
    crashState.bets.forEach((bet) => {
      if (!bet.cashed_out && bet.botTarget && currentMult >= bet.botTarget) {
        bet.cashed_out = true;
        bet.cashout_mult = Math.round(currentMult * 100) / 100;
      }
    });
    if (currentMult >= crashState.crashPoint) {
      crashNow();
      return { roundId: crashState.roundId, status: 'crashed', crashPoint: crashState.crashPoint, elapsed: 0, currentMult: crashState.crashPoint };
    }
    return { roundId: crashState.roundId, status: 'flying', crashPoint: 0, elapsed, currentMult: Math.round(currentMult * 100) / 100 };
  }
  if (crashState.status === 'crashed') {
    return { roundId: crashState.roundId, status: 'crashed', crashPoint: crashState.crashPoint, elapsed: 0, currentMult: crashState.crashPoint };
  }
  return { roundId: crashState.roundId, status: 'waiting', crashPoint: 0, elapsed: 0, currentMult: 1.00, waitLeftMs: Math.max(0, CRASH_WAIT_MS - (now - crashState.waitStart)) };
}

// ============================================================
// GAME MATH
// ============================================================
const CASES = {
  'Новичок':    { price: 39.99,  prizes: [{v:10,w:42000},{v:15,w:24000},{v:25,w:13000},{v:50,w:8500},{v:100,w:5500},{v:115,w:3200},{v:200,w:1800},{v:250,w:900},{v:500,w:500},{v:650,w:300},{v:1000,w:50}]},
  'Сильвер':    { price: 199,    prizes: [{v:10,w:1500},{v:20,w:2000},{v:50,w:2500},{v:80,w:2000},{v:120,w:1000},{v:200,w:600},{v:300,w:200},{v:500,w:100},{v:1000,w:50},{v:1500,w:30},{v:2000,w:15}]},
  'Голд':       { price: 399,    prizes: [{v:20,w:1500},{v:50,w:2000},{v:100,w:2500},{v:150,w:2000},{v:250,w:1000},{v:400,w:600},{v:600,w:200},{v:1000,w:100},{v:2000,w:50},{v:3000,w:15}]},
  'Платина':    { price: 899,    prizes: [{v:50,w:1500},{v:100,w:2000},{v:200,w:2500},{v:350,w:2000},{v:500,w:1000},{v:900,w:600},{v:1500,w:200},{v:2500,w:100},{v:4000,w:50}]},
  'Королевский':{ price: 4999,   prizes: [{v:200,w:1500},{v:500,w:2000},{v:1000,w:2500},{v:2000,w:2000},{v:3500,w:1000},{v:5000,w:600},{v:10000,w:200}]}
};

const PLINKO_MULTIPLIERS = {
  low:    [1.9,1.4,1.1,0.9,0.5,0.9,1.1,1.4,1.9],
  medium: [5.0,2.0,1.0,0.5,0.2,0.5,1.0,2.0,5.0],
  high:   [10.0,3.0,0.8,0.2,0.1,0.2,0.8,3.0,10.0]
};

function pickPrize(prizes) {
  const total = prizes.reduce((a,p) => a + p.w, 0);
  let r = Math.random() * total;
  for (const p of prizes) { if (r < p.w) return p.v; r -= p.w; }
  return prizes[prizes.length - 1].v;
}
function binom(n, k) {
  if (k < 0 || k > n) return 0;
  let r = 1;
  for (let i = 0; i < k; i++) r = r * (n - i) / (i + 1);
  return r;
}
function computePlinkoRTP(mults) {
  const n = mults.length - 1;
  let total = 0;
  for (let k = 0; k <= n; k++) total += (binom(n, k) / Math.pow(2, n)) * mults[k];
  return total;
}

function spinWithRTP(rtp, bet, gameType, options = {}) {
  if (gameType === 'plinko') {
    const risk = options.risk || 'medium';
    const base = PLINKO_MULTIPLIERS[risk] || PLINKO_MULTIPLIERS.medium;
    const scale = Math.min(2, rtp / computePlinkoRTP(base));
    const scaled = base.map(m => m * scale);
    const pathArr = Array.from({length: 8}, () => Math.random() < 0.5 ? 0 : 1);
    const slot = pathArr.reduce((a,b) => a + b, 0);
    const mult = scaled[slot];
    let win = Math.round(bet * mult * 100) / 100;
    if (win > MAX_WIN) win = MAX_WIN;
    return { path: pathArr, slot, mult: Math.round(mult*100)/100, win };
  }
  if (gameType === 'case') {
    const c = CASES[options.caseName];
    if (!c) return null;
    const tw = c.prizes.reduce((a,p) => a + p.w, 0);
    const ev = c.prizes.reduce((a,p) => a + p.v * p.w, 0) / tw;
    const baseRTP = ev / c.price;
    const scale = Math.min(2, rtp / baseRTP);
    const scaledPrizes = c.prizes.map(p => ({ v: p.v * scale, w: p.w }));
    let prize = pickPrize(scaledPrizes);
    prize = Math.round(prize * 100) / 100;
    if (prize > MAX_WIN) prize = MAX_WIN;
    return { prize };
  }
  return null;
}

// ============================================================
// БОТЫ (ДЛЯ LAST-WINS)
// ============================================================
let crashBots = [];
function initCrashBots() {
  const botNames = ['1789***','4521***','9034***','1122***','8877***','6633***'];
  crashBots = botNames.map(name => ({ name, bet: [10,25,50,100,200][Math.floor(Math.random()*5)] }));
}
function generateBotWin() {
  const bot = crashBots[Math.floor(Math.random()*crashBots.length)];
  const multiplier = [1.5,2.0,3.2,1.8,4.5][Math.floor(Math.random()*5)];
  return { game: 'crash', player: bot.name, bet: bot.bet, win: Math.round(bot.bet * multiplier * 100) / 100, mult: multiplier, created_at: new Date().toISOString() };
}

// ============================================================
// БАЛАНС
// ============================================================
async function debitBet(guestId, amount) {
  const r = await pool.query('SELECT bonus_balance, deposit_balance FROM guests WHERE id=$1', [guestId]);
  if (!r.rows.length) return { error: 'not_found' };
  let bonus = parseFloat(r.rows[0].bonus_balance) || 0;
  let dep = parseFloat(r.rows[0].deposit_balance) || 0;
  if (bonus + dep < amount) return { error: 'insufficient' };
  let rem = amount, fromBonus = 0, fromDeposit = 0;
  if (dep >= rem) { fromDeposit = rem; dep -= rem; rem = 0; }
  else { fromDeposit = dep; rem -= dep; dep = 0; fromBonus = rem; bonus -= rem; }
  await pool.query('UPDATE guests SET bonus_balance=$1, deposit_balance=$2 WHERE id=$3', [bonus, dep, guestId]);
  return { fromBonus, fromDeposit };
}

async function creditWin(guestId, winAmount, betAmount) {
  if (winAmount <= 0) return;
  if (winAmount > MAX_WIN) winAmount = MAX_WIN;
  try {
    const g = await pool.query('SELECT wagering_required, wagering_done, bonus_balance FROM guests WHERE id=$1', [guestId]);
    if (!g.rows.length) return;
    const req_ = parseFloat(g.rows[0].wagering_required) || 0;
    const done = parseFloat(g.rows[0].wagering_done) || 0;
    const bonusBal = parseFloat(g.rows[0].bonus_balance) || 0;
    if (req_ > 0 && done < req_) {
      const newDone = done + (betAmount || 0);
      await pool.query('UPDATE guests SET bonus_balance = bonus_balance + $1, wagering_done = $2 WHERE id=$3', [winAmount, newDone, guestId]);
      if (newDone >= req_) {
        const cashback = bonusBal + winAmount;
        await pool.query(`UPDATE guests SET deposit_balance = deposit_balance + $1, bonus_balance = 0, wagering_required = 0, wagering_done = 0 WHERE id=$2`, [cashback, guestId]);
        await pool.query(`INSERT INTO online (date, type, sum, note) VALUES ($1, 'расход', $2, $3)`, [todayStr(), cashback, `Bonus Wager Complete (${guestId})`]);
      }
    } else {
      await pool.query('UPDATE guests SET deposit_balance = deposit_balance + $1 WHERE id=$2', [winAmount, guestId]);
    }
  } catch(e) { console.error('creditWin:', e.message); }
}

async function getBalance(guestId) {
  const r = await pool.query('SELECT deposit_balance, bonus_balance, wagering_required, wagering_done, first_deposit_bonus_used FROM guests WHERE id=$1', [guestId]);
  if (!r.rows.length) return { total: 0, deposit: 0, bonus: 0, first_deposit_bonus_used: false, wagering: { required: 0, done: 0, left: 0 } };
  const g = r.rows[0];
  const dep = parseFloat(g.deposit_balance) || 0;
  const bon = parseFloat(g.bonus_balance) || 0;
  const req_ = parseFloat(g.wagering_required) || 0;
  const done = parseFloat(g.wagering_done) || 0;
  return {
    total: dep + bon,
    deposit: dep,
    bonus: bon,
    first_deposit_bonus_used: Boolean(g.first_deposit_bonus_used),
    wagering: { required: req_, done, left: Math.max(0, req_ - done) }
  };
}

// ============================================================
// INIT DB
// ============================================================
async function initDB() {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS guests (
        id TEXT PRIMARY KEY, name TEXT, rank TEXT DEFAULT 'Bronze', points INTEGER DEFAULT 0,
        visits INTEGER DEFAULT 0, bonus_text TEXT, bonus_code TEXT, pass TEXT DEFAULT '1234',
        bonus_balance NUMERIC DEFAULT 0, deposit_balance NUMERIC DEFAULT 0,
        wagering_required NUMERIC DEFAULT 0, wagering_done NUMERIC DEFAULT 0,
        first_deposit_bonus_used BOOLEAN DEFAULT FALSE,
        last_rank TEXT DEFAULT 'Bronze', created_at TIMESTAMP DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS deposits (
        id SERIAL PRIMARY KEY, date TEXT, nick TEXT, email TEXT, sum NUMERIC DEFAULT 0,
        guest_id TEXT, with_welcome_bonus BOOLEAN DEFAULT FALSE, bonus_amount NUMERIC DEFAULT 0,
        status TEXT DEFAULT 'pending', created_at TIMESTAMP DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS withdrawals (
        id SERIAL PRIMARY KEY, date TEXT, nick TEXT, email TEXT, sum NUMERIC DEFAULT 0,
        fee NUMERIC DEFAULT 0, net NUMERIC DEFAULT 0, status TEXT DEFAULT 'pending',
        created_at TIMESTAMP DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS online (
        id SERIAL PRIMARY KEY, date TEXT, type TEXT, sum NUMERIC DEFAULT 0,
        note TEXT, created_at TIMESTAMP DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS game_history (
        id SERIAL PRIMARY KEY, game TEXT, player_name TEXT, bet NUMERIC DEFAULT 0,
        result NUMERIC DEFAULT 0, multiplier NUMERIC DEFAULT 0, status TEXT,
        guest_id TEXT, created_at TIMESTAMP DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS promo_codes (
        id SERIAL PRIMARY KEY, code TEXT UNIQUE NOT NULL, type TEXT DEFAULT 'deposit_bonus',
        value NUMERIC DEFAULT 0, min_deposit NUMERIC DEFAULT 0, max_uses INT DEFAULT 1,
        used_count INT DEFAULT 0, active BOOLEAN DEFAULT TRUE,
        created_at TIMESTAMP DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS promo_activations (
        id SERIAL PRIMARY KEY, guest_id TEXT NOT NULL, promo_id INT NOT NULL,
        code TEXT, amount NUMERIC DEFAULT 0, created_at TIMESTAMP DEFAULT NOW(),
        UNIQUE(guest_id, promo_id)
      );
      CREATE TABLE IF NOT EXISTS active_bonuses (
        id SERIAL PRIMARY KEY, guest_id TEXT NOT NULL, promo_id INT,
        title TEXT DEFAULT 'Бонус', amount NUMERIC DEFAULT 0,
        min_deposit NUMERIC DEFAULT 0, wager_multiplier NUMERIC DEFAULT 5,
        status TEXT DEFAULT 'pending', created_at TIMESTAMP DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS dealers (
        id SERIAL PRIMARY KEY, name TEXT, login TEXT UNIQUE, pass TEXT,
        created_at TIMESTAMP DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS roulette_sessions (
        id SERIAL PRIMARY KEY, dealer TEXT, nick TEXT, bet_type TEXT,
        bet NUMERIC DEFAULT 0, win NUMERIC DEFAULT 0, won INTEGER DEFAULT 0,
        date TEXT, result_number INTEGER, result_color TEXT,
        created_at TIMESTAMP DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS roulette_rounds (
        id SERIAL PRIMARY KEY,
        status TEXT DEFAULT 'open',
        result_number INTEGER,
        result_color TEXT,
        opened_at TIMESTAMP DEFAULT NOW(),
        closed_at TIMESTAMP,
        settled_at TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS roulette_bets (
        id SERIAL PRIMARY KEY,
        round_id INT NOT NULL,
        guest_id TEXT NOT NULL,
        bet_type TEXT NOT NULL,
        bet_value TEXT,
        amount NUMERIC DEFAULT 0,
        win NUMERIC DEFAULT 0,
        status TEXT DEFAULT 'pending',
        created_at TIMESTAMP DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS roulette_bets_round_idx ON roulette_bets (round_id);
      CREATE INDEX IF NOT EXISTS roulette_bets_guest_idx ON roulette_bets (guest_id);
      CREATE TABLE IF NOT EXISTS blackjack_sessions (
        id SERIAL PRIMARY KEY, dealer TEXT, player_nick TEXT, bet NUMERIC DEFAULT 0,
        win NUMERIC DEFAULT 0, result TEXT, created_at TIMESTAMP DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS baccarat_sessions (
        id SERIAL PRIMARY KEY, dealer TEXT, player_nick TEXT, bet NUMERIC DEFAULT 0,
        win NUMERIC DEFAULT 0, result TEXT, bet_type TEXT, created_at TIMESTAMP DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS crash_bets (
        id SERIAL PRIMARY KEY, guest_id TEXT NOT NULL, amount NUMERIC DEFAULT 0,
        crash_point NUMERIC DEFAULT 0, cashed_out BOOLEAN DEFAULT FALSE,
        cashout_mult NUMERIC DEFAULT 0, round_id INT DEFAULT 0,
        created_at TIMESTAMP DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS miner_games (
        id SERIAL PRIMARY KEY, guest_id TEXT NOT NULL, bet NUMERIC DEFAULT 0,
        mine_pos INT NOT NULL, opened TEXT DEFAULT '', steps INT DEFAULT 0,
        alive BOOLEAN DEFAULT TRUE, cashed_out BOOLEAN DEFAULT FALSE,
        created_at TIMESTAMP DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS jackpot (
        id INT PRIMARY KEY, amount NUMERIC DEFAULT 1000
      );
      CREATE TABLE IF NOT EXISTS daily_claims (
        id SERIAL PRIMARY KEY, guest_id TEXT NOT NULL, date TEXT, amount NUMERIC DEFAULT 0,
        created_at TIMESTAMP DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS dealer_reviews (
        id SERIAL PRIMARY KEY, guest_id TEXT, guest_name TEXT, dealer_name TEXT,
        stars INTEGER DEFAULT 0, comment TEXT, created_at TIMESTAMP DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS news (
        id SERIAL PRIMARY KEY, title TEXT, body TEXT, date TEXT, created_at TIMESTAMP DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS admin_actions (
        id SERIAL PRIMARY KEY, action TEXT, target TEXT, details TEXT,
        created_at TIMESTAMP DEFAULT NOW()
      );
    `);

    await pool.query(`ALTER TABLE guests ADD COLUMN IF NOT EXISTS first_deposit_bonus_used BOOLEAN DEFAULT FALSE;`);
    await pool.query(`ALTER TABLE deposits ADD COLUMN IF NOT EXISTS guest_id TEXT;`);
    await pool.query(`ALTER TABLE deposits ADD COLUMN IF NOT EXISTS with_welcome_bonus BOOLEAN DEFAULT FALSE;`);
    await pool.query(`ALTER TABLE deposits ADD COLUMN IF NOT EXISTS bonus_amount NUMERIC DEFAULT 0;`);

    await pool.query(`ALTER TABLE crash_bets ADD COLUMN IF NOT EXISTS guest_id TEXT;`);
    await pool.query(`ALTER TABLE crash_bets ADD COLUMN IF NOT EXISTS amount NUMERIC DEFAULT 0;`);
    await pool.query(`ALTER TABLE crash_bets ADD COLUMN IF NOT EXISTS crash_point NUMERIC DEFAULT 0;`);
    await pool.query(`ALTER TABLE crash_bets ADD COLUMN IF NOT EXISTS cashed_out BOOLEAN DEFAULT FALSE;`);
    await pool.query(`ALTER TABLE crash_bets ADD COLUMN IF NOT EXISTS cashout_mult NUMERIC DEFAULT 0;`);
    await pool.query(`ALTER TABLE crash_bets ADD COLUMN IF NOT EXISTS round_id INT DEFAULT 0;`);

    await pool.query(`ALTER TABLE game_history ADD COLUMN IF NOT EXISTS guest_id TEXT;`);
    await pool.query(`ALTER TABLE game_history ADD COLUMN IF NOT EXISTS multiplier NUMERIC DEFAULT 0;`);
    await pool.query(`ALTER TABLE game_history ADD COLUMN IF NOT EXISTS status TEXT;`);

    await pool.query(`ALTER TABLE miner_games ADD COLUMN IF NOT EXISTS guest_id TEXT;`);
    await pool.query(`ALTER TABLE miner_games ADD COLUMN IF NOT EXISTS mine_pos INT DEFAULT 0;`);
    await pool.query(`ALTER TABLE miner_games ADD COLUMN IF NOT EXISTS opened TEXT DEFAULT '';`);
    await pool.query(`ALTER TABLE miner_games ADD COLUMN IF NOT EXISTS steps INT DEFAULT 0;`);
    await pool.query(`ALTER TABLE miner_games ADD COLUMN IF NOT EXISTS alive BOOLEAN DEFAULT TRUE;`);
    await pool.query(`ALTER TABLE miner_games ADD COLUMN IF NOT EXISTS cashed_out BOOLEAN DEFAULT FALSE;`);

    await pool.query(`ALTER TABLE guests ADD COLUMN IF NOT EXISTS rtp NUMERIC DEFAULT 0.80;`);
    await pool.query(`ALTER TABLE guests ADD COLUMN IF NOT EXISTS session_profit NUMERIC DEFAULT 0;`);
    await pool.query(`ALTER TABLE guests ADD COLUMN IF NOT EXISTS session_turnover NUMERIC DEFAULT 0;`);
    await pool.query(`ALTER TABLE guests ADD COLUMN IF NOT EXISTS last_rtp_update TIMESTAMP DEFAULT NOW();`);
    await pool.query(`ALTER TABLE guests ADD COLUMN IF NOT EXISTS card_code TEXT;`);
    try { await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS guests_card_code_idx ON guests (card_code) WHERE card_code IS NOT NULL;`); } catch(e){}

    // Помечаем уже сделавших первый депозит пользователей, если у них уже есть approved депозиты
    await pool.query(`
      UPDATE guests g
      SET first_deposit_bonus_used = TRUE
      WHERE first_deposit_bonus_used = FALSE
        AND EXISTS (
          SELECT 1 FROM deposits d
          WHERE d.status = 'approved'
            AND (d.guest_id = g.id OR LOWER(d.nick) = LOWER(g.name) OR d.nick = g.id)
        )
    `).catch(()=>{});

    const jpCheck = await pool.query(`SELECT * FROM jackpot WHERE id = 1`);
    if (jpCheck.rows.length === 0) {
      await pool.query(`INSERT INTO jackpot (id, amount) VALUES (1, $1)`, [JACKPOT_BASE]);
    }

    const dlCheck = await pool.query(`SELECT * FROM dealers WHERE login = 'dealer'`);
    if (dlCheck.rows.length === 0) {
      await pool.query(`INSERT INTO dealers (name, login, pass) VALUES ($1, $2, $3)`, ['Дилер', 'dealer', ADMIN_PASS]);
    }

    // Стартовый промокод WELCOME100 если база промо пустая
    const promoCheck = await pool.query(`SELECT COUNT(*)::int AS c FROM promo_codes`);
    if (promoCheck.rows[0].c === 0) {
      await pool.query(
        `INSERT INTO promo_codes (code, type, value, min_deposit, max_uses, used_count, active)
         VALUES ('KING50', 'bonus', 50, 0, 1000, 0, TRUE) ON CONFLICT DO NOTHING`
      );
    }

    const guestCount = await pool.query('SELECT COUNT(*)::int AS c FROM guests');
    if (guestCount.rows[0].c === 0) {
      const code = await generateUniqueCardCode();
      await pool.query(
        `INSERT INTO guests (id, name, pass, rank, deposit_balance, bonus_balance, card_code)
         VALUES ('player001', 'Игрок 1', '1234', 'Bronze', 1000, 500, $1)
         ON CONFLICT (id) DO NOTHING`, [code]
      );
    } else {
      const noCard = await pool.query(`SELECT id FROM guests WHERE card_code IS NULL OR card_code=''`);
      for (const g of noCard.rows) {
        const code = await generateUniqueCardCode();
        await pool.query(`UPDATE guests SET card_code=$1 WHERE id=$2`, [code, g.id]);
      }
    }

    console.log('✅ База данных готова!');
    initCrashBots();
    setTimeout(() => nextRound(), 1000);
  } catch (e) {
    console.error('❌ Ошибка initDB:', e.message);
    setTimeout(initDB, 5000);
  }
}
initDB();

// ============================================================
// СЕРВЕР
// ============================================================
const server = http.createServer(async (req, res) => {
  const url = req.url.split('?')[0];
  const method = req.method;

  const sendJSON = (resObj, code, data) => {
    try {
      if (resObj.headersSent) return;
      resObj.writeHead(Number(code) || 200, { 'Content-Type': 'application/json' });
      resObj.end(JSON.stringify(data));
    } catch(e) {}
  };

  const parseBody = (req) => new Promise((resolve) => {
    let b = '';
    req.on('data', c => b += c);
    req.on('end', () => { try { resolve(JSON.parse(b || '{}')); } catch(e){ resolve({}); } });
  });

  try {
    if (url === '/health') return sendJSON(res, 200, { ok: true });

    // ============================================================
    // CRASH
    // ============================================================
    if (url === '/api/crash/state' && method === 'GET') {
      const u = new URL(req.url, 'http://x');
      const guestId = u.searchParams.get('guest_id');
      const round = getPublicCrashState();
      const jackpot = await getJackpotAmount();
      let bets = [];
      let totalBank = 0, totalPlayers = 0, totalBotsBets = 0, botsCount = 0;
      let myBet = null;
      crashState.bets.forEach((b) => {
        const isBot = b.guestId.includes('***');
        bets.push({
          guest_id: b.guestId,
          display_name: (isBot ? '' : '⭐ ') + b.guestId,
          is_bot: isBot,
          amount: b.amount,
          cashed_out: b.cashed_out,
          cashout_mult: b.cashout_mult,
          win: b.cashed_out ? Math.round(b.amount * b.cashout_mult) : 0,
        });
        if (isBot) { totalBotsBets += b.amount; botsCount++; }
        else { totalBank += b.amount; totalPlayers++; }
      });
      if (guestId) {
        try {
          const r = await pool.query(
            `SELECT id, amount, cashed_out, cashout_mult FROM crash_bets WHERE guest_id=$1 AND round_id=$2 ORDER BY id DESC LIMIT 1`,
            [guestId, crashState.roundId]
          );
          if (r.rows.length) {
            myBet = { bet_id: r.rows[0].id, amount: parseFloat(r.rows[0].amount), cashed_out: r.rows[0].cashed_out, cashout_mult: parseFloat(r.rows[0].cashout_mult) || 0 };
            if (!bets.find(b => b.guest_id === guestId)) {
              bets.push({
                guest_id: guestId, display_name: '⭐ ' + guestId, is_bot: false,
                amount: myBet.amount, cashed_out: myBet.cashed_out, cashout_mult: myBet.cashout_mult,
                win: myBet.cashed_out ? Math.round(myBet.amount * myBet.cashout_mult) : 0,
              });
              totalBank += myBet.amount; totalPlayers++;
            }
          }
        } catch(e){ console.error('crash/state myBet:', e.message); }
      }
      return sendJSON(res, 200, {
        ...round, my_bet: myBet, bets,
        total_bank: totalBank, total_players: totalPlayers,
        total_bots_bets: totalBotsBets, bots_count: botsCount,
        history: crashState.history, jackpot
      });
    }

    if (url === '/api/crash/current' && method === 'GET') return sendJSON(res, 200, getPublicCrashState());
    if (url === '/api/crash/history' && method === 'GET') return sendJSON(res, 200, { history: crashState.history });

    if (url === '/api/crash/start' && method === 'POST') {
      const b = await parseBody(req);
      const guestId = String(b.guest_id || b.player_id || '');
      const amt = parseFloat(b.amount) || 0;
      if (amt < 1) return sendJSON(res, 400, { error: 'Мин 1 ₽' });
      if (!guestId) return sendJSON(res, 400, { error: 'Войдите' });
      if (crashState.status !== 'waiting') return sendJSON(res, 400, { error: 'Раунд уже начался' });
      const existing = await pool.query(`SELECT id, amount FROM crash_bets WHERE guest_id=$1 AND round_id=$2 AND cashed_out=FALSE LIMIT 1`, [guestId, crashState.roundId]);
      if (existing.rows.length) return sendJSON(res, 400, { error: 'У вас уже есть ставка', bet_id: existing.rows[0].id, amount: parseFloat(existing.rows[0].amount) });
      const debited = await debitBet(guestId, amt);
      if (!debited || debited.error) {
        if (debited && debited.error === 'not_found') return sendJSON(res, 404, { error: 'Гость не найден. Перезайдите в аккаунт.' });
        return sendJSON(res, 400, { error: 'Недостаточно средств' });
      }
      const r = await pool.query(`INSERT INTO crash_bets (guest_id, amount, crash_point, round_id) VALUES ($1, $2, 0, $3) RETURNING id`, [guestId, amt, crashState.roundId]);
      await pool.query(`INSERT INTO online (date, type, sum, note) VALUES ($1, 'доход', $2, $3)`, [todayStr(), amt, `Crash bet r#${crashState.roundId} (${guestId})`]);
      await addToJackpot(amt);
      const bal = await getBalance(guestId);
      return sendJSON(res, 200, { ok: true, bet_id: r.rows[0].id, amount: amt, round_id: crashState.roundId, balance: bal.total, deposit_balance: bal.deposit, bonus_balance: bal.bonus, wagering: bal.wagering });
    }

    if (url === '/api/crash/cashout' && method === 'POST') {
      const b = await parseBody(req);
      const betId = parseInt(b.bet_id) || 0;
      const mult = parseFloat(b.mult) || 0;
      const guestId = String(b.guest_id || b.player_id || '');
      if (crashState.status !== 'flying') return sendJSON(res, 400, { error: 'Раунд не в полёте' });
      const r = await pool.query(`SELECT * FROM crash_bets WHERE id=$1 AND guest_id=$2 AND cashed_out=FALSE AND round_id=$3`, [betId, guestId, crashState.roundId]);
      if (!r.rows.length) return sendJSON(res, 400, { error: 'Ставка не найдена' });
      if (mult > crashState.crashPoint) return sendJSON(res, 400, { error: 'Краш уже случился', crash_point: crashState.crashPoint });
      const bet = r.rows[0];
      let win = Math.round(parseFloat(bet.amount) * mult * 100) / 100;
      if (win > MAX_WIN) win = MAX_WIN;
      await pool.query('UPDATE crash_bets SET cashed_out=TRUE, cashout_mult=$1, crash_point=$2 WHERE id=$3', [mult, crashState.crashPoint, betId]);
      await creditWin(guestId, win, parseFloat(bet.amount));
      await recordSession(guestId, parseFloat(bet.amount), win);
      const net = parseFloat(bet.amount) - win;
      await pool.query(`INSERT INTO online (date, type, sum, note) VALUES ($1, $2, $3, $4)`, [todayStr(), net >= 0 ? 'доход' : 'расход', Math.abs(net), `Crash cashout r#${crashState.roundId} (${guestId})`]);
      const bal = await getBalance(guestId);
      return sendJSON(res, 200, { ok: true, win, mult, balance: bal.total, deposit_balance: bal.deposit, bonus_balance: bal.bonus, wagering: bal.wagering });
    }

    if (url === '/api/crash/peek' && method === 'GET') return sendJSON(res, 200, { crash_point: crashState.status === 'crashed' ? crashState.crashPoint : 0 });
    if (url === '/api/crash/result' && method === 'GET') return sendJSON(res, 200, { crash_point: crashState.crashPoint });

    // ============================================================
    // MINER
    // ============================================================
    if (url === '/api/miner/start' && method === 'POST') {
      const b = await parseBody(req);
      const guestId = String(b.guest_id || '').trim();
      const bet = parseFloat(b.bet) || 0;
      if (bet < 1) return sendJSON(res, 400, { error: 'Мин 1 ₽' });
      const debited = await debitBet(guestId, bet);
      if (!debited || debited.error) {
        if (debited && debited.error === 'not_found') return sendJSON(res, 404, { error: 'Гость не найден' });
        return sendJSON(res, 400, { error: 'Недостаточно средств' });
      }
      const minePos = Math.floor(Math.random() * 25);
      const r = await pool.query(`INSERT INTO miner_games (guest_id, bet, mine_pos, steps) VALUES ($1, $2, $3, 0) RETURNING id`, [guestId, bet, minePos]);
      await pool.query(`INSERT INTO online (date, type, sum, note) VALUES ($1, 'доход', $2, $3)`, [todayStr(), bet, `Miner bet (${guestId})`]);
      await addToJackpot(bet);
      const bal = await getBalance(guestId);
      return sendJSON(res, 200, { ok: true, game_id: r.rows[0].id, balance: bal.total });
    }

    if (url === '/api/miner/step' && method === 'POST') {
      const b = await parseBody(req);
      const guestId = String(b.guest_id || '').trim();
      const gameId = parseInt(b.game_id) || 0;
      const cellIndex = parseInt(b.cell_index);
      if (!gameId) return sendJSON(res, 400, { error: 'Нет game_id' });
      if (isNaN(cellIndex) || cellIndex < 0 || cellIndex > 24) return sendJSON(res, 400, { error: 'Неверная ячейка' });
      const r = await pool.query(`SELECT * FROM miner_games WHERE id=$1 AND guest_id=$2 AND alive=TRUE AND cashed_out=FALSE`, [gameId, guestId]);
      if (!r.rows.length) return sendJSON(res, 400, { error: 'Игра не найдена' });
      const game = r.rows[0];
      const opened = (game.opened || '').split(',').filter(x => x !== '');
      if (opened.includes(String(cellIndex))) return sendJSON(res, 400, { error: 'Ячейка уже открыта' });
      if (cellIndex === game.mine_pos) {
        await pool.query('UPDATE miner_games SET alive=FALSE WHERE id=$1', [gameId]);
        await recordSession(guestId, parseFloat(game.bet), 0);
        await pool.query(`INSERT INTO online (date, type, sum, note) VALUES ($1, 'доход', $2, $3)`, [todayStr(), parseFloat(game.bet), `Miner lose (${guestId})`]);
        return sendJSON(res, 200, { ok: true, survive: false, mine_pos: game.mine_pos, mult: 0 });
      }
      opened.push(String(cellIndex));
      const newStep = game.steps + 1;
      const baseMult = Math.pow(1.2, newStep - 1);
      await pool.query('UPDATE miner_games SET opened=$1, steps=$2 WHERE id=$3', [opened.join(','), newStep, gameId]);
      const rtp = await getPlayerRTP(guestId);
      return sendJSON(res, 200, { ok: true, survive: true, mult: Math.round(baseMult * 100) / 100, next_mult: Math.round(baseMult * 1.2 * 100) / 100, steps: newStep, rtp: Math.round(rtp * 100) / 100 });
    }

    if (url === '/api/miner/cashout' && method === 'POST') {
      const b = await parseBody(req);
      const guestId = String(b.guest_id || '').trim();
      const gameId = parseInt(b.game_id) || 0;
      if (!gameId) return sendJSON(res, 400, { error: 'Нет game_id' });
      const r = await pool.query(`SELECT * FROM miner_games WHERE id=$1 AND guest_id=$2 AND alive=TRUE AND cashed_out=FALSE`, [gameId, guestId]);
      if (!r.rows.length) return sendJSON(res, 400, { error: 'Игра не найдена' });
      const game = r.rows[0];
      if (game.steps < 1) return sendJSON(res, 400, { error: 'Откройте ячейку' });
      let mult = Math.pow(1.2, game.steps - 1);
      let win = Math.round(parseFloat(game.bet) * mult * 100) / 100;
      if (win > MAX_WIN) win = MAX_WIN;
      await creditWin(guestId, win, parseFloat(game.bet));
      await recordSession(guestId, parseFloat(game.bet), win);
      await pool.query('UPDATE miner_games SET cashed_out=TRUE WHERE id=$1', [gameId]);
      await pool.query(`INSERT INTO game_history (game, player_name, bet, result, multiplier, status, guest_id) VALUES ($1,$2,$3,$4,$5,$6,$7)`, ['miner', guestId, parseFloat(game.bet), win, Math.round(mult*100)/100, 'win', guestId]);
      const net = parseFloat(game.bet) - win;
      await pool.query(`INSERT INTO online (date, type, sum, note) VALUES ($1, $2, $3, $4)`, [todayStr(), net >= 0 ? 'доход' : 'расход', Math.abs(net), `Miner cashout (${guestId})`]);
      const bal = await getBalance(guestId);
      return sendJSON(res, 200, { ok: true, win, balance: bal.total, mult: Math.round(mult*100)/100 });
    }

    // ============================================================
    // PLINKO
    // ============================================================
    if (url === '/api/plinko/drop' && method === 'POST') {
      const b = await parseBody(req);
      const guestId = String(b.guest_id || '').trim();
      const bet = Math.round((parseFloat(b.bet) || 0) * 100) / 100;
      if (bet < 1) return sendJSON(res, 400, { error: 'Мин 1 ₽' });
      const debited = await debitBet(guestId, bet);
      if (!debited || debited.error) {
        if (debited && debited.error === 'not_found') return sendJSON(res, 404, { error: 'Гость не найден' });
        return sendJSON(res, 400, { error: 'Недостаточно средств' });
      }
      const rtp = await getPlayerRTP(guestId);
      const result = spinWithRTP(rtp, bet, 'plinko', { risk: b.risk || 'medium' });
      if (result.win > 0) await creditWin(guestId, result.win, bet);
      await recordSession(guestId, bet, result.win);
      await pool.query(`INSERT INTO game_history (game, player_name, bet, result, multiplier, status, guest_id) VALUES ($1,$2,$3,$4,$5,$6,$7)`, ['plinko', guestId, bet, result.win, result.mult, result.win > bet ? 'win' : 'lose', guestId]);
      const net = bet - result.win;
      await pool.query(`INSERT INTO online (date, type, sum, note) VALUES ($1, $2, $3, $4)`, [todayStr(), net >= 0 ? 'доход' : 'расход', Math.abs(net), `Plinko bet (${guestId})`]);
      await addToJackpot(bet);
      const bal = await getBalance(guestId);
      return sendJSON(res, 200, { ok: true, path: result.path, slot: result.slot, multiplier: result.mult, win: result.win, balance: bal.total, deposit_balance: bal.deposit, bonus_balance: bal.bonus, wagering: bal.wagering });
    }

    // ============================================================
    // CASES
    // ============================================================
    if (url === '/api/cases/open' && method === 'POST') {
      const b = await parseBody(req);
      const { guest_id, case_name } = b;
      if (!guest_id || !case_name) return sendJSON(res, 400, { error: 'no data' });
      const c = CASES[case_name];
      if (!c) return sendJSON(res, 400, { error: 'Кейс не найден' });
      const debited = await debitBet(guest_id, c.price);
      if (!debited || debited.error) {
        if (debited && debited.error === 'not_found') return sendJSON(res, 404, { error: 'Гость не найден' });
        return sendJSON(res, 400, { error: 'Недостаточно средств' });
      }
      const rtp = await getPlayerRTP(guest_id);
      const result = spinWithRTP(rtp, c.price, 'case', { caseName: case_name });
      const prize = result.prize;
      await creditWin(guest_id, prize, c.price);
      await recordSession(guest_id, c.price, prize);
      const net = c.price - prize;
      await pool.query(`INSERT INTO online (date, type, sum, note) VALUES ($1,$2,$3,$4)`, [todayStr(), net >= 0 ? 'доход' : 'расход', Math.abs(net), `Case ${case_name} (${guest_id})`]);
      await addToJackpot(c.price);
      const bal = await getBalance(guest_id);
      return sendJSON(res, 200, { ok: true, prize, balance: bal.total, deposit_balance: bal.deposit, bonus_balance: bal.bonus, wagering: bal.wagering });
    }

    // ============================================================
    // LAST-WINS & LEADERBOARD (ТОП ИГРОКОВ НЕДЕЛИ)
    // ============================================================
    if (url === '/api/last-wins' && method === 'GET') {
      const u = new URL(req.url, 'http://x');
      const limit = Math.min(50, parseInt(u.searchParams.get('limit'), 10) || 20);
      try {
        const r = await pool.query(`
          SELECT 'crash' AS game, guest_id AS player, amount AS bet, amount * cashout_mult AS win, ROUND(cashout_mult::numeric, 2) AS mult, created_at FROM crash_bets WHERE cashed_out = TRUE AND cashout_mult >= 1.5 AND guest_id NOT LIKE 'BOT%'
          UNION ALL
          SELECT game, player_name, bet, result AS win, CASE WHEN bet > 0 THEN ROUND((result / bet)::numeric, 2) ELSE 0 END AS mult, created_at FROM game_history WHERE result > bet AND game IN ('miner','plinko','cases')
          ORDER BY created_at DESC LIMIT $1
        `, [limit]);
        let wins = r.rows;
        for (let i = 0; i < 6; i++) wins.push(generateBotWin());
        wins.sort((a,b) => new Date(b.created_at) - new Date(a.created_at));
        return sendJSON(res, 200, wins.slice(0, limit));
      } catch (e) {
        const fakeWins = [];
        for (let i = 0; i < limit; i++) fakeWins.push(generateBotWin());
        return sendJSON(res, 200, fakeWins);
      }
    }

    if (url === '/api/leaderboard' && method === 'GET') {
      try {
        const r = await pool.query(`
          SELECT
            g.id,
            g.name,
            g.rank,
            COALESCE(g.session_turnover, 0)::numeric AS turnover,
            COALESCE(g.points, 0) AS points
          FROM guests g
          WHERE COALESCE(g.session_turnover, 0) > 0
          ORDER BY g.session_turnover DESC, g.points DESC
          LIMIT 5
        `);
        const prizes = [2500, 1500, 1000, 500, 250];
        const leaders = r.rows.map((row, idx) => ({
          place: idx + 1,
          id: row.id,
          name: row.name || row.id,
          rank: row.rank || 'Bronze',
          turnover: Math.round(parseFloat(row.turnover) || 0),
          prize: prizes[idx] || 0
        }));
        return sendJSON(res, 200, { leaders });
      } catch (e) {
        return sendJSON(res, 200, { leaders: [] });
      }
    }

    // ============================================================
    // DEPOSITS (с одноразовым приветственным бонусом +100%)
    // ============================================================
    if (url === '/api/deposits' && method === 'GET') {
      const r = await pool.query('SELECT * FROM deposits ORDER BY id DESC');
      return sendJSON(res, 200, r.rows);
    }
    if (url === '/api/deposits' && method === 'POST') {
      const d = await parseBody(req);
      const amt = Math.round((parseFloat(d.sum) || 0) * 100) / 100;
      if (amt < 100) return sendJSON(res, 400, { error: 'Мин 100 ₽' });

      const guestId = String(d.guest_id || '').trim();
      const nick = String(d.nick || guestId || '').trim();
      const wantWelcomeBonus = Boolean(d.with_welcome_bonus);

      let guest = null;
      if (guestId) {
        const gq = await pool.query('SELECT * FROM guests WHERE id=$1 LIMIT 1', [guestId]);
        if (gq.rows.length) guest = gq.rows[0];
      }
      if (!guest && nick) {
        const gq = await pool.query('SELECT * FROM guests WHERE LOWER(name)=LOWER($1) OR id=$1 LIMIT 1', [nick]);
        if (gq.rows.length) guest = gq.rows[0];
      }

      let applyBonus = false;
      let bonusAmt = 0;

      if (wantWelcomeBonus) {
        if (!guest) {
          return sendJSON(res, 400, { error: 'Войдите в аккаунт, чтобы получить приветственный бонус +100%' });
        }
        if (guest.first_deposit_bonus_used) {
          return sendJSON(res, 400, { error: 'Приветственный бонус +100% доступен только на первый депозит и уже был использован!' });
        }
        // Проверяем, нет ли уже активной/одобренной заявки с приветственным бонусом
        const prevBonusDep = await pool.query(
          `SELECT id FROM deposits WHERE (guest_id=$1 OR LOWER(nick)=LOWER($2)) AND with_welcome_bonus=TRUE AND status IN ('pending','approved') LIMIT 1`,
          [guest.id, guest.name || nick]
        );
        if (prevBonusDep.rows.length) {
          return sendJSON(res, 400, { error: 'Заявка с бонусом +100% на первый депозит уже создана или использована' });
        }
        if (amt < 200) {
          return sendJSON(res, 400, { error: 'Для бонуса +100% минимальная сумма пополнения — 200 ₽' });
        }
        applyBonus = true;
        bonusAmt = Math.min(amt, 5000); // +100%, макс 5000 ₽
      }

      const r = await pool.query(
        `INSERT INTO deposits (date, nick, email, sum, guest_id, with_welcome_bonus, bonus_amount, status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
        [todayStr(), guest ? (guest.name || guest.id) : nick, d.email || '', amt, guest ? guest.id : null, applyBonus, bonusAmt, 'pending']
      );
      return sendJSON(res, 200, {
        ok: true,
        deposit: r.rows[0],
        with_welcome_bonus: applyBonus,
        bonus_amount: bonusAmt
      });
    }

    if (url.startsWith('/api/deposits/') && method === 'PUT') {
      const id = url.split('/')[3];
      const d = await parseBody(req);
      const depQ = await pool.query('SELECT * FROM deposits WHERE id=$1', [id]);
      if (!depQ.rows.length) return sendJSON(res, 404, { error: 'Заявка не найдена' });
      const depRow = depQ.rows[0];
      const prevStatus = depRow.status;

      await pool.query('UPDATE deposits SET status=$1 WHERE id=$2', [d.status, id]);

      if (d.status === 'approved' && prevStatus !== 'approved') {
        const sum = parseFloat(depRow.sum) || 0;
        const gRes = depRow.guest_id
          ? await pool.query('SELECT * FROM guests WHERE id=$1 LIMIT 1', [depRow.guest_id])
          : await pool.query('SELECT * FROM guests WHERE LOWER(name) = LOWER($1) OR id=$1 LIMIT 1', [depRow.nick]);

        if (gRes.rows.length) {
          const g = gRes.rows[0];
          const canGrantWelcome = Boolean(depRow.with_welcome_bonus) && !g.first_deposit_bonus_used;
          const bonusToCredit = canGrantWelcome ? (parseFloat(depRow.bonus_amount) || Math.min(sum, 5000)) : 0;
          const wagerToAdd = bonusToCredit * 5;

          await pool.query(
            `UPDATE guests
             SET deposit_balance = COALESCE(deposit_balance,0) + $1,
                 bonus_balance = COALESCE(bonus_balance,0) + $2,
                 wagering_required = COALESCE(wagering_required,0) + $3,
                 first_deposit_bonus_used = TRUE,
                 bonus_text = CASE WHEN $2 > 0 THEN 'Приветственный бонус +100% (x5)' ELSE bonus_text END
             WHERE id=$4`,
            [sum, bonusToCredit, wagerToAdd, g.id]
          );

          await pool.query(
            `INSERT INTO online (date, type, sum, note) VALUES ($1, 'доход', $2, $3)`,
            [todayStr(), sum, `Deposit approved #${id} (${g.id})`]
          );
          if (bonusToCredit > 0) {
            await pool.query(
              `INSERT INTO online (date, type, sum, note) VALUES ($1, 'расход', $2, $3)`,
              [todayStr(), bonusToCredit, `Welcome +100% bonus #${id} (${g.id})`]
            );
          }
        }
      }
      await logAdminAction('deposit_' + d.status, 'deposit#' + id, JSON.stringify({ status: d.status }));
      return sendJSON(res, 200, { ok: true });
    }

    // ============================================================
    // WITHDRAWALS
    // ============================================================
    if (url === '/api/withdrawals' && method === 'GET') {
      const r = await pool.query('SELECT * FROM withdrawals ORDER BY id DESC');
      return sendJSON(res, 200, r.rows);
    }
    if (url === '/api/withdrawals' && method === 'POST') {
      const w = await parseBody(req);
      const sum = Math.round((parseFloat(w.sum) || 0) * 100) / 100;
      if (sum < 500) return sendJSON(res, 400, { error: 'Мин 500 ₽' });
      const gRes = await pool.query(`SELECT * FROM guests WHERE LOWER(name) = LOWER($1) OR id=$1 LIMIT 1`, [w.nick]);
      if (!gRes.rows.length) return sendJSON(res, 404, { error: 'Не найден' });
      const g = gRes.rows[0];
      const dep = parseFloat(g.deposit_balance) || 0;
      if (dep < sum) return sendJSON(res, 400, { error: `Доступно: ${dep.toFixed(2)} ₽` });
      await pool.query('UPDATE guests SET deposit_balance = deposit_balance - $1 WHERE id=$2', [sum, g.id]);
      const fee = Math.round(sum * 0.15 * 100) / 100;
      const net = Math.round((sum - fee) * 100) / 100;
      const r = await pool.query(`INSERT INTO withdrawals (date, nick, email, sum, fee, net, status) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`, [todayStr(), g.name, w.email || '', sum, fee, net, 'pending']);
      await pool.query(`INSERT INTO online (date, type, sum, note) VALUES ($1, 'расход', $2, $3)`, [todayStr(), sum, `Withdraw request (${g.name})`]);
      return sendJSON(res, 200, { ok: true, withdrawal: r.rows[0] });
    }
    if (url.startsWith('/api/withdrawals/') && method === 'PUT') {
      const id = url.split('/')[3];
      const w = await parseBody(req);
      await pool.query('UPDATE withdrawals SET status=$1 WHERE id=$2', [w.status, id]);
      if (w.status === 'rejected') {
        const wd = await pool.query('SELECT * FROM withdrawals WHERE id=$1', [id]);
        if (wd.rows.length) {
          await pool.query('UPDATE guests SET deposit_balance = deposit_balance + $1 WHERE LOWER(name) = LOWER($2) OR id=$2', [parseFloat(wd.rows[0].sum), wd.rows[0].nick]);
        }
      }
      await logAdminAction('withdrawal_' + w.status, 'withdrawal#' + id, JSON.stringify({ status: w.status }));
      return sendJSON(res, 200, { ok: true });
    }

    // ============================================================
    // ПРОФИЛЬ ГОСТЯ
    // ============================================================
    if (url === '/api/guest/summary' && method === 'GET') {
      const u = new URL(req.url, 'http://x');
      const id = u.searchParams.get('id');
      if (!id) return sendJSON(res, 400, { error: 'no id' });
      const r = await pool.query('SELECT * FROM guests WHERE id=$1', [id]);
      if (!r.rows.length) return sendJSON(res, 404, { error: 'not found' });
      const g = r.rows[0];
      const RANK_NEXT = { Bronze: 100, Silver: 300, Gold: 600, Platinum: 1000, Diamond: 1500, VIP: null };
      const pendingWelcome = await pool.query(
        `SELECT id FROM deposits WHERE (guest_id=$1 OR LOWER(nick)=LOWER($2)) AND with_welcome_bonus=TRUE AND status IN ('pending','approved') LIMIT 1`,
        [g.id, g.name || g.id]
      );
      return sendJSON(res, 200, {
        id: g.id, name: g.name, rank: g.rank || 'Bronze',
        card_code: g.card_code,
        points: g.points || 0, next_min: RANK_NEXT[g.rank || 'Bronze'],
        deposit_balance: parseFloat(g.deposit_balance) || 0,
        bonus_balance: parseFloat(g.bonus_balance) || 0,
        wagering_required: parseFloat(g.wagering_required) || 0,
        wagering_done: parseFloat(g.wagering_done) || 0,
        pending_bonus: parseFloat(g.bonus_balance) || 0,
        first_deposit_bonus_used: Boolean(g.first_deposit_bonus_used) || pendingWelcome.rows.length > 0
      });
    }

    if (url === '/api/guest/daily' && method === 'GET') {
      const u = new URL(req.url, 'http://x');
      const id = u.searchParams.get('id');
      if (!id) return sendJSON(res, 400, { error: 'no id' });
      const r = await pool.query('SELECT * FROM guests WHERE id=$1', [id]);
      if (!r.rows.length) return sendJSON(res, 404, { error: 'not found' });
      const today = todayStr();
      const claimed = await pool.query(`SELECT 1 FROM daily_claims WHERE guest_id=$1 AND date=$2 LIMIT 1`, [id, today]).catch(() => ({ rows: [] }));
      const lvl = await pool.query(`SELECT COUNT(*) as c FROM daily_claims WHERE guest_id=$1 AND created_at > NOW() - INTERVAL '7 days'`, [id]).catch(() => ({ rows: [{c:0}] }));
      const level = Math.min(7, parseInt(lvl.rows[0].c) || 0) + 1;
      const DAILY_REWARDS = [10,15,20,25,30,35,40];
      return sendJSON(res, 200, {
        level,
        next_reward: DAILY_REWARDS[level - 1] || 10,
        claimed_today: claimed.rows.length > 0,
        pending_bonus: parseFloat(r.rows[0].bonus_balance) || 0
      });
    }

    if (url === '/api/guest/daily-claim' && method === 'POST') {
      const b = await parseBody(req);
      const id = String(b.id || '');
      if (!id) return sendJSON(res, 400, { error: 'no id' });
      const today = todayStr();
      const claimed = await pool.query(`SELECT 1 FROM daily_claims WHERE guest_id=$1 AND date=$2 LIMIT 1`, [id, today]).catch(() => ({ rows: [] }));
      if (claimed.rows.length) return sendJSON(res, 400, { error: 'Ежедневный бонус уже получен сегодня' });
      const DAILY_REWARDS = [10,15,20,25,30,35,40];
      const lvl = await pool.query(`SELECT COUNT(*) as c FROM daily_claims WHERE guest_id=$1 AND created_at > NOW() - INTERVAL '7 days'`, [id]).catch(() => ({ rows: [{c:0}] }));
      const level = Math.min(7, (parseInt(lvl.rows[0].c) || 0) + 1);
      const reward = DAILY_REWARDS[level-1] || 10;
      const wagerAdd = reward * 5;
      await pool.query(`INSERT INTO daily_claims (guest_id, date, amount) VALUES ($1, $2, $3)`, [id, today, reward]).catch(() => {});
      await pool.query(
        `UPDATE guests
         SET bonus_balance = COALESCE(bonus_balance,0) + $1,
             wagering_required = COALESCE(wagering_required,0) + $2
         WHERE id=$3`,
        [reward, wagerAdd, id]
      );
      await pool.query(`INSERT INTO online (date, type, sum, note) VALUES ($1, 'расход', $2, $3)`, [today, reward, `Daily bonus day ${level} (${id})`]);
      const bal = await getBalance(id);
      return sendJSON(res, 200, { ok: true, reward, level, balance: bal.total, bonus_balance: bal.bonus, wagering: bal.wagering });
    }

    if (url === '/api/guest/withdraw-to-casino' && method === 'POST') {
      const b = await parseBody(req);
      const id = String(b.id || '');
      if (!id) return sendJSON(res, 400, { error: 'no id' });
      const r = await pool.query('SELECT * FROM guests WHERE id=$1', [id]);
      if (!r.rows.length) return sendJSON(res, 404, { error: 'not found' });
      const g = r.rows[0];
      const wageringOk = (parseFloat(g.wagering_required) === 0) || (parseFloat(g.wagering_done) >= parseFloat(g.wagering_required));
      if (!wageringOk) return sendJSON(res, 400, { error: 'Сначала отыграйте бонус' });
      const pending = parseFloat(g.bonus_balance) || 0;
      if (pending <= 0) return sendJSON(res, 400, { error: 'Нет бонусных средств' });
      await pool.query(`UPDATE guests SET deposit_balance = COALESCE(deposit_balance,0) + $1, bonus_balance = 0, wagering_required = 0, wagering_done = 0 WHERE id=$2`, [pending, id]);
      return sendJSON(res, 200, { ok: true, amount: pending });
    }

    if (url === '/api/guest/withdraw-real' && method === 'POST') {
      const b = await parseBody(req);
      const id = String(b.id || '');
      if (!id) return sendJSON(res, 400, { error: 'no id' });
      const r = await pool.query('SELECT * FROM guests WHERE id=$1', [id]);
      if (!r.rows.length) return sendJSON(res, 404, { error: 'not found' });
      const g = r.rows[0];
      const RANK_IDX = { Bronze: 1, Silver: 2, Gold: 3, Platinum: 4, Diamond: 5, VIP: 6 };
      if ((RANK_IDX[g.rank] || 1) < 2) return sendJSON(res, 400, { error: 'Нужен ранг Silver или выше' });
      const wageringOk = (parseFloat(g.wagering_required) === 0) || (parseFloat(g.wagering_done) >= parseFloat(g.wagering_required));
      if (!wageringOk) return sendJSON(res, 400, { error: 'Сначала отыграйте бонус' });
      const dep = parseFloat(g.deposit_balance) || 0;
      if (dep <= 0) return sendJSON(res, 400, { error: 'Нет средств для вывода' });
      await pool.query('UPDATE guests SET deposit_balance = 0 WHERE id=$1', [id]);
      const fee = Math.round(dep * 0.15 * 100) / 100;
      const net = Math.round((dep - fee) * 100) / 100;
      const wr = await pool.query(`INSERT INTO withdrawals (date, nick, email, sum, fee, net, status) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`, [todayStr(), g.name, '', dep, fee, net, 'pending']);
      await pool.query(`INSERT INTO online (date, type, sum, note) VALUES ($1, 'расход', $2, $3)`, [todayStr(), dep, `Withdraw request (${g.name})`]);
      return sendJSON(res, 200, { ok: true, withdrawal: wr.rows[0] });
    }

    if (url === '/api/guest/change-password' && method === 'POST') {
      const b = await parseBody(req);
      const id = b.id;
      const oldP = b.old_pass ?? b.old_password;
      const newP = b.new_pass ?? b.new_password;
      if (!id || !oldP || !newP) return sendJSON(res, 400, { error: 'Введите все данные' });
      if (String(newP).length < 4) return sendJSON(res, 400, { error: 'Минимум 4 символа' });
      const r = await pool.query('SELECT * FROM guests WHERE id=$1', [id]);
      if (!r.rows.length) return sendJSON(res, 404, { error: 'not found' });
      if (String(oldP) !== String(r.rows[0].pass || '1234')) return sendJSON(res, 400, { error: 'Неверный текущий пароль' });
      await pool.query('UPDATE guests SET pass=$1 WHERE id=$2', [newP, id]);
      return sendJSON(res, 200, { ok: true });
    }

    if (url === '/api/guest/me' && method === 'GET') {
      const u = new URL(req.url, 'http://x');
      const id = u.searchParams.get('id');
      if (!id) return sendJSON(res, 400, { error: 'no id' });
      const r = await pool.query('SELECT * FROM guests WHERE id=$1', [id]);
      if (!r.rows.length) return sendJSON(res, 404, { error: 'not found' });
      const guest = r.rows[0];
      delete guest.pass;
      const pendingWelcome = await pool.query(
        `SELECT id FROM deposits WHERE (guest_id=$1 OR LOWER(nick)=LOWER($2)) AND with_welcome_bonus=TRUE AND status IN ('pending','approved') LIMIT 1`,
        [guest.id, guest.name || guest.id]
      );
      const welcomeUsed = Boolean(guest.first_deposit_bonus_used) || pendingWelcome.rows.length > 0;
      guest.first_deposit_bonus_used = welcomeUsed;
      return sendJSON(res, 200, {
        guest,
        first_deposit_bonus_used: welcomeUsed,
        balance: {
          total: (parseFloat(guest.deposit_balance) || 0) + (parseFloat(guest.bonus_balance) || 0),
          deposit: parseFloat(guest.deposit_balance) || 0,
          bonus: parseFloat(guest.bonus_balance) || 0
        },
        wagering: {
          required: parseFloat(guest.wagering_required) || 0,
          done: parseFloat(guest.wagering_done) || 0,
          left: Math.max(0, (parseFloat(guest.wagering_required) || 0) - (parseFloat(guest.wagering_done) || 0))
        },
        rtp: parseFloat(guest.rtp) || 0.80
      });
    }

    if (url === '/api/guest/register' && method === 'POST') {
      const b = await parseBody(req);
      let id = String(b.id || '').trim();
      const name = String(b.name || '').trim().slice(0, 50);
      const pass = String(b.pass || '').trim();

      if (!id) {
        id = 'KW-' + Math.floor(10000 + Math.random() * 90000);
      }
      if (!/^[A-Za-z0-9_\-\.]+$/.test(id)) {
        return sendJSON(res, 400, { error: 'Логин/ID: только латиница, цифры, _ - .' });
      }
      if (pass.length < 4) {
        return sendJSON(res, 400, { error: 'Пароль должен быть не короче 4 символов' });
      }
      const exists = await pool.query('SELECT id FROM guests WHERE id=$1', [id]);
      if (exists.rows.length) return sendJSON(res, 400, { error: 'Такой логин/ID уже занят' });

      const displayName = name || id;
      const cardCode = await generateUniqueCardCode();
      await pool.query(
        `INSERT INTO guests (id, name, pass, rank, card_code, bonus_balance, deposit_balance, first_deposit_bonus_used)
         VALUES ($1, $2, $3, 'Bronze', $4, 0, 0, FALSE)`,
        [id, displayName, pass, cardCode]
      );
      const created = await pool.query('SELECT * FROM guests WHERE id=$1', [id]);
      const guest = created.rows[0];
      delete guest.pass;
      return sendJSON(res, 200, { ok: true, id, name: displayName, card_code: cardCode, guest });
    }

    if (url === '/api/guest/login' && method === 'POST') {
      const b = await parseBody(req);
      const code = b.card_code || b.id;
      const pwd  = b.password ?? b.pass;
      if (!code || !pwd) return sendJSON(res, 400, { error: 'Введите ID / код карты и пароль' });
      const r = await pool.query('SELECT * FROM guests WHERE card_code=$1 OR id=$1 OR LOWER(name)=LOWER($1) LIMIT 1', [String(code).trim()]);
      if (!r.rows.length) return sendJSON(res, 401, { error: 'Аккаунт не найден' });
      const g = r.rows[0];
      if (String(pwd) !== String(g.pass || '1234')) return sendJSON(res, 401, { error: 'Неверный пароль' });
      delete g.pass;
      return sendJSON(res, 200, { ok: true, guest: g });
    }

    // ============================================================
    // PROMO (с защитой от повторной активации одним игроком)
    // ============================================================
    if (url === '/api/promo/activate' && method === 'POST') {
      const b = await parseBody(req);
      const code = String(b.code || '').trim().toUpperCase();
      const guestId = String(b.guest_id || '').trim();
      if (!code || !guestId) return sendJSON(res, 400, { error: 'Введите промокод' });

      const p = await pool.query(`SELECT * FROM promo_codes WHERE code=$1 AND active=TRUE`, [code]);
      if (!p.rows.length) return sendJSON(res, 400, { error: 'Промокод не найден или неактивен' });
      const promo = p.rows[0];
      if (promo.max_uses > 0 && promo.used_count >= promo.max_uses) {
        return sendJSON(res, 400, { error: 'Лимит активаций промокода исчерпан' });
      }

      const gRes = await pool.query('SELECT * FROM guests WHERE id=$1', [guestId]);
      if (!gRes.rows.length) return sendJSON(res, 404, { error: 'Игрок не найден' });

      const alreadyUsed = await pool.query(
        `SELECT 1 FROM promo_activations WHERE guest_id=$1 AND promo_id=$2 LIMIT 1`,
        [guestId, promo.id]
      );
      if (alreadyUsed.rows.length) {
        return sendJSON(res, 400, { error: 'Вы уже активировали этот промокод' });
      }

      const amount = parseFloat(promo.value) || 0;
      const wagerReq = amount * 5;

      await pool.query(
        `INSERT INTO promo_activations (guest_id, promo_id, code, amount) VALUES ($1, $2, $3, $4)`,
        [guestId, promo.id, code, amount]
      );
      await pool.query(
        `UPDATE guests
         SET bonus_balance = COALESCE(bonus_balance,0) + $1,
             wagering_required = COALESCE(wagering_required,0) + $2,
             bonus_text = $3
         WHERE id = $4`,
        [amount, wagerReq, `Промокод ${code}`, guestId]
      );
      await pool.query('UPDATE promo_codes SET used_count = used_count + 1 WHERE id=$1', [promo.id]);
      await pool.query(`INSERT INTO online (date, type, sum, note) VALUES ($1, 'расход', $2, $3)`, [todayStr(), amount, `Promo ${code} activated by ${guestId}`]);

      const bal = await getBalance(guestId);
      return sendJSON(res, 200, { ok: true, amount, wager: wagerReq, balance: bal.total, bonus_balance: bal.bonus, wagering: bal.wagering });
    }

    // ============================================================
    // НОВОСТИ И ОТЗЫВЫ
    // ============================================================
    if (url === '/api/news' && method === 'GET') {
      try {
        const r = await pool.query(`SELECT * FROM news ORDER BY created_at DESC LIMIT 20`);
        return sendJSON(res, 200, r.rows);
      } catch(e) { return sendJSON(res, 200, []); }
    }

    if (url === '/api/dealer/exists' && method === 'GET') {
      const u = new URL(req.url, 'http://x');
      const name = u.searchParams.get('name');
      if (!name) return sendJSON(res, 400, { error: 'no name' });
      const r = await pool.query('SELECT * FROM dealers WHERE LOWER(name) = LOWER($1) LIMIT 1', [name]);
      return sendJSON(res, 200, { exists: r.rows.length > 0 });
    }

    if (url === '/api/dealer-reviews' && method === 'POST') {
      const b = await parseBody(req);
      if (!b.guest_id || !b.dealer_name || !b.stars) return sendJSON(res, 400, { error: 'Заполните все поля' });
      await pool.query(`INSERT INTO dealer_reviews (guest_id, guest_name, dealer_name, stars, comment) VALUES ($1,$2,$3,$4,$5)`, [b.guest_id, b.guest_name || '', b.dealer_name, parseInt(b.stars), b.comment || '']);
      return sendJSON(res, 200, { ok: true });
    }

    if (url === '/api/dealer-reviews' && method === 'GET') {
      const u = new URL(req.url, 'http://x');
      const guestId = u.searchParams.get('guest_id');
      if (!guestId) return sendJSON(res, 400, { error: 'no guest_id' });
      const r = await pool.query(`SELECT * FROM dealer_reviews WHERE guest_id=$1 ORDER BY created_at DESC LIMIT 20`, [guestId]);
      return sendJSON(res, 200, r.rows);
    }

    // ============================================================
    // ADMIN HOUSE & GUESTS & STATS
    // ============================================================
    if (url === '/api/admin/house/add' && method === 'POST') {
      const b = await parseBody(req);
      if (b.pass !== ADMIN_PASS) return sendJSON(res, 401, { error: 'Нет доступа' });
      const amt = Math.round((parseFloat(b.amount) || 0) * 100) / 100;
      if (amt <= 0) return sendJSON(res, 400, { error: 'Сумма > 0' });
      await pool.query(`INSERT INTO online (date, type, sum, note) VALUES ($1, 'доход', $2, $3)`, [todayStr(), amt, `ADMIN MANUAL: добавление (${b.note || '—'})`]);
      await logAdminAction('treasury_add', null, JSON.stringify({ amount: amt, note: b.note || '' }));
      const house = await getHouseBalance();
      return sendJSON(res, 200, { ok: true, added: amt, treasury: house.balance });
    }
    if (url === '/api/admin/house/remove' && method === 'POST') {
      const b = await parseBody(req);
      if (b.pass !== ADMIN_PASS) return sendJSON(res, 401, { error: 'Нет доступа' });
      const amt = Math.round((parseFloat(b.amount) || 0) * 100) / 100;
      if (amt <= 0) return sendJSON(res, 400, { error: 'Сумма > 0' });
      await pool.query(`INSERT INTO online (date, type, sum, note) VALUES ($1, 'расход', $2, $3)`, [todayStr(), amt, `ADMIN MANUAL: списание (${b.note || '—'})`]);
      await logAdminAction('treasury_remove', null, JSON.stringify({ amount: amt, note: b.note || '' }));
      const house = await getHouseBalance();
      return sendJSON(res, 200, { ok: true, removed: amt, treasury: house.balance });
    }
    if (url === '/api/admin/house/log' && method === 'GET') {
      const u = new URL(req.url, 'http://x');
      if (u.searchParams.get('pass') !== ADMIN_PASS) return sendJSON(res, 401, { error: 'Нет доступа' });
      const limit = Math.min(200, parseInt(u.searchParams.get('limit'), 10) || 50);
      const r = await pool.query(`SELECT id, date, type, sum, note, created_at FROM online ORDER BY id DESC LIMIT $1`, [limit]);
      return sendJSON(res, 200, r.rows);
    }

    if (url === '/api/admin/guest/create' && method === 'POST') {
      const b = await parseBody(req);
      if (b.pass !== ADMIN_PASS) return sendJSON(res, 401, { error: 'Нет доступа' });
      const id = String(b.id || '').trim();
      if (!id) return sendJSON(res, 400, { error: 'Укажите ID' });
      if (id.length > 50) return sendJSON(res, 400, { error: 'ID слишком длинный' });
      if (!/^[A-Za-z0-9_\-\.]+$/.test(id)) return sendJSON(res, 400, { error: 'ID: только латиница, цифры, _ - .' });
      const name = String(b.name || id).trim().slice(0, 100) || id;
      const password = String(b.password || '1234').trim().slice(0, 50) || '1234';
      const rank = String(b.rank || 'Bronze').trim();
      let cardCode = String(b.card_code || '').trim().toUpperCase();
      if (cardCode) {
        const dup = await pool.query('SELECT 1 FROM guests WHERE card_code=$1 LIMIT 1', [cardCode]);
        if (dup.rows.length) return sendJSON(res, 400, { error: 'Этот код карты уже занят' });
      } else {
        cardCode = await generateUniqueCardCode();
      }
      const deposit = Math.round((parseFloat(b.deposit) || 0) * 100) / 100;
      const bonus = Math.round((parseFloat(b.bonus) || 0) * 100) / 100;
      const wagerMult = parseFloat(b.wager) || 5;
      const wagerReq = bonus * wagerMult;
      if (deposit < 0 || bonus < 0) return sendJSON(res, 400, { error: 'Суммы не могут быть отрицательными' });
      const exists = await pool.query('SELECT id FROM guests WHERE id=$1', [id]);
      if (exists.rows.length) return sendJSON(res, 400, { error: 'Игрок с таким ID уже есть' });
      try {
        await pool.query(
          `INSERT INTO guests (id, name, pass, rank, card_code, deposit_balance, bonus_balance, wagering_required, bonus_text)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [id, name, password, rank, cardCode, deposit, bonus, wagerReq, bonus > 0 ? `Бонус при создании (×${wagerMult})` : null]
        );
        if (deposit > 0) await pool.query(`INSERT INTO online (date, type, sum, note) VALUES ($1, 'расход', $2, $3)`, [todayStr(), deposit, `Admin created guest ${id} (deposit)`]);
        if (bonus > 0) await pool.query(`INSERT INTO online (date, type, sum, note) VALUES ($1, 'расход', $2, $3)`, [todayStr(), bonus, `Admin created guest ${id} (bonus)`]);
        await logAdminAction('guest_create', id, JSON.stringify({ card_code: cardCode, rank, deposit, bonus }));
        return sendJSON(res, 200, { ok: true, id, name, rank, card_code: cardCode, password, deposit, bonus, wager_required: wagerReq });
      } catch (e) { return sendJSON(res, 500, { error: e.message }); }
    }

    if (url === '/api/admin/guest/update' && method === 'POST') {
      const b = await parseBody(req);
      if (b.pass !== ADMIN_PASS) return sendJSON(res, 401, { error: 'Нет доступа' });
      const id = String(b.id || '').trim();
      if (!id) return sendJSON(res, 400, { error: 'Укажите ID' });
      const fields = []; const values = []; let i = 1;
      if (b.name !== undefined) { fields.push(`name = $${i++}`); values.push(String(b.name).slice(0, 100)); }
      if (b.password !== undefined) { fields.push(`pass = $${i++}`); values.push(String(b.password).slice(0, 50)); }
      if (b.rank !== undefined) { fields.push(`rank = $${i++}`); values.push(String(b.rank)); }
      if (b.card_code !== undefined) {
        const cc = String(b.card_code).trim().toUpperCase();
        const dup = await pool.query('SELECT 1 FROM guests WHERE card_code=$1 AND id<>$2 LIMIT 1', [cc, id]);
        if (dup.rows.length) return sendJSON(res, 400, { error: 'Код карты уже занят' });
        fields.push(`card_code = $${i++}`); values.push(cc);
      }
      if (!fields.length) return sendJSON(res, 400, { error: 'Нет полей' });
      values.push(id);
      const r = await pool.query(`UPDATE guests SET ${fields.join(', ')} WHERE id = $${i} RETURNING id, name, rank, card_code`, values);
      if (!r.rows.length) return sendJSON(res, 404, { error: 'Игрок не найден' });
      await logAdminAction('guest_update', id, JSON.stringify(b));
      return sendJSON(res, 200, { ok: true, guest: r.rows[0] });
    }

    if (url === '/api/admin/guest/reset-pass' && method === 'POST') {
      const b = await parseBody(req);
      if (b.pass !== ADMIN_PASS) return sendJSON(res, 401, { error: 'Нет доступа' });
      const id = String(b.id || '').trim();
      if (!id) return sendJSON(res, 400, { error: 'Укажите ID' });
      const r = await pool.query(`UPDATE guests SET pass='1234' WHERE id=$1 RETURNING id, card_code`, [id]);
      if (!r.rows.length) return sendJSON(res, 404, { error: 'Игрок не найден' });
      await logAdminAction('guest_reset_pass', id, null);
      return sendJSON(res, 200, { ok: true, id, card_code: r.rows[0].card_code, new_pass: '1234' });
    }

    if (url === '/api/admin/guest/bonus' && method === 'POST') {
      const b = await parseBody(req);
      if (b.pass !== ADMIN_PASS) return sendJSON(res, 401, { error: 'Нет доступа' });
      const amount = Math.round((parseFloat(b.amount) || 0) * 100) / 100;
      if (amount <= 0) return sendJSON(res, 400, { error: 'Сумма > 0' });
      const guestKey = String(b.guest_id || b.nick || '').trim();
      if (!guestKey) return sendJSON(res, 400, { error: 'Укажите ID или имя' });
      const gRes = await pool.query(`SELECT * FROM guests WHERE id=$1 OR LOWER(name) = LOWER($1) OR card_code=$1 LIMIT 1`, [guestKey]);
      if (!gRes.rows.length) return sendJSON(res, 404, { error: 'Игрок не найден' });
      const guest = gRes.rows[0];
      const title = String(b.title || 'Бонус от админа').slice(0, 100);
      const wagerMult = parseFloat(b.wager) || 5;
      const wagerReq = amount * wagerMult;
      await pool.query(`UPDATE guests SET bonus_balance = COALESCE(bonus_balance,0) + $1, wagering_required = COALESCE(wagering_required,0) + $2, bonus_text = $3 WHERE id = $4`, [amount, wagerReq, title, guest.id]);
      await pool.query(`INSERT INTO online (date, type, sum, note) VALUES ($1, 'расход', $2, $3)`, [todayStr(), amount, `Admin bonus "${title}" to ${guest.id}`]);
      await logAdminAction('guest_bonus', guest.id, JSON.stringify({ amount, title, wager: wagerMult }));
      const bal = await getBalance(guest.id);
      return sendJSON(res, 200, { ok: true, guest_id: guest.id, guest_name: guest.name, bonus_added: amount, wagering_required: wagerReq, new_bonus_balance: bal.bonus, new_deposit_balance: bal.deposit, new_total_balance: bal.total });
    }

    if (url === '/api/admin/guest/dossier' && method === 'GET') {
      const u = new URL(req.url, 'http://x');
      if (u.searchParams.get('pass') !== ADMIN_PASS) return sendJSON(res, 401, { error: 'Нет доступа' });
      const id = u.searchParams.get('id');
      if (!id) return sendJSON(res, 400, { error: 'no id' });
      const gq = await pool.query('SELECT * FROM guests WHERE id=$1', [id]);
      if (!gq.rows.length) return sendJSON(res, 404, { error: 'not found' });
      const g = gq.rows[0];
      const fin = (await pool.query(`
        SELECT
          COALESCE(SUM(CASE WHEN type='доход' THEN sum ELSE 0 END),0)::numeric AS income,
          COALESCE(SUM(CASE WHEN type='расход' THEN sum ELSE 0 END),0)::numeric AS expense
        FROM online WHERE note LIKE $1
      `, [`%(${id})%`])).rows[0];
      const income = parseFloat(fin.income) || 0;
      const expense = parseFloat(fin.expense) || 0;
      const net = income - expense;
      const turnover = income + expense;
      const realRtp = turnover > 0 ? expense / turnover : null;
      const betsCount = (await pool.query(`SELECT COUNT(*)::int AS c FROM game_history WHERE guest_id=$1`, [id])).rows[0].c;
      const lastBets = (await pool.query(`SELECT game, bet, result, multiplier, status, created_at FROM game_history WHERE guest_id=$1 ORDER BY created_at DESC LIMIT 20`, [id])).rows;
      const deposits = (await pool.query(`SELECT * FROM deposits WHERE LOWER(nick)=LOWER($1) OR guest_id=$2 ORDER BY id DESC LIMIT 10`, [g.name, id])).rows;
      const withdrawals = (await pool.query(`SELECT * FROM withdrawals WHERE LOWER(nick)=LOWER($1) ORDER BY id DESC LIMIT 10`, [g.name])).rows;
      const bonuses = (await pool.query(`SELECT * FROM admin_actions WHERE action='guest_bonus' AND target=$1 ORDER BY created_at DESC LIMIT 10`, [id])).rows;
      return sendJSON(res, 200, {
        guest: {
          id: g.id, name: g.name, rank: g.rank, points: g.points,
          card_code: g.card_code, deposit_balance: parseFloat(g.deposit_balance) || 0,
          bonus_balance: parseFloat(g.bonus_balance) || 0,
          wagering_required: parseFloat(g.wagering_required) || 0,
          wagering_done: parseFloat(g.wagering_done) || 0,
          first_deposit_bonus_used: Boolean(g.first_deposit_bonus_used),
          rtp: parseFloat(g.rtp) || null,
          session_turnover: parseFloat(g.session_turnover) || 0,
          session_profit: parseFloat(g.session_profit) || 0,
          created_at: g.created_at
        },
        finance: { income, expense, net, turnover, real_rtp: realRtp, expected_loss: net },
        stats: { bets_count: betsCount },
        last_bets: lastBets,
        deposits, withdrawals, bonuses
      });
    }

    if (url === '/api/admin/pending-count' && method === 'GET') {
      const d = (await pool.query(`SELECT COUNT(*)::int AS c FROM deposits WHERE status='pending'`)).rows[0].c;
      const w = (await pool.query(`SELECT COUNT(*)::int AS c FROM withdrawals WHERE status='pending'`)).rows[0].c;
      return sendJSON(res, 200, { deposits: d, withdrawals: w, total: d + w });
    }

    if (url === '/api/guests' && method === 'GET') {
      const r = await pool.query(`
        SELECT id, name, rank, points, visits, bonus_text, bonus_code,
               card_code, bonus_balance, deposit_balance,
               wagering_required, wagering_done, first_deposit_bonus_used, rtp,
               session_turnover, session_profit, last_rtp_update, created_at
        FROM guests ORDER BY id
      `);
      return sendJSON(res, 200, r.rows);
    }

    if (url === '/api/admin/house/stats' && method === 'GET') {
      const r = await pool.query(`SELECT COALESCE(SUM(CASE WHEN type = 'доход' THEN sum ELSE 0 END), 0)::numeric AS income, COALESCE(SUM(CASE WHEN type = 'расход' THEN sum ELSE 0 END), 0)::numeric AS expense FROM online`);
      const income = parseFloat(r.rows[0].income) || 0;
      const expense = parseFloat(r.rows[0].expense) || 0;
      return sendJSON(res, 200, { treasury: income - expense, today: { turnover: income + expense, expense } });
    }

    if (url === '/api/admin/rtp-check' && method === 'GET') {
      const u = new URL(req.url, 'http://x');
      const guestId = u.searchParams.get('id');
      if (guestId) {
        const r = await pool.query('SELECT rtp, session_profit, session_turnover FROM guests WHERE id=$1', [guestId]);
        return sendJSON(res, 200, r.rows[0] || {});
      }
      const r = await pool.query(`SELECT COALESCE(SUM(CASE WHEN type='доход' THEN sum ELSE 0 END), 0)::numeric AS income, COALESCE(SUM(CASE WHEN type='расход' THEN sum ELSE 0 END), 0)::numeric AS expense FROM online`);
      const income = parseFloat(r.rows[0].income) || 0;
      const expense = parseFloat(r.rows[0].expense) || 0;
      const turnover = income + expense;
      const realRTP = turnover > 0 ? expense / turnover : 0;
      return sendJSON(res, 200, { turnover, expense, income, real_rtp: Math.round(realRTP * 10000) / 100 + '%', house_edge: Math.round((1 - realRTP) * 10000) / 100 + '%' });
    }

    if (url === '/api/admin/promos' && method === 'GET') {
      const r = await pool.query('SELECT * FROM promo_codes ORDER BY id DESC');
      return sendJSON(res, 200, r.rows);
    }
    if (url === '/api/admin/promo/create' && method === 'POST') {
      const b = await parseBody(req);
      if (b.pass !== ADMIN_PASS) return sendJSON(res, 401, { error: 'Нет доступа' });
      const code = String(b.code || '').trim().toUpperCase();
      const value = parseFloat(b.value) || 0;
      if (code.length < 3) return sendJSON(res, 400, { error: 'Короткий код' });
      if (value <= 0) return sendJSON(res, 400, { error: 'Сумма > 0' });
      try {
        const r = await pool.query(`INSERT INTO promo_codes (code, type, value, min_deposit, max_uses, used_count, active) VALUES ($1, 'deposit_bonus', $2, $3, $4, 0, TRUE) RETURNING *`, [code, value, parseFloat(b.min_deposit) || 0, parseInt(b.max_uses) || 0]);
        await logAdminAction('promo_create', code, JSON.stringify({ value }));
        return sendJSON(res, 200, { ok: true, promo: r.rows[0] });
      } catch (e) {
        if (e.code === '23505') return sendJSON(res, 400, { error: 'Такой код уже есть' });
        return sendJSON(res, 500, { error: e.message });
      }
    }

    if (url === '/api/admin/history' && method === 'GET') {
      const r = await pool.query(`SELECT game, player_name, bet, result, multiplier, created_at FROM game_history ORDER BY created_at DESC LIMIT 100`);
      return sendJSON(res, 200, r.rows);
    }

    // ============================================================
    // DEALER LOGIN & ROULETTE / BLACKJACK / BACCARAT
    // ============================================================
    if (url === '/api/dealer/login' && method === 'POST') {
      const { login, pass } = await parseBody(req);
      if (!login || !pass) return sendJSON(res, 400, { error: 'Введите данные' });
      const r = await pool.query('SELECT * FROM dealers WHERE login=$1 AND pass=$2', [login, pass]);
      if (!r.rows.length) return sendJSON(res, 401, { error: 'Неверный логин или пароль' });
      return sendJSON(res, 200, { ok: true, dealer: { id: r.rows[0].id, name: r.rows[0].name } });
    }

    if (url === '/api/dealer/roulette/open' && method === 'POST') {
      const b = await parseBody(req);
      const dealerName = String(b.dealer_name || 'Дилер').slice(0, 100);
      await pool.query(`UPDATE roulette_rounds SET status='closed', closed_at=NOW() WHERE status='open'`);
      const r = await pool.query(`INSERT INTO roulette_rounds (status) VALUES ('open') RETURNING id, opened_at`);
      return sendJSON(res, 200, { ok: true, round_id: r.rows[0].id, dealer: dealerName, seconds: 30 });
    }

    if (url === '/api/dealer/roulette/close' && method === 'POST') {
      const b = await parseBody(req);
      const roundId = parseInt(b.round_id) || 0;
      if (!roundId) return sendJSON(res, 400, { error: 'no round_id' });
      const r = await pool.query(`UPDATE roulette_rounds SET status='closed', closed_at=NOW() WHERE id=$1 AND status='open' RETURNING id`, [roundId]);
      if (!r.rows.length) return sendJSON(res, 400, { error: 'Раунд не открыт' });
      const cnt = await pool.query(`SELECT COUNT(*)::int AS c, COALESCE(SUM(amount),0) AS s FROM roulette_bets WHERE round_id=$1`, [roundId]);
      return sendJSON(res, 200, { ok: true, round_id: roundId, bets_count: cnt.rows[0].c, total_amount: parseFloat(cnt.rows[0].s) });
    }

    if (url === '/api/roulette/bet' && method === 'POST') {
      const b = await parseBody(req);
      const guestId = String(b.guest_id || '').trim();
      const betType = String(b.bet_type || '').trim();
      const betValue = b.bet_value != null ? String(b.bet_value) : null;
      const amount = Math.round((parseFloat(b.amount) || 0) * 100) / 100;
      const allowed = ['straight','red','black','even','odd','low','mid','high'];
      if (!guestId) return sendJSON(res, 400, { error: 'Войдите' });
      if (!allowed.includes(betType)) return sendJSON(res, 400, { error: 'Неверный тип ставки' });
      if (amount < 1) return sendJSON(res, 400, { error: 'Мин 1 ₽' });
      if (betType === 'straight') {
        const n = parseInt(betValue);
        if (isNaN(n) || n < 0 || n > 36) return sendJSON(res, 400, { error: 'Число 0-36' });
      }
      const roundQ = await pool.query(`SELECT * FROM roulette_rounds WHERE status='open' ORDER BY id DESC LIMIT 1`);
      if (!roundQ.rows.length) return sendJSON(res, 400, { error: 'Раунд не открыт' });
      const round = roundQ.rows[0];
      const debited = await debitBet(guestId, amount);
      if (!debited || debited.error) {
        if (debited && debited.error === 'not_found') return sendJSON(res, 404, { error: 'Гость не найден' });
        return sendJSON(res, 400, { error: 'Недостаточно средств' });
      }
      const r = await pool.query(`INSERT INTO roulette_bets (round_id, guest_id, bet_type, bet_value, amount) VALUES ($1,$2,$3,$4,$5) RETURNING id`, [round.id, guestId, betType, betValue, amount]);
      await pool.query(`INSERT INTO online (date, type, sum, note) VALUES ($1,'доход',$2,$3)`, [todayStr(), amount, `Roulette bet #${round.id} ${betType} (${guestId})`]);
      const bal = await getBalance(guestId);
      return sendJSON(res, 200, { ok: true, bet_id: r.rows[0].id, round_id: round.id, balance: bal.total, deposit_balance: bal.deposit, bonus_balance: bal.bonus });
    }

    if (url === '/api/roulette/state' && method === 'GET') {
      const u = new URL(req.url, 'http://x');
      const guestId = u.searchParams.get('guest_id') || '';
      const roundQ = await pool.query(`SELECT * FROM roulette_rounds ORDER BY id DESC LIMIT 1`);
      const round = roundQ.rows[0] || null;
      let myBets = [];
      if (round && guestId) {
        const b = await pool.query(`SELECT id, bet_type, bet_value, amount, win, status FROM roulette_bets WHERE round_id=$1 AND guest_id=$2`, [round.id, guestId]);
        myBets = b.rows;
      }
      const hist = await pool.query(`SELECT result_number, result_color FROM roulette_rounds WHERE status='settled' ORDER BY id DESC LIMIT 10`);
      return sendJSON(res, 200, {
        round: round ? {
          id: round.id, status: round.status,
          result_number: round.result_number, result_color: round.result_color,
          opened_at: round.opened_at, closed_at: round.closed_at
        } : null,
        my_bets: myBets,
        history: hist.rows
      });
    }

    if (url === '/api/dealer/roulette/result' && method === 'POST') {
      const b = await parseBody(req);
      const num = parseInt(b.number);
      if (isNaN(num) || num < 0 || num > 36) return sendJSON(res, 400, { error: 'Число 0-36' });
      const dealerName = String(b.dealer_name || 'Дилер').slice(0, 100);
      const color = getRouletteColor(num);
      const roundQ = await pool.query(`SELECT * FROM roulette_rounds WHERE status='closed' ORDER BY id DESC LIMIT 1`);
      if (!roundQ.rows.length) return sendJSON(res, 400, { error: 'Нет закрытого раунда. Сначала откройте и закройте ставки.' });
      const round = roundQ.rows[0];
      try {
        await pool.query(`UPDATE roulette_rounds SET status='settled', result_number=$1, result_color=$2, settled_at=NOW() WHERE id=$3`, [num, color, round.id]);
        await pool.query(`INSERT INTO roulette_sessions (dealer, nick, bet_type, bet, win, won, date, result_number, result_color) VALUES ($1, '', 'manual', 0, 0, 0, $2, $3, $4)`, [dealerName, todayStr(), num, color]);
        const bets = await pool.query(`SELECT * FROM roulette_bets WHERE round_id=$1 AND status='pending'`, [round.id]);
        let totalPaid = 0, winners = 0;
        for (const bet of bets.rows) {
          const amt = parseFloat(bet.amount) || 0;
          const win = Math.round(calcRoulettePayout(bet.bet_type, bet.bet_value, amt, num) * 100) / 100;
          await pool.query(`UPDATE roulette_bets SET win=$1, status=$2 WHERE id=$3`, [win, win > 0 ? 'won' : 'lost', bet.id]);
          if (win > 0) {
            await creditWin(bet.guest_id, win, amt);
            await recordSession(bet.guest_id, amt, win);
            totalPaid += win; winners++;
          }
          const net = amt - win;
          await pool.query(`INSERT INTO online (date, type, sum, note) VALUES ($1, $2, $3, $4)`, [todayStr(), net >= 0 ? 'доход' : 'расход', Math.abs(net), `Roulette #${round.id} ${bet.bet_type} (${bet.guest_id})`]);
        }
        return sendJSON(res, 200, { ok: true, round_id: round.id, number: num, color, total_bets: bets.rows.length, winners, total_paid: totalPaid });
      } catch (e) {
        return sendJSON(res, 500, { error: e.message });
      }
    }

    if (url === '/api/dealer/roulette/history' && method === 'GET') {
      const u = new URL(req.url, 'http://x');
      const limit = Math.min(50, parseInt(u.searchParams.get('limit'), 10) || 20);
      try {
        const r = await pool.query(`SELECT id, result_number, result_color, dealer, date, created_at FROM roulette_sessions WHERE result_number IS NOT NULL ORDER BY id DESC LIMIT $1`, [limit]);
        return sendJSON(res, 200, r.rows.map(row => ({ id: row.id, number: row.result_number, color: row.result_color, dealer: row.dealer, created_at: row.created_at })));
      } catch (e) { return sendJSON(res, 200, []); }
    }

    if (url === '/api/roulette/history' && method === 'GET') {
      const u = new URL(req.url, 'http://x');
      const limit = Math.min(20, parseInt(u.searchParams.get('limit'), 10) || 10);
      try {
        const r = await pool.query(`SELECT id, result_number, result_color, dealer, date, created_at FROM roulette_sessions WHERE result_number IS NOT NULL ORDER BY id DESC LIMIT $1`, [limit]);
        return sendJSON(res, 200, r.rows.map(row => ({ id: row.id, result_number: row.result_number, result_color: row.result_color, dealer: row.dealer, created_at: row.created_at })));
      } catch (e) { return sendJSON(res, 200, []); }
    }

    if (url === '/api/dealer/blackjack/result' && method === 'POST') {
      const b = await parseBody(req);
      const result = String(b.result || '').toLowerCase();
      if (!['win', 'lose', 'push'].includes(result)) return sendJSON(res, 400, { error: 'result: win/lose/push' });
      const bet = Math.max(0, parseFloat(b.bet) || 0);
      const playerNick = String(b.player_nick || 'Игрок').slice(0, 100);
      const dealerName = String(b.dealer_name || 'Дилер').slice(0, 100);
      let win = 0;
      if (result === 'win') win = bet * 2;
      else if (result === 'push') win = bet;
      try {
        const r = await pool.query(`INSERT INTO blackjack_sessions (dealer, player_nick, bet, win, result) VALUES ($1, $2, $3, $4, $5) RETURNING id`, [dealerName, playerNick, bet, win, result]);
        return sendJSON(res, 200, { ok: true, id: r.rows[0].id, result, bet, win });
      } catch (e) { return sendJSON(res, 500, { error: e.message }); }
    }

    if (url === '/api/dealer/blackjack/history' && method === 'GET') {
      const u = new URL(req.url, 'http://x');
      const limit = Math.min(50, parseInt(u.searchParams.get('limit'), 10) || 20);
      try {
        const r = await pool.query(`SELECT id, dealer, player_nick, bet, win, result, created_at FROM blackjack_sessions ORDER BY id DESC LIMIT $1`, [limit]);
        return sendJSON(res, 200, r.rows);
      } catch (e) { return sendJSON(res, 200, []); }
    }

    if (url === '/api/dealer/baccarat/result' && method === 'POST') {
      const b = await parseBody(req);
      const result = String(b.result || '').toLowerCase();
      if (!['player', 'banker', 'tie'].includes(result)) return sendJSON(res, 400, { error: 'result: player/banker/tie' });
      const betPlayer = Math.max(0, parseFloat(b.bet_player) || 0);
      const betBanker = Math.max(0, parseFloat(b.bet_banker) || 0);
      const betTie = Math.max(0, parseFloat(b.bet_tie) || 0);
      const playerNick = String(b.player_nick || 'Игрок').slice(0, 100);
      const dealerName = String(b.dealer_name || 'Дилер').slice(0, 100);
      let bet = betPlayer + betBanker + betTie;
      let win = 0;
      if (result === 'player') win = betPlayer * 2;
      else if (result === 'banker') win = betBanker * 1.95;
      else if (result === 'tie') win = betTie * 9;
      try {
        const r = await pool.query(`INSERT INTO baccarat_sessions (dealer, player_nick, bet, win, result, bet_type) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`, [dealerName, playerNick, bet, win, result, 'player_banker_tie']);
        return sendJSON(res, 200, { ok: true, id: r.rows[0].id, result, bet, win });
      } catch (e) { return sendJSON(res, 500, { error: e.message }); }
    }

    if (url === '/api/dealer/baccarat/history' && method === 'GET') {
      const u = new URL(req.url, 'http://x');
      const limit = Math.min(50, parseInt(u.searchParams.get('limit'), 10) || 20);
      try {
        const r = await pool.query(`SELECT id, dealer, player_nick, bet, win, result, created_at FROM baccarat_sessions ORDER BY id DESC LIMIT $1`, [limit]);
        return sendJSON(res, 200, r.rows);
      } catch (e) { return sendJSON(res, 200, []); }
    }

    // ============================================================
    // STATIC
    // ============================================================
    let file = url === '/' ? '/index.html' : decodeURIComponent(url);
    const safeRelative = path.normalize(file).replace(/^(\.\.[\/\\])+/, '').replace(/^[\/\\]+/, '');
    const filePath = path.join(__dirname, safeRelative);
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('Not found'); return;
    }
    const ext = path.extname(filePath).toLowerCase();
    const mime = {
      '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
      '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
      '.json': 'application/json; charset=utf-8', '.woff': 'font/woff', '.woff2': 'font/woff2'
    }[ext] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': mime });
    fs.createReadStream(filePath).pipe(res);
    return;

  } catch (e) {
    console.error('Ошибка сервера:', e.message);
    try { sendJSON(res, 500, { error: e.message }); } catch(err) {}
  }
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`🚀 Сервер на порту ${PORT}`);
});
