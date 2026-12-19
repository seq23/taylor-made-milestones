// Policy pages: markdown with {{token}} placeholders, stored in D1 with a version history.
// Markdown is rendered by the `marked` library (docs: https://marked.js.org/using_pro#renderer), with raw HTML escaped and
// only /relative, https: and mailto: links allowed. Tokens are filled from Settings at render time.
import { Marked } from 'marked';
import POLICY_SEED from './policy-seed.js';
import { MAX_DRAFTS_PER_CARD } from './config.js';
import { esc, raw, nowIso } from './util.js';
import { todayIn } from './dates.js';

// The six public pages (path is where the page lives) plus the checkout summary (a box, not a page).
export const POLICY_PAGES = [
  { slug: 'terms', path: '/terms', label: 'Terms' },
  { slug: 'privacy', path: '/privacy', label: 'Privacy' },
  { slug: 'returns', path: '/returns', label: 'Returns and Refunds' },
  { slug: 'shipping', path: '/shipping', label: 'Shipping and Pickup' },
  { slug: 'photo-rights', path: '/photo-rights', label: 'Photo and Content Rights' },
  { slug: 'ai', path: '/ai', label: 'AI Disclosure' }
];
export const POLICY_SLUGS = [...POLICY_PAGES.map((p) => p.slug), 'checkout', 'checkout-cards'];

const D = (cents) => '$' + (Number(cents) / 100).toFixed(Number(cents) % 100 ? 2 : 0);
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const mmdd = (v) => { const m = /^(\d{2})-(\d{2})$/.exec(String(v || '')); return m ? `${MONTHS[Number(m[1]) - 1]} ${Number(m[2])}` : String(v || ''); };
import { pickupLine } from './delivery.js';
export const publicEmail = (S) => S.contact_email || S.owner_email || '';
const pct = (v) => `${Number(v)}%`;

// Each token is either DERIVED from a store setting that is edited elsewhere in Settings (one source of truth),
// or a plain wording setting (stored as tok_<name>) with the default from the policy draft.
export const TOKENS = [
  { key: 'business_name', from: (S) => S.store_name },
  { key: 'card_line_name', from: (S) => S.card_line_name },
  { key: 'owner_email', from: (S) => publicEmail(S) },
  // Sentences built in code so a fact she has not entered yet leaves a clean sentence, never a blank or "(to be added)".
  { key: 'operator_line', from: (S) => (S.tok_owner_legal_name ? `run by ${S.tok_owner_legal_name} in Tennessee` : 'based in Tennessee') },
  { key: 'contact_how', from: (S) => (publicEmail(S) ? `at ${publicEmail(S)}` : 'through our [Contact page](/contact)') },
  { key: 'contact_block', from: (S) => [S.store_name, S.tok_mailing_address, publicEmail(S), S.contact_phone].filter(Boolean).join(', ') },
  { key: 'tax_percent', from: (S) => `${Number(S.tn_tax_pct)}%` },
  { key: 'pickup_line', from: (S) => pickupLine(S) },
  { key: 'rush_percent', from: (S) => pct(S.rush_pct) },
  { key: 'rush_minimum', from: (S) => D(S.rush_min_cents) },
  { key: 'rush_express_percent', from: (S) => pct(S.rush_hot_pct) },
  { key: 'rush_express_minimum', from: (S) => D(S.rush_hot_min_cents) },
  { key: 'proof_rounds', from: (S) => String(S.proof_rounds_included) },
  { key: 'extra_round_fee', from: (S) => D(S.extra_round_cents) },
  { key: 'design_fee_custom', from: (S) => D(S.design_fee_custom_cents) },
  { key: 'design_fee_program', from: (S) => D(S.design_fee_program_cents) },
  { key: 'pay_later_minimum', from: (S) => D(S.bnpl_note_min_cents) },
  { key: 'ship_small', from: (S) => D(S.ship_small_cents) },
  { key: 'ship_flat', from: (S) => D(S.ship_small_cents) },
  { key: 'ship_medium', from: (S) => D(S.ship_small_cents) },   // old wording still in a saved page: one flat rate, so the same value
  { key: 'ship_large', from: (S) => D(S.ship_small_cents) },
  { key: 'orderby_large', from: (S) => mmdd(S.orderby_christmas_heavy) },
  { key: 'orderby_ship', from: (S) => mmdd(S.orderby_christmas_ship) },
  { key: 'orderby_pickup', from: (S) => mmdd(S.orderby_christmas_pickup) },
  { key: 'card_drafts_max', from: () => String(MAX_DRAFTS_PER_CARD) },
  { key: 'retention_card_days', from: (S) => String(S.keep_card_days) },
  { key: 'retention_memorial_days', from: (S) => String(S.keep_memorial_days) },
  { key: 'retention_approval_years', from: (S) => String(S.keep_approval_years) },
  // Wording only (no pricing rule behind them). Edited in Settings > Policy wording.
  { key: 'owner_legal_name', label: 'Seller legal name (your name, or the LLC once formed)', default: '' },
  { key: 'site_url', label: 'Website address', default: 'https://taylormademilestones.com' },
  { key: 'mailing_address', label: 'Mailing address (a PO box or mailbox, never your home)', default: '' },
  { key: 'reply_hours', label: 'Hours to answer a message', default: '24' },
  { key: 'turnaround_large', label: 'Turnaround, tables, trays, blankets and bundles', default: '7-10 business days' },
  { key: 'turnaround_small', label: 'Turnaround, buttons, shirts, flags and small items', default: '3-5 business days' },
  { key: 'rush_express_hours', label: 'Express rush window (hours)', default: '48' },
  { key: 'cancel_menu_design_charge', label: 'Design charge kept if a menu is cancelled after its proof', default: '$15' },
  { key: 'proof_reply_hours', label: 'Hours to answer a proof and keep a need-by date', default: '24' },
  { key: 'quote_valid_days', label: 'Days a custom quote holds', default: '14' },
  { key: 'report_days', label: 'Days after delivery or pickup to report a problem', default: '7' },
  { key: 'refund_business_days', label: 'Business days to send a refund', default: '7' },
  { key: 'pickup_hold_days', label: 'Days a finished order is held for pickup', default: '30' },
  { key: 'ship_countries', label: 'Where you ship', default: 'the United States' },
  { key: 'card_cancel_minutes', label: 'Minutes a card can still be cancelled after approval', default: '60' },
  { key: 'card_mail_days', from: (S) => String(S.card_mail_days) },
  { key: 'photo_delete_days', label: 'Days to delete photos when asked', default: '7' },
  { key: 'card_orderby_business_days', label: 'Order a card this many business days before the date', default: '6' },
  { key: 'card_lost_report_days', label: 'Days to report a card that never arrived', default: '21' },
  { key: 'retention_order_years', label: 'Years order and payment records are kept (ask your accountant)', default: '7' },
  { key: 'deletion_response_days', label: 'Days to finish a deletion or access request', default: '30' },
  { key: 'optout_business_days', label: 'Business days to honor an unsubscribe (10 at most)', default: '10' },
  { key: 'breach_notice_days', label: 'Days to notify after a data breach (45 at most)', default: '45' }
];
// Settings defaults that belong with the registry: the plain-wording tokens and the pickup city.
export const TOKEN_DEFAULTS = Object.fromEntries(TOKENS.filter((t) => !t.from).map((t) => [t.setting || 'tok_' + t.key, t.default]));
export const EDITABLE_TOKENS = TOKENS.filter((t) => !t.from);
export const tokenSettingKey = (t) => t.setting || 'tok_' + t.key;

export function tokenValues(S, effectiveDate = '') {
  const out = { effective_date: effectiveDate };
  for (const t of TOKENS) out[t.key] = t.from ? String(t.from(S) ?? '') : String(S[tokenSettingKey(t)] || t.default);
  return out;
}
export function unknownTokens(md, values) {
  return [...new Set([...String(md).matchAll(/\{\{\s*([a-z_]+)\s*\}\}/g)].map((m) => m[1]))].filter((k) => !(k in values));
}
export const fillTokens = (md, values) => String(md).replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (m, k) => (k in values ? values[k] : m));

const safeHref = (h) => /^(\/(?!\/)|https:\/\/|mailto:)/.test(String(h || ''));
const md = new Marked({ gfm: true, breaks: false, renderer: {
  html: ({ text }) => esc(text),
  link({ href, title, tokens }) {
    const inner = this.parser.parseInline(tokens);
    if (!safeHref(href)) return inner;
    const ext = /^https:/.test(href) ? ' rel="noopener noreferrer" target="_blank"' : '';
    return `<a href="${esc(href)}"${title ? ` title="${esc(title)}"` : ''}${ext}>${inner}</a>`;
  },
  image: ({ text }) => esc(text)
} });
export const renderMarkdown = (src) => md.parse(String(src || ''), { async: false });

// ---- storage
export async function ensurePolicies(env) {
  const have = new Set((await env.DB.prepare('SELECT slug FROM policies').all()).results.map((r) => r.slug));
  for (const slug of POLICY_SLUGS) {
    if (have.has(slug)) continue;
    const seed = POLICY_SEED[slug]; if (!seed) continue;
    const day = todayIn(); // store time (America/Chicago), not UTC: an evening seed would otherwise carry tomorrow's date
    await env.DB.batch([
      env.DB.prepare('INSERT OR IGNORE INTO policies(slug,title,body_md,version,updated_at,effective_date) VALUES(?,?,?,1,?,?)').bind(slug, seed.title, seed.body, nowIso(), day),
      env.DB.prepare('INSERT OR IGNORE INTO policy_versions(slug,version,title,body_md,saved_at,effective_date,note) VALUES(?,1,?,?,?,?,?)').bind(slug, seed.title, seed.body, nowIso(), day, 'Starting text')
    ]);
  }
  await applyPolicyUpgrades(env);
}
// ---- upgrades to a page already saved live (19 Dec 2026). A seed change only reaches new databases; an upgrade rewrites a
// saved page as a NEW version (history kept, restorable) through savePolicy, and ONLY when the page still holds the exact
// seeded text it replaces. If she has edited that part, nothing is touched. Each upgrade runs once (a settings row remembers it).
const SHIP_TIERS = /We ship to \{\{ship_countries\}\} only\. Flat rates, charged at checkout:\n- Small items[^\n]*\n- Medium items[^\n]*\n- Large items[^\n]*\n- Tables, trays and table bundles: pickup, or shipping by quote\.\n/;
// Microsoft Clarity (19 Dec 2026): the privacy page must name it before it records anyone, and the old "only the cookies the site needs"
// sentence would be false. The exact seeded sentence is replaced; if she changed that part, the analytics paragraph is added at the end instead.
const OLD_COOKIES = '### Cookies\nWe use only the cookies the site needs to work: your cart, checkout, and a security check against bots. No ad trackers and no selling of browsing data.\n';
const ANTHROPIC_LINE = '- **Anthropic (Claude):** suggests card drafts from the details you type; does not use them to train its AI.\n';
export const CLARITY_BULLET = '- **Microsoft Clarity:** free visitor analytics on our public pages (see Cookies and analytics below).\n';
export const CLARITY_COOKIES = '### Cookies and analytics\nWe use the cookies the site needs to work: your cart, checkout, and a security check against bots. On our public pages we also use Microsoft Clarity, a free analytics tool that shows us where visitors tap and scroll, so we can make the site easier to use. Clarity sets its own cookies and receives the pages you view and how you move around them. It is turned off in our admin and on the checkout, order, proof and payment pages, and on a card once you have started it, and it never records what you type. No ad trackers and no selling of browsing data.\n';
function clarityPrivacy(body) {
  if (/Microsoft Clarity/i.test(body)) return null; // she already names it
  let b = body.includes(OLD_COOKIES) ? body.replace(OLD_COOKIES, () => CLARITY_COOKIES) : body.replace(/\n*$/, '\n\n') + CLARITY_COOKIES;
  if (b.includes(ANTHROPIC_LINE)) b = b.replace(ANTHROPIC_LINE, (m) => m + CLARITY_BULLET);
  return b;
}
export const POLICY_UPGRADES = [
  { id: 'clarity_privacy_2026_12_19', slug: 'privacy', note: 'Names Microsoft Clarity analytics', apply: clarityPrivacy },
  { id: 'ship_flat_2026_12_19', slug: 'shipping', note: 'One flat shipping rate',
    apply: (body) => SHIP_TIERS.test(body) ? body.replace(SHIP_TIERS, () => 'We ship to {{ship_countries}} only. Shipping is one flat rate of {{ship_flat}} per order, charged at checkout, whatever the size of the item. Tennessee sales tax is added where it applies.\n- Tables, trays and table bundles: pickup, or shipping by quote.\n') : null }
];
export async function applyPolicyUpgrades(env) {
  const done = new Set((await env.DB.prepare("SELECT key FROM settings WHERE key LIKE 'policy_upgrade_%'").all()).results.map((r) => r.key));
  for (const u of POLICY_UPGRADES) {
    const key = 'policy_upgrade_' + u.id;
    if (done.has(key)) continue;
    const cur = await env.DB.prepare('SELECT title, body_md FROM policies WHERE slug=?').bind(u.slug).first();
    if (!cur) continue; // not saved yet: the seed already has the new text
    // claim first (also stops savePolicy -> getPolicy -> ensurePolicies from running this again, and two requests from both saving)
    const claim = await env.DB.prepare("INSERT OR IGNORE INTO settings(key,value) VALUES(?,'running')").bind(key).run();
    if (!claim.meta?.changes) continue;
    try {
      const next = u.apply(cur.body_md);
      if (next !== null) await savePolicy(env, { timezone: 'America/Chicago' }, u.slug, { title: cur.title, body: next, note: u.note });
      await env.DB.prepare('UPDATE settings SET value=? WHERE key=?').bind(next !== null ? 'applied' : 'skipped: page was edited', key).run();
    } catch { await env.DB.prepare('DELETE FROM settings WHERE key=?').bind(key).run(); } // try again on the next visit
  }
}
export async function getPolicy(env, slug) {
  await ensurePolicies(env);
  return (await env.DB.prepare('SELECT * FROM policies WHERE slug=?').bind(slug).first()) || null;
}
export async function listPolicies(env) {
  await ensurePolicies(env);
  return (await env.DB.prepare('SELECT slug,title,version,updated_at,effective_date FROM policies').all()).results;
}
export async function policyVersions(env, slug) {
  return (await env.DB.prepare('SELECT id,version,title,saved_at,effective_date,note FROM policy_versions WHERE slug=? ORDER BY version DESC').bind(slug).all()).results;
}
// Saves new text as the next version. The effective date is set automatically to today (store time zone).
export async function savePolicy(env, S, slug, { title, body, note = '' }) {
  const cur = await getPolicy(env, slug);
  if (!cur) return { ok: false };
  const day = todayIn(S.timezone), v = cur.version + 1;
  await env.DB.batch([
    env.DB.prepare('INSERT INTO policy_versions(slug,version,title,body_md,saved_at,effective_date,note) VALUES(?,?,?,?,?,?,?)').bind(slug, v, title, body, nowIso(), day, note.slice(0, 200)),
    env.DB.prepare('UPDATE policies SET title=?, body_md=?, version=?, updated_at=?, effective_date=? WHERE slug=?').bind(title, body, v, nowIso(), day, slug)
  ]);
  return { ok: true, version: v };
}
// Restore = save an old version's text as a NEW version, so the history is never rewritten.
export async function restorePolicy(env, S, slug, version) {
  const old = await env.DB.prepare('SELECT title, body_md FROM policy_versions WHERE slug=? AND version=?').bind(slug, version).first();
  if (!old) return { ok: false };
  return savePolicy(env, S, slug, { title: old.title, body: old.body_md, note: `Restored version ${version}` });
}
export function renderPolicy(S, row, body = row.body_md, title = row.title) {
  const v = tokenValues(S, row.effective_date ? prettyDay(row.effective_date) : '');
  return { title: fillTokens(title, v), htmlText: renderMarkdown(fillTokens(body, v)), unknown: unknownTokens(body + ' ' + title, v) };
}
const prettyDay = (d) => { const [y, m, dd] = d.split('-').map(Number); return `${MONTHS[m - 1]} ${dd}, ${y}`; };
// "terms:3,privacy:2,..." logged on an order at checkout so we can show which wording the customer agreed to.
export async function policyVersionString(env) {
  const rows = await listPolicies(env);
  return POLICY_SLUGS.filter((s) => !s.startsWith('checkout')).map((s) => `${s}:${rows.find((r) => r.slug === s)?.version ?? 0}`).join(',');
}

// The box shown above the single "I agree" checkbox at checkout: the short summary plus a link to each page.
export async function checkoutBox(env, S, slug = 'checkout') {
  const row = await getPolicy(env, slug === 'checkout-cards' ? 'checkout-cards' : 'checkout');
  const { htmlText } = row ? renderPolicy(S, row) : { htmlText: '' };
  const links = POLICY_PAGES.map((p) => `<a href="${p.path}" target="_blank">${esc(p.label)}</a>`).join(', ');
  return raw(`<div class="policybox"><div class="prose">${htmlText}</div><p class="small">Read the full pages: ${links}.</p></div>
<label class="check"><input type="checkbox" name="agree" value="1" required><span>I have read the summary above and the linked pages, and I agree to them.</span></label>`);
}
