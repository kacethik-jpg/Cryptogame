-- База Кротомайнера (Cloudflare D1)
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,          -- Telegram user id
  name TEXT,
  lang TEXT DEFAULT 'en',
  premium INTEGER DEFAULT 0,
  ref_by INTEGER,                  -- кто пригласил
  chat_ok INTEGER DEFAULT 0,       -- нажал /start, боту можно писать
  blocked INTEGER DEFAULT 0,       -- заблокировал бота
  ntf INTEGER DEFAULT 1,           -- напоминания включены
  total REAL DEFAULT 0,            -- добыто всего (проверено сервером)
  bal REAL DEFAULT 0,
  pph REAL DEFAULT 0,
  layer INTEGER DEFAULT 0,
  state TEXT,                      -- сохранение игры целиком (JSON)
  saved_at INTEGER DEFAULT 0,      -- мс
  last_seen INTEGER DEFAULT 0,
  next_energy INTEGER DEFAULT 0,
  next_offline INTEGER DEFAULT 0,
  streak INTEGER DEFAULT 0,
  notified_at INTEGER DEFAULT 0,
  notified_day TEXT,
  notified_cnt INTEGER DEFAULT 0,
  sus INTEGER DEFAULT 0,           -- сколько раз сервер обрезал подозрительный прирост
  pending REAL DEFAULT 0,          -- бонусы, которые надо выдать при следующей синхронизации
  week TEXT,                       -- текущая неделя лиги (дата понедельника)
  league INTEGER DEFAULT 0,
  grp INTEGER DEFAULT 0,
  wstart REAL DEFAULT 0,           -- total на начало недели
  lgres TEXT,                      -- итог прошлой недели для показа в игре (JSON)
  perks TEXT DEFAULT '{}',         -- покупки за Stars: {"turbo": до какого мс, "gold": 1, "sk_neon": 1, ...}
  stars INTEGER DEFAULT 0,         -- сколько Stars потратил всего
  ads_total INTEGER DEFAULT 0,     -- досмотренных роликов по данным Adsgram
  ads_seen INTEGER DEFAULT 0,      -- сколько из них уже учтено защитой от накрутки
  wallet TEXT,                     -- TON-кошелёк для аирдропа (из TON Connect, вид 0:abc…)
  created_at INTEGER
);
CREATE INDEX IF NOT EXISTS users_ref ON users(ref_by);
CREATE INDEX IF NOT EXISTS users_notify ON users(chat_ok, blocked, ntf, last_seen);

CREATE TABLE IF NOT EXISTS league_scores (
  week TEXT, league INTEGER, grp INTEGER, user_id INTEGER, mined REAL DEFAULT 0,
  PRIMARY KEY (week, user_id)
);
CREATE INDEX IF NOT EXISTS ls_group ON league_scores(week, league, grp, mined);

-- платежи Telegram Stars (charge_id — номер платежа от Telegram, нужен для возврата)
CREATE TABLE IF NOT EXISTS payments (
  charge_id TEXT PRIMARY KEY, user_id INTEGER, item TEXT, stars INTEGER, amount REAL DEFAULT 0,
  created_at INTEGER, refunded INTEGER DEFAULT 0
);
CREATE INDEX IF NOT EXISTS pay_user ON payments(user_id, created_at);
