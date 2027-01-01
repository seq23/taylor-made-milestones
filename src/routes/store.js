import { html, raw, money, clean, isEmail, toInt, json, redirect, formData, field, nowIso, esc } from '../lib/util.js';
import { page, htmlResponse, bannerHtml, flash, hostLinks, siteOrigin } from '../lib/layout.js';
import { needByCheck, priceLines, totals, rushFee, addonLines } from '../lib/pricing.js';
import { prettyYear, addDays } from '../lib/dates.js';
import { storeUpload } from '../lib/uploads.js';
import { UPLOAD } from '../lib/config.js';
import { hit } from '../lib/db.js';
import { clientIp } from '../lib/util.js';
import { stripeCheckoutProbe } from '../lib/payments.js';
import { loadSiteText } from '../lib/sitetext.js';
import { pickupLine } from '../lib/delivery.js';
import { GROUPS, LEGACY_ANCHORS, HOME_SETTING, resolveSpots } from '../lib/catalog-layout.js';
import { priceTag, itemBySlug, draftAuth, newDraft, notifyOwner, requestReceived } from './common.js';

const lineFrom = (l) => (l.tiers?.length ? Math.min(...l.tiers.map((t) => t.cents)) : l.unit_cents * (l.qty_default ?? 1));
const firstPrice = (cfg) => (cfg.lines || []).filter((l) => l.tiers?.length || (l.qty_min ?? 1) > 0 || l.qty_default > 0).reduce((s, l) => s + lineFrom(l), 0);
// Product structured data from the item's own numbers: name, blurb, the price people see on the page, and "made to order" (nothing is in stock).
// A quote-only item has no price, so it carries no offer rather than a made-up one.
function productLd(ctx, item) {
  const cfg = item.config;
  const ld = { '@context': 'https://schema.org', '@type': 'Product', name: item.name, description: item.blurb, url: `${siteOrigin(ctx)}/shop/${item.slug}`, brand: { '@type': 'Brand', name: ctx.S.store_name } };
  if (item.photo_key) ld.image = `${siteOrigin(ctx)}/img/product/${item.slug}`;
  const qf = item.kind !== 'checkout' && !cfg.addon ? quoteFrom(cfg) : null;
  if (qf) ld.offers = { '@type': 'AggregateOffer', lowPrice: (qf.cents / 100).toFixed(2), priceCurrency: 'USD', availability: 'https://schema.org/MadeToOrder', url: ld.url };
  if (item.kind === 'checkout' && !cfg.addon) {
    const price = (firstPrice(cfg) / 100).toFixed(2);
    const offer = { priceCurrency: 'USD', availability: 'https://schema.org/MadeToOrder', url: ld.url };
    ld.offers = isFrom(cfg) ? { '@type': 'AggregateOffer', lowPrice: price, ...offer } : { '@type': 'Offer', price, ...offer };
  }
  return ld;
}
// A quote-only item can carry a "from" price Brittny sets in Products (config.from = { cents, note }). It is shown and put in the search data, but the item stays a request: the exact price is quoted.
export const quoteFrom = (cfg) => { const f = cfg?.from; return f && Number.isInteger(f.cents) && f.cents > 0 ? { cents: f.cents, note: typeof f.note === 'string' ? f.note : '' } : null; };
const isFrom = (cfg) => (cfg.lines || []).some((l) => l.tiers?.length > 1 || l.options?.some((o) => o.delta_cents)) || (cfg.lines || []).length > 1;
// A picture is a computer-made sample unless it is the photo Brittny herself uploaded (items.real_photo_key). A key a script loaded never matches, so it stays a sample.
export const isSample = (it) => !!it.photo_key && it.photo_key !== it.real_photo_key;
export const SAMPLE_LINE = 'Sample picture: yours is printed with your photos';
// A product photo with its honest caption, or a plain tile with the first letter until she adds one.
export const thumb = (it) => it.photo_key ? html`<figure class="pic"><img class="thumb" src="/img/product/${it.slug}?v=${it.photo_key.slice(-6)}" alt="${it.name}" loading="lazy">${isSample(it) ? html`<figcaption class="sample">${SAMPLE_LINE}</figcaption>` : ''}</figure>` : html`<div class="thumb ph" role="img" aria-label="Photo coming soon">${String(it.name).charAt(0)}</div>`;

// Home: what she sells, with prices, on the first screens. The tiles come from the product list so prices never drift.
const FEATURED = ['memorial-buttons', 'funeral-bulk-tees', 'memorial-blanket', 'senior-banner'];
const smsHref = (phone) => { const d = String(phone || '').replace(/\D/g, ''); return d.length === 10 ? `sms:+1${d}` : d.length === 11 && d[0] === '1' ? `sms:+${d}` : ''; };
// One "Shop by occasion" tile. A collage shows four photos; a missing or retired pick has already fallen back (resolveSpots) and a product with no photo is a plain tile.
function occasionTile(g, count, spots) {
  const pics = spots.map((sp) => sp.item ? html`<img src="/img/product/${sp.item.slug}?v=${sp.item.photo_key.slice(-6)}" alt="" loading="lazy">` : html`<span class="occ-ph" aria-hidden="true">${String((sp.plain || {}).name || g.name).charAt(0)}</span>`);
  const sample = spots.some((sp) => sp.item && isSample(sp.item));
  return html`<a class="card occ ${spots.length > 1 ? 'occ-collage' : 'occ-one'}" href="/shop#${g.slug}"><div class="occ-pics occ-${spots.length}">${pics}</div><div class="occ-body"><h3>${g.name}</h3><p class="blurb">${g.blurb}</p>${sample ? html`<p class="sample">${SAMPLE_LINE}</p>` : ''}<p class="occ-more">See all ${count}</p></div></a>`;
}
// About and Questions blocks: nothing is written for them today, so they show only after Brittny presses Apply on her own words.
const aboutBlock = (T) => (T('home_about') ? html`<section class="about-block"><h2>Who makes this</h2><p>${T('home_about')}</p></section>` : '');
const faqBlock = (T) => {
  const pairs = [1, 2, 3].map((n) => [T(`home_faq_${n}_q`), T(`home_faq_${n}_a`)]).filter(([q, a]) => q && a);
  return pairs.length ? html`<section class="faq-block"><h2>Questions people ask</h2>${pairs.map(([q, a]) => html`<h3>${q}</h3><p>${a}</p>`)}</section>` : '';
};
async function home(ctx) {
  const { S, env } = ctx;
  const T = await loadSiteText(env);
  const L = hostLinks(ctx);
  const { results: items } = await env.DB.prepare('SELECT * FROM items WHERE active=1').all();
  const { results: cats } = await env.DB.prepare('SELECT * FROM categories WHERE active=1 ORDER BY sort, id').all();
  const bySlug = new Map(items.map((i) => [i.slug, i]));
  const spots = resolveSpots(S[HOME_SETTING], bySlug);
  const picks = spots.filter((sp) => sp.group === 'popular').map((sp) => sp.item).filter(Boolean);
  const count = (slug) => items.filter((i) => i.category === slug && !JSON.parse(i.config_json || '{}').addon).length;
  const occasions = GROUPS.filter((g) => g.active && cats.some((c) => c.slug === g.slug) && count(g.slug)).map((g) => {
    const c = cats.find((x) => x.slug === g.slug);
    return occasionTile({ slug: c.slug, name: c.name, blurb: c.blurb || g.blurb }, count(g.slug), spots.filter((sp) => sp.group === g.slug));
  });
  const payLater = Number(S.bnpl_note_min_cents || 0);
  const sms = smsHref(S.contact_phone);
  const lead = html`${bannerHtml(ctx)}
<section class="hero"><div class="hero-in">
  <p class="gold-line small on-band">${T('home_kicker')}</p>
  <h1>Personalized Creations for Every&nbsp;Occasion, Every&nbsp;Celebration &amp; Every&nbsp;Memory</h1>
  <p class="hero-sub"><span>Custom Memorial Keepsakes •</span> <span>Personalized Gifts •</span> <span>Graduation Essentials •</span> <span>Custom Apparel &amp; More</span></p>
  <p>${T('home_hero')}</p>
  <a class="btn" href="/shop">Shop everything</a> <a class="btn ghost on-band" href="/custom">Make Something Custom</a>
  <p class="small on-band">Pickup in Bartlett, TN or shipped anywhere in the US.${sms ? html` <a class="link" href="${sms}">Service coming up? Text Brittny at ${S.contact_phone}</a>` : ''}</p>
</div></section>`;
  const body = html`
${occasions.length ? html`<h2 class="home-h">Shop by occasion</h2><div class="occ-grid">${occasions}</div>` : ''}
${picks.length ? html`<h2>Popular right now</h2><div class="catalog">${picks.map((i) => tile(S, i))}</div><p class="see-all"><a class="btn ghost" href="/shop">See everything we make</a></p>` : ''}
<div class="grid two">
  <a class="card" href="/custom"><h3>Something else in mind?</h3><p>${T('home_custom')}</p></a>
  <a class="card card-line" href="${L.cards}"><p class="small card-line-k">Our card line ${raw('&#8599;')}</p><h3>${S.card_line_name} cards</h3><p>A keepsake greeting card written from your own memories of someone you miss, for a person you love. Printed and mailed for you.</p></a>
</div>
<h2>How it works</h2>
<ol>
  <li><b>Pick the date you need it by.</b> We tell you right away whether we can make it, and whether rush is open.</li>
  <li><b>Send your photos and words.</b> Names and dates exactly as you want them.</li>
  <li><b>Pay at checkout and approve your proof.</b> Nothing is made until you check the names and dates and say yes.</li>
</ol>
<p class="small">You pay the full price at checkout, before we start.${payLater ? html` On orders of ${money(payLater)} or more you can pay in 4 with Klarna, Afterpay or Affirm.` : ''} Questions first? <a href="${L.shop('/contact')}">Contact us</a>${S.contact_phone ? html` or text ${S.contact_phone}` : ''}.</p>
${aboutBlock(T)}${faqBlock(T)}`;
  const desc = 'Custom funeral programs, memorial buttons, memorial shirts, photo blankets and slates, plus senior banners and custom apparel. Pickup in Bartlett, TN or shipped. You approve a proof first.';
  const org = { '@context': 'https://schema.org', '@type': 'Organization', name: S.store_name, url: siteOrigin(ctx), description: desc, areaServed: 'Greater Memphis Area, TN', address: { '@type': 'PostalAddress', addressLocality: 'Bartlett', addressRegion: 'TN', addressCountry: 'US' } };
  return htmlResponse(page(ctx, { title: 'Memorial blankets, shirts and funeral programs in Memphis', fullTitle: 'Memorial blankets, shirts and funeral programs in Memphis | Taylor-Made Milestones', desc, canonical: '/', current: 'home', jsonld: org, lead, body, wide: true }));
}

export const SEASONS = { christmas: 'Christmas', valentines: 'Valentine\u2019s Day', 'mothers-day': 'Mother\u2019s Day', graduation: 'Graduation', memorial: 'Memorial', thanksgiving: 'Thanksgiving', football: 'Football season' };
async function shop(ctx) {
  const { S, env } = ctx;
  const season = ctx.url.searchParams.get('season');
  const { results: all } = await env.DB.prepare('SELECT * FROM items WHERE active=1 ORDER BY sort, id').all();
  const { results: cats } = await env.DB.prepare('SELECT * FROM categories WHERE active=1 ORDER BY sort, id').all();
  const results = season && SEASONS[season] ? all.filter((i) => i.seasons.split(',').includes(season)) : all;
  const chips = html`<p class="chips" aria-label="Show by season"><a class="chip${season ? '' : ' on'}" href="/shop">Everything</a>${Object.entries(SEASONS).filter(([k]) => all.some((i) => i.seasons.split(',').includes(k))).map(([k, label]) => html`<a class="chip${season === k ? ' on' : ''}" href="/shop?season=${k}">${label}</a>`)}</p>`;
  const sec = cats.map((c) => {
    const rows = results.filter((i) => i.category === c.slug);
    if (!rows.length) return '';
    const old = Object.entries(LEGACY_ANCHORS).filter(([, to]) => to === c.slug).map(([from]) => html`<span id="${from}"></span>`);
    return html`${old}<h2 id="${c.slug}">${c.name}</h2>${c.blurb ? html`<p class="group-blurb">${c.blurb}</p>` : ''}<div class="catalog">${rows.map((i) => tile(S, i))}</div>`;
  });
  const groupChips = cats.filter((c) => results.some((i) => i.category === c.slug));
  const jump = groupChips.length > 1 ? html`<p class="chips" aria-label="Jump to a group">${groupChips.map((c) => html`<a class="chip" href="#${c.slug}">${c.name}</a>`)}</p>` : '';
  return htmlResponse(page(ctx, { title: 'Shop', current: 'shop', canonical: '/shop', desc: 'Made-to-order keepsakes: blankets, tumblers, magnets, programs and more.', wide: true, body: html`<h1>What we make</h1><p>Every order starts with the date you need it by. Don\u2019t see it? <a class="btn" href="/custom">Make something custom</a></p>${jump}${chips}${sec.some(Boolean) ? sec : html`<p>Nothing is listed under that yet. <a href="/shop">See everything</a>.</p>`}` }));
}

// One catalogue tile: photo, name, two-line blurb, price (or "Ask for a quote").
export function tile(S, i) {
  const cfg = JSON.parse(i.config_json || '{}');
  const qf = i.kind === 'checkout' ? null : quoteFrom(cfg);
  const right = i.kind === 'checkout' ? priceTag(S, firstPrice(cfg), { from: isFrom(cfg) }) : qf ? html`${priceTag(S, qf.cents, { from: true })} <span class="small">\u00b7 quoted for your date and count</span>` : html`<span class="small">${i.kind === 'pickup_quote' ? 'Ask for a quote \u00b7 pickup only' : 'Ask for a quote'}</span>`;
  return html`<a class="card product" href="/shop/${i.slug}">${thumb(i)}<div class="pbody"><h3>${i.name}</h3><p class="blurb">${i.blurb}</p><p class="pprice">${right}</p></div></a>`;
}

export { loadFiles };
// Holiday order-by line for Christmas items (dates are settings). After the date it says so plainly and sends her to rush rules.
export function christmasLine(S, item, today) {
  const y = Number(today.slice(0, 4));
  const key = item.heavy ? 'orderby_christmas_heavy' : 'orderby_christmas_ship';
  const d = `${y}-${S[key] || '12-10'}`;
  const pretty = new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' });
  return today <= d ? html`<p class="help">For Christmas, order by <b>${pretty}</b>${item.heavy ? '' : S.orderby_christmas_pickup ? ' to ship (pickup is open a few days longer)' : ''}.</p>` : html`<p class="help">The Christmas order-by date (${pretty}) has passed. Rush rules apply; ask us if it can still be made.</p>`;
}
export async function loadAddons(env) {
  const { results } = await env.DB.prepare("SELECT * FROM items WHERE active=1 ORDER BY sort,id").all();
  return results.map((r) => ({ ...r, config: JSON.parse(r.config_json || '{}') })).filter((r) => r.config.addon);
}
export function itemForm(ctx, item, v = {}, error = null, files = []) {
  const { S } = ctx; const cfg = item.config;
  const isQuote = item.kind !== 'checkout';
  const rushLine = S.rush_open === '1'
    ? html`Rush is <b>open</b>: if you need it in fewer than ${item.lead_days} calendar days, rush adds ${S.rush_pct}% (at least ${money(Number(S.rush_min_cents))}). A date that fits our normal ${item.lead_days} calendar days costs nothing extra.`
    : html`Rush is <b>closed</b> right now. Dates that are at least ${item.lead_days} days out are fine.`;
  // Turnaround and reply time are Brittny's words from Settings > Policy wording (tok_turnaround_*, tok_reply_hours), never typed here.
  const turn = String((item.heavy ? S.tok_turnaround_large : S.tok_turnaround_small) || '').trim(), replyH = String(S.tok_reply_hours || '').trim();
  const turnLine = turn || replyH ? html`<p class="small turnaround" data-turnaround>${turn ? html`<b>Turnaround:</b> ${turn}.` : ''} ${replyH ? html`We reply within ${replyH} hours.` : ''}</p>` : '';
  const shipHint = isQuote ? '' : item.ship_class === 'pickup' ? html`<p class="small">${pickupLine(S)} We don\u2019t ship this item.</p>` : item.ship_class === 'quote' ? html`<p class="small">${pickupLine(S)} For shipping, ask us and we send a price.</p>` : html`<p class="small">${pickupLine(S)} Shipping is a flat ${money(Number(S['ship_' + item.ship_class + '_cents']))}. Tennessee sales tax is added where it applies.</p>`;
  const christmas = !isQuote && (item.seasons || '').split(',').includes('christmas') ? christmasLine(S, item, ctx.today) : '';
  const lines = (cfg.lines || []).map((l) => {
    const q = v['qty_' + l.key] ?? l.qty_default ?? 1;
    if (l.tiers?.length) return html`<div class="field"><label for="qty_${l.key}">${l.label}: ${l.tier_noun || 'Amount'}</label>
      <select id="qty_${l.key}" name="qty_${l.key}">${l.tiers.map((t) => html`<option value="${t.qty}"${String(q) === String(t.qty) ? raw(' selected') : ''}>${t.qty} for ${money(t.cents)}</option>`)}</select>
      ${l.options?.length ? html`<label for="opt_${l.key}">${l.option_label || 'Option'}</label><select id="opt_${l.key}" name="opt_${l.key}">${l.options.map((o) => html`<option value="${o.id}"${v['opt_' + l.key] === o.id ? raw(' selected') : ''}>${o.label}</option>`)}</select>` : ''}</div>`;
    return html`<div class="field"><label for="qty_${l.key}">${l.label} <span class="small">${priceTag(S, l.unit_cents)} each</span></label>
      <input id="qty_${l.key}" name="qty_${l.key}" type="number" inputmode="numeric" min="${l.qty_min ?? 1}" max="${l.qty_max ?? 50}" value="${q}">
      ${l.options?.length ? html`<label for="opt_${l.key}">${l.option_label || 'Option'}</label><select id="opt_${l.key}" name="opt_${l.key}">${l.options.map((o) => html`<option value="${o.id}"${v['opt_' + l.key] === o.id ? raw(' selected') : ''}>${o.label}${o.delta_cents ? ` (+${money(o.delta_cents)})` : ''}</option>`)}</select>` : ''}</div>`;
  });
  const qf = isQuote ? quoteFrom(cfg) : null;
  const fromLine = qf ? html`<p class="from-line"><b>${priceTag(S, qf.cents, { from: true })}</b>${qf.note ? html` \u00b7 ${qf.note}` : ''}</p><p class="small">Ask for a quote below: we reply with the exact price and a date. Nothing is charged until you agree.</p>` : '';
  const bnpl = !isQuote && firstPrice(cfg) >= toInt(S.bnpl_note_min_cents, 5000) ? html`<p class="small bnpl">Pay in 4 with Klarna, Afterpay or Affirm at checkout, where eligible.</p>` : '';
  return html`<div class="productHead">${thumb(item)}<div><h1>${item.name}</h1><p>${item.blurb}</p>${fromLine}${turnLine}${bnpl}${shipHint}${item.customizable && !isQuote ? html`<p class="small invite">Order it below as shown, with your photos and words. Want something different? <a href="/custom?item=${item.slug}">Ask us to customize it</a>.</p>` : ''}</div></div>
${error ? flash('error', error) : ''}
<form method="post" action="/shop/${item.slug}" data-form data-clarity-mask="true" novalidate>
  <input type="hidden" name="draft" value="${v.draft || ''}"><input type="hidden" name="token" value="${v.token || ''}">
  ${isQuote && item.kind === 'pickup_quote' ? html`<div class="notice"><p><b>Pickup only.</b> We don\u2019t ship this item. We\u2019ll tell you the pickup address when your order is ready.</p></div>` : ''}
  <div class="datebox">
    <label for="need_by">${isQuote ? 'Date you would like it by (optional)' : 'The date you need it by'}</label>
    <input id="need_by" name="need_by" type="date" min="${ctx.today}" value="${v.need_by || ''}" data-needby data-item="${item.slug}" ${isQuote ? '' : raw('required')}>
    <p class="help" data-needby-msg></p>
    ${isQuote ? '' : html`<p class="help">${rushLine}</p>${christmas}`}
  </div>
  <div class="field" data-upload data-item="${item.slug}" data-kind="photo">
    <span class="label" id="ph-label">${cfg.photo_label || 'Your photos'}${cfg.photos_required ? '' : ' (optional)'}</span>
    <label class="drop" for="photos">Choose photos<input id="photos" type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" multiple aria-describedby="ph-help"></label>
    <p class="help" id="ph-help">${cfg.photo_hint || 'Send the biggest, clearest copies you have. Up to 20 photos, 10 MB each.'}</p>
    <div class="photos" aria-live="polite">${files.map((f) => html`<div class="ph" data-id="${f.id}"><img alt="Photo ${f.filename}" src="/api/photo/${v.draft}/${f.id}?t=${v.token}"><button type="button" aria-label="Remove photo ${f.filename}">\u00d7</button></div>`)}</div>
    <p data-status class="help" role="status"></p>
  </div>
  <div class="field"><label for="words">${isQuote ? 'What would you like made?' : (cfg.text_label || 'Names, dates and words, exactly as you want them printed')}</label>
    <textarea id="words" name="${isQuote ? 'notes' : 'words'}" maxlength="${isQuote ? 1500 : 800}">${(isQuote ? v.notes : v.words) || ''}</textarea>
    ${isQuote ? '' : html`<p class="help">We print what you type. Please check spelling and dates twice.</p>`}</div>
  ${isQuote ? '' : lines}
  ${isQuote || !(ctx.addons || []).length ? '' : html`<fieldset class="addons"><legend>Add to this order (optional)</legend>${ctx.addons.map((a) => html`<div class="field"><label for="addon_${a.slug}">${a.name} <span class="small">${money(a.config.lines[0].unit_cents)} each</span></label><input id="addon_${a.slug}" name="addon_${a.slug}" type="number" inputmode="numeric" min="0" max="10" value="${v['addon_' + a.slug] || 0}"></div>`)}</fieldset>`}
  <div class="field"><label for="name">Your name</label><input id="name" name="name" type="text" autocomplete="name" value="${v.name || ''}" required></div>
  <div class="field"><label for="email">Email</label><input id="email" name="email" type="email" autocomplete="email" value="${v.email || ''}" required><p class="help">Your proof and receipts go here.</p></div>
  <div class="field"><label for="phone">Phone or text number (optional)</label><input id="phone" name="phone" type="tel" autocomplete="tel" value="${v.phone || ''}"></div>
  <div class="actions"><button class="btn" type="submit">${isQuote ? 'Ask for a quote' : 'Continue to checkout'}</button>
  <p class="small">${isQuote ? 'No payment now. We reply with a price and a date.' : 'You pay nothing on this page. Next you see your total.'}</p></div>
</form>`;
}

async function loadFiles(env, orderId, kind = 'photo') {
  const { results } = await env.DB.prepare("SELECT id,filename FROM files WHERE order_id=? AND kind=? AND deleted_at IS NULL ORDER BY id").bind(orderId, kind).all();
  return results;
}

async function itemGet(ctx, slug) {
  const item = await itemBySlug(ctx.env, slug);
  if (!item) {
    // A retired product keeps its URL: a friendly page, not a dead end, and never indexed.
    const gone = await ctx.env.DB.prepare('SELECT i.name, i.category, c.name AS cname, c.active AS cactive FROM items i LEFT JOIN categories c ON c.slug=i.category WHERE i.slug=? AND i.active=0').bind(slug).first();
    if (gone) {
      const group = gone.cactive ? html`<a class="btn" href="/shop#${gone.category}">See ${gone.cname}</a> ` : html`<a class="btn" href="/shop">See the shop</a> `;
      return htmlResponse(page(ctx, { title: 'This item isn\u2019t available right now', noindex: true, current: 'shop', body: html`<h1>This item isn\u2019t available right now</h1><p>We aren\u2019t making ${gone.name} at the moment. Here is where to look next.</p><div class="actions">${group}<a class="btn ghost" href="/custom">Make something custom</a></div>` }), 404);
    }
  }
  if (!item) return htmlResponse(page(ctx, { title: 'Not found', body: html`<h1>We couldn\u2019t find that item</h1><p><a href="/shop">Back to the shop</a></p>` }), 404);
  if (item.config.addon) return htmlResponse(page(ctx, { title: item.name, current: 'shop', body: html`<div class="productHead">${thumb(item)}<div><h1>${item.name}</h1><p>${item.blurb}</p><p>${priceTag(ctx.S, item.config.lines[0].unit_cents)} each</p><p>This one is an add-on. Choose it when you order something else, and we add it to the same order.</p><p><a class="btn" href="/shop">Back to the shop</a></p></div></div>` }));
  ctx.addons = await loadAddons(ctx.env);
  const draft = ctx.url.searchParams.get('draft'), t = ctx.url.searchParams.get('t');
  let v = {}, files = [];
  const o = draft && t ? await draftAuth(ctx.env, draft, t) : null;
  if (o && o.stage === 'draft') { v = { draft, token: t, name: o.customer_name, email: o.email, phone: o.phone, words: o.words, notes: o.notes, need_by: o.need_by }; files = await loadFiles(ctx.env, o.id); }
  return htmlResponse(page(ctx, { title: item.name, current: 'shop', canonical: `/shop/${item.slug}`, desc: item.blurb, image: item.photo_key ? `/img/product/${item.slug}` : '', ogType: 'product', jsonld: productLd(ctx, item), scripts: ['/js/upload.js', '/js/needby.js'], body: itemForm(ctx, item, v, null, files) }));
}

async function itemPost(ctx, slug) {
  const { env, S } = ctx;
  const item = await itemBySlug(env, slug);
  if (!item) return htmlResponse(page(ctx, { title: 'Not found', body: html`<h1>We couldn\u2019t find that item</h1>` }), 404);
  if (item.config.addon) return redirect(`/shop/${slug}`);
  ctx.addons = await loadAddons(env);
  const fd = await formData(ctx.request);
  const v = Object.fromEntries([...fd.entries()].filter(([, x]) => typeof x === 'string').map(([k, x]) => [k, clean(x, 1500)]));
  const fail = async (msg, order) => htmlResponse(page(ctx, { title: item.name, current: 'shop', scripts: ['/js/upload.js', '/js/needby.js'], body: itemForm(ctx, item, v, msg, order ? await loadFiles(env, order.id) : []) }), 400);
  const rl = await hit(env, 'order:' + clientIp(ctx.request), 40, 3600);
  if (!rl.allowed) return htmlResponse(page(ctx, { title: 'Slow down', body: html`<h1>Too many tries</h1><p>Please wait a few minutes and try again.</p>` }), 429);
  let order = v.draft && v.token ? await draftAuth(env, v.draft, v.token) : null;
  if (order && order.stage !== 'draft') order = null;
  const isQuote = item.kind !== 'checkout';
  const name = clean(v.name, 100), email = clean(v.email, 200);
  if (name.length < 2) return fail('Please tell us your name.', order);
  if (!isEmail(email)) return fail('Please check your email address. We send your proof there.', order);
  if (!order) { const d = await newDraft(env, { kind: isQuote ? 'quote' : 'custom', itemId: item.id, itemName: item.name }); v.draft = d.pub; v.token = d.token; order = await env.DB.prepare('SELECT * FROM orders WHERE id=?').bind(d.id).first(); }
  else if (order.item_id !== item.id) return fail('That order belongs to a different item. Please start again.', null);
  const phone = clean(v.phone, 40);
  const now = nowIso();
  if (isQuote) {
    const nb = v.need_by && /^\d{4}-\d{2}-\d{2}$/.test(v.need_by) && v.need_by >= ctx.today ? v.need_by : null;
    const notes = clean(v.notes, 1500);
    if (notes.length < 5) return fail('Please tell us a little about what you would like made.', order);
    await env.DB.prepare("UPDATE orders SET stage='quote_requested', customer_name=?, email=?, phone=?, need_by=?, notes=?, delivery=?, updated_at=? WHERE id=?")
      .bind(name, email, phone, nb, notes, item.kind === 'pickup_quote' ? 'pickup' : null, now, order.id).run();
    await notifyOwner(env, S, { subject: `New quote request ${order.public_id}: ${item.name}`, body: `${name} asked for a quote on ${item.name}.\nNeed by: ${nb || 'no date given'}\n\n${notes}\n\nOpen it in the admin: /admin/orders/${order.id}`, kind: 'owner-alert', orderId: order.id });
    await requestReceived(ctx, order, { name, email, what: item.name, token: v.token });
    return redirect(`/order/${order.public_id}?t=${encodeURIComponent(v.token)}`);
  }
  const chk = needByCheck({ needBy: v.need_by, today: ctx.today, leadDays: item.lead_days, rushOpen: S.rush_open === '1', rushMinDays: toInt(S.rush_min_days, 2), maxDays: toInt(S.max_need_by_days, 365) });
  if (!chk.ok) return fail(chk.error, order);
  const chosen = {};
  for (const l of item.config.lines || []) chosen[l.key] = { qty: v['qty_' + l.key], option: v['opt_' + l.key] };
  const pl = priceLines(item.config, chosen);
  if (!pl.ok) return fail(pl.error, order);
  const files = await loadFiles(env, order.id);
  if (item.config.photos_required && !files.length) return fail('Please add at least one photo so we can make your proof.', order);
  const words = clean(v.words, 800);
  if (item.config.words_required && words.length < 2) return fail('Please type the names and dates you want printed.', order);
  const wanted = ctx.addons.map((a) => ({ item: a, qty: Number(v['addon_' + a.slug] || 0) })).filter((a) => v['addon_' + a.item.slug] !== undefined && v['addon_' + a.item.slug] !== '');
  const al = addonLines(wanted);
  if (!al.ok) return fail(al.error, order);
  pl.lines.push(...al.lines); pl.subtotal += al.lines.reduce((n, l) => n + l.line_cents, 0);
  const rushCents = chk.rush ? rushFee(S, pl.subtotal, v.need_by, ctx.today) : 0;
  const t = totals(pl.subtotal, rushCents);
  await env.DB.prepare("UPDATE orders SET customer_name=?, email=?, phone=?, need_by=?, rush=?, rush_fee_cents=?, lines_json=?, words=?, subtotal_cents=?, total_cents=?, updated_at=? WHERE id=?")
    .bind(name, email, phone, v.need_by, chk.rush ? 1 : 0, rushCents, JSON.stringify(pl.lines), words, pl.subtotal, t.total, now, order.id).run();
  return redirect(`/checkout/${order.public_id}?t=${encodeURIComponent(v.token)}`);
}

async function apiDraft(ctx) {
  const body = await ctx.request.json().catch(() => ({}));
  const isCustom = body.item === 'custom';
  const item = isCustom ? null : await itemBySlug(ctx.env, String(body.item || ''));
  if (!item && !isCustom) return json({ error: 'unknown item' }, 404);
  const rl = await hit(ctx.env, 'draft:' + clientIp(ctx.request), 30, 3600);
  if (!rl.allowed) return json({ error: 'slow down' }, 429);
  const d = await newDraft(ctx.env, { kind: !item || item.kind !== 'checkout' ? 'quote' : 'custom', itemId: item?.id ?? null, itemName: item?.name ?? null });
  return json({ draft: d.pub, token: d.token });
}

async function apiUpload(ctx) {
  const fd = await formData(ctx.request);
  const order = await draftAuth(ctx.env, field(fd, 'draft', 20), field(fd, 'token', 80));
  if (!order || order.stage !== 'draft') return json({ ok: false, error: 'This order can no longer take photos.' }, 403);
  const rl = await hit(ctx.env, 'upload:' + order.id, 60, 3600);
  if (!rl.allowed) return json({ ok: false, error: 'That is a lot of uploads. Please wait a few minutes.' }, 429);
  const kind = field(fd, 'kind', 20) === 'card_photo' ? 'card_photo' : 'photo';
  let cardId = null, minPx = 0;
  if (kind === 'card_photo') {
    cardId = toInt(fd.get('card'), 0);
    const c = await ctx.env.DB.prepare('SELECT id FROM cards WHERE id=? AND order_id=?').bind(cardId, order.id).first();
    if (!c) return json({ ok: false, error: 'Unknown card.' }, 403);
    minPx = 900;
  } else if (!order.item_id) {
    minPx = 800; // a /custom request has no item to read a minimum from
  } else if (order.item_id) {
    const it = await ctx.env.DB.prepare('SELECT config_json FROM items WHERE id=?').bind(order.item_id).first();
    minPx = JSON.parse(it?.config_json || '{}').min_px || 0;
  }
  const caps = !order.item_id && order.kind === 'quote' ? { ...UPLOAD, maxFilesPerOrder: 10 } : UPLOAD; // /custom takes 1 to 10 photos
  const res = await storeUpload(ctx.env, { orderId: order.id, cardId, kind, file: fd.get('file'), minPx, caps });
  return json(res, res.ok ? 200 : 400);
}

async function apiRemove(ctx) {
  const b = await ctx.request.json().catch(() => ({}));
  const order = await draftAuth(ctx.env, String(b.draft || ''), String(b.token || ''));
  if (!order || order.stage !== 'draft') return json({ ok: false }, 403);
  const f = await ctx.env.DB.prepare('SELECT * FROM files WHERE id=? AND order_id=? AND deleted_at IS NULL').bind(toInt(b.file), order.id).first();
  if (!f) return json({ ok: false }, 404);
  await ctx.env.R2.delete(f.r2_key);
  await ctx.env.DB.prepare('UPDATE files SET deleted_at=? WHERE id=?').bind(nowIso(), f.id).run();
  return json({ ok: true });
}

// A customer sees their own photo only with their order's token; anything else is a plain 404.
// A product photo she uploaded in /admin/products. Public by design: it is the shop window.
async function productImage(ctx, slug) {
  const it = await ctx.env.DB.prepare('SELECT photo_key FROM items WHERE slug=? AND active=1 AND photo_key IS NOT NULL').bind(slug).first();
  const obj = it ? await ctx.env.R2.get(it.photo_key) : null;
  if (!obj) return new Response('Not found', { status: 404 });
  return new Response(obj.body, { headers: { 'content-type': obj.httpMetadata?.contentType || 'image/jpeg', 'cache-control': 'public, max-age=3600', 'x-content-type-options': 'nosniff' } });
}

async function apiPhoto(ctx, pub, fid) {
  const order = await draftAuth(ctx.env, pub, ctx.url.searchParams.get('t'));
  if (!order) return new Response('Not found', { status: 404 });
  const f = await ctx.env.DB.prepare('SELECT * FROM files WHERE id=? AND order_id=? AND deleted_at IS NULL AND kind IN (\'photo\',\'card_photo\')').bind(toInt(fid), order.id).first();
  if (!f) return new Response('Not found', { status: 404 });
  const obj = await ctx.env.R2.get(f.r2_key);
  if (!obj) return new Response('Not found', { status: 404 });
  return new Response(obj.body, { headers: { 'content-type': f.content_type === 'image/heic' || f.content_type === 'image/heif' ? 'application/octet-stream' : f.content_type, 'cache-control': 'private, no-store', 'content-disposition': 'inline' } });
}

async function apiNeedBy(ctx) {
  const item = await itemBySlug(ctx.env, ctx.url.searchParams.get('item') || '');
  if (!item) return json({ ok: false, message: '' }, 404);
  const { S } = ctx;
  const c = needByCheck({ needBy: ctx.url.searchParams.get('date'), today: ctx.today, leadDays: item.lead_days, rushOpen: S.rush_open === '1', rushMinDays: toInt(S.rush_min_days, 2), maxDays: toInt(S.max_need_by_days, 365) });
  if (item.kind !== 'checkout') return json({ ok: true, message: 'Thank you. We will reply with what is possible.' });
  const message = !c.ok ? c.error : c.rush ? `We can make ${prettyYear(ctx.url.searchParams.get('date'))} as a rush order (extra fee shown at checkout).` : `Good news: ${prettyYear(ctx.url.searchParams.get('date'))} works.`;
  return json({ ok: c.ok, rush: c.rush, message });
}

// Read by the post-deploy check: every product on sale that takes a card payment, with the price it would charge. A retired product is not listed.
// "ok" is false when a product on sale has no price to charge, so a shop that cannot sell says so.
async function checkoutHealth(ctx) {
  const { results } = await ctx.env.DB.prepare("SELECT slug, config_json FROM items WHERE active=1 AND kind='checkout' ORDER BY sort, id").all();
  const products = results.map((r) => { const cfg = JSON.parse(r.config_json || '{}'); return { slug: r.slug, addon: !!cfg.addon, first_price_cents: cfg.addon ? (cfg.lines?.[0]?.unit_cents ?? 0) : firstPrice(cfg) }; });
  const productsOk = products.length > 0 && products.every((p) => p.first_price_cents > 0);
  // The card line (Heavenly Hello) sells through the same Worker: its three posted prices must be real too.
  const S = ctx.S;
  const cardPrices = [1, 2, 3].map((n) => toInt(S['card_price_' + n], 0));
  const cards = { line: S.card_line_name, ok: cardPrices.every((c) => c > 0), prices_cents: cardPrices };
  const stripe = await stripeCheckoutProbe(ctx.env, ctx.url);
  const res = json({ ok: productsOk && cards.ok && stripe.ok, count: products.length, stripe, cards, products });
  res.headers.set('x-robots-tag', 'noindex');
  return res;
}

export const storeRoutes = [
  ['GET', /^\/$/, home],
  ['GET', /^\/shop$/, shop],
  ['GET', /^\/checkout-health$/, checkoutHealth],
  ['GET', /^\/shop\/([a-z0-9-]+)$/, itemGet],
  ['POST', /^\/shop\/([a-z0-9-]+)$/, itemPost],
  ['POST', /^\/api\/draft$/, apiDraft],
  ['POST', /^\/api\/upload$/, apiUpload],
  ['POST', /^\/api\/upload\/remove$/, apiRemove],
  ['GET', /^\/api\/photo\/([A-Z0-9-]+)\/(\d+)$/, apiPhoto],
  ['GET', /^\/api\/needby$/, apiNeedBy],
  ['GET', /^\/img\/product\/([a-z0-9-]+)$/, productImage]
];
