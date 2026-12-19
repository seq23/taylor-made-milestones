-- Editable page text and Allona photo attachments (/admin/text). Additive only: two new tables, nothing existing is touched.
-- site_text: one row per line Brittny has changed. NO row means "show today's text from the code", so the pages never go blank.
-- Undoing a change back to the standard text deletes the row (the previous value was "no row").
CREATE TABLE site_text (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
-- A photo Brittny attached while asking Allona (or on the Home page screen) waits here, checked and stored, until a proposal
-- points at it. Nothing public reads this table; the photo only goes live when she presses Apply on a proposal.
CREATE TABLE staged_photos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  convo TEXT NOT NULL,
  r2_key TEXT NOT NULL,
  created_at TEXT NOT NULL
);
