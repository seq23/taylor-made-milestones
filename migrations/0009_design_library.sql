-- Heavenly Hello library designs (the 100 Runware cards). Additive only: three new columns and one index, no existing row is changed.
-- catalog_id: the design studio's id for a library card, so loading the library twice adds nothing. headline / headline_es: the words on the front.
ALTER TABLE card_designs ADD COLUMN catalog_id TEXT;
ALTER TABLE card_designs ADD COLUMN headline TEXT;
ALTER TABLE card_designs ADD COLUMN headline_es TEXT;
CREATE UNIQUE INDEX card_designs_catalog ON card_designs(catalog_id) WHERE catalog_id IS NOT NULL;
