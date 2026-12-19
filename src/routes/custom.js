// /custom: "Make Something Custom". A short quote request for any item she can make. It creates a quote in /admin
// and emails her; she answers with a price, the customer pays in full, then the normal proof and approval steps follow.
import { html, clean, isEmail, toInt, redirect, formData, nowIso, esc } from '../lib/util.js';
import { page, htmlResponse, flash } from '../lib/layout.js';
import { CUSTOM_INVITE } from '../lib/config.js';
import { hit } from '../lib/db.js';
import { clientIp } from '../lib/util.js';
import { isDate } from '../lib/dates.js';
import { itemBySlug, draftAuth, newDraft, notifyOwner, requestReceived } from './common.js';
import { loadFiles } from './store.js';

export const CUSTOM_OCCASIONS = [['memorial', 'Memorial or funeral'], ['birthday', 'Birthday'], ['graduation', 'Graduation'], ['party', 'Party or event'], ['holiday', 'Holiday'], ['other', 'Something else']];
const MAX_PHOTOS = 10;

function customForm(ctx, v = {}, error = null, files = []) {
  const sel = (name, val, opts) => html`<select id="${name}" name="${name}">${opts.map(([k, l]) => html`<option value="${k}"${v[name] === k || (!v[name] && val === k) ? html` selected` : ''}>${l}</option>`)}</select>`;
  return html`<h1>Make something custom</h1>
<p class="lead">${CUSTOM_INVITE}</p>
<p>We can put your photos, words and colors on tumblers, tables, blankets, vases, wrapped gifts and more. This is a request, not an order: nothing is charged now. We reply with a price. You pay in full, then we make your proof, and nothing is made until you approve it.</p>
${error ? flash('error', error) : ''}
<form method="post" action="/custom" data-form novalidate>
  <input type="hidden" name="draft" value="${v.draft || ''}"><input type="hidden" name="token" value="${v.token || ''}"><input type="hidden" name="item" value="${v.item || ''}">
  <div class="datebox"><label for="need_by">The date you need it by</label>
    <input id="need_by" name="need_by" type="date" min="${ctx.today}" value="${v.need_by || ''}" required>
    <p class="help">We tell you in our reply whether we can make it.</p></div>
  <div class="field"><label for="what">What is the item?</label>
    <input id="what" name="what" type="text" maxlength="200" value="${v.what || ''}" required placeholder="A tumbler, a folding table, a blanket, a vase, a wrapped gift">
  </div>
  <div class="field"><label for="supply">Who supplies the item?</label>${sel('supply', 'we', [['we', 'You find the item for me'], ['you', 'I will bring my own item']])}</div>
  <div class="field" data-upload data-item="custom" data-kind="photo">
    <span class="label">Photos (optional, up to ${MAX_PHOTOS})</span>
    <label class="drop" for="photos">Choose photos<input id="photos" type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" multiple aria-describedby="ph-help"></label>
    <p class="help" id="ph-help">Send the biggest, clearest copies you have. We warn you if a photo is small.</p>
    <div class="photos" aria-live="polite">${files.map((f) => html`<div class="ph" data-id="${f.id}"><img alt="Photo ${f.filename}" src="/api/photo/${v.draft}/${f.id}?t=${v.token}"><button type="button" aria-label="Remove photo ${f.filename}">\u00d7</button></div>`)}</div>
    <p data-status class="help" role="status"></p>
  </div>
  <div class="field"><label for="words">What goes on it? Words, names and dates, exactly as you want them</label><textarea id="words" name="words" maxlength="1500">${v.words || ''}</textarea></div>
  <div class="field"><label for="colors">Colors</label><input id="colors" name="colors" type="text" maxlength="120" value="${v.colors || ''}" placeholder="Black and pink"></div>
  <div class="field"><label for="qty">How many?</label><input id="qty" name="qty" type="number" inputmode="numeric" min="1" max="1000" value="${v.qty || 1}"></div>
  <div class="field"><label for="occasion">What is it for?</label>${sel('occasion', 'other', CUSTOM_OCCASIONS)}</div>
  <div class="field"><label for="budget">Your budget (optional)</label><input id="budget" name="budget" type="text" maxlength="40" value="${v.budget || ''}" placeholder="$75"></div>
  <div class="field"><label for="name">Your name</label><input id="name" name="name" type="text" autocomplete="name" value="${v.name || ''}" required></div>
  <div class="field"><label for="email">Email</label><input id="email" name="email" type="email" autocomplete="email" value="${v.email || ''}" required><p class="help">Our reply goes here.</p></div>
  <div class="field"><label for="phone">Phone or text number (optional)</label><input id="phone" name="phone" type="tel" autocomplete="tel" value="${v.phone || ''}"></div>
  <div class="actions"><button class="btn" type="submit">Send my request</button><p class="small">No payment now. We reply with a price and a date.</p></div>
</form>`;
}

async function customGet(ctx) {
  const slug = ctx.url.searchParams.get('item');
  const it = slug ? await itemBySlug(ctx.env, slug) : null;
  const v = { what: it ? it.name : '', item: it ? it.slug : '' };
  return htmlResponse(page(ctx, { title: 'Make something custom', current: 'custom', canonical: '/custom', desc: 'Tell us what you want made, and we reply with a price.', scripts: ['/js/upload.js'], body: customForm(ctx, v) }));
}

async function customPost(ctx) {
  const { env, S } = ctx;
  const fd = await formData(ctx.request);
  const v = Object.fromEntries(['draft', 'token', 'item', 'need_by', 'what', 'supply', 'words', 'colors', 'qty', 'occasion', 'budget', 'name', 'email', 'phone'].map((k) => [k, clean(fd.get(k), k === 'words' ? 1500 : 200)]));
  const rl = await hit(env, 'custom:' + clientIp(ctx.request), 10, 3600);
  const fail = async (msg, order) => htmlResponse(page(ctx, { title: 'Make something custom', current: 'custom', scripts: ['/js/upload.js'], body: customForm(ctx, v, msg, order ? await loadFiles(env, order.id) : []) }), 400);
  if (!rl.allowed) return htmlResponse(page(ctx, { title: 'Slow down', body: html`<h1>Too many tries</h1><p>Please wait a few minutes and try again.</p>` }), 429);
  let order = v.draft && v.token ? await draftAuth(env, v.draft, v.token) : null;
  if (order && (order.stage !== 'draft' || order.item_id)) order = null;
  if (!isDate(v.need_by) || v.need_by < ctx.today) return fail('Please choose the date you need it by (today or later).', order);
  if (toInt(S.max_need_by_days, 365) && v.need_by > addYears(ctx.today)) return fail('That is further out than we can book. Please choose a nearer date.', order);
  if (v.what.length < 3) return fail('Please tell us what the item is.', order);
  if (!['we', 'you'].includes(v.supply)) return fail('Please choose who supplies the item.', order);
  if (!CUSTOM_OCCASIONS.some(([k]) => k === v.occasion)) return fail('Please choose what it is for.', order);
  const qty = toInt(v.qty, 0); if (qty < 1 || qty > 1000) return fail('Please enter how many you need, from 1 to 1000.', order);
  if (v.name.length < 2) return fail('Please tell us your name.', order);
  if (!isEmail(v.email)) return fail('Please check your email address. Our reply goes there.', order);
  if (!order) { const d = await newDraft(env, { kind: 'quote', itemName: v.what }); order = await env.DB.prepare('SELECT * FROM orders WHERE id=?').bind(d.id).first(); v.draft = d.pub; v.token = d.token; }
  const files = await loadFiles(env, order.id);
  if (files.length > MAX_PHOTOS) return fail(`Please keep it to ${MAX_PHOTOS} photos.`, order);
  const base = v.item ? await itemBySlug(env, v.item) : null; // "Customize this" on a product: remember which one, from the server's list, never the form's name
  const detail = { item: v.what, supply: v.supply, colors: v.colors, qty, occasion: v.occasion, budget: v.budget, product: base ? base.slug : null, photos: files.length };
  const now = nowIso();
  await env.DB.prepare("UPDATE orders SET kind='quote', stage='quote_requested', item_id=?, item_name=?, customer_name=?, email=?, phone=?, need_by=?, notes=?, custom_json=?, updated_at=? WHERE id=?")
    .bind(base ? base.id : null, base ? base.name : v.what, v.name, v.email, v.phone, v.need_by, v.words, JSON.stringify(detail), now, order.id).run();
  await notifyOwner(env, S, { subject: `New custom request ${order.public_id}: ${v.what}`, kind: 'owner-alert', orderId: order.id,
    body: `${v.name} sent a custom request.\nItem: ${v.what} (${v.supply === 'we' ? 'you find it' : 'they bring their own'})\nNeed by: ${v.need_by}\nQuantity: ${qty}\nFor: ${v.occasion}\nColors: ${v.colors || 'none given'}\nBudget: ${v.budget || 'none given'}\nPhotos: ${files.length}\n\nWords:\n${v.words || '(none)'}\n\nOpen it in the admin: /admin/orders/${order.id}` });
  await requestReceived(ctx, order, { name: v.name, email: v.email, what: base ? base.name : v.what, token: v.token });
  return redirect(`/order/${order.public_id}?t=${encodeURIComponent(v.token)}`);
}

const addYears = (d) => { const [y, m, dd] = d.split('-'); return `${Number(y) + 1}-${m}-${dd}`; };

export const customRoutes = [
  ['GET', /^\/custom$/, customGet],
  ['POST', /^\/custom$/, customPost]
];
