// The starting catalog and its prices. Prices are the "Recommended price and tiers" in ../pricing.md (18 Dec 2026), never the old posted prices.
// It loads through the SAME items and categories tables she edits in /admin/products. Run `node scripts/build-seed.mjs` after editing.
// Left out on purpose: anything with a team name or logo, cartoon characters, and any raffle or giveaway.
export const categories = [
  { slug: 'memorial', name: 'Memorial keepsakes', market_high_cents: 12000 },
  { slug: 'apparel', name: 'Shirts and apparel', market_high_cents: 6000 },
  { slug: 'party', name: 'Parties and events', market_high_cents: 12000 },
  { slug: 'home', name: 'Home and gifts', market_high_cents: 9000 },
  { slug: 'cards', name: 'Cards', market_high_cents: 2500 }
];

// Standard turnaround in calendar days (shown to the customer; a need-by date faster than this is a rush).
const HEAVY_DAYS = 10, LIGHT_DAYS = 5;
const base = (slug, name, category, blurb, o = {}) => ({ slug, name, category, blurb, lead_days: o.heavy ? HEAVY_DAYS : LIGHT_DAYS, seasons: [], funeral: false, photos_required: false, words_required: false, ship_class: 'small', heavy: false, addon: false, ...o });
// Fixed price, with optional size/style options. Options add their extra per piece.
const fixed = (slug, name, category, blurb, cents, o = {}) => base(slug, name, category, blurb, { kind: 'checkout', lines: [{ key: 'item', label: o.label || name, unit_cents: cents, qty_default: 1, qty_min: 1, qty_max: o.max || 25, ...(o.options ? { options: o.options, option_label: o.option_label || 'Choose one' } : {}) }], ...o });
// "1 for $75, 2 for $145": the customer picks one of her posted tiers; the server checks the tier.
const tiered = (slug, name, category, blurb, tiers, o = {}) => base(slug, name, category, blurb, { kind: 'checkout', lines: [{ key: 'item', label: o.label || name, tiers: tiers.map(([qty, cents]) => ({ qty, cents })), qty_default: tiers[0][0], tier_noun: o.noun || 'Amount', ...(o.options ? { options: o.options, option_label: o.option_label || 'Size' } : {}) }], ...o });
const quote = (slug, name, category, blurb, o = {}) => base(slug, name, category, blurb, { kind: 'quote', lines: [], ...o });
const opts = (...a) => a.map(([id, label, delta_cents]) => ({ id, label, delta_cents }));
// Apparel sizes: 2XL +$3, 3XL to 5XL +$5 on every shirt.
const SIZES = opts(['std', 'Adult S to XL', 0], ['2xl', 'Adult 2XL (+$3)', 300], ['3xl', 'Adult 3XL to 5XL (+$5)', 500]);
const TYPE_SIZES = (types) => types.flatMap(([id, label, d]) => [['std', 'S to XL', 0], ['2xl', '2XL', 300], ['3xl', '3XL to 5XL', 500]].map(([s, sl, sd]) => ({ id: `${id}-${s}`, label: `${label}, ${sl}`, delta_cents: d + sd })));

export const items = [
  // Memorial
  tiered('memorial-folding-table', 'Memorial folding table', 'memorial', 'A folding table with a printed memorial cover, for the service or the home.', [[1, 7500], [2, 14500], [3, 21000]], { noun: 'How many tables', seasons: ['memorial', 'football'], funeral: true, photos_required: true, heavy: true, ship_class: 'quote' }),
  fixed('memory-table-bundle', 'Memory table bundle', 'memorial', 'A table, a 20 oz tumbler and a resin coaster with stand, in one set.', 11500, { seasons: ['memorial'], funeral: true, photos_required: true, heavy: true, ship_class: 'quote' }),
  fixed('memorial-bundle', 'Memorial Keepsake Bundle (4 pieces)', 'memorial', 'A 50 x 70 blanket, a tumbler, a table and a coaster, made from your photos. Save $30 over buying them one by one.', 19500, { seasons: ['memorial', 'thanksgiving'], funeral: true, photos_required: true, heavy: true, ship_class: 'quote', max: 5 }),
  fixed('memorial-blanket', 'Memorial flannel throw blanket 50 x 70', 'memorial', 'A soft flannel throw printed with the photos and words your family chooses.', 9500, { seasons: ['memorial', 'christmas'], funeral: true, photos_required: true, heavy: true, ship_class: 'large' }),
  tiered('memorial-garden-flag', 'Memorial garden flag', 'memorial', 'A garden flag with a photo and a name.', [[1, 2500], [2, 4500]], { noun: 'How many', seasons: ['memorial'], photos_required: true, words_required: true }),
  fixed('gravesite-slate', 'Gravesite slate', 'memorial', 'A slate keepsake for the gravesite.', 6500, { seasons: ['memorial'], words_required: true, ship_class: 'medium' }),
  fixed('rock-slate', 'Memorial rock slate', 'memorial', 'A slate with a photo and words.', 3500, { seasons: ['memorial'], photos_required: true, ship_class: 'medium', options: opts(['7x5', '7 x 5 in', 0], ['12x8', '12 x 8 in', 1500]), option_label: 'Size' }),
  fixed('calendar-slate', 'Calendar-style slate', 'memorial', 'A slate styled like a calendar page.', 4000, { seasons: ['memorial'], words_required: true, ship_class: 'medium', options: opts(['basic', 'Basic', 0], ['custom', 'Custom', 500], ['premium', 'Premium', 1000]), option_label: 'Style' }),
  tiered('memorial-calendar-magnet', '2027 memorial calendar magnet', 'memorial', 'A magnetic calendar with your photo, for the year ahead.', [[1, 2500], [2, 4000], [3, 5500]], { noun: 'How many', seasons: ['memorial', 'thanksgiving', 'christmas'], photos_required: true }),
  tiered('memorial-buttons', 'Memorial buttons', 'memorial', 'Round photo buttons to hand out at the service.', [[10, 5000], [25, 11000], [50, 20000], [100, 35000]], { noun: 'How many buttons', seasons: ['memorial'], funeral: true, photos_required: true }),
  fixed('photo-button', 'Single photo button (add-on)', 'memorial', 'One round photo button, added to any other order.', 500, { seasons: ['memorial'], addon: true, max: 10 }),
  fixed('butterfly-pin', 'Butterfly pin pair (add-on)', 'memorial', 'A pair of butterfly pins with a photo, added to any other order.', 600, { seasons: ['memorial'], addon: true, max: 10 }),
  fixed('memorial-bench', 'Memorial bench (mini)', 'memorial', 'A mini memorial bench keepsake.', 3500, { seasons: ['memorial'], words_required: true, ship_class: 'medium' }),
  tiered('memorial-purse', 'Memorial photo purse', 'memorial', 'A clear acrylic purse printed with a photo.', [[1, 6900], [2, 12500]], { noun: 'How many', seasons: ['memorial'], photos_required: true, ship_class: 'medium' }),
  fixed('heavenly-times-vase', 'Heavenly Times vase 8 x 10', 'memorial', 'A vase with a photo and words.', 6500, { seasons: ['memorial', 'christmas'], photos_required: true, words_required: true, ship_class: 'medium' }),
  tiered('memorial-tumbler', 'Memorial tumbler 20 oz', 'memorial', 'A tumbler printed with a photo and name.', [[1, 3000], [2, 5500]], { noun: 'How many', seasons: ['memorial'], photos_required: true, words_required: true, ship_class: 'medium' }),
  tiered('memorial-ribbons', 'Memorial ribbons and sashes', 'memorial', 'Printed ribbons or sashes for the family. 25 or more.', [[25, 6500], [50, 11500], [100, 21000]], { noun: 'How many', seasons: ['memorial'], funeral: true, words_required: true }),
  fixed('memorial-license-plate', 'Memorial license plate', 'memorial', 'A keepsake license plate with a photo and name.', 2500, { seasons: ['memorial'], photos_required: true, ship_class: 'medium' }),
  fixed('memorial-pillow', 'Memorial photo pillow', 'memorial', 'A pillow printed with your photo.', 3500, { seasons: ['memorial', 'christmas'], photos_required: true, ship_class: 'medium' }),
  fixed('memorial-easel-print', 'Memorial easel print', 'memorial', 'A printed photo on an easel stand.', 2500, { seasons: ['memorial'], photos_required: true }),
  quote('memorial-keepsake-set', 'Memorial keepsake set', 'memorial', 'A custom set of keepsakes. Tell us what you have in mind and we send a price.', { seasons: ['memorial'], funeral: true }),
  quote('funeral-programs', 'Funeral and home-going programs', 'memorial', 'Printed programs. Tell us the date and how many.', { seasons: ['memorial'], funeral: true }),
  // Apparel
  tiered('couples-christmas-shirts', 'Custom couples Christmas shirts', 'apparel', 'Matching shirts for two.', [[1, 2500], [2, 4800]], { noun: 'How many shirts', seasons: ['christmas'], ship_class: 'medium', options: SIZES }),
  fixed('faith-tees', 'Faith tees, sweatshirts and hoodies', 'apparel', 'Your own words or design on a tee, sweatshirt or hoodie.', 2500, { seasons: ['christmas'], words_required: true, ship_class: 'medium', options: TYPE_SIZES([['tee', 'T-shirt', 0], ['sweat', 'Sweatshirt', 1500], ['hood', 'Hoodie', 2500]]), option_label: 'Style and size' }),
  tiered('thanksgiving-family-shirts', 'Thanksgiving and family shirts', 'apparel', 'Matching shirts for the whole family. Four or more shirts are $22 each.', [[1, 2500], [4, 8800], [5, 11000], [6, 13200], [8, 17600]], { noun: 'How many shirts', seasons: ['thanksgiving', 'christmas'], ship_class: 'medium', options: SIZES }),
  fixed('tribute-tee-hoodie', 'Tribute tee or hoodie', 'apparel', 'A tribute tee or hoodie with a photo and a name.', 2500, { seasons: ['memorial'], photos_required: true, words_required: true, ship_class: 'medium', options: TYPE_SIZES([['tee', 'Photo tee', 0], ['hood', 'Hoodie', 2500]]), option_label: 'Style and size' }),
  tiered('funeral-bulk-tees', 'Tribute tees for the whole family', 'apparel', 'Matching tribute tees for the service. 12 or more.', [[12, 24000], [24, 43200]], { noun: 'How many tees', seasons: ['memorial'], funeral: true, photos_required: true, words_required: true, ship_class: 'medium' }),
  fixed('kids-tees-sweatshirts', 'Kids tees and sweatshirts', 'apparel', 'Youth tees and sweatshirts with your own design or words.', 2000, { seasons: ['christmas', 'graduation'], ship_class: 'medium', options: opts(['tee', 'Youth tee', 0], ['sweat', 'Youth sweatshirt', 1500]), option_label: 'Style' }),
  quote('custom-outfits', 'Custom outfits and senior outfits', 'apparel', 'A custom outfit made to your idea. Tell us what you want.', { seasons: ['graduation'], lead_days: 14 }),
  // Parties and events
  tiered('party-wristbands', 'Party wristbands', 'party', 'Printed wristbands for your event. 10 or more.', [[10, 2500], [25, 4000], [50, 6500], [100, 11000]], { noun: 'How many wristbands', seasons: ['christmas'] }),
  tiered('armbands', 'Custom armbands', 'party', 'Armbands for a team, family or event, in your own colors. Same prices as wristbands.', [[10, 2500], [25, 4000], [50, 6500], [100, 11000]], { noun: 'How many armbands' }),
  fixed('senior-banner', 'Senior bucket-list banner', 'party', 'A banner for the graduate.', 6500, { seasons: ['graduation'], ship_class: 'large' }),
  fixed('senior-posters', 'Senior posters', 'party', 'Posters for the graduate, in four sizes.', 2500, { seasons: ['graduation'], ship_class: 'medium', options: opts(['11x14', '11 x 14 in', 0], ['16x20', '16 x 20 in', 1000], ['20x30', '20 x 30 in', 3000], ['30x36', '30 x 36 in', 5000]), option_label: 'Size' }),
  quote('party-decor', 'Party decor', 'party', 'Banners, signs and table decor for your event.', {}),
  // Home and gifts
  fixed('wedding-vase', 'Wedding vase', 'home', 'A vase with your names and date.', 6500, { words_required: true, ship_class: 'medium' }),
  tiered('custom-tv-tray', 'Custom TV tray table', 'home', 'A TV tray printed with your design, in your colors.', [[1, 7500], [2, 14500], [3, 21000]], { noun: 'How many trays', seasons: ['football', 'christmas'], heavy: true, ship_class: 'quote' }),
  fixed('christmas-wrapping-paper', 'Custom Christmas wrapping paper', 'home', 'Wrapping paper with your photos or design.', 3500, { seasons: ['christmas'], ship_class: 'large', options: opts(['small', 'Small roll (28 x 36)', 0], ['medium', 'Medium roll (28 x 60)', 1000], ['large', 'Large roll (28 x 120)', 3500]), option_label: 'Size' }),
  fixed('team-colors-doormat', 'Custom team-colors doormat', 'home', 'A doormat in your team colors with your own words.', 5500, { seasons: ['football'], ship_class: 'large' }),
  fixed('team-colors-bundle', 'Team-colors bundle', 'home', 'A doormat, a magnet and a garden flag in your team colors.', 8500, { seasons: ['football'], heavy: true, ship_class: 'large', max: 5 }),
  fixed('fridge-schedule-magnet', 'Refrigerator schedule magnet (add-on)', 'home', 'A schedule magnet for the fridge, added to any other order.', 700, { seasons: ['football'], addon: true, max: 10 }),
  fixed('team-colors-table-bundle', 'Team-colors table and tumbler bundle', 'home', 'A printed table and a tumbler in your team colors.', 10000, { seasons: ['football'], heavy: true, ship_class: 'quote', max: 5 }),
  tiered('church-savings-bucket', 'Church savings bucket', 'home', 'A savings bucket for a church fundraiser. Churches ordering 10 or more pay $25 each.', [[1, 2900], [10, 25000], [25, 62500]], { noun: 'How many buckets', ship_class: 'large' }),
  fixed('photo-calendar-2027', '2027 photo calendar', 'home', 'A wall calendar made from your photos.', 2500, { seasons: ['christmas', 'thanksgiving'], photos_required: true, ship_class: 'medium' }),
  tiered('custom-tumbler-20oz', 'Custom 20 oz tumbler', 'home', 'A 20 oz tumbler with your design, in your colors.', [[1, 3000], [2, 5500]], { noun: 'How many', seasons: ['christmas'], ship_class: 'medium' }),
  fixed('photo-handbags', 'Photo handbag', 'home', 'A handbag printed with your photo.', 4500, { photos_required: true, ship_class: 'medium' }),
  fixed('photo-jewelry', 'Photo necklace', 'home', 'A necklace with a tiny photo.', 2500, { photos_required: true }),
  fixed('photo-lighters', 'Photo lighter', 'home', 'A lighter with a photo. Pickup only.', 1200, { photos_required: true, ship_class: 'pickup' }),
  fixed('photo-keychains', 'Photo keychain', 'home', 'A keychain made from your photo.', 1200, { photos_required: true, max: 50 }),
  quote('photo-magnets', 'Photo magnets', 'home', 'Magnets from your photos. Tell us how many.', {}),
  // Cards
  fixed('congrats-baby-card', 'Congratulations baby card', 'cards', 'A custom congratulations card for a new baby.', 1500, { words_required: true, max: 10 })
];
