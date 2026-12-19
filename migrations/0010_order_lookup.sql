-- "Find my order" (hostile review 19 Dec 2026): a second link token, emailed only to the order's own address, so a lost
-- email never locks a customer out and their first link keeps working. Additive only.
ALTER TABLE orders ADD COLUMN lookup_token_hash TEXT;
