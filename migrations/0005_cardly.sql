-- Heavenly Hello cards: one row per paid card that goes to Cardly (print and mail). Additive only.
-- status: waiting | needs_art_ok | no_credit | held | placing | placed | printed | mailed | failed | hand_mailed
CREATE TABLE card_prints (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  card_id INTEGER NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'waiting',
  reason TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  next_at TEXT, locked_until TEXT,
  art_id TEXT, preview_card_url TEXT, preview_envelope_url TEXT,
  art_ok_at TEXT,
  cardly_order_id TEXT, credit_cost REAL,
  dispatch_date TEXT, arrive_min TEXT, arrive_max TEXT,
  place_started_at TEXT,
  placed_at TEXT, printed_at TEXT, shipped_at TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX card_prints_status ON card_prints(status);
