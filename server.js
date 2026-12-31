const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// ===== АВТОЗАГРУЗКА .env БЕЗ ДОП.ПАКЕТОВ (ДЛЯ VPS / PM2) =====
(function loadEnvFile() {
  try {
    const envPath = path.join(__dirname, '.env');
    if (!fs.existsSync(envPath)) return;
    const raw = fs.readFileSync(envPath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx <= 0) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      let val = trimmed.slice(eqIdx + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (key && (process.env[key] === undefined || process.env[key] === '')) {
        process.env[key] = val;
      }
    }
  } catch (e) {
    console.warn('Warning: failed to read .env:', e && e.message);
  }
})();

const { Pool } = require('pg');
function createPgSqlClient(connStr) {
  const isLocal = /127\.0\.0\.1|localhost/.test(String(connStr || ''));
  const pool = new Pool({
    connectionString: connStr,
    ssl: isLocal ? false : { rejectUnauthorized: false }
  });
  function compile(strings, values) {
    let text = '';
    const params = [];
    for (let i = 0; i < strings.length; i++) {
      text += strings[i];
      if (i < values.length) {
        const v = values[i];
        if (v && typeof v === 'object' && Array.isArray(v.__parts) && Array.isArray(v.__vals)) {
          const sub = compile(v.__parts, v.__vals);
          const shifted = sub.text.replace(/\$(\d+)/g, (_, n) => '$' + (Number(n) + params.length));
          text += shifted;
          params.push(...sub.params);
        } else {
          params.push(v);
          text += '$' + params.length;
        }
      }
    }
    return { text, params };
  }
  async function sql(strings, ...values) {
    const q = compile(strings, values);
    const res = await pool.query(q.text, q.params);
    return res.rows;
  }
  sql.__raw = (text, params = []) => pool.query(text, params).then(r => r.rows);
  return sql;
}
const neon = (url) => createPgSqlClient(url);
const { sendDepositAlertToBot, sendTxAlertToBot, sendSupportAlertToBot, sendAdminHtmlAlert, startDepositBotPolling } = require('./deposit-bot');

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});
app.use(express.json({
  limit: '1mb',
  verify: (req, res, buf) => {
    req.rawBody = buf.toString('utf8');
  }
}));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

// CORS для корректной работы onexplay.site и www.onexplay.site
const ALLOWED_ORIGINS = new Set([
  'https://onexplay.site',
  'https://www.onexplay.site',
  'http://localhost:3000',
  'http://127.0.0.1:3000'
]);
app.use((req, res, next) => {
  const origin = String(req.headers.origin || '').trim();
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, x-session-token, x-admin-token');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});
// ===== UNIFIED SESSION & BALANCE BRIDGE FOR ALL MINI-GAMES =====
// Автоматически связывает ВСЕ мини-игры (crash, miner, tower, keno, coinflip, dice, plinko, grimoire, onextime и др.)
// единым серверным балансом и общей сессией даже без правки отдельных HTML-файлов игр.
const UNIFIED_GAME_BRIDGE_SCRIPT = `<script>
(function() {
  function readUnifiedToken() {
    try {
      var st = JSON.parse(localStorage.getItem('onex_state_v3') || '{}');
      var tok = localStorage.getItem('onex_session_token') || (st && st.sessionToken) || localStorage.getItem('sessionToken') || localStorage.getItem('onex_token') || '';
      if (tok && tok !== 'null' && tok !== 'undefined') return String(tok).trim();
    } catch (_) {}
    return '';
  }
  function syncTokenAndUser(user) {
    try {
      var st = JSON.parse(localStorage.getItem('onex_state_v3') || '{}');
      if (user && typeof user === 'object') {
        if (user.realBalance !== undefined) st.realBalance = Number(user.realBalance || 0);
        if (user.bonusBalance !== undefined) st.bonusBalance = Number(user.bonusBalance || 0);
        if (user.id !== undefined) st.serverId = user.id;
        if (user.publicId !== undefined) st.publicId = user.publicId;
        if (user.nickname) st.nickname = user.nickname;
        if (user.sessionToken) {
          st.sessionToken = user.sessionToken;
          localStorage.setItem('onex_session_token', user.sessionToken);
          localStorage.setItem('sessionToken', user.sessionToken);
        }
        st.loggedIn = true;
        localStorage.setItem('onex_state_v3', JSON.stringify(st));
        localStorage.setItem('eclipse_grimoire_balance', String(Math.max(0, Number(st.realBalance || 0) + Number(st.bonusBalance || 0))));
      } else {
        var tok = readUnifiedToken();
        if (tok) {
          localStorage.setItem('onex_session_token', tok);
          localStorage.setItem('sessionToken', tok);
          if (!st.sessionToken) {
            st.sessionToken = tok;
            st.loggedIn = true;
            localStorage.setItem('onex_state_v3', JSON.stringify(st));
          }
        }
      }
    } catch (_) {}
  }
  syncTokenAndUser(null);

  var origFetch = window.fetch.bind(window);
  window.fetch = function(input, init) {
    var url = typeof input === 'string' ? input : (input && input.url ? input.url : '');
    if (typeof url === 'string' && /^https?:\\/\\/[a-z0-9-]+\\.onrender\\.com\\/api\\//i.test(url)) {
      url = url.replace(/^https?:\\/\\/[a-z0-9-]+\\.onrender\\.com/i, window.location.origin);
      if (typeof input === 'string') input = url;
    }
    var isApi = url.indexOf('/api/') === 0 || (url.indexOf(window.location.origin + '/api/') === 0);
    if (!isApi) return origFetch(input, init);
    var opts = Object.assign({}, init || {});
    if (!opts.credentials) opts.credentials = 'same-origin';
    var headers = new Headers(opts.headers || {});
    var tok = readUnifiedToken();
    if (tok && !headers.has('x-session-token')) headers.set('x-session-token', tok);
    opts.headers = headers;
    return origFetch(input, opts).then(function(res) {
      try {
        res.clone().json().then(function(d) {
          if (d && d.ok && d.user) syncTokenAndUser(d.user);
        }).catch(function() {});
      } catch (_) {}
      return res;
    });
  };
})();
</script>`;

const ADMIN_PANEL_SLUG = String(process.env.ADMIN_PANEL_SLUG || '').trim().replace(/^\/+|\/+$/g, '');
const URL_SEAL_KEY = crypto
  .createHash('sha256')
  .update(String(process.env.URL_SEAL_SECRET || process.env.ADMIN_SECRET || 'onex-default-seal'))
  .digest();

function sealQuery(payload) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', URL_SEAL_KEY, iv);
  const enc = Buffer.concat([cipher.update(JSON.stringify(payload || {}), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, enc]).toString('base64url');
}

function unsealQuery(token) {
  try {
    const buf = Buffer.from(String(token || ''), 'base64url');
    if (buf.length < 29) return null;
    const iv = buf.subarray(0, 12);
    const tag = buf.subarray(12, 28);
    const enc = buf.subarray(28);
    const decipher = crypto.createDecipheriv('aes-256-gcm', URL_SEAL_KEY, iv);
    decipher.setAuthTag(tag);
    const out = Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
    const parsed = JSON.parse(out);
    if (parsed && typeof parsed.ts === 'number' && (Date.now() - parsed.ts) > 30 * 60 * 1000) return null;
    return parsed;
  } catch (_) {
    return null;
  }
}


const GAME_SLUGS = {
  'crash': 'crash.html',
  'miner': 'miner.html',
  'tower': 'tower.html',
  'keno': 'keno.html',
  'coinflip': 'coinflip.html',
  'dice': 'dice.html',
  'plinko': 'plinko.html',
  'grimoire': 'grimoire-eclipse (4).html',
  'onextime': 'onextime.html',
  'pay': 'pay.html',
  'cases': 'cases.html',
  'wheel': 'wheel.html',
  'roulette': 'roulette.html',
  'jackpot': 'jackpot.html',
  'ether_forge': 'ether_forge.html'
};
const GAME_HTML_FILES = new Set(Object.values(GAME_SLUGS));

function sealGameSlug(gameKey) {
  return sealQuery({ g: String(gameKey || ''), ts: Date.now() });
}

function unsealGameSlug(token) {
  const data = unsealQuery(token);
  if (!data || !data.g) return null;
  const file = GAME_SLUGS[String(data.g)];
  return file ? { key: String(data.g), file } : null;
}

const ONEX_FAVICON_TAGS = '<link rel="icon" href="/favicon.png?v=1"><link rel="shortcut icon" href="/favicon.ico"><link rel="apple-touch-icon" href="/favicon.png?v=1">';
const ADMIN_FAVICON_TAGS = '<link rel="icon" href="/favicon-admin.png?v=1"><link rel="apple-touch-icon" href="/favicon-admin.png?v=1">';

function injectFaviconTags(html, tags) {
  let out = String(html || '');
  out = out.replace(/<link[^>]*rel=["'](?:shortcut\s+)?icon["'][^>]*>/gi, '');
  out = out.replace(/<link[^>]*rel=["']apple-touch-icon["'][^>]*>/gi, '');
  if (out.includes('</head>')) return out.replace('</head>', tags + '\n</head>');
  if (out.includes('<head>')) return out.replace('<head>', '<head>\n' + tags);
  return tags + '\n' + out;
}

function sendIconFile(candidates, res) {
  for (const name of candidates) {
    const p = path.join(__dirname, name);
    if (fs.existsSync(p)) {
      res.setHeader('Cache-Control', 'public, max-age=86400');
      return res.sendFile(p);
    }
  }
  return res.status(404).end();
}

app.get(['/favicon.ico', '/favicon.png'], (req, res) => {
  return sendIconFile(['favicon.png', 'favicon.jpg', 'favicon.jpeg', 'favicon.webp', 'favicon.ico'], res);
});

app.get('/favicon-admin.png', (req, res) => {
  return sendIconFile(['favicon-admin.png', 'favicon-admin.jpg', 'favicon-admin.jpeg', 'favicon-admin.webp'], res);
});

function renderSealedGameHtml(baseName, res) {
  const fullPath = path.join(__dirname, baseName);
  if (!fs.existsSync(fullPath)) return false;
  let html = fs.readFileSync(fullPath, 'utf8');
  if (!/<base\s/i.test(html)) {
    if (html.includes('<head>')) html = html.replace('<head>', '<head>\n<base href="/">');
    else if (/<head[^>]*>/.test(html)) html = html.replace(/<head[^>]*>/, m => m + '\n<base href="/">');
  }
  if (!html.includes('function readUnifiedToken()')) {
    if (html.includes('<head>')) html = html.replace('<head>', '<head>\n' + UNIFIED_GAME_BRIDGE_SCRIPT);
    else if (/<head[^>]*>/.test(html)) html = html.replace(/<head[^>]*>/, m => m + '\n' + UNIFIED_GAME_BRIDGE_SCRIPT);
    else html = UNIFIED_GAME_BRIDGE_SCRIPT + '\n' + html;
  }
  html = html.replace(
    /async function loadMe\(\)\s*\{\s*const tok = getSessionToken\(\);\s*if \(!tok\) return;/g,
    'async function loadMe() { const tok = getSessionToken();'
  );
  html = html.replace(
    /if \(!tok\) \{\s*showToast\('Сначала войдите в аккаунт на главной странице', 'err'\);\s*return( null)?;\s*\}/g,
    '/* session checked via cookie */'
  );
  if (baseName === 'grimoire-eclipse (4).html') {
    html = html.replace(
      'p6=[`onex_user`,`onex_auth`,`onex_session`,`onex_state`,`currentUser`,`user`,`auth`]',
      'p6=[`onex_state_v3`,`onex_user`,`onex_auth`,`onex_session`,`onex_state`,`currentUser`,`user`,`auth`]'
    );
    html = html.replace(
      'async function nb(){let e=w6();if(!e)return{ok:!1,status:401,error:`Требуется авторизация на сервере`,balance:0};try{let t=await fetch(E6(`/api/me`),{method:`GET`,cache:`no-store`,headers:{"x-session-token":e}})',
      'async function nb(){let e=w6();try{let t=await fetch(E6(`/api/me`),{method:`GET`,cache:`no-store`,credentials:`same-origin`,headers:e?{"x-session-token":e}:{}})'
    );
    html = html.replace(
      'async function ib(e){let t=w6();if(!t)return{ok:!1,status:401,error:`Войдите в аккаунт ONEX, чтобы делать ставки`};',
      'async function ib(e){let t=w6();'
    );
    html = html.replace(
      'async function ab(e,t,n){let r=w6();if(!r)return{ok:!1,status:401,error:`Сессия не найдена`};',
      'async function ab(e,t,n){let r=w6();'
    );
  }
  if (baseName === 'plinko.html') {
    html = html.replace(
      /if \(!state\.serverToken\) \{\s*state\.serverUser = null;[\s\S]*?return false;\s*\}/,
      '/* allow cookie-based /api/me session restore */'
    );
  }
  if (baseName === 'pay.html') {
    html = html.replace(/https?:\/\/[a-z0-9-]+\.onrender\.com/gi, 'https://onexplay.site');
  }
  html = injectFaviconTags(html, ONEX_FAVICON_TAGS);
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.send(html);
  return true;
}

app.get(['/index.html', '/g/index.html'], (req, res) => {
  return res.redirect(302, '/');
});

app.get('/admin.html', (req, res) => {
  return res.status(404).send('Not found');
});

app.get('/g/:token', (req, res) => {
  try {
    const resolved = unsealGameSlug(req.params.token);
    if (!resolved) return res.status(404).send('Not found');
    if (!renderSealedGameHtml(resolved.file, res)) return res.status(404).send('Not found');
  } catch (err) {
    return res.status(404).send('Not found');
  }
});

const GAME_FILE_TO_KEY = Object.fromEntries(Object.entries(GAME_SLUGS).map(([k, v]) => [v, k]));

app.use((req, res, next) => {
  if (req.method !== 'GET') return next();
  let reqPath = '';
  try { reqPath = decodeURIComponent(req.path || ''); } catch (_) { return next(); }
  const baseName = path.basename(reqPath);
  if (!GAME_HTML_FILES.has(baseName)) return next();
  const gameKey = GAME_FILE_TO_KEY[baseName];
  if (gameKey) {
    return res.redirect(302, '/g/' + sealGameSlug(gameKey));
  }
  if (renderSealedGameHtml(baseName, res)) return;
  return res.status(404).send('Not found');
});

if (ADMIN_PANEL_SLUG) {
  app.get(`/${ADMIN_PANEL_SLUG}`, (req, res) => {
    const adminPath = path.join(__dirname, 'admin.html');
    if (!fs.existsSync(adminPath)) return res.status(404).send('Not found');
    try {
      let html = fs.readFileSync(adminPath, 'utf8');
      html = injectFaviconTags(html, ADMIN_FAVICON_TAGS);
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      return res.send(html);
    } catch (_) {
      res.setHeader('Cache-Control', 'no-store');
      return res.sendFile(adminPath);
    }
  });
}

app.use((req, res, next) => {
  if (req.method === 'GET' && req.query && req.query.ss) {
    req.sealedQuery = unsealQuery(req.query.ss);
  }
  next();
});


app.use((req, res, next) => {
  const p = String(req.path || '').toLowerCase();
  if (
    /^\/(server|deposit-bot|.*bot).*\.js$/i.test(p) ||
    /\.(env|sql|bak|log|sh|yml|yaml|json)$/i.test(p) ||
    p.includes('/.')
  ) {
    return res.status(404).send('Not found');
  }
  next();
});
app.use(express.static(__dirname, { index: false }));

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
app.use('/api/payments/create', actionLimiter);
app.use('/api/promo/redeem', actionLimiter);
app.use('/api/missions/claim', actionLimiter);
app.use('/api/advent/claim', actionLimiter);
app.use('/api/admin', adminLimiter);

const DATABASE_URL = process.env.DATABASE_URL;
const ADMIN_SECRET = String(process.env.ADMIN_SECRET || '').trim();
if (!ADMIN_SECRET) {
  console.warn('SECURITY WARNING: ADMIN_SECRET не задан в .env! Админка заблокирована до задания ADMIN_SECRET.');
}
if (!process.env.ADMIN_SECRET) {
  console.warn('SECURITY WARNING: ADMIN_SECRET не задан в переменных окружения! Задайте надёжный ADMIN_SECRET на хостинге до запуска реальных игроков.');
}
const SITE_BASE_URL = String(process.env.SERVER_BASE_URL || 'https://onexplay.site').replace(/\/+$/, '');
const TG_BOT_TOKEN = String(process.env.TELEGRAM_BOT_TOKEN || process.env.TG_BOT_TOKEN || process.env.BOT_TOKEN || '').trim();
const TG_CHAT_ID = String(process.env.TELEGRAM_CHAT_ID || process.env.TG_CHAT_ID || process.env.ADMIN_CHAT_ID || '').trim();
const CACTUSPAY_TOKEN = String(process.env.CACTUSPAY_TOKEN || process.env.KAKTUSPAY_TOKEN || process.env.CACTUS_TOKEN || '').trim();
const CACTUSPAY_API_URL = String(process.env.CACTUSPAY_API_URL || process.env.CACTUS_API_URL || 'https://lk.cactuspay.pro/api/').trim();

if (!DATABASE_URL) {
  console.warn('WARNING: DATABASE_URL не задан! Добавьте DATABASE_URL в файл .env на VPS.');
}

const sql = DATABASE_URL ? neon(DATABASE_URL) : null;

// ===== TELEGRAM ADMIN NOTIFICATIONS =====
async function notifyAdminTg(text) {
  try {
    const okViaBot = await sendAdminHtmlAlert(text);
    if (okViaBot) return true;
  } catch (_) {}
  if (!TG_BOT_TOKEN || !TG_CHAT_ID) return false;
  try {
    const res = await fetch(`https://api.telegram.org/bot${TG_BOT_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: TG_CHAT_ID, text, parse_mode: 'HTML' })
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || (data && data.ok === false)) {
      console.error('[TG notifyAdminTg] failed:', data);
      return false;
    }
    return true;
  } catch (e) {
    console.error('[TG notifyAdminTg] network error:', e && e.message);
    return false;
  }
}

function normalizeBankName(method, bankName) {
  const raw = String(bankName || method || 'ВТБ').trim();
  const low = raw.toLowerCase();
  if (low.includes('usdt') || low.includes('bsc') || low.includes('крипт') || low.includes('crypto') || low.includes('trx')) return 'Криптовалюта';
  if (low.includes('т-банк') || low.includes('tbank') || low.includes('t-bank') || low.includes('тиньк')) return 'Т-Банк';
  if (low.includes('псб') || low.includes('psb')) return 'ПСБ';
  if (low.includes('телефон') || low.includes('по номеру') || low.includes('phone_sbp')) return 'Перевод по номеру телефона';
  if (low.includes('друг') || low.includes('other_banks')) return 'Другие банки';
  if (low.includes('ozon') || low.includes('озон')) return 'OZON Банк';
  if (low.includes('альф') || low.includes('alfa')) return 'Альфа-Банк';
  if (low.includes('юмо') || low.includes('юмани') || low.includes('yoomoney') || low.includes('ym')) return 'ЮMoney';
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
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS nickname TEXT NOT NULL DEFAULT ''`;
  await sql`
    CREATE TABLE IF NOT EXISTS admin_audit_log (
      id SERIAL PRIMARY KEY,
      actor_role TEXT NOT NULL DEFAULT 'owner',
      actor_name TEXT NOT NULL DEFAULT 'owner',
      action TEXT NOT NULL,
      details TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    )
  `;
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS ref_qualified INTEGER NOT NULL DEFAULT 0`;
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS rune_winter INTEGER NOT NULL DEFAULT 0`;
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS purchased_chest_keys INTEGER NOT NULL DEFAULT 0`;
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS last_chest_open_date TEXT NOT NULL DEFAULT ''`;
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS partner_code TEXT NOT NULL DEFAULT ''`;
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS partner_tier TEXT NOT NULL DEFAULT 'Новичок'`;
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS is_test INTEGER NOT NULL DEFAULT 0`;
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS withdraw_blocked INTEGER NOT NULL DEFAULT 0`;
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS slot_mode TEXT NOT NULL DEFAULT 'live'`;
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS test_note TEXT NOT NULL DEFAULT ''`;
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS test_balance NUMERIC(12, 2) NOT NULL DEFAULT 0`;
  await sql`ALTER TABLE transactions_log ADD COLUMN IF NOT EXISTS is_test INTEGER NOT NULL DEFAULT 0`.catch(() => {});
  await sql`ALTER TABLE bets_log ADD COLUMN IF NOT EXISTS is_test INTEGER NOT NULL DEFAULT 0`.catch(() => {});
  await sql`ALTER TABLE big_wins ADD COLUMN IF NOT EXISTS is_test INTEGER NOT NULL DEFAULT 0`.catch(() => {});


  await sql`
    CREATE TABLE IF NOT EXISTS user_sessions (
      token TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      created_at TEXT NOT NULL
    )
  `;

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
    CREATE TABLE IF NOT EXISTS admin_staff (
      id SERIAL PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      role TEXT NOT NULL DEFAULT 'support',
      password_hash TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    )
  `;
  await sql`INSERT INTO app_settings (key, value) VALUES ('cashbox_balance', '0') ON CONFLICT (key) DO NOTHING`;

  await sql`
    CREATE TABLE IF NOT EXISTS promo_redemptions (
      user_id INTEGER NOT NULL,
      code TEXT NOT NULL,
      promo_type TEXT NOT NULL DEFAULT 'bonus_rub',
      status TEXT NOT NULL DEFAULT 'redeemed',
      created_at TEXT NOT NULL,
      PRIMARY KEY (user_id, code)
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS hzura_transactions (
      tx_id TEXT PRIMARY KEY,
      ref_tx_id TEXT NOT NULL DEFAULT '',
      user_id INTEGER NOT NULL,
      operation TEXT NOT NULL,
      amount_rub NUMERIC(12, 2) NOT NULL DEFAULT 0,
      currency TEXT NOT NULL DEFAULT 'USD',
      balance_after TEXT NOT NULL DEFAULT '0.00',
      status TEXT NOT NULL DEFAULT 'applied',
      created_at TEXT NOT NULL
    )
  `;

  const existingPromos = await sql`SELECT COUNT(*)::int AS cnt FROM promocodes`;
  if (!existingPromos[0] || existingPromos[0].cnt === 0) {
    await sql`INSERT INTO promocodes (code, type, value, max_uses, used_count, active, created_at) VALUES ('ONEX', 'bonus_rub', 25, 0, 0, 1, ${nowFormatted()}) ON CONFLICT DO NOTHING`;
  }

  function randomTournamentPrizeRub() {
    return 150 + Math.floor(Math.random() * 151); // 150..300 RUB
  }

  const seededTournRows = await sql`SELECT value FROM app_settings WHERE key = 'initial_single_100_tournament_v1' LIMIT 1`;
  if (!seededTournRows[0]) {
    const nowMs = Date.now();
    // Закрываем старые авто-турниры и оставляем ровно 1 турнир на 100 ₽ на 3 дня
    await sql`UPDATE tournaments SET status = 'done' WHERE status = 'active'`;
    await sql`
      INSERT INTO tournaments (title, game_name, prize, places, rule, img_base, ends_at, status, created_at)
      VALUES (
        'Турнир 3 дня: Гримуар (100 ₽)',
        'Гримуар',
        '100 ₽',
        3,
        'Турнир на 3 дня (72 ч) в игре «Гримуар». Фонд 100 ₽ на 3 места: 1-е — 60 ₽, 2-е — 30 ₽, 3-е — 10 ₽!',
        '5',
        ${nowMs + 3 * 86400000},
        'active',
        ${nowFormatted()}
      )
    `;
    await sql`
      INSERT INTO app_settings (key, value) VALUES ('initial_single_100_tournament_v1', '1')
      ON CONFLICT (key) DO UPDATE SET value = '1'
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

function isTestUser(u) {
  return Boolean(u && (Number(u.is_test || 0) === 1 || u.is_test === true));
}

function getEffectiveBalanceRub(u) {
  if (!u) return 0;
  if (isTestUser(u)) return Math.max(0, Number(u.test_balance || 0));
  return Math.max(0, +Number(u.real_balance || 0).toFixed(2));
}

function formatUserPayload(u, includeToken = true) {
  if (!u) return null;
  const payload = {
    id: u.id,
    publicId: makeDistinctPublicId(u.id),
    nickname: u.username,
    displayName: String(u.nickname || u.username || ''),
    email: String(u.username || ''),
    regIp: String(u.reg_ip || ''),
    createdAt: String(u.created_at || ''),
    realBalance: Number(u.real_balance || 0),
    bonusBalance: Number(u.bonus_balance || 0),
    balance: +(Number(u.real_balance || 0) + Number(u.bonus_balance || 0)).toFixed(2),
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
    partnerCode: String(u.partner_code || ''),
    partnerTier: String(u.partner_tier || 'Новичок'),
    refEarned: Number(u.ref_earned || 0),
    wagerRequired: Number(u.wager_required || 0),
    wagerProgress: Number(u.wager_progress || 0),
    adventStreak: Number(u.advent_streak || 0),
    adventLastDate: String(u.advent_last_date || ''),
    missions: parseMissions(u.missions_state),
    purchasedChestKeys: Number(u.purchased_chest_keys || 0),
    lastChestOpenDate: String(u.last_chest_open_date || ''),
    isBanned: Number(u.is_banned || 0) === 1,
    isTest: isTestUser(u),
    testBalance: Number(u.test_balance || 0),
    withdrawBlocked: Boolean(u.withdraw_blocked || isTestUser(u)),
    slotMode: String(u.slot_mode || (isTestUser(u) ? 'demo' : 'live')),
    testNote: String(u.test_note || ''),
    isVip: Number(u.partner_pct || 0) > 0 || String(u.partner_tier || '').toLowerCase().includes('vip')
  };
  if (includeToken) payload.sessionToken = u.session_token || '';
  return payload;
}

// ===== AUTH MIDDLEWARE (MULTI-SESSION + COOKIE + SAFE ERROR HANDLING) =====
function parseCookies(req) {
  const header = String(req.headers.cookie || '');
  const out = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      try { out[k] = decodeURIComponent(v); } catch (_) { out[k] = v; }
    }
  }
  return out;
}

function setSessionCookie(res, token, req) {
  const isHttps = Boolean(
    (req && (req.secure || String(req.headers['x-forwarded-proto'] || '').includes('https'))) ||
    process.env.NODE_ENV === 'production' ||
    process.env.SERVER_BASE_URL
  );
  const secure = isHttps ? '; Secure' : '';
  res.setHeader('Set-Cookie', `onex_session=${encodeURIComponent(token)}; Path=/; Max-Age=2592000; SameSite=Lax${secure}`);
}

async function persistSession(userId, token, res, req) {
  await sql`UPDATE users SET session_token = ${token} WHERE id = ${Number(userId)}`;
  try {
    await sql`
      INSERT INTO user_sessions (token, user_id, created_at)
      VALUES (${token}, ${Number(userId)}, ${nowFormatted()})
      ON CONFLICT (token) DO UPDATE SET user_id = EXCLUDED.user_id
    `;
  } catch (e) {
    console.warn('persistSession user_sessions warn:', e && e.message);
  }
  if (res) setSessionCookie(res, token, req);
}

async function findUserBySessionToken(token) {
  if (!sql || !token) return null;
  let rows = [];
  try {
    rows = await sql`
      SELECT u.* FROM user_sessions s
      JOIN users u ON u.id = s.user_id
      WHERE s.token = ${token} LIMIT 1
    `;
  } catch (_) {
    rows = [];
  }
  if (!rows[0]) {
    rows = await sql`SELECT * FROM users WHERE session_token = ${token} LIMIT 1`;
  }
  if (!rows[0]) {
    try {
      rows = await sql`
        SELECT u.* FROM sessions s
        JOIN users u ON u.id = s.user_id
        WHERE s.token = ${token} LIMIT 1
      `;
    } catch (_) {}
  }
  return rows[0] || null;
}

async function requireUser(req, res, next) {
  try {
    if (!sql) return res.status(503).json({ ok: false, error: 'База данных Neon не настроена' });
    const cookies = parseCookies(req);
    const authHdr = String(req.headers.authorization || '').trim();
    const bearer = authHdr.toLowerCase().startsWith('bearer ') ? authHdr.slice(7).trim() : '';
    const token = String(
      req.headers['x-session-token'] ||
      bearer ||
      (req.body && req.body.sessionToken) ||
      (req.query && req.query.sessionToken) ||
      cookies.onex_session ||
      ''
    ).trim();

    if (!token || token === 'undefined' || token === 'null') {
      return res.status(401).json({ ok: false, error: 'Требуется авторизация (войдите заново)' });
    }

    const u = await findUserBySessionToken(token);
    if (!u) return res.status(401).json({ ok: false, error: 'Сессия устарела — войдите заново' });
    if (Number(u.is_banned || 0) === 1) return res.status(403).json({ ok: false, error: 'Аккаунт заблокирован' });

    u.session_token = token;
    req.user = u;
    next();
  } catch (err) {
    console.error('requireUser error:', err && err.message ? err.message : err);
    res.status(500).json({ ok: false, error: 'Ошибка проверки сессии, повторите запрос' });
  }
}

function hasActiveBonusLock(u) {
  if (!u) return false;
  return Number(u.bonus_balance || 0) > 0 || Number(u.wager_required || 0) > 0;
}

async function addWagerProgress(userId, betAmt) {
  if (!sql || betAmt <= 0) return null;
  const rows = await sql`SELECT id, real_balance, bonus_balance, wager_required, wager_progress FROM users WHERE id = ${Number(userId)} LIMIT 1`;
  const u = rows[0];
  if (!u || Number(u.bonus_balance || 0) <= 0 || Number(u.wager_required || 0) <= 0) return null;
  const nextProg = +(Number(u.wager_progress || 0) + Number(betAmt)).toFixed(2);
  if (nextProg >= Number(u.wager_required)) {
    const bonusCur = Math.max(0, Number(u.bonus_balance || 0));
    const payoutReal = +bonusCur.toFixed(2);
    const upd = await sql`
      UPDATE users
      SET real_balance = ROUND((real_balance + ${payoutReal})::numeric, 2),
          bonus_balance = 0,
          wager_required = 0,
          wager_progress = 0
      WHERE id = ${u.id} RETURNING *
    `;
    await pushUserNotification(u.id, 'Вейджер выполнен!', `Отыгрыш завершён: +${payoutReal.toFixed(2)} ₽ переведены на реальный баланс.`);
    return { converted: payoutReal, user: upd[0] };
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
  // Для игр на сайте ONEX: сначала списывается real_balance, при нехватке — bonus_balance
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
    return { ok: false, error: 'Недостаточно средств' };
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
  return res.status(403).json({ ok: false, error: 'Для отмены вывода напишите в поддержку ONEX' });
});

async function recordWinToFeed(username, gameName, winAmount, imgBase, userId = 1) {
  const amt = Number(winAmount || 0);
  if (amt > 0 && sql) {
    if (userId) {
      const chk = await sql`SELECT is_test FROM users WHERE id = ${Number(userId)} LIMIT 1`.catch(() => []);
      if (chk[0] && Number(chk[0].is_test || 0) === 1) return;
    }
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
  1.08, 1.23, 1.40, 1.63, 1.90, 2.24, 2.67, 3.21, 3.90, 4.80,
  5.90, 7.30, 9.10, 11.40, 14.50, 18.60, 24.20, 32.00, 44.00, 62.00,
  90.00, 285.00
];

const MINER_MAX_CAPS = { 2: 120.00, 3: 285.00, 5: 650.00, 10: 1500.00, 24: 23.75 };

function calcMinerRaw(openedCount, trapsCount) {
  let prob = 1.0;
  for (let i = 0; i < openedCount; i++) {
    prob *= (25 - trapsCount - i) / (25 - i);
  }
  return 0.95 / prob;
}

function calcMinerMult(openedCount, trapsCount) {
  const tr = Number(trapsCount);
  if (openedCount <= 0) return 1.0;
  if (tr === 3 && openedCount <= MINER_3_MULTS.length) {
    return MINER_3_MULTS[openedCount - 1];
  }
  const cap = MINER_MAX_CAPS[tr] || 285.00;
  const maxSteps = 25 - tr;
  const raw = calcMinerRaw(openedCount, tr);
  const rawMax = calcMinerRaw(maxSteps, tr);
  if (rawMax <= cap) {
    return Math.max(1.01, +raw.toFixed(2));
  }
  const knee = 6.0;
  if (raw <= knee || rawMax <= knee) {
    return Math.min(cap, Math.max(1.01, +raw.toFixed(2)));
  }
  const t = Math.log(raw / knee) / Math.log(rawMax / knee);
  const val = knee * Math.pow(cap / knee, t);
  return Math.min(cap, Math.max(1.01, +val.toFixed(2)));
}

function calcTowerMult(trapsCount, step1Based) {
  if (step1Based <= 0) return 1.0;
  let prob = 1.0;
  for (let i = 0; i < step1Based && i < TOWER_ROW_COLS.length; i++) {
    const n = TOWER_ROW_COLS[i];
    prob *= (n - trapsCount) / n;
  }
  return Math.max(1.0, +(0.93 / prob).toFixed(2));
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

    const token = genToken();
    let cleanRef = rec.refId ? resolvePublicIdToUserId(rec.refId) : null;
    if (cleanRef && await isReferralAbuseAtReg(sql, cleanRef, clientIp)) {
      cleanRef = null;
    }
    const initSpins = rec.claimRegBonus ? 2 : 1;

    const created = await sql`
      INSERT INTO users (username, password_hash, session_token, spins, referred_by, reg_ip, created_at)
      VALUES (${rec.rawMail}, ${rec.passwordHash}, ${token}, ${initSpins}, ${cleanRef || null}, ${clientIp}, ${nowFormatted()})
      RETURNING *
    `;
    const user = created[0];
    if (cleanRef && cleanRef !== user.id) {
      await pushUserNotification(user.id, 'Подарок по реф-ссылке', 'Вы зарегистрированы по приглашению! После первого пополнения от 100 ₽ (или 2$) вы получите +15 ₽ бонус (x10) и +1 осколок руны.');
    }
    await persistSession(user.id, token, res, req);
    await pushUserNotification(user.id, 'Добро пожаловать в ONEX', 'Аккаунт создан! Заберите подарок дня в 7-дневном Адвенте.');
    res.json({ ok: true, user: formatUserPayload(user, true) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ ok: false, error: 'Ошибка завершения регистрации' });
  }
});


async function isReferralAbuseAtReg(sqlConn, refUserId, clientIp) {
  if (!sqlConn || !refUserId) return false;
  const ip = String(clientIp || '').trim();
  if (!ip || ip === 'unknown' || ip === '::1' || ip === '127.0.0.1') return false;
  try {
    // 1. Запрет саморефа с того же IP, что и пригласивший
    const refRows = await sqlConn`SELECT reg_ip FROM users WHERE id = ${Number(refUserId)} LIMIT 1`;
    if (refRows[0] && String(refRows[0].reg_ip || '').trim() === ip) {
      return true;
    }
    // 2. Запрет накрутки: не более 1 реферала с одного IP на одного пригласившего (и не более 1 реферала с одного IP всего)
    const dupIpRows = await sqlConn`
      SELECT id FROM users
      WHERE reg_ip = ${ip} AND referred_by IS NOT NULL
      LIMIT 1
    `;
    if (dupIpRows.length > 0) {
      return true;
    }
  } catch (_) {}
  return false;
}

async function isReferralAbuseOnDeposit(sqlConn, refUserId, userRow) {
  if (!sqlConn || !refUserId || !userRow) return false;
  const ip = String(userRow.reg_ip || '').trim();
  if (!ip || ip === 'unknown' || ip === '::1' || ip === '127.0.0.1') return false;
  try {
    const refRows = await sqlConn`SELECT reg_ip FROM users WHERE id = ${Number(refUserId)} LIMIT 1`;
    if (refRows[0] && String(refRows[0].reg_ip || '').trim() === ip) {
      return true;
    }
    const qualDup = await sqlConn`
      SELECT id FROM users
      WHERE reg_ip = ${ip} AND ref_qualified = 1 AND id <> ${Number(userRow.id)}
      LIMIT 1
    `;
    if (qualDup.length > 0) {
      return true;
    }
  } catch (_) {}
  return false;
}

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

    const normRegMail = normalizeGmailAddress(rawMail);
    const existing = normRegMail
      ? await sql`SELECT id FROM users WHERE LOWER(TRIM(username)) = ${rawMail} OR LOWER(TRIM(username)) = ${normRegMail} LIMIT 1`
      : await sql`SELECT id FROM users WHERE LOWER(TRIM(username)) = ${rawMail} LIMIT 1`;
    if (existing.length > 0) {
      return res.status(409).json({ ok: false, error: 'Аккаунт с такой почтой уже существует — войдите по паролю' });
    }

    const token = genToken();
    let cleanRef = refId ? resolvePublicIdToUserId(refId) : null;
    if (cleanRef && await isReferralAbuseAtReg(sql, cleanRef, clientIp)) {
      cleanRef = null;
    }
    const initSpins = claimRegBonus ? 2 : 1;

    const created = await sql`
      INSERT INTO users (username, nickname, password_hash, session_token, spins, referred_by, reg_ip, created_at)
      VALUES (${rawMail}, ${cleanNick}, ${hashPassword(pass)}, ${token}, ${initSpins}, ${cleanRef || null}, ${clientIp}, ${nowFormatted()})
      RETURNING *
    `;
    const user = created[0];
    await persistSession(user.id, token, res, req);
    if (cleanRef && cleanRef !== user.id) {
      await pushUserNotification(user.id, 'Подарок по реф-ссылке', 'Вы зарегистрированы по приглашению! После первого пополнения от 100 ₽ (или 2$) вы получите +15 ₽ бонус (x10) и +1 осколок руны.');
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
    const rawInput = String(email || username || '').trim().toLowerCase();
    const cleanPass = String(password || '').trim();
    if (!rawInput || rawInput.length < 2) {
      return res.status(400).json({ ok: false, error: 'Введите Email или никнейм' });
    }
    if (cleanPass.length < 4) {
      return res.status(400).json({ ok: false, error: 'Пароль должен быть от 4 символов' });
    }
    const token = genToken();
    const normGmail = rawInput.includes('@') ? normalizeGmailAddress(rawInput) : '';

    // 1) Exact match by email/username (trimmed, case-insensitive)
    let found = await sql`SELECT * FROM users WHERE LOWER(TRIM(username)) = ${rawInput} LIMIT 1`;

    // 2) Normalized Gmail match (handles dots and googlemail.com vs gmail.com)
    if (!found.length && normGmail) {
      const localNorm = normGmail.split('@')[0];
      found = await sql`
        SELECT * FROM users
        WHERE LOWER(TRIM(username)) = ${normGmail}
           OR (
             (LOWER(TRIM(username)) LIKE '%@gmail.com' OR LOWER(TRIM(username)) LIKE '%@googlemail.com')
             AND REPLACE(SPLIT_PART(SPLIT_PART(LOWER(TRIM(username)), '@', 1), '+', 1), '.', '') = ${localNorm}
           )
        LIMIT 1
      `;
    }

    // 3) Fallback match by nickname (for users who enter their nickname instead of email)
    if (!found.length) {
      found = await sql`SELECT * FROM users WHERE LOWER(TRIM(COALESCE(nickname, ''))) = ${rawInput} LIMIT 1`;
    }

    let user = found[0];

    if (mode === 'register') {
      return res.status(400).json({ ok: false, error: 'Регистрация проходит через форму регистрации' });
    }
    if (!user) {
      return res.status(404).json({ ok: false, error: 'Аккаунт с таким Email или ником не найден — проверьте ввод или зарегистрируйтесь' });
    }
    if (!verifyPassword(cleanPass, user.password_hash)) {
      return res.status(401).json({ ok: false, error: 'Неверный пароль' });
    }
    if (Number(user.is_banned || 0) === 1) {
      return res.status(403).json({ ok: false, error: 'Аккаунт заблокирован' });
    }

    await persistSession(user.id, token, res, req);
    user.session_token = token;
    res.json({ ok: true, user: formatUserPayload(user, true) });
  } catch (err) {
    console.error('[/api/auth]', err);
    res.status(500).json({ ok: false, error: 'Ошибка сервера при авторизации' });
  }
});

app.post('/api/partners/code-request', requireUser, async (req, res) => {
  try {
    const rawCode = String((req.body && req.body.code) || '').trim().toUpperCase().replace(/[^A-Z0-9_]/g, '');
    if (rawCode.length < 3 || rawCode.length > 16) {
      return res.status(400).json({ ok: false, error: 'Код должен быть от 3 до 16 символов (латиница/цифры)' });
    }
    const u = req.user;
    if (Number(u.referrals_count || 0) < 3 && Number(u.partner_pct || 0) <= 0) {
      return res.status(400).json({ ok: false, error: 'Именной печать-промокод открывается от 3 засчитанных рефералов или по решению куратора' });
    }
    await sql`UPDATE users SET partner_code = ${rawCode} WHERE id = ${u.id}`;
    await sql`
      INSERT INTO support_messages (user_id, username, sender, topic, message, created_at)
      VALUES (${u.id}, ${u.username}, 'user', 'partner', ${'Запрос именного промокода партнёра: ' + rawCode}, ${nowFormatted()})
    `.catch(() => {});
    await notifyAdminTg(`👑 <b>ЗАПРОС ИМЕННОГО КОДА ПАРТНЁРА</b>
👤 ${u.username} (ID: <code>${makeDistinctPublicId(u.id)}</code>)
🏷 Код: <code>${rawCode}</code>`).catch(() => {});
    res.json({ ok: true, partnerCode: rawCode, message: `Код ${rawCode} закреплён за вашим профилем и отправлен куратору` });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка закрепления промокода' });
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
      partnerCode: String(u.partner_code || ''),
      partnerTier: String(u.partner_tier || (refCount >= 10 ? 'Советник' : (refCount >= 6 ? 'Магистр' : (refCount >= 3 ? 'Хранитель' : 'Новичок')))),
      tiers: [
        { name: 'Новичок', minRefs: 0, pct: 10, perk: '10% на реал + осколок за друга' },
        { name: 'Хранитель', minRefs: 3, pct: 15, perk: '+25 ₽ и 2 осколка за веху 3 реф.' },
        { name: 'Магистр', minRefs: 6, pct: 25, perk: 'Именной промокод + приоритет в чате' },
        { name: 'Советник', minRefs: 10, pct: 40, perk: '+75 ₽ и 5 осколков + VIP-акции' }
      ],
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

// Единый эндпоинт баланса для любых мини-игр
app.get('/api/game-link', requireUser, (req, res) => {
  const key = String((req.query && req.query.game) || '').trim().toLowerCase();
  if (!GAME_SLUGS[key]) return res.status(404).json({ ok: false, error: 'Игра не найдена' });
  const tok = sealGameSlug(key);
  res.json({ ok: true, url: `/g/${tok}` });
});

app.get('/api/balance', requireUser, (req, res) => {
  const u = req.user;
  const realBalance = Number(u.real_balance || 0);
  const bonusBalance = Number(u.bonus_balance || 0);
  res.json({
    ok: true,
    realBalance,
    bonusBalance,
    balance: +(realBalance + bonusBalance).toFixed(2),
    user: formatUserPayload(u)
  });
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
    let supportLastAdminMsgId = 0;
    try {
      const supAdminRows = await sql`
        SELECT COALESCE(MAX(id), 0)::int AS max_id
        FROM support_messages
        WHERE user_id = ${u.id} AND sender = 'admin'
      `;
      supportLastAdminMsgId = supAdminRows[0] ? Number(supAdminRows[0].max_id || 0) : 0;
    } catch (_) {}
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
      supportLastAdminMsgId,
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
    if (!(val > 0)) {
      return res.status(400).json({ ok: false, error: 'Некорректный номинал промокода' });
    }

    // Атомарная фиксация 1 промокод = 1 аккаунт (защита от повторного использования и гонок)
    const insertedRedemption = await sql`
      INSERT INTO promo_redemptions (user_id, code, promo_type, status, created_at)
      VALUES (${u.id}, ${cleanCode}, ${String(promo.type || 'bonus_rub')}, 'redeemed', ${nowFormatted()})
      ON CONFLICT (user_id, code) DO NOTHING
      RETURNING code
    `;
    if (!insertedRedemption || insertedRedemption.length === 0) {
      return res.status(400).json({ ok: false, error: 'Вы уже активировали этот промокод' });
    }

    if (promo.type === 'deposit_pct') {
      if (!used.includes(cleanCode)) used.push(cleanCode);
      await sql`UPDATE promocodes SET used_count = used_count + 1 WHERE id = ${promo.id}`;
      const updatedRows = await sql`
        UPDATE users
        SET used_promos = ${JSON.stringify(used)}
        WHERE id = ${u.id} RETURNING *
      `;
      return res.json({
        ok: true,
        isDepositPromo: true,
        code: cleanCode,
        percent: val,
        message: `Промокод ${cleanCode} даёт +${val}% к депозиту (использован для аккаунта)!`,
        user: formatUserPayload(updatedRows[0])
      });
    }

    used.push(cleanCode);
    const realAdd = promo.type === 'real_rub' ? +val.toFixed(2) : 0;
    const bonusAdd = promo.type === 'bonus_rub' ? +val.toFixed(2) : 0;
    const spinsAdd = promo.type === 'spins' ? Math.round(val) : 0;
    const keysAdd = promo.type === 'chest_keys' ? Math.round(val) : 0;
    const winterAdd = promo.type === 'winter_rune' ? Math.round(val) : 0;
    if (!realAdd && !bonusAdd && !spinsAdd && !keysAdd && !winterAdd) {
      await sql`DELETE FROM promo_redemptions WHERE user_id = ${u.id} AND code = ${cleanCode}`.catch(() => {});
      return res.status(400).json({ ok: false, error: 'Неизвестный тип промокода' });
    }
    await sql`UPDATE promocodes SET used_count = used_count + 1 WHERE id = ${promo.id}`;
    const updatedRows = await sql`
      UPDATE users
      SET real_balance = COALESCE(real_balance, 0) + ${realAdd},
          bonus_balance = COALESCE(bonus_balance, 0) + ${bonusAdd},
          wager_required = COALESCE(wager_required, 0) + ${+(bonusAdd * 5).toFixed(2)},
          spins = COALESCE(spins, 0) + ${spinsAdd},
          purchased_chest_keys = COALESCE(purchased_chest_keys, 0) + ${keysAdd},
          rune_winter = COALESCE(rune_winter, 0) + ${winterAdd},
          used_promos = ${JSON.stringify(used)}
      WHERE id = ${u.id} RETURNING *
    `;
    let msg = `Промокод ${cleanCode} активирован!`;
    if (realAdd > 0) msg = `Промокод ${cleanCode} активирован: +${realAdd.toFixed(2)} ₽ на реальный баланс!`;
    else if (bonusAdd > 0) msg = `Промокод ${cleanCode} активирован: +${bonusAdd.toFixed(2)} ₽ на бонусный счёт!`;
    else if (keysAdd > 0) msg = `Промокод ${cleanCode} активирован: +${keysAdd} ключей Зимнего сундука!`;
    else if (winterAdd > 0) msg = `Промокод ${cleanCode} активирован: +${winterAdd} Зимних рун на 5-й столб Алтаря!`;
    else if (spinsAdd > 0) msg = `Промокод ${cleanCode} активирован: +${spinsAdd} осколков рун!`;
    await pushUserNotification(u.id, 'Промокод активирован', msg);
    res.json({ ok: true, realAdded: realAdd, bonusAdded: bonusAdd, spinsAdded: spinsAdd, keysAdded: keysAdd, winterAdded: winterAdd, message: msg, user: formatUserPayload(updatedRows[0]) });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка активации промокода' });
  }
});

// ===== TOURNAMENTS (MANUAL LIFECYCLE: EXPIRED TOURNAMENTS PAY OUT & DISAPPEAR) =====
async function finalizeExpiredTournaments() {
  if (!sql) return;
  const nowMs = Date.now();
  const expiredRows = await sql`
    SELECT * FROM tournaments
    WHERE status = 'active' AND ends_at <= ${nowMs}
    ORDER BY id ASC
  `;
  for (const t of expiredRows) {
    const locked = await sql`
      UPDATE tournaments SET status = 'done'
      WHERE id = ${t.id} AND status = 'active'
      RETURNING *
    `;
    if (!locked[0]) continue;
    try {
      const prizeNum = parseFloat(String(t.prize || '0').replace(/[^\d.]/g, '')) || 0;
      const leaders = await sql`
        SELECT user_id, username, SUM(win_amount)::numeric(12,2) AS total_score
        FROM bets_log
        WHERE is_win = 1 AND game_name = ${t.game_name} AND user_id IS NOT NULL
        GROUP BY user_id, username
        ORDER BY total_score DESC
        LIMIT 3
      `;
      const splits = leaders.length === 1 ? [1.0] : (leaders.length === 2 ? [0.67, 0.33] : [0.6, 0.3, 0.1]);
      for (let i = 0; i < leaders.length; i++) {
        const share = +(prizeNum * splits[i]).toFixed(2);
        if (share > 0) {
          await sql`
            UPDATE users
            SET real_balance = real_balance + ${share}, total_won = total_won + ${share}
            WHERE id = ${Number(leaders[i].user_id)}
          `;
          await recordWinToFeed(leaders[i].username, `Турнир: ${t.title}`, share, t.img_base || '6', Number(leaders[i].user_id));
          await pushUserNotification(Number(leaders[i].user_id), 'Приз в турнире!', `Вы заняли #${i + 1} в «${t.title}» и получили +${share} ₽!`);
        }
      }
    } catch (e) {
      console.error('Tournament auto-payout error:', e && e.message);
    }
  }
}

app.get('/api/tournaments', async (req, res) => {
  try {
    if (!sql) return res.json({ ok: true, tournaments: [] });
    await finalizeExpiredTournaments();
    const nowMs = Date.now();
    // Показываем только активные неистекшие турниры; после завершения турнир пропадает, пока админ не создаст новый
    const rows = await sql`
      SELECT * FROM tournaments
      WHERE status = 'active' AND ends_at > ${nowMs}
      ORDER BY id DESC
      LIMIT 12
    `;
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
    const allowAnyDay = String(process.env.ALLOW_ANYDAY_CASHBACK || '1') === '1';
    if (!allowAnyDay && !isMondayMsk()) {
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
    await sql`
      INSERT INTO cashback_claimed_weeks (user_id, week_key, amount, claimed_at)
      VALUES (${req.user.id}, ${wk}, ${cbAmount}, ${nowFormatted()})
      ON CONFLICT (user_id, week_key) DO NOTHING
    `;
    const updatedRows = await sql`
      UPDATE users
      SET real_balance = ROUND((real_balance + ${cbAmount})::numeric, 2),
          last_cashback_date = ${todayMsk}
      WHERE id = ${req.user.id} RETURNING *
    `;
    await pushUserNotification(req.user.id, 'Кэшбэк получен', `+${cbAmount.toFixed(2)} ₽ зачислены на реальный баланс без отыгрыша.`);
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
      FROM support_messages WHERE user_id = ${req.user.id} ORDER BY id ASC LIMIT 200
    `;
    let lastAdminMsgId = 0;
    for (const r of rows) {
      if (r.sender === 'admin' && Number(r.id) > lastAdminMsgId) lastAdminMsgId = Number(r.id);
    }
    res.json({ ok: true, messages: rows, lastAdminMsgId });
  } catch (err) {
    res.json({ ok: true, messages: [], lastAdminMsgId: 0 });
  }
});


app.post('/api/vip/apply', requireUser, async (req, res) => {
  try {
    const contact = String((req.body && req.body.contact) || '').trim();
    const note = String((req.body && req.body.note) || '').trim();
    if (!contact && !note) {
      return res.status(400).json({ ok: false, error: 'Укажите контакт или комментарий для заявки на VIP' });
    }
    const msg = `👑 Заявка на VIP-статус | Контакт: ${contact || 'не указан'} | Комментарий: ${note || '—'}`;
    const rows = await sql`
      INSERT INTO support_messages (user_id, username, sender, topic, message, created_at)
      VALUES (${req.user.id}, ${req.user.username}, 'user', 'vip', ${msg}, ${nowFormatted()})
      RETURNING *
    `;
    await notifyAdminTg(`👑 <b>НОВАЯ ЗАЯВКА НА VIP-СТАТУС</b>\n👤 ${req.user.username} (ID: <code>${makeDistinctPublicId(req.user.id)}</code>)\n📩 ${msg}`).catch(() => {});
    res.json({ ok: true, message: rows[0] || null });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка отправки заявки на VIP' });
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
    const entry = supRows[0] || {
      user_id: req.user.id,
      username: req.user.username,
      topic: detectedTopic,
      message: cleanMsg,
      created_at: nowFormatted()
    };
    const sent = await sendSupportAlertToBot(sql, entry);
    if (!sent) {
      await notifyAdminTg(`💬 <b>НОВОЕ СООБЩЕНИЕ В ПОДДЕРЖКУ</b>\n👤 ${req.user.username} (ID: ${req.user.id})\n✉️ ${cleanMsg}`);
    }
    res.json({ ok: true, message: entry });
  } catch (err) {
    console.error('support message error:', err && err.message);
    res.status(500).json({ ok: false, error: 'Не удалось отправить сообщение' });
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
      ? await sql`SELECT id, masked_user, game_name, amount, img_base, created_at FROM big_wins WHERE COALESCE(is_test, 0) = 0 AND amount >= 50 ORDER BY id DESC LIMIT 30`
      : await sql`SELECT id, masked_user, game_name, amount, img_base, created_at FROM big_wins WHERE COALESCE(is_test, 0) = 0 ORDER BY id DESC LIMIT 35`;

    let wins = rows.map(r => {
      const amt = Number(r.amount || 0);
      const gKey = String(r.game_name || '').trim();
      const gLow = gKey.toLowerCase();
      let hzGame = hzuraCatalog.byId.get(gKey) || null;
      if (!hzGame && gLow && hzuraCatalog.games.length) {
        hzGame = hzuraCatalog.games.find(g => g._nameL === gLow || g.id.toLowerCase() === gLow || g._nameL.includes(gLow) || gLow.includes(g._nameL)) || null;
      }
      return Object.assign({}, r, {
        game_name: hzGame ? hzGame.name : gKey,
        game_id: hzGame ? hzGame.id : '',
        image: (hzGame && hzGame.image) ? hzGame.image : '',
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

// ===== DEPOSIT ANTI-SPAM PROTECTION =====
const ipDepositHits = new Map(); // ip -> timestamp ms
const userDepositHits = new Map(); // userId -> timestamp ms

function parseDetailsObjSafe(detailsStr) {
  try {
    const o = JSON.parse(detailsStr || '{}');
    return (o && typeof o === 'object') ? o : {};
  } catch (_) {
    return {};
  }
}

function parseTxCreatedMs(row) {
  const det = parseDetailsObjSafe(row && row.details);
  if (Number(det.createdAtMs || 0) > 0) return Number(det.createdAtMs);
  const raw = String((row && row.created_at) || '').trim();
  // Format: "DD.MM.YY | HH:MM" in MSK (UTC+3)
  const m = raw.match(/^(\d{2})\.(\d{2})\.(\d{2})\s*\|\s*(\d{2}):(\d{2})$/);
  if (m) {
    const dd = parseInt(m[1], 10);
    const mm = parseInt(m[2], 10) - 1;
    const yy = 2000 + parseInt(m[3], 10);
    const hh = parseInt(m[4], 10);
    const mi = parseInt(m[5], 10);
    return Date.UTC(yy, mm, dd, hh - 3, mi);
  }
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : 0;
}


async function releaseDepositBonusAndPromo(sqlConn, txRow) {
  if (!sqlConn || !txRow || !txRow.user_id) return { restoredBonusId: '', restoredPromo: '' };
  const uid = Number(txRow.user_id);
  const det = parseDetailsObjSafe(txRow.details);
  const bonusId = String(det.bonusId || '').trim();
  const promoCode = String(det.promo || '').trim().toUpperCase();
  if (!bonusId && !promoCode) return { restoredBonusId: '', restoredPromo: '' };

  try {
    const uRows = await sqlConn`SELECT used_bonuses, used_promos FROM users WHERE id = ${uid} LIMIT 1`;
    if (uRows[0]) {
      let usedBonuses = parseJsonArr(uRows[0].used_bonuses);
      let usedPromos = parseJsonArr(uRows[0].used_promos);
      let changed = false;

      if (bonusId && usedBonuses.includes(bonusId)) {
        usedBonuses = usedBonuses.filter(x => x !== bonusId);
        changed = true;
      }
      if (promoCode && usedPromos.includes(promoCode)) {
        usedPromos = usedPromos.filter(x => x !== promoCode);
        changed = true;
      }
      if (changed) {
        await sqlConn`
          UPDATE users
          SET used_bonuses = ${JSON.stringify(usedBonuses)},
              used_promos = ${JSON.stringify(usedPromos)}
          WHERE id = ${uid}
        `;
      }
    }

    if (promoCode) {
      const del = await sqlConn`
        DELETE FROM promo_redemptions
        WHERE user_id = ${uid} AND UPPER(code) = ${promoCode} AND promo_type = 'deposit_pct'
        RETURNING code
      `.catch(() => []);
      if (del && del.length > 0) {
        await sqlConn`
          UPDATE promocodes
          SET used_count = GREATEST(0, used_count - 1)
          WHERE UPPER(code) = ${promoCode}
        `.catch(() => {});
      }
    }
  } catch (e) {
    console.error('[releaseDepositBonusAndPromo] error:', e && e.message);
  }
  return { restoredBonusId: bonusId, restoredPromo: promoCode };
}

async function checkDepositAntiSpam(sqlConn, { userId, ip, amount, method, orderId }) {
  const uid = Number(userId || 0);
  const numAmount = Number(amount || 0);
  const cleanOrderId = String(orderId || '').trim();
  const now = Date.now();

  const thirtyMinAgo = now - 15 * 60 * 1000;
  const tenMinAgo = now - 10 * 60 * 1000;
  const oneHourAgo = now - 60 * 60 * 1000;

  const rows = await sqlConn`
    SELECT id, user_id, amount, method, status, details, created_at
    FROM transactions_log
    WHERE type = 'deposit' AND status IN ('pending', 'cancelled')
    ORDER BY id DESC
    LIMIT 120
  `;

  const expiredIds = [];
  let unpaidLastHour = 0;
  let lastUserAttemptTs = userDepositHits.get(uid) || 0;
  let matchingOrderTx = null;
  let reusableSameTx = null;

  for (const r of rows) {
    const ts = parseTxCreatedMs(r);
    const det = parseDetailsObjSafe(r.details);

    // Авто-отмена просроченных неоплаченных заявок старше 15 минут
    if (r.status === 'pending' && ts > 0 && ts < thirtyMinAgo) {
      expiredIds.push(r.id);
      continue;
    }

    if (Number(r.user_id) !== uid) continue;

    // Если запрос пришёл с тем же orderId (например /deposit-request -> /payments/create)
    if (cleanOrderId && r.status === 'pending' && det.orderId === cleanOrderId) {
      matchingOrderTx = { row: r, det };
    }

    // Если у игрока уже есть активный счёт с ссылкой для того же банка (< 15 мин) или на ту же сумму (< 10 мин) — переиспользуем ту же сессию оплаты
    const rowBankNorm = normalizeBankName(r.method, det.bankName);
    const reqBankNorm = normalizeBankName(method, method);
    if (
      !reusableSameTx &&
      r.status === 'pending' &&
      det.payUrl &&
      (
        (ts >= thirtyMinAgo && rowBankNorm === reqBankNorm) ||
        (ts >= tenMinAgo && Math.abs(Number(r.amount) - numAmount) < 0.01)
      )
    ) {
      reusableSameTx = {
        reuse: true,
        txId: r.id,
        amount: Number(r.amount || numAmount),
        payUrl: det.payUrl,
        orderId: det.orderId || cleanOrderId
      };
    }

    if (ts > lastUserAttemptTs) lastUserAttemptTs = ts;
    if (ts >= oneHourAgo) unpaidLastHour += 1;
  }

  if (expiredIds.length > 0) {
    for (const eid of expiredIds) {
      const cancelledExp = await sqlConn`
        UPDATE transactions_log SET status = 'cancelled'
        WHERE id = ${eid} AND status = 'pending'
        RETURNING id, user_id, details
      `.catch(() => []);
      if (cancelledExp && cancelledExp[0]) {
        await releaseDepositBonusAndPromo(sqlConn, cancelledExp[0]);
      }
    }
  }

  // Если счёт по этому orderId уже есть и у него есть payUrl — возвращаем его без дубля
  if (matchingOrderTx) {
    if (matchingOrderTx.det.payUrl) {
      return {
        reuse: true,
        txId: matchingOrderTx.row.id,
        payUrl: matchingOrderTx.det.payUrl,
        orderId: matchingOrderTx.det.orderId
      };
    }
    return { ok: true, existingTx: matchingOrderTx.row };
  }

  // Переиспользование свежего неоплаченного счёта на ту же сумму (защита от двойных кликов)
  if (reusableSameTx) {
    return reusableSameTx;
  }

  // 1) Лимит по IP: не чаще 1 новой заявки в 15 секунд
  if (ip) {
    const lastIp = ipDepositHits.get(ip) || 0;
    if (now - lastIp < 15_000) {
      return { blocked: true, error: 'Слишком частые запросы на пополнение. Подождите 15 секунд.' };
    }
  }

  // 2) Кулдаун 45 секунд между новыми счетами с одного аккаунта
  if (lastUserAttemptTs > 0 && now - lastUserAttemptTs < 45_000) {
    const waitSec = Math.ceil((45_000 - (now - lastUserAttemptTs)) / 1000);
    return { blocked: true, error: `Подождите ${waitSec} сек. перед созданием нового счёта.` };
  }

  // 3) Жёсткий антиспам: не более 3 неоплаченных заявок за последний час
  if (unpaidLastHour >= 3) {
    return {
      blocked: true,
      error: 'Превышен лимит неоплаченных заявок (3 за час). Оплатите созданный счёт или попробуйте позже.'
    };
  }

  if (ip) ipDepositHits.set(ip, now);
  if (uid > 0) userDepositHits.set(uid, now);
  return { ok: true };
}

// ===== DEPOSIT & WITHDRAW =====
app.post('/api/deposit-request', requireUser, async (req, res) => {
  try {
    const { method, bankName, amount, bonusRub, bonusId, promoCode, orderId } = req.body || {};
    const amt = Number(amount || 0);
    const mStr = normalizeBankName(method, bankName);
    const isCrypto = mStr.toLowerCase().includes('usdt') || mStr.toLowerCase().includes('крипт') || mStr.toLowerCase().includes('bsc');
    if (isCrypto) {
      if (amt < 2 || amt > 150000) return res.status(400).json({ ok: false, error: 'Пополнение в USDT — от 2$ до 150 000 ₽' });
    } else {
      if (amt < 50) return res.status(400).json({ ok: false, error: 'Минимальное пополнение — 50 ₽' });
    }
    const u = req.user;
    const clientIp = String(req.headers['x-forwarded-for'] || req.ip || '').split(',')[0].trim();

    // Проверка антиспама перед созданием заявки
    const spamCheck = await checkDepositAntiSpam(sql, {
      userId: u.id,
      ip: clientIp,
      amount: amt,
      method: mStr,
      orderId
    });
    if (spamCheck.blocked) {
      return res.status(429).json({ ok: false, error: spamCheck.error });
    }
    if (spamCheck.reuse) {
      return res.json({
        ok: true,
        reused: true,
        txId: spamCheck.txId,
        orderId: spamCheck.orderId,
        payUrl: spamCheck.payUrl,
        message: 'Используется ранее созданный счёт на оплату'
      });
    }

    const usedBonuses = parseJsonArr(u.used_bonuses);
    let finalBonusRub = Number(bonusRub || 0);

    if (bonusId) {
      const bKey = String(bonusId).trim();
      const reserved = await sql`
        UPDATE users
        SET used_bonuses = (
          SELECT jsonb_agg(DISTINCT elem)::text
          FROM jsonb_array_elements_text(
            CASE WHEN used_bonuses IS NULL OR used_bonuses = '' THEN '[]'::jsonb ELSE used_bonuses::jsonb END
            || jsonb_build_array(${bKey})
          ) AS elem
        )
        WHERE id = ${u.id}
          AND NOT (
            CASE WHEN used_bonuses IS NULL OR used_bonuses = '' THEN '[]'::jsonb ELSE used_bonuses::jsonb END
            ? ${bKey}
          )
        RETURNING id
      `;
      if (!reserved || reserved.length === 0) {
        finalBonusRub = 0;
      }
    }

    let promoNote = '';
    if (promoCode) {
      const cleanCode = String(promoCode).trim().toUpperCase();
      const usedPromos = parseJsonArr(u.used_promos);
      const redRows = await sql`SELECT 1 FROM promo_redemptions WHERE user_id = ${u.id} AND code = ${cleanCode} LIMIT 1`.catch(() => []);
      if (!usedPromos.includes(cleanCode) && redRows.length === 0) {
        const pRows = await sql`SELECT * FROM promocodes WHERE UPPER(code) = ${cleanCode} AND active = 1 LIMIT 1`;
        const promo = pRows[0];
        if (promo && promo.type === 'deposit_pct' && (Number(promo.max_uses) === 0 || Number(promo.used_count) < Number(promo.max_uses))) {
          const ins = await sql`
            INSERT INTO promo_redemptions (user_id, code, promo_type, status, created_at)
            VALUES (${u.id}, ${cleanCode}, 'deposit_pct', 'reserved', ${nowFormatted()})
            ON CONFLICT (user_id, code) DO NOTHING
            RETURNING code
          `;
          if (ins && ins.length > 0) {
            finalBonusRub += Math.round(amt * Number(promo.value) / 100);
            usedPromos.push(cleanCode);
            promoNote = cleanCode;
            await sql`UPDATE promocodes SET used_count = used_count + 1 WHERE id = ${promo.id}`;
            await sql`UPDATE users SET used_promos = ${JSON.stringify(usedPromos)} WHERE id = ${u.id}`;
          }
        }
      }
    }

    const oid = orderId || String(Date.now()).slice(-8);
    const insertedTxRows = await sql`
      INSERT INTO transactions_log (user_id, username, type, method, amount, status, details, created_at)
      VALUES (${u.id}, ${u.username}, 'deposit', ${mStr}, ${amt}, 'pending', ${JSON.stringify({ orderId: oid, bankName: mStr, bonusRub: finalBonusRub, bonusId: bonusId || '', promo: promoNote, createdAtMs: Date.now() })}, ${nowFormatted()})
      RETURNING *
    `;
    // НЕ отправляем неоплаченную заявку в Telegram-бот, чтобы защититься от спамеров — уведомление уйдёт только после реальной оплаты
    res.json({ ok: true, txId: insertedTxRows[0] ? insertedTxRows[0].id : null, orderId: oid, message: 'Счёт на пополнение создан' });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка создания заявки' });
  }
});


async function getUserMinWithdrawRub(userId) {
  if (!sql || !userId) return 1000;
  try {
    const rows = await sql`
      SELECT COUNT(*)::int AS cnt
      FROM transactions_log
      WHERE user_id = ${Number(userId)}
        AND type = 'withdraw'
        AND status IN ('pending', 'approved')
    `;
    const doneOrPending = rows[0] ? Number(rows[0].cnt || 0) : 0;
    return doneOrPending === 0 ? 500 : 1000;
  } catch (_) {
    return 1000;
  }
}

app.post('/api/withdraw-request', requireUser, async (req, res) => {
  try {
    const { method, amount, wallet, usdAmount, bankName } = req.body || {};
    const amt = Number(amount || 0);
    const mStr = String(method || 'VTB');
    if (isTestUser(req.user) || Number(req.user.withdraw_blocked || 0) === 1) {
      return res.status(403).json({ ok: false, error: 'Вывод средств заблокирован для тестового аккаунта (is_test)' });
    }
    if (hasActiveBonusLock(req.user)) {
      return res.status(400).json({ ok: false, error: 'Пока активен бонус или не выполнен вейджер, вывод средств запрещён. Отыграйте бонус или отмените его в профиле.' });
    }
    const cleanWallet = String(wallet || '').trim();
    const isCrypto = mStr.toLowerCase().includes('крипт') || mStr.toLowerCase().includes('usdt') || mStr.toLowerCase().includes('ton') || mStr.toLowerCase().includes('bsc');
    if (!cleanWallet) return res.status(400).json({ ok: false, error: 'Укажите реквизиты для вывода' });

    let feeRate = 0.20;
    let walletFormatted = cleanWallet;

    const chosenBank = normalizeBankName(mStr, bankName);
    const isYoo = chosenBank === 'ЮMoney';

    if (isCrypto) {
      const okBsc = /^0x[a-fA-F0-9]{40}$/.test(cleanWallet);
      const okTrc = /^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(cleanWallet);
      if (!okBsc && !okTrc) {
        return res.status(400).json({ ok: false, error: 'Некорректный адрес USDT. Укажите адрес BEP-20 (0x...) или TRC-20 (T...).' });
      }
      const usdVal = Number(usdAmount || +(amt / 74.67).toFixed(2));
      if (usdVal < 5 || usdVal > 669 || amt > 50000) {
        return res.status(400).json({ ok: false, error: 'Вывод на крипту доступен от 5$ до 669$ (50 000 ₽) одним переводом' });
      }
      feeRate = 0.07;
    } else if (isYoo) {
      const digitsOnly = cleanWallet.replace(/[\s\-]/g, '');
      if (!/^\d{11,16}$/.test(digitsOnly)) {
        return res.status(400).json({ ok: false, error: 'Некорректный номер ЮMoney! Введите от 11 до 16 цифр кошелька или карты.' });
      }
      const minWdRub = await getUserMinWithdrawRub(req.user.id);
      if (amt < minWdRub || amt > 50000) {
        return res.status(400).json({ ok: false, error: `Вывод доступен от ${minWdRub.toLocaleString('ru-RU')} ₽ до 50 000 ₽ одним переводом` });
      }
      walletFormatted = `ЮMoney • ${digitsOnly}`;
    } else {
      const digitsOnly = cleanWallet.replace(/[\s\-]/g, '');
      if (!/^\d{16}$/.test(digitsOnly)) {
        return res.status(400).json({ ok: false, error: 'Некорректный номер карты! Введите ровно 16 цифр карты.' });
      }
      const minWdRub = await getUserMinWithdrawRub(req.user.id);
      if (amt < minWdRub || amt > 50000) {
        return res.status(400).json({ ok: false, error: `Вывод на карту доступен от ${minWdRub.toLocaleString('ru-RU')} ₽ до 50 000 ₽ одним переводом` });
      }
      walletFormatted = `${chosenBank} • ${digitsOnly.replace(/(\d{4})(?=\d)/g, '$1 ')}`;
    }

    const spent = await spendUserBalance(req.user.id, amt);
    if (!spent.ok) return res.status(400).json({ ok: false, error: spent.error });

    const fee = +(amt * feeRate).toFixed(2);
    const payoutAmt = +(amt - fee).toFixed(2);
    const feePctLabel = Math.round(feeRate * 100);
    const detailsWithFee = `${walletFormatted} | Списано: ${amt.toFixed(2)} ₽ | Комиссия ${feePctLabel}%: -${fee.toFixed(2)} ₽ | К выплате: ${payoutAmt.toFixed(2)} ₽`;

    const wdBankLabel = isCrypto ? 'Крипта USDT' : chosenBank;
    const wdRows = await sql`
      INSERT INTO transactions_log (user_id, username, type, method, amount, status, details, created_at)
      VALUES (${req.user.id}, ${req.user.username}, 'withdraw', ${wdBankLabel}, ${payoutAmt}, 'pending', ${detailsWithFee}, ${nowFormatted()})
      RETURNING *
    `;
    const sentWdBot = wdRows[0] ? await sendTxAlertToBot(sql, wdRows[0]) : false;
    if (!sentWdBot) {
      await notifyAdminTg(formatWithdrawTgHtml(req.user, { method: wdBankLabel, amount: payoutAmt, created_at: nowFormatted() }, { bankLabel: wdBankLabel, requestedAmt: amt, fee, feePct: feePctLabel, wallet: walletFormatted }));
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
  // Закрыта уязвимость бесплатной накрутки: Зимняя руна выдаётся только внутри /api/chest/open
  return res.status(403).json({ ok: false, error: 'Зимняя руна выдаётся только при открытии Зимнего сундука' });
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
  const sess = getAdminRoleFromReq(req);
  if (!sess) return res.status(401).json({ ok: false, error: 'Неверный ключ администратора' });
  req.adminSession = sess;
  next();
}

const adminSessions = new Map(); // token -> { role, username, expiresAt }

function getAdminRoleFromReq(req) {
  const token = String(req.headers['x-admin-token'] || req.query.token || (req.body && req.body.adminToken) || '').trim();
  if (!token) return null;
  if (ADMIN_SECRET && token === ADMIN_SECRET) return { role: 'owner', username: 'owner' };
  const sess = adminSessions.get(token);
  if (sess && Date.now() < sess.expiresAt) return sess;
  return null;
}

app.post('/api/admin/login', async (req, res) => {
  try {
    const password = String((req.body && req.body.password) || '').trim();
    const requestedRole = String((req.body && req.body.role) || 'owner').trim();
    if (!password) return res.status(400).json({ ok: false, error: 'Введите пароль' });

    let matchedRole = '';
    let matchedUser = '';

    if (ADMIN_SECRET && password === ADMIN_SECRET) {
      matchedRole = 'owner';
      matchedUser = 'owner';
    } else if (sql) {
      const rows = await sql`SELECT id, username, role, password_hash, active FROM admin_staff WHERE active = 1 LIMIT 200`;
      for (const r of rows) {
        if (verifyPassword(password, r.password_hash)) {
          matchedRole = r.role || 'support';
          matchedUser = r.username;
          break;
        }
      }
    }

    if (!matchedRole) {
      return res.status(401).json({ ok: false, error: 'Неверный пароль сотрудника' });
    }
    if (requestedRole && matchedRole !== 'owner' && requestedRole !== matchedRole) {
      return res.status(403).json({ ok: false, error: 'Этот пароль относится к другой роли' });
    }

    const token = genToken();
    adminSessions.set(token, { role: matchedRole, username: matchedUser, expiresAt: Date.now() + 24 * 3600 * 1000 });
    return res.json({ ok: true, token, role: matchedRole, username: matchedUser });
  } catch (err) {
    return res.status(500).json({ ok: false, error: 'Ошибка входа в панель' });
  }
});

app.get('/api/admin/staff', requireAdmin, async (req, res) => {
  try {
    const actor = getAdminRoleFromReq(req);
    if (!actor || actor.role !== 'owner') return res.status(403).json({ ok: false, error: 'Только для Владельца' });
    const rows = await sql`SELECT id, username, role, active, created_at FROM admin_staff ORDER BY id DESC LIMIT 100`;
    return res.json({ ok: true, staff: rows });
  } catch (err) {
    return res.status(500).json({ ok: false, error: 'Ошибка загрузки сотрудников' });
  }
});

app.post('/api/admin/staff', requireAdmin, async (req, res) => {
  try {
    const actor = getAdminRoleFromReq(req);
    if (!actor || actor.role !== 'owner') return res.status(403).json({ ok: false, error: 'Только для Владельца' });
    const username = String((req.body && req.body.username) || '').trim();
    const role = ['owner', 'admin', 'support'].includes(String(req.body && req.body.role)) ? String(req.body.role) : 'support';
    const password = String((req.body && req.body.password) || '').trim();
    if (username.length < 2 || password.length < 6) {
      return res.status(400).json({ ok: false, error: 'Логин от 2 символов, пароль от 6 символов' });
    }
    const pwHash = hashPassword(password);
    await sql`
      INSERT INTO admin_staff (username, role, password_hash, active, created_at)
      VALUES (${username}, ${role}, ${pwHash}, 1, ${nowFormatted()})
    `;
    return res.json({ ok: true });
  } catch (err) {
    return res.status(409).json({ ok: false, error: 'Сотрудник с таким логином уже существует' });
  }
});

app.post('/api/admin/staff/toggle', requireAdmin, async (req, res) => {
  try {
    const actor = getAdminRoleFromReq(req);
    if (!actor || actor.role !== 'owner') return res.status(403).json({ ok: false, error: 'Только для Владельца' });
    const id = Number((req.body && req.body.id) || 0);
    const active = Boolean(req.body && req.body.active);
    await sql`UPDATE admin_staff SET active = ${active ? 1 : 0} WHERE id = ${id}`;
    return res.json({ ok: true });
  } catch (err) {
    return res.status(500).json({ ok: false, error: 'Ошибка обновления статуса' });
  }
});

app.post('/api/admin/staff/delete', requireAdmin, async (req, res) => {
  try {
    const actor = getAdminRoleFromReq(req);
    if (!actor || actor.role !== 'owner') return res.status(403).json({ ok: false, error: 'Только для Владельца' });
    const id = Number((req.body && req.body.id) || 0);
    await sql`DELETE FROM admin_staff WHERE id = ${id}`;
    return res.json({ ok: true });
  } catch (err) {
    return res.status(500).json({ ok: false, error: 'Ошибка удаления сотрудника' });
  }
});


async function logAdminAudit(req, action, details) {
  if (!sql) return;
  try {
    const actor = (req && req.adminSession) || getAdminRoleFromReq(req) || { role: 'owner', username: 'owner' };
    await sql`
      INSERT INTO admin_audit_log (actor_role, actor_name, action, details, created_at)
      VALUES (${String(actor.role || 'owner')}, ${String(actor.username || 'owner')}, ${String(action || 'action')}, ${String(details || '').slice(0, 600)}, ${nowFormatted()})
    `;
  } catch (_) {}
}

app.get('/api/admin/overview', requireAdmin, async (req, res) => {
  try {
    if (!sql) return res.status(503).json({ ok: false, error: 'База данных Neon не настроена' });

    const [
      uRows,
      txAggRows,
      betAggRows,
      hzAggRows,
      muteRows,
      rtpRows,
      tx,
      bets,
      hzuraTx,
      bigWins,
      support,
      promos,
      tournaments,
      auditRows
    ] = await Promise.all([
      sql`SELECT * FROM users ORDER BY id DESC LIMIT 500`,
      sql`
        SELECT
          user_id,
          COALESCE(SUM(CASE WHEN type = 'deposit' AND status = 'approved' THEN amount ELSE 0 END), 0)::numeric(14,2) AS dep_sum,
          COALESCE(SUM(CASE WHEN type = 'withdraw' AND status = 'approved' THEN amount ELSE 0 END), 0)::numeric(14,2) AS wd_sum,
          COUNT(*) FILTER (WHERE type = 'deposit' AND status = 'approved')::int AS dep_cnt,
          COUNT(*) FILTER (WHERE type = 'withdraw' AND status = 'approved')::int AS wd_cnt
        FROM transactions_log
        WHERE user_id IS NOT NULL
        GROUP BY user_id
      `.catch(() => []),
      sql`
        SELECT
          user_id,
          COUNT(*)::int AS bets_cnt,
          COUNT(*) FILTER (WHERE is_win = 1)::int AS wins_cnt,
          COUNT(*) FILTER (WHERE is_win = 0)::int AS losses_cnt,
          COALESCE(SUM(bet_amount), 0)::numeric(14,2) AS bet_sum,
          COALESCE(SUM(win_amount), 0)::numeric(14,2) AS win_sum
        FROM bets_log
        WHERE user_id IS NOT NULL
        GROUP BY user_id
      `.catch(() => []),
      sql`
        SELECT
          user_id,
          COUNT(*) FILTER (WHERE operation IN ('bet', 'debit'))::int AS hz_bets_cnt,
          COUNT(*) FILTER (WHERE operation IN ('win', 'credit') AND amount_rub > 0)::int AS hz_wins_cnt,
          COALESCE(SUM(CASE WHEN operation IN ('bet', 'debit') THEN amount_rub ELSE 0 END), 0)::numeric(14,2) AS hz_bet_sum,
          COALESCE(SUM(CASE WHEN operation IN ('win', 'credit') THEN amount_rub ELSE 0 END), 0)::numeric(14,2) AS hz_win_sum
        FROM hzura_transactions
        WHERE status != 'rolled_back'
        GROUP BY user_id
      `.catch(() => []),
      sql`SELECT key, value FROM app_settings WHERE key LIKE 'mute_user_%'`.catch(() => []),
      sql`SELECT value FROM app_settings WHERE key = 'slot_grimoire_rtp' LIMIT 1`.catch(() => []),
      sql`SELECT * FROM transactions_log ORDER BY id DESC LIMIT 250`,
      sql`SELECT * FROM bets_log ORDER BY id DESC LIMIT 250`,
      sql`SELECT * FROM hzura_transactions ORDER BY created_at DESC LIMIT 200`.catch(() => []),
      sql`SELECT * FROM big_wins ORDER BY id DESC LIMIT 60`,
      sql`SELECT * FROM support_messages ORDER BY id DESC LIMIT 200`,
      sql`SELECT * FROM promocodes ORDER BY id DESC LIMIT 100`,
      sql`SELECT * FROM tournaments ORDER BY id DESC LIMIT 50`,
      sql`SELECT * FROM admin_audit_log ORDER BY id DESC LIMIT 150`.catch(() => [])
    ]);

    const txMap = new Map(txAggRows.map(r => [Number(r.user_id), r]));
    const betMap = new Map(betAggRows.map(r => [Number(r.user_id), r]));
    const hzMap = new Map(hzAggRows.map(r => [Number(r.user_id), r]));
    const muteMap = new Map();
    const nowMs = Date.now();
    for (const m of muteRows) {
      const uid = Number(String(m.key || '').replace('mute_user_', ''));
      const until = Number(m.value || 0);
      if (uid && until > nowMs) muteMap.set(uid, until);
    }

    let realSum = 0, bonusSum = 0, testSum = 0;
    let totalDepositedAll = 0, totalWithdrawnAll = 0, totalBetAll = 0, totalWonAll = 0, testUsersCount = 0;

    const users = uRows.map(u => {
      const base = formatUserPayload(u, false);
      const t = txMap.get(Number(u.id)) || {};
      const b = betMap.get(Number(u.id)) || {};
      const h = hzMap.get(Number(u.id)) || {};
      const totalDeposited = +(Number(t.dep_sum || 0)).toFixed(2);
      const totalWithdrawn = +(Number(t.wd_sum || 0)).toFixed(2);
      const betsCount = Number(b.bets_cnt || 0) + Number(h.hz_bets_cnt || 0);
      const winsCount = Number(b.wins_cnt || 0) + Number(h.hz_wins_cnt || 0);
      const lossesCount = Number(b.losses_cnt || 0);
      const totalBetSum = +(Number(b.bet_sum || 0) + Number(h.hz_bet_sum || 0)).toFixed(2);
      const totalWinSum = +(Number(b.win_sum || 0) + Number(h.hz_win_sum || 0)).toFixed(2);
      const netProfit = +(totalWinSum - totalBetSum).toFixed(2);
      const muteUntil = muteMap.get(Number(u.id)) || 0;

      if (base.isTest) {
        testUsersCount++;
        testSum += base.testBalance;
      } else {
        realSum += base.realBalance;
        bonusSum += base.bonusBalance;
        totalDepositedAll += totalDeposited;
        totalWithdrawnAll += totalWithdrawn;
        totalBetAll += totalBetSum;
        totalWonAll += totalWinSum;
      }

      return Object.assign({}, base, {
        totalDeposited,
        totalWithdrawn,
        depCount: Number(t.dep_cnt || 0),
        wdCount: Number(t.wd_cnt || 0),
        betsCount,
        winsCount,
        lossesCount,
        totalBetSum,
        totalWinSum,
        netProfit,
        muteUntil,
        isMuted: muteUntil > nowMs
      });
    });

    const pendingDeposits = tx.filter(x => x.type === 'deposit' && x.status === 'pending').length;
    const pendingWithdrawals = tx.filter(x => x.type === 'withdraw' && x.status === 'pending').length;
    const cashboxBalance = await getCashboxBalance();
    const slotRtp = rtpRows[0] ? Number(rtpRows[0].value || 92) : 92;

    res.json({
      ok: true,
      cashboxBalance,
      onlineCount: pruneOnline(),
      realOnlineCount: onlineSessions.size,
      slotRtp,
      alwaysWinUserId: typeof alwaysWinUserId !== 'undefined' ? alwaysWinUserId : 0,
      forcedGameModes: typeof forcedGameModes !== 'undefined' ? forcedGameModes : {},
      crashState: {
        roundId: GLOBAL_CRASH.roundId,
        phase: GLOBAL_CRASH.phase,
        mult: GLOBAL_CRASH.mult,
        crashPoint: GLOBAL_CRASH.crashPoint,
        betsCount: GLOBAL_CRASH.bets ? GLOBAL_CRASH.bets.length : 0,
        forcedCrashTargetMult
      },
      summary: {
        totalUsers: users.length,
        testUsersCount,
        realSum: +realSum.toFixed(2),
        bonusSum: +bonusSum.toFixed(2),
        testSum: +testSum.toFixed(2),
        totalDepositedAll: +totalDepositedAll.toFixed(2),
        totalWithdrawnAll: +totalWithdrawnAll.toFixed(2),
        totalBetAll: +totalBetAll.toFixed(2),
        totalWonAll: +totalWonAll.toFixed(2),
        houseGgr: +(totalBetAll - totalWonAll).toFixed(2),
        pendingDeposits,
        pendingWithdrawals,
        pendingCount: pendingDeposits + pendingWithdrawals
      },
      users,
      transactions: tx,
      bets,
      hzuraTransactions: hzuraTx,
      bigWins,
      support,
      promos,
      tournaments,
      audit: auditRows
    });
  } catch (err) {
    console.error('[/api/admin/overview]', err);
    res.status(500).json({ ok: false, error: 'Ошибка загрузки админки' });
  }
});

app.get('/api/admin/player/:id', requireAdmin, async (req, res) => {
  try {
    if (!sql) return res.status(503).json({ ok: false, error: 'База данных Neon не настроена' });
    const uid = Number(req.params.id || 0);
    if (!uid) return res.status(400).json({ ok: false, error: 'Неверный ID игрока' });

    const uRows = await sql`SELECT * FROM users WHERE id = ${uid} LIMIT 1`;
    const u = uRows[0];
    if (!u) return res.status(404).json({ ok: false, error: 'Игрок не найден' });

    const [txs, bets, hzRows, msgs, muteRows, notifRows] = await Promise.all([
      sql`SELECT * FROM transactions_log WHERE user_id = ${uid} ORDER BY id DESC LIMIT 200`,
      sql`SELECT * FROM bets_log WHERE user_id = ${uid} ORDER BY id DESC LIMIT 300`,
      sql`SELECT * FROM hzura_transactions WHERE user_id = ${uid} ORDER BY created_at DESC LIMIT 300`.catch(() => []),
      sql`SELECT * FROM support_messages WHERE user_id = ${uid} ORDER BY id ASC LIMIT 200`,
      sql`SELECT value FROM app_settings WHERE key = ${'mute_user_' + uid} LIMIT 1`.catch(() => []),
      sql`SELECT * FROM user_notifications WHERE user_id = ${uid} ORDER BY id DESC LIMIT 50`.catch(() => [])
    ]);

    const history = [];
    for (const b of bets) {
      const betAmt = Number(b.bet_amount || 0);
      const winAmt = Number(b.win_amount || 0);
      history.push({
        id: 'bet_' + b.id,
        source: 'ONEX',
        game: String(b.game_name || 'Игра'),
        operation: Number(b.is_win || 0) === 1 ? 'win' : 'loss',
        betAmount: +betAmt.toFixed(2),
        winAmount: +winAmt.toFixed(2),
        delta: +(winAmt - betAmt).toFixed(2),
        coeff: Number(b.coeff || 0),
        isWin: Number(b.is_win || 0) === 1,
        status: Number(b.is_win || 0) === 1 ? 'Выигрыш' : 'Проигрыш',
        createdAt: String(b.created_at || '')
      });
    }
    for (const h of hzRows) {
      const op = String(h.operation || '').toLowerCase();
      const amt = Number(h.amount_rub || 0);
      const isCredit = op === 'win' || op === 'credit' || op === 'rollback' || op === 'refund';
      history.push({
        id: 'hz_' + h.tx_id,
        source: 'SLOTS/LIVE',
        game: 'Слот / Live (' + op.toUpperCase() + ')',
        operation: op,
        betAmount: isCredit ? 0 : +amt.toFixed(2),
        winAmount: isCredit ? +amt.toFixed(2) : 0,
        delta: isCredit ? +amt.toFixed(2) : -(+amt.toFixed(2)),
        coeff: 0,
        isWin: isCredit && amt > 0,
        status: String(h.status || 'applied'),
        balanceAfter: String(h.balance_after || ''),
        createdAt: String(h.created_at || '')
      });
    }
    history.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));

    const totalDeposited = txs.filter(t => t.type === 'deposit' && t.status === 'approved').reduce((acc, t) => acc + Number(t.amount || 0), 0);
    const totalWithdrawn = txs.filter(t => t.type === 'withdraw' && t.status === 'approved').reduce((acc, t) => acc + Number(t.amount || 0), 0);
    const totalBetSum = history.reduce((acc, x) => acc + Number(x.betAmount || 0), 0);
    const totalWinSum = history.reduce((acc, x) => acc + Number(x.winAmount || 0), 0);
    const winsCount = history.filter(x => x.isWin).length;
    const lossesCount = history.filter(x => !x.isWin && x.betAmount > 0).length;
    const muteUntil = muteRows[0] ? Number(muteRows[0].value || 0) : 0;

    res.json({
      ok: true,
      player: Object.assign({}, formatUserPayload(u, false), {
        muteUntil,
        isMuted: muteUntil > Date.now()
      }),
      stats: {
        totalDeposited: +totalDeposited.toFixed(2),
        totalWithdrawn: +totalWithdrawn.toFixed(2),
        totalBetSum: +totalBetSum.toFixed(2),
        totalWinSum: +totalWinSum.toFixed(2),
        netProfit: +(totalWinSum - totalBetSum).toFixed(2),
        winsCount,
        lossesCount,
        historyCount: history.length
      },
      history: history.slice(0, 400),
      transactions: txs,
      supportMessages: msgs,
      notifications: notifRows
    });
  } catch (err) {
    console.error('[/api/admin/player/:id]', err);
    res.status(500).json({ ok: false, error: 'Ошибка загрузки карточки игрока' });
  }
});

app.post('/api/admin/player-update', requireAdmin, async (req, res) => {
  try {
    if (!sql) return res.status(503).json({ ok: false, error: 'База данных Neon не настроена' });
    const b = req.body || {};
    const uid = Number(b.userId || 0);
    if (!uid) return res.status(400).json({ ok: false, error: 'Не указан ID игрока' });
    const rows = await sql`SELECT * FROM users WHERE id = ${uid} LIMIT 1`;
    const u = rows[0];
    if (!u) return res.status(404).json({ ok: false, error: 'Игрок не найден' });

    const nextReal = b.setReal !== undefined && b.setReal !== '' ? Math.max(0, +Number(b.setReal).toFixed(2)) : Number(u.real_balance || 0);
    const nextBonus = b.setBonus !== undefined && b.setBonus !== '' ? Math.max(0, +Number(b.setBonus).toFixed(2)) : Number(u.bonus_balance || 0);
    const nextTest = b.setTest !== undefined && b.setTest !== '' ? Math.max(0, +Number(b.setTest).toFixed(2)) : Number(u.test_balance || 0);
    const nextWagerReq = b.setWagerRequired !== undefined && b.setWagerRequired !== '' ? Math.max(0, +Number(b.setWagerRequired).toFixed(2)) : Number(u.wager_required || 0);
    const nextSpins = b.setSpins !== undefined && b.setSpins !== '' ? Math.max(0, parseInt(b.setSpins, 10)) : Number(u.spins || 0);
    const nextBanned = b.isBanned !== undefined ? (b.isBanned ? 1 : 0) : Number(u.is_banned || 0);
    const nextIsTest = b.isTest !== undefined ? (b.isTest ? 1 : 0) : Number(u.is_test || 0);
    const nextWdBlocked = b.withdrawBlocked !== undefined ? (b.withdrawBlocked ? 1 : 0) : Number(u.withdraw_blocked || 0);
    const nextSlotMode = b.slotMode ? String(b.slotMode) : String(u.slot_mode || 'live');
    const nextNote = b.testNote !== undefined ? String(b.testNote) : String(u.test_note || '');

    const upd = await sql`
      UPDATE users
      SET real_balance = ${nextReal},
          bonus_balance = ${nextBonus},
          test_balance = ${nextTest},
          wager_required = ${nextWagerReq},
          spins = ${nextSpins},
          is_banned = ${nextBanned},
          is_test = ${nextIsTest},
          withdraw_blocked = ${nextWdBlocked},
          slot_mode = ${nextSlotMode},
          test_note = ${nextNote}
      WHERE id = ${uid}
      RETURNING *
    `;
    await logAdminAudit(req, 'player_update', `ID ${uid} (${u.username}): real=${nextReal}, bonus=${nextBonus}, test=${nextTest}, ban=${nextBanned}, is_test=${nextIsTest}`);
    res.json({ ok: true, user: formatUserPayload(upd[0], false) });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка обновления игрока' });
  }
});

app.get('/api/admin/audit', requireAdmin, async (req, res) => {
  try {
    if (!sql) return res.status(503).json({ ok: false, error: 'База данных Neon не настроена' });
    const rows = await sql`SELECT * FROM admin_audit_log ORDER BY id DESC LIMIT 200`;
    res.json({ ok: true, audit: rows });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка загрузки аудита' });
  }
});

app.post('/api/admin/cashbox-set', requireAdmin, async (req, res) => {
  try {
    const val = Math.max(0, +Number((req.body && req.body.value) || 0).toFixed(2));
    if (sql) {
      await sql`
        INSERT INTO app_settings (key, value) VALUES ('cashbox_balance', ${String(val)})
        ON CONFLICT (key) DO UPDATE SET value = ${String(val)}
      `;
    }
    await logAdminAudit(req, 'cashbox_set', `Установлена касса: ${val} ₽`);
    res.json({ ok: true, cashboxBalance: val });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка установки кассы' });
  }
});

app.post('/api/admin/balance', requireAdmin, async (req, res) => {
  try {
    const { userId, realDelta, bonusDelta, spinsDelta, keysDelta, winterDelta, partnerPct } = req.body || {};
    const rows = await sql`SELECT * FROM users WHERE id = ${Number(userId)} LIMIT 1`;
    const u = rows[0];
    if (!u) return res.status(404).json({ ok: false, error: 'Игрок не найден' });
    const nextReal = Math.max(0, +(Number(u.real_balance) + Number(realDelta || 0)).toFixed(2));
    const nextBonus = Math.max(0, +(Number(u.bonus_balance) + Number(bonusDelta || 0)).toFixed(2));
    const nextSpins = Math.max(0, Number(u.spins || 0) + parseInt(spinsDelta || 0, 10));
    const nextKeys = Math.max(0, Number(u.purchased_chest_keys || 0) + parseInt(keysDelta || 0, 10));
    const nextWinter = Math.max(0, Number(u.rune_winter || 0) + parseInt(winterDelta || 0, 10));
    const nextPartnerPct = (partnerPct !== undefined && partnerPct !== '') ? Math.max(0, Math.min(60, Number(partnerPct))) : Number(u.partner_pct || 0);
    const nextPartnerCode = (req.body && req.body.partnerCode !== undefined) ? String(req.body.partnerCode || '').trim().toUpperCase() : String(u.partner_code || '');
    const nextPartnerTier = (req.body && req.body.partnerTier !== undefined && req.body.partnerTier !== '') ? String(req.body.partnerTier).trim() : String(u.partner_tier || 'Новичок');
    const updatedRows = await sql`
      UPDATE users
      SET real_balance = ${nextReal},
          bonus_balance = ${nextBonus},
          spins = ${nextSpins},
          purchased_chest_keys = ${nextKeys},
          rune_winter = ${nextWinter},
          partner_pct = ${nextPartnerPct},
          partner_code = ${nextPartnerCode},
          partner_tier = ${nextPartnerTier}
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
          if (bonusIdFromDet === 'welcome100') {
            bonusRub = Math.min(bonusRub, 3000);
            if (Number(tx.amount) >= 150) offerSpins += 1;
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
              wager_required = wager_required + ${+(totalBonusRub * 10).toFixed(2)},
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
        const depQualifiesRef = isUsdTx ? (Number(tx.amount) >= 2) : (Number(tx.amount) >= 100);
        if (uUpd[0] && uUpd[0].referred_by && depQualifiesRef && Number(uUpd[0].referred_by) !== Number(tx.user_id)) {
          const refAbuse = await isReferralAbuseOnDeposit(sql, uUpd[0].referred_by, uUpd[0]);
          const refRows = refAbuse ? [] : await sql`SELECT id, partner_pct, referrals_count FROM users WHERE id = ${Number(uUpd[0].referred_by)} LIMIT 1`;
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
        await releaseDepositBonusAndPromo(sql, tx);
        await pushUserNotification(Number(tx.user_id), 'Пополнение отклонено', `Заявка #${tx.id} на ${Number(tx.amount).toFixed(2)} отклонена. Если был выбран бонус или промокод — он возвращён.`);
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
  if (!ADMIN_SECRET || token !== ADMIN_SECRET || !uid) return res.status(403).send('Нет доступа');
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

app.get('/api/admin/testers', requireAdmin, async (req, res) => {
  try {
    if (!sql) return res.status(503).json({ ok: false, error: 'DB not configured' });
    const rows = await sql`
      SELECT id, username, real_balance, bonus_balance, test_balance, is_test, withdraw_blocked, slot_mode, test_note
      FROM users WHERE COALESCE(is_test, 0) = 1 ORDER BY id DESC LIMIT 200
    `;
    return res.json({ ok: true, testers: rows });
  } catch (err) {
    return res.status(500).json({ ok: false, error: 'Ошибка загрузки тестеров' });
  }
});

app.post('/api/admin/testers', requireAdmin, async (req, res) => {
  try {
    if (!sql) return res.status(503).json({ ok: false, error: 'DB not configured' });
    const { action, player } = req.body || {};
    if (!player) return res.status(400).json({ ok: false, error: 'Missing player' });

    const isTest = action === 'disable' ? false : Boolean(player.is_test !== false);
    const slotMode = isTest ? String(player.slot_mode || 'demo') : 'live';
    const withdrawBlocked = isTest ? 1 : 0;
    const note = String(player.note || '').trim();
    const bal = Math.max(0, Number(player.balance || 0));

    let targetUser = null;
    const rawId = String(player.id || '').trim();
    const numericId = parseInt(rawId.replace(/^TEST-/i, ''), 10);

    if (rawId && !rawId.startsWith('TEST-') && Number.isFinite(numericId) && numericId > 0) {
      const found = await sql`SELECT * FROM users WHERE id = ${numericId} LIMIT 1`;
      targetUser = found[0] || null;
    }
    if (!targetUser && player.nick) {
      const foundByNick = await sql`SELECT * FROM users WHERE LOWER(username) = LOWER(${String(player.nick).trim()}) LIMIT 1`;
      targetUser = foundByNick[0] || null;
    }

    if (targetUser) {
      const nextTestBal = action === 'reset'
        ? 0
        : (isTest ? (bal > 0 ? bal : Math.max(Number(targetUser.test_balance || 0), 5000)) : 0);
      const upd = await sql`
        UPDATE users
        SET is_test = ${isTest ? 1 : 0},
            withdraw_blocked = ${withdrawBlocked},
            slot_mode = ${slotMode},
            test_note = ${note},
            test_balance = ${nextTestBal}
        WHERE id = ${targetUser.id} RETURNING *
      `;
      await pushUserNotification(
        targetUser.id,
        isTest ? 'Выдан статус тестера' : 'Статус тестера снят',
        isTest ? `Выдан тест-баланс ${nextTestBal.toFixed(2)} ₽ для слотов. Вывод заблокирован, ставки в оборот кассы не идут.` : 'Аккаунт возвращён в обычный режим.'
      ).catch(() => {});
      return res.json({ ok: true, action: action || 'update', user: formatUserPayload(upd[0], false) });
    }

    if (action === 'create') {
      const baseNick = String(player.nick || ('tester_' + Date.now())).trim();
      const uniqueNick = baseNick.includes('@') ? baseNick : `${baseNick}_${Math.floor(100 + Math.random() * 900)}@test.local`;
      const tempPassword = crypto.randomBytes(6).toString('hex');
      const created = await sql`
        INSERT INTO users (username, password_hash, real_balance, test_balance, is_test, withdraw_blocked, slot_mode, test_note, created_at)
        VALUES (${uniqueNick}, ${hashPassword(tempPassword)}, 0, ${bal}, 1, 1, ${slotMode}, ${note}, ${nowFormatted()})
        RETURNING *
      `;
      return res.json({
        ok: true,
        action: 'create',
        credentials: { email: uniqueNick, password: tempPassword },
        user: formatUserPayload(created[0], false)
      });
    }

    return res.status(404).json({ ok: false, error: 'Игрок не найден в БД' });
  } catch (err) {
    return res.status(500).json({ ok: false, error: 'Ошибка синхронизации тестера' });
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

const CRASH_RTP = 0.93; // Расчётный долгосрочный RTP 82% (~18% стабильный плюс кассе)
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
  const instantCrashProb = recentLowStreak >= 2 ? 0.0 : 0.04;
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

    if (amt < 1 || amt > 10000) return res.status(400).json({ ok: false, error: 'Ставка в Краше от 1 ₽ до 10 000 ₽' });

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
    const now = Date.now();
    const b = GLOBAL_CRASH.bets.get(req.user.id);
    if (!b || b.cashedOut) {
      return res.status(400).json({ ok: false, error: 'Нет активной ставки для забора' });
    }

    // Строго серверный расчёт: кэшаут возможен только пока дракон реально в полёте и до точки краша
    if (GLOBAL_CRASH.phase !== 'flying') {
      return res.status(400).json({ ok: false, error: 'Дракон не в полёте' });
    }
    const flySec = Math.max(0, (now - GLOBAL_CRASH.phaseStartMs) / 1000);
    const exactMult = Math.min(99.99, +(Math.pow(Math.E, CRASH_EXP_RATE * flySec)).toFixed(2));
    if (exactMult >= GLOBAL_CRASH.crashPoint) {
      return res.status(400).json({ ok: false, error: 'Раунд уже завершён' });
    }
    const coeff = Math.max(1.01, exactMult);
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
    const rtpVal = await getSlotRtpSetting();
    const cashboxBalance = await getCashboxBalance();
    res.json({ ok: true, rtp: rtpVal, отдача: rtpVal, cashboxBalance, maxWinMult: 100 });
  } catch (err) {
    res.json({ ok: true, rtp: 92, отдача: 92, cashboxBalance: 1000, maxWinMult: 100 });
  }
});

app.post('/api/admin/slot-rtp', requireAdmin, async (req, res) => {
  try {
    const rtp = Number((req.body && (req.body.rtp ?? req.body.отдача)) || 92);
    if (!ALLOWED_SLOT_RTPS.includes(rtp)) {
      return res.status(400).json({ ok: false, error: 'Доступны только RTP: 88, 92 или 96' });
    }
    if (sql) {
      await sql`
        INSERT INTO app_settings (key, value) VALUES ('slot_grimoire_rtp', ${String(rtp)})
        ON CONFLICT (key) DO UPDATE SET value = ${String(rtp)}
      `;
    }
    res.json({ ok: true, rtp });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка сохранения RTP слота' });
  }
});

app.post('/api/admin/promos/delete', requireAdmin, async (req, res) => {
  try {
    const id = Number((req.body && req.body.id) || 0);
    if (!id) return res.status(400).json({ ok: false, error: 'Не указан id промокода' });
    await sql`DELETE FROM promocodes WHERE id = ${id}`;
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка удаления промокода' });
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
const GRIMOIRE_MAX_MULT = 100;
const activeGrimoireSpins = new Map(); // userId -> { betAmount, createdAt }

app.post('/api/grimoire/bet', requireUser, async (req, res) => {
  try {
    const amt = +Number((req.body && req.body.amount) || 0).toFixed(2);
    if (!Number.isFinite(amt) || amt < 1 || amt > 100000) {
      return res.status(400).json({ ok: false, error: 'Ставка от 1 ₽ до 100 000 ₽' });
    }
    const spent = await spendUserBalance(req.user.id, amt);
    if (!spent.ok) return res.status(400).json({ ok: false, error: spent.error });

    activeGrimoireSpins.set(req.user.id, { betAmount: amt, createdAt: Date.now() });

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
    // Защита от накрутки: зачислить выигрыш можно ТОЛЬКО по реально списанной ставке из /api/grimoire/bet (1 settle = 1 bet)
    const activeSpin = activeGrimoireSpins.get(req.user.id);
    if (!activeSpin) {
      return res.status(400).json({ ok: false, error: 'Нет активной ставки для расчёта выигрыша' });
    }
    // Атомарно закрываем ставку до начисления (защита от повторной отправки запроса)
    activeGrimoireSpins.delete(req.user.id);

    const betAmt = activeSpin.betAmount;
    const rawWin = Number((req.body && req.body.winAmount) || 0);
    let winAmt = Number.isFinite(rawWin) && rawWin > 0 ? +rawWin.toFixed(2) : 0;
    const maxByBet = +(betAmt * GRIMOIRE_MAX_MULT).toFixed(2);
    winAmt = Math.min(GRIMOIRE_MAX_WIN_RUB, maxByBet, winAmt);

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

    let winAmt = Math.min(MINI_MAX_WIN_RUB, +(amt * mult * (93 / 95)).toFixed(2));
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
    const won = userAlwaysWinCoin ? true : (canWin && (Math.random() < 0.4896));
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

    let winAmt = Math.min(MINI_MAX_WIN_RUB, +(amt * mult * (93 / 95)).toFixed(2));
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


// ===== ONEX TIME LIVE ENGINE (SHARED SSE + UNIFIED NEON BALANCE + ADMIN CONTROL + HARDENED) =====
const ONEX_TIME_MAX_WIN_RUB = 5000;
const ONEX_TIME_WHEEL_ORDER = [
  'eclipse',  'x1', 'x2', 'x1', 'x5', 'x1', 'x2', 'grimoire', 'x1', 'x2', 'x5', 'x1',
  'altar',    'x2', 'x10','x1', 'eclipse', 'x1', 'x2', 'x1', 'x5', 'x10', 'x2', 'x1',
  'altar',    'x1', 'x2', 'x10','x5', 'x1', 'x2', 'x1', 'eclipse', 'x1', 'x5', 'x10',
  'altar',    'x1', 'x5', 'x2', 'x1', 'grimoire', 'x2', 'x1', 'x5', 'x1', 'x10', 'x2', 'x1'
];
const ONEX_TIME_ZONES = ['x1', 'x2', 'x5', 'x10', 'altar', 'grimoire', 'eclipse'];
const ONEX_TIME_BASE_PAYOUTS = { x1: 2, x2: 3, x5: 6, x10: 11, altar: 10, grimoire: 16, eclipse: 25 };
const ONEX_TIME_TOP_MULTS = [2, 3, 5, 7, 10, 15, 20, 25, 50];
const ONEX_TIME_BET_SEC = 15;
const ONEX_TIME_BET_CUTOFF_MS = 500;
const ONEX_TIME_SPIN_MS = 9500;
const ONEX_TIME_RESULT_MS = 4200;
const ONEX_TIME_MAX_SSE_PER_USER = 3;

const onexTimeSseClients = new Set();
const onexTimeUserLocks = new Map();
const onexTimeRateLimit = new Map();

const onexTimeAdminOverride = {
  forcedIndex: null,
  forcedZone: null,
  forcedTopZone: null,
  forcedTopMult: null,
  setBy: null,
  setAt: null
};

const ONEX_TIME_LIVE = {
  roundId: 1,
  phase: 'betting',
  betDurationSec: ONEX_TIME_BET_SEC,
  betEndsAt: Date.now() + ONEX_TIME_BET_SEC * 1000,
  spinEndsAt: 0,
  targetIndex: 0,
  landedZone: 'x1',
  topSlotZone: 'x1',
  topSlotMult: 1,
  betsByUser: new Map(),
  lastWinsByUser: new Map(),
  history: [
    { id: 'x1', mult: 1 }, { id: 'x2', mult: 1 }, { id: 'x5', mult: 1 },
    { id: 'altar', mult: 1 }, { id: 'x10', mult: 1 }, { id: 'grimoire', mult: 1 },
    { id: 'eclipse', mult: 1 }
  ]
};

function onexEmptyBets() {
  return { x1: 0, x2: 0, x5: 0, x10: 0, altar: 0, grimoire: 0, eclipse: 0 };
}

function withOnexUserLock(uid, fn) {
  const key = String(uid);
  const prev = onexTimeUserLocks.get(key) || Promise.resolve();
  const next = prev.catch(() => {}).then(fn);
  onexTimeUserLocks.set(key, next.finally(() => {
    if (onexTimeUserLocks.get(key) === next) onexTimeUserLocks.delete(key);
  }));
  return next;
}

function verifyOnexSameOrigin(req) {
  const origin = req.headers.origin;
  const host = req.headers.host;
  if (!origin || !host) return true;
  try { return new URL(origin).host === host; } catch (_) { return false; }
}

function buildOnexTimeState(userId, balance) {
  const uid = userId ? String(userId) : '';
  return {
    roundId: ONEX_TIME_LIVE.roundId,
    phase: ONEX_TIME_LIVE.phase,
    betDurationSec: ONEX_TIME_LIVE.betDurationSec,
    betEndsAt: ONEX_TIME_LIVE.betEndsAt,
    spinEndsAt: ONEX_TIME_LIVE.spinEndsAt,
    targetIndex: ONEX_TIME_LIVE.phase === 'betting' ? 0 : ONEX_TIME_LIVE.targetIndex,
    landedZone: ONEX_TIME_LIVE.phase === 'betting' ? null : ONEX_TIME_LIVE.landedZone,
    topSlotZone: ONEX_TIME_LIVE.phase === 'betting' ? null : ONEX_TIME_LIVE.topSlotZone,
    topSlotMult: ONEX_TIME_LIVE.phase === 'betting' ? 1 : ONEX_TIME_LIVE.topSlotMult,
    myBets: uid && ONEX_TIME_LIVE.betsByUser.has(uid) ? ONEX_TIME_LIVE.betsByUser.get(uid) : onexEmptyBets(),
    myWin: uid && ONEX_TIME_LIVE.lastWinsByUser.has(uid) ? ONEX_TIME_LIVE.lastWinsByUser.get(uid) : 0,
    history: ONEX_TIME_LIVE.history,
    balance: typeof balance === 'number' ? balance : undefined
  };
}

function broadcastOnexTimeState() {
  for (const client of onexTimeSseClients) {
    try {
      const payload = JSON.stringify({ ok: true, state: buildOnexTimeState(client.userId, client.lastBalance) });
      client.res.write(`data: ${payload}\n\n`);
    } catch (_) {
      onexTimeSseClients.delete(client);
    }
  }
}

async function pickOnexTimeOutcome() {
  let targetIndex = crypto.randomInt(0, ONEX_TIME_WHEEL_ORDER.length);
  let topSlotZone = ONEX_TIME_ZONES[crypto.randomInt(0, ONEX_TIME_ZONES.length)];
  const hitRoll = crypto.randomInt(0, 100) < 58;
  let topSlotMult = hitRoll ? ONEX_TIME_TOP_MULTS[crypto.randomInt(0, ONEX_TIME_TOP_MULTS.length)] : 1;

  const hasManualOverride =
    (Number.isInteger(onexTimeAdminOverride.forcedIndex) && onexTimeAdminOverride.forcedIndex >= 0 && onexTimeAdminOverride.forcedIndex < ONEX_TIME_WHEEL_ORDER.length) ||
    (onexTimeAdminOverride.forcedZone && ONEX_TIME_ZONES.includes(onexTimeAdminOverride.forcedZone)) ||
    (onexTimeAdminOverride.forcedTopZone && ONEX_TIME_ZONES.includes(onexTimeAdminOverride.forcedTopZone)) ||
    (Number.isInteger(onexTimeAdminOverride.forcedTopMult) && onexTimeAdminOverride.forcedTopMult >= 1 && onexTimeAdminOverride.forcedTopMult <= 50);

  if (Number.isInteger(onexTimeAdminOverride.forcedIndex) && onexTimeAdminOverride.forcedIndex >= 0 && onexTimeAdminOverride.forcedIndex < ONEX_TIME_WHEEL_ORDER.length) {
    targetIndex = onexTimeAdminOverride.forcedIndex;
  } else if (onexTimeAdminOverride.forcedZone && ONEX_TIME_ZONES.includes(onexTimeAdminOverride.forcedZone)) {
    const matches = [];
    for (let i = 0; i < ONEX_TIME_WHEEL_ORDER.length; i++) {
      if (ONEX_TIME_WHEEL_ORDER[i] === onexTimeAdminOverride.forcedZone) matches.push(i);
    }
    if (matches.length > 0) targetIndex = matches[crypto.randomInt(0, matches.length)];
  }
  if (onexTimeAdminOverride.forcedTopZone && ONEX_TIME_ZONES.includes(onexTimeAdminOverride.forcedTopZone)) {
    topSlotZone = onexTimeAdminOverride.forcedTopZone;
  }
  if (Number.isInteger(onexTimeAdminOverride.forcedTopMult) && onexTimeAdminOverride.forcedTopMult >= 1 && onexTimeAdminOverride.forcedTopMult <= 50) {
    topSlotMult = onexTimeAdminOverride.forcedTopMult;
  }

  onexTimeAdminOverride.forcedIndex = null;
  onexTimeAdminOverride.forcedZone = null;
  onexTimeAdminOverride.forcedTopZone = null;
  onexTimeAdminOverride.forcedTopMult = null;
  onexTimeAdminOverride.setBy = null;
  onexTimeAdminOverride.setAt = null;

  if (!hasManualOverride && sql) {
    const cashbox = await getCashboxBalance();
    const maxPayable = Math.max(0, +(cashbox - CASHBOX_MIN_LIMIT).toFixed(2));
    const landedZone = ONEX_TIME_WHEEL_ORDER[targetIndex];
    const mult = (landedZone === topSlotZone && topSlotMult > 1) ? topSlotMult : 1;
    let exposure = 0;
    for (const bets of ONEX_TIME_LIVE.betsByUser.values()) {
      exposure += Math.min(ONEX_TIME_MAX_WIN_RUB, Number(bets[landedZone] || 0) * ONEX_TIME_BASE_PAYOUTS[landedZone] * mult);
    }
    if (exposure > maxPayable) {
      const safeIdxs = [];
      for (let i = 0; i < ONEX_TIME_WHEEL_ORDER.length; i++) {
        const z = ONEX_TIME_WHEEL_ORDER[i];
        let exp = 0;
        for (const bets of ONEX_TIME_LIVE.betsByUser.values()) {
          exp += Math.min(ONEX_TIME_MAX_WIN_RUB, Number(bets[z] || 0) * ONEX_TIME_BASE_PAYOUTS[z]);
        }
        if (exp <= maxPayable) safeIdxs.push(i);
      }
      if (safeIdxs.length > 0) {
        targetIndex = safeIdxs[crypto.randomInt(0, safeIdxs.length)];
        topSlotMult = 1;
      }
    }
  }

  return { targetIndex, landedZone: ONEX_TIME_WHEEL_ORDER[targetIndex], topSlotZone, topSlotMult };
}

async function settleOnexTimeRound() {
  ONEX_TIME_LIVE.lastWinsByUser.clear();
  const landed = ONEX_TIME_LIVE.landedZone;
  const appliedMult = (landed === ONEX_TIME_LIVE.topSlotZone && ONEX_TIME_LIVE.topSlotMult > 1) ? ONEX_TIME_LIVE.topSlotMult : 1;
  const coeff = ONEX_TIME_BASE_PAYOUTS[landed] * appliedMult;

  ONEX_TIME_LIVE.history.unshift({ id: landed, mult: appliedMult });
  if (ONEX_TIME_LIVE.history.length > 18) ONEX_TIME_LIVE.history.length = 18;

  for (const [uidStr, bets] of ONEX_TIME_LIVE.betsByUser.entries()) {
    const uid = Number(uidStr);
    const stake = Number(bets[landed] || 0);
    if (stake <= 0) {
      ONEX_TIME_LIVE.lastWinsByUser.set(uidStr, 0);
      if (sql) {
        await sql`
          INSERT INTO bets_log (user_id, username, game_name, bet_amount, coeff, win_amount, is_win, meta, created_at)
          VALUES (${uid}, ${'Player#' + uid}, 'ONEX TIME', ${Object.values(bets).reduce((a, b) => a + Number(b || 0), 0)}, 0, 0, 0, ${JSON.stringify({ segment: landed, topBoost: appliedMult })}, ${nowFormatted()})
        `.catch(() => {});
      }
      continue;
    }
    const winAmt = Math.min(ONEX_TIME_MAX_WIN_RUB, +(stake * coeff).toFixed(2));
    ONEX_TIME_LIVE.lastWinsByUser.set(uidStr, winAmt);

    if (sql) {
      await adjustCashbox(-winAmt).catch(() => {});
      const upd = await sql`
        UPDATE users
        SET real_balance = real_balance + ${winAmt},
            total_won = total_won + ${winAmt}
        WHERE id = ${uid}
        RETURNING real_balance, bonus_balance, username
      `.catch(() => []);
      const uname = (upd[0] && upd[0].username) || ('Player#' + uid);
      await sql`
        INSERT INTO bets_log (user_id, username, game_name, bet_amount, coeff, win_amount, is_win, meta, created_at)
        VALUES (${uid}, ${uname}, 'ONEX TIME', ${stake}, ${coeff}, ${winAmt}, 1, ${JSON.stringify({ segment: landed, topBoost: appliedMult })}, ${nowFormatted()})
      `.catch(() => {});
      await recordWinToFeed(uname, 'ONEX TIME', winAmt, '12', uid).catch(() => {});
      if (upd[0]) {
        const newBal = Number(upd[0].real_balance || 0) + Number(upd[0].bonus_balance || 0);
        for (const c of onexTimeSseClients) {
          if (c.userId === uidStr) c.lastBalance = newBal;
        }
      }
    }
  }
}

function startOnexTimeCycle() {
  ONEX_TIME_LIVE.roundId += 1;
  ONEX_TIME_LIVE.phase = 'betting';
  ONEX_TIME_LIVE.betEndsAt = Date.now() + ONEX_TIME_BET_SEC * 1000;
  ONEX_TIME_LIVE.spinEndsAt = 0;
  ONEX_TIME_LIVE.betsByUser.clear();
  ONEX_TIME_LIVE.lastWinsByUser.clear();
  broadcastOnexTimeState();

  setTimeout(() => {
    (async () => {
      const outcome = await pickOnexTimeOutcome();
      ONEX_TIME_LIVE.phase = 'spinning';
      ONEX_TIME_LIVE.targetIndex = outcome.targetIndex;
      ONEX_TIME_LIVE.landedZone = outcome.landedZone;
      ONEX_TIME_LIVE.topSlotZone = outcome.topSlotZone;
      ONEX_TIME_LIVE.topSlotMult = outcome.topSlotMult;
      ONEX_TIME_LIVE.spinEndsAt = Date.now() + ONEX_TIME_SPIN_MS;
      broadcastOnexTimeState();

      setTimeout(async () => {
        await settleOnexTimeRound();
        ONEX_TIME_LIVE.phase = 'result';
        broadcastOnexTimeState();

        setTimeout(() => startOnexTimeCycle(), ONEX_TIME_RESULT_MS);
      }, ONEX_TIME_SPIN_MS);
    })();
  }, ONEX_TIME_BET_SEC * 1000);
}

app.get('/api/onextime/state', requireUser, async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  let u = req.user;
  if (sql) {
    const fresh = await sql`SELECT * FROM users WHERE id = ${u.id} LIMIT 1`.catch(() => []);
    if (fresh[0]) { fresh[0].session_token = u.session_token; u = fresh[0]; }
  }
  const bal = +Number(u.real_balance || 0).toFixed(2);
  res.json({ ok: true, user: formatUserPayload(u), state: buildOnexTimeState(u.id, bal) });
});

app.get('/api/onextime/stream', requireUser, (req, res) => {
  const uid = String(req.user.id);
  let activeForUser = 0;
  for (const c of onexTimeSseClients) {
    if (c.userId === uid) activeForUser += 1;
  }
  if (activeForUser >= ONEX_TIME_MAX_SSE_PER_USER) {
    return res.status(429).json({ ok: false, error: 'Слишком много открытых вкладок трансляции' });
  }

  const initBal = +Number(req.user.real_balance || 0).toFixed(2);
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const client = { res, userId: uid, lastBalance: initBal };
  onexTimeSseClients.add(client);
  res.write(`data: ${JSON.stringify({ ok: true, state: buildOnexTimeState(uid, initBal) })}\n\n`);

  const ping = setInterval(() => {
    try { res.write(': ping\n\n'); } catch (_) {}
  }, 15000);

  req.on('close', () => {
    clearInterval(ping);
    onexTimeSseClients.delete(client);
  });
});

app.post('/api/onextime/bet', requireUser, async (req, res) => {
  if (!verifyOnexSameOrigin(req)) {
    return res.status(403).json({ ok: false, error: 'Недопустимый источник запроса' });
  }
  const uid = String(req.user.id);
  return withOnexUserLock(uid, async () => {
    const now = Date.now();
    const rl = onexTimeRateLimit.get(uid) || { ts: now, count: 0 };
    if (now - rl.ts > 2000) { rl.ts = now; rl.count = 0; }
    rl.count += 1;
    onexTimeRateLimit.set(uid, rl);
    if (rl.count > 10) {
      return res.status(429).json({ ok: false, error: 'Слишком частые ставки' });
    }
    if (ONEX_TIME_LIVE.phase !== 'betting' || now >= ONEX_TIME_LIVE.betEndsAt - ONEX_TIME_BET_CUTOFF_MS) {
      return res.status(400).json({ ok: false, error: 'Принятие ставок закрыто' });
    }
    const zone = String((req.body && req.body.zone) || '');
    const amount = Math.floor(Number((req.body && req.body.amount) || 0));
    if (!ONEX_TIME_ZONES.includes(zone)) {
      return res.status(400).json({ ok: false, error: 'Некорректный сектор' });
    }
    if (!Number.isFinite(amount) || amount < 5 || amount > 5000) {
      return res.status(400).json({ ok: false, error: 'Ставка от 5 ₽ до 5 000 ₽' });
    }

    const currentBets = Object.assign(onexEmptyBets(), ONEX_TIME_LIVE.betsByUser.get(uid) || {});
    const totalExisting = ONEX_TIME_ZONES.reduce((s, z) => s + Number(currentBets[z] || 0), 0);
    if (totalExisting + amount > 15000) {
      return res.status(400).json({ ok: false, error: 'Лимит ставок на раунд: 15 000 ₽' });
    }

    const spent = await spendUserBalance(req.user.id, amount);
    if (!spent.ok) return res.status(400).json({ ok: false, error: spent.error });
    await adjustCashbox(amount).catch(() => {});

    currentBets[zone] = Number(currentBets[zone] || 0) + amount;
    ONEX_TIME_LIVE.betsByUser.set(uid, currentBets);

    const newBal = +Number(spent.user.real_balance || 0).toFixed(2);
    for (const c of onexTimeSseClients) {
      if (c.userId === uid) c.lastBalance = newBal;
    }
    res.json({ ok: true, bets: currentBets, balance: newBal, user: formatUserPayload(spent.user) });
  });
});

app.post('/api/onextime/clear', requireUser, async (req, res) => {
  if (!verifyOnexSameOrigin(req)) {
    return res.status(403).json({ ok: false, error: 'Недопустимый источник запроса' });
  }
  const uid = String(req.user.id);
  return withOnexUserLock(uid, async () => {
    if (ONEX_TIME_LIVE.phase !== 'betting' || Date.now() >= ONEX_TIME_LIVE.betEndsAt - ONEX_TIME_BET_CUTOFF_MS) {
      return res.status(400).json({ ok: false, error: 'Нельзя отменить после закрытия ставок' });
    }
    const existing = ONEX_TIME_LIVE.betsByUser.get(uid);
    if (!existing) return res.json({ ok: true, bets: onexEmptyBets() });
    const refund = ONEX_TIME_ZONES.reduce((s, z) => s + Number(existing[z] || 0), 0);
    ONEX_TIME_LIVE.betsByUser.delete(uid);

    let newBal = undefined;
    if (refund > 0 && sql) {
      const upd = await sql`
        UPDATE users SET real_balance = COALESCE(real_balance, 0) + ${refund}
        WHERE id = ${req.user.id} RETURNING *
      `;
      if (upd[0]) {
        newBal = +(Number(upd[0].real_balance || 0) + Number(upd[0].bonus_balance || 0)).toFixed(2);
        for (const c of onexTimeSseClients) {
          if (c.userId === uid) c.lastBalance = newBal;
        }
      }
    }
    const freshUser = sql ? (await sql`SELECT * FROM users WHERE id = ${req.user.id} LIMIT 1`.catch(() => []))[0] : null;
    if (freshUser) freshUser.session_token = req.user.session_token;
    res.json({ ok: true, bets: onexEmptyBets(), balance: newBal, user: freshUser ? formatUserPayload(freshUser) : undefined });
  });
});

app.get('/api/admin/onextime/control', requireAdmin, (req, res) => {
  res.json({
    ok: true,
    wheelOrder: ONEX_TIME_WHEEL_ORDER,
    zones: ONEX_TIME_ZONES,
    topMults: ONEX_TIME_TOP_MULTS,
    live: {
      roundId: ONEX_TIME_LIVE.roundId,
      phase: ONEX_TIME_LIVE.phase,
      betEndsAt: ONEX_TIME_LIVE.betEndsAt,
      targetIndex: ONEX_TIME_LIVE.targetIndex,
      landedZone: ONEX_TIME_LIVE.landedZone,
      topSlotZone: ONEX_TIME_LIVE.topSlotZone,
      topSlotMult: ONEX_TIME_LIVE.topSlotMult
    },
    pendingOverride: onexTimeAdminOverride
  });
});

app.post('/api/admin/onextime/control', requireAdmin, async (req, res) => {
  if (!verifyOnexSameOrigin(req)) {
    return res.status(403).json({ ok: false, error: 'Недопустимый источник запроса' });
  }
  const { forcedIndex, forcedZone, forcedTopZone, forcedTopMult, clear } = req.body || {};
  if (sql) {
    await sql`
      CREATE TABLE IF NOT EXISTS onextime_admin_audit (
        id BIGSERIAL PRIMARY KEY,
        admin_id TEXT,
        action TEXT NOT NULL,
        payload JSONB,
        ip TEXT,
        created_at TIMESTAMPTZ DEFAULT NOW()
      )
    `.catch(() => {});
  }
  if (clear) {
    onexTimeAdminOverride.forcedIndex = null;
    onexTimeAdminOverride.forcedZone = null;
    onexTimeAdminOverride.forcedTopZone = null;
    onexTimeAdminOverride.forcedTopMult = null;
    onexTimeAdminOverride.setBy = null;
    onexTimeAdminOverride.setAt = null;
    if (sql) {
      await sql`INSERT INTO onextime_admin_audit (admin_id, action, payload, ip) VALUES ('admin', 'clear', ${JSON.stringify({ clear: true })}, ${req.ip || ''})`.catch(() => {});
    }
    return res.json({ ok: true, pendingOverride: onexTimeAdminOverride });
  }

  if (forcedIndex !== undefined && forcedIndex !== null && forcedIndex !== '') {
    const idx = Number(forcedIndex);
    if (!Number.isInteger(idx) || idx < 0 || idx >= ONEX_TIME_WHEEL_ORDER.length) {
      return res.status(400).json({ ok: false, error: 'Индекс сектора от 0 до 48' });
    }
    onexTimeAdminOverride.forcedIndex = idx;
    onexTimeAdminOverride.forcedZone = ONEX_TIME_WHEEL_ORDER[idx];
  } else if (forcedZone !== undefined && forcedZone !== null && forcedZone !== '') {
    if (!ONEX_TIME_ZONES.includes(String(forcedZone))) {
      return res.status(400).json({ ok: false, error: 'Некорректный сектор' });
    }
    onexTimeAdminOverride.forcedIndex = null;
    onexTimeAdminOverride.forcedZone = String(forcedZone);
  }

  if (forcedTopZone !== undefined && forcedTopZone !== null && forcedTopZone !== '') {
    if (!ONEX_TIME_ZONES.includes(String(forcedTopZone))) {
      return res.status(400).json({ ok: false, error: 'Некорректный сектор Top Slot' });
    }
    onexTimeAdminOverride.forcedTopZone = String(forcedTopZone);
  }

  if (forcedTopMult !== undefined && forcedTopMult !== null && forcedTopMult !== '') {
    const m = Number(forcedTopMult);
    if (!Number.isInteger(m) || m < 1 || m > 50) {
      return res.status(400).json({ ok: false, error: 'Множитель Top Slot от 1 до 50' });
    }
    onexTimeAdminOverride.forcedTopMult = m;
  }

  onexTimeAdminOverride.setBy = 'admin';
  onexTimeAdminOverride.setAt = new Date().toISOString();
  if (sql) {
    await sql`INSERT INTO onextime_admin_audit (admin_id, action, payload, ip) VALUES ('admin', 'override', ${JSON.stringify(onexTimeAdminOverride)}, ${req.ip || ''})`.catch(() => {});
  }
  return res.json({ ok: true, pendingOverride: onexTimeAdminOverride });
});

startOnexTimeCycle();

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


// ===== LOGOUT =====
app.post('/api/auth/logout', async (req, res) => {
  try {
    const cookies = parseCookies(req);
    const tok = String(req.headers['x-session-token'] || cookies.onex_session || '').trim();
    if (tok && sql) {
      await sql`DELETE FROM user_sessions WHERE token = ${tok}`.catch(() => {});
      await sql`UPDATE users SET session_token = '' WHERE session_token = ${tok}`.catch(() => {});
    }
  } catch (_) {}
  res.setHeader('Set-Cookie', 'onex_session=; Path=/; Max-Age=0; SameSite=Lax');
  res.json({ ok: true });
});

// ===== WINTER CHEST (ЗИМНИЙ СУНДУК ONEX) =====
const WINTER_CHEST_PRICE = 39.99;
const WINTER_CHEST_ITEMS = [
  { id: 'rub_5',   type: 'rub',  amount: 5,   label: '5 ₽',         img: 'ny_coins',       tier: 'common', weight: 38.0 },
  { id: 'rub_10',  type: 'rub',  amount: 10,  label: '10 ₽',        img: 'ny_coins',       tier: 'common', weight: 26.0 },
  { id: 'rub_15',  type: 'rub',  amount: 15,  label: '15 ₽',        img: 'ny_coins',       tier: 'common', weight: 15.0 },
  { id: 'rub_25',  type: 'rub',  amount: 25,  label: '25 ₽',        img: 'ny_coins',       tier: 'good',   weight: 10.0 },
  { id: 'rub_50',  type: 'rub',  amount: 50,  label: '50 ₽',        img: 'ny_coins',       tier: 'good',   weight: 4.0  },
  { id: 'w_rune',     type: 'rune',       amount: 1,   label: 'Зимняя руна', img: 'ny_rune_winter', tier: 'rune',   weight: 4.5  },
  { id: 'abyss_rune', type: 'rune_abyss', amount: 1,   label: 'Руна Бездны', img: '36',             tier: 'legend', weight: 1.5  },
  { id: 'rub_100',    type: 'rub',        amount: 100, label: '100 ₽',       img: 'ny_coins',       tier: 'epic',   weight: 1.5  },
  { id: 'rub_250', type: 'rub',  amount: 250, label: '250 ₽',       img: 'ny_coins',       tier: 'epic',   weight: 0.7  },
  { id: 'rub_500', type: 'rub',  amount: 500, label: '500 ₽',       img: 'ny_coins',       tier: 'legend', weight: 0.3  }
];

function getTodayMskPrefixSrv() {
  const m = getMskDate();
  const p = n => String(n).padStart(2, '0');
  return `${p(m.getUTCDate())}.${p(m.getUTCMonth() + 1)}.${String(m.getUTCFullYear()).slice(-2)}`;
}

app.post('/api/chest/buy', requireUser, async (req, res) => {
  try {
    const spent = await spendUserBalance(req.user.id, WINTER_CHEST_PRICE);
    if (!spent.ok) return res.status(400).json({ ok: false, error: spent.error });
    await adjustCashbox(WINTER_CHEST_PRICE);
    const upd = await sql`
      UPDATE users
      SET purchased_chest_keys = COALESCE(purchased_chest_keys, 0) + 1
      WHERE id = ${req.user.id} RETURNING *
    `;
    upd[0].session_token = req.user.session_token;
    res.json({ ok: true, user: formatUserPayload(upd[0]) });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка покупки ключа' });
  }
});

app.post('/api/chest/open', requireUser, async (req, res) => {
  try {
    const u = req.user;
    const todayKey = getMskDateKey();
    const todayPrefix = getTodayMskPrefixSrv();

    let useDailyFree = false;
    if (String(u.last_chest_open_date || '') !== todayKey) {
      const depRows = await sql`
        SELECT COALESCE(SUM(
          CASE
            WHEN LOWER(method) LIKE '%usdt%' OR LOWER(method) LIKE '%крипт%' OR LOWER(method) LIKE '%bsc%'
            THEN ROUND((amount * 74.67)::numeric, 2)
            ELSE amount
          END
        ), 0)::numeric(12,2) AS sum_today
        FROM transactions_log
        WHERE user_id = ${u.id} AND type = 'deposit' AND status = 'approved' AND created_at LIKE ${todayPrefix + '%'}
      `;
      const sumToday = Number((depRows[0] && depRows[0].sum_today) || 0);
      const m = parseMissions(u.missions_state);
      if (sumToday >= 50 || (m && m.depDone && m.date === todayKey)) {
        useDailyFree = true;
      }
    }

    const purchasedKeys = Number(u.purchased_chest_keys || 0);
    if (!useDailyFree && purchasedKeys <= 0) {
      return res.status(400).json({ ok: false, error: 'Нет доступных ключей. Пополните от 50 ₽ или купите кейс за 39.99 ₽.' });
    }

    const cashbox = await getCashboxBalance();
    const allowed = WINTER_CHEST_ITEMS.filter(it => it.type === 'rune' || it.type === 'rune_abyss' || (cashbox - it.amount) >= CASHBOX_MIN_LIMIT);
    const pool = allowed.length ? allowed : [WINTER_CHEST_ITEMS[0]];
    const totalW = pool.reduce((s, it) => s + it.weight, 0);
    let r = Math.random() * totalW;
    let item = pool[0];
    for (const it of pool) {
      r -= it.weight;
      if (r <= 0) { item = it; break; }
    }

    const baitPool = WINTER_CHEST_ITEMS.filter(it => it.tier === 'rune' || it.tier === 'epic' || it.tier === 'legend');
    const baitItem = baitPool[Math.floor(Math.random() * baitPool.length)];
    const baitSide = Math.random() < 0.5 ? -1 : 1;

    const addRub = item.type === 'rub' ? item.amount : 0;
    const addWinter = item.type === 'rune' ? 1 : 0;
    const addAbyss = item.type === 'rune_abyss' ? 1 : 0;

    const upd = await sql`
      UPDATE users
      SET
        last_chest_open_date = ${useDailyFree ? todayKey : String(u.last_chest_open_date || '')},
        purchased_chest_keys = ${useDailyFree ? purchasedKeys : Math.max(0, purchasedKeys - 1)},
        real_balance = real_balance + ${addRub},
        total_won = total_won + ${addRub},
        rune_winter = COALESCE(rune_winter, 0) + ${addWinter},
        rune_abyss = COALESCE(rune_abyss, 0) + ${addAbyss},
        games_played = games_played + 1
      WHERE id = ${u.id} RETURNING *
    `;

    if (addRub > 0) {
      await adjustCashbox(-addRub);
      await recordWinToFeed(u.username, 'Зимний сундук', addRub, 'ny_chest', u.id);
    }
    upd[0].session_token = req.user.session_token;
    res.json({ ok: true, item, baitItem, baitSide, user: formatUserPayload(upd[0]) });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка открытия Зимнего сундука' });
  }
});


// ===== CACTUSPAY (KAKTUSPAY) PAYMENT INTEGRATION =====
async function approveDepositByIdAtomic(txId, sourceLabel) {
  if (!sql || !txId) return { ok: false, error: 'Заявка не найдена' };
  const locked = await sql`
    UPDATE transactions_log
    SET status = 'approved'
    WHERE id = ${Number(txId)} AND type = 'deposit' AND status = 'pending'
    RETURNING *
  `;
  const tx = locked[0];
  if (!tx) return { ok: false, alreadyProcessed: true };

  let bonusRub = 0, offerSpins = 0, bonusIdFromDet = '';
  try {
    const detObj = JSON.parse(tx.details || '{}');
    bonusRub = Number(detObj.bonusRub || 0);
    bonusIdFromDet = String(detObj.bonusId || '');
    if (Number(detObj.bonusRunes || 0) > 0) offerSpins += Number(detObj.bonusRunes || 0);
    const offers = getDailyDepositOffers();
    const matched = offers.find(o => o.id === bonusIdFromDet);
    if (matched && Number(tx.amount) >= Number(matched.minDep || 0)) {
      offerSpins += Number(matched.bonusSpins || 0);
    }
    if (bonusIdFromDet === 'welcome100') {
      bonusRub = Math.min(bonusRub, 3000);
      if (Number(tx.amount) >= 150) offerSpins += 1;
    }
  } catch (_) {}

  const isUsdTx = String(tx.method || '').toLowerCase().includes('usdt') || String(tx.method || '').toLowerCase().includes('крипт');
  const creditRub = isUsdTx ? +(Number(tx.amount) * 74.67).toFixed(2) : Number(tx.amount);
  const autoNinePctBonus = +(creditRub * 0.09).toFixed(2);
  const totalBonusRub = +(bonusRub + autoNinePctBonus).toFixed(2);
  const addSpins = (creditRub >= 100 ? 1 : 0) + offerSpins;

  const uUpd = await sql`
    UPDATE users
    SET real_balance = real_balance + ${creditRub},
        bonus_balance = bonus_balance + ${totalBonusRub},
        wager_required = wager_required + ${+(totalBonusRub * 10).toFixed(2)},
        spins = spins + ${addSpins}
    WHERE id = ${Number(tx.user_id)}
    RETURNING *
  `;
  if (Number(tx.amount) >= 100) await updateMissionProgress(Number(tx.user_id), 'deposit');
  await pushUserNotification(
    Number(tx.user_id),
    'Депозит зачислен',
    `Пополнение на ${Number(tx.amount).toFixed(2)} ${isUsdTx ? 'USDT' : '₽'} (${sourceLabel || tx.method}) успешно зачислено! Начислено +${autoNinePctBonus.toFixed(2)} ₽ (9% бонус)${addSpins > 0 ? ` и +${addSpins} осколков рун` : ''}.`
  );

  const depQualifiesRef = isUsdTx ? (Number(tx.amount) >= 2) : (Number(tx.amount) >= 100);
  if (uUpd[0] && uUpd[0].referred_by && depQualifiesRef && Number(uUpd[0].referred_by) !== Number(tx.user_id)) {
    const refAbuse = await isReferralAbuseOnDeposit(sql, uUpd[0].referred_by, uUpd[0]);
    const refRows = refAbuse ? [] : await sql`SELECT id, partner_pct, referrals_count FROM users WHERE id = ${Number(uUpd[0].referred_by)} LIMIT 1`;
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
        let milestoneTxt = '';
        if (newRefCnt > 0 && newRefCnt % 10 === 0) {
          await sql`UPDATE users SET real_balance = real_balance + 75, spins = spins + 5 WHERE id = ${refUserId}`;
          milestoneTxt = ' Достигнут большой рубеж (10 рефералов) — начислено +75 ₽ на реал и +5 осколков рун!';
        } else if (newRefCnt > 0 && newRefCnt % 3 === 0) {
          await sql`UPDATE users SET real_balance = real_balance + 25, spins = spins + 2 WHERE id = ${refUserId}`;
          milestoneTxt = ' Достигнут рубеж рефералов — дополнительно начислено +25 ₽ на реал и +2 осколка рун!';
        }
        await pushUserNotification(Number(tx.user_id), 'Подарок по реф-ссылке!', 'За первый депозит по приглашению начислено +15 ₽ на бонусный счёт (вейджер x10) и +1 осколок руны.');
        await pushUserNotification(refUserId, 'Реферал засчитан!', `Приглашённый игрок пополнил баланс — начислен +1 осколок руны и % с депозита.${milestoneTxt}`);
      }
      const pPct = Number(refRows[0].partner_pct || 0);
      const effectivePct = pPct > 0 ? pPct : 10;
      const refRewardRub = +(creditRub * (effectivePct / 100)).toFixed(2);
      if (refRewardRub > 0) {
        await sql`UPDATE users SET real_balance = real_balance + ${refRewardRub}, ref_earned = ref_earned + ${refRewardRub} WHERE id = ${refUserId}`;
      }
    }
  }

  try {
    const detPromo = parseDetailsObjSafe(tx.details);
    const pCode = String(detPromo.promo || '').trim().toUpperCase();
    if (pCode && tx.user_id) {
      const pRows = await sql`SELECT id, used_count FROM promocodes WHERE UPPER(code) = ${pCode} LIMIT 1`;
      if (pRows[0]) {
        const uCur = await sql`SELECT used_promos FROM users WHERE id = ${Number(tx.user_id)} LIMIT 1`;
        const usedArr = uCur[0] ? parseJsonArr(uCur[0].used_promos) : [];
        if (!usedArr.includes(pCode)) {
          usedArr.push(pCode);
          await sql`UPDATE users SET used_promos = ${JSON.stringify(usedArr)} WHERE id = ${Number(tx.user_id)}`;
          await sql`UPDATE promocodes SET used_count = used_count + 1 WHERE id = ${pRows[0].id}`;
        }
      }
    }
  } catch (_) {}

  return { ok: true, tx, user: uUpd[0] || null, creditRub };
}

async function resolveOptionalUserForPayment(req) {
  if (!sql) return null;
  const cookies = parseCookies(req);
  const authHdr = String(req.headers.authorization || '').trim();
  const bearer = authHdr.toLowerCase().startsWith('bearer ') ? authHdr.slice(7).trim() : '';
  const token = String(
    req.headers['x-session-token'] ||
    bearer ||
    (req.body && req.body.sessionToken) ||
    cookies.onex_session ||
    ''
  ).trim();
  if (token && token !== 'undefined' && token !== 'null') {
    const u = await findUserBySessionToken(token);
    if (u) return u;
  }
  const rawPid = String((req.body && (req.body.player_id || req.body.playerId || req.body.userId || req.body.user_id)) || '').replace(/\D/g, '');
  if (rawPid) {
    const n = parseInt(rawPid, 10);
    if (n > 0) {
      let mappedId = n;
      if (n >= 100000) {
        let matched = null;
        for (let cand = 1; cand <= 5000; cand++) {
          if (makeDistinctPublicId(cand) === n) { matched = cand; break; }
        }
        mappedId = matched || (n - 100000);
      }
      const rows = await sql`SELECT * FROM users WHERE id = ${mappedId} OR id = ${n} LIMIT 1`;
      if (rows[0]) return rows[0];
    }
  }
  return null;
}

function mapCactusMethod(rawMethod, currency) {
  const m = String(rawMethod || '').trim().toLowerCase();
  if (!m || m === 'any') return '';
  if (m.startsWith('link_')) return m;
  if (m === 'usdt-trc20' || m === 'trx-trc20') return m;
  if (m === 'sbp' || m === 'сбп' || m === 'phone_sbp' || m === 'other_banks' || m.includes('телефон') || m.includes('друг')) return 'sbp';
  if (m === 'tbank' || m === 'т-банк') return 'link_tbank';
  if (m === 'vtb' || m === 'втб') return 'link_vtb';
  if (m === 'sber' || m === 'сбер') return 'card';
  if (m === 'card' || m === 'cards' || m === 'ozon' || m === 'озон' || m === 'psb' || m === 'псб' || m === 'alfa' || m === 'альфа') return 'card';
  if (m === 'yoomoney' || m === 'ym' || m.includes('юмо') || m.includes('юмани')) return 'yoomoney';
  if (m === 'nspk' || m === 'qr') return 'nspk';
  if (m === 'mobile_commerce' || m === 'mc') return 'mobile_commerce';
  if (m === 'crypto' || m.includes('usdt') || m.includes('trx') || currency === 'USDT') return 'usdt-trc20';
  return m;
}

async function callCactusPayApi(methodName, bodyObj) {
  const base = CACTUSPAY_API_URL.replace(/\/+$/, '');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    const res = await fetch(`${base}/?method=${encodeURIComponent(methodName)}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        'User-Agent': 'ONEXPay/1.0 (+https://onexplay.site)'
      },
      body: JSON.stringify(bodyObj),
      signal: ctrl.signal
    });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch (_) {}
    return { httpOk: res.ok, status: res.status, json, raw: text };
  } finally {
    clearTimeout(timer);
  }
}

async function handleCreateCactusPayment(req, res) {
  try {
    if (!sql) return res.status(503).json({ ok: false, status: 'error', message: 'База данных Neon не настроена' });
    const body = req.body || {};
    const currency = String(body.currency || 'RUB').toUpperCase() === 'USDT' ? 'USDT' : 'RUB';
    const amount = Number(body.amount || 0);
    const bankCheckLow = String(body.bankName || body.method || '').toLowerCase();
    const isMin150Bank = currency === 'RUB' && (
      bankCheckLow.includes('втб') || bankCheckLow.includes('vtb') ||
      bankCheckLow.includes('псб') || bankCheckLow.includes('psb') ||
      bankCheckLow.includes('телефон') || bankCheckLow.includes('phone_sbp') || bankCheckLow.includes('по номеру')
    );
    const minAmt = currency === 'USDT' ? 2 : (isMin150Bank ? 150 : 100);
    if (!Number.isFinite(amount) || amount < minAmt || amount > 150000) {
      const msg = `Сумма должна быть от ${minAmt} ${currency === 'USDT' ? 'USDT' : '₽'}`;
      return res.status(400).json({ ok: false, status: 'error', error: msg, message: msg });
    }

    const user = await resolveOptionalUserForPayment(req);
    if (!user) {
      const msg = 'Войдите в аккаунт на сайте, чтобы пополнить баланс';
      return res.status(401).json({ ok: false, status: 'error', error: msg, message: msg });
    }
    if (Number(user.is_banned || 0) === 1) {
      const msg = 'Аккаунт заблокирован';
      return res.status(403).json({ ok: false, status: 'error', error: msg, message: msg });
    }

    const clientIp = String(req.headers['x-forwarded-for'] || req.ip || '').split(',')[0].trim();
    const incomingOrderId = String(body.orderId || body.order_id || '').trim();
    const orderId = incomingOrderId || ('CACTUS-' + Date.now() + '-' + Math.floor(100 + Math.random() * 900));
    const cactusMethod = mapCactusMethod(body.method, currency);
    const bankLabel = normalizeBankName(body.method || cactusMethod, body.bankName);

    // 4-уровневая защита от спамеров (лимит IP, кулдаун, переиспользование активного счёта, лимит 3 неоплаченных/час)
    const spamCheck = await checkDepositAntiSpam(sql, {
      userId: user.id,
      ip: clientIp,
      amount,
      method: bankLabel,
      orderId: incomingOrderId
    });
    if (spamCheck.blocked) {
      return res.status(429).json({ ok: false, status: 'error', message: spamCheck.error, error: spamCheck.error });
    }
    if (spamCheck.reuse && spamCheck.payUrl) {
      return res.json({
        ok: true,
        reused: true,
        status: 'success',
        orderId: spamCheck.orderId,
        txId: spamCheck.txId,
        amount: spamCheck.amount || amount,
        payUrl: spamCheck.payUrl,
        data: { url: spamCheck.payUrl, order_id: spamCheck.orderId },
        response: { url: spamCheck.payUrl, order_id: spamCheck.orderId }
      });
    }

    if (!CACTUSPAY_TOKEN) {
      return res.status(503).json({
        ok: false,
        status: 'error',
        orderId,
        message: 'Не настроен CACTUSPAY_TOKEN (или CACTUS_TOKEN) в переменных окружения сервера'
      });
    }

    const methodsToTry = [];
    if (cactusMethod) methodsToTry.push(cactusMethod);
    if (currency === 'USDT') {
      if (!methodsToTry.includes('crypto')) methodsToTry.push('crypto');
    } else if (!cactusMethod) {
      methodsToTry.push('sbp', 'card');
    }

    let apiRes = { status: 0, json: {}, raw: '' };
    let data = {};
    let payUrl = '';

    for (const tryMethod of methodsToTry) {
      const returnUrl = `${SITE_BASE_URL}/?pay_success=1&payment=success&amount=${encodeURIComponent(amount.toFixed(2))}&order=${encodeURIComponent(orderId)}&orderId=${encodeURIComponent(orderId)}`;
      const failUrl = `${SITE_BASE_URL}/?payment=fail&orderId=${encodeURIComponent(orderId)}`;
      const webhookUrl = `${SITE_BASE_URL}/api/webhook/cactus`;
      const cactusPayload = {
        token: CACTUSPAY_TOKEN,
        order_id: orderId,
        amount: +amount.toFixed(2),
        description: `Пополнение ONEX (${bankLabel}) #${orderId}`,
        redirect_url: returnUrl,
        success_url: returnUrl,
        return_url: returnUrl,
        fail_url: failUrl,
        callback_url: webhookUrl,
        webhook_url: webhookUrl
      };
      if (tryMethod) cactusPayload.method = tryMethod;
      if (clientIp && clientIp !== '::1' && clientIp !== '127.0.0.1') cactusPayload.user_ip = clientIp;

      apiRes = await callCactusPayApi('create', cactusPayload);
      data = apiRes.json || {};
      payUrl =
        (data.response && (data.response.url || data.response.pay_url)) ||
        (data.data && (data.data.url || data.data.pay_url)) ||
        data.url ||
        data.pay_url ||
        '';

      if (payUrl && !(data.status && String(data.status).toLowerCase() === 'error')) {
        break;
      }
      console.warn(`[CactusPay create] method "${tryMethod || 'default'}" failed:`, apiRes.status, data && (data.message || data.response));
    }

    if (!payUrl || (data.status && String(data.status).toLowerCase() === 'error')) {
      console.error('[CactusPay create] error:', apiRes.status, data || apiRes.raw);
      const msg = (typeof data.response === 'string' && data.response) || data.message || 'CactusPay временно отклонил создание счёта. Попробуйте другой метод или сумму.';
      return res.status(502).json({
        ok: false,
        status: 'error',
        orderId,
        error: msg,
        message: msg
      });
    }

    // Сохраняем заявку в БД с payUrl и createdAtMs (БЕЗ спама в Telegram — уведомление придёт только после оплаты)
    let txRow = spamCheck.existingTx || null;
    if (txRow) {
      const prevDet = parseDetailsObjSafe(txRow.details);
      const mergedDet = Object.assign({}, prevDet, {
        orderId,
        bankName: prevDet.bankName || bankLabel,
        gateway: 'CactusPay',
        payUrl,
        createdAtMs: prevDet.createdAtMs || Date.now()
      });
      await sql`
        UPDATE transactions_log
        SET details = ${JSON.stringify(mergedDet)}
        WHERE id = ${txRow.id} AND status = 'pending'
      `.catch(() => {});
    } else {
      const equivRubCheck = currency === 'USDT' ? +(amount * 74.67).toFixed(2) : amount;
      let bonusRub = Math.max(0, Number(body.bonusRub || 0));
      let bonusId = String(body.bonusId || '').trim();
      let promoCode = String(body.promoCode || '').trim().toUpperCase();
      if (bonusId === 'welcome100') {
        if (equivRubCheck > 3000) {
          const msg = 'Максимальный депозит с бонусом +100% — 3 000 ₽';
          return res.status(400).json({ ok: false, status: 'error', error: msg, message: msg });
        }
        if (equivRubCheck < 150) {
          bonusRub = 0;
          bonusId = '';
        } else {
          bonusRub = Math.min(bonusRub, 3000);
          const reservedW = await sql`
            UPDATE users
            SET used_bonuses = (
              SELECT jsonb_agg(DISTINCT elem)::text
              FROM jsonb_array_elements_text(
                CASE WHEN used_bonuses IS NULL OR used_bonuses = '' THEN '[]'::jsonb ELSE used_bonuses::jsonb END
                || jsonb_build_array('welcome100')
              ) AS elem
            )
            WHERE id = ${user.id}
              AND NOT (
                CASE WHEN used_bonuses IS NULL OR used_bonuses = '' THEN '[]'::jsonb ELSE used_bonuses::jsonb END
                ? 'welcome100'
              )
            RETURNING id
          `;
          if (!reservedW || reservedW.length === 0) {
            bonusRub = 0;
            bonusId = '';
          }
        }
      }
      if (promoCode && equivRubCheck < 150) {
        promoCode = '';
        if (!bonusId) bonusRub = 0;
      }
      let appliedPromoCode = '';
      if (promoCode) {
        const usedPromos = parseJsonArr(user.used_promos);
        const redRows = await sql`SELECT 1 FROM promo_redemptions WHERE user_id = ${user.id} AND code = ${promoCode} LIMIT 1`.catch(() => []);
        if (!usedPromos.includes(promoCode) && redRows.length === 0) {
          const pRows = await sql`SELECT * FROM promocodes WHERE UPPER(code) = ${promoCode} AND active = 1 LIMIT 1`;
          const promo = pRows[0];
          if (promo && promo.type === 'deposit_pct' && (Number(promo.max_uses) === 0 || Number(promo.used_count) < Number(promo.max_uses))) {
            const ins = await sql`
              INSERT INTO promo_redemptions (user_id, code, promo_type, status, created_at)
              VALUES (${user.id}, ${promo.code}, 'deposit_pct', 'reserved', ${nowFormatted()})
              ON CONFLICT (user_id, code) DO NOTHING
              RETURNING code
            `;
            if (ins && ins.length > 0) {
              const equivRub = currency === 'USDT' ? +(amount * 74.67).toFixed(2) : amount;
              const promoBonus = Math.round(equivRub * Number(promo.value) / 100);
              if (promoBonus > bonusRub) bonusRub = promoBonus;
              appliedPromoCode = promo.code;
              usedPromos.push(promo.code);
              await sql`UPDATE promocodes SET used_count = used_count + 1 WHERE id = ${promo.id}`;
              await sql`UPDATE users SET used_promos = ${JSON.stringify(usedPromos)} WHERE id = ${user.id}`;
            }
          }
        }
      }
      const inserted = await sql`
        INSERT INTO transactions_log (user_id, username, type, method, amount, status, details, created_at)
        VALUES (
          ${user.id},
          ${user.username},
          'deposit',
          ${bankLabel},
          ${amount},
          'pending',
          ${JSON.stringify({ orderId, bankName: bankLabel, bonusRub, bonusId, promo: appliedPromoCode || promoCode, gateway: 'CactusPay', payUrl, createdAtMs: Date.now() })},
          ${nowFormatted()}
        )
        RETURNING *
      `;
      txRow = inserted[0] || null;
    }

    res.json({
      ok: true,
      status: 'success',
      orderId,
      txId: txRow ? txRow.id : null,
      payUrl,
      data: { url: payUrl, order_id: orderId },
      response: { url: payUrl, order_id: orderId }
    });
  } catch (err) {
    console.error('[CactusPay create] exception:', err && err.message ? err.message : err);
    const msg = 'Ошибка соединения с платёжным шлюзом CactusPay';
    res.status(500).json({ ok: false, status: 'error', error: msg, message: msg });
  }
}

app.post('/api/payments/create', handleCreateCactusPayment);
app.post('/api/deposit/create', handleCreateCactusPayment);

async function verifyAndCreditCactusOrder(orderId) {
  if (!sql || !CACTUSPAY_TOKEN || !orderId) return { ok: false, status: 'SKIP' };
  const check = await callCactusPayApi('get', { token: CACTUSPAY_TOKEN, order_id: String(orderId) });
  const j = check.json || {};
  const payStatus = String((j.response && j.response.status) || j.status_pay || j.status || '').toUpperCase();
  if (payStatus !== 'ACCEPT' && payStatus !== 'PAID' && payStatus !== 'SUCCESS') {
    return { ok: false, status: payStatus || 'WAIT' };
  }
  const rows = await sql`
    SELECT * FROM transactions_log
    WHERE type = 'deposit' AND details LIKE ${'%' + String(orderId) + '%'}
    ORDER BY id DESC LIMIT 10
  `;
  const tx = rows.find(r => parseDetailsObjSafe(r.details).orderId === String(orderId)) || rows[0];
  if (!tx) return { ok: false, status: 'TX_NOT_FOUND' };
  if (tx.status === 'approved') return { ok: true, alreadyProcessed: true, tx };

  const credited = await approveDepositByIdAtomic(tx.id, 'CactusPay');
  if (credited.ok && credited.tx) {
    // Отправляем карточку в Telegram-бот ТОЛЬКО после реального зачисления средств
    const sent = await sendTxAlertToBot(sql, credited.tx).catch(() => false);
    if (!sent) {
      await notifyAdminTg(
        `✅ <b>ОПЛАЧЕНО ЧЕРЕЗ CACTUSPAY</b>\n━━━━━━━━━━━━━━━━━━━━\n👤 <b>Игрок:</b> ${credited.tx.username} (ID: <code>${credited.tx.user_id}</code>)\n💰 <b>Сумма:</b> <code>${Number(credited.tx.amount || 0).toFixed(2)} ₽</code>\n🧾 <b>Заказ:</b> <code>${orderId}</code>\n💼 <b>Баланс игрока:</b> ${credited.user ? Number(credited.user.real_balance || 0).toFixed(2) : '—'} ₽`
      );
    }
  }
  return credited;
}

async function handleCactusWebhook(req, res) {
  try {
    const src = Object.assign({}, req.query || {}, req.body || {});
    const orderId = String(src.order_id || src.orderId || '').trim();
    if (!orderId || !/^[a-zA-Z0-9_-]{4,80}$/.test(orderId)) {
      return res.status(400).send('MISSING_ORDER_ID');
    }
    await verifyAndCreditCactusOrder(orderId);
    res.status(200).send('OK');
  } catch (err) {
    console.error('[CactusPay webhook] error:', err && err.message);
    res.status(500).send('ERROR');
  }
}

app.post('/api/webhook/cactus', handleCactusWebhook);
app.get('/api/webhook/cactus', handleCactusWebhook);
app.post('/api/cactuspay/webhook', handleCactusWebhook);
app.get('/api/cactuspay/webhook', handleCactusWebhook);
app.post('/api/payments/webhook', handleCactusWebhook);
app.get('/api/payments/webhook', handleCactusWebhook);

app.post('/api/payments/cancel', requireUser, async (req, res) => {
  try {
    const rawOrderId = String((req.body && (req.body.orderId || req.body.order_id)) || '').replace(/^DEP-/i, '').trim();
    const numericId = parseInt(rawOrderId, 10);
    let cancelled = [];
    const restoredBonusIds = [];
    const restoredPromos = [];
    if (rawOrderId) {
      cancelled = await sql`
        UPDATE transactions_log
        SET status = 'cancelled'
        WHERE user_id = ${req.user.id} AND type = 'deposit' AND status = 'pending'
          AND (details LIKE ${'%' + rawOrderId + '%'} ${Number.isFinite(numericId) ? sql`OR id = ${numericId}` : sql``})
        RETURNING id, user_id, details
      `.catch(() => []);
      for (const row of cancelled) {
        const rel = await releaseDepositBonusAndPromo(sql, row);
        if (rel.restoredBonusId) restoredBonusIds.push(rel.restoredBonusId);
        if (rel.restoredPromo) restoredPromos.push(rel.restoredPromo);
      }
    }
    const uRows = await sql`SELECT * FROM users WHERE id = ${req.user.id} LIMIT 1`.catch(() => []);
    res.json({
      ok: true,
      cancelledCount: cancelled.length,
      restoredBonusIds,
      restoredPromos,
      user: uRows[0] ? formatUserPayload(uRows[0]) : undefined
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка отмены платежа' });
  }
});

app.post('/api/payments/check', requireUser, async (req, res) => {
  try {
    const orderId = String((req.body && (req.body.orderId || req.body.order_id)) || '').trim();
    if (!orderId || !/^[a-zA-Z0-9_-]{4,80}$/.test(orderId)) {
      return res.status(400).json({ ok: false, error: 'Некорректный orderId' });
    }
    const ownedRows = await sql`
      SELECT id, details FROM transactions_log
      WHERE user_id = ${req.user.id} AND type = 'deposit' AND details LIKE ${'%' + orderId + '%'}
      ORDER BY id DESC LIMIT 5
    `;
    const isOwned = ownedRows.some(r => parseDetailsObjSafe(r.details).orderId === orderId);
    if (!isOwned) {
      return res.status(403).json({ ok: false, error: 'Заказ не принадлежит текущему аккаунту' });
    }
    const result = await verifyAndCreditCactusOrder(orderId);
    const uRows = await sql`SELECT * FROM users WHERE id = ${req.user.id} LIMIT 1`;
    res.json({
      ok: true,
      paid: Boolean(result && result.ok),
      creditedAmount: Number((result && (result.creditRub || (result.tx && result.tx.amount))) || 0),
      status: result && result.status ? result.status : (result && result.ok ? 'ACCEPT' : 'WAIT'),
      user: uRows[0] ? formatUserPayload(uRows[0]) : formatUserPayload(req.user)
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка проверки статуса платежа' });
  }
});

function unlockOnexTimeInIndexHtml(html) {
  let out = String(html || '');
  // 1. Replace any onclick/href stubs pointing to ONEX TIME with direct launch to onextime.html
  out = out.replace(/onclick="[^"]*ONEX\s*TIME[^"]*"/gi, `onclick="enterGameGuarded('onextime.html', 'ONEX TIME')"`);
  out = out.replace(/onclick='[^']*ONEX\s*TIME[^']*'/gi, `onclick="enterGameGuarded('onextime.html', 'ONEX TIME')"`);
  out = out.replace(/onclick="[^"]*onextime[^"]*"/gi, `onclick="enterGameGuarded('onextime.html', 'ONEX TIME')"`);
  // 2. Remove "СКОРО" badge inside the ONEXTIME / ONEX TIME game card block
  out = out.replace(/(ONEX\s*TIME[\s\S]{0,600}?)<[^>]*>\s*СКОРО\s*<\/[^>]+>/gi, '$1');
  out = out.replace(/<[^>]*>\s*СКОРО\s*<\/[^>]+>([\s\S]{0,600}?ONEX\s*TIME)/gi, '$1');
  // 3. Ensure a visible LIVE badge if needed and remove disabled/coming-soon classes on that card
  out = out.replace(/coming-soon(?=[^>]*ONEX\s*TIME)/gi, '');
  return out;
}

function sendSafeIndexHtml(req, res) {
  const indexPath = path.join(__dirname, 'index.html');
  try {
    let html = fs.readFileSync(indexPath, 'utf8');
    // Убираем возможные старые ссылки на Render, чтобы сайт всегда общался с onexplay.site
    html = html.replace(/https?:\/\/[a-z0-9-]+\.onrender\.com/gi, SITE_BASE_URL);
    html = unlockOnexTimeInIndexHtml(html);
    html = injectFaviconTags(html, ONEX_FAVICON_TAGS);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    return res.send(html);
  } catch (e) {
    return res.sendFile(indexPath);
  }
}

app.get('/api/seal-url', requireAdmin, (req, res) => {
  const payload = Object.assign({ ts: Date.now() }, (req.query || {}));
  delete payload.token;
  res.json({ ok: true, ss: sealQuery(payload) });
});


// ===== HZURA CASINO API & SEAMLESS WALLET =====
const HZURA_BASE_URL = String(process.env.HZURA_BASE_URL || 'https://api-int.hzura.com')
  .replace(/\/+$/, '')
  .replace(/\/api\/v1$/i, '');
const HZURA_API_KEY = String(process.env.HZURA_API_KEY || '').trim();
const HZURA_CALLBACK_SECRET = String(process.env.HZURA_CALLBACK_SECRET || '').trim();
const HZURA_CURRENCY = String(process.env.HZURA_CURRENCY || 'USD').trim().toUpperCase();
const HZURA_USD_RATE = 74.67;

function rubToHzura(rub, currency) {
  const val = Number(rub || 0);
  if (String(currency).toUpperCase() === 'USD') {
    return Math.max(0, +(val / HZURA_USD_RATE).toFixed(2));
  }
  return Math.max(0, +val.toFixed(2));
}

function hzuraToRub(amount, currency) {
  const val = Number(amount || 0);
  if (String(currency).toUpperCase() === 'USD') {
    return Math.max(0, +(val * HZURA_USD_RATE).toFixed(2));
  }
  return Math.max(0, +val.toFixed(2));
}

function isFromHzura(headers, rawBody, secret) {
  const timestamp = headers['x-hzura-timestamp'];
  const signature = headers['x-hzura-signature'];
  if (!timestamp || !signature || !secret) return false;
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false;
  const expected = crypto
    .createHmac('sha256', secret)
    .update(`${timestamp}.${rawBody}`)
    .digest('hex');
  try {
    return (
      signature.length === expected.length &&
      crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))
    );
  } catch (_) {
    return false;
  }
}

// ===== HZURA IN-MEMORY CATALOG CACHE & FAST SEARCH =====
const HZURA_CATALOG_TTL_MS = 15 * 60 * 1000; // 15 минут
const HZURA_MAX_PAGES = 180;
const HZURA_FETCH_CONCURRENCY = 8;
const HZURA_PAGE_TIMEOUT_MS = 10000;
const HZURA_LAUNCH_TIMEOUT_MS = 12000;

const hzuraCatalog = {
  games: [],
  byId: new Map(),
  providers: [],
  categoryCounts: { ALL: 0, SLOT: 0, LIVE: 0 },
  updatedAt: 0,
  warming: false,
  loadPromise: null,
  lastError: null
};

function sanitizeHzuraImageUrl(raw) {
  const s = String(raw || "").trim();
  if (!s) return "";
  if (/^https?:\/\//i.test(s) || (s.startsWith("/") && !s.startsWith("//"))) {
    // Reject known local placeholder photos if leaked from upstream
    if (/(^|\/)4\.jpg(\?|$)/i.test(s)) return "";
    return s;
  }
  return "";
}

function extractHzuraImage(g) {
  if (!g || typeof g !== "object") return "";
  if (Array.isArray(g.images) && g.images.length) {
    for (const item of g.images) {
      const candidate = typeof item === "string" ? item : (item && (item.url || item.src || item.image));
      const clean = sanitizeHzuraImageUrl(candidate);
      if (clean) return clean;
    }
  }
  const fields = [g.image, g.thumbnail, g.thumb, g.cover, g.icon, g.banner, g.img, g.image_url];
  for (const f of fields) {
    const clean = sanitizeHzuraImageUrl(f);
    if (clean) return clean;
  }
  return "";
}

function detectHzuraCategory(g) {
  const raw = String(g.category || g.type || g.game_type || "").toUpperCase();
  const name = String(g.name || g.title || "").toLowerCase();
  const prov = String(g.provider_name || g.provider || "").toLowerCase();
  if (
    raw.includes("LIVE") ||
    prov.includes("evolution") ||
    prov.includes("ezugi") ||
    prov.includes("pragmatic live") ||
    prov.includes("live") ||
    /\b(roulette|blackjack|baccarat|poker|crazy time|monopoly live|lightning|mega wheel|dream catcher|andar bahar|teen patti|sic bo|dragon tiger)\b/i.test(name) && (raw.includes("LIVE") || raw.includes("TABLE") || prov.includes("evolution") || prov.includes("ezugi") || prov.includes("live"))
  ) {
    return "LIVE";
  }
  if (raw.includes("SLOT") || !raw) return "SLOT";
  return raw;
}

function normalizeHzuraGame(g) {
  if (!g || typeof g !== "object") return null;
  const id = String(g.id || g.game_id || g.slug || "").trim();
  const name = String(g.name || g.title || id).trim();
  if (!id && !name) return null;
  const provider_name = String(g.provider_name || g.provider || "Provider").trim();
  const category = detectHzuraCategory(g);
  const image = extractHzuraImage(g);
  return {
    id: id || name,
    name,
    provider_name,
    category,
    image,
    _nameL: name.toLowerCase(),
    _provL: provider_name.toLowerCase(),
    _q: (name + " " + provider_name).toLowerCase()
  };
}

function toPublicHzuraGame(item) {
  return {
    id: item.id,
    name: item.name,
    provider_name: item.provider_name,
    category: item.category,
    image: item.image
  };
}

async function fetchHzuraGamesPage({ page = 1, limit = 100, category = "", provider = "", search = "" }) {
  const params = new URLSearchParams();
  params.set("limit", String(Math.min(100, Math.max(1, limit))));
  params.set("page", String(Math.max(1, page)));
  if (HZURA_CURRENCY) params.set("currency", HZURA_CURRENCY);
  if (category && category !== "ALL") params.set("category", category);
  if (provider) params.set("provider", provider);
  if (search) params.set("search", search);

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), HZURA_PAGE_TIMEOUT_MS);
  try {
    const r = await fetch(`${HZURA_BASE_URL}/api/v1/casino/games?${params.toString()}`, {
      headers: { Authorization: `Bearer ${HZURA_API_KEY}`, Accept: "application/json" },
      signal: ctrl.signal
    });
    const data = await r.json().catch(() => null);
    return { r, data };
  } finally {
    clearTimeout(timer);
  }
}

function extractHzuraList(d) {
  return Array.isArray(d && d.data) ? d.data : (Array.isArray(d && d.games) ? d.games : []);
}

function rebuildHzuraIndexes(list) {
  const dedup = new Map();
  const provMap = new Map();
  const catCounts = { ALL: 0, SLOT: 0, LIVE: 0 };

  for (const raw of list) {
    const norm = normalizeHzuraGame(raw);
    if (!norm) continue;
    const key = norm.id + "::" + norm.category;
    if (dedup.has(key)) continue;
    dedup.set(key, norm);
    catCounts.ALL++;
    if (norm.category === "SLOT") catCounts.SLOT++;
    else if (norm.category === "LIVE") catCounts.LIVE++;
    const pName = norm.provider_name || "Provider";
    provMap.set(pName, (provMap.get(pName) || 0) + 1);
  }

  const games = Array.from(dedup.values());
  const byId = new Map();
  for (const g of games) byId.set(g.id, g);
  const providers = Array.from(provMap.entries())
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

  hzuraCatalog.games = games;
  hzuraCatalog.byId = byId;
  hzuraCatalog.providers = providers;
  hzuraCatalog.categoryCounts = catCounts;
  hzuraCatalog.updatedAt = Date.now();
  hzuraCatalog.lastError = null;
}

function ensureHzuraCatalogWarm(force = false) {
  if (!HZURA_API_KEY) return Promise.resolve(false);
  const isFresh = hzuraCatalog.games.length > 0 && (Date.now() - hzuraCatalog.updatedAt) < HZURA_CATALOG_TTL_MS;
  if (!force && isFresh) return Promise.resolve(true);
  if (hzuraCatalog.loadPromise) return hzuraCatalog.loadPromise;

  hzuraCatalog.warming = true;
  hzuraCatalog.loadPromise = (async () => {
    try {
      const first = await fetchHzuraGamesPage({ page: 1, limit: 100 });
      if (!first.r.ok) {
        hzuraCatalog.lastError = (first.data && (first.data.message || first.data.error)) || ("HZURA HTTP " + first.r.status);
        return false;
      }
      let rawAll = extractHzuraList(first.data);
      const totalPages = Math.min(
        Number((first.data && first.data.pagination && first.data.pagination.total_pages) || 1),
        HZURA_MAX_PAGES
      );

      // Update immediately with page 1 if catalog was empty so first user sees games fast
      if (!hzuraCatalog.games.length && rawAll.length) {
        rebuildHzuraIndexes(rawAll);
      }

      if (totalPages > 1) {
        for (let p = 2; p <= totalPages; p += HZURA_FETCH_CONCURRENCY) {
          const batch = [];
          for (let i = p; i < p + HZURA_FETCH_CONCURRENCY && i <= totalPages; i++) {
            batch.push(fetchHzuraGamesPage({ page: i, limit: 100 }));
          }
          const results = await Promise.allSettled(batch);
          for (const item of results) {
            if (item.status === "fulfilled" && item.value && item.value.r && item.value.r.ok) {
              rawAll = rawAll.concat(extractHzuraList(item.value.data));
            }
          }
        }
      }

      if (rawAll.length) {
        rebuildHzuraIndexes(rawAll);
        return true;
      }
      return false;
    } catch (err) {
      hzuraCatalog.lastError = err && err.message ? err.message : "HZURA warm-up failed";
      console.error("[HZURA warm-up]", hzuraCatalog.lastError);
      return false;
    } finally {
      hzuraCatalog.warming = false;
      hzuraCatalog.loadPromise = null;
    }
  })();

  return hzuraCatalog.loadPromise;
}

// Kick off background cache warm-up shortly after server starts
if (HZURA_API_KEY) {
  setTimeout(() => { ensureHzuraCatalogWarm(false).catch(() => {}); }, 2500);
  setInterval(() => { ensureHzuraCatalogWarm(true).catch(() => {}); }, HZURA_CATALOG_TTL_MS);
}

function queryHzuraCatalog({ category, provider, search }) {
  const catU = String(category || "").trim().toUpperCase();
  const provL = String(provider || "").trim().toLowerCase();
  const searchL = String(search || "").trim().toLowerCase();
  const tokens = searchL ? searchL.split(/\s+/).filter(Boolean) : [];

  const matched = [];
  for (const g of hzuraCatalog.games) {
    if (catU && catU !== "ALL" && g.category !== catU) continue;
    if (provL && g._provL !== provL) continue;
    if (tokens.length) {
      let ok = true;
      for (let i = 0; i < tokens.length; i++) {
        if (!g._q.includes(tokens[i])) { ok = false; break; }
      }
      if (!ok) continue;
    }
    let score = 0;
    if (searchL) {
      if (g._nameL === searchL) score = 100;
      else if (g._nameL.startsWith(searchL)) score = 80;
      else if (g._nameL.includes(" " + searchL)) score = 60;
      else if (g._nameL.includes(searchL)) score = 40;
      else if (g._provL.startsWith(searchL)) score = 20;
      else score = 10;
    }
    matched.push({ g, score });
  }

  if (searchL) {
    matched.sort((a, b) => b.score - a.score || a.g.name.localeCompare(b.g.name));
  }
  return matched.map(x => x.g);
}

app.get('/api/hzura/providers', (req, res) => {
  res.setHeader("Cache-Control", "public, max-age=300");
  const catU = String(req.query.category || "").trim().toUpperCase();
  if (!catU || catU === "ALL") {
    return res.json({
      ok: true,
      total: hzuraCatalog.games.length,
      providers: hzuraCatalog.providers,
      cacheReady: hzuraCatalog.games.length > 0 && !hzuraCatalog.warming
    });
  }
  const map = new Map();
  let total = 0;
  for (const g of hzuraCatalog.games) {
    if (g.category !== catU) continue;
    total++;
    map.set(g.provider_name, (map.get(g.provider_name) || 0) + 1);
  }
  const providers = Array.from(map.entries())
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  return res.json({ ok: true, total, providers, cacheReady: hzuraCatalog.games.length > 0 && !hzuraCatalog.warming });
});

app.get('/api/hzura/games', async (req, res) => {
  const allMode = req.query.all === "1" || req.query.all === "true";
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit || "48", 10) || 48));
  const page = Math.max(1, parseInt(req.query.page || "1", 10) || 1);
  const category = req.query.category ? String(req.query.category).trim().toUpperCase() : "";
  const provider = req.query.provider ? String(req.query.provider).trim() : "";
  const search = req.query.search ? String(req.query.search).trim().slice(0, 100) : "";

  if (!HZURA_API_KEY) {
    return res.status(503).json({ ok: false, error: "HZURA_API_KEY не задан в .env", games: [], providers: [] });
  }

  // Trigger stale-while-revalidate refresh in background when needed
  const isStale = !hzuraCatalog.updatedAt || (Date.now() - hzuraCatalog.updatedAt) >= HZURA_CATALOG_TTL_MS;
  if (isStale && !hzuraCatalog.warming) {
    ensureHzuraCatalogWarm(false).catch(() => {});
  }

  // Fast path: serve instantly from in-memory index
  if (hzuraCatalog.games.length > 0) {
    const matched = queryHzuraCatalog({ category, provider, search });
    // If cache is still warming and search/category returned nothing, fall through to direct upstream query
    if (matched.length > 0 || !hzuraCatalog.warming) {
      const total = matched.length;
      const slice = allMode
        ? matched.slice(0, 5000).map(toPublicHzuraGame)
        : matched.slice((page - 1) * limit, (page - 1) * limit + limit).map(toPublicHzuraGame);
      const totalPages = Math.max(1, Math.ceil(total / limit));

      res.setHeader("Cache-Control", search ? "public, max-age=30" : "public, max-age=180");
      return res.json({
        ok: true,
        source: "hzura-cache",
        cacheReady: !hzuraCatalog.warming,
        warming: hzuraCatalog.warming,
        total,
        totalLoaded: slice.length,
        games: slice,
        categoryCounts: hzuraCatalog.categoryCounts,
        providers: hzuraCatalog.providers.slice(0, 120),
        pagination: { page, limit, total, total_pages: totalPages }
      });
    }
  }

  // Cold-start path: fetch just the requested page directly so response is fast
  try {
    const { r, data } = await fetchHzuraGamesPage({
      page,
      limit: Math.min(limit, 100),
      category: category && category !== "ALL" ? category : "",
      provider,
      search
    });
    if (!r.ok) {
      console.error("[HZURA games error]", r.status, data);
      return res.status(r.status).json({
        ok: false,
        error: (data && (data.message || data.error)) || `HZURA HTTP ${r.status}`,
        games: []
      });
    }

    const rawList = extractHzuraList(data);
    const games = rawList.map(normalizeHzuraGame).filter(Boolean).slice(0, allMode ? 100 : limit).map(toPublicHzuraGame);
    const pagination = (data && data.pagination) || { page, limit, total: games.length, total_pages: 1 };

    res.setHeader("Cache-Control", "public, max-age=60");
    return res.json({
      ok: true,
      source: "hzura-live",
      cacheReady: false,
      warming: hzuraCatalog.warming,
      total: Number(pagination.total || games.length),
      totalLoaded: games.length,
      games,
      providers: hzuraCatalog.providers.slice(0, 120),
      pagination
    });
  } catch (err) {
    const isAbort = err && (err.name === "AbortError" || /abort/i.test(String(err.message || "")));
    console.error("[HZURA games exception]", err && err.message);
    return res.status(504).json({
      ok: false,
      timeout: isAbort,
      error: isAbort ? "Провайдер игр отвечает слишком долго, попробуйте ещё раз" : (err && err.message ? err.message : "Ошибка загрузки игр"),
      games: []
    });
  }
});

function extractHzuraLaunchUrl(data) {
  if (!data || typeof data !== "object") return "";
  const candidates = [
    data.url,
    data.launchUrl,
    data.launch_url,
    data.game_url,
    data.gameUrl,
    data.data && data.data.url,
    data.data && data.data.launch_url,
    data.data && data.data.launchUrl,
    data.data && data.data.game_url
  ];
  for (const c of candidates) {
    const s = String(c || "").trim();
    if (/^https?:\/\//i.test(s)) return s;
  }
  return "";
}

const hzuraLaunchCache = new Map(); // key -> { url, mode, exp }
const HZURA_LAUNCH_CACHE_TTL_MS = 25000;

app.post('/api/hzura/launch', requireUser, async (req, res) => {
  try {
    if (!HZURA_API_KEY) {
      return res.status(503).json({ ok: false, error: "Игровой шлюз не настроен (HZURA_API_KEY)." });
    }
    const gameId = String((req.body && req.body.gameId) || "").trim();
    if (!gameId) {
      return res.status(400).json({ ok: false, error: "Не указан идентификатор игры." });
    }

    console.log("[HZURA launch req]", { uid: req.user.id, isTest: isTestUser(req.user), gameId, curr: HZURA_CURRENCY, base: HZURA_BASE_URL });
    const mode = (isTestUser(req.user) || (req.body && req.body.mode === "demo")) ? "demo" : "real";
    const device = req.body && req.body.device === "mobile" ? "mobile" : "desktop";
    const cacheKey = `${req.user.id}:${gameId}:${device}:${mode}`;
    const cached = hzuraLaunchCache.get(cacheKey);
    if (cached && Date.now() < cached.exp && cached.url) {
      return res.json({ ok: true, url: cached.url, mode: cached.mode, cached: true });
    }

    const tryLaunchWithCurrency = async (curr, timeoutMs) => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), timeoutMs);
      try {
        const resp = await fetch(`${HZURA_BASE_URL}/api/v1/casino/games/${encodeURIComponent(gameId)}/launch`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${HZURA_API_KEY}`,
            "Content-Type": "application/json",
            Accept: "application/json",
            Connection: "keep-alive"
          },
          body: JSON.stringify({
            player_id: `u_${req.user.id}`,
            currency: curr,
            device,
            mode,
            display_name: String(req.user.username || "Player").slice(0, 50),
            return_url: SITE_BASE_URL
          }),
          signal: ctrl.signal
        });
        const json = await resp.json().catch(() => null);
        return { resp, json, err: null };
      } catch (err) {
        return { resp: null, json: null, err };
      } finally {
        clearTimeout(timer);
      }
    };

    // Attempt 1 (fast 9s) + automatic retry on timeout/5xx
    let attempt = await tryLaunchWithCurrency(HZURA_CURRENCY, 9000);
    if (attempt.err || (attempt.resp && attempt.resp.status >= 500)) {
      attempt = await tryLaunchWithCurrency(HZURA_CURRENCY, 14000);
    }

    let r = attempt.resp;
    let data = attempt.json;
    let launchUrl = extractHzuraLaunchUrl(data);

    // Fallback currency RUB -> USD if provider rejects RUB
    if ((!r || !r.ok || !launchUrl) && HZURA_CURRENCY === "RUB" && data && (data.error === "unsupported_currency" || /currency/i.test(String(data.message || "")))) {
      const fb = await tryLaunchWithCurrency("USD", 10000);
      r = fb.resp;
      data = fb.json;
      launchUrl = extractHzuraLaunchUrl(data);
    }

    if (!r || !r.ok || !launchUrl) {
      const status = r ? r.status : 504;
      console.error("[HZURA launch]", status, data || (attempt.err && attempt.err.message));
      const msg = (data && (data.message || data.error)) || (attempt.err ? "Провайдер не ответил вовремя. Попробуйте ещё раз." : "Провайдер не вернул ссылку на игру. Попробуйте другой слот.");
      return res.status(status >= 400 ? status : 502).json({ ok: false, error: msg });
    }

    hzuraLaunchCache.set(cacheKey, { url: launchUrl, mode, exp: Date.now() + HZURA_LAUNCH_CACHE_TTL_MS });
    if (hzuraLaunchCache.size > 500) hzuraLaunchCache.clear();

    return res.json({ ok: true, url: launchUrl, mode });
  } catch (err) {
    const isAbort = err && (err.name === "AbortError" || /abort/i.test(String(err.message || "")));
    console.error("[HZURA launch]", err && err.message);
    return res.status(isAbort ? 504 : 500).json({
      ok: false,
      timeout: isAbort,
      error: isAbort ? "Провайдер не ответил вовремя. Нажмите «Повторить»." : "Не удалось запустить игру. Попробуйте ещё раз."
    });
  }
});

app.post('/api/hzura/callback', async (req, res) => {
  try {
    if (!sql) return res.status(503).json({ error: 'service_unavailable' });

    const rawBody = typeof req.rawBody === 'string' ? req.rawBody : JSON.stringify(req.body || {});
    if (!isFromHzura(req.headers, rawBody, HZURA_CALLBACK_SECRET)) {
      return res.status(401).json({ error: 'invalid_request', message: 'Invalid signature' });
    }

    const {
      operation,
      player_id,
      currency,
      transaction_id,
      reference_transaction_id,
      amount,
      game_id
    } = req.body || {};

    const userId = parseInt(String(player_id || '').replace(/^u_/, ''), 10);
    if (!Number.isFinite(userId) || userId <= 0) {
      return res.status(404).json({ error: 'player_not_found', message: 'Unknown player_id' });
    }

    const uRows = await sql`SELECT * FROM users WHERE id = ${userId} LIMIT 1`;
    const u = uRows[0];
    if (!u) {
      return res.status(404).json({ error: 'player_not_found', message: 'Player not found' });
    }

    const cur = String(currency || HZURA_CURRENCY).toUpperCase();
    const getTotalBalStr = (userRow) => {
      const totalRub = getEffectiveBalanceRub(userRow);
      return rubToHzura(totalRub, cur).toFixed(2);
    };

    if (operation === 'BALANCE') {
      return res.status(200).json({ balance: getTotalBalStr(u) });
    }

    const txId = String(transaction_id || '').trim();
    if (!txId) {
      return res.status(400).json({ error: 'invalid_request', message: 'Missing transaction_id' });
    }

    const existingTx = await sql`SELECT * FROM hzura_transactions WHERE tx_id = ${txId} LIMIT 1`;
    if (existingTx[0]) {
      if (existingTx[0].status === 'pre_rolled_back' && operation === 'DEBIT') {
        return res.status(400).json({ error: 'invalid_request', message: 'Already rolled back' });
      }
      return res.status(200).json({ balance: existingTx[0].balance_after, transaction_id: txId });
    }

    const amtNum = Number(amount || 0);
    const amtRub = hzuraToRub(amtNum, cur);

    if (operation === 'DEBIT' && isTestUser(u)) {
      if (Number(u.is_banned || 0) === 1) {
        return res.status(403).json({ error: 'player_blocked', message: 'Account is blocked' });
      }
      const curTestBal = Math.max(0, Number(u.test_balance || 0));
      if (amtRub > curTestBal) {
        return res.status(409).json({ error: 'insufficient_balance', message: 'Test balance is too low' });
      }
      const upd = await sql`
        UPDATE users
        SET test_balance = ROUND((test_balance - ${amtRub})::numeric, 2)
        WHERE id = ${userId} AND test_balance >= ${amtRub}
        RETURNING *
      `;
      if (!upd[0]) {
        return res.status(409).json({ error: 'insufficient_balance', message: 'Test balance is too low' });
      }
      const balStr = getTotalBalStr(upd[0]);
      await sql`
        INSERT INTO hzura_transactions (tx_id, user_id, operation, amount_rub, currency, balance_after, status, created_at)
        VALUES (${txId}, ${userId}, 'DEBIT_TEST', ${amtRub}, ${cur}, ${balStr}, 'test_sandbox', ${nowFormatted()})
        ON CONFLICT (tx_id) DO NOTHING
      `.catch(() => {});
      return res.status(200).json({ balance: balStr, transaction_id: txId, test_sandbox: true });
    }
    if (operation === 'CREDIT' && isTestUser(u)) {
      const upd = amtRub > 0
        ? await sql`
            UPDATE users
            SET test_balance = ROUND((test_balance + ${amtRub})::numeric, 2)
            WHERE id = ${userId}
            RETURNING *
          `
        : [u];
      const nextU = upd[0] || u;
      const balStr = getTotalBalStr(nextU);
      await sql`
        INSERT INTO hzura_transactions (tx_id, user_id, operation, amount_rub, currency, balance_after, status, created_at)
        VALUES (${txId}, ${userId}, 'CREDIT_TEST', ${amtRub}, ${cur}, ${balStr}, 'test_sandbox', ${nowFormatted()})
        ON CONFLICT (tx_id) DO NOTHING
      `.catch(() => {});
      return res.status(200).json({ balance: balStr, transaction_id: txId, test_sandbox: true });
    }
    if (operation === 'ROLLBACK' && isTestUser(u)) {
      const refId = String(reference_transaction_id || '').trim();
      const refRows = refId ? await sql`SELECT * FROM hzura_transactions WHERE tx_id = ${refId} LIMIT 1` : [];
      const refTx = refRows[0];
      let nextU = u;
      if (refTx && refTx.operation === 'DEBIT_TEST' && refTx.status === 'test_sandbox') {
        const refundRub = Number(refTx.amount_rub || 0);
        if (refundRub > 0) {
          const upd = await sql`
            UPDATE users SET test_balance = ROUND((test_balance + ${refundRub})::numeric, 2) WHERE id = ${userId} RETURNING *
          `;
          nextU = upd[0] || u;
        }
        await sql`UPDATE hzura_transactions SET status = 'rolled_back' WHERE tx_id = ${refId}`.catch(() => {});
      }
      const balStr = getTotalBalStr(nextU);
      await sql`
        INSERT INTO hzura_transactions (tx_id, ref_tx_id, user_id, operation, amount_rub, currency, balance_after, status, created_at)
        VALUES (${txId}, ${refId}, ${userId}, 'ROLLBACK_TEST', ${amtRub}, ${cur}, ${balStr}, 'test_sandbox', ${nowFormatted()})
        ON CONFLICT (tx_id) DO NOTHING
      `.catch(() => {});
      return res.status(200).json({ balance: balStr, transaction_id: txId, test_sandbox: true });
    }
    if (operation === 'DEBIT') {
      if (Number(u.is_banned || 0) === 1) {
        return res.status(403).json({ error: 'player_blocked', message: 'Account is blocked' });
      }
      let nextUser = u;
      if (amtRub > 0) {
        const updDebit = await sql`
          UPDATE users
          SET real_balance = ROUND((real_balance - ${amtRub})::numeric, 2)
          WHERE id = ${userId}
            AND COALESCE(is_banned, 0) = 0
            AND real_balance >= ${amtRub}
          RETURNING *
        `;
        if (!updDebit || updDebit.length === 0) {
          return res.status(409).json({ error: 'insufficient_balance', message: 'Bonus balance cannot be used in slots/live; real balance is too low' });
        }
        const wRes = await addWagerProgress(userId, amtRub);
        nextUser = (wRes && wRes.user) ? wRes.user : updDebit[0];
      }
      const balStr = getTotalBalStr(nextUser);
      await sql`
        INSERT INTO hzura_transactions (tx_id, user_id, operation, amount_rub, currency, balance_after, status, created_at)
        VALUES (${txId}, ${userId}, 'DEBIT', ${amtRub}, ${cur}, ${balStr}, 'applied', ${nowFormatted()})
        ON CONFLICT (tx_id) DO NOTHING
      `;
      return res.status(200).json({ balance: balStr, transaction_id: txId });
    }

    if (operation === 'CREDIT') {
      let nextUser = u;
      if (amtRub > 0) {
        const upd = await sql`
          UPDATE users
          SET real_balance = ROUND((real_balance + ${amtRub})::numeric, 2),
              total_won = ROUND((total_won + ${amtRub})::numeric, 2),
              games_played = games_played + 1
          WHERE id = ${userId} RETURNING *
        `;
        nextUser = upd[0] || u;
        const hzMeta = hzuraCatalog.byId.get(String(game_id || '').trim());
        await recordWinToFeed(u.username, hzMeta ? hzMeta.name : String(game_id || 'Слоты'), amtRub, '4', userId).catch(() => {});
      }
      const balStr = getTotalBalStr(nextUser);
      await sql`
        INSERT INTO hzura_transactions (tx_id, user_id, operation, amount_rub, currency, balance_after, status, created_at)
        VALUES (${txId}, ${userId}, 'CREDIT', ${amtRub}, ${cur}, ${balStr}, 'applied', ${nowFormatted()})
        ON CONFLICT (tx_id) DO NOTHING
      `;
      return res.status(200).json({ balance: balStr, transaction_id: txId });
    }

    if (operation === 'ROLLBACK') {
      const refId = String(reference_transaction_id || '').trim();
      const refRows = refId
        ? await sql`SELECT * FROM hzura_transactions WHERE tx_id = ${refId} LIMIT 1`
        : [];
      const refTx = refRows[0];

      let nextUser = u;
      if (refTx && refTx.operation === 'DEBIT' && refTx.status === 'applied') {
        const refundRub = Number(refTx.amount_rub || 0);
        if (refundRub > 0) {
          const upd = await sql`
            UPDATE users
            SET real_balance = ROUND((real_balance + ${refundRub})::numeric, 2)
            WHERE id = ${userId} RETURNING *
          `;
          nextUser = upd[0] || u;
        }
        await sql`UPDATE hzura_transactions SET status = 'rolled_back' WHERE tx_id = ${refId}`;
      } else if (refId && !refTx) {
        const curBalStr = getTotalBalStr(u);
        await sql`
          INSERT INTO hzura_transactions (tx_id, user_id, operation, amount_rub, currency, balance_after, status, created_at)
          VALUES (${refId}, ${userId}, 'DEBIT', 0, ${cur}, ${curBalStr}, 'pre_rolled_back', ${nowFormatted()})
          ON CONFLICT (tx_id) DO NOTHING
        `;
      }

      const balStr = getTotalBalStr(nextUser);
      await sql`
        INSERT INTO hzura_transactions (tx_id, ref_tx_id, user_id, operation, amount_rub, currency, balance_after, status, created_at)
        VALUES (${txId}, ${refId}, ${userId}, 'ROLLBACK', ${amtRub}, ${cur}, ${balStr}, 'applied', ${nowFormatted()})
        ON CONFLICT (tx_id) DO NOTHING
      `;
      return res.status(200).json({ balance: balStr, transaction_id: txId });
    }

    return res.status(400).json({ error: 'invalid_request', message: 'Unknown operation' });
  } catch (err) {
    console.error('[HZURA callback]', err && err.message);
    return res.status(500).json({ error: 'internal_error' });
  }
});

app.get('/', sendSafeIndexHtml);

app.post('/api/admin/cashback-credit', requireAdmin, async (req, res) => {
  try {
    const uid = Number((req.body && req.body.userId) || 0);
    const amount = +Number((req.body && req.body.amount) || 0).toFixed(2);
    if (!uid || !Number.isFinite(amount) || amount <= 0) {
      return res.status(400).json({ ok: false, error: 'Укажите userId и положительную amount' });
    }
    const rows = await sql`
      UPDATE users
      SET real_balance = ROUND((real_balance + ${amount})::numeric, 2)
      WHERE id = ${uid} RETURNING *
    `;
    if (!rows[0]) return res.status(404).json({ ok: false, error: 'Игрок не найден' });
    await pushUserNotification(uid, 'Кэшбэк зачислен', `+${amount.toFixed(2)} ₽ зачислены на реальный баланс без отыгрыша.`);
    res.json({ ok: true, amount, wagerRequiredAdd: 0, user: formatUserPayload(rows[0], false) });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Ошибка начисления кэшбэка' });
  }
});

app.get('/api/health', (req, res) => {
  res.json({ ok: true, db: Boolean(sql), ts: Date.now() });
});

const PORT = process.env.PORT || 3000;
initDb()
  .then(async () => {
    await restoreAlwaysWinUserFromDb();
    await restoreGlobalCrashFromDb();
    setInterval(() => { finalizeExpiredTournaments().catch(() => {}); }, 60000);
    


app.post('/api/runes/buy', requireUser, async (req, res) => {
  try {
    const qty = Number((req.body && req.body.count) || 1) === 3 ? 3 : 1;
    const price = qty === 3 ? 50 : 19.99;
    const spent = await spendUserBalance(req.user.id, price);
    if (!spent.ok) return res.status(400).json({ ok: false, error: spent.error });

    const keysPool = ['fire', 'shadow', 'blood', 'abyss', 'winter'];
    const weights = [38, 28, 18, 11, 5];
    function pickKey() {
      const sum = weights.reduce((a, b) => a + b, 0);
      let r = Math.random() * sum;
      for (let i = 0; i < keysPool.length; i++) {
        r -= weights[i];
        if (r <= 0) return keysPool[i];
      }
      return 'fire';
    }
    const granted = [];
    let dFire = 0, dShadow = 0, dBlood = 0, dAbyss = 0, dWinter = 0;
    for (let i = 0; i < qty; i++) {
      const k = pickKey();
      granted.push(k);
      if (k === 'fire') dFire++;
      else if (k === 'shadow') dShadow++;
      else if (k === 'blood') dBlood++;
      else if (k === 'abyss') dAbyss++;
      else if (k === 'winter') dWinter++;
    }
    const upd = await sql`
      UPDATE users
      SET rune_fire = COALESCE(rune_fire, 0) + ${dFire},
          rune_shadow = COALESCE(rune_shadow, 0) + ${dShadow},
          rune_blood = COALESCE(rune_blood, 0) + ${dBlood},
          rune_abyss = COALESCE(rune_abyss, 0) + ${dAbyss},
          rune_winter = COALESCE(rune_winter, 0) + ${dWinter}
      WHERE id = ${req.user.id} RETURNING *
    `;
    await adjustCashbox(price).catch(() => {});
    return res.json({ ok: true, count: qty, price, keys: granted, user: formatUserPayload(upd[0]) });
  } catch (err) {
    return res.status(500).json({ ok: false, error: 'Ошибка покупки рун' });
  }
});

app.post('/api/altar/buy-rune', requireUser, async (req, res) => {
  try {
    const runeKey = String((req.body && req.body.runeKey) || '').trim();
    const qty = Math.max(1, Math.min(20, parseInt((req.body && req.body.count) || 1, 10) || 1));
    const colMap = {
      fire: 'rune_fire',
      shadow: 'rune_shadow',
      blood: 'rune_blood',
      abyss: 'rune_abyss',
      winter: 'rune_winter'
    };
    const col = colMap[runeKey];
    if (!col) return res.status(400).json({ ok: false, error: 'Неизвестная руна' });
    const priceRub = +(qty * 50).toFixed(2);
    const spent = await spendUserBalance(req.user.id, priceRub);
    if (!spent.ok) return res.status(400).json({ ok: false, error: spent.error });
    const upd = await sql`
      UPDATE users
      SET rune_fire = rune_fire + ${runeKey === 'fire' ? qty : 0},
          rune_shadow = rune_shadow + ${runeKey === 'shadow' ? qty : 0},
          rune_blood = rune_blood + ${runeKey === 'blood' ? qty : 0},
          rune_abyss = rune_abyss + ${runeKey === 'abyss' ? qty : 0},
          rune_winter = rune_winter + ${runeKey === 'winter' ? qty : 0}
      WHERE id = ${req.user.id} RETURNING *
    `;
    await adjustCashbox(priceRub).catch(() => {});
    return res.json({ ok: true, runeKey, count: qty, priceRub, user: formatUserPayload(upd[0]) });
  } catch (err) {
    return res.status(500).json({ ok: false, error: 'Ошибка покупки руны' });
  }
});


app.listen(PORT, () => {
      console.log('ONEX Full Server v7 (Neon + Buff + Advent + Notifs + Missions) running on port ' + PORT);
      startDepositBotPolling(sql);
    });
  })
  .catch((err) => {
    console.error('Failed to initialize server:', err);
    process.exit(1);
  });
