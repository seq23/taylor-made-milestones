// The page lines Brittny (or Allona, by suggestion) may change from /admin/text. ONE list: the public pages, the editor, the
// checks and Allona's tool all read it, so none can drift. Today's text lives here as the fallback: a line with no row in
// site_text, or a store that cannot be read, shows this text and never a blank.
// Not in this list on purpose: prices (change them in Products or Settings), the "not their real words" note on Heavenly Hello,
// policies (their own versioned screen), the page title and the h1 that search engines read.
import { clean } from './util.js';
import { claimProblem } from './claims.js';

export const SITE_TEXT = [
  { key: 'home_kicker', site: 'tmm', where: 'Home page, small gold line at the top', max: 90, def: 'Handmade in Tennessee, one order at a time' },
  { key: 'home_hero', site: 'tmm', where: 'Home page, the sentence under the big heading', max: 240, def: 'Keepsakes made by hand, for the moments you want to keep. Pick the date you need it, send your photos, and approve a proof before anything is made.' },
  { key: 'home_custom', site: 'tmm', where: 'Home page, the "Something else in mind?" card', max: 240, def: 'Weddings, birthdays, team colors, church events. Tell us what you are picturing and we will design it.' },
  // Standard words written from the shop's real facts (Sequoia's ask 19 Dec 2026: "u need to fucking write something for her"); Brittny can replace any of them from Page text.
  { key: 'home_about', site: 'tmm', optional: true, where: 'Home page, the "Who makes this" paragraph', max: 600, def: 'Taylor-Made Milestones is Brittny Taylor\u2019s shop in Bartlett, Tennessee. Brittny makes every order by hand, one at a time, from the photos and words your family sends. Most of what we make is for the hardest days and the happiest ones: a funeral or celebration of life, a graduation, a birthday, a family holiday. You pick the date you need it, you see a proof first, and nothing is made until you say it is right. If a service is coming up fast, text Brittny and she will tell you honestly what can be ready in time.' },
  ...[['How fast can you have it ready?', 'Most items are finished within 5 business days after you approve your proof, and bigger pieces can take 7 to 10. Pick the date you need it when you order: a sooner date is a rush, for an added fee shown before you pay. For a service or event, pickup in Bartlett is the safest choice, because the mail can run late.'], ['Will I see it before you make it?', 'Yes. We send you a proof first. Check every name, date and photo, and ask for changes until it is right. Nothing is printed or made until you approve it.'], ['Can I pick it up instead of having it shipped?', 'Yes. Pickup in Bartlett, TN is free, and we text you a time when your order is ready. We also ship anywhere in the United States for one flat rate per order, shown at checkout.']].flatMap(([q, a], i) => [
    { key: `home_faq_${i + 1}_q`, site: 'tmm', optional: true, where: `Home page, question ${i + 1} under "Questions people ask" (shows only with its answer)`, max: 120, def: q },
    { key: `home_faq_${i + 1}_a`, site: 'tmm', optional: true, where: `Home page, answer ${i + 1} under "Questions people ask"`, max: 500, def: a }
  ]),
  { key: 'hh_lede', site: 'hh', where: 'Heavenly Hello home page, the line under the name', max: 180, def: 'A card for someone you love, written from your memories of someone you miss.' }
];
export const TEXT_BY_KEY = Object.fromEntries(SITE_TEXT.map((t) => [t.key, t]));

// Returns { value } ('' = back to the standard text) or { error } in plain words. Used when a change is proposed AND when it is applied.
export function checkText(key, raw) {
  const t = TEXT_BY_KEY[key];
  if (!t) return { error: 'That line can\u2019t be changed here.' };
  const v = clean(raw, 2000).replace(/\s+/g, ' ');
  if (!v && t.optional) return { value: '' };
  if (!v) return { error: 'The new line is empty. To go back to the standard text, type the standard text or use Undo on a past change.' };
  if (v.length > t.max) return { error: `That is ${v.length} characters; this line holds at most ${t.max}. Shorten it.` };
  if (/\$\s?\d|\d\s?(dollars|usd)\b/i.test(v)) return { error: 'Prices are not changed here. Change a price in Products or Settings.' };
  if (t.site === 'hh') { const why = claimProblem(v); if (why) return { error: `Not allowed on a Heavenly Hello page: ${why}` }; }
  return { value: v === t.def ? '' : v };
}

// The page reads its lines through this. It never throws and never returns blank: any trouble means today's text.
export async function loadSiteText(env) {
  const got = {};
  try {
    const { results } = await env.DB.prepare('SELECT key, value FROM site_text').all();
    for (const r of results) if (TEXT_BY_KEY[r.key] && typeof r.value === 'string' && r.value.trim()) got[r.key] = r.value.slice(0, TEXT_BY_KEY[r.key].max);
  } catch { /* store down or not yet created: standard text */ }
  return (key) => got[key] ?? TEXT_BY_KEY[key].def;
}

// The photo spots a change may target are the home page's own (src/lib/catalog-layout.js); the key must be a file this app stored.
export const PHOTO_KEY = /^product\/[A-Za-z0-9_-]{16}\.(png|jpg|webp)$/;
