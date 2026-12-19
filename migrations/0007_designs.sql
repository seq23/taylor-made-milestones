-- Heavenly Hello design library (/admin/designs). Additive only: one new table, nothing existing is touched.
-- A design is never deleted: it is retired (hidden) and can be restored, so an old order can always find its art.
-- source: library (code-drawn) | upload (Brittny's own) | ai.  status: draft (waiting for her OK) | live | retired.
-- occasions: ",birthday,easter," (slugs from the occasions table) so one design can carry several.
CREATE TABLE card_designs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'upload',
  style TEXT NOT NULL,
  occasions TEXT NOT NULL DEFAULT ',',
  status TEXT NOT NULL DEFAULT 'draft',
  prev_status TEXT,
  pinned INTEGER NOT NULL DEFAULT 0,
  sort INTEGER NOT NULL DEFAULT 0,
  front_key TEXT NOT NULL,
  back_key TEXT,
  front_type TEXT NOT NULL,
  back_type TEXT,
  width INTEGER,
  height INTEGER,
  warning TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  retired_at TEXT
);
CREATE INDEX card_designs_status ON card_designs(status, source);
