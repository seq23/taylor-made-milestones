// ONE place that says which product group every product lives in, in shop order. The seed, the live regroup script
// (scripts/regroup-prod.mjs), the home page's example tiles and the tests all read this file.
export const GROUPS = [
  { slug: 'memorial', name: 'Memorial Keepsakes', sort: 10, market_high_cents: 12000, active: 1,
    blurb: 'Programs, tables, slates, blankets and photo gifts, plus buttons and ribbons for the family to wear.',
    slugs: ['funeral-programs', 'memorial-folding-table', 'memory-table-bundle', 'memorial-easel-print', 'memorial-blanket', 'memorial-bundle', 'memorial-keepsake-set', 'memorial-pillow', 'gravesite-slate', 'rock-slate', 'calendar-slate', 'memorial-bench', 'memorial-garden-flag', 'heavenly-times-vase', 'memorial-tumbler', 'memorial-purse', 'memorial-license-plate', 'memorial-calendar-magnet', 'memorial-buttons', 'funeral-bulk-tees', 'tribute-tee-hoodie', 'memorial-ribbons', 'photo-button', 'butterfly-pin'] },
  { slug: 'graduation', name: 'Graduation', sort: 15, market_high_cents: 12000, active: 1,
    blurb: 'Senior banners and posters made with your graduate\u2019s photos and school colors.',
    slugs: ['senior-banner', 'senior-posters'] },
  { slug: 'home', name: 'Personalized Gifts', sort: 20, market_high_cents: 9000, active: 1,
    blurb: 'Keychains, magnets, vases and more, made with your photos.',
    slugs: ['wedding-vase', 'custom-tv-tray', 'christmas-wrapping-paper', 'team-colors-doormat', 'team-colors-bundle', 'fridge-schedule-magnet', 'team-colors-table-bundle', 'church-savings-bucket', 'photo-calendar-2027', 'custom-tumbler-20oz', 'photo-handbags', 'photo-jewelry', 'photo-lighters', 'photo-keychains', 'photo-magnets'] },
  { slug: 'apparel', name: 'Custom Apparel', sort: 30, market_high_cents: 6000, active: 1,
    blurb: 'Faith tees and hoodies, kids\u2019 tees and custom outfits.',
    slugs: ['couples-christmas-shirts', 'thanksgiving-family-shirts', 'faith-tees', 'kids-tees-sweatshirts', 'custom-outfits'] },
  { slug: 'party', name: 'Celebrations', sort: 40, market_high_cents: 12000, active: 1,
    blurb: 'Custom armbands and made-to-order pieces for your celebration.',
    slugs: ['party-decor', 'party-wristbands', 'armbands', 'congrats-baby-card'] },
  // Retired, never deleted: their rows stay, switched off. LEGACY_ANCHORS says where their products and old links go.
  { slug: 'memorial-wear', name: 'Memorial buttons, ribbons and tees', sort: 45, market_high_cents: 6000, active: 0, blurb: '', slugs: [] },
  { slug: 'cards', name: 'Cards', sort: 50, market_high_cents: 2500, active: 0, blurb: '', slugs: [] }
];
// Old group links that should land somewhere sensible now that their group is gone.
export const LEGACY_ANCHORS = { cards: 'party', 'memorial-wear': 'memorial' };
// slug -> group slug, for every product the layout places
export const groupOf = Object.fromEntries(GROUPS.flatMap((g) => g.slugs.map((s) => [s, g.slug])));
// Display order of every placed product (10, 20, 30 ...)
export const itemSort = Object.fromEntries(GROUPS.flatMap((g) => g.slugs).map((s, i) => [s, (i + 1) * 10]));

// Every photo spot on the home page, in page order. `def` is the standard choice; Brittny's picks live in ONE settings row (home_photos).
const collage = (group, label, slugs) => slugs.map((def, i) => ({ id: `${group}-${i + 1}`, group, label: `${label}, photo ${i + 1} of 4`, def }));
export const HOME_SPOTS = [
  ...collage('memorial', 'Memorial Keepsakes tile', ['memorial-blanket', 'memorial-bench', 'gravesite-slate', 'memorial-folding-table']),
  { id: 'graduation', group: 'graduation', label: 'Graduation tile', def: 'senior-banner' },
  { id: 'home', group: 'home', label: 'Personalized Gifts tile', def: 'photo-magnets' },
  { id: 'apparel', group: 'apparel', label: 'Custom Apparel tile', def: 'faith-tees' },
  { id: 'party', group: 'party', label: 'Celebrations tile', def: 'armbands' },
  ...['memorial-buttons', 'funeral-bulk-tees', 'memorial-blanket', 'senior-banner'].map((def, i) => ({ id: `popular-${i + 1}`, group: 'popular', label: `Popular right now, spot ${i + 1} of 4`, def }))
];
export const HOME_SETTING = 'home_photos';

// Resolve one spot: her pick if it is an active product with a photo, else the standard choice, else null (the page then shows a plain tile).
// `items` is a Map of active slug -> item row. Never throws on a bad stored value.
export function resolveSpots(stored, items) {
  let picks = {};
  try { const p = JSON.parse(stored || '{}'); if (p && typeof p === 'object' && !Array.isArray(p)) picks = p; } catch { /* bad row: standard choices */ }
  const usable = (slug) => { const it = typeof slug === 'string' ? items.get(slug) : null; return it && it.photo_key ? it : null; };
  return HOME_SPOTS.map((s) => {
    const pick = Object.hasOwn(picks, s.id) ? picks[s.id] : null;
    const item = usable(pick) || usable(s.def) || null;
    // a plain tile still names the standard product when nothing has a photo
    return { ...s, item, plain: items.get(s.def) || null };
  });
}
