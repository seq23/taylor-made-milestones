-- Home page and product groups. Additive only: two new columns, no data touched.
-- categories.blurb: the one line shown under a group's heading on /shop.
ALTER TABLE categories ADD COLUMN blurb TEXT NOT NULL DEFAULT '';
-- items.real_photo_key: the photo key Brittny herself uploaded. A product picture whose photo_key is not this key is a computer-made
-- sample and is captioned as one. Left empty on every existing row, so every picture loaded so far counts as a sample.
ALTER TABLE items ADD COLUMN real_photo_key TEXT;
