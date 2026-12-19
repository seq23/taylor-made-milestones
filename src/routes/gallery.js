// The public card-design gallery on the card line's own address: every design Brittny keeps live, browsable by occasion and style.
// It reads card_designs (Keep/Retire in /admin/designs decide what shows); on an outage it shows the built-in Runware catalog, never an empty
// page and never the old drawn set. Choosing a design for an order is not built here: this page only shows the library.
import { html, raw, esc } from '../lib/util.js';
import { page, htmlResponse } from '../lib/layout.js';
import { isLocalHost } from '../lib/payments.js';
import { STYLES } from '../lib/designs.js';
import { LIB_STYLES, occasionLabel, publicGallery, libraryLoaded, catalogRow, previewKey, CATALOG_ID } from '../lib/library.js';

const HEAVEN = { theme: 'heavenly', current: 'cards' };
const STYLE_NAMES = { ...STYLES, ...LIB_STYLES };
const onCardsHost = (ctx) => (!!ctx.env.CARDS_HOST && ctx.url.hostname === ctx.env.CARDS_HOST) || isLocalHost(ctx.url);
const notFound = (ctx) => htmlResponse(page(ctx, { title: 'Not found', noindex: true, ...HEAVEN, body: html`<h1>We couldn\u2019t find that page</h1><p><a href="/cards">Start a card</a></p>` }), 404);

const href = (occ, style, lang) => { const q = new URLSearchParams(); if (occ) q.set('occ', occ); if (style) q.set('style', style); if (lang === 'es') q.set('lang', 'es'); const s = q.toString(); return '/card-designs' + (s ? '?' + s : ''); };

async function gallery(ctx) {
  if (!onCardsHost(ctx)) return notFound(ctx);
  const sp = ctx.url.searchParams;
  const lang = sp.get('lang') === 'es' ? 'es' : 'en';
  const { designs, fallback } = await publicGallery(ctx.env);
  const names = Object.fromEntries((ctx.occasions || []).map((o) => [o.slug, o.name]));
  const occ = sp.get('occ') || '', style = sp.get('style') || '';
  const shown = designs.filter((d) => (!occ || d.occasions.includes(occ)) && (!style || d.style === style));
  const occs = [...new Set(designs.flatMap((d) => d.occasions))].sort((a, b) => occasionLabel(a, names).localeCompare(occasionLabel(b, names)));
  const styles = [...new Set(designs.map((d) => d.style))].filter((s) => STYLE_NAMES[s]).sort();
  const chip = (label, to, on) => html`<a class="chip" href="${to}"${on ? raw(' aria-current="true"') : ''}>${label}</a>`;
  const card = (d) => html`<li class="gal-card"><img src="/card-designs/img/${d.ref}/front${lang === 'es' ? '?lang=es' : ''}" alt="${d.name}${lang === 'es' && d.headlineEs ? ': ' + d.headlineEs : d.headline ? ': ' + d.headline : ''}" width="425" height="583" loading="lazy" decoding="async">
<b>${d.name}</b><small>${STYLE_NAMES[d.style] || ''}${d.occasions[0] ? ' \u00b7 ' + occasionLabel(d.occasions[0], names) : ''}</small></li>`;
  const body = html`<h1>Our card designs</h1>
<p class="lead">${designs.length} designs for every season, tradition and kind of day. Every card is printed on thick card stock and mailed in the United States. When you start a card, we help you write the words.</p>
<p><a class="btn" href="/cards">Start a card</a></p>
<nav class="chips" aria-label="Language"><span class="small gal-lang">Language</span>${chip('English', href(occ, style, 'en'), lang === 'en')}${chip('Espa\u00f1ol', href(occ, style, 'es'), lang === 'es')}</nav>
<details class="gal-filter"${occ || style ? raw(' open') : ''}><summary>Filter by occasion or style</summary>
<nav class="chips" aria-label="Occasion">${chip('All designs', href('', style, lang), !occ)}${occs.map((o) => chip(occasionLabel(o, names), href(o, style, lang), occ === o))}</nav>
<nav class="chips" aria-label="Style">${chip('Every style', href(occ, '', lang), !style)}${styles.map((s) => chip(STYLE_NAMES[s], href(occ, s, lang), style === s))}</nav></details>
<p class="small" role="status">${shown.length} of ${designs.length} shown.</p>
${shown.length ? html`<ul class="gal">${shown.map(card)}</ul>` : html`<p>No designs match that filter. <a href="${href('', '', lang)}">See all designs</a>.</p>`}`;
  return htmlResponse(page(ctx, { title: 'Our card designs', fullTitle: `Card designs | ${ctx.S.card_line_name}`, desc: 'Browse the sympathy, remembrance and holiday card designs from Heavenly Hello.', canonical: '/card-designs', ...HEAVEN, body }), 200, fallback ? { 'cache-control': 'no-store' } : {});
}

// One picture of one design. Library designs follow Keep and Retire (a retired or waiting one is 404). If the table cannot be read, or the library
// was never loaded, the picture is found from the catalog id alone, so the page does not break on an outage.
async function img(ctx, ref, side) {
  if (!onCardsHost(ctx)) return notFound(ctx);
  const lang = ctx.url.searchParams.get('lang') === 'es' ? 'es' : 'en';
  const headers = (type) => ({ 'content-type': type, 'cache-control': 'public, max-age=300', 'x-content-type-options': 'nosniff' });
  let key = null, type = 'image/png';
  const loaded = await libraryLoaded(ctx.env);
  if (/^u\d+$/.test(ref) && loaded !== null) {
    const d = await ctx.env.DB.prepare("SELECT front_key,back_key,front_type,back_type FROM card_designs WHERE id=? AND source='upload' AND status='live'").bind(Number(ref.slice(1))).first().catch(() => null);
    key = d && (side === 'back' ? d.back_key : d.front_key); type = d && (side === 'back' ? d.back_type : d.front_type);
  } else if (CATALOG_ID.test(ref)) {
    if (loaded) {
      const d = await ctx.env.DB.prepare("SELECT 1 x FROM card_designs WHERE catalog_id=? AND status='live'").bind(ref).first().catch(() => null);
      if (d) key = previewKey(ref, side, lang);
    } else if (catalogRow(ref)) key = previewKey(ref, side, lang);
  }
  const obj = key ? await ctx.env.R2.get(key).catch(() => null) : null;
  if (!obj) return new Response('Not found', { status: 404 });
  return new Response(obj.body, { headers: headers(type || 'image/png') });
}

export const galleryRoutes = [
  ['GET', /^\/card-designs$/, gallery],
  ['GET', /^\/card-designs\/img\/([A-Za-z0-9-]+)\/(front|back)$/, img]
];
