// ONE place for constants other modules share.
// AI model: change this one line to move to a newer Haiku. Docs: https://platform.claude.com/docs/en/models/haiku-5-5/overview
export const AI_MODEL = 'claude-haiku-5-5';
// Approved wording (coordinator, 18 Dec 2026) for every custom-design invitation. One place; never add brand or team words to site copy.
export const CUSTOM_INVITE = 'Make it yours: your team colors, your favorite theme, your photos and your words. Tell us what you\u2019re picturing and we\u2019ll design it.';
export const MAX_DRAFTS_PER_CARD = 5;
export const MAX_CARDS_PER_ORDER = 3;

// Upload limits, enforced on the real bytes on the server.
export const UPLOAD = { maxBytes: 10 * 1024 * 1024, maxFilesPerOrder: 20, maxTotalBytes: 60 * 1024 * 1024, maxCardPhotos: 1 };

export const CARD_LINE_PLACEHOLDER = 'Heaven Cards'; // the guard value: the launch check fails while a name is still this

// Defaults for every editable setting. Brittny changes these in /admin/settings; nothing here is hard-coded in a page.
export const DEFAULT_SETTINGS = {
  store_name: 'Taylor-Made Milestones',
  business_tagline: 'Made by hand for the moments you\u2019ll keep.',
  business_state: 'Tennessee',
  pickup_address: 'Free pickup: Walmart parking lot, 8400 US-64, Bartlett, TN 38133. We text you a time when your order is ready.',   // the one pickup sentence; every page reads it from here
  contact_phone: '',               // her text number; never in the repo
  contact_email: '',
  owner_email: '',                 // where order alerts and the 7 AM summary go
  // The card line's name is NOT decided. NAME TBD: set before launch (Settings, "Card line"). Every page, email, card back,
  // Terms and doc reads these three values; the launch check below fails while the placeholder is still set.
  card_line_name: 'Heavenly Hello',
  card_line_short: 'Heavenly Hello',
  card_line_domain: 'heavenlyhello.co',
  cardly_auto_send: '0',           // Cardly prints and mails paid cards by itself ONLY while this is 1; default OFF
  cardly_art_check_first: '20',    // the first N cards wait for the owner's "Art looks right" tap
  cardly_auto_from: '',            // set when auto-send is switched on: older paid cards stay for hand mailing
  bnpl_note_min_cents: '5000',     // pay-later is shown only on orders of $50 or more (Stripe applies each method's own limits)
  timezone: 'America/Chicago',
  rush_open: '1',
  rush_pct: '25',                  // rush = this % of the subtotal when the need-by date is faster than the item's standard turnaround
  rush_min_cents: '1000',          // ...but never less than this
  rush_hot_pct: '50',              // when the date is within rush_hot_days of today (only reachable if rush_min_days is lowered to 1 or 0)
  rush_hot_min_cents: '2500',
  rush_hot_days: '2',
  tn_tax_pct: '9.75',              // Tennessee sales tax (Memphis/Shelby County combined rate), added to pickup and Tennessee addresses
  card_mail_days: '3',             // cards are mailed within this many business days of payment
  ship_small_cents: '1500', ship_medium_cents: '1500', ship_large_cents: '1500',   // ONE flat shipping rate (19 Dec 2026): ship_small_cents is the one that is read and edited; the other two keys are kept (no migration) and ignored. Pickup is free; tables and trays are quote-only
  ship_origin_zip3: '381',         // first 3 digits of the ZIP parcels leave from (381 = the Bartlett pickup area); only 380 or 381 have a stored zone chart. Never her home ZIP.
  ship_boxes: '',                  // her saved boxes as JSON (name, size, packed weight); empty until she adds them
  labor_rate_cents: '2000', margin_single_pct: '50', margin_bulk_pct: '40', fee_pct: '2.9', fee_fixed_cents: '30', bulk_min_qty: '10',   // quote helper
  design_fee_custom_cents: '3500', design_fee_program_cents: '7500',
  orderby_christmas_heavy: '12-01', orderby_christmas_ship: '12-10', orderby_christmas_pickup: '12-15',   // month-day; tables, trays, blankets and bundles are "heavy"
  ship_transit_days: '5',          // days the mail can take after we hand it over (USPS Ground Advantage: 2-5); checkout warns when a shipped order may land after the need-by date
  rush_min_days: '2',              // earliest need-by when rush is open (days from today)
  rush_note: '',
  max_need_by_days: '365',
  banner_enabled: '1',
  banner_override: '',
  card_price_1: '1500', card_price_2: '2800', card_price_3: '4000',
  card_w_in: '5', card_h_in: '7',
  card_lead_days: '9',
  proof_rounds_included: '2', extra_round_cents: '1500',   // design: each quote includes this many rounds of changes; more cost this each
  lead_days_heavy: '10', lead_days_light: '5',             // default turnaround (calendar days) offered when a product is added; each product keeps its own
  helper_name: 'Allona', helper_avatar: '/img/allona.jpg', // the /admin helper (admin only, never on public pages); allona-alt.jpg is the alternate
  ask_cap_cents: '1000',                                   // the helper's monthly spend cap (her own Claude key)
  keep_card_days: '90',
  keep_memorial_days: '365',
  keep_approval_years: '2',                                // the typed-name proof approval log is kept this many years, then deleted
  abandoned_unpaid_days: '30',
  brief_hour_local: '7',
  last_brief_date: ''
};

// Launch check: returns the list of things that must change before the site goes public. Empty = ready.
export function launchProblems(S) {
  const p = [];
  if (!S.card_line_name || S.card_line_name === CARD_LINE_PLACEHOLDER) p.push('The card line still has the placeholder name. Set its real name in Settings.');
  if (!S.card_line_short || S.card_line_short === CARD_LINE_PLACEHOLDER) p.push('The card line short name is still the placeholder.');
  if (!S.owner_email) p.push('Your email for order alerts is not set.');
  if (!S.contact_email) p.push('The public contact email is not set (Settings). Policy pages fall back to the Contact page until it is.');
  if (!S.tok_owner_legal_name) p.push('The seller legal name is not set (Settings, Policy wording).');
  if (!S.tok_mailing_address) p.push('The mailing address is not set (Settings, Policy wording).');
  if (!S.pickup_address) p.push('The pickup address is not set (Settings).');
  return p;
}

// Settings Brittny edits as plain numbers. One list drives the Settings page, its validation and the tests.
// kind: dollars (stored as cents), int, pct (decimal percent), mmdd (a month-day like 12-10).
export const NUM_SETTINGS = [
  { group: 'Rush', key: 'rush_pct', label: 'Rush fee, percent of the order', kind: 'pct', min: 0, max: 200 },
  { group: 'Rush', key: 'rush_min_cents', label: 'Rush fee, at least (dollars)', kind: 'dollars', min: 0, max: 500 },
  { group: 'Rush', key: 'rush_hot_pct', label: 'Under-48-hours rush, percent', kind: 'pct', min: 0, max: 300 },
  { group: 'Rush', key: 'rush_hot_min_cents', label: 'Under-48-hours rush, at least (dollars)', kind: 'dollars', min: 0, max: 500 },
  { group: 'Shipping', key: 'ship_transit_days', label: 'Days the mail can take after you ship (checkout warns when a shipped order could arrive after the date)', kind: 'int', min: 0, max: 30 },
  { group: 'Shipping', key: 'ship_small_cents', label: 'Flat shipping, any item, per order (dollars)', kind: 'dollars', min: 0, max: 200 },
  { group: 'Shipping', key: 'card_mail_days', label: 'Cards are mailed within this many business days', kind: 'int', min: 1, max: 14 },
  { group: 'Shipping', key: 'tn_tax_pct', label: 'Tennessee sales tax (percent)', kind: 'pct', min: 0, max: 15 },
  { group: 'Shipping', key: 'bnpl_note_min_cents', label: 'Show pay-later on orders of at least (dollars)', kind: 'dollars', min: 0, max: 5000 },
  { group: 'Holiday order-by (Christmas)', key: 'orderby_christmas_heavy', label: 'Tables, trays, blankets, bundles: order by (month-day, like 12-01)', kind: 'mmdd' },
  { group: 'Holiday order-by (Christmas)', key: 'orderby_christmas_ship', label: 'Everything else, to ship: order by', kind: 'mmdd' },
  { group: 'Holiday order-by (Christmas)', key: 'orderby_christmas_pickup', label: 'Everything else, pickup: order by', kind: 'mmdd' },
  { group: 'Turnaround and design', key: 'rush_min_days', label: 'Earliest need-by when rush is open (days from today)', kind: 'int', min: 0, max: 60 },
  { group: 'Turnaround and design', key: 'lead_days_heavy', label: 'Standard turnaround offered for new tables, trays, blankets and bundles (days)', kind: 'int', min: 1, max: 90 },
  { group: 'Turnaround and design', key: 'lead_days_light', label: 'Standard turnaround offered for new buttons, shirts, flags and small items (days)', kind: 'int', min: 1, max: 90 },
  { group: 'Turnaround and design', key: 'proof_rounds_included', label: 'Rounds of changes included in a design', kind: 'int', min: 0, max: 10 },
  { group: 'Turnaround and design', key: 'extra_round_cents', label: 'Each extra round of changes (dollars)', kind: 'dollars', min: 0, max: 200 },
  { group: 'Keeping files', key: 'keep_card_days', label: 'Keep card photos and drafts this many days after mailing', kind: 'int', min: 7, max: 3650 },
  { group: 'Keeping files', key: 'keep_approval_years', label: 'Keep the typed-name proof approval log this many years', kind: 'int', min: 1, max: 10 },
  { group: 'Keeping files', key: 'keep_memorial_days', label: 'Keep memorial photos this many days after pickup', kind: 'int', min: 7, max: 3650 },
  { group: 'Allona', key: 'ask_cap_cents', label: 'Allona monthly spend cap (dollars)', kind: 'dollars', min: 0, max: 500 },
  { group: 'Quote helper', key: 'labor_rate_cents', label: 'Your hourly rate (dollars)', kind: 'dollars', min: 1, max: 500 },
  { group: 'Quote helper', key: 'margin_single_pct', label: 'Margin target, single items (percent)', kind: 'pct', min: 5, max: 90 },
  { group: 'Quote helper', key: 'margin_bulk_pct', label: 'Margin target, bundles and 10 or more (percent)', kind: 'pct', min: 5, max: 90 },
  { group: 'Quote helper', key: 'design_fee_custom_cents', label: 'Design fee, fully custom (dollars)', kind: 'dollars', min: 0, max: 1000 },
  { group: 'Quote helper', key: 'design_fee_program_cents', label: 'Design fee, funeral program (dollars)', kind: 'dollars', min: 0, max: 1000 }
];
// Returns { value } (string to store) or { error } for one submitted field.
export function parseNumSetting(spec, raw) {
  const s = String(raw ?? '').trim();
  if (spec.kind === 'mmdd') {
    const m = /^(\d{2})-(\d{2})$/.exec(s); if (!m) return { error: `${spec.label}: write it like 12-01.` };
    const d = new Date(Date.UTC(2027, Number(m[1]) - 1, Number(m[2])));
    if (d.getUTCMonth() !== Number(m[1]) - 1 || d.getUTCDate() !== Number(m[2])) return { error: `${spec.label}: that is not a real date.` };
    return { value: s };
  }
  const n = Number(s.replace(/[$,%\s]/g, ''));
  if (!s || !Number.isFinite(n)) return { error: `${spec.label}: please enter a number.` };
  if (n < spec.min || n > spec.max) return { error: `${spec.label}: please enter a number from ${spec.min} to ${spec.max}.` };
  return { value: spec.kind === 'dollars' ? String(Math.round(n * 100)) : String(n) };
}
