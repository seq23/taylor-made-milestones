-- Round 2 (19 Dec 2026). Additive only: new columns, no existing row is changed.
-- card_designs.print_json: Brittny's print setup for a design she uploaded (photo spot on the front, words area on the back, or "print my back
--   exactly as uploaded" with a sign-off spot; ink; her own verse in English and Spanish). NULL = not set up (the words go on a panel, as before).
-- card_designs.rev: bumped on every print-setup save, so an order records which version of a design it was made with (cards.design_rev).
-- cards.lang: 'en' or 'es', the language the card is written and printed in (NULL = English, every card made before today).
ALTER TABLE card_designs ADD COLUMN print_json TEXT;
ALTER TABLE card_designs ADD COLUMN rev INTEGER NOT NULL DEFAULT 1;
ALTER TABLE cards ADD COLUMN lang TEXT;
ALTER TABLE cards ADD COLUMN design_rev INTEGER;
