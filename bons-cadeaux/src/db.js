// Base de données SQLite (module intégré à Node 22+). Montants stockés en centimes.
const { DatabaseSync } = require('node:sqlite');
const path = require('node:path');
const fs = require('node:fs');

const file = process.env.DATABASE_PATH || path.join(__dirname, '..', 'data', 'offrio.db');
if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });

const db = new DatabaseSync(file);
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS merchants (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  tagline TEXT DEFAULT '',
  color TEXT DEFAULT '#b4234a',
  logo_url TEXT DEFAULT '',
  currency TEXT DEFAULT 'EUR',
  amounts TEXT DEFAULT '50,100,150,200',
  allow_custom INTEGER DEFAULT 1,
  min_amount INTEGER DEFAULT 2000,
  max_amount INTEGER DEFAULT 100000,
  expiry_months INTEGER DEFAULT 12,
  terms TEXT DEFAULT '',
  contact_email TEXT DEFAULT '',
  website TEXT DEFAULT '',
  stripe_account_id TEXT,
  plan TEXT DEFAULT 'commission',
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  merchant_id INTEGER NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT DEFAULT '',
  price INTEGER NOT NULL,
  active INTEGER DEFAULT 1,
  position INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  merchant_id INTEGER NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
  reference TEXT NOT NULL UNIQUE,
  stripe_session_id TEXT,
  subtotal INTEGER NOT NULL,
  discount INTEGER DEFAULT 0,
  total INTEGER NOT NULL,
  platform_fee INTEGER DEFAULT 0,
  currency TEXT DEFAULT 'EUR',
  status TEXT DEFAULT 'pending',
  purchaser_name TEXT,
  purchaser_email TEXT,
  payload TEXT NOT NULL,
  promo_code TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  paid_at TEXT
);
CREATE TABLE IF NOT EXISTS gift_cards (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  merchant_id INTEGER NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
  order_id INTEGER REFERENCES orders(id),
  product_id INTEGER REFERENCES products(id),
  code TEXT NOT NULL UNIQUE,
  title TEXT,
  initial_amount INTEGER NOT NULL,
  balance INTEGER NOT NULL,
  currency TEXT DEFAULT 'EUR',
  design TEXT DEFAULT 'rose',
  recipient_name TEXT,
  recipient_email TEXT,
  purchaser_name TEXT,
  purchaser_email TEXT,
  message TEXT,
  deliver_at TEXT,
  delivered_at TEXT,
  expires_at TEXT,
  reminder_sent INTEGER DEFAULT 0,
  complimentary INTEGER DEFAULT 0,
  status TEXT DEFAULT 'active',
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  gift_card_id INTEGER NOT NULL REFERENCES gift_cards(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  amount INTEGER NOT NULL,
  balance_after INTEGER NOT NULL,
  note TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS promo_codes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  merchant_id INTEGER NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  percent_off INTEGER DEFAULT 0,
  amount_off INTEGER DEFAULT 0,
  max_uses INTEGER DEFAULT 0,
  uses INTEGER DEFAULT 0,
  expires_at TEXT,
  active INTEGER DEFAULT 1,
  UNIQUE (merchant_id, code)
);
CREATE TABLE IF NOT EXISTS emails (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  merchant_id INTEGER,
  gift_card_id INTEGER,
  to_addr TEXT NOT NULL,
  subject TEXT NOT NULL,
  html TEXT NOT NULL,
  status TEXT DEFAULT 'queued',
  error TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_cards_merchant ON gift_cards(merchant_id);
CREATE INDEX IF NOT EXISTS idx_orders_merchant ON orders(merchant_id);
`);

const one = (sql, ...p) => db.prepare(sql).get(...p);
const all = (sql, ...p) => db.prepare(sql).all(...p);
const run = (sql, ...p) => db.prepare(sql).run(...p);

function tx(fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const r = fn(); db.exec('COMMIT'); return r; }
  catch (err) { db.exec('ROLLBACK'); throw err; }
}

module.exports = { db, one, all, run, tx };
