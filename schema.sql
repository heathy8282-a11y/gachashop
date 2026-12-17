CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  credits INTEGER NOT NULL DEFAULT 0,
  ip TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS prizes (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  emoji TEXT NOT NULL,
  color TEXT NOT NULL,
  win_rate REAL NOT NULL,
  stock INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS machine_state (
  user_id TEXT PRIMARY KEY,
  layout TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS plays (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  x REAL NOT NULL,
  slot INTEGER,
  prize_id TEXT,
  win INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS wins (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  prize_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'stored',
  shipment_id INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_wins_user ON wins(user_id);

CREATE TABLE IF NOT EXISTS ad_views (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  claimed_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_ad_user ON ad_views(user_id, claimed_at);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  amount INTEGER NOT NULL,
  credits INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  payment_key TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS shipments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  zipcode TEXT NOT NULL,
  address TEXT NOT NULL,
  address2 TEXT,
  memo TEXT,
  status TEXT NOT NULL DEFAULT 'requested',
  tracking TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS free_claims (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  claimed_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_free_user ON free_claims(user_id, claimed_at);

INSERT OR IGNORE INTO prizes (id, name, emoji, color, win_rate, stock) VALUES
  ('bear',    '꿀곰이',     '🐻', '#e0a96d', 0.10, 30),
  ('bunny',   '솜토끼',     '🐰', '#f7c6d9', 0.10, 30),
  ('cat',     '낮잠냥',     '🐱', '#ffd27f', 0.10, 30),
  ('pup',     '멍뭉이',     '🐶', '#c9b29b', 0.10, 30),
  ('penguin', '펭펭',       '🐧', '#a7c7e7', 0.08, 20),
  ('fox',     '여우비',     '🦊', '#ff9f68', 0.08, 20),
  ('panda',   '대나무판다', '🐼', '#e8e8e8', 0.05, 10),
  ('frog',    '개굴왕자',   '🐸', '#9ee09e', 0.05, 10);
