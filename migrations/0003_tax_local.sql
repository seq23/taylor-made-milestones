-- Sales tax and local delivery. Additive only.
-- tax_cents: the Tennessee sales tax inside total_cents (0 when none applies).
-- local_json: local delivery details (address, city, zip, service date and time, venue).
ALTER TABLE orders ADD COLUMN tax_cents INTEGER NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN local_json TEXT;
