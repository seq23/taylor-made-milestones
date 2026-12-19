-- Allona, the /admin helper. Additive only.
-- One running total per month, so the spend cap is enforced in code (her own Claude key, never another route).
CREATE TABLE ask_usage (month TEXT PRIMARY KEY, cost_micros INTEGER NOT NULL DEFAULT 0, calls INTEGER NOT NULL DEFAULT 0);
-- The conversation, stored as the exact Messages API content so tool calls can continue. convo = one "New conversation".
CREATE TABLE ask_messages (id INTEGER PRIMARY KEY AUTOINCREMENT, convo TEXT NOT NULL, role TEXT NOT NULL, content_json TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE INDEX ask_messages_convo ON ask_messages(convo, id);
-- Site changes Allona suggests. Nothing changes until Brittany presses Apply; every applied change can be undone.
-- kind: setting | product | policy. status: pending | applied | discarded | undone | stale
CREATE TABLE ask_changes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  convo TEXT NOT NULL,
  kind TEXT NOT NULL,
  target TEXT NOT NULL,       -- setting key, product id, or policy slug
  field TEXT NOT NULL,        -- setting: the key; product: name|blurb|price|active|lead_days; policy: body
  label TEXT NOT NULL,        -- plain words shown on the card
  old_value TEXT NOT NULL,
  new_value TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL,
  decided_at TEXT
);
CREATE INDEX ask_changes_convo ON ask_changes(convo, id);
