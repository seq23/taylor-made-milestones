-- Shipped stage with tracking, and refunds from admin (hostile review 19 Dec 2026). Additive only: new nullable columns.
-- carrier is usps, ups or fedex. refunded_cents is set only after Stripe confirms the refund. payments.refund_id holds the Stripe re_ id.
ALTER TABLE orders ADD COLUMN carrier TEXT;
ALTER TABLE orders ADD COLUMN tracking_number TEXT;
ALTER TABLE orders ADD COLUMN shipped_at TEXT;
ALTER TABLE orders ADD COLUMN refunded_cents INTEGER;
ALTER TABLE orders ADD COLUMN refunded_at TEXT;
ALTER TABLE payments ADD COLUMN refund_id TEXT;
