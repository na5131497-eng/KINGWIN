const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const tls = require('tls');
const net = require('net');

let PgPool = null;
try {
  ({ Pool: PgPool } = require('pg'));
} catch (_) {
  PgPool = null;
}

const PORT = Number(process.env.PORT || 3000);
const ROOT_DIR = __dirname;
const ADMIN_PASS = process.env.ADMIN_PASS || '56UpahoS';

const MIN_TABLE_BET = 20;
const MAX_TABLE_BET = 100;
const DEALER_WIN_PAYOUT = 0.78;
const PLAYER_WITHDRAW_FEE_RATE = 0.07;
const EMPTY_CASHBOX_MSG = 'Касса пуста, обратитесь к администратору';

let DATABASE_URL =
  process.env.DATABASE_URL ||
  process.env.NEON_DATABASE_URL ||
  'postgresql://neondb_owner:npg_ClW25VuNgUSc@ep-delicate-sea-beqrez4i.c-9.us-east-2.aws.neon.tech/neondb?sslmode=require';

if (DATABASE_URL && DATABASE_URL.includes('sslmode=require')) {
  DATABASE_URL = DATABASE_URL.replace('sslmode=require', 'sslmode=verify-full');
}
if (DATABASE_URL && !DATABASE_URL.includes('sslmode=')) {
  DATABASE_URL += (DATABASE_URL.includes('?') ? '&' : '?') + 'sslmode=verify-full';
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2'
};

const ALLOWED_MODES = new Set([
  'miner',
  'crash',
  'plinko',
  'ether_forge',
  'slots',
  'cases',
  'roulette',
  'blackjack',
  'baccarat',
  'home',
  'bonus',
  'promo'
]);

function todayStr() {
  return new Date().toISOString().slice(0, 10);
}

function roundMoney(val) {
  const num = Number(val);
  if (!Number.isFinite(num)) return 0;
  return Number(num.toFixed(2));
}

function sqlEscapeLiteral(val) {
  if (val === null || val === undefined) return 'NULL';
  if (typeof val === 'boolean') return val ? 'TRUE' : 'FALSE';
  if (typeof val === 'number' && Number.isFinite(val)) return String(val);
  if (typeof val === 'object') return "'" + JSON.stringify(val).replace(/'/g, "''") + "'";
  return "'" + String(val).replace(/'/g, "''") + "'";
}

function formatSql(sql, params = []) {
  let idx = 0;
  return sql.replace(/\$(\d+)/g, (_, numStr) => {
    const pos = Number(numStr) - 1;
    const v = pos >= 0 && pos < params.length ? params[pos] : params[idx++];
    return sqlEscapeLiteral(v);
  });
}

// ============================================================
// WIRE-КЛИЕНТ POSTGRESQL (SCRAM-SHA-256 / MD5 / PASSWORD)
// ============================================================
function parsePgConnectionString(connStr) {
  const u = new URL(connStr);
  const sslmode = (u.searchParams.get('sslmode') || '').toLowerCase();
  const useSsl = sslmode !== 'disable';
  return {
    host: u.hostname,
    port: Number(u.port || 5432),
    database: decodeURIComponent((u.pathname || '/neondb').replace(/^\/+/, '') || 'neondb'),
    user: decodeURIComponent(u.username || ''),
    password: decodeURIComponent(u.password || ''),
    ssl: useSsl
  };
}

function encodePgStartup(user, database) {
  const parts = [];
  function pushStr(s) {
    parts.push(Buffer.from(s + '\0', 'utf8'));
  }
  const proto = Buffer.alloc(4);
  proto.writeInt32BE(196608, 0);
  parts.push(proto);
  pushStr('user');
  pushStr(user);
  pushStr('database');
  pushStr(database);
  parts.push(Buffer.from('\0', 'utf8'));
  const body = Buffer.concat(parts);
  const len = Buffer.alloc(4);
  len.writeInt32BE(body.length + 4, 0);
  return Buffer.concat([len, body]);
}

function encodePgMsg(typeChar, payloadBuf = Buffer.alloc(0)) {
  const out = Buffer.alloc(1 + 4 + payloadBuf.length);
  out.write(typeChar, 0, 'latin1');
  out.writeInt32BE(4 + payloadBuf.length, 1);
  payloadBuf.copy(out, 5);
  return out;
}

function encodePgQuery(sql) {
  return encodePgMsg('Q', Buffer.from(sql + '\0', 'utf8'));
}

function encodePgPassword(password) {
  return encodePgMsg('p', Buffer.from(password + '\0', 'utf8'));
}

function encodePgMd5Password(user, password, saltBuf) {
  const inner = crypto.createHash('md5').update(password + user).digest('hex');
  const outer = crypto
    .createHash('md5')
    .update(Buffer.concat([Buffer.from(inner, 'utf8'), saltBuf]))
    .digest('hex');
  return encodePgMsg('p', Buffer.from('md5' + outer + '\0', 'utf8'));
}

function encodePgSaslInitial(mechanism, clientFirst) {
  const mechBuf = Buffer.from(mechanism + '\0', 'utf8');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeInt32BE(clientFirst.length, 0);
  return encodePgMsg('p', Buffer.concat([mechBuf, lenBuf, clientFirst]));
}

function encodePgSaslResponse(clientFinal) {
  return encodePgMsg('p', clientFinal);
}

class WirePgClient {
  constructor(cfg) {
    this.cfg = cfg;
    this.socket = null;
    this.buf = Buffer.alloc(0);
    this.ready = false;
    this.queue = Promise.resolve();
    this.sasl = null;
    this._current = null;
  }

  connect() {
    return new Promise((resolve, reject) => {
      const onError = (err) => reject(err);
      const rawSocket = net.connect(this.cfg.port, this.cfg.host);
      rawSocket.once('error', onError);

      const startWire = (stream) => {
        this.socket = stream;
        stream.removeListener('error', onError);
        stream.on('error', (err) => console.error('PG socket error:', err.message));
        stream.on('data', (chunk) => this._onData(chunk, resolve, reject));
        stream.write(encodePgStartup(this.cfg.user, this.cfg.database));
      };

      if (this.cfg.ssl) {
        rawSocket.once('connect', () => {
          const sslReq = Buffer.alloc(8);
          sslReq.writeInt32BE(8, 0);
          sslReq.writeInt32BE(80877103, 4);
          rawSocket.write(sslReq);
          rawSocket.once('data', (resp) => {
            if (resp && resp.length > 0 && resp[0] === 0x4e) {
              startWire(rawSocket);
              return;
            }
            const tlsSocket = tls.connect({
              socket: rawSocket,
              servername: this.cfg.host,
              rejectUnauthorized: false
            });
            tlsSocket.once('error', reject);
            tlsSocket.once('secureConnect', () => startWire(tlsSocket));
          });
        });
      } else {
        rawSocket.once('connect', () => startWire(rawSocket));
      }
    });
  }

  _onData(chunk, connectResolve, connectReject) {
    this.buf = Buffer.concat([this.buf, chunk]);
    while (this.buf.length >= 5) {
      const type = String.fromCharCode(this.buf[0]);
      const msgLen = this.buf.readInt32BE(1);
      if (this.buf.length < 1 + msgLen) break;
      const payload = this.buf.slice(5, 1 + msgLen);
      this.buf = this.buf.slice(1 + msgLen);
      this._handleMessage(type, payload, connectResolve, connectReject);
    }
  }

  _handleMessage(type, payload, connectResolve, connectReject) {
    if (type === 'R') {
      const authCode = payload.readInt32BE(0);
      if (authCode === 3) {
        this.socket.write(encodePgPassword(this.cfg.password));
      } else if (authCode === 5) {
        const salt = payload.slice(4, 8);
        this.socket.write(encodePgMd5Password(this.cfg.user, this.cfg.password, salt));
      } else if (authCode === 10) {
        const nonce = crypto.randomBytes(18).toString('base64');
        const clientFirstBare = `n=${this.cfg.user},r=${nonce}`;
        const clientFirst = Buffer.from(`n,,${clientFirstBare}`, 'utf8');
        this.sasl = { nonce, clientFirstBare };
        this.socket.write(encodePgSaslInitial('SCRAM-SHA-256', clientFirst));
      } else if (authCode === 11 && this.sasl) {
        const serverFirst = payload.slice(4).toString('utf8');
        const parts = Object.fromEntries(
          serverFirst.split(',').map((kv) => {
            const idx = kv.indexOf('=');
            return [kv.slice(0, idx), kv.slice(idx + 1)];
          })
        );
        const salt = Buffer.from(parts.s, 'base64');
        const iter = Number(parts.i);
        const rNonce = parts.r;
        const saltedPassword = crypto.pbkdf2Sync(this.cfg.password, salt, iter, 32, 'sha256');
        const clientKey = crypto.createHmac('sha256', saltedPassword).update('Client Key').digest();
        const storedKey = crypto.createHash('sha256').update(clientKey).digest();
        const clientFinalWithoutProof = `c=biws,r=${rNonce}`;
        const authMessage = `${this.sasl.clientFirstBare},${serverFirst},${clientFinalWithoutProof}`;
        const clientSignature = crypto.createHmac('sha256', storedKey).update(authMessage).digest();
        const clientProof = Buffer.alloc(clientKey.length);
        for (let i = 0; i < clientKey.length; i++) {
          clientProof[i] = clientKey[i] ^ clientSignature[i];
        }
        const clientFinal = Buffer.from(
          `${clientFinalWithoutProof},p=${clientProof.toString('base64')}`,
          'utf8'
        );
        this.socket.write(encodePgSaslResponse(clientFinal));
      } else if (authCode === 12) {
        this.sasl = null;
      }
      return;
    }

    if (type === 'E') {
      const errMsg = this._parseError(payload);
      if (!this.ready && connectReject) {
        connectReject(new Error(errMsg));
      } else if (this._current) {
        const cur = this._current;
        this._current = null;
        cur.reject(new Error(errMsg));
      }
      return;
    }

    if (type === 'T' && this._current) {
      const fieldCount = payload.readInt16BE(0);
      let off = 2;
      const fields = [];
      for (let i = 0; i < fieldCount; i++) {
        const endName = payload.indexOf(0, off);
        const name = payload.slice(off, endName).toString('utf8');
        off = endName + 1 + 18;
        fields.push({ name });
      }
      this._current.fields = fields;
      return;
    }

    if (type === 'D' && this._current) {
      const colCount = payload.readInt16BE(0);
      let off = 2;
      const row = {};
      for (let i = 0; i < colCount; i++) {
        const len = payload.readInt32BE(off);
        off += 4;
        const colName = (this._current.fields[i] && this._current.fields[i].name) || `col_${i}`;
        if (len < 0) {
          row[colName] = null;
        } else {
          row[colName] = payload.slice(off, off + len).toString('utf8');
          off += len;
        }
      }
      this._current.rows.push(row);
      return;
    }

    if (type === 'Z') {
      if (!this.ready) {
        this.ready = true;
        if (connectResolve) connectResolve();
      } else if (this._current) {
        const cur = this._current;
        this._current = null;
        cur.resolve({ rows: cur.rows });
      }
    }
  }

  _parseError(payload) {
    let off = 0;
    let msg = 'PostgreSQL error';
    while (off < payload.length) {
      const code = String.fromCharCode(payload[off]);
      off += 1;
      if (!code || code === '\0') break;
      const end = payload.indexOf(0, off);
      if (end === -1) break;
      const val = payload.slice(off, end).toString('utf8');
      if (code === 'M') msg = val;
      off = end + 1;
    }
    return msg;
  }

  query(sql, params = []) {
    const formatted = formatSql(sql, params);
    this.queue = this.queue.then(
      () =>
        new Promise((resolve, reject) => {
          this._current = { fields: [], rows: [], resolve, reject };
          this.socket.write(encodePgQuery(formatted));
        }),
      () =>
        new Promise((resolve, reject) => {
          this._current = { fields: [], rows: [], resolve, reject };
          this.socket.write(encodePgQuery(formatted));
        })
    );
    return this.queue;
  }
}

let db = null;

async function createDbAdapter() {
  if (!DATABASE_URL) {
    throw new Error('Не задана переменная окружения DATABASE_URL для подключения к Neon');
  }
  if (PgPool) {
    const pool = new PgPool({
      connectionString: DATABASE_URL,
      ssl: { rejectUnauthorized: false },
      connectionTimeoutMillis: 15000,
      idleTimeoutMillis: 30000,
      max: 10
    });
    pool.on('error', (err) => console.error('PG Pool error:', err.message));
    await pool.query('SELECT 1');
    return {
      query: (sql, params = []) => pool.query(sql, params),
      async withTransaction(fn) {
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          const res = await fn((sql, params = []) => client.query(sql, params));
          await client.query('COMMIT');
          return res;
        } catch (err) {
          try {
            await client.query('ROLLBACK');
          } catch (_) {}
          throw err;
        } finally {
          client.release();
        }
      }
    };
  }

  const wire = new WirePgClient(parsePgConnectionString(DATABASE_URL));
  await wire.connect();
  let txLock = Promise.resolve();
  return {
    query: (sql, params = []) => wire.query(sql, params),
    async withTransaction(fn) {
      txLock = txLock.then(async () => {
        await wire.query('BEGIN');
        try {
          const res = await fn((sql, params = []) => wire.query(sql, params));
          await wire.query('COMMIT');
          return res;
        } catch (err) {
          try {
            await wire.query('ROLLBACK');
          } catch (_) {}
          throw err;
        }
      });
      return txLock;
    }
  };
}

// ============================================================
// КОД КАРТЫ, АУДИТ, RTP, ДЖЕКПОТ И СЧЁТ ДИЛЕРА
// ============================================================
function generateCardCode() {
  const seg = () => Math.floor(1000 + Math.random() * 9000);
  return `${seg()}-${seg()}-${seg()}-${seg()}`;
}

async function generateUniqueCardCode(qFn = null) {
  const q = qFn || ((sql, p) => db.query(sql, p));
  for (let i = 0; i < 20; i++) {
    const code = generateCardCode();
    const r = await q('SELECT 1 FROM guests WHERE card_code=$1 LIMIT 1', [code]);
    if (!r.rows.length) return code;
  }
  return `KW-${Date.now().toString().slice(-8)}`;
}

async function logAdminAction(action, target, details) {
  try {
    await db.query(
      `INSERT INTO admin_actions (action, target, details) VALUES ($1,$2,$3)`,
      [action, target || null, details || null]
    );
  } catch (_) {}
}

function getProvidedPass(req, body = {}) {
  const u = new URL(req.url || '/', 'http://x');
  return String(
    body.pass ||
    body.admin_pass ||
    u.searchParams.get('pass') ||
    req.headers['x-admin-pass'] ||
    ''
  ).trim();
}

function isAdminAuthorized(req, body = {}) {
  return getProvidedPass(req, body) === ADMIN_PASS;
}

const BASE_RTP = 0.80;
const MIN_RTP = 0.50;
const FEEDBACK_K = 0.5;
const MAX_WIN = 5000;
const DRAIN_RTP_MAX = 0.95;

async function getHouseBalance(qFn = null) {
  const q = qFn || ((sql, p) => db.query(sql, p));
  try {
    const r = await q(`
      SELECT
        COALESCE(SUM(CASE WHEN type='доход' THEN sum ELSE 0 END),0)::numeric AS income,
        COALESCE(SUM(CASE WHEN type='расход' THEN sum ELSE 0 END),0)::numeric AS expense
      FROM online
    `);
    const income = parseFloat(r.rows[0].income) || 0;
    const expense = parseFloat(r.rows[0].expense) || 0;
    return { income, expense, balance: roundMoney(income - expense) };
  } catch (_) {
    return { income: 0, expense: 0, balance: 0 };
  }
}

async function ensureDealerAccount(qFn, dealerNick) {
  const q = qFn || ((sql, p) => db.query(sql, p));
  const cleanName = String(dealerNick || 'Дилер').trim().slice(0, 64) || 'Дилер';
  const key = cleanName.toLowerCase();
  await q(
    `INSERT INTO dealer_accounts (dealer_key, dealer_name, balance, wins_count, tips_total)
     VALUES ($1, $2, 0, 0, 0)
     ON CONFLICT (dealer_key) DO UPDATE SET dealer_name = EXCLUDED.dealer_name`,
    [key, cleanName]
  );
  const r = await q(`SELECT * FROM dealer_accounts WHERE dealer_key=$1 LIMIT 1`, [key]);
  return r.rows[0];
}

async function ensureGuestByNick(qFn, nick) {
  const q = qFn || ((sql, p) => db.query(sql, p));
  const clean = String(nick || 'Игрок').trim().slice(0, 64) || 'Игрок';
  const existing = await q(
    `SELECT id, name FROM guests WHERE LOWER(id)=LOWER($1) OR LOWER(name)=LOWER($1) LIMIT 1`,
    [clean]
  );
  if (existing.rows.length) return existing.rows[0].id;
  const code = await generateUniqueCardCode(q);
  await q(
    `INSERT INTO guests (id, name, pass, rank, card_code, points, deposit_balance, bonus_balance)
     VALUES ($1, $2, '1234', 'Bronze', $3, 0, 0, 0)
     ON CONFLICT (id) DO NOTHING`,
    [clean, clean, code]
  );
  return clean;
}

async function applyDrain(rtp, qFn = null) {
  const house = await getHouseBalance(qFn);
  if (house.balance >= 0) return rtp;
  const deficit = Math.abs(house.balance);
  const boost = Math.min(0.15, (deficit / 1000) * 0.15);
  return Math.min(DRAIN_RTP_MAX, Math.max(rtp, rtp + boost));
}

async function getPlayerRTP(guestId, qFn = null) {
  const q = qFn || ((sql, p) => db.query(sql, p));
  const r = await q('SELECT rtp, session_profit, session_turnover FROM guests WHERE id=$1', [guestId]);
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
  rtp = await applyDrain(rtp, q);
  try {
    await q('UPDATE guests SET rtp=$1, last_rtp_update=NOW() WHERE id=$2', [rtp, guestId]);
  } catch (_) {}
  return rtp;
}

async function recordSession(guestId, bet, win, qFn = null) {
  const q = qFn || ((sql, p) => db.query(sql, p));
  try {
    await q(
      `UPDATE guests
       SET session_turnover = COALESCE(session_turnover,0) + $1,
           session_profit = COALESCE(session_profit,0) + $2
       WHERE id=$3`,
      [bet, win - bet, guestId]
    );
  } catch (_) {}
}

const JACKPOT_BASE = 1000;
const JACKPOT_CONTRIBUTION = 0.01;

async function addToJackpot(amount, qFn = null) {
  const q = qFn || ((sql, p) => db.query(sql, p));
  try {
    const contribute = Math.round(amount * JACKPOT_CONTRIBUTION * 100) / 100;
    if (contribute <= 0) return;
    await q(`UPDATE jackpot SET amount = amount + $1 WHERE id = 1`, [contribute]);
  } catch (e) {
    console.error('jackpot add error:', e.message);
  }
}

async function getJackpotAmount() {
  try {
    const r = await db.query('SELECT amount FROM jackpot WHERE id = 1');
    return parseFloat(r.rows[0].amount) || JACKPOT_BASE;
  } catch (_) {
    return JACKPOT_BASE;
  }
}

// ============================================================
// ЕДИНЫЙ БАЛАНС (ТРАНЗАКЦИОННАЯ СИНХРОНИЗАЦИЯ GUESTS + KW_USERS)
// ============================================================
function hashPassword(password, salt) {
  return crypto.scryptSync(String(password), salt, 64).toString('hex');
}

function safeJsonArray(raw) {
  try {
    const parsed = JSON.parse(raw || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch (_) {
    return [];
  }
}

async function ensurePlayerRecords(q, guestId, fallbackName = null) {
  const id = String(guestId || '').trim();
  if (!id) return false;
  const gRes = await q('SELECT * FROM guests WHERE id=$1 LIMIT 1 FOR UPDATE', [id]);
  const uRes = await q('SELECT * FROM kw_users WHERE id=$1 LIMIT 1 FOR UPDATE', [id]);

  if (!gRes.rows.length && !uRes.rows.length) return false;

  if (!gRes.rows.length && uRes.rows.length) {
    const u = uRes.rows[0];
    const code = await generateUniqueCardCode(q);
    await q(
      `INSERT INTO guests (id, name, pass, rank, card_code, deposit_balance, bonus_balance)
       VALUES ($1, $2, '1234', 'Bronze', $3, $4, 0) ON CONFLICT (id) DO NOTHING`,
      [id, u.name || fallbackName || id, code, roundMoney(u.balance)]
    );
  } else if (gRes.rows.length && !uRes.rows.length) {
    const g = gRes.rows[0];
    const total = roundMoney((parseFloat(g.deposit_balance) || 0) + (parseFloat(g.bonus_balance) || 0));
    const salt = crypto.randomBytes(16).toString('hex');
    const pwHash = hashPassword(String(g.pass || '1234'), salt);
    await q(
      `INSERT INTO kw_users (id, username_key, name, salt, password_hash, balance, ops_json, bets_json, promos_json, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, '[]', '[]', '[]', $7) ON CONFLICT (id) DO NOTHING`,
      [id, id.toLowerCase(), g.name || fallbackName || id, salt, pwHash, total, Date.now()]
    );
  }
  return true;
}

async function readBalanceSnapshot(q, guestId) {
  const r = await q(
    'SELECT deposit_balance, bonus_balance, wagering_required, wagering_done, first_deposit_bonus_used FROM guests WHERE id=$1 LIMIT 1',
    [guestId]
  );
  if (!r.rows.length) {
    return { total: 0, deposit: 0, bonus: 0, first_deposit_bonus_used: false, wagering: { required: 0, done: 0, left: 0 } };
  }
  const g = r.rows[0];
  const dep = roundMoney(parseFloat(g.deposit_balance) || 0);
  const bon = roundMoney(parseFloat(g.bonus_balance) || 0);
  const req_ = parseFloat(g.wagering_required) || 0;
  const done = parseFloat(g.wagering_done) || 0;
  return {
    total: roundMoney(dep + bon),
    deposit: dep,
    bonus: bon,
    first_deposit_bonus_used: Boolean(g.first_deposit_bonus_used),
    wagering: { required: req_, done, left: Math.max(0, req_ - done) }
  };
}

async function pushBalanceToKwUsers(q, guestId, totalBalance, appendOp = null, appendBet = null) {
  const uRes = await q('SELECT ops_json, bets_json FROM kw_users WHERE id=$1 LIMIT 1', [guestId]);
  if (!uRes.rows.length) return;
  let ops = safeJsonArray(uRes.rows[0].ops_json);
  let bets = safeJsonArray(uRes.rows[0].bets_json);
  if (appendOp) ops = [appendOp, ...ops].slice(0, 50);
  if (appendBet) bets = [appendBet, ...bets].slice(0, 100);
  await q('UPDATE kw_users SET balance=$1, ops_json=$2, bets_json=$3 WHERE id=$4', [
    roundMoney(totalBalance),
    JSON.stringify(ops),
    JSON.stringify(bets),
    guestId
  ]);
}

async function syncUserBalance(guestId, opts = {}) {
  const id = String(guestId || '').trim();
  if (!id) return { error: 'Войдите в аккаунт', status: 400 };

  return db.withTransaction(async (q) => {
    const ok = await ensurePlayerRecords(q, id);
    if (!ok) return { error: 'Гость не найден', status: 404 };

    const gRow = (await q('SELECT * FROM guests WHERE id=$1 LIMIT 1 FOR UPDATE', [id])).rows[0];
    let bonus = parseFloat(gRow.bonus_balance) || 0;
    let dep = parseFloat(gRow.deposit_balance) || 0;
    let req_ = parseFloat(gRow.wagering_required) || 0;
    let done = parseFloat(gRow.wagering_done) || 0;

    const action = opts.action || 'get';
    let appendOp = null;
    let appendBet = null;

    if (action === 'bet') {
      const amount = roundMoney(opts.amount);
      if (amount <= 0) return { error: 'Ставка должна быть больше 0', status: 400 };
      if (roundMoney(bonus + dep) < amount) {
        return { error: 'Недостаточно средств', status: 400, balance: roundMoney(bonus + dep) };
      }
      let rem = amount;
      if (dep >= rem) {
        dep -= rem;
        rem = 0;
      } else {
        rem -= dep;
        dep = 0;
        bonus -= rem;
      }
      await q('UPDATE guests SET bonus_balance=$1, deposit_balance=$2 WHERE id=$3', [bonus, dep, id]);
      const gameCode = String(opts.game || 'game').toUpperCase();
      const multLabel = String(opts.mult || 'BET').slice(0, 16);
      appendBet = { game: gameCode, mult: multLabel, sum: `-${amount.toFixed(2)} ₽` };
      if (opts.ledgerNote) {
        await q(`INSERT INTO online (date, type, sum, note) VALUES ($1, 'доход', $2, $3)`, [todayStr(), amount, opts.ledgerNote]);
      }
      if (opts.countJackpot !== false) {
        await addToJackpot(amount, q);
      }
    } else if (action === 'win') {
      const winAmount = roundMoney(opts.amount);
      const betAmount = roundMoney(opts.betAmount || 0);
      if (winAmount < 0) return { error: 'Некорректная сумма выигрыша', status: 400 };
      const cappedWin = Math.min(MAX_WIN, winAmount);
      if (cappedWin > 0) {
        if (req_ > 0 && done < req_) {
          const newDone = done + betAmount;
          bonus += cappedWin;
          done = newDone;
          if (newDone >= req_) {
            const cashback = bonus;
            dep += cashback;
            bonus = 0;
            req_ = 0;
            done = 0;
            await q(
              `UPDATE guests SET deposit_balance=$1, bonus_balance=0, wagering_required=0, wagering_done=0 WHERE id=$2`,
              [dep, id]
            );
            await q(`INSERT INTO online (date, type, sum, note) VALUES ($1, 'расход', $2, $3)`, [todayStr(), cashback, `Bonus Wager Complete (${id})`]);
          } else {
            await q('UPDATE guests SET bonus_balance=$1, wagering_done=$2 WHERE id=$3', [bonus, done, id]);
          }
        } else {
          dep += cappedWin;
          await q('UPDATE guests SET deposit_balance=$1 WHERE id=$2', [dep, id]);
        }
        const gameCode = String(opts.game || 'game').toUpperCase();
        const multLabel = String(opts.mult || 'WIN').slice(0, 16);
        appendBet = { game: gameCode, mult: multLabel, sum: `+${cappedWin.toFixed(2)} ₽` };
        if (opts.ledgerNote) {
          await q(`INSERT INTO online (date, type, sum, note) VALUES ($1, 'расход', $2, $3)`, [todayStr(), cappedWin, opts.ledgerNote]);
        }
      }
      if (opts.recordSession !== false) {
        await recordSession(id, betAmount, cappedWin, q);
      }
    } else if (action === 'deposit') {
      const amount = roundMoney(opts.amount);
      if (amount <= 0 || amount > 1000000) return { error: 'Некорректная сумма пополнения', status: 400 };
      const bonusAdd = roundMoney(opts.bonusAmount || 0);
      const wagerAdd = roundMoney(opts.wageringRequired || 0);
      dep += amount;
      bonus += bonusAdd;
      req_ += wagerAdd;
      await q(
        `UPDATE guests
         SET deposit_balance=$1,
             bonus_balance=$2,
             wagering_required=$3,
             first_deposit_bonus_used = CASE WHEN $4 THEN TRUE ELSE first_deposit_bonus_used END
         WHERE id=$5`,
        [dep, bonus, req_, Boolean(opts.markFirstDepositBonus), id]
      );
      const bank = String(opts.bank || 'Т-Банк').slice(0, 32);
      appendOp = { title: opts.note || `Пополнение (${bank})`, amount: `+${amount.toFixed(2)} ₽`, status: 'Зачислено' };
      if (bonusAdd > 0) {
        appendOp = {
          title: opts.note || `Пополнение (${bank}) + бонус`,
          amount: `+${roundMoney(amount + bonusAdd).toFixed(2)} ₽`,
          status: 'Зачислено'
        };
      }
      if (opts.recordLedger !== false) {
        await q(`INSERT INTO online (date, type, sum, note) VALUES ($1, 'доход', $2, $3)`, [
          todayStr(),
          amount,
          opts.ledgerNote || `Deposit (${bank}) (${id})`
        ]);
        if (bonusAdd > 0) {
          await q(`INSERT INTO online (date, type, sum, note) VALUES ($1, 'расход', $2, $3)`, [
            todayStr(),
            bonusAdd,
            `Welcome bonus (${id})`
          ]);
        }
      }
    } else if (action === 'grant') {
      const amount = roundMoney(opts.amount);
      if (!Number.isFinite(amount) || amount === 0) return { error: 'Сумма не должна быть равна 0', status: 400 };
      const wallet = String(opts.wallet || 'real').toLowerCase();
      if (wallet === 'bonus') {
        bonus = Math.max(0, roundMoney(bonus + amount));
      } else {
        dep = Math.max(0, roundMoney(dep + amount));
      }
      await q('UPDATE guests SET deposit_balance=$1, bonus_balance=$2 WHERE id=$3', [dep, bonus, id]);
      const sign = amount >= 0 ? '+' : '';
      appendOp = {
        title: opts.note || (wallet === 'bonus' ? 'Начислен бонус' : 'Выдача баланса'),
        amount: `${sign}${amount.toFixed(2)} ₽`,
        status: 'Выполнено'
      };
      if (amount > 0) {
        await q(`INSERT INTO online (date, type, sum, note) VALUES ($1, 'расход', $2, $3)`, [todayStr(), amount, `Admin grant (${wallet}) to ${id}`]);
      } else {
        await q(`INSERT INTO online (date, type, sum, note) VALUES ($1, 'доход', $2, $3)`, [todayStr(), Math.abs(amount), `Admin deduct (${wallet}) from ${id}`]);
      }
    } else if (action === 'set') {
      const targetBal = roundMoney(opts.balance);
      if (targetBal < 0 || targetBal > 10000000) return { error: 'Некорректное значение баланса', status: 400 };
      const prevTotal = roundMoney(dep + bonus);
      const diff = roundMoney(targetBal - prevTotal);
      dep = targetBal;
      bonus = 0;
      await q('UPDATE guests SET deposit_balance=$1, bonus_balance=0 WHERE id=$2', [dep, id]);
      if (diff !== 0) {
        const gameCode = String(opts.game || 'sync').toUpperCase();
        const multLabel = String(opts.mult || 'SET').slice(0, 16);
        appendBet = { game: gameCode, mult: multLabel, sum: `${diff > 0 ? '+' : ''}${diff.toFixed(2)} ₽` };
        appendOp = {
          title: opts.note || 'Установка баланса',
          amount: `${diff > 0 ? '+' : ''}${diff.toFixed(2)} ₽`,
          status: 'Обновлено'
        };
      }
    }

    const bal = await readBalanceSnapshot(q, id);
    await pushBalanceToKwUsers(q, id, bal.total, appendOp, appendBet);

    const uRow = (await q('SELECT * FROM kw_users WHERE id=$1 LIMIT 1', [id])).rows[0];
    return {
      status: 200,
      balance: bal.total,
      deposit_balance: bal.deposit,
      bonus_balance: bal.bonus,
      wagering: bal.wagering,
      user: {
        id,
        name: gRow.name || (uRow && uRow.name) || id,
        balance: bal.total,
        realBalance: bal.total,
        bonusBalance: 0,
        ops: uRow ? safeJsonArray(uRow.ops_json).slice(0, 50) : [],
        bets: uRow ? safeJsonArray(uRow.bets_json).slice(0, 100) : [],
        promos: uRow ? safeJsonArray(uRow.promos_json).slice(0, 50) : []
      }
    };
  });
}

async function debitBet(guestId, amount, extra = {}) {
  return syncUserBalance(guestId, { action: 'bet', amount, ...extra });
}

async function creditWin(guestId, winAmount, betAmount = 0, extra = {}) {
  if (winAmount <= 0) return syncUserBalance(guestId, { action: 'get' });
  return syncUserBalance(guestId, { action: 'win', amount: winAmount, betAmount, ...extra });
}

async function getBalance(guestId) {
  const res = await syncUserBalance(guestId, { action: 'get' });
  if (res.error) {
    return { total: 0, deposit: 0, bonus: 0, first_deposit_bonus_used: false, wagering: { required: 0, done: 0, left: 0 } };
  }
  return {
    total: res.balance,
    deposit: res.deposit_balance,
    bonus: res.bonus_balance,
    first_deposit_bonus_used: false,
    wagering: res.wagering
  };
}

// ============================================================
// РУЛЕТКА, КРАШ, ЭФИРНАЯ КУЗНИЦА, ПЛИНКО, КЕЙСЫ
// ============================================================
const RED_NUMS_ARR = [1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36];
const RED_NUMS = new Set(RED_NUMS_ARR);

function getRouletteColor(n) {
  if (n === 0) return 'green';
  if (RED_NUMS.has(n)) return 'red';
  return 'black';
}

function calcRoulettePayout(betType, betValue, amount, result) {
  if (result === 0) {
    if (betType === 'straight' && parseInt(betValue, 10) === 0) return amount * 36;
    return 0;
  }
  const isRed = RED_NUMS.has(result);
  const isEven = result % 2 === 0;
  switch (betType) {
    case 'straight': return parseInt(betValue, 10) === result ? amount * 36 : 0;
    case 'red':      return isRed ? amount * 2 : 0;
    case 'black':    return !isRed ? amount * 2 : 0;
    case 'even':     return isEven ? amount * 2 : 0;
    case 'odd':      return !isEven ? amount * 2 : 0;
    case 'low':      return result >= 1 && result <= 12 ? amount * 3 : 0;
    case 'mid':      return result >= 13 && result <= 24 ? amount * 3 : 0;
    case 'high':     return result >= 25 && result <= 36 ? amount * 3 : 0;
    default: return 0;
  }
}

const CRASH_WAIT_MS = 7000;
const CRASH_FLY_MAX_MS = 60000;
const CRASH_PAUSE_MS = 3000;
const MIN_CRASH = 1.00;
const MAX_CONSEC_ZERO = 2;

const crashState = {
  roundId: 0,
  status: 'waiting',
  crashPoint: 0,
  startTime: 0,
  waitStart: Date.now(),
  history: [],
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
      guestId: botId,
      amount,
      cashed_out: false,
      cashout_mult: 0,
      botTarget
    });
  }
  setTimeout(() => startFlying(), CRASH_WAIT_MS);
}

async function startFlying() {
  const house = await getHouseBalance();
  let rtp = BASE_RTP;
  if (house.balance < 0) {
    const deficit = Math.abs(house.balance);
    const boost = Math.min(0.15, (deficit / 1000) * 0.15);
    rtp = Math.min(DRAIN_RTP_MAX, BASE_RTP + boost);
  }
  let avgPlayerRtp = rtp;
  try {
    const ids = [];
    crashState.bets.forEach((b) => {
      if (!b.guestId.includes('***')) ids.push(b.guestId);
    });
    if (ids.length) {
      const rr = await db.query('SELECT rtp FROM guests WHERE id = ANY($1)', [ids]);
      if (rr.rows.length) {
        const sum = rr.rows.reduce((s, x) => s + (parseFloat(x.rtp) || BASE_RTP), 0);
        avgPlayerRtp = sum / rr.rows.length;
      }
    }
  } catch (_) {}
  const targetRtp = Math.min(DRAIN_RTP_MAX, Math.max(0.5, rtp * 0.5 + avgPlayerRtp * 0.5));
  const u = Math.max(Math.random(), 1e-9);
  let crash = targetRtp / u;
  if (crash < 1.2) {
    if (lowCrashStreak >= MAX_CONSEC_ZERO) crash = 1.2 + Math.random() * 0.8;
    else lowCrashStreak++;
  } else {
    lowCrashStreak = 0;
  }
  crash = Math.max(MIN_CRASH, Math.min(crash, 100));
  crashState.crashPoint = Math.round(crash * 100) / 100;
  crashState.status = 'flying';
  crashState.startTime = Date.now();
  setTimeout(() => {
    if (crashState.status === 'flying') crashNow();
  }, CRASH_FLY_MAX_MS);
}

async function crashNow() {
  if (crashState.status !== 'flying') return;
  crashState.status = 'crashed';
  const v = crashState.crashPoint;
  crashState.history.unshift(v);
  if (crashState.history.length > 10) crashState.history.pop();
  try {
    const active = await db.query(`SELECT * FROM crash_bets WHERE cashed_out=FALSE AND round_id=$1`, [crashState.roundId]);
    for (const bet of active.rows) {
      await db.query('UPDATE crash_bets SET cashed_out=TRUE, crash_point=$1 WHERE id=$2', [v, bet.id]);
      await recordSession(bet.guest_id, parseFloat(bet.amount), 0);
      await db.query(
        `INSERT INTO online (date, type, sum, note) VALUES ($1, 'доход', $2, $3)`,
        [todayStr(), parseFloat(bet.amount), `Crash crash r#${crashState.roundId} (${bet.guest_id})`]
      );
    }
  } catch (e) {
    console.error('crashNow:', e.message);
  }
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
  return {
    roundId: crashState.roundId,
    status: 'waiting',
    crashPoint: 0,
    elapsed: 0,
    currentMult: 1.00,
    waitLeftMs: Math.max(0, CRASH_WAIT_MS - (now - crashState.waitStart))
  };
}

const FORGE_SYMBOLS = ['ember', 'spark', 'anvil', 'prism', 'crown'];

function spinEtherForge(rtp, bet) {
  const reels = Array.from({ length: 3 }, () => FORGE_SYMBOLS[Math.floor(Math.random() * FORGE_SYMBOLS.length)]);
  let baseMult = 0;
  if (reels[0] === reels[1] && reels[1] === reels[2]) {
    const tripleMap = { ember: 2.0, spark: 3.0, anvil: 4.5, prism: 7.5, crown: 15.0 };
    baseMult = tripleMap[reels[0]] || 2.5;
  } else if (reels[0] === reels[1] || reels[1] === reels[2] || reels[0] === reels[2]) {
    baseMult = 1.25;
  }
  const scale = Math.min(1.5, Math.max(0.6, rtp / 0.80));
  const mult = Math.round(baseMult * scale * 100) / 100;
  let win = Math.round(bet * mult * 100) / 100;
  if (win > MAX_WIN) win = MAX_WIN;
  return { reels, mult, win };
}

const CASES = {
  'Новичок':    { price: 39.99,  prizes: [{v:10,w:42000},{v:15,w:24000},{v:25,w:13000},{v:50,w:8500},{v:100,w:5500},{v:115,w:3200},{v:200,w:1800},{v:250,w:900},{v:500,w:500},{v:650,w:300},{v:1000,w:50}] },
  'Сильвер':    { price: 199,    prizes: [{v:10,w:1500},{v:20,w:2000},{v:50,w:2500},{v:80,w:2000},{v:120,w:1000},{v:200,w:600},{v:300,w:200},{v:500,w:100},{v:1000,w:50},{v:1500,w:30},{v:2000,w:15}] },
  'Голд':       { price: 399,    prizes: [{v:20,w:1500},{v:50,w:2000},{v:100,w:2500},{v:150,w:2000},{v:250,w:1000},{v:400,w:600},{v:600,w:200},{v:1000,w:100},{v:2000,w:50},{v:3000,w:15}] },
  'Платина':    { price: 899,    prizes: [{v:50,w:1500},{v:100,w:2000},{v:200,w:2500},{v:350,w:2000},{v:500,w:1000},{v:900,w:600},{v:1500,w:200},{v:2500,w:100},{v:4000,w:50}] },
  'Королевский':{ price: 4999,   prizes: [{v:200,w:1500},{v:500,w:2000},{v:1000,w:2500},{v:2000,w:2000},{v:3500,w:1000},{v:5000,w:600},{v:10000,w:200}] }
};

const PLINKO_MULTIPLIERS = {
  low:    [1.9,1.4,1.1,0.9,0.5,0.9,1.1,1.4,1.9],
  medium: [5.0,2.0,1.0,0.5,0.2,0.5,1.0,2.0,5.0],
  high:   [10.0,3.0,0.8,0.2,0.1,0.2,0.8,3.0,10.0]
};

function pickPrize(prizes) {
  const total = prizes.reduce((a, p) => a + p.w, 0);
  let r = Math.random() * total;
  for (const p of prizes) {
    if (r < p.w) return p.v;
    r -= p.w;
  }
  return prizes[prizes.length - 1].v;
}

function binom(n, k) {
  if (k < 0 || k > n) return 0;
  let r = 1;
  for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1);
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
    const scaled = base.map((m) => m * scale);
    const pathArr = Array.from({ length: 8 }, () => (Math.random() < 0.5 ? 0 : 1));
    const slot = pathArr.reduce((a, b) => a + b, 0);
    const mult = scaled[slot];
    let win = Math.round(bet * mult * 100) / 100;
    if (win > MAX_WIN) win = MAX_WIN;
    return { path: pathArr, slot, mult: Math.round(mult * 100) / 100, win };
  }
  if (gameType === 'case') {
    const c = CASES[options.caseName];
    if (!c) return null;
    const tw = c.prizes.reduce((a, p) => a + p.w, 0);
    const ev = c.prizes.reduce((a, p) => a + p.v * p.w, 0) / tw;
    const baseRTP = ev / c.price;
    const scale = Math.min(2, rtp / baseRTP);
    const scaledPrizes = c.prizes.map((p) => ({ v: p.v * scale, w: p.w }));
    let prize = pickPrize(scaledPrizes);
    prize = Math.round(prize * 100) / 100;
    if (prize > MAX_WIN) prize = MAX_WIN;
    return { prize };
  }
  return null;
}

let crashBots = [];
function initCrashBots() {
  const botNames = ['1789***','4521***','9034***','1122***','8877***','6633***'];
  crashBots = botNames.map((name) => ({ name, bet: [10,25,50,100,200][Math.floor(Math.random() * 5)] }));
}
function generateBotWin() {
  const bot = crashBots[Math.floor(Math.random() * crashBots.length)];
  const multiplier = [1.5,2.0,3.2,1.8,4.5][Math.floor(Math.random() * 5)];
  return {
    game: 'crash',
    player: bot.name,
    bet: bot.bet,
    win: Math.round(bot.bet * multiplier * 100) / 100,
    mult: multiplier,
    created_at: new Date().toISOString()
  };
}

// ============================================================
// ИНИЦИАЛИЗАЦИЯ БД NEON
// ============================================================
async function initDatabase() {
  db = await createDbAdapter();

  await db.query(`
    CREATE TABLE IF NOT EXISTS guests (
      id TEXT PRIMARY KEY,
      name TEXT,
      rank TEXT DEFAULT 'Bronze',
      points INTEGER DEFAULT 0,
      visits INTEGER DEFAULT 0,
      bonus_text TEXT,
      bonus_code TEXT,
      pass TEXT DEFAULT '1234',
      bonus_balance NUMERIC DEFAULT 0,
      deposit_balance NUMERIC DEFAULT 0,
      wagering_required NUMERIC DEFAULT 0,
      wagering_done NUMERIC DEFAULT 0,
      first_deposit_bonus_used BOOLEAN DEFAULT FALSE,
      last_rank TEXT DEFAULT 'Bronze',
      rtp NUMERIC DEFAULT 0.80,
      session_profit NUMERIC DEFAULT 0,
      session_turnover NUMERIC DEFAULT 0,
      last_rtp_update TIMESTAMP DEFAULT NOW(),
      card_code TEXT,
      created_at TIMESTAMP DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS kw_users (
      id TEXT PRIMARY KEY,
      username_key TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      salt TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      balance NUMERIC(14, 2) NOT NULL DEFAULT 0,
      ops_json TEXT NOT NULL DEFAULT '[]',
      bets_json TEXT NOT NULL DEFAULT '[]',
      promos_json TEXT NOT NULL DEFAULT '[]',
      created_at BIGINT NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS kw_sessions (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES kw_users(id) ON DELETE CASCADE,
      created_at BIGINT NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS bonus_sessions (
      user_id TEXT PRIMARY KEY,
      game TEXT NOT NULL DEFAULT 'ether_forge',
      tier TEXT NOT NULL DEFAULT 'regular',
      bet NUMERIC(14, 2) NOT NULL DEFAULT 6,
      fs_left INTEGER NOT NULL DEFAULT 8,
      mult_idx INTEGER NOT NULL DEFAULT 0,
      bonus_win_total NUMERIC(14, 2) NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active',
      state_json JSONB NOT NULL DEFAULT '{}'::jsonb,
      updated_at TIMESTAMP DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS deposits (
      id SERIAL PRIMARY KEY,
      date TEXT,
      nick TEXT,
      email TEXT,
      sum NUMERIC DEFAULT 0,
      guest_id TEXT,
      with_welcome_bonus BOOLEAN DEFAULT FALSE,
      bonus_amount NUMERIC DEFAULT 0,
      status TEXT DEFAULT 'pending',
      created_at TIMESTAMP DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS withdrawals (
      id SERIAL PRIMARY KEY,
      date TEXT,
      nick TEXT,
      email TEXT,
      sum NUMERIC DEFAULT 0,
      fee NUMERIC DEFAULT 0,
      net NUMERIC DEFAULT 0,
      status TEXT DEFAULT 'pending',
      created_at TIMESTAMP DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS online (
      id SERIAL PRIMARY KEY,
      date TEXT,
      type TEXT,
      sum NUMERIC DEFAULT 0,
      note TEXT,
      created_at TIMESTAMP DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS game_history (
      id SERIAL PRIMARY KEY,
      game TEXT,
      player_name TEXT,
      bet NUMERIC DEFAULT 0,
      result NUMERIC DEFAULT 0,
      multiplier NUMERIC DEFAULT 0,
      status TEXT,
      guest_id TEXT,
      created_at TIMESTAMP DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS promo_codes (
      id SERIAL PRIMARY KEY,
      code TEXT UNIQUE NOT NULL,
      type TEXT DEFAULT 'deposit_bonus',
      value NUMERIC DEFAULT 0,
      min_deposit NUMERIC DEFAULT 0,
      max_uses INT DEFAULT 1,
      used_count INT DEFAULT 0,
      active BOOLEAN DEFAULT TRUE,
      created_at TIMESTAMP DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS promo_activations (
      id SERIAL PRIMARY KEY,
      guest_id TEXT NOT NULL,
      promo_id INT NOT NULL,
      code TEXT,
      amount NUMERIC DEFAULT 0,
      created_at TIMESTAMP DEFAULT NOW(),
      UNIQUE(guest_id, promo_id)
    );
    CREATE TABLE IF NOT EXISTS dealers (
      id SERIAL PRIMARY KEY,
      name TEXT,
      login TEXT UNIQUE,
      pass TEXT,
      created_at TIMESTAMP DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS dealer_accounts (
      dealer_key TEXT PRIMARY KEY,
      dealer_name TEXT NOT NULL,
      balance NUMERIC(14, 2) NOT NULL DEFAULT 0,
      wins_count INTEGER NOT NULL DEFAULT 0,
      tips_total NUMERIC(14, 2) NOT NULL DEFAULT 0,
      updated_at TIMESTAMP DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS dealer_payout_requests (
      id SERIAL PRIMARY KEY,
      dealer_nick TEXT NOT NULL,
      amount NUMERIC(14, 2) NOT NULL,
      status TEXT DEFAULT 'pending',
      created_at TIMESTAMP DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS roulette_sessions (
      id SERIAL PRIMARY KEY,
      dealer TEXT,
      nick TEXT,
      bet_type TEXT,
      bet NUMERIC DEFAULT 0,
      win NUMERIC DEFAULT 0,
      won INTEGER DEFAULT 0,
      date TEXT,
      result_number INTEGER,
      result_color TEXT,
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
      id SERIAL PRIMARY KEY,
      dealer TEXT,
      player_nick TEXT,
      bet NUMERIC DEFAULT 0,
      win NUMERIC DEFAULT 0,
      result TEXT,
      created_at TIMESTAMP DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS baccarat_sessions (
      id SERIAL PRIMARY KEY,
      dealer TEXT,
      player_nick TEXT,
      bet NUMERIC DEFAULT 0,
      win NUMERIC DEFAULT 0,
      result TEXT,
      bet_type TEXT,
      created_at TIMESTAMP DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS crash_bets (
      id SERIAL PRIMARY KEY,
      guest_id TEXT NOT NULL,
      amount NUMERIC DEFAULT 0,
      crash_point NUMERIC DEFAULT 0,
      cashed_out BOOLEAN DEFAULT FALSE,
      cashout_mult NUMERIC DEFAULT 0,
      round_id INT DEFAULT 0,
      created_at TIMESTAMP DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS miner_games (
      id SERIAL PRIMARY KEY,
      guest_id TEXT NOT NULL,
      bet NUMERIC DEFAULT 0,
      mine_pos INT NOT NULL,
      opened TEXT DEFAULT '',
      steps INT DEFAULT 0,
      alive BOOLEAN DEFAULT TRUE,
      cashed_out BOOLEAN DEFAULT FALSE,
      created_at TIMESTAMP DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS jackpot (
      id INT PRIMARY KEY,
      amount NUMERIC DEFAULT 1000
    );
    CREATE TABLE IF NOT EXISTS daily_claims (
      id SERIAL PRIMARY KEY,
      guest_id TEXT NOT NULL,
      date TEXT,
      amount NUMERIC DEFAULT 0,
      created_at TIMESTAMP DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS dealer_reviews (
      id SERIAL PRIMARY KEY,
      guest_id TEXT,
      guest_name TEXT,
      dealer_name TEXT,
      stars INTEGER DEFAULT 0,
      comment TEXT,
      created_at TIMESTAMP DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS news (
      id SERIAL PRIMARY KEY,
      title TEXT,
      body TEXT,
      date TEXT,
      created_at TIMESTAMP DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS admin_actions (
      id SERIAL PRIMARY KEY,
      action TEXT,
      target TEXT,
      details TEXT,
      created_at TIMESTAMP DEFAULT NOW()
    );
  `);

  await db.query(`ALTER TABLE guests ADD COLUMN IF NOT EXISTS points INTEGER DEFAULT 0;`).catch(() => {});
  await db.query(`ALTER TABLE guests ADD COLUMN IF NOT EXISTS rtp NUMERIC DEFAULT 0.80;`).catch(() => {});
  await db.query(`ALTER TABLE guests ADD COLUMN IF NOT EXISTS session_profit NUMERIC DEFAULT 0;`).catch(() => {});
  await db.query(`ALTER TABLE guests ADD COLUMN IF NOT EXISTS session_turnover NUMERIC DEFAULT 0;`).catch(() => {});
  await db.query(`ALTER TABLE guests ADD COLUMN IF NOT EXISTS last_rtp_update TIMESTAMP DEFAULT NOW();`).catch(() => {});
  await db.query(`ALTER TABLE guests ADD COLUMN IF NOT EXISTS card_code TEXT;`).catch(() => {});
  await db.query(`ALTER TABLE guests ADD COLUMN IF NOT EXISTS first_deposit_bonus_used BOOLEAN DEFAULT FALSE;`).catch(() => {});
  await db.query(`CREATE UNIQUE INDEX IF NOT EXISTS guests_card_code_idx ON guests (card_code) WHERE card_code IS NOT NULL;`).catch(() => {});

  const jpCheck = await db.query(`SELECT * FROM jackpot WHERE id = 1`);
  if (jpCheck.rows.length === 0) {
    await db.query(`INSERT INTO jackpot (id, amount) VALUES (1, $1)`, [JACKPOT_BASE]);
  }

  const dlCheck = await db.query(`SELECT * FROM dealers WHERE login = 'dealer'`);
  if (dlCheck.rows.length === 0) {
    await db.query(`INSERT INTO dealers (name, login, pass) VALUES ($1, $2, $3)`, ['Дилер', 'dealer', ADMIN_PASS]);
  }
  await ensureDealerAccount(null, 'Дилер');

  const promoCheck = await db.query(`SELECT COUNT(*)::int AS c FROM promo_codes`);
  if (Number(promoCheck.rows[0].c) === 0) {
    await db.query(
      `INSERT INTO promo_codes (code, type, value, min_deposit, max_uses, used_count, active)
       VALUES ('KING50', 'bonus', 50, 0, 1000, 0, TRUE) ON CONFLICT DO NOTHING`
    );
  }

  const guestCount = await db.query('SELECT COUNT(*)::int AS c FROM guests');
  if (Number(guestCount.rows[0].c) === 0) {
    const code = await generateUniqueCardCode();
    await db.query(
      `INSERT INTO guests (id, name, pass, rank, card_code, bonus_balance, deposit_balance, first_deposit_bonus_used)
       VALUES ('player001', 'Игрок 1', '1234', 'Bronze', $1, 1000, 500, FALSE)
       ON CONFLICT (id) DO NOTHING`,
      [code]
    );
  } else {
    const noCard = await db.query(`SELECT id FROM guests WHERE card_code IS NULL OR card_code=''`);
    for (const g of noCard.rows) {
      const code = await generateUniqueCardCode();
      await db.query(`UPDATE guests SET card_code=$1 WHERE id=$2`, [code, g.id]);
    }
  }

  initCrashBots();
  setTimeout(() => nextRound(), 1000);
}

// ============================================================
// СЕССИИ И ПОЛЬЗОВАТЕЛИ
// ============================================================
function sanitizeUser(user) {
  const bal = roundMoney(user.balance);
  return {
    id: user.id,
    name: user.name,
    balance: bal,
    realBalance: bal,
    bonusBalance: 0,
    ops: Array.isArray(user.ops) ? user.ops.slice(0, 50) : [],
    bets: Array.isArray(user.bets) ? user.bets.slice(0, 100) : [],
    promos: Array.isArray(user.promos) ? user.promos.slice(0, 50) : []
  };
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const result = {};
  header.split(';').forEach((part) => {
    const idx = part.indexOf('=');
    if (idx > -1) {
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      if (k) result[k] = decodeURIComponent(v);
    }
  });
  return result;
}

function extractTokenAndPlayerId(req, bodyObj) {
  const cookies = parseCookies(req);
  const authHeader = req.headers.authorization || '';
  const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const token =
    cookies.kw_token ||
    bearerToken ||
    (bodyObj && typeof bodyObj.token === 'string' ? bodyObj.token.trim() : '') ||
    (req.headers['x-session-token'] ? String(req.headers['x-session-token']).trim() : '');

  const playerId =
    (bodyObj && (bodyObj.playerId || bodyObj.guest_id || bodyObj.userId || bodyObj.id)
      ? String(bodyObj.playerId || bodyObj.guest_id || bodyObj.userId || bodyObj.id).trim()
      : '') ||
    (req.headers['x-player-id'] ? String(req.headers['x-player-id']).trim() : '');

  return { token: token || '', playerId: playerId || '' };
}

async function resolveUser(req, bodyObj) {
  const { token, playerId } = extractTokenAndPlayerId(req, bodyObj);
  let targetId = '';

  if (token) {
    const sRes = await db.query('SELECT user_id FROM kw_sessions WHERE token = $1 LIMIT 1', [token]);
    if (sRes.rows.length > 0) targetId = sRes.rows[0].user_id;
  }
  if (!targetId && playerId) {
    targetId = playerId;
  }
  if (!targetId) return { user: null, token };

  const snap = await syncUserBalance(targetId, { action: 'get' });
  if (snap.error) return { user: null, token };
  return { user: snap.user, token };
}

async function findGuestIdByKey(rawKey) {
  const key = String(rawKey || '').trim();
  if (!key) return '';
  const gRes = await db.query(
    `SELECT id FROM guests WHERE LOWER(id)=LOWER($1) OR LOWER(name)=LOWER($1) OR LOWER(card_code)=LOWER($1) LIMIT 1`,
    [key]
  );
  if (gRes.rows.length) return gRes.rows[0].id;
  const uRes = await db.query(
    `SELECT id, name FROM kw_users WHERE LOWER(id)=LOWER($1) OR username_key=LOWER($1) OR LOWER(name)=LOWER($1) LIMIT 1`,
    [key]
  );
  if (uRes.rows.length) {
    const uid = uRes.rows[0].id;
    await db.withTransaction((q) => ensurePlayerRecords(q, uid, uRes.rows[0].name));
    return uid;
  }
  return '';
}

function sendJSON(resObj, code, data, extraHeaders = {}) {
  try {
    if (resObj.headersSent) return;
    resObj.writeHead(Number(code) || 200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders
    });
    resObj.end(JSON.stringify(data));
  } catch (_) {}
}

function parseBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 1024 * 1024) {
        reject(new Error('Payload too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!raw.trim()) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch (_) {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function buildClientBridgeJs() {
  return `(() => {
  const TOKEN_KEY = 'kingwin_session_token_v1';
  const PLAYER_ID_KEY = 'kingwin_guest_id';
  const ACCOUNT_KEY = 'kingwin_account_v6';

  function getToken() {
    try { return localStorage.getItem(TOKEN_KEY) || ''; } catch (_) { return ''; }
  }
  function setToken(t) {
    try {
      if (t) localStorage.setItem(TOKEN_KEY, t);
      else localStorage.removeItem(TOKEN_KEY);
    } catch (_) {}
  }
  function getPlayerId() {
    try {
      const pid = localStorage.getItem(PLAYER_ID_KEY);
      if (pid) return pid;
      const raw = localStorage.getItem(ACCOUNT_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.user && parsed.user.id) return String(parsed.user.id);
      }
    } catch (_) {}
    return '';
  }
  function syncLocalAccount(serverUser) {
    if (!serverUser) return;
    try {
      if (serverUser.id) localStorage.setItem(PLAYER_ID_KEY, String(serverUser.id));
      const raw = localStorage.getItem(ACCOUNT_KEY);
      const parsed = raw ? JSON.parse(raw) : { user: null, bonus: { day: '', claimsToday: 0, lastClaimAt: 0 } };
      parsed.user = {
        ...(parsed.user || {}),
        id: String(serverUser.id),
        name: serverUser.name,
        realBalance: Number(serverUser.balance) || 0,
        bonusBalance: 0,
        ops: Array.isArray(serverUser.ops) ? serverUser.ops : [],
        bets: Array.isArray(serverUser.bets) ? serverUser.bets : [],
        promos: Array.isArray(serverUser.promos) ? serverUser.promos : []
      };
      localStorage.setItem(ACCOUNT_KEY, JSON.stringify(parsed));
    } catch (_) {}
  }

  async function apiRequest(url, method = 'GET', body = null) {
    const headers = { 'Content-Type': 'application/json' };
    const token = getToken();
    const pid = getPlayerId();
    if (token) headers['Authorization'] = 'Bearer ' + token;
    if (pid) headers['X-Player-Id'] = pid;

    const opts = { method, headers, credentials: 'include' };
    if (body !== null) {
      opts.body = JSON.stringify({ ...body, token: token || undefined, playerId: pid || undefined, guest_id: pid || undefined });
    }
    const res = await fetch(url, opts);
    const data = await res.json();
    if (!res.ok || data.ok === false) {
      const err = new Error(data.error || 'Ошибка запроса');
      if (typeof data.balance === 'number') err.balance = data.balance;
      throw err;
    }
    if (data.token) setToken(data.token);
    if (data.user) syncLocalAccount(data.user);
    const balNum = Number(data.balance ?? (data.user && data.user.balance) ?? 0);
    window.dispatchEvent(new CustomEvent('kingwin:balance-updated', {
      detail: { balance: balNum, user: data.user || null }
    }));
    return data;
  }

  window.KingwinAPI = {
    async me() { return apiRequest('/api/me', 'GET'); },
    async deposit(amount, bank = 'Т-Банк', note = 'Пополнение') { return apiRequest('/api/balance/deposit', 'POST', { amount, bank, note }); },
    async bet(amount, game = 'miner', mult = 'BET') { return apiRequest('/api/balance/bet', 'POST', { amount, game, mult }); },
    async win(amount, game = 'miner', mult = 'WIN') { return apiRequest('/api/balance/win', 'POST', { amount, game, mult }); },
    async set(balance, game = 'sync', mult = 'SET') { return apiRequest('/api/balance/set', 'POST', { balance, game, mult }); },
    async spinForge(bet) { return apiRequest('/api/ether_forge/spin', 'POST', { bet }); },
    async getBonusSession() { return apiRequest('/api/bonus/session', 'GET'); },
    async saveBonusSession(session) { return apiRequest('/api/bonus/session', 'POST', session); },
    async clearBonusSession() { return apiRequest('/api/bonus/session', 'DELETE', {}); }
  };
})();`;
}

// ============================================================
// ОБРАБОТЧИК API (ВКЛЮЧАЯ СВЯЗКУ ДИЛЕРА, ИГРОКА И АДМИНА)
// ============================================================
async function handleApi(req, res, url, method) {
  let body = {};
  if (method !== 'GET' && method !== 'HEAD') {
    body = await parseBody(req);
  }

  if (url === '/api/health' && method === 'GET') {
    const cRes = await db.query('SELECT COUNT(*)::int AS cnt FROM guests');
    return sendJSON(res, 200, { ok: true, status: 'running', playersTotal: Number(cRes.rows[0].cnt) || 0 });
  }

  // --- ПАНЕЛЬ ИГРОКА: ПРОФИЛЬ, ЧАЕВЫЕ ДИЛЕРУ, ПРОМОКОДЫ НА БАЛЛЫ, ВЫВОД (7%) ---
  if (url.startsWith('/api/player/') && method === 'GET') {
    const nick = decodeURIComponent(url.slice('/api/player/'.length)).trim();
    if (!nick) return sendJSON(res, 400, { ok: false, error: 'Не указан ник игрока' });
    const gRes = await db.query(
      `SELECT id, name, COALESCE(points, 0)::numeric AS points, COALESCE(session_turnover, 0)::numeric AS turnover, COALESCE(deposit_balance, 0)::numeric AS deposit_balance
       FROM guests WHERE LOWER(id)=LOWER($1) OR LOWER(name)=LOWER($1) LIMIT 1`,
      [nick]
    );
    if (!gRes.rows.length) {
      return sendJSON(res, 200, { ok: true, nick, points: 0, turnover: 0, balance: 0 });
    }
    const row = gRes.rows[0];
    return sendJSON(res, 200, {
      ok: true,
      nick: row.name || row.id,
      points: Number(row.points) || 0,
      turnover: Number(row.turnover) || 0,
      balance: roundMoney(row.deposit_balance)
    });
  }

  if (url === '/api/tips' && method === 'POST') {
    const amount = roundMoney(body.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      return sendJSON(res, 400, { ok: false, error: 'Сумма чаевых должна быть больше 0' });
    }
    const fromPlayer = String(body.fromPlayer || body.nick || 'Игрок').trim().slice(0, 64) || 'Игрок';
    const dealerNick = String(body.dealerNick || 'Дилер').trim().slice(0, 64) || 'Дилер';

    const result = await db.withTransaction(async (q) => {
      const dAcc = await ensureDealerAccount(q, dealerNick);
      const upd = await q(
        `UPDATE dealer_accounts
         SET balance = ROUND((balance + $1)::numeric, 2),
             tips_total = ROUND((tips_total + $1)::numeric, 2),
             updated_at = NOW()
         WHERE dealer_key = $2
         RETURNING balance, tips_total`,
        [amount, dAcc.dealer_key]
      );
      await q(
        `INSERT INTO online (date, type, sum, note) VALUES ($1, 'доход', $2, $3)`,
        [todayStr(), amount, `Чаевые от ${fromPlayer} дилеру ${dAcc.dealer_name}`]
      );
      return {
        dealerBalance: roundMoney(upd.rows[0].balance),
        tipsTotal: roundMoney(upd.rows[0].tips_total)
      };
    });

    return sendJSON(res, 200, { ok: true, amount, ...result });
  }

  if (url === '/api/promo/redeem' && method === 'POST') {
    const code = String(body.code || '').trim().toUpperCase();
    if (!code) return sendJSON(res, 400, { ok: false, error: 'Введите промокод' });
    const nick = String(body.nick || body.guest_id || 'Игрок').trim().slice(0, 64) || 'Игрок';

    const out = await db.withTransaction(async (q) => {
      const pRes = await q(`SELECT * FROM promo_codes WHERE code=$1 AND active=TRUE LIMIT 1 FOR UPDATE`, [code]);
      if (!pRes.rows.length) {
        return { error: 'Промокод не найден или неактивен', status: 404 };
      }
      const promo = pRes.rows[0];
      if (String(promo.type || '').toLowerCase() !== 'points') {
        return { error: 'Этот промокод предназначен не для баллов', status: 400 };
      }
      if (promo.max_uses > 0 && promo.used_count >= promo.max_uses) {
        return { error: 'Лимит активаций промокода исчерпан', status: 409 };
      }

      const guestId = await ensureGuestByNick(q, nick);
      const dup = await q(`SELECT 1 FROM promo_activations WHERE guest_id=$1 AND promo_id=$2 LIMIT 1`, [guestId, promo.id]);
      if (dup.rows.length) {
        return { error: 'Вы уже активировали этот промокод', status: 409 };
      }

      const pts = roundMoney(promo.value);
      await q(`INSERT INTO promo_activations (guest_id, promo_id, code, amount) VALUES ($1, $2, $3, $4)`, [guestId, promo.id, code, pts]);
      await q(`UPDATE promo_codes SET used_count = used_count + 1 WHERE id=$1`, [promo.id]);
      const gUpd = await q(
        `UPDATE guests SET points = COALESCE(points, 0) + $1 WHERE id=$2 RETURNING points`,
        [pts, guestId]
      );
      return {
        status: 200,
        code,
        points: pts,
        totalPoints: Number(gUpd.rows[0]?.points ?? pts)
      };
    });

    if (out.error) return sendJSON(res, out.status || 400, { ok: false, error: out.error });
    return sendJSON(res, 200, { ok: true, code: out.code, points: out.points, totalPoints: out.totalPoints });
  }

  if (url === '/api/player/withdraw' && method === 'POST') {
    const amount = roundMoney(body.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      return sendJSON(res, 400, { ok: false, error: 'Сумма вывода должна быть больше 0' });
    }
    const nick = String(body.nick || 'Игрок').trim().slice(0, 64) || 'Игрок';
    const fee = roundMoney(amount * PLAYER_WITHDRAW_FEE_RATE);
    const net = roundMoney(amount - fee);

    await db.withTransaction(async (q) => {
      await ensureGuestByNick(q, nick);
      await q(
        `INSERT INTO withdrawals (date, nick, email, sum, fee, net, status)
         VALUES ($1, $2, $3, $4, $5, $6, 'pending')`,
        [todayStr(), nick, String(body.details || ''), amount, fee, net]
      );
      if (fee > 0) {
        await q(
          `INSERT INTO online (date, type, sum, note) VALUES ($1, 'доход', $2, $3)`,
          [todayStr(), fee, `Комиссия 7% с вывода игрока ${nick} (сумма ${amount})`]
        );
      }
    });

    return sendJSON(res, 200, { ok: true, amount, fee, net });
  }

  // --- ПАНЕЛЬ ДИЛЕРА: КАССА, СЧЁТ ДИЛЕРА, СЕССИИ (20-100, +0.78), ПРОМО НА БАЛЛЫ, ВЫВОД ---
  if (url === '/api/dealer/state' && method === 'GET') {
    const u = new URL(req.url, 'http://x');
    const dealerNick = String(u.searchParams.get('dealerNick') || 'Дилер').trim() || 'Дилер';
    const house = await getHouseBalance();
    const dAcc = await ensureDealerAccount(null, dealerNick);
    return sendJSON(res, 200, {
      ok: true,
      cashbox: house.balance,
      dealerNick: dAcc.dealer_name,
      dealerBalance: roundMoney(dAcc.balance),
      winsCount: Number(dAcc.wins_count) || 0,
      tipsTotal: roundMoney(dAcc.tips_total) || 0
    });
  }

  if (url === '/api/dealer/session' && method === 'POST') {
    const game = String(body.game || '').trim().toLowerCase();
    const bet = roundMoney(body.bet);
    const outcome = String(body.outcome || '').trim().toLowerCase();
    const payout = roundMoney(body.payout ?? 0);
    const nick = String(body.nick || 'Игрок').trim().slice(0, 64) || 'Игрок';
    const dealerNick = String(body.dealerNick || 'Дилер').trim().slice(0, 64) || 'Дилер';

    if (!['blackjack', 'baccarat', 'roulette'].includes(game)) {
      return sendJSON(res, 400, { ok: false, error: 'Неизвестный режим игры' });
    }
    if (!Number.isFinite(bet) || bet < MIN_TABLE_BET || bet > MAX_TABLE_BET) {
      return sendJSON(res, 400, {
        ok: false,
        error: `Лимит ставок за столом: от ${MIN_TABLE_BET} до ${MAX_TABLE_BET}`
      });
    }
    if (!['dealer', 'player', 'tie'].includes(outcome)) {
      return sendJSON(res, 400, { ok: false, error: 'Некорректный исход раздачи' });
    }
    if (!Number.isFinite(payout) || payout < 0) {
      return sendJSON(res, 400, { ok: false, error: 'Некорректная сумма выплаты' });
    }

    const txRes = await db.withTransaction(async (q) => {
      const house = await getHouseBalance(q);
      const projectedCashbox = roundMoney(house.balance + bet - payout);

      if (payout > 0 && (house.balance <= 0 || projectedCashbox < 0)) {
        return { error: EMPTY_CASHBOX_MSG, status: 409 };
      }

      const dAcc = await ensureDealerAccount(q, dealerNick);
      await ensureGuestByNick(q, nick);

      if (bet > 0) {
        await q(
          `INSERT INTO online (date, type, sum, note) VALUES ($1, 'доход', $2, $3)`,
          [todayStr(), bet, `Ставка ${game} (${nick}, дилер ${dAcc.dealer_name})`]
        );
      }
      if (payout > 0) {
        await q(
          `INSERT INTO online (date, type, sum, note) VALUES ($1, 'расход', $2, $3)`,
          [todayStr(), payout, `Выплата ${game} (${nick}, дилер ${dAcc.dealer_name})`]
        );
      }

      let dealerBalance = roundMoney(dAcc.balance);
      let winsCount = Number(dAcc.wins_count) || 0;
      if (outcome === 'dealer') {
        const upd = await q(
          `UPDATE dealer_accounts
           SET balance = ROUND((balance + $1)::numeric, 2),
               wins_count = wins_count + 1,
               updated_at = NOW()
           WHERE dealer_key = $2
           RETURNING balance, wins_count`,
          [DEALER_WIN_PAYOUT, dAcc.dealer_key]
        );
        dealerBalance = roundMoney(upd.rows[0].balance);
        winsCount = Number(upd.rows[0].wins_count);
      }

      await q(
        `INSERT INTO game_history (game, player_name, bet, result, multiplier, status, guest_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [game, nick, bet, payout, bet > 0 ? roundMoney(payout / bet) : 0, outcome, nick]
      );

      const nextHouse = await getHouseBalance(q);
      return {
        status: 200,
        cashbox: nextHouse.balance,
        dealerBalance,
        winsCount
      };
    });

    if (txRes.error) {
      return sendJSON(res, txRes.status || 400, { ok: false, error: txRes.error });
    }

    return sendJSON(res, 200, {
      ok: true,
      cashbox: txRes.cashbox,
      dealerBalance: txRes.dealerBalance,
      winsCount: txRes.winsCount
    });
  }

  if (url === '/api/dealer/promo/points' && method === 'POST') {
    if (body.currency && String(body.currency).toLowerCase() !== 'points') {
      return sendJSON(res, 403, { ok: false, error: 'Дилер может выдавать промокоды только на баллы' });
    }
    const code = String(body.code || '').trim().toUpperCase().slice(0, 32);
    const points = roundMoney(body.points);
    if (!code || !Number.isFinite(points) || points <= 0) {
      return sendJSON(res, 400, { ok: false, error: 'Укажите код и количество баллов больше 0' });
    }
    const nick = String(body.nick || '').trim().slice(0, 64);
    const dealerNick = String(body.dealerNick || 'Дилер').trim().slice(0, 64) || 'Дилер';

    await db.withTransaction(async (q) => {
      await ensureDealerAccount(q, dealerNick);
      if (nick) await ensureGuestByNick(q, nick);
      await q(
        `INSERT INTO promo_codes (code, type, value, min_deposit, max_uses, used_count, active)
         VALUES ($1, 'points', $2, 0, 1, 0, TRUE)
         ON CONFLICT (code) DO UPDATE
         SET type = 'points', value = EXCLUDED.value, active = TRUE`,
        [code, points]
      );
      await logAdminAction('dealer_promo_points', code, JSON.stringify({ points, nick, dealerNick }));
    });

    return sendJSON(res, 200, { ok: true, code, points, type: 'points' });
  }

  if (url === '/api/dealer/payout-request' && method === 'POST') {
    const dealerNick = String(body.dealerNick || 'Дилер').trim().slice(0, 64) || 'Дилер';

    const out = await db.withTransaction(async (q) => {
      const dAcc = await ensureDealerAccount(q, dealerNick);
      const curBal = roundMoney(dAcc.balance);
      if (curBal <= 0) {
        return { error: 'На счёте дилера нет средств для вывода', status: 400 };
      }

      await q(
        `UPDATE dealer_accounts SET balance = 0, updated_at = NOW() WHERE dealer_key = $1`,
        [dAcc.dealer_key]
      );
      const ins = await q(
        `INSERT INTO dealer_payout_requests (dealer_nick, amount, status)
         VALUES ($1, $2, 'pending') RETURNING id`,
        [dAcc.dealer_name, curBal]
      );
      return {
        status: 200,
        requestId: ins.rows[0].id,
        amount: curBal,
        dealerBalance: 0
      };
    });

    if (out.error) return sendJSON(res, out.status || 400, { ok: false, error: out.error });
    return sendJSON(res, 200, {
      ok: true,
      requestId: out.requestId,
      amount: out.amount,
      dealerBalance: out.dealerBalance
    });
  }

  // --- АДМИН-ПАНЕЛЬ: ЗАЯВКИ ДИЛЕРОВ ---
  if (url === '/api/admin/dealer/payout-requests' && method === 'GET') {
    if (!isAdminAuthorized(req, body)) return sendJSON(res, 401, { ok: false, error: 'Нет доступа' });
    const r = await db.query(
      `SELECT id, dealer_nick AS "dealerNick", amount::numeric AS amount, status, created_at AS date
       FROM dealer_payout_requests ORDER BY id DESC LIMIT 100`
    );
    return sendJSON(res, 200, r.rows);
  }

  if (url === '/api/admin/dealer/payout-requests/decide' && method === 'POST') {
    if (!isAdminAuthorized(req, body)) return sendJSON(res, 401, { ok: false, error: 'Нет доступа' });
    const id = parseInt(body.id, 10) || 0;
    const status = String(body.status || '').trim().toLowerCase();
    if (!id || !['approved', 'rejected'].includes(status)) {
      return sendJSON(res, 400, { ok: false, error: 'Неверные параметры' });
    }

    const resTx = await db.withTransaction(async (q) => {
      const qRow = await q(`SELECT * FROM dealer_payout_requests WHERE id=$1 LIMIT 1 FOR UPDATE`, [id]);
      if (!qRow.rows.length) return { error: 'Заявка не найдена', status: 404 };
      const reqRow = qRow.rows[0];
      if (String(reqRow.status).toLowerCase() !== 'pending') {
        return { error: 'Заявка уже обработана', status: 409 };
      }

      const amt = roundMoney(reqRow.amount);
      if (status === 'approved') {
        const house = await getHouseBalance(q);
        if (house.balance < amt) {
          return { error: EMPTY_CASHBOX_MSG, status: 409 };
        }
        await q(
          `INSERT INTO online (date, type, sum, note) VALUES ($1, 'расход', $2, $3)`,
          [todayStr(), amt, `Выплата дилеру ${reqRow.dealer_nick} по заявке #${id}`]
        );
      } else {
        const dAcc = await ensureDealerAccount(q, reqRow.dealer_nick);
        await q(
          `UPDATE dealer_accounts SET balance = ROUND((balance + $1)::numeric, 2), updated_at = NOW() WHERE dealer_key = $2`,
          [amt, dAcc.dealer_key]
        );
      }

      await q(`UPDATE dealer_payout_requests SET status=$1 WHERE id=$2`, [status, id]);
      return { status: 200, id, statusDecided: status };
    });

    if (resTx.error) return sendJSON(res, resTx.status || 400, { ok: false, error: resTx.error });
    await logAdminAction('dealer_payout_' + status, 'dealer_payout#' + id, null);
    return sendJSON(res, 200, { ok: true, id: resTx.id, status: resTx.statusDecided });
  }

  // --- Авторизация kw_users + guests ---
  if (url === '/api/auth' && method === 'POST') {
    const mode = body.mode === 'register' ? 'register' : 'login';
    const login = String(body.login || '').trim();
    const password = String(body.password || '');
    if (login.length < 3) return sendJSON(res, 400, { ok: false, error: 'Логин должен быть не короче 3 символов' });
    if (password.length < 4) return sendJSON(res, 400, { ok: false, error: 'Пароль должен быть не короче 4 символов' });

    const key = login.toLowerCase();
    if (mode === 'register') {
      const exists = await db.query('SELECT id FROM kw_users WHERE username_key = $1 LIMIT 1', [key]);
      if (exists.rows.length > 0) return sendJSON(res, 409, { ok: false, error: 'Этот логин уже занят' });

      const id = String(Math.floor(10000 + Math.random() * 89999));
      const salt = crypto.randomBytes(16).toString('hex');
      const passwordHash = hashPassword(password, salt);
      const token = crypto.randomBytes(24).toString('hex');
      const now = Date.now();
      const cardCode = await generateUniqueCardCode();

      await db.withTransaction(async (q) => {
        await q(
          `INSERT INTO kw_users (id, username_key, name, salt, password_hash, balance, ops_json, bets_json, promos_json, created_at)
           VALUES ($1, $2, $3, $4, $5, 0, '[]', '[]', '[]', $6)`,
          [id, key, login, salt, passwordHash, now]
        );
        await q(
          `INSERT INTO guests (id, name, pass, rank, card_code, bonus_balance, deposit_balance, first_deposit_bonus_used)
           VALUES ($1, $2, $3, 'Bronze', $4, 0, 0, FALSE) ON CONFLICT (id) DO NOTHING`,
          [id, login, password, cardCode]
        );
        await q('INSERT INTO kw_sessions (token, user_id, created_at) VALUES ($1, $2, $3)', [token, id, now]);
      });

      const createdUser = { id, name: login, balance: 0, ops: [], bets: [], promos: [] };
      return sendJSON(
        res,
        200,
        { ok: true, token, balance: 0, user: sanitizeUser(createdUser) },
        { 'Set-Cookie': `kw_token=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000` }
      );
    }

    const uRes = await db.query('SELECT * FROM kw_users WHERE username_key = $1 LIMIT 1', [key]);
    if (uRes.rows.length === 0) return sendJSON(res, 404, { ok: false, error: 'Аккаунт не найден' });
    const row = uRes.rows[0];
    if (hashPassword(password, row.salt) !== row.password_hash) {
      return sendJSON(res, 401, { ok: false, error: 'Неверный пароль' });
    }

    const gExists = await db.query('SELECT id FROM guests WHERE id=$1 LIMIT 1', [row.id]);
    if (!gExists.rows.length) {
      const code = await generateUniqueCardCode();
      await db.query(
        `INSERT INTO guests (id, name, pass, rank, card_code, deposit_balance, bonus_balance)
         VALUES ($1, $2, $3, 'Bronze', $4, $5, 0) ON CONFLICT (id) DO NOTHING`,
        [row.id, row.name, password, code, roundMoney(row.balance)]
      );
    }

    const token = crypto.randomBytes(24).toString('hex');
    await db.query('INSERT INTO kw_sessions (token, user_id, created_at) VALUES ($1, $2, $3)', [token, row.id, Date.now()]);
    const { user } = await resolveUser(req, { token, playerId: row.id });
    return sendJSON(
      res,
      200,
      { ok: true, token, balance: user.balance, user: sanitizeUser(user) },
      { 'Set-Cookie': `kw_token=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000` }
    );
  }

  if (url === '/api/logout' && method === 'POST') {
    const { token } = extractTokenAndPlayerId(req, body);
    if (token) await db.query('DELETE FROM kw_sessions WHERE token = $1', [token]);
    return sendJSON(
      res,
      200,
      { ok: true },
      { 'Set-Cookie': 'kw_token=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0' }
    );
  }

  // --- Единый баланс (/api/me, /api/balance/*) ---
  if (url === '/api/me' && method === 'GET') {
    const u = new URL(req.url, 'http://x');
    const qId = u.searchParams.get('playerId') || u.searchParams.get('guest_id') || u.searchParams.get('id') || '';
    const { user, token } = await resolveUser(req, qId ? { playerId: qId } : {});
    if (!user) return sendJSON(res, 401, { ok: false, error: 'Требуется авторизация' });
    return sendJSON(res, 200, { ok: true, token, balance: user.balance, user: sanitizeUser(user) });
  }

  if (url === '/api/balance/deposit' && method === 'POST') {
    const { user, token } = await resolveUser(req, body);
    if (!user) return sendJSON(res, 401, { ok: false, error: 'Требуется авторизация' });
    const resSync = await syncUserBalance(user.id, {
      action: 'deposit',
      amount: body.amount,
      bank: body.bank,
      note: body.note
    });
    if (resSync.error) return sendJSON(res, resSync.status || 400, { ok: false, error: resSync.error });
    return sendJSON(res, 200, { ok: true, token, balance: resSync.balance, user: sanitizeUser(resSync.user) });
  }

  if (url === '/api/balance/bet' && method === 'POST') {
    const { user, token } = await resolveUser(req, body);
    if (!user) return sendJSON(res, 401, { ok: false, error: 'Требуется авторизация' });
    const game = ALLOWED_MODES.has(body.game) ? body.game : 'game';
    const resSync = await syncUserBalance(user.id, {
      action: 'bet',
      amount: body.amount,
      game,
      mult: body.mult,
      ledgerNote: `${game} bet (${user.id})`
    });
    if (resSync.error) {
      return sendJSON(res, resSync.status || 400, { ok: false, error: resSync.error, balance: resSync.balance });
    }
    return sendJSON(res, 200, { ok: true, token, balance: resSync.balance, user: sanitizeUser(resSync.user) });
  }

  if (url === '/api/balance/win' && method === 'POST') {
    const { user, token } = await resolveUser(req, body);
    if (!user) return sendJSON(res, 401, { ok: false, error: 'Требуется авторизация' });
    const game = ALLOWED_MODES.has(body.game) ? body.game : 'game';
    const winAmt = roundMoney(body.amount);
    const resSync = await syncUserBalance(user.id, {
      action: 'win',
      amount: winAmt,
      betAmount: body.bet_amount,
      game,
      mult: body.mult,
      ledgerNote: winAmt > 0 ? `${game} win (${user.id})` : null
    });
    if (resSync.error) return sendJSON(res, resSync.status || 400, { ok: false, error: resSync.error });
    return sendJSON(res, 200, { ok: true, token, balance: resSync.balance, user: sanitizeUser(resSync.user) });
  }

  if (url === '/api/balance/set' && method === 'POST') {
    const targetRaw = body.targetId || body.playerId || body.guest_id || body.userId || body.id || body.nick || '';
    let targetId = targetRaw ? await findGuestIdByKey(targetRaw) : '';
    if (!targetId) {
      const { user } = await resolveUser(req, body);
      if (!user) return sendJSON(res, 401, { ok: false, error: 'Требуется авторизация или ID игрока' });
      targetId = user.id;
    }
    const game = ALLOWED_MODES.has(body.game) ? body.game : 'sync';
    const resSync = await syncUserBalance(targetId, {
      action: 'set',
      balance: body.balance,
      game,
      mult: body.mult,
      note: body.note
    });
    if (resSync.error) return sendJSON(res, resSync.status || 400, { ok: false, error: resSync.error });
    return sendJSON(res, 200, { ok: true, balance: resSync.balance, user: sanitizeUser(resSync.user) });
  }

  if (url === '/api/balance/sync' && method === 'POST') {
    const guestId = String(body.guest_id || body.player_id || '').trim();
    const action = String(body.action || 'get').trim();
    const game = ALLOWED_MODES.has(body.game) ? body.game : 'game';
    const resSync = await syncUserBalance(guestId, {
      action,
      amount: body.amount,
      betAmount: body.bet_amount,
      balance: body.balance,
      game,
      ledgerNote:
        action === 'bet'
          ? `${game} bet (${guestId})`
          : action === 'win' && roundMoney(body.amount) > 0
            ? `${game} win (${guestId})`
            : null
    });
    if (resSync.error) return sendJSON(res, resSync.status || 400, { error: resSync.error });
    return sendJSON(res, 200, {
      ok: true,
      balance: resSync.balance,
      deposit_balance: resSync.deposit_balance,
      bonus_balance: resSync.bonus_balance,
      wagering: resSync.wagering,
      user: resSync.user
    });
  }

  // --- Сохранение / восстановление активного бонусного раунда ---
  if (url === '/api/bonus/session') {
    const { user } = await resolveUser(req, body);
    const u = new URL(req.url, 'http://x');
    const qId = u.searchParams.get('guest_id') || u.searchParams.get('playerId') || u.searchParams.get('id') || '';
    const targetId = (user && user.id) || String(body.guest_id || body.playerId || body.userId || qId || '').trim();
    if (!targetId) return sendJSON(res, 400, { ok: false, error: 'Не указан ID игрока' });

    if (method === 'GET') {
      const r = await db.query('SELECT * FROM bonus_sessions WHERE user_id=$1 LIMIT 1', [targetId]);
      const row = r.rows[0] || null;
      return sendJSON(res, 200, {
        ok: true,
        session: row
          ? {
              userId: row.user_id,
              game: row.game,
              tier: row.tier,
              bet: roundMoney(row.bet),
              fsLeft: Number(row.fs_left),
              multIdx: Number(row.mult_idx),
              bonusWinTotal: roundMoney(row.bonus_win_total),
              status: row.status,
              state: row.state_json || {},
              updatedAt: row.updated_at
            }
          : null
      });
    }

    if (method === 'POST') {
      const game = String(body.game || 'ether_forge');
      const tier = body.tier === 'super' ? 'super' : 'regular';
      const bet = roundMoney(body.bet ?? 6);
      const fsLeft = Math.max(0, Math.floor(Number(body.fsLeft ?? 8)));
      const multIdx = Math.max(0, Math.min(8, Math.floor(Number(body.multIdx ?? 0))));
      const bonusWinTotal = Math.max(0, roundMoney(body.bonusWinTotal ?? 0));
      const status = body.status === 'finished' ? 'finished' : 'active';
      const stateJson = body.state && typeof body.state === 'object' ? body.state : {};

      const up = await db.query(
        `INSERT INTO bonus_sessions (user_id, game, tier, bet, fs_left, mult_idx, bonus_win_total, status, state_json, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, NOW())
         ON CONFLICT (user_id) DO UPDATE SET
           game = EXCLUDED.game,
           tier = EXCLUDED.tier,
           bet = EXCLUDED.bet,
           fs_left = EXCLUDED.fs_left,
           mult_idx = EXCLUDED.mult_idx,
           bonus_win_total = EXCLUDED.bonus_win_total,
           status = EXCLUDED.status,
           state_json = EXCLUDED.state_json,
           updated_at = NOW()
         RETURNING *`,
        [targetId, game, tier, bet, fsLeft, multIdx, bonusWinTotal, status, JSON.stringify(stateJson)]
      );
      const row = up.rows[0];
      return sendJSON(res, 200, {
        ok: true,
        session: {
          userId: row.user_id,
          game: row.game,
          tier: row.tier,
          bet: roundMoney(row.bet),
          fsLeft: Number(row.fs_left),
          multIdx: Number(row.mult_idx),
          bonusWinTotal: roundMoney(row.bonus_win_total),
          status: row.status,
          state: row.state_json || {},
          updatedAt: row.updated_at
        }
      });
    }

    if (method === 'DELETE') {
      await db.query('DELETE FROM bonus_sessions WHERE user_id=$1', [targetId]);
      return sendJSON(res, 200, { ok: true });
    }
  }

  // --- СЛОТ «ЭФИРНАЯ КУЗНИЦА» ---
  if (url === '/api/ether_forge/spin' && method === 'POST') {
    const { user } = await resolveUser(req, body);
    const guestId = String(body.guest_id || body.player_id || (user && user.id) || '').trim();
    const bet = roundMoney(body.bet);
    if (!guestId) return sendJSON(res, 400, { error: 'Войдите в аккаунт' });
    if (bet < 1) return sendJSON(res, 400, { error: 'Мин 1 ₽' });

    const debited = await debitBet(guestId, bet, {
      game: 'ether_forge',
      mult: 'SPIN',
      ledgerNote: `Ether Forge bet (${guestId})`
    });
    if (debited.error) {
      return sendJSON(res, debited.status || 400, { error: debited.error });
    }

    const rtp = await getPlayerRTP(guestId);
    const result = spinEtherForge(rtp, bet);
    let finalSync = debited;
    if (result.win > 0) {
      finalSync = await creditWin(guestId, result.win, bet, {
        game: 'ether_forge',
        mult: `${result.mult}x`,
        ledgerNote: `Ether Forge win (${guestId})`,
        recordSession: false
      });
    }
    await recordSession(guestId, bet, result.win);
    await db.query(
      `INSERT INTO game_history (game, player_name, bet, result, multiplier, status, guest_id) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      ['ether_forge', guestId, bet, result.win, result.mult, result.win > 0 ? 'win' : 'lose', guestId]
    );

    return sendJSON(res, 200, {
      ok: true,
      reels: result.reels,
      multiplier: result.mult,
      win: result.win,
      balance: finalSync.balance,
      deposit_balance: finalSync.deposit_balance,
      bonus_balance: finalSync.bonus_balance,
      wagering: finalSync.wagering,
      user: finalSync.user
    });
  }

  // --- CRASH ---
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
        win: b.cashed_out ? Math.round(b.amount * b.cashout_mult) : 0
      });
      if (isBot) { totalBotsBets += b.amount; botsCount++; }
      else { totalBank += b.amount; totalPlayers++; }
    });
    if (guestId) {
      try {
        const r = await db.query(
          `SELECT id, amount, cashed_out, cashout_mult FROM crash_bets WHERE guest_id=$1 AND round_id=$2 ORDER BY id DESC LIMIT 1`,
          [guestId, crashState.roundId]
        );
        if (r.rows.length) {
          myBet = { bet_id: r.rows[0].id, amount: parseFloat(r.rows[0].amount), cashed_out: r.rows[0].cashed_out, cashout_mult: parseFloat(r.rows[0].cashout_mult) || 0 };
          if (!bets.find((b) => b.guest_id === guestId)) {
            bets.push({
              guest_id: guestId,
              display_name: '⭐ ' + guestId,
              is_bot: false,
              amount: myBet.amount,
              cashed_out: myBet.cashed_out,
              cashout_mult: myBet.cashout_mult,
              win: myBet.cashed_out ? Math.round(myBet.amount * myBet.cashout_mult) : 0
            });
            totalBank += myBet.amount;
            totalPlayers++;
          }
        }
      } catch (_) {}
    }
    return sendJSON(res, 200, {
      ...round,
      my_bet: myBet,
      bets,
      total_bank: totalBank,
      total_players: totalPlayers,
      total_bots_bets: totalBotsBets,
      bots_count: botsCount,
      history: crashState.history,
      jackpot
    });
  }

  if (url === '/api/crash/current' && method === 'GET') return sendJSON(res, 200, getPublicCrashState());
  if (url === '/api/crash/history' && method === 'GET') return sendJSON(res, 200, { history: crashState.history });

  if (url === '/api/crash/start' && method === 'POST') {
    const guestId = String(body.guest_id || body.player_id || '');
    const amt = parseFloat(body.amount) || 0;
    if (amt < 1) return sendJSON(res, 400, { error: 'Мин 1 ₽' });
    if (!guestId) return sendJSON(res, 400, { error: 'Войдите' });
    if (crashState.status !== 'waiting') return sendJSON(res, 400, { error: 'Раунд уже начался' });
    const existing = await db.query(`SELECT id, amount FROM crash_bets WHERE guest_id=$1 AND round_id=$2 AND cashed_out=FALSE LIMIT 1`, [guestId, crashState.roundId]);
    if (existing.rows.length) return sendJSON(res, 400, { error: 'У вас уже есть ставка', bet_id: existing.rows[0].id, amount: parseFloat(existing.rows[0].amount) });
    const debited = await debitBet(guestId, amt, {
      game: 'crash',
      mult: 'BET',
      ledgerNote: `Crash bet r#${crashState.roundId} (${guestId})`
    });
    if (debited.error) {
      return sendJSON(res, debited.status || 400, { error: debited.error });
    }
    const r = await db.query(`INSERT INTO crash_bets (guest_id, amount, crash_point, round_id) VALUES ($1, $2, 0, $3) RETURNING id`, [guestId, amt, crashState.roundId]);
    return sendJSON(res, 200, {
      ok: true,
      bet_id: r.rows[0].id,
      amount: amt,
      round_id: crashState.roundId,
      balance: debited.balance,
      deposit_balance: debited.deposit_balance,
      bonus_balance: debited.bonus_balance,
      wagering: debited.wagering
    });
  }

  if (url === '/api/crash/cashout' && method === 'POST') {
    const betId = parseInt(body.bet_id, 10) || 0;
    const mult = parseFloat(body.mult) || 0;
    const guestId = String(body.guest_id || body.player_id || '');
    if (crashState.status !== 'flying') return sendJSON(res, 400, { error: 'Раунд не в полёте' });
    const r = await db.query(`SELECT * FROM crash_bets WHERE id=$1 AND guest_id=$2 AND cashed_out=FALSE AND round_id=$3`, [betId, guestId, crashState.roundId]);
    if (!r.rows.length) return sendJSON(res, 400, { error: 'Ставка не найдена' });
    if (mult > crashState.crashPoint) return sendJSON(res, 400, { error: 'Краш уже случился', crash_point: crashState.crashPoint });
    const bet = r.rows[0];
    let win = Math.round(parseFloat(bet.amount) * mult * 100) / 100;
    if (win > MAX_WIN) win = MAX_WIN;
    await db.query('UPDATE crash_bets SET cashed_out=TRUE, cashout_mult=$1, crash_point=$2 WHERE id=$3', [mult, crashState.crashPoint, betId]);
    const credited = await creditWin(guestId, win, parseFloat(bet.amount), {
      game: 'crash',
      mult: `${mult}x`,
      ledgerNote: `Crash cashout r#${crashState.roundId} (${guestId})`
    });
    await db.query(
      `INSERT INTO game_history (game, player_name, bet, result, multiplier, status, guest_id) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      ['crash', guestId, parseFloat(bet.amount), win, mult, 'win', guestId]
    );
    return sendJSON(res, 200, {
      ok: true,
      win,
      mult,
      balance: credited.balance,
      deposit_balance: credited.deposit_balance,
      bonus_balance: credited.bonus_balance,
      wagering: credited.wagering
    });
  }

  // --- MINER ---
  if (url === '/api/miner/start' && method === 'POST') {
    const guestId = String(body.guest_id || '').trim();
    const bet = parseFloat(body.bet) || 0;
    if (bet < 1) return sendJSON(res, 400, { error: 'Мин 1 ₽' });
    const debited = await debitBet(guestId, bet, {
      game: 'miner',
      mult: 'BET',
      ledgerNote: `Miner bet (${guestId})`
    });
    if (debited.error) {
      return sendJSON(res, debited.status || 400, { error: debited.error });
    }
    const minePos = Math.floor(Math.random() * 25);
    const r = await db.query(`INSERT INTO miner_games (guest_id, bet, mine_pos, steps) VALUES ($1, $2, $3, 0) RETURNING id`, [guestId, bet, minePos]);
    return sendJSON(res, 200, {
      ok: true,
      game_id: r.rows[0].id,
      balance: debited.balance,
      deposit_balance: debited.deposit_balance,
      bonus_balance: debited.bonus_balance
    });
  }

  if (url === '/api/miner/step' && method === 'POST') {
    const guestId = String(body.guest_id || '').trim();
    const gameId = parseInt(body.game_id, 10) || 0;
    const cellIndex = parseInt(body.cell_index, 10);
    if (!gameId) return sendJSON(res, 400, { error: 'Нет game_id' });
    if (isNaN(cellIndex) || cellIndex < 0 || cellIndex > 24) return sendJSON(res, 400, { error: 'Неверная ячейка' });
    const r = await db.query(`SELECT * FROM miner_games WHERE id=$1 AND guest_id=$2 AND alive=TRUE AND cashed_out=FALSE`, [gameId, guestId]);
    if (!r.rows.length) return sendJSON(res, 400, { error: 'Игра не найдена' });
    const game = r.rows[0];
    const opened = (game.opened || '').split(',').filter((x) => x !== '');
    if (opened.includes(String(cellIndex))) return sendJSON(res, 400, { error: 'Ячейка уже открыта' });
    if (cellIndex === game.mine_pos) {
      await db.query('UPDATE miner_games SET alive=FALSE WHERE id=$1', [gameId]);
      await recordSession(guestId, parseFloat(game.bet), 0);
      await db.query(`INSERT INTO online (date, type, sum, note) VALUES ($1, 'доход', $2, $3)`, [todayStr(), parseFloat(game.bet), `Miner lose (${guestId})`]);
      await db.query(
        `INSERT INTO game_history (game, player_name, bet, result, multiplier, status, guest_id) VALUES ($1,$2,$3,0,0,'lose',$4)`,
        ['miner', guestId, parseFloat(game.bet), guestId]
      );
      const bal = await getBalance(guestId);
      return sendJSON(res, 200, { ok: true, survive: false, mine_pos: game.mine_pos, mult: 0, balance: bal.total });
    }
    opened.push(String(cellIndex));
    const newStep = game.steps + 1;
    const baseMult = Math.pow(1.2, newStep - 1);
    await db.query('UPDATE miner_games SET opened=$1, steps=$2 WHERE id=$3', [opened.join(','), newStep, gameId]);
    const rtp = await getPlayerRTP(guestId);
    return sendJSON(res, 200, { ok: true, survive: true, mult: Math.round(baseMult * 100) / 100, next_mult: Math.round(baseMult * 1.2 * 100) / 100, steps: newStep, rtp: Math.round(rtp * 100) / 100 });
  }

  if (url === '/api/miner/cashout' && method === 'POST') {
    const guestId = String(body.guest_id || '').trim();
    const gameId = parseInt(body.game_id, 10) || 0;
    if (!gameId) return sendJSON(res, 400, { error: 'Нет game_id' });
    const r = await db.query(`SELECT * FROM miner_games WHERE id=$1 AND guest_id=$2 AND alive=TRUE AND cashed_out=FALSE`, [gameId, guestId]);
    if (!r.rows.length) return sendJSON(res, 400, { error: 'Игра не найдена' });
    const game = r.rows[0];
    if (game.steps < 1) return sendJSON(res, 400, { error: 'Откройте ячейку' });
    const mult = Math.pow(1.2, game.steps - 1);
    let win = Math.round(parseFloat(game.bet) * mult * 100) / 100;
    if (win > MAX_WIN) win = MAX_WIN;
    const credited = await creditWin(guestId, win, parseFloat(game.bet), {
      game: 'miner',
      mult: `${Math.round(mult * 100) / 100}x`,
      ledgerNote: `Miner cashout (${guestId})`
    });
    await db.query('UPDATE miner_games SET cashed_out=TRUE WHERE id=$1', [gameId]);
    await db.query(`INSERT INTO game_history (game, player_name, bet, result, multiplier, status, guest_id) VALUES ($1,$2,$3,$4,$5,$6,$7)`, ['miner', guestId, parseFloat(game.bet), win, Math.round(mult * 100) / 100, 'win', guestId]);
    return sendJSON(res, 200, {
      ok: true,
      win,
      balance: credited.balance,
      deposit_balance: credited.deposit_balance,
      bonus_balance: credited.bonus_balance,
      mult: Math.round(mult * 100) / 100
    });
  }

  // --- PLINKO & CASES ---
  if (url === '/api/plinko/drop' && method === 'POST') {
    const guestId = String(body.guest_id || '').trim();
    const bet = Math.round((parseFloat(body.bet) || 0) * 100) / 100;
    if (bet < 1) return sendJSON(res, 400, { error: 'Мин 1 ₽' });
    const debited = await debitBet(guestId, bet, {
      game: 'plinko',
      mult: 'DROP',
      ledgerNote: `Plinko bet (${guestId})`
    });
    if (debited.error) {
      return sendJSON(res, debited.status || 400, { error: debited.error });
    }
    const rtp = await getPlayerRTP(guestId);
    const result = spinWithRTP(rtp, bet, 'plinko', { risk: body.risk || 'medium' });
    let finalSync = debited;
    if (result.win > 0) {
      finalSync = await creditWin(guestId, result.win, bet, {
        game: 'plinko',
        mult: `${result.mult}x`,
        ledgerNote: `Plinko win (${guestId})`,
        recordSession: false
      });
    }
    await recordSession(guestId, bet, result.win);
    await db.query(`INSERT INTO game_history (game, player_name, bet, result, multiplier, status, guest_id) VALUES ($1,$2,$3,$4,$5,$6,$7)`, ['plinko', guestId, bet, result.win, result.mult, result.win > bet ? 'win' : 'lose', guestId]);
    return sendJSON(res, 200, {
      ok: true,
      path: result.path,
      slot: result.slot,
      multiplier: result.mult,
      win: result.win,
      balance: finalSync.balance,
      deposit_balance: finalSync.deposit_balance,
      bonus_balance: finalSync.bonus_balance,
      wagering: finalSync.wagering
    });
  }

  if (url === '/api/cases/open' && method === 'POST') {
    const { guest_id, case_name } = body;
    if (!guest_id || !case_name) return sendJSON(res, 400, { error: 'no data' });
    const c = CASES[case_name];
    if (!c) return sendJSON(res, 400, { error: 'Кейс не найден' });
    const debited = await debitBet(guest_id, c.price, {
      game: 'cases',
      mult: case_name,
      ledgerNote: `Case ${case_name} (${guest_id})`
    });
    if (debited.error) {
      return sendJSON(res, debited.status || 400, { error: debited.error });
    }
    const rtp = await getPlayerRTP(guest_id);
    const result = spinWithRTP(rtp, c.price, 'case', { caseName: case_name });
    const prize = result.prize;
    let finalSync = debited;
    if (prize > 0) {
      finalSync = await creditWin(guest_id, prize, c.price, {
        game: 'cases',
        mult: case_name,
        ledgerNote: `Case ${case_name} win (${guest_id})`,
        recordSession: false
      });
    }
    await recordSession(guest_id, c.price, prize);
    await db.query(
      `INSERT INTO game_history (game, player_name, bet, result, multiplier, status, guest_id) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      ['cases', guest_id, c.price, prize, c.price > 0 ? roundMoney(prize / c.price) : 0, prize > 0 ? 'win' : 'lose', guest_id]
    );
    return sendJSON(res, 200, {
      ok: true,
      prize,
      balance: finalSync.balance,
      deposit_balance: finalSync.deposit_balance,
      bonus_balance: finalSync.bonus_balance,
      wagering: finalSync.wagering
    });
  }

  // --- LAST-WINS & LEADERBOARD ---
  if (url === '/api/last-wins' && method === 'GET') {
    const u = new URL(req.url, 'http://x');
    const limit = Math.min(50, parseInt(u.searchParams.get('limit'), 10) || 20);
    try {
      const r = await db.query(
        `SELECT 'crash' AS game, guest_id AS player, amount AS bet, amount * cashout_mult AS win, ROUND(cashout_mult::numeric, 2) AS mult, created_at
         FROM crash_bets WHERE cashed_out = TRUE AND cashout_mult >= 1.5 AND guest_id NOT LIKE 'BOT%'
         UNION ALL
         SELECT game, player_name, bet, result AS win, CASE WHEN bet > 0 THEN ROUND((result / bet)::numeric, 2) ELSE 0 END AS mult, created_at
         FROM game_history WHERE result > bet AND game IN ('miner','plinko','cases','ether_forge')
         ORDER BY created_at DESC LIMIT $1`,
        [limit]
      );
      let wins = r.rows;
      for (let i = 0; i < 6; i++) wins.push(generateBotWin());
      wins.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
      return sendJSON(res, 200, wins.slice(0, limit));
    } catch (_) {
      const fakeWins = [];
      for (let i = 0; i < limit; i++) fakeWins.push(generateBotWin());
      return sendJSON(res, 200, fakeWins);
    }
  }

  if (url === '/api/leaderboard' && method === 'GET') {
    try {
      const r = await db.query(`
        SELECT g.id, g.name, g.rank, COALESCE(g.session_turnover, 0)::numeric AS turnover, COALESCE(g.points, 0) AS points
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
    } catch (_) {
      return sendJSON(res, 200, { leaders: [] });
    }
  }

  // --- DEPOSITS & WITHDRAWALS ---
  if (url === '/api/deposits' && method === 'GET') {
    const r = await db.query('SELECT * FROM deposits ORDER BY id DESC');
    return sendJSON(res, 200, r.rows);
  }
  if (url === '/api/deposits' && method === 'POST') {
    const amt = Math.round((parseFloat(body.sum) || 0) * 100) / 100;
    if (amt < 50) return sendJSON(res, 400, { error: 'Мин 50 ₽' });
    const rawGuestId = String(body.guest_id || body.playerId || body.userId || '').trim();
    const rawNick = String(body.nick || body.name || rawGuestId || '').trim();
    const wantWelcomeBonus = Boolean(body.with_welcome_bonus);

    let guest = null;
    if (rawGuestId) {
      const gq = await db.query('SELECT * FROM guests WHERE LOWER(id)=LOWER($1) LIMIT 1', [rawGuestId]);
      if (gq.rows.length) guest = gq.rows[0];
    }
    if (!guest && rawNick) {
      const gq = await db.query('SELECT * FROM guests WHERE LOWER(name)=LOWER($1) OR LOWER(id)=LOWER($1) OR LOWER(card_code)=LOWER($1) LIMIT 1', [rawNick]);
      if (gq.rows.length) guest = gq.rows[0];
    }
    if (!guest && (rawGuestId || rawNick)) {
      const resolvedId = await findGuestIdByKey(rawGuestId || rawNick);
      if (resolvedId) {
        const gq = await db.query('SELECT * FROM guests WHERE id=$1 LIMIT 1', [resolvedId]);
        if (gq.rows.length) guest = gq.rows[0];
      }
    }

    let applyBonus = false;
    let bonusAmt = 0;
    if (wantWelcomeBonus) {
      if (!guest) return sendJSON(res, 400, { error: 'Войдите в аккаунт, чтобы получить приветственный бонус +100%' });
      if (guest.first_deposit_bonus_used) return sendJSON(res, 400, { error: 'Приветственный бонус +100% уже был использован' });
      if (amt < 200) return sendJSON(res, 400, { error: 'Для бонуса +100% минимальная сумма пополнения — 200 ₽' });
      applyBonus = true;
      bonusAmt = Math.min(amt, 5000);
    }

    const finalGuestId = guest ? guest.id : (rawGuestId || null);
    const finalNick = guest ? (guest.name || guest.id) : (rawNick || 'Игрок');

    const r = await db.query(
      `INSERT INTO deposits (date, nick, email, sum, guest_id, with_welcome_bonus, bonus_amount, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [todayStr(), finalNick, body.email || '', amt, finalGuestId, applyBonus, bonusAmt, 'pending']
    );
    return sendJSON(res, 200, { ok: true, deposit: r.rows[0], with_welcome_bonus: applyBonus, bonus_amount: bonusAmt });
  }

  if (url.startsWith('/api/deposits/') && (method === 'PUT' || method === 'POST')) {
    const id = url.split('/')[3];
    const depQ = await db.query('SELECT * FROM deposits WHERE id=$1', [id]);
    if (!depQ.rows.length) return sendJSON(res, 404, { ok: false, error: 'Заявка не найдена' });
    const depRow = depQ.rows[0];
    const prevStatus = String(depRow.status || '').toLowerCase();
    const rawNextStatus = String(body.status || 'approved').toLowerCase();
    const nextStatus = ['approved', 'paid', 'done', 'accept', 'accepted', 'confirm', 'confirmed'].includes(rawNextStatus)
      ? 'approved'
      : rawNextStatus;

    let targetGuestId = '';
    let newBalance = null;
    if (nextStatus === 'approved' && prevStatus !== 'approved') {
      const sum = roundMoney(parseFloat(depRow.sum) || 0);
      const lookupKey = String(depRow.guest_id || body.guest_id || depRow.nick || body.nick || '').trim();
      targetGuestId = await findGuestIdByKey(lookupKey);

      if (!targetGuestId && lookupKey) {
        const uByLogin = await db.query(
          `SELECT id, name FROM kw_users WHERE username_key=LOWER($1) OR LOWER(name)=LOWER($1) OR LOWER(id)=LOWER($1) LIMIT 1`,
          [lookupKey]
        );
        if (uByLogin.rows.length) {
          targetGuestId = uByLogin.rows[0].id;
          await db.withTransaction((q) => ensurePlayerRecords(q, targetGuestId, uByLogin.rows[0].name));
        }
      }

      if (!targetGuestId) {
        return sendJSON(res, 400, {
          ok: false,
          error: `Не найден аккаунт игрока для заявки #${id} (guest_id: "${depRow.guest_id || ''}", nick: "${depRow.nick || ''}")`
        });
      }

      const gRes = await db.query('SELECT * FROM guests WHERE id=$1 LIMIT 1', [targetGuestId]);
      const g = gRes.rows[0];
      const canGrantWelcome = Boolean(depRow.with_welcome_bonus) && !(g && g.first_deposit_bonus_used);
      const bonusToCredit = canGrantWelcome ? roundMoney(parseFloat(depRow.bonus_amount) || Math.min(sum, 5000)) : 0;
      const wagerToAdd = roundMoney(bonusToCredit * 5);

      const synced = await syncUserBalance(targetGuestId, {
        action: 'deposit',
        amount: sum,
        bonusAmount: bonusToCredit,
        wageringRequired: wagerToAdd,
        markFirstDepositBonus: canGrantWelcome,
        bank: 'Заявка #' + id,
        note: `Зачисление заявки #${id}`,
        ledgerNote: `Deposit approved #${id} (${targetGuestId})`
      });
      if (synced.error) {
        return sendJSON(res, synced.status || 400, { ok: false, error: synced.error });
      }
      newBalance = synced.balance;
    }

    await db.query('UPDATE deposits SET status=$1 WHERE id=$2', [nextStatus, id]);
    await logAdminAction('deposit_' + nextStatus, 'deposit#' + id, JSON.stringify({ status: nextStatus, guestId: targetGuestId || null }));
    return sendJSON(res, 200, { ok: true, status: nextStatus, guest_id: targetGuestId || null, balance: newBalance });
  }

  if (url === '/api/withdrawals' && method === 'GET') {
    const r = await db.query('SELECT * FROM withdrawals ORDER BY id DESC');
    return sendJSON(res, 200, r.rows);
  }
  if (url === '/api/withdrawals' && method === 'POST') {
    const sum = Math.round((parseFloat(body.sum) || 0) * 100) / 100;
    if (sum < 500) return sendJSON(res, 400, { error: 'Мин 500 ₽' });
    const gRes = await db.query(`SELECT * FROM guests WHERE LOWER(name) = LOWER($1) OR id=$1 LIMIT 1`, [body.nick]);
    if (!gRes.rows.length) return sendJSON(res, 404, { error: 'Не найден' });
    const g = gRes.rows[0];
    const dep = parseFloat(g.deposit_balance) || 0;
    if (dep < sum) return sendJSON(res, 400, { error: `Доступно: ${dep.toFixed(2)} ₽` });
    await db.query('UPDATE guests SET deposit_balance = deposit_balance - $1 WHERE id=$2', [sum, g.id]);
    await syncUserBalance(g.id, { action: 'get' });
    const fee = Math.round(sum * PLAYER_WITHDRAW_FEE_RATE * 100) / 100;
    const net = Math.round((sum - fee) * 100) / 100;
    const r = await db.query(`INSERT INTO withdrawals (date, nick, email, sum, fee, net, status) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`, [todayStr(), g.name, body.email || '', sum, fee, net, 'pending']);
    await db.query(`INSERT INTO online (date, type, sum, note) VALUES ($1, 'доход', $2, $3)`, [todayStr(), fee, `Withdraw fee 7% (${g.name})`]);
    return sendJSON(res, 200, { ok: true, withdrawal: r.rows[0] });
  }

  if (url.startsWith('/api/withdrawals/') && (method === 'PUT' || method === 'POST')) {
    if (!isAdminAuthorized(req, body)) return sendJSON(res, 401, { ok: false, error: 'Нет доступа' });
    const id = url.split('/')[3];
    const wRes = await db.query('SELECT * FROM withdrawals WHERE id=$1 LIMIT 1', [id]);
    if (!wRes.rows.length) return sendJSON(res, 404, { ok: false, error: 'Заявка на вывод не найдена' });
    const wRow = wRes.rows[0];
    const prevStatus = String(wRow.status || '').toLowerCase();
    const rawNext = String(body.status || '').toLowerCase();
    const nextStatus = ['approved', 'paid', 'done'].includes(rawNext)
      ? 'approved'
      : ['rejected', 'cancel', 'cancelled', 'decline'].includes(rawNext)
        ? 'rejected'
        : rawNext;
    if (!['approved', 'rejected'].includes(nextStatus)) {
      return sendJSON(res, 400, { ok: false, error: 'Некорректный статус вывода' });
    }

    if (nextStatus === 'rejected' && prevStatus === 'pending') {
      const guestId = await findGuestIdByKey(wRow.nick);
      const refundSum = roundMoney(parseFloat(wRow.sum) || 0);
      if (guestId && refundSum > 0) {
        await syncUserBalance(guestId, {
          action: 'deposit',
          amount: refundSum,
          recordLedger: false,
          bank: 'Возврат вывода #' + id,
          note: `Возврат отклоненного вывода #${id}`
        });
      }
    }

    await db.query('UPDATE withdrawals SET status=$1 WHERE id=$2', [nextStatus, id]);
    await logAdminAction('withdrawal_' + nextStatus, 'withdrawal#' + id, JSON.stringify({ status: nextStatus }));
    return sendJSON(res, 200, { ok: true, id: Number(id), status: nextStatus });
  }

  // --- ПРОФИЛЬ ГОСТЯ И ПРОМО ---
  if (url === '/api/guest/summary' && method === 'GET') {
    const u = new URL(req.url, 'http://x');
    const id = u.searchParams.get('id');
    if (!id) return sendJSON(res, 400, { error: 'no id' });
    const r = await db.query('SELECT * FROM guests WHERE id=$1', [id]);
    if (!r.rows.length) return sendJSON(res, 404, { error: 'not found' });
    const g = r.rows[0];
    const RANK_NEXT = { Bronze: 100, Silver: 300, Gold: 600, Platinum: 1000, Diamond: 1500, VIP: null };
    return sendJSON(res, 200, {
      id: g.id,
      name: g.name,
      rank: g.rank || 'Bronze',
      card_code: g.card_code,
      points: g.points || 0,
      next_min: RANK_NEXT[g.rank || 'Bronze'],
      deposit_balance: parseFloat(g.deposit_balance) || 0,
      bonus_balance: parseFloat(g.bonus_balance) || 0,
      wagering_required: parseFloat(g.wagering_required) || 0,
      wagering_done: parseFloat(g.wagering_done) || 0,
      pending_bonus: parseFloat(g.bonus_balance) || 0,
      first_deposit_bonus_used: Boolean(g.first_deposit_bonus_used)
    });
  }

  if (url === '/api/guest/register' && method === 'POST') {
    let id = String(body.id || '').trim();
    const name = String(body.name || '').trim().slice(0, 50);
    const pass = String(body.pass || '').trim();
    if (!id) id = 'KW-' + Math.floor(10000 + Math.random() * 90000);
    if (!/^[A-Za-z0-9_\-\.]+$/.test(id)) return sendJSON(res, 400, { error: 'Логин/ID: только латиница, цифры, _ - .' });
    if (pass.length < 4) return sendJSON(res, 400, { error: 'Пароль должен быть не короче 4 символов' });
    const exists = await db.query('SELECT id FROM guests WHERE id=$1', [id]);
    if (exists.rows.length) return sendJSON(res, 400, { error: 'Такой логин/ID уже занят' });

    const displayName = name || id;
    const cardCode = await generateUniqueCardCode();
    const salt = crypto.randomBytes(16).toString('hex');
    const passwordHash = hashPassword(pass, salt);
    const token = crypto.randomBytes(24).toString('hex');
    const now = Date.now();

    await db.withTransaction(async (q) => {
      await q(
        `INSERT INTO guests (id, name, pass, rank, card_code, bonus_balance, deposit_balance, first_deposit_bonus_used)
         VALUES ($1, $2, $3, 'Bronze', $4, 0, 0, FALSE)`,
        [id, displayName, pass, cardCode]
      );
      await q(
        `INSERT INTO kw_users (id, username_key, name, salt, password_hash, balance, ops_json, bets_json, promos_json, created_at)
         VALUES ($1, $2, $3, $4, $5, 0, '[]', '[]', '[]', $6) ON CONFLICT (id) DO NOTHING`,
        [id, id.toLowerCase(), displayName, salt, passwordHash, now]
      );
      await q('INSERT INTO kw_sessions (token, user_id, created_at) VALUES ($1, $2, $3)', [token, id, now]);
    });

    const created = await db.query('SELECT * FROM guests WHERE id=$1', [id]);
    const guest = created.rows[0];
    delete guest.pass;
    return sendJSON(
      res,
      200,
      { ok: true, token, id, name: displayName, card_code: cardCode, guest },
      { 'Set-Cookie': `kw_token=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000` }
    );
  }

  if (url === '/api/guest/login' && method === 'POST') {
    const code = body.card_code || body.id;
    const pwd = body.password ?? body.pass;
    if (!code || !pwd) return sendJSON(res, 400, { error: 'Введите ID / код карты и пароль' });
    const r = await db.query('SELECT * FROM guests WHERE card_code=$1 OR id=$1 OR LOWER(name)=LOWER($1) LIMIT 1', [String(code).trim()]);
    if (!r.rows.length) return sendJSON(res, 401, { error: 'Аккаунт не найден' });
    const g = r.rows[0];
    const uRes = await db.query('SELECT salt, password_hash FROM kw_users WHERE id=$1 LIMIT 1', [g.id]);
    const passOk =
      String(pwd) === String(g.pass || '1234') ||
      (uRes.rows.length && hashPassword(String(pwd), uRes.rows[0].salt) === uRes.rows[0].password_hash);
    if (!passOk) return sendJSON(res, 401, { error: 'Неверный пароль' });

    const synced = await syncUserBalance(g.id, { action: 'get' });
    const token = crypto.randomBytes(24).toString('hex');
    await db.query('INSERT INTO kw_sessions (token, user_id, created_at) VALUES ($1, $2, $3)', [token, g.id, Date.now()]).catch(() => {});

    delete g.pass;
    return sendJSON(
      res,
      200,
      { ok: true, token, guest: g, balance: synced.balance },
      { 'Set-Cookie': `kw_token=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000` }
    );
  }

  if (url === '/api/promo/activate' && method === 'POST') {
    const code = String(body.code || '').trim().toUpperCase();
    const guestId = String(body.guest_id || '').trim();
    if (!code || !guestId) return sendJSON(res, 400, { error: 'Введите промокод' });
    const p = await db.query(`SELECT * FROM promo_codes WHERE code=$1 AND active=TRUE`, [code]);
    if (!p.rows.length) return sendJSON(res, 400, { error: 'Промокод не найден или неактивен' });
    const promo = p.rows[0];
    if (promo.max_uses > 0 && promo.used_count >= promo.max_uses) return sendJSON(res, 400, { error: 'Лимит активаций промокода исчерпан' });
    const alreadyUsed = await db.query(`SELECT 1 FROM promo_activations WHERE guest_id=$1 AND promo_id=$2 LIMIT 1`, [guestId, promo.id]);
    if (alreadyUsed.rows.length) return sendJSON(res, 400, { error: 'Вы уже активировали этот промокод' });

    const amount = parseFloat(promo.value) || 0;
    if (String(promo.type || '').toLowerCase() === 'points') {
      await db.query(`INSERT INTO promo_activations (guest_id, promo_id, code, amount) VALUES ($1, $2, $3, $4)`, [guestId, promo.id, code, amount]);
      await db.query(`UPDATE promo_codes SET used_count = used_count + 1 WHERE id=$1`, [promo.id]);
      const gUpd = await db.query(`UPDATE guests SET points = COALESCE(points, 0) + $1 WHERE id=$2 RETURNING points`, [amount, guestId]);
      return sendJSON(res, 200, { ok: true, type: 'points', points: amount, totalPoints: Number(gUpd.rows[0]?.points ?? amount) });
    }

    const wagerReq = amount * 5;
    await db.query(`INSERT INTO promo_activations (guest_id, promo_id, code, amount) VALUES ($1, $2, $3, $4)`, [guestId, promo.id, code, amount]);
    await db.query(
      `UPDATE guests
       SET bonus_balance = COALESCE(bonus_balance,0) + $1,
           wagering_required = COALESCE(wagering_required,0) + $2,
           bonus_text = $3
       WHERE id = $4`,
      [amount, wagerReq, `Промокод ${code}`, guestId]
    );
    await db.query('UPDATE promo_codes SET used_count = used_count + 1 WHERE id=$1', [promo.id]);
    await db.query(`INSERT INTO online (date, type, sum, note) VALUES ($1, 'расход', $2, $3)`, [todayStr(), amount, `Promo ${code} activated by ${guestId}`]);
    const synced = await syncUserBalance(guestId, { action: 'get' });
    return sendJSON(res, 200, { ok: true, amount, wager: wagerReq, balance: synced.balance, bonus_balance: synced.bonus_balance, wagering: synced.wagering });
  }

  // --- АДМИН-ПАНЕЛЬ, УДАЛЕНИЕ ИГРОКОВ И ПОЛНАЯ ОЧИСТКА ---
  if (url === '/api/admin/pending-count' && method === 'GET') {
    const dRes = await db.query(`SELECT COUNT(*)::int AS c FROM deposits WHERE status='pending'`);
    const wRes = await db.query(`SELECT COUNT(*)::int AS c FROM withdrawals WHERE status='pending'`);
    const dpRes = await db.query(`SELECT COUNT(*)::int AS c FROM dealer_payout_requests WHERE status='pending'`);
    const depCount = Number(dRes.rows[0]?.c || 0);
    const wCount = Number(wRes.rows[0]?.c || 0);
    const dpCount = Number(dpRes.rows[0]?.c || 0);
    return sendJSON(res, 200, {
      ok: true,
      deposits: depCount,
      withdrawals: wCount,
      dealerPayouts: dpCount,
      total: depCount + wCount + dpCount
    });
  }

  if (url === '/api/admin/house/log' && method === 'GET') {
    const u = new URL(req.url, 'http://x');
    const pass = String(u.searchParams.get('pass') || '');
    if (pass && pass !== ADMIN_PASS) return sendJSON(res, 401, { error: 'Нет доступа' });
    const limit = Math.min(200, Math.max(1, parseInt(u.searchParams.get('limit'), 10) || 50));
    const r = await db.query(`SELECT * FROM online ORDER BY id DESC LIMIT $1`, [limit]);
    return sendJSON(res, 200, r.rows);
  }

  if (url === '/api/admin/house/add' && method === 'POST') {
    if (!isAdminAuthorized(req, body)) return sendJSON(res, 401, { error: 'Нет доступа' });
    const amt = roundMoney(body.amount);
    if (amt <= 0) return sendJSON(res, 400, { error: 'Сумма > 0' });
    await db.query(`INSERT INTO online (date, type, sum, note) VALUES ($1, 'доход', $2, $3)`, [todayStr(), amt, `ADMIN MANUAL: добавление (${body.note || '—'})`]);
    await logAdminAction('treasury_add', null, JSON.stringify({ amount: amt, note: body.note || '' }));
    const house = await getHouseBalance();
    return sendJSON(res, 200, { ok: true, added: amt, treasury: house.balance });
  }

  if (url === '/api/admin/house/remove' && method === 'POST') {
    if (!isAdminAuthorized(req, body)) return sendJSON(res, 401, { error: 'Нет доступа' });
    const amt = roundMoney(body.amount);
    if (amt <= 0) return sendJSON(res, 400, { error: 'Сумма > 0' });
    await db.query(`INSERT INTO online (date, type, sum, note) VALUES ($1, 'расход', $2, $3)`, [todayStr(), amt, `ADMIN MANUAL: списание (${body.note || '—'})`]);
    await logAdminAction('treasury_remove', null, JSON.stringify({ amount: amt, note: body.note || '' }));
    const house = await getHouseBalance();
    return sendJSON(res, 200, { ok: true, removed: amt, treasury: house.balance });
  }

  if (url === '/api/admin/house/stats' && method === 'GET') {
    const r = await db.query(`SELECT COALESCE(SUM(CASE WHEN type = 'доход' THEN sum ELSE 0 END), 0)::numeric AS income, COALESCE(SUM(CASE WHEN type = 'расход' THEN sum ELSE 0 END), 0)::numeric AS expense FROM online`);
    const income = parseFloat(r.rows[0].income) || 0;
    const expense = parseFloat(r.rows[0].expense) || 0;
    return sendJSON(res, 200, { treasury: roundMoney(income - expense), today: { turnover: roundMoney(income + expense), expense: roundMoney(expense) } });
  }

  if (url === '/api/admin/guest/dossier' && method === 'GET') {
    const u = new URL(req.url, 'http://x');
    const pass = String(u.searchParams.get('pass') || '');
    if (pass && pass !== ADMIN_PASS) return sendJSON(res, 401, { error: 'Нет доступа' });
    const key = String(u.searchParams.get('id') || u.searchParams.get('guest_id') || u.searchParams.get('nick') || '').trim();
    const guestId = await findGuestIdByKey(key);
    if (!guestId) return sendJSON(res, 404, { error: 'Игрок не найден' });

    const gRes = await db.query('SELECT * FROM guests WHERE id=$1 LIMIT 1', [guestId]);
    const g = gRes.rows[0] || { id: guestId, name: guestId, rank: 'Bronze', deposit_balance: 0, bonus_balance: 0 };
    delete g.pass;

    const betsRes = await db.query(
      `SELECT game, bet, result, multiplier, status, created_at
       FROM game_history WHERE guest_id=$1 OR LOWER(player_name)=LOWER($2)
       ORDER BY created_at DESC LIMIT 20`,
      [guestId, g.name || guestId]
    );
    const depsRes = await db.query(
      `SELECT id, sum, date, status, with_welcome_bonus, bonus_amount
       FROM deposits WHERE guest_id=$1 OR LOWER(nick)=LOWER($2)
       ORDER BY id DESC LIMIT 20`,
      [guestId, g.name || guestId]
    );
    const wdsRes = await db.query(
      `SELECT id, sum, fee, net, date, status
       FROM withdrawals WHERE LOWER(nick)=LOWER($1) OR LOWER(nick)=LOWER($2)
       ORDER BY id DESC LIMIT 20`,
      [guestId, g.name || guestId]
    );
    const bonusRes = await db.query(
      `SELECT action, target, details, created_at
       FROM admin_actions WHERE action='guest_bonus' AND target=$1
       ORDER BY created_at DESC LIMIT 20`,
      [guestId]
    );
    const tipsRes = await db.query(
      `SELECT COALESCE(SUM(sum), 0)::numeric AS tips_sent
       FROM online WHERE type='доход' AND note ILIKE $1`,
      [`Чаевые от ${g.name || guestId} %`]
    );

    const turnover = parseFloat(g.session_turnover) || 0;
    const profit = parseFloat(g.session_profit) || 0;
    const expectedLoss = roundMoney(turnover * (1 - (parseFloat(g.rtp) || 0.80)));
    const realRtp = turnover > 0 ? Math.max(0, (turnover + profit) / turnover) : null;

    return sendJSON(res, 200, {
      ok: true,
      guest: g,
      finance: {
        turnover,
        profit,
        tips_sent: roundMoney(tipsRes.rows[0]?.tips_sent || 0),
        expected_loss: expectedLoss,
        real_rtp: realRtp
      },
      stats: {
        bets_count: betsRes.rows.length
      },
      last_bets: betsRes.rows,
      deposits: depsRes.rows,
      withdrawals: wdsRes.rows,
      bonuses: bonusRes.rows
    });
  }

  if (url === '/api/admin/guest/reset-pass' && method === 'POST') {
    if (!isAdminAuthorized(req, body)) return sendJSON(res, 401, { error: 'Нет доступа' });
    const guestId = await findGuestIdByKey(body.id || body.guest_id);
    if (!guestId) return sendJSON(res, 404, { error: 'Игрок не найден' });
    const newPass = String(body.password || '1234').trim() || '1234';
    const salt = crypto.randomBytes(16).toString('hex');
    const pwHash = hashPassword(newPass, salt);
    await db.query('UPDATE guests SET pass=$1 WHERE id=$2', [newPass, guestId]);
    await db.query('UPDATE kw_users SET salt=$1, password_hash=$2 WHERE id=$3', [salt, pwHash, guestId]).catch(() => {});
    await logAdminAction('reset_pass', guestId, newPass);
    return sendJSON(res, 200, { ok: true, id: guestId });
  }

  if (url === '/api/admin/guest/delete' && method === 'POST') {
    if (!isAdminAuthorized(req, body)) return sendJSON(res, 401, { ok: false, error: 'Нет доступа' });
    const rawKey = String(body.id || body.guest_id || body.playerId || '').trim();
    if (!rawKey) return sendJSON(res, 400, { ok: false, error: 'Не указан ID игрока' });

    const resolvedId = (await findGuestIdByKey(rawKey)) || rawKey;

    await db.withTransaction(async (q) => {
      await q('DELETE FROM kw_sessions WHERE user_id=$1', [resolvedId]).catch(() => {});
      await q('DELETE FROM bonus_sessions WHERE user_id=$1', [resolvedId]).catch(() => {});
      await q('DELETE FROM promo_activations WHERE guest_id=$1', [resolvedId]).catch(() => {});
      await q('DELETE FROM miner_games WHERE guest_id=$1', [resolvedId]).catch(() => {});
      await q('DELETE FROM crash_bets WHERE guest_id=$1', [resolvedId]).catch(() => {});
      await q('DELETE FROM roulette_bets WHERE guest_id=$1', [resolvedId]).catch(() => {});
      await q('DELETE FROM game_history WHERE guest_id=$1', [resolvedId]).catch(() => {});
      await q('DELETE FROM deposits WHERE guest_id=$1', [resolvedId]).catch(() => {});
      await q('DELETE FROM kw_users WHERE id=$1 OR LOWER(username_key)=LOWER($1)', [resolvedId]).catch(() => {});
      await q('DELETE FROM guests WHERE id=$1', [resolvedId]);
    });

    await logAdminAction('delete_guest', resolvedId, null);
    return sendJSON(res, 200, { ok: true, id: resolvedId });
  }

  if (url === '/api/admin/reset-all' && method === 'POST') {
    if (!isAdminAuthorized(req, body)) return sendJSON(res, 401, { ok: false, error: 'Нет доступа' });
    if (String(body.confirm || '').trim().toUpperCase() !== 'RESET') {
      return sendJSON(res, 400, { ok: false, error: 'Требуется подтверждение RESET' });
    }

    await db.withTransaction(async (q) => {
      await q('TRUNCATE TABLE kw_sessions, bonus_sessions, promo_activations, promo_codes, miner_games, crash_bets, roulette_bets, roulette_rounds, roulette_sessions, blackjack_sessions, baccarat_sessions, game_history, deposits, withdrawals, online, daily_claims, dealer_reviews, news, admin_actions, dealer_payout_requests, dealer_accounts, kw_users, guests RESTART IDENTITY CASCADE');
      await q('INSERT INTO jackpot (id, amount) VALUES (1, $1) ON CONFLICT (id) DO UPDATE SET amount = EXCLUDED.amount', [JACKPOT_BASE]);
      await q('INSERT INTO dealers (name, login, pass) VALUES ($1, $2, $3) ON CONFLICT (login) DO NOTHING', ['Дилер', 'dealer', ADMIN_PASS]);
      await ensureDealerAccount(q, 'Дилер');
    });

    crashState.bets.clear();
    crashState.history = [];
    return sendJSON(res, 200, { ok: true });
  }

  if (url === '/api/admin/guest/create' && method === 'POST') {
    if (!isAdminAuthorized(req, body)) return sendJSON(res, 401, { error: 'Нет доступа' });
    const id = String(body.id || '').trim();
    const name = String(body.name || id).trim();
    const password = String(body.password || '1234').trim() || '1234';
    const rank = String(body.rank || 'Bronze').trim();
    const deposit = Math.max(0, roundMoney(body.deposit || 0));
    const bonus = Math.max(0, roundMoney(body.bonus || 0));
    const wagerMult = Math.max(0, parseFloat(body.wager) || 5);
    const wagerReq = roundMoney(bonus * wagerMult);

    if (!id || id.length < 2) return sendJSON(res, 400, { error: 'ID минимум 2 символа' });
    if (!/^[A-Za-z0-9_\-\.]+$/.test(id)) return sendJSON(res, 400, { error: 'ID: только латиница, цифры, _ - .' });

    const exists = await db.query('SELECT id FROM guests WHERE id=$1 LIMIT 1', [id]);
    if (exists.rows.length) return sendJSON(res, 400, { error: 'Игрок с таким ID уже существует' });

    const cardCode = String(body.card_code || '').trim() || (await generateUniqueCardCode());
    const salt = crypto.randomBytes(16).toString('hex');
    const pwHash = hashPassword(password, salt);
    const totalBal = roundMoney(deposit + bonus);

    await db.withTransaction(async (q) => {
      await q(
        `INSERT INTO guests (id, name, pass, rank, card_code, deposit_balance, bonus_balance, wagering_required)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [id, name, password, rank, cardCode, deposit, bonus, wagerReq]
      );
      await q(
        `INSERT INTO kw_users (id, username_key, name, salt, password_hash, balance, ops_json, bets_json, promos_json, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, '[]', '[]', '[]', $7) ON CONFLICT (id) DO NOTHING`,
        [id, id.toLowerCase(), name, salt, pwHash, totalBal, Date.now()]
      );
    });
    await logAdminAction('create_guest', id, JSON.stringify({ name, rank, deposit, bonus }));
    return sendJSON(res, 200, { ok: true, id, name, card_code: cardCode, balance: totalBal });
  }

  if (url === '/api/admin/promos' && method === 'GET') {
    const r = await db.query('SELECT * FROM promo_codes ORDER BY id DESC');
    return sendJSON(res, 200, r.rows);
  }

  if (url === '/api/admin/promo/create' && method === 'POST') {
    if (!isAdminAuthorized(req, body)) return sendJSON(res, 401, { error: 'Нет доступа' });
    const code = String(body.code || '').trim().toUpperCase();
    const promoType = String(body.type || 'bonus').trim().toLowerCase() === 'points' ? 'points' : 'bonus';
    const value = roundMoney(body.value);
    const minDeposit = Math.max(0, roundMoney(body.min_deposit || 0));
    const maxUses = Math.max(0, parseInt(body.max_uses, 10) || 0);
    if (!code || code.length < 3) return sendJSON(res, 400, { error: 'Код минимум 3 символа' });
    if (value <= 0) return sendJSON(res, 400, { error: 'Сумма должна быть больше 0' });

    const exists = await db.query('SELECT id FROM promo_codes WHERE code=$1 LIMIT 1', [code]);
    if (exists.rows.length) return sendJSON(res, 400, { error: 'Такой промокод уже существует' });

    await db.query(
      `INSERT INTO promo_codes (code, type, value, min_deposit, max_uses, used_count, active)
       VALUES ($1, $2, $3, $4, $5, 0, TRUE)`,
      [code, promoType, value, minDeposit, maxUses]
    );
    await logAdminAction('promo_create', code, JSON.stringify({ type: promoType, value, minDeposit, maxUses }));
    return sendJSON(res, 200, { ok: true, code, type: promoType });
  }

  if (url === '/api/admin/promo/toggle' && method === 'POST') {
    if (!isAdminAuthorized(req, body)) return sendJSON(res, 401, { error: 'Нет доступа' });
    const code = String(body.code || '').trim().toUpperCase();
    const active = Boolean(body.active);
    await db.query('UPDATE promo_codes SET active=$1 WHERE code=$2', [active, code]);
    await logAdminAction('promo_toggle', code, String(active));
    return sendJSON(res, 200, { ok: true, code, active });
  }

  if (url === '/api/admin/promo/delete' && method === 'POST') {
    if (!isAdminAuthorized(req, body)) return sendJSON(res, 401, { error: 'Нет доступа' });
    const code = String(body.code || '').trim().toUpperCase();
    await db.query('DELETE FROM promo_codes WHERE code=$1', [code]);
    await logAdminAction('promo_delete', code, null);
    return sendJSON(res, 200, { ok: true, code });
  }

  if (url === '/api/admin/guest/bonus' && method === 'POST') {
    if (!isAdminAuthorized(req, body)) return sendJSON(res, 401, { error: 'Нет доступа' });
    const amount = roundMoney(body.amount);
    if (amount <= 0) return sendJSON(res, 400, { error: 'Сумма > 0' });
    const guestKey = String(body.guest_id || body.targetId || body.playerId || body.nick || '').trim();
    const guestId = await findGuestIdByKey(guestKey);
    if (!guestId) return sendJSON(res, 404, { error: 'Игрок не найден' });
    const gRes = await db.query(`SELECT * FROM guests WHERE id=$1 LIMIT 1`, [guestId]);
    if (!gRes.rows.length) return sendJSON(res, 404, { error: 'Игрок не найден' });
    const guest = gRes.rows[0];
    const title = String(body.title || 'Бонус от админа').slice(0, 100);
    const wagerMult = parseFloat(body.wager) || 5;
    const wagerReq = amount * wagerMult;
    await db.query(
      `UPDATE guests
       SET bonus_balance = COALESCE(bonus_balance,0) + $1,
           wagering_required = COALESCE(wagering_required,0) + $2,
           bonus_text = $3
       WHERE id = $4`,
      [amount, wagerReq, title, guest.id]
    );
    const synced = await syncUserBalance(guest.id, { action: 'get' });
    await pushBalanceToKwUsers(
      (sql, p) => db.query(sql, p),
      guest.id,
      synced.balance,
      { title, amount: `+${amount.toFixed(2)} ₽`, status: 'Бонус' },
      null
    );
    await db.query(`INSERT INTO online (date, type, sum, note) VALUES ($1, 'расход', $2, $3)`, [todayStr(), amount, `Admin bonus "${title}" to ${guest.id}`]);
    await logAdminAction('guest_bonus', guest.id, JSON.stringify({ amount, title, wager: wagerMult }));
    return sendJSON(res, 200, {
      ok: true,
      guest_id: guest.id,
      bonus_added: amount,
      wagering_required: wagerReq,
      new_total_balance: synced.balance
    });
  }

  if (['/api/admin/grant', '/api/admin/balance', '/api/balance/grant', '/api/give-money'].includes(url) && method === 'POST') {
    if (body.pass && !isAdminAuthorized(req, body)) return sendJSON(res, 401, { error: 'Нет доступа' });
    const targetKey = String(body.targetId || body.playerId || body.guest_id || body.userId || body.id || body.nick || '').trim();
    if (!targetKey) return sendJSON(res, 400, { ok: false, error: 'Не указан ID/ник игрока' });
    const targetId = await findGuestIdByKey(targetKey);
    if (!targetId) return sendJSON(res, 404, { ok: false, error: 'Игрок не найден' });

    const amount = roundMoney(body.amount ?? body.sum ?? 0);
    if (!Number.isFinite(amount) || amount === 0) return sendJSON(res, 400, { ok: false, error: 'Сумма должна быть больше 0' });

    const wallet = String(body.wallet || body.balanceType || 'real').toLowerCase();
    const resSync = await syncUserBalance(targetId, {
      action: 'grant',
      amount,
      wallet,
      note: body.note || body.title || 'Выдача средств'
    });
    if (resSync.error) return sendJSON(res, resSync.status || 400, { ok: false, error: resSync.error });
    await logAdminAction('admin_grant', targetId, JSON.stringify({ amount, wallet }));
    return sendJSON(res, 200, { ok: true, balance: resSync.balance, user: sanitizeUser(resSync.user) });
  }

  if (url === '/api/guests' && method === 'GET') {
    const r = await db.query(`
      SELECT id, name, rank, points, visits, bonus_text, bonus_code,
             card_code, bonus_balance, deposit_balance,
             wagering_required, wagering_done, first_deposit_bonus_used, rtp,
             session_turnover, session_profit, last_rtp_update, created_at
      FROM guests ORDER BY id
    `);
    return sendJSON(res, 200, r.rows);
  }

  if (url === '/api/admin/history' && method === 'GET') {
    const r = await db.query(`SELECT game, player_name, bet, result, multiplier, status, created_at FROM game_history ORDER BY created_at DESC LIMIT 100`);
    return sendJSON(res, 200, r.rows);
  }

  // --- ЕДИНАЯ ИСТОРИЯ ОПЕРАЦИЙ, ИГР, ДЕПОЗИТОВ, ВЫВОДОВ И АДМИН-ДЕЙСТВИЙ ---
  if (['/api/history', '/api/transactions'].includes(url) && method === 'GET') {
    const u = new URL(req.url, 'http://x');
    const limit = Math.min(200, Math.max(1, parseInt(u.searchParams.get('limit'), 10) || 50));
    const playerFilter = String(u.searchParams.get('guest_id') || u.searchParams.get('playerId') || u.searchParams.get('userId') || '').trim();

    const games = playerFilter
      ? (await db.query(`SELECT id, game, player_name, bet, result, multiplier, status, guest_id, created_at FROM game_history WHERE guest_id=$1 OR LOWER(player_name)=LOWER($1) ORDER BY created_at DESC LIMIT $2`, [playerFilter, limit])).rows
      : (await db.query(`SELECT id, game, player_name, bet, result, multiplier, status, guest_id, created_at FROM game_history ORDER BY created_at DESC LIMIT $1`, [limit])).rows;

    const deposits = playerFilter
      ? (await db.query(`SELECT * FROM deposits WHERE guest_id=$1 OR LOWER(nick)=LOWER($1) ORDER BY id DESC LIMIT $2`, [playerFilter, limit])).rows
      : (await db.query(`SELECT * FROM deposits ORDER BY id DESC LIMIT $1`, [limit])).rows;

    const withdrawals = playerFilter
      ? (await db.query(`SELECT * FROM withdrawals WHERE LOWER(nick)=LOWER($1) OR LOWER(nick)=LOWER($2) ORDER BY id DESC LIMIT $2`, [playerFilter, limit])).rows
      : (await db.query(`SELECT * FROM withdrawals ORDER BY id DESC LIMIT $1`, [limit])).rows;

    const ledger = (await db.query(`SELECT * FROM online ORDER BY id DESC LIMIT $1`, [limit])).rows;
    const adminActions = (await db.query(`SELECT * FROM admin_actions ORDER BY id DESC LIMIT $1`, [limit])).rows;

    return sendJSON(res, 200, {
      ok: true,
      games,
      deposits,
      withdrawals,
      ledger,
      adminActions
    });
  }

  // --- ДИЛЕРСКАЯ ПАНЕЛЬ, РУЛЕТКА И ИСТОРИЯ РУЛЕТКИ ---
  if (url === '/api/dealer/login' && method === 'POST') {
    const { login, pass } = body;
    if (!login || !pass) return sendJSON(res, 400, { error: 'Введите данные' });
    const r = await db.query('SELECT * FROM dealers WHERE login=$1 AND pass=$2', [login, pass]);
    if (!r.rows.length) return sendJSON(res, 401, { error: 'Неверный логин или пароль' });
    return sendJSON(res, 200, { ok: true, dealer: { id: r.rows[0].id, name: r.rows[0].name } });
  }

  if (url === '/api/dealer/roulette/open' && method === 'POST') {
    const dealerName = String(body.dealer_name || 'Дилер').slice(0, 100);
    await db.query(`UPDATE roulette_rounds SET status='closed', closed_at=NOW() WHERE status='open'`);
    const r = await db.query(`INSERT INTO roulette_rounds (status) VALUES ('open') RETURNING id, opened_at`);
    return sendJSON(res, 200, { ok: true, round_id: r.rows[0].id, dealer: dealerName, seconds: 30 });
  }

  if (url === '/api/dealer/roulette/close' && method === 'POST') {
    const roundId = parseInt(body.round_id, 10) || 0;
    if (!roundId) return sendJSON(res, 400, { error: 'no round_id' });
    const r = await db.query(`UPDATE roulette_rounds SET status='closed', closed_at=NOW() WHERE id=$1 AND status='open' RETURNING id`, [roundId]);
    if (!r.rows.length) return sendJSON(res, 400, { error: 'Раунд не открыт' });
    const cnt = await db.query(`SELECT COUNT(*)::int AS c, COALESCE(SUM(amount),0) AS s FROM roulette_bets WHERE round_id=$1`, [roundId]);
    return sendJSON(res, 200, { ok: true, round_id: roundId, bets_count: cnt.rows[0].c, total_amount: parseFloat(cnt.rows[0].s) });
  }

  if (url === '/api/roulette/bet' && method === 'POST') {
    const guestId = String(body.guest_id || '').trim();
    const betType = String(body.bet_type || '').trim();
    const betValue = body.bet_value != null ? String(body.bet_value) : null;
    const amount = roundMoney(body.amount);
    const allowed = ['straight','red','black','even','odd','low','mid','high'];
    if (!guestId) return sendJSON(res, 400, { error: 'Войдите' });
    if (!allowed.includes(betType)) return sendJSON(res, 400, { error: 'Неверный тип ставки' });
    if (amount < 1) return sendJSON(res, 400, { error: 'Мин 1 ₽' });
    if (betType === 'straight') {
      const n = parseInt(betValue, 10);
      if (isNaN(n) || n < 0 || n > 36) return sendJSON(res, 400, { error: 'Число 0-36' });
    }
    const roundQ = await db.query(`SELECT * FROM roulette_rounds WHERE status='open' ORDER BY id DESC LIMIT 1`);
    if (!roundQ.rows.length) return sendJSON(res, 400, { error: 'Раунд не открыт' });
    const round = roundQ.rows[0];
    const debited = await debitBet(guestId, amount, {
      game: 'roulette',
      mult: betType.toUpperCase(),
      ledgerNote: `Roulette bet #${round.id} ${betType} (${guestId})`
    });
    if (debited.error) {
      return sendJSON(res, debited.status || 400, { error: debited.error });
    }
    const r = await db.query(`INSERT INTO roulette_bets (round_id, guest_id, bet_type, bet_value, amount) VALUES ($1,$2,$3,$4,$5) RETURNING id`, [round.id, guestId, betType, betValue, amount]);
    return sendJSON(res, 200, {
      ok: true,
      bet_id: r.rows[0].id,
      round_id: round.id,
      balance: debited.balance,
      deposit_balance: debited.deposit_balance,
      bonus_balance: debited.bonus_balance
    });
  }

  if (url === '/api/roulette/state' && method === 'GET') {
    const u = new URL(req.url, 'http://x');
    const guestId = u.searchParams.get('guest_id') || '';
    const roundQ = await db.query(`SELECT * FROM roulette_rounds ORDER BY id DESC LIMIT 1`);
    const round = roundQ.rows[0] || null;
    let myBets = [];
    if (round && guestId) {
      const b = await db.query(`SELECT id, bet_type, bet_value, amount, win, status FROM roulette_bets WHERE round_id=$1 AND guest_id=$2`, [round.id, guestId]);
      myBets = b.rows;
    }
    const hist = await db.query(`SELECT result_number, result_color FROM roulette_rounds WHERE status='settled' ORDER BY id DESC LIMIT 10`);
    return sendJSON(res, 200, {
      round: round
        ? {
            id: round.id,
            status: round.status,
            result_number: round.result_number,
            result_color: round.result_color,
            opened_at: round.opened_at,
            closed_at: round.closed_at
          }
        : null,
      my_bets: myBets,
      history: hist.rows
    });
  }

  if (url === '/api/dealer/roulette/result' && method === 'POST') {
    const num = parseInt(body.number, 10);
    if (isNaN(num) || num < 0 || num > 36) return sendJSON(res, 400, { error: 'Число 0-36' });
    const dealerName = String(body.dealer_name || 'Дилер').slice(0, 100);
    const color = getRouletteColor(num);
    const roundQ = await db.query(`SELECT * FROM roulette_rounds WHERE status='closed' ORDER BY id DESC LIMIT 1`);
    if (!roundQ.rows.length) return sendJSON(res, 400, { error: 'Нет закрытого раунда. Сначала откройте и закройте ставки.' });
    const round = roundQ.rows[0];

    await db.query(`UPDATE roulette_rounds SET status='settled', result_number=$1, result_color=$2, settled_at=NOW() WHERE id=$3`, [num, color, round.id]);
    await db.query(`INSERT INTO roulette_sessions (dealer, nick, bet_type, bet, win, won, date, result_number, result_color) VALUES ($1, '', 'manual', 0, 0, 0, $2, $3, $4)`, [dealerName, todayStr(), num, color]);

    const bets = await db.query(`SELECT * FROM roulette_bets WHERE round_id=$1 AND status='pending'`, [round.id]);
    let totalPaid = 0;
    let winners = 0;
    for (const bet of bets.rows) {
      const amt = parseFloat(bet.amount) || 0;
      const win = Math.round(calcRoulettePayout(bet.bet_type, bet.bet_value, amt, num) * 100) / 100;
      await db.query(`UPDATE roulette_bets SET win=$1, status=$2 WHERE id=$3`, [win, win > 0 ? 'won' : 'lost', bet.id]);
      if (win > 0) {
        await creditWin(bet.guest_id, win, amt, {
          game: 'roulette',
          mult: `#${num}`,
          ledgerNote: `Roulette win #${round.id} ${bet.bet_type} (${bet.guest_id})`
        });
        totalPaid += win;
        winners++;
      } else {
        await recordSession(bet.guest_id, amt, 0);
      }
      await db.query(
        `INSERT INTO game_history (game, player_name, bet, result, multiplier, status, guest_id) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        ['roulette', bet.guest_id, amt, win, amt > 0 ? roundMoney(win / amt) : 0, win > 0 ? 'win' : 'lose', bet.guest_id]
      );
    }
    return sendJSON(res, 200, { ok: true, round_id: round.id, number: num, color, total_bets: bets.rows.length, winners, total_paid: totalPaid });
  }

  if (url === '/api/dealer/roulette/history' && method === 'GET') {
    const u = new URL(req.url, 'http://x');
    const limit = Math.min(50, parseInt(u.searchParams.get('limit'), 10) || 20);
    const r = await db.query(`SELECT id, result_number, result_color, dealer, date, created_at FROM roulette_sessions WHERE result_number IS NOT NULL ORDER BY id DESC LIMIT $1`, [limit]);
    return sendJSON(res, 200, r.rows.map((row) => ({ id: row.id, number: row.result_number, color: row.result_color, dealer: row.dealer, created_at: row.created_at })));
  }

  if (url === '/api/roulette/history' && method === 'GET') {
    const u = new URL(req.url, 'http://x');
    const limit = Math.min(20, parseInt(u.searchParams.get('limit'), 10) || 10);
    const r = await db.query(`SELECT id, result_number, result_color, dealer, date, created_at FROM roulette_sessions WHERE result_number IS NOT NULL ORDER BY id DESC LIMIT $1`, [limit]);
    return sendJSON(res, 200, r.rows.map((row) => ({ id: row.id, result_number: row.result_number, result_color: row.result_color, dealer: row.dealer, created_at: row.created_at })));
  }

  if (url === '/api/dealer/blackjack/result' && method === 'POST') {
    const result = String(body.result || '').toLowerCase();
    if (!['win', 'lose', 'push'].includes(result)) return sendJSON(res, 400, { error: 'result: win/lose/push' });
    const bet = Math.max(0, parseFloat(body.bet) || 0);
    const playerNick = String(body.player_nick || 'Игрок').slice(0, 100);
    const dealerName = String(body.dealer_name || 'Дилер').slice(0, 100);
    let win = 0;
    if (result === 'win') win = bet * 2;
    else if (result === 'push') win = bet;
    const r = await db.query(`INSERT INTO blackjack_sessions (dealer, player_nick, bet, win, result) VALUES ($1, $2, $3, $4, $5) RETURNING id`, [dealerName, playerNick, bet, win, result]);
    return sendJSON(res, 200, { ok: true, id: r.rows[0].id, result, bet, win });
  }

  if (url === '/api/dealer/blackjack/history' && method === 'GET') {
    const u = new URL(req.url, 'http://x');
    const limit = Math.min(50, parseInt(u.searchParams.get('limit'), 10) || 20);
    const r = await db.query(`SELECT id, dealer, player_nick, bet, win, result, created_at FROM blackjack_sessions ORDER BY id DESC LIMIT $1`, [limit]);
    return sendJSON(res, 200, r.rows);
  }

  if (url === '/api/dealer/baccarat/result' && method === 'POST') {
    const result = String(body.result || '').toLowerCase();
    if (!['player', 'banker', 'tie'].includes(result)) return sendJSON(res, 400, { error: 'result: player/banker/tie' });
    const betPlayer = Math.max(0, parseFloat(body.bet_player) || 0);
    const betBanker = Math.max(0, parseFloat(body.bet_banker) || 0);
    const betTie = Math.max(0, parseFloat(body.bet_tie) || 0);
    const playerNick = String(body.player_nick || 'Игрок').slice(0, 100);
    const dealerName = String(body.dealer_name || 'Дилер').slice(0, 100);
    const bet = betPlayer + betBanker + betTie;
    let win = 0;
    if (result === 'player') win = betPlayer * 2;
    else if (result === 'banker') win = betBanker * 1.95;
    else if (result === 'tie') win = betTie * 9;
    const r = await db.query(`INSERT INTO baccarat_sessions (dealer, player_nick, bet, win, result, bet_type) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`, [dealerName, playerNick, bet, win, result, 'player_banker_tie']);
    return sendJSON(res, 200, { ok: true, id: r.rows[0].id, result, bet, win });
  }

  if (url === '/api/dealer/baccarat/history' && method === 'GET') {
    const u = new URL(req.url, 'http://x');
    const limit = Math.min(50, parseInt(u.searchParams.get('limit'), 10) || 20);
    const r = await db.query(`SELECT id, dealer, player_nick, bet, win, result, created_at FROM baccarat_sessions ORDER BY id DESC LIMIT $1`, [limit]);
    return sendJSON(res, 200, r.rows);
  }

  return sendJSON(res, 404, { ok: false, error: 'Маршрут API не найден' });
}

// ============================================================
// СТАТИКА И ЗАПУСК СЕРВЕРА
// ============================================================
function resolveStaticFile(urlPath) {
  let cleanPath = decodeURIComponent(urlPath.split('?')[0]);
  if (cleanPath === '/' || cleanPath === '') cleanPath = '/index.html';
  const normalized = path.normalize(cleanPath).replace(/^(\.\.[/\\])+/, '').replace(/^[/\\]+/, '');
  const candidate = path.join(ROOT_DIR, normalized);
  if (!candidate.startsWith(ROOT_DIR)) return null;
  if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
  if (!path.extname(candidate) && fs.existsSync(candidate + '.html')) return candidate + '.html';
  const indexFallback = path.join(ROOT_DIR, 'index.html');
  if (!path.extname(candidate) && fs.existsSync(indexFallback)) return indexFallback;
  return null;
}

const server = http.createServer(async (req, res) => {
  const reqUrl = req.url || '/';
  const pathname = reqUrl.split('?')[0];
  const method = req.method;

  if (pathname === '/kingwin-client.js' && method === 'GET') {
    res.writeHead(200, {
      'Content-Type': 'application/javascript; charset=utf-8',
      'Cache-Control': 'no-store'
    });
    res.end(buildClientBridgeJs());
    return;
  }

  if (pathname.startsWith('/api/')) {
    try {
      await handleApi(req, res, pathname, method);
    } catch (err) {
      console.error('API error:', err.message);
      sendJSON(res, 500, { ok: false, error: err.message || 'Ошибка сервера или базы данных' });
    }
    return;
  }

  const filePath = resolveStaticFile(reqUrl);
  if (!filePath) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  const mime = MIME_TYPES[ext] || 'application/octet-stream';
  res.writeHead(200, { 'Content-Type': mime });
  fs.createReadStream(filePath).pipe(res);
});

initDatabase()
  .then(() => {
    server.listen(PORT, '0.0.0.0', () => {
      console.log(`🚀 Сервер запущен на порту ${PORT} с подключением к Neon`);
    });
  })
  .catch((err) => {
    console.error('❌ Не удалось запустить сервер:', err.message);
    process.exit(1);
  });
