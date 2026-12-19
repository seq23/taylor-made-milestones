// ONE place for constants other modules share.
// AI model: change this one line to move to a newer Haiku. Docs: https://platform.claude.com/docs/en/models/haiku-5-5/overview
export const AI_MODEL = 'claude-haiku-5-5';
export const MAX_DRAFTS_PER_CARD = 5;
export const MAX_CARDS_PER_ORDER = 3;
export const TERMS_VERSION = '2026-12-18-draft';

// Upload limits, enforced on the real bytes on the server.
export const UPLOAD = { maxBytes: 10 * 1024 * 1024, maxFilesPerOrder: 20, maxTotalBytes: 60 * 1024 * 1024, maxCardPhotos: 1 };

// Defaults for every editable setting. Brittany changes these in /admin/settings; nothing here is hard-coded in a page.
export const DEFAULT_SETTINGS = {
  business_name: 'Taylor-Made Milestones',
  business_tagline: 'Made by hand for the moments you\u2019ll keep.',
  business_state: 'Tennessee (sample; Brittany confirms)',
  pickup_address: 'Pickup address shown here once Brittany adds it in Settings.',
  contact_phone: '',               // her text number; never in the repo
  contact_email: '',
  owner_email: '',                 // where order alerts and the 7 AM summary go
  // The card line's name may change: every page, email, card back, Terms and doc reads these three.
  card_line_name: 'Still Talking',
  card_line_short: 'Still Talking',
  card_line_domain: 'stilltalkingcards.com',
  timezone: 'America/Chicago',
  prices_confirmed: '0',           // 0 = show "sample price - Brittany confirms" beside every price
  rush_open: '1',
  rush_fee_cents: '2500',          // SAMPLE. The real fee is Brittany's call.
  rush_min_days: '2',              // earliest need-by when rush is open (days from today)
  rush_note: '',
  max_need_by_days: '365',
  banner_enabled: '1',
  banner_override: '',
  card_price_1: '1500', card_price_2: '2800', card_price_3: '4000',
  card_w_in: '5', card_h_in: '7',
  card_lead_days: '9',
  keep_card_days: '90',
  keep_memorial_days: '365',
  abandoned_unpaid_days: '30',
  brief_hour_local: '7',
  last_brief_date: ''
};
