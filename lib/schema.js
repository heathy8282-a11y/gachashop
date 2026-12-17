// DB 테이블 정의: 사이트가 처음 요청을 받을 때 자동으로 만들어집니다.
export const SCHEMA = [
  "CREATE TABLE IF NOT EXISTS users (\n  id TEXT PRIMARY KEY,\n  credits INTEGER NOT NULL DEFAULT 0,\n  ip TEXT,\n  created_at INTEGER NOT NULL\n)",
  "CREATE TABLE IF NOT EXISTS prizes (\n  id TEXT PRIMARY KEY,\n  name TEXT NOT NULL,\n  emoji TEXT NOT NULL,\n  color TEXT NOT NULL,\n  win_rate REAL NOT NULL,\n  stock INTEGER NOT NULL DEFAULT 0,\n  active INTEGER NOT NULL DEFAULT 1\n)",
  "CREATE TABLE IF NOT EXISTS machine_state (\n  user_id TEXT PRIMARY KEY,\n  layout TEXT NOT NULL\n)",
  "CREATE TABLE IF NOT EXISTS plays (\n  id INTEGER PRIMARY KEY AUTOINCREMENT,\n  user_id TEXT NOT NULL,\n  x REAL NOT NULL,\n  slot INTEGER,\n  prize_id TEXT,\n  win INTEGER NOT NULL,\n  created_at INTEGER NOT NULL\n)",
  "CREATE TABLE IF NOT EXISTS wins (\n  id INTEGER PRIMARY KEY AUTOINCREMENT,\n  user_id TEXT NOT NULL,\n  prize_id TEXT NOT NULL,\n  status TEXT NOT NULL DEFAULT 'stored',\n  shipment_id INTEGER,\n  created_at INTEGER NOT NULL\n)",
  "CREATE INDEX IF NOT EXISTS idx_wins_user ON wins(user_id)",
  "CREATE TABLE IF NOT EXISTS ad_views (\n  id TEXT PRIMARY KEY,\n  user_id TEXT NOT NULL,\n  started_at INTEGER NOT NULL,\n  claimed_at INTEGER\n)",
  "CREATE INDEX IF NOT EXISTS idx_ad_user ON ad_views(user_id, claimed_at)",
  "CREATE TABLE IF NOT EXISTS orders (\n  id TEXT PRIMARY KEY,\n  user_id TEXT NOT NULL,\n  amount INTEGER NOT NULL,\n  credits INTEGER NOT NULL,\n  status TEXT NOT NULL DEFAULT 'pending',\n  payment_key TEXT,\n  created_at INTEGER NOT NULL\n)",
  "CREATE TABLE IF NOT EXISTS shipments (\n  id INTEGER PRIMARY KEY AUTOINCREMENT,\n  user_id TEXT NOT NULL,\n  name TEXT NOT NULL,\n  phone TEXT NOT NULL,\n  zipcode TEXT NOT NULL,\n  address TEXT NOT NULL,\n  address2 TEXT,\n  memo TEXT,\n  status TEXT NOT NULL DEFAULT 'requested',\n  tracking TEXT,\n  created_at INTEGER NOT NULL\n)",
  "CREATE TABLE IF NOT EXISTS free_claims (\n  id INTEGER PRIMARY KEY AUTOINCREMENT,\n  user_id TEXT NOT NULL,\n  claimed_at INTEGER NOT NULL\n)",
  "CREATE INDEX IF NOT EXISTS idx_free_user ON free_claims(user_id, claimed_at)",
  "INSERT OR IGNORE INTO prizes (id, name, emoji, color, win_rate, stock) VALUES\n  ('bear',    '꿀곰이',     '🐻', '#e0a96d', 0.10, 30),\n  ('bunny',   '솜토끼',     '🐰', '#f7c6d9', 0.10, 30),\n  ('cat',     '낮잠냥',     '🐱', '#ffd27f', 0.10, 30),\n  ('pup',     '멍뭉이',     '🐶', '#c9b29b', 0.10, 30),\n  ('penguin', '펭펭',       '🐧', '#a7c7e7', 0.08, 20),\n  ('fox',     '여우비',     '🦊', '#ff9f68', 0.08, 20),\n  ('panda',   '대나무판다', '🐼', '#e8e8e8', 0.05, 10),\n  ('frog',    '개굴왕자',   '🐸', '#9ee09e', 0.05, 10)"
];

let ready = null;
export function ensureSchema(env) {
  ready ??= env.DB.batch(SCHEMA.map((s) => env.DB.prepare(s))).catch((e) => {
    ready = null;
    throw e;
  });
  return ready;
}
