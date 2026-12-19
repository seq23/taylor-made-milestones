// The public card-design gallery on the card line's own address: every design Brittny keeps live, browsable by occasion and style.
// It reads card_designs (Keep/Retire in /admin/designs decide what shows); on an outage it shows the built-in Runware catalog, never an empty
// page and never the old drawn set. Choosing a design for an order is not built here: this page only shows the library.
import { html, raw, esc } from '../lib/util.js';
import { page, htmlResponse } from '../lib/layout.js';
import { isLocalHost } from '../lib/payments.js';
import { STYLES } from '../lib/designs.js';
import { startHref, isRef } from '../lib/pick.js';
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
  const q = (d) => { const x = new URLSearchParams(); if (occ) x.set('occ', occ); if (style) x.set('style', style); if (lang === 'es') x.set('lang', 'es'); const t = x.toString(); return `/card-designs/${d.ref}${t ? '?' + t : ''}`; };
  const chip = (label, to, on) => html`<a class="chip" href="${to}"${on ? raw(' aria-current="true"') : ''}>${label}</a>`;
  const card = (d) => html`<li class="gal-card"><a class="gal-link" href="${q(d)}"><img src="/card-designs/img/${d.ref}/front?s=thumb${lang === 'es' ? '&lang=es' : ''}" alt="${d.name}${lang === 'es' && d.headlineEs ? ': ' + d.headlineEs : d.headline ? ': ' + d.headline : ''}" width="425" height="583" loading="lazy" decoding="async">
<b>${d.name}</b><small>${STYLE_NAMES[d.style] || ''}${d.occasions[0] ? ' \u00b7 ' + occasionLabel(d.occasions[0], names) : ''}</small></a></li>`;
  const opt = (v, label, cur) => html`<option value="${v}"${cur === v ? raw(' selected') : ''}>${label}</option>`;
  const body = html`<h1>Our card designs</h1>
<p class="lead">${designs.length} designs for every season, tradition and kind of day. Choose one to see it larger and start your card from it. Every card is printed on thick card stock and mailed in the United States.</p>
<nav class="chips" aria-label="Language"><span class="small gal-lang">Language</span>${chip('English', href(occ, style, 'en'), lang === 'en')}${chip('Espa\u00f1ol', href(occ, style, 'es'), lang === 'es')}</nav>
<form class="gal-filter" method="get" action="/card-designs">${lang === 'es' ? raw('<input type="hidden" name="lang" value="es">') : ''}
<div class="gal-sel"><label for="f-occ">Occasion</label><select id="f-occ" name="occ" data-autosubmit>${opt('', 'All occasions', occ)}${occs.map((o) => opt(o, occasionLabel(o, names), occ))}</select></div>
<div class="gal-sel"><label for="f-style">Style</label><select id="f-style" name="style" data-autosubmit>${opt('', 'Every style', style)}${styles.map((s) => opt(s, STYLE_NAMES[s], style))}</select></div>
<button class="btn" type="submit">Show</button></form>
<p class="small" role="status">${shown.length} of ${designs.length} shown.</p>
${shown.length ? html`<ul class="gal">${shown.map(card)}</ul>` : html`<p>No designs match that filter. <a href="${href('', '', lang)}">See all designs</a>.</p>`}
<p><a href="/cards">Not sure yet? Start a card and choose the design as your first step.</a></p>`;
  return htmlResponse(page(ctx, { title: 'Our card designs', fullTitle: `Card designs | ${ctx.S.card_line_name}`, desc: 'Browse the sympathy, remembrance and holiday card designs from Heavenly Hello.', canonical: '/card-designs', ...HEAVEN, scripts: ['/js/filter.js'], body }), 200, fallback ? { 'cache-control': 'no-store' } : {});
}

// One design, large: the front, the back when it has one, its name, occasion and style, and the one button that starts a card from it. Only a live
// design has a page (a retired or made-up ref is 404). On an outage the built-in catalog stands in, as the pictures do.
async function detail(ctx, ref) {
  if (!onCardsHost(ctx) || !isRef(ref)) return notFound(ctx);
  const sp = ctx.url.searchParams;
  const lang = sp.get('lang') === 'es' ? 'es' : 'en';
  const { designs, fallback } = await publicGallery(ctx.env);
  const d = designs.find((x) => x.ref === ref);
  if (!d) return notFound(ctx);
  const names = Object.fromEntries((ctx.occasions || []).map((o) => [o.slug, o.name]));
  const occ = (sp.get('occ') || '').slice(0, 60), style = (sp.get('style') || '').slice(0, 30);
  const l = lang === 'es' ? '?lang=es' : '';
  const head = lang === 'es' && d.headlineEs ? d.headlineEs : d.headline;
  const me = (lg) => { const x = new URLSearchParams(); if (occ) x.set('occ', occ); if (style) x.set('style', style); if (lg === 'es') x.set('lang', 'es'); const t = x.toString(); return `/card-designs/${d.ref}${t ? '?' + t : ''}`; };
  const back = href(occ, style, lang);
  const body = html`<p class="small"><a href="${back}">&larr; All designs</a></p>
<h1>${d.name}</h1>
<p class="lead">${d.occasions.map((o) => occasionLabel(o, names)).join(', ')}${STYLE_NAMES[d.style] ? ' \u00b7 ' + STYLE_NAMES[d.style] : ''}</p>
<nav class="chips" aria-label="Language"><span class="small gal-lang">Language</span>${chip2('English', me('en'), lang === 'en')}${chip2('Espa\u00f1ol', me('es'), lang === 'es')}</nav>
<div class="gal-big"><figure><img src="/card-designs/img/${d.ref}/front${l}" alt="${d.name}${head ? ': ' + head : ''}, the front of the card" width="425" height="583" decoding="async"><figcaption>Front</figcaption></figure>
${d.hasBack ? html`<figure><img src="/card-designs/img/${d.ref}/back${l}" alt="${d.name}, the back of the card" width="425" height="583" loading="lazy" decoding="async"><figcaption>Back</figcaption></figure>` : ''}</div>
<p><a class="btn" href="${startHref(ctx, d, occ)}">Start a card with this design</a></p>
<p class="small">You add the photo and the words. We print it on thick card stock and mail it in the United States.</p>`;
  return htmlResponse(page(ctx, { title: d.name, fullTitle: `${d.name} | Card designs | ${ctx.S.card_line_name}`, desc: `${d.name}: a card design from ${ctx.S.card_line_name}. See it larger and start your card from it.`, canonical: `/card-designs/${d.ref}`, ...HEAVEN, body }), 200, fallback ? { 'cache-control': 'no-store' } : {});
}
const chip2 = (label, to, on) => html`<a class="chip" href="${to}"${on ? raw(' aria-current="true"') : ''}>${label}</a>`;

// A small webp of a design (480 px wide, about 20-60 KB), made once by the Cloudflare Images binding and kept in R2 under thumb/.
// Returns the bytes, or null when it cannot be made, so the caller falls back to the full picture.
const THUMB_W = 480;
async function thumb(env, key) {
  const tk = `thumb/${THUMB_W}/${key}.webp`;
  try {
    const have = await env.R2.get(tk);
    if (have) return have.body;
    if (!env.IMAGES) return null;
    const src = await env.R2.get(key);
    if (!src) return null;
    const out = await env.IMAGES.input(src.body).transform({ width: THUMB_W }).output({ format: 'image/webp', quality: 75 });
    const bytes = await out.response().arrayBuffer();
    if (!bytes.byteLength) return null;
    await env.R2.put(tk, bytes, { httpMetadata: { contentType: 'image/webp' } }).catch(() => {});
    return bytes;
  } catch { return null; }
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
    const d = await ctx.env.DB.prepare("SELECT front_key,back_key,front_type,back_type FROM card_designs WHERE id=? AND source IN ('upload','ai') AND status='live'").bind(Number(ref.slice(1))).first().catch(() => null);
    key = d && (side === 'back' ? d.back_key : d.front_key); type = d && (side === 'back' ? d.back_type : d.front_type);
  } else if (CATALOG_ID.test(ref)) {
    if (loaded) {
      const d = await ctx.env.DB.prepare("SELECT 1 x FROM card_designs WHERE catalog_id=? AND status='live'").bind(ref).first().catch(() => null);
      if (d) key = previewKey(ref, side, lang);
    } else if (catalogRow(ref)) key = previewKey(ref, side, lang);
  }
  if (key && ctx.url.searchParams.get('s') === 'thumb') {
    const t = await thumb(ctx.env, key);
    if (t) return new Response(t, { headers: { ...headers('image/webp'), 'cache-control': 'public, max-age=3600', 'x-thumb': '1' } });
    // no thumbnail could be made (no Images binding, over the free monthly limit, a bad file): the full picture, so the page never breaks
  }
  const obj = key ? await ctx.env.R2.get(key).catch(() => null) : null;
  if (!obj) return new Response('Not found', { status: 404 });
  return new Response(obj.body, { headers: headers(type || 'image/png') });
}

export const galleryRoutes = [
  ['GET', /^\/card-designs$/, gallery],
  ['GET', /^\/card-designs\/([A-Za-z0-9-]+)$/, detail],
  ['GET', /^\/card-designs\/img\/([A-Za-z0-9-]+)\/(front|back)$/, img]
];
