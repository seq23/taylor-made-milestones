-- Round 2 (19 Dec 2026). Additive only: new columns, no existing row is changed.
-- card_designs.print_json: Brittny's print setup for a design she uploaded (photo spot on the front, words area on the back, or "print my back
--   exactly as uploaded" with a sign-off spot; ink; her own verse in English and Spanish). NULL = not set up (the words go on a panel, as before).
-- card_designs.rev: bumped on every print-setup save, so an order records which version of a design it was made with (cards.design_rev).
-- cards.lang: 'en' or 'es', the language the card is written and printed in (NULL = English, every card made before today).
ALTER TABLE card_designs ADD COLUMN print_json TEXT;
ALTER TABLE card_designs ADD COLUMN rev INTEGER NOT NULL DEFAULT 1;
ALTER TABLE cards ADD COLUMN lang TEXT;
ALTER TABLE cards ADD COLUMN design_rev INTEGER;
-- Front desk (9b): a request Brittny takes by phone, text, Instagram or in person is entered by her as an order (kind quote).
-- orders.source: where the request came from (the website when NULL). orders.remind_on: the day her morning email reminds her (YYYY-MM-DD);
-- orders.reminded_at: when it did, so it reminds once. orders.sms_ok: the customer said it is fine to text them.
ALTER TABLE orders ADD COLUMN source TEXT;
ALTER TABLE orders ADD COLUMN remind_on TEXT;
ALTER TABLE orders ADD COLUMN reminded_at TEXT;
ALTER TABLE orders ADD COLUMN sms_ok INTEGER;
