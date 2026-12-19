// /admin/products: Brittny adds, edits, retires and reorders what the shop sells, and edits categories. No code needed.
import { html, raw, clean, toInt, redirect, formData, dollarsToCents } from '../lib/util.js';
import { flash } from '../lib/layout.js';
import { putProductPhoto, dropPhotoIfUnused } from '../lib/productphoto.js';
import { view, guard } from './admin.js';
import { SEASONS } from './store.js';

const KINDS = [['checkout', 'Fixed price (customer pays at checkout)'], ['quote', 'Quote only (customer asks, you send a price)'], ['pickup_quote', 'Quote only, pickup only']];
const slugify = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'item';
const dollars = (c) => (c / 100).toFixed(2).replace(/\.00$/, '');

// ---- list
async function list(ctx, msg = null, kind = 'ok') {
  const { env } = ctx;
  const { results: cats } = await env.DB.prepare('SELECT * FROM categories ORDER BY sort, id').all();
  const { results: items } = await env.DB.prepare('SELECT * FROM items ORDER BY sort, id').all();
  const flashMsg = msg ? flash(kind === 'ok' ? 'ok' : 'error', msg) : '';
  const move = (path) => html`<form method="post" action="${path}" class="inline"><button class="btn small ghost" name="dir" value="up" aria-label="Move up">Up</button><button class="btn small ghost" name="dir" value="down" aria-label="Move down">Down</button></form>`;
  const groups = cats.map((c) => {
    const rows = items.filter((i) => i.category === c.slug);
    return html`<h3>${c.name}${c.active ? '' : ' (not shown)'}</h3>${rows.length ? html`<ul class="plist">${rows.map((i) => html`<li class="${i.active ? '' : 'off'}"><span><b>${i.name}</b> <small>${i.kind === 'checkout' ? 'fixed price' : 'quote only'}${i.active ? '' : ' \u00b7 retired'}</small></span>
      <span class="acts"><a class="btn small" href="/admin/products/${i.id}">Edit</a>
      <form method="post" action="/admin/products/${i.id}/hide" class="inline"><button class="btn small ghost">${i.active ? 'Retire' : 'Bring back'}</button></form>${move(`/admin/products/${i.id}/move`)}</span></li>`)}</ul>` : html`<p class="small">Nothing here yet.</p>`}`;
  });
  const orphans = items.filter((i) => !cats.some((c) => c.slug === i.category));
  const body = html`<h1>Products</h1>${flashMsg}<p><a class="btn" href="/admin/products/new">Add a product</a> <a class="btn ghost" href="/admin/homepage">Home page photos</a> <a class="btn ghost" href="/admin/release">Photo release form</a></p><p class="small">Retire a product to take it off the shop; Bring back puts it on sale again. Nothing is ever deleted.</p>
${groups}${orphans.length ? html`<h3>No category</h3><ul class="plist">${orphans.map((i) => html`<li><b>${i.name}</b> <a class="btn small" href="/admin/products/${i.id}">Edit</a></li>`)}</ul>` : ''}
<h2>Categories</h2>
<ul class="plist">${cats.map((c) => html`<li class="${c.active ? '' : 'off'}"><form method="post" action="/admin/categories/${c.id}" class="inline wide-form"><label class="sr" for="cn${c.id}">Category name</label><input id="cn${c.id}" name="name" value="${c.name}" maxlength="60" required>
  <label class="sr" for="mh${c.id}">Highest price local shops charge, dollars (for the quote helper)</label><input id="mh${c.id}" name="market_high" inputmode="decimal" placeholder="Local high $" value="${c.market_high_cents == null ? '' : (c.market_high_cents / 100).toFixed(2)}" size="8">
  <label class="sr" for="cb${c.id}">One line shown under the group name in the shop</label><input id="cb${c.id}" name="blurb" placeholder="One line under the group name" value="${c.blurb || ''}" maxlength="160">
  <label class="check"><input type="checkbox" name="active" value="1" ${c.active ? raw('checked') : ''}><span>Show</span></label><button class="btn small">Save</button></form>${move(`/admin/categories/${c.id}/move`)}</li>`)}</ul>
<form method="post" action="/admin/categories" class="inline wide-form"><label for="newcat">New category</label><input id="newcat" name="name" maxlength="60" required><button class="btn small">Add category</button></form>`;
  return view(ctx, 'products', 'Products', body);
}

// ---- edit form
function form(ctx, it, cats, v = {}, err = null) {
  const cfg = it.config || {}; const line = (cfg.lines || [])[0] || {};
  const mode = v.mode || (it.kind !== 'checkout' ? 'quote' : line.tiers?.length ? 'tiers' : 'single');
  const val = (k, d = '') => (v[k] !== undefined ? v[k] : d);
  const tiersText = val('tiers', (line.tiers || []).map((t) => `${t.qty} | ${dollars(t.cents)}`).join('\n'));
  const optText = val('options', (line.options || []).map((o) => `${o.label} | ${o.delta_cents ? '+' + dollars(o.delta_cents) : '0'}`).join('\n'));
  const seasons = String(val('seasons', it.seasons || '')).split(',');
  const ck = (name, on, label) => html`<label class="check"><input type="checkbox" name="${name}" value="1" ${on ? raw('checked') : ''}><span>${label}</span></label>`;
  return html`<p><a href="/admin/products">\u2190 Products</a></p><h1>${it.id ? 'Edit product' : 'Add a product'}</h1>
${err ? flash('error', err) : ''}
<form method="post" action="${it.id ? `/admin/products/${it.id}` : '/admin/products'}" enctype="multipart/form-data">
  <p class="help note">Don't list items with team logos, cartoon characters or brand names. Use generic versions (team colors, your own designs). Logo owners can get the store shut down.</p>
  <div class="field"><label for="name">Name</label><input id="name" name="name" maxlength="100" required value="${val('name', it.name || '')}"></div>
  <div class="field"><label for="category">Category</label><select id="category" name="category">${cats.map((c) => html`<option value="${c.slug}"${val('category', it.category) === c.slug ? raw(' selected') : ''}>${c.name}</option>`)}</select></div>
  <div class="field"><label for="blurb">Description</label><textarea id="blurb" name="blurb" maxlength="400">${val('blurb', it.blurb || '')}</textarea></div>
  <div class="field"><label for="photo">Photo</label><input id="photo" name="photo" type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif">${it.photo_key ? ck('remove_photo', false, 'Remove the current photo') : html`<p class="help">No photo yet. The shop shows a plain tile.</p>`}</div>
  <fieldset><legend>Price</legend>
    <label class="check"><input type="radio" name="mode" value="single" ${mode === 'single' ? raw('checked') : ''}><span>One price</span></label>
    <label class="check"><input type="radio" name="mode" value="tiers" ${mode === 'tiers' ? raw('checked') : ''}><span>Amounts, like 1 for $65, 2 for $120</span></label>
    <label class="check"><input type="radio" name="mode" value="quote" ${mode === 'quote' ? raw('checked') : ''}><span>Quote only (no price shown)</span></label>
    <div class="field"><label for="kind">If quote only</label><select id="kind" name="kind">${KINDS.slice(1).map(([k, l]) => html`<option value="${k}"${val('kind', it.kind) === k ? raw(' selected') : ''}>${l}</option>`)}</select></div>
    <div class="field"><label for="from_price">If quote only: show "from" price (dollars, optional)</label><input id="from_price" name="from_price" inputmode="decimal" value="${val('from_price', cfg.from?.cents ? dollars(cfg.from.cents) : '')}"><label for="from_note">What the "from" price covers (optional)</label><input id="from_note" name="from_note" maxlength="120" value="${val('from_note', cfg.from?.note || '')}"><p class="help">Customers see "from $X" and still ask for a quote; the exact price is yours.</p></div>
    <div class="field"><label for="price">One price (dollars)</label><input id="price" name="price" inputmode="decimal" value="${val('price', line.unit_cents ? dollars(line.unit_cents) : '')}"></div>
    <div class="field"><label for="tiers">Amounts, one per line: how many | total dollars</label><textarea id="tiers" name="tiers" placeholder="1 | 65&#10;2 | 120&#10;3 | 165">${tiersText}</textarea></div>
    <div class="field"><label for="options">Sizes or styles (one price only), one per line: name | extra dollars</label><textarea id="options" name="options" placeholder="Small | 0&#10;Large | +15">${optText}</textarea></div>
  </fieldset>
  <div class="field"><label for="lead_days">Days needed to make it</label><input id="lead_days" name="lead_days" inputmode="numeric" value="${val('lead_days', it.lead_days ?? 7)}"></div>
  <div class="field"><label for="ship_class">Shipping</label><select id="ship_class" name="ship_class">${[['small', 'Ships at the flat shipping rate'], ['quote', 'Ask us for a shipping price (tables, trays)'], ['pickup', 'Pickup only']].map(([k, l]) => html`<option value="${k}"${val('ship_class', it.ship_class || 'small') === k ? raw(' selected') : ''}>${l}</option>`)}</select>
    <p class="help">The flat rates for small, medium and large are in Settings.</p></div>
  ${ck('heavy', it.heavy, 'Heavy item (longer turnaround, earlier Christmas order-by date)')}
  ${ck('addon', cfg.addon, 'Add-on only: sold with another order, never alone (single buttons, pins)')}
  <fieldset><legend>Seasons (optional)</legend>${Object.entries(SEASONS).map(([k, l]) => ck('season_' + k, seasons.includes(k), l))}</fieldset>
  ${ck('customizable', val('customizable', it.customizable ?? 1) && val('customizable', it.customizable ?? 1) !== '0', 'Show "Customize this" on this product')}
  ${ck('active', it.id ? !!it.active : true, 'On sale (untick to retire it: it leaves the shop, the home page and search, and its link shows a friendly "not available" page)')}
  ${ck('photos_required', cfg.photos_required, 'Customer must add a photo')}
  ${ck('words_required', cfg.words_required, 'Customer must type words to print')}
  <div class="actions"><button class="btn" type="submit">Save</button></div>
</form>`;
}

async function cats(env) { return (await env.DB.prepare('SELECT * FROM categories ORDER BY sort, id').all()).results; }
const loadItem = async (env, id) => { const r = await env.DB.prepare('SELECT * FROM items WHERE id=?').bind(toInt(id)).first(); return r ? { ...r, config: JSON.parse(r.config_json || '{}') } : null; };

async function newGet(ctx) { return view(ctx, 'products', 'Add a product', form(ctx, { config: {} }, await cats(ctx.env))); }
async function editGet(ctx, id) {
  const it = await loadItem(ctx.env, id);
  if (!it) return view(ctx, 'products', 'Not found', html`<h1>Not found</h1><p><a href="/admin/products">Products</a></p>`, 404);
  return view(ctx, 'products', 'Edit product', form(ctx, it, await cats(ctx.env)));
}

// Parse the price part of the form into the item's lines. Returns { error } or { kind, lines }.
export function parsePricing(v) {
  if (v.mode === 'quote') {
    const fp = String(v.from_price || '').trim(); const fc = fp === '' ? null : dollarsToCents(fp);
    if (fp !== '' && (fc === null || fc <= 0 || fc > 1000000)) return { error: 'The "from" price must be a dollar amount like 25 or 155, or left empty.' };
    return { kind: KINDS.some(([k]) => k === v.kind && k !== 'checkout') ? v.kind : 'quote', lines: [], from: fc ? { cents: fc, note: String(v.from_note || '').trim().slice(0, 120) } : null };
  }
  const optLines = String(v.options || '').split('\n').map((l) => l.trim()).filter(Boolean);
  const options = [];
  for (const [i, l] of optLines.entries()) {
    const [label, extra = '0'] = l.split('|').map((x) => x.trim());
    const c = dollarsToCents(String(extra).replace(/^\+/, '') || '0');
    if (!label || c === null) return { error: `Sizes or styles, line ${i + 1}: write it like  Large | 15` };
    options.push({ id: slugify(label) + '-' + i, label, delta_cents: c });
  }
  if (v.mode === 'tiers') {
    const rows = String(v.tiers || '').split('\n').map((l) => l.trim()).filter(Boolean);
    if (!rows.length) return { error: 'Add at least one amount, like  1 | 65' };
    const tiers = []; const seen = new Set();
    for (const [i, l] of rows.entries()) {
      const [q, p] = l.split('|').map((x) => x.trim()); const qty = Number(q); const cents = dollarsToCents(p);
      if (!Number.isInteger(qty) || qty < 1 || qty > 10000 || cents === null || cents < 100) return { error: `Amounts, line ${i + 1}: write it like  25 | 110  (how many, then the total dollars)` };
      if (seen.has(qty)) return { error: `Amounts: ${qty} is listed twice.` };
      seen.add(qty); tiers.push({ qty, cents });
    }
    tiers.sort((a, b) => a.qty - b.qty);
    return { kind: 'checkout', lines: [{ key: 'item', label: null, tiers, qty_default: tiers[0].qty, tier_noun: 'How many' }] };
  }
  const cents = dollarsToCents(v.price);
  if (cents === null || cents < 100 || cents > 1000000) return { error: 'Enter one price in dollars, at least $1, like 35 or 35.50.' };
  return { kind: 'checkout', lines: [{ key: 'item', label: null, unit_cents: cents, qty_default: 1, qty_min: 1, qty_max: 50, ...(options.length ? { options, option_label: 'Choose one' } : {}) }] };
}

async function save(ctx, id) {
  const { env } = ctx;
  const fd = await formData(ctx.request);
  const v = Object.fromEntries(['name', 'category', 'blurb', 'mode', 'kind', 'price', 'tiers', 'options', 'lead_days', 'from_price', 'from_note'].map((k) => [k, clean(fd.get(k), k === 'tiers' || k === 'options' ? 2000 : 500)]));
  const old = id ? await loadItem(env, id) : null;
  if (id && !old) return redirect('/admin/products');
  const C = await cats(env);
  const again = async (msg) => view(ctx, 'products', 'Product', form(ctx, old || { config: {} }, C, { ...v, seasons: SEASON_KEYS.filter((k) => fd.get('season_' + k)).join(',') }, msg), 400);
  if (v.name.length < 2) return again('Please give the product a name.');
  if (!C.some((c) => c.slug === v.category)) return again('Please choose a category.');
  if (!['single', 'tiers', 'quote'].includes(v.mode)) return again('Please choose how it is priced.');
  const lead = toInt(v.lead_days, -1); if (lead < 0 || lead > 120) return again('Days needed must be 0 to 120.');
  const pr = parsePricing(v); if (pr.error) return again(pr.error);
  for (const l of pr.lines) l.label = v.name;
  const cfgFrom = pr.from || null; // set only for quote items; a priced item never keeps an old "from" 
  const SHIP = ['small', 'medium', 'large', 'quote', 'pickup'];
  const shipClass = SHIP.includes(fd.get('ship_class')) ? fd.get('ship_class') : 'small', heavy = fd.get('heavy') === '1' ? 1 : 0;
  const cfg = { ...(old?.config || {}), addon: fd.get('addon') === '1', lines: pr.lines, from: cfgFrom, photos_required: fd.get('photos_required') === '1', words_required: fd.get('words_required') === '1', min_px: old?.config?.min_px || 800 };
  const seasons = SEASON_KEYS.filter((k) => fd.get('season_' + k) === '1').join(',');
  let photoKey = old?.photo_key ?? null, realKey = old?.real_photo_key ?? null;
  const put = await putProductPhoto(env, fd.get('photo'));
  if (put.error) return again(put.error);
  const dropKeys = [];
  if (put.key) { dropKeys.push(photoKey, realKey); photoKey = realKey = put.key; } // her own photo: no "sample" caption
  else if (fd.get('remove_photo') === '1' && photoKey) { dropKeys.push(photoKey, realKey); photoKey = realKey = null; }
  const active = fd.get('active') === '1' ? 1 : 0, custom = fd.get('customizable') === '1' ? 1 : 0;
  if (old) {
    await env.DB.prepare('UPDATE items SET name=?, category=?, kind=?, blurb=?, config_json=?, lead_days=?, active=?, customizable=?, seasons=?, photo_key=?, real_photo_key=?, ship_class=?, heavy=? WHERE id=?')
      .bind(v.name, v.category, pr.kind, v.blurb, JSON.stringify(cfg), lead, active, custom, seasons, photoKey, realKey, shipClass, heavy, old.id).run();
  } else {
    let slug = slugify(v.name);
    for (let n = 2; await env.DB.prepare('SELECT 1 FROM items WHERE slug=?').bind(slug).first(); n++) slug = `${slugify(v.name)}-${n}`;
    const top = (await env.DB.prepare('SELECT COALESCE(MAX(sort),0) m FROM items').first()).m;
    await env.DB.prepare('INSERT INTO items(slug,name,category,kind,blurb,config_json,lead_days,active,sort,customizable,seasons,photo_key,real_photo_key,ship_class,heavy) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .bind(slug, v.name, v.category, pr.kind, v.blurb, JSON.stringify(cfg), lead, active, top + 10, custom, seasons, photoKey, realKey, shipClass, heavy).run();
  }
  for (const k of new Set(dropKeys)) await dropPhotoIfUnused(env, k);
  return redirect('/admin/products?saved=1');
}
const SEASON_KEYS = Object.keys(SEASONS);

async function hide(ctx, id) { await ctx.env.DB.prepare('UPDATE items SET active=1-active WHERE id=?').bind(toInt(id)).run(); return redirect('/admin/products'); }

// Move one row up or down among its neighbours: renumber the whole table in steps of 10 so the order is always clean.
async function reorder(env, table, id, dir) {
  const { results } = await env.DB.prepare(`SELECT id FROM ${table} ORDER BY sort, id`).all();
  const ids = results.map((r) => r.id); const i = ids.indexOf(toInt(id));
  if (i < 0) return;
  const j = dir === 'up' ? i - 1 : i + 1; if (j < 0 || j >= ids.length) return;
  [ids[i], ids[j]] = [ids[j], ids[i]];
  await env.DB.batch(ids.map((x, n) => env.DB.prepare(`UPDATE ${table} SET sort=? WHERE id=?`).bind((n + 1) * 10, x)));
}
async function moveItem(ctx, id) { const fd = await formData(ctx.request); await reorder(ctx.env, 'items', id, fd.get('dir') === 'up' ? 'up' : 'down'); return redirect('/admin/products'); }
async function moveCat(ctx, id) { const fd = await formData(ctx.request); await reorder(ctx.env, 'categories', id, fd.get('dir') === 'up' ? 'up' : 'down'); return redirect('/admin/products'); }
async function catAdd(ctx) {
  const fd = await formData(ctx.request); const name = clean(fd.get('name'), 60);
  if (name.length < 2) return list(ctx, 'Please name the category.', 'error');
  let slug = slugify(name); for (let n = 2; await ctx.env.DB.prepare('SELECT 1 FROM categories WHERE slug=?').bind(slug).first(); n++) slug = `${slugify(name)}-${n}`;
  const top = (await ctx.env.DB.prepare('SELECT COALESCE(MAX(sort),0) m FROM categories').first()).m;
  await ctx.env.DB.prepare('INSERT INTO categories(slug,name,sort,active) VALUES(?,?,?,1)').bind(slug, name, top + 10).run();
  return redirect('/admin/products');
}
async function catSave(ctx, id) {
  const fd = await formData(ctx.request); const name = clean(fd.get('name'), 60);
  if (name.length < 2) return list(ctx, 'Please name the category.', 'error');
  const mh = String(fd.get('market_high') || '').trim(); const mhc = mh === '' ? null : dollarsToCents(mh);
  if (mh !== '' && mhc === null) return list(ctx, 'The local market high must be a dollar amount.', 'error');
  await ctx.env.DB.prepare('UPDATE categories SET name=?, blurb=?, active=?, market_high_cents=? WHERE id=?').bind(name, clean(fd.get('blurb'), 160), fd.get('active') === '1' ? 1 : 0, mhc, toInt(id)).run();
  return redirect('/admin/products');
}

export const productRoutes = [
  ['GET', /^\/admin\/products$/, guard((ctx) => list(ctx, ctx.url.searchParams.get('saved') ? 'Saved.' : null))],
  ['GET', /^\/admin\/products\/new$/, guard(newGet)],
  ['POST', /^\/admin\/products$/, guard((ctx) => save(ctx, null))],
  ['GET', /^\/admin\/products\/(\d+)$/, guard(editGet)],
  ['POST', /^\/admin\/products\/(\d+)$/, guard(save)],
  ['POST', /^\/admin\/products\/(\d+)\/hide$/, guard(hide)],
  ['POST', /^\/admin\/products\/(\d+)\/move$/, guard(moveItem)],
  ['POST', /^\/admin\/categories$/, guard(catAdd)],
  ['POST', /^\/admin\/categories\/(\d+)$/, guard(catSave)],
  ['POST', /^\/admin\/categories\/(\d+)\/move$/, guard(moveCat)]
];
