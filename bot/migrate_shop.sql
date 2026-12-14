-- Только если база уже создана старым schema.sql (до магазина). Для новой базы не нужно.
-- wrangler d1 execute krot --remote --file=migrate_shop.sql
ALTER TABLE users ADD COLUMN perks TEXT DEFAULT '{}';
ALTER TABLE users ADD COLUMN stars INTEGER DEFAULT 0;
ALTER TABLE users ADD COLUMN ads_total INTEGER DEFAULT 0;
ALTER TABLE users ADD COLUMN ads_seen INTEGER DEFAULT 0;
ALTER TABLE users ADD COLUMN wallet TEXT;
CREATE TABLE IF NOT EXISTS payments (
  charge_id TEXT PRIMARY KEY, user_id INTEGER, item TEXT, stars INTEGER, amount REAL DEFAULT 0,
  created_at INTEGER, refunded INTEGER DEFAULT 0
);
CREATE INDEX IF NOT EXISTS pay_user ON payments(user_id, created_at);
