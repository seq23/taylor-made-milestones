-- Additive only. Money is integer cents. Times are ISO-8601 UTC strings.
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
-- every change Brittany makes in Settings, dated (never holds a password or secret)
CREATE TABLE settings_log (id INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT NOT NULL, old_value TEXT, new_value TEXT, changed_at TEXT NOT NULL);

-- Categories are rows she can add, rename, hide and reorder in /admin/products (never a fixed list in code).
CREATE TABLE categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  sort INTEGER NOT NULL DEFAULT 100,
  active INTEGER NOT NULL DEFAULT 1,
  market_high_cents INTEGER                 -- typical top local price for this kind of item; the quote helper warns above it (null = no check)
);

CREATE TABLE items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  category TEXT NOT NULL,            -- a categories.slug
  kind TEXT NOT NULL,                -- checkout | quote | pickup_quote
  blurb TEXT NOT NULL DEFAULT '',
  config_json TEXT NOT NULL DEFAULT '{}', -- {lines:[{key,label,unit_cents,qty_default,qty_min,qty_max,options:[{id,label,delta_cents}],tiers:[{qty,cents}]}], min_px, text_label}
  lead_days INTEGER NOT NULL DEFAULT 5,
  active INTEGER NOT NULL DEFAULT 1,
  sort INTEGER NOT NULL DEFAULT 100,
  customizable INTEGER NOT NULL DEFAULT 1,   -- shows "Customize this" on the product page
  seasons TEXT NOT NULL DEFAULT '',          -- comma list: christmas,valentines,mothers-day,graduation,memorial,football,thanksgiving
  ship_class TEXT NOT NULL DEFAULT 'small',  -- small | medium | large (flat shipping) | quote (tables and trays: shipping by quote)
  heavy INTEGER NOT NULL DEFAULT 0,          -- tables, trays, blankets, bundles: earlier holiday order-by date
  photo_key TEXT                             -- R2 key of the product photo she uploaded (null = placeholder)
);

CREATE TABLE occasions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,                -- generic | holiday
  rule TEXT,                         -- fixed:MM-DD | nth:M:weekday:n | easter  (holidays)
  cutoff_days INTEGER NOT NULL DEFAULT 9,
  date_override TEXT,                -- YYYY-MM-DD, wins over the rule for the next occurrence only
  order_by_override TEXT,
  blurb TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1,
  sort INTEGER NOT NULL DEFAULT 100
);

CREATE TABLE orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,    -- short human reference, e.g. TMM-4F7K2Q
  kind TEXT NOT NULL,                -- custom | quote | card
  stage TEXT NOT NULL,               -- draft | awaiting_payment | paid | proof_sent | approved | in_production | ready | completed | quote_requested | quote_sent | cancelled
  draft_token_hash TEXT,
  delete_token_hash TEXT,
  customer_name TEXT, email TEXT, phone TEXT,
  item_id INTEGER, item_name TEXT,
  lines_json TEXT NOT NULL DEFAULT '[]',   -- priced lines, computed on the server
  need_by TEXT,                      -- YYYY-MM-DD
  rush INTEGER NOT NULL DEFAULT 0,
  rush_fee_cents INTEGER NOT NULL DEFAULT 0,
  ship_cents INTEGER NOT NULL DEFAULT 0,       -- flat shipping, set at checkout from the item's size class (0 for pickup)
  delivery TEXT,                     -- pickup | ship | funeral_home
  funeral_home_name TEXT, funeral_home_email TEXT,
  ship_json TEXT,
  words TEXT, notes TEXT,
  custom_json TEXT,                  -- /custom request: what the item is, who supplies it, colors, quantity, occasion, budget
  subtotal_cents INTEGER NOT NULL DEFAULT 0,
  total_cents INTEGER NOT NULL DEFAULT 0,
  paid_at TEXT,                      -- full payment received (always the whole total)
  terms_accepted_at TEXT, terms_version TEXT, photo_warrant_at TEXT,
  late_notice_accepted INTEGER NOT NULL DEFAULT 0,
  ai_disclosure_at TEXT,
  completed_at TEXT,                 -- starts the 1-year memorial file clock
  admin_notes TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX orders_need_by ON orders(need_by);
CREATE INDEX orders_stage ON orders(stage);

CREATE TABLE files (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL,
  card_id INTEGER,
  kind TEXT NOT NULL,                -- photo | proof | card_photo
  r2_key TEXT NOT NULL UNIQUE,
  filename TEXT, content_type TEXT NOT NULL, bytes INTEGER NOT NULL,
  width INTEGER, height INTEGER, low_res INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL, deleted_at TEXT
);
CREATE INDEX files_order ON files(order_id);

CREATE TABLE proofs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL,
  version INTEGER NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  view_token_hash TEXT NOT NULL UNIQUE,
  file_ids TEXT NOT NULL,            -- JSON array of files.id
  status TEXT NOT NULL,              -- sent | approved | changes_requested | superseded
  sent_at TEXT NOT NULL,
  approved_name TEXT, approved_at TEXT, changes_text TEXT, changes_at TEXT
);

-- Append-only evidence. Retention never touches this table.
CREATE TABLE approval_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL, proof_id INTEGER, card_id INTEGER,
  event TEXT NOT NULL,               -- terms_accepted | photo_warrant | proof_sent | proof_approved | changes_requested | card_approved | card_attested | late_notice | delete_requested
  name TEXT, detail_json TEXT, ip_hash TEXT, ua TEXT,
  at TEXT NOT NULL
);
CREATE INDEX approval_order ON approval_log(order_id);

CREATE TABLE payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL,
  kind TEXT NOT NULL,                -- order | card (always the full amount)
  amount_cents INTEGER NOT NULL,
  status TEXT NOT NULL,              -- pending | paid | failed
  provider TEXT,                     -- stripe | local-test
  link_token_hash TEXT UNIQUE,       -- the emailed pay link
  provider_session_id TEXT,
  provider_payment_id TEXT,
  created_at TEXT NOT NULL, paid_at TEXT
);
CREATE INDEX payments_order ON payments(order_id);

CREATE TABLE cards (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL,
  position INTEGER NOT NULL,
  occasion_id INTEGER, occasion_name TEXT,
  loved_one TEXT, recipient_calls_them TEXT, recipient TEXT, they_call_recipient TEXT, relationship TEXT,
  memories_json TEXT, tone TEXT, how_they_talked TEXT,
  recipient_minor INTEGER NOT NULL DEFAULT 0,
  drafts_json TEXT NOT NULL DEFAULT '[]',
  draft_count INTEGER NOT NULL DEFAULT 0,
  turns_json TEXT,                   -- current working text (editable until approved)
  sender_name TEXT, back_line TEXT,
  address_json TEXT,
  approved_turns_json TEXT, approved_hash TEXT, approved_at TEXT, -- snapshot at payment time; this is what prints
  attest_family INTEGER NOT NULL DEFAULT 0, attest_welcome INTEGER NOT NULL DEFAULT 0, attest_read INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'draft', -- draft | paid | printed | mailed
  mailed_at TEXT, text_deleted_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX cards_order ON cards(order_id);

CREATE TABLE outbox (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  to_addr TEXT NOT NULL, subject TEXT NOT NULL, body TEXT NOT NULL,
  kind TEXT NOT NULL, order_id INTEGER,
  status TEXT NOT NULL,              -- unsent | sent
  error TEXT, provider_id TEXT,
  created_at TEXT NOT NULL, sent_at TEXT
);

CREATE TABLE rate_limits (
  key TEXT PRIMARY KEY, count INTEGER NOT NULL, window_start INTEGER NOT NULL, locked_until INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE job_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT, job TEXT NOT NULL, ran_at TEXT NOT NULL, summary TEXT
);

-- Owner password: ONE row, only a slow hash. A second "create password" can never overwrite it (INSERT OR IGNORE on id=1).
CREATE TABLE owner_auth (id INTEGER PRIMARY KEY CHECK (id=1), hash TEXT NOT NULL, updated_at TEXT NOT NULL);
-- One-time reset links: only the hash of the link's token is stored.
CREATE TABLE reset_tokens (token_hash TEXT PRIMARY KEY, expires_at TEXT NOT NULL, used_at TEXT);

-- Policy pages: markdown with {{tokens}}; every saved edit is a new row in policy_versions (restore = save an old one as new).
CREATE TABLE policies (slug TEXT PRIMARY KEY, title TEXT NOT NULL, body_md TEXT NOT NULL, version INTEGER NOT NULL, updated_at TEXT NOT NULL, effective_date TEXT NOT NULL);
CREATE TABLE policy_versions (id INTEGER PRIMARY KEY AUTOINCREMENT, slug TEXT NOT NULL, version INTEGER NOT NULL, title TEXT NOT NULL, body_md TEXT NOT NULL, saved_at TEXT NOT NULL, effective_date TEXT NOT NULL, note TEXT, UNIQUE(slug, version));
