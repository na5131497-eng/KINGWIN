const express = require('express');
const path = require('path');
const { Pool } = require('pg');

const app = express();
app.use(express.json());
app.use(express.static(__dirname));

// Neon PostgreSQL connection (set DATABASE_URL in Render Environment Variables)
const pool = process.env.DATABASE_URL
  ? new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } })
  : null;

async function initDB() {
  if (!pool) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      password TEXT NOT NULL,
      real_balance NUMERIC DEFAULT 0,
      bonus_balance NUMERIC DEFAULT 0,
      xp INTEGER DEFAULT 12560,
      spins INTEGER DEFAULT 1,
      created_at TIMESTAMP DEFAULT NOW()
    );
  `);
  console.log('Neon DB tables ready');
}
initDB().catch(console.error);

// ===== REALTIME ONLINE TRACKER =====
const activeSessions = new Map();
app.post('/api/online/ping', (req, res) => {
  const sid = (req.body && req.body.sid) || req.ip;
  const now = Date.now();
  activeSessions.set(sid, now);
  for (const [k, ts] of activeSessions.entries()) {
    if (now - ts > 15000) activeSessions.delete(k);
  }
  res.json({ online: Math.max(1, activeSessions.size) });
});

// ===== AUTH (REGISTER / LOGIN) =====
app.post('/api/auth/register', async (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) return res.status(400).json({ error: 'Missing fields' });
  if (!pool) return res.json({ user: { username, real_balance: 0, bonus_balance: 0, xp: 12560 } });
  try {
    const q = await pool.query(
      'INSERT INTO users (username, password) VALUES ($1, $2) ON CONFLICT (username) DO UPDATE SET username = EXCLUDED.username RETURNING id, username, real_balance, bonus_balance, xp, spins',
      [username, password]
    );
    res.json({ user: q.rows[0] });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/auth/login', async (req, res) => {
  const { username, password } = req.body || {};
  if (!pool) return res.json({ user: { username, real_balance: 0, bonus_balance: 0, xp: 12560 } });
  try {
    const q = await pool.query(
      'SELECT id, username, real_balance, bonus_balance, xp, spins FROM users WHERE username = $1 AND password = $2',
      [username, password]
    );
    if (!q.rows.length) return res.status(401).json({ error: 'Invalid credentials' });
    res.json({ user: q.rows[0] });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log('ONEX server running on port ' + PORT));
