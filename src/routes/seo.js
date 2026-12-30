// robots.txt, sitemap.xml and llms.txt. Every address comes from siteOrigin (the host being asked), every fact from Settings.
// The card line's host lists only its own pages; the shop's host never lists card pages.
import { esc } from '../lib/util.js';
import { siteOrigin } from '../lib/layout.js';
import { POLICY_PAGES } from '../lib/policies.js';
import { money } from '../lib/util.js';
import { pickupLine } from '../lib/delivery.js';
import { landingMeta } from '../lib/landing.js';
import { INDEXNOW_KEY } from '../lib/indexnow.js';
import { questionList } from '../lib/questions.js';

const BLOCKED = ['/admin', '/checkout', '/order', '/proof', '/webhooks', '/api', '/pay', '/test-checkout', '/checkout-health', '/cards/'];
const onCards = (ctx) => !!ctx.env.CARDS_HOST && ctx.url.hostname === ctx.env.CARDS_HOST;
const plain = (body, type) => new Response(body, { headers: { 'content-type': `${type}; charset=utf-8`, 'cache-control': 'public, max-age=3600' } });

async function browseItems(env) {
  const { results } = await env.DB.prepare('SELECT slug, name, blurb, kind, config_json FROM items WHERE active=1 ORDER BY sort, id').all();
  return results.filter((i) => { try { return !JSON.parse(i.config_json || '{}').addon; } catch { return true; } });
}

function robots(ctx) {
  // Content-Signal (contentsignals.org): search and AI answers may use the pages, training on them may not.
  const lines = ['User-agent: *', 'Content-Signal: search=yes, ai-input=yes, ai-train=no', ...BLOCKED.map((p) => `Disallow: ${p}`), '', `Sitemap: ${siteOrigin(ctx)}/sitemap.xml`];
  return plain(lines.join('\n') + '\n', 'text/plain');
}

async function sitemap(ctx) {
  const o = siteOrigin(ctx);
  const site = onCards(ctx) ? 'hh' : 'tmm';
  const landing = landingMeta(site);
  const home = onCards(ctx) ? ['/', '/card-designs'] : ['/', '/shop', '/custom', '/contact', ...(await browseItems(ctx.env)).map((i) => `/shop/${i.slug}`), ...POLICY_PAGES.map((p) => p.path)];
  const qs = await questionList(ctx);
  const questions = qs.length ? [{ path: '/questions/' }, ...qs.map((q) => ({ path: `/questions/${q.slug}/`, updated: q.lastmod }))] : [];
  const rows = [...home.map((path) => ({ path })), ...landing, ...questions].map((r) => `<url><loc>${esc(o + r.path)}</loc>${r.updated ? `<lastmod>${r.updated}</lastmod>` : ''}</url>`);
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rows.join('\n')}\n</urlset>\n`;
  return plain(xml, 'application/xml');
}

async function llms(ctx) {
  const { S } = ctx; const o = siteOrigin(ctx);
  const qs = await questionList(ctx);
  const asked = qs.length ? `\n\n## Questions\n${qs.map((q) => `- [${q.title}](${o}/questions/${q.slug}/)`).join('\n')}` : '';
  const guides = landingMeta(onCards(ctx) ? 'hh' : 'tmm').map((g) => `- [${g.title}](${o}${g.path})`).join('\n');
  if (onCards(ctx)) {
    return plain(`# ${S.card_line_name}\n\n> Sympathy and remembrance cards written from the sender's own memories, printed and mailed by ${S.store_name}. The card is a gift from the sender, never the real words of the person who died.\n\n- Make a card: ${o}/\n- Browse card designs: ${o}/card-designs\n- Price: ${money(Number(S.card_price_1))} per card plus Tennessee sales tax for Tennessee addresses; we mail it by USPS First-Class.\n- AI drafts the words from the memories the sender shares, and the sender edits and approves every word. The back of the card says it was written by the sender, imagining a conversation.\n\n## Guides\n${guides}${asked}\n`, 'text/plain');
  }
  const items = await browseItems(ctx.env);
  const list = items.filter((i) => i.kind !== 'quote').map((i) => `- [${i.name}](${o}/shop/${i.slug}): ${i.blurb}`).join('\n');
  return plain(`# ${S.store_name}\n\n> ${S.business_tagline || 'Custom keepsakes, banners and party goods, designed with you.'}\n\nEvery order is made for you from your photos and words. We send a proof first, and nothing is made until you approve it.\n\n## How to order\n- Shop: ${o}/shop\n- Something else in mind: ${o}/custom\n- Questions: ${o}/contact\n\n## Fulfillment\n- ${pickupLine(S)}\n- Shipping is one flat rate per order (${money(Number(S.ship_small_cents))} at checkout; tables and trays are quoted), and Tennessee sales tax applies to pickup and Tennessee addresses.\n\n## Items\n${list}\n\n## Guides\n${guides}${asked}\n\n## Policies\n${POLICY_PAGES.map((p) => `- [${p.label}](${o}${p.path})`).join('\n')}\n`, 'text/plain');
}

export const seoRoutes = [
  ['GET', /^\/robots\.txt$/, robots],
  ['GET', /^\/sitemap\.xml$/, sitemap],
  ['GET', /^\/llms\.txt$/, llms],
  ['GET', new RegExp(`^\\/${INDEXNOW_KEY}\\.txt$`), () => plain(INDEXNOW_KEY, 'text/plain')]
];
