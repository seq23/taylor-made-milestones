-- Sales tax. Additive only.
-- tax_cents: the Tennessee sales tax inside total_cents (0 when none applies).
ALTER TABLE orders ADD COLUMN tax_cents INTEGER NOT NULL DEFAULT 0;
