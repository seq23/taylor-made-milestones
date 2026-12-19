// /admin/homepage: Brittny changes the pictures on the shop home page. Every spot on the page is listed in page order with its picture.
// "Change photo" puts a new photo on that product in place; "Show a different product" picks another active product that has a photo.
// Her picks live in ONE settings row (home_photos); an empty pick means the standard choice. A missing or retired pick falls back, never a broken tile.
// Also /admin/release: the one-page next-of-kin photo release, printable.
import { html, raw, redirect, formData } from '../lib/util.js';
import { flash } from '../lib/layout.js';
import { setSetting } from '../lib/db.js';
import { HOME_SPOTS, HOME_SETTING, resolveSpots } from '../lib/catalog-layout.js';
import { putProductPhoto, dropPhotoIfUnused } from '../lib/productphoto.js';
import { view, guard } from './admin.js';
import { isSample } from './store.js';

const activeItems = async (env) => new Map((await env.DB.prepare('SELECT * FROM items WHERE active=1').all()).results.map((i) => [i.slug, i]));
const storedPicks = (S) => { try { const p = JSON.parse(S[HOME_SETTING] || '{}'); return p && typeof p === 'object' && !Array.isArray(p) ? p : {}; } catch { return {}; } };

async function screen(ctx, msg = null, kind = 'ok') {
  const { env, S } = ctx;
  const items = await activeItems(env);
  const spots = resolveSpots(S[HOME_SETTING], items);
  const picks = storedPicks(S);
  const choices = [...items.values()].filter((i) => i.photo_key && !JSON.parse(i.config_json || '{}').addon).sort((a, b) => a.name.localeCompare(b.name));
  const rows = spots.map((sp, n) => {
    const it = sp.item;
    const chosen = picks[sp.id] && it && picks[sp.id] === it.slug ? it.slug : '';
    return html`<li class="hp-spot"><div class="hp-pic">${it ? html`<img src="/img/product/${it.slug}?v=${it.photo_key.slice(-6)}" alt="${it.name}" width="96" height="96">` : html`<span class="hp-none">No photo</span>`}</div>
<div class="hp-main"><h3>${n + 1}. ${sp.label}</h3><p class="small">${it ? html`Showing <b>${it.name}</b>${chosen ? ' (your pick)' : ' (standard picture)'}. ${isSample(it) ? 'This is a computer-made sample picture.' : 'This is your own photo.'}` : 'Nothing with a photo to show here yet, so the home page shows a plain tile.'}</p>
<form method="post" action="/admin/homepage/photo" enctype="multipart/form-data" class="hp-form"><input type="hidden" name="spot" value="${sp.id}"><label class="sr" for="f-${sp.id}">Photo for ${sp.label}</label><input id="f-${sp.id}" name="photo" type="file" accept="image/jpeg,image/png,image/webp" required><button class="btn small">Change photo</button></form>
<form method="post" action="/admin/homepage/pick" class="hp-form"><input type="hidden" name="spot" value="${sp.id}"><label class="sr" for="p-${sp.id}">Show a different product in ${sp.label}</label><select id="p-${sp.id}" name="slug"><option value="">The standard picture</option>${choices.map((c) => html`<option value="${c.slug}" ${chosen === c.slug ? raw('selected') : ''}>${c.name}</option>`)}</select><button class="btn small ghost">Show this one</button></form></div></li>`;
  });
  const body = html`<h1>Home page photos</h1>${msg ? flash(kind === 'ok' ? 'ok' : 'error', msg) : ''}
<p>These are the pictures on the shop home page, in the order they appear. <b>Change photo</b> puts a new photo on that product, so it also changes on the product's own page. <b>Show this one</b> only swaps which product is shown here.</p>
<p class="small">A photo you upload here counts as your own and loses the "sample picture" caption. Photos of a person who has died need the family's signed OK first: <a href="/admin/release">print the photo release</a>.</p>
<ol class="hp-list">${rows}</ol>`;
  return view(ctx, 'homepage', 'Home page photos', body);
}

const spotById = (id) => HOME_SPOTS.find((s) => s.id === id);

async function changePhoto(ctx) {
  const { env, S } = ctx;
  const fd = await formData(ctx.request);
  const spot = spotById(String(fd.get('spot') || ''));
  if (!spot) return screen(ctx, 'That spot is not on the home page.', 'error');
  const items = await activeItems(env);
  const target = resolveSpots(S[HOME_SETTING], items).find((s) => s.id === spot.id);
  const item = target.item || target.plain;
  if (!item) return screen(ctx, 'There is no product in that spot to put a photo on. Show a product there first.', 'error');
  const put = await putProductPhoto(env, fd.get('photo'));
  if (put.none) return screen(ctx, 'Choose a photo first.', 'error');
  if (put.error) return screen(ctx, put.error, 'error');
  await env.DB.prepare('UPDATE items SET photo_key=?, real_photo_key=? WHERE id=?').bind(put.key, put.key, item.id).run();
  for (const k of new Set([item.photo_key, item.real_photo_key])) await dropPhotoIfUnused(env, k);
  return screen(ctx, `Done. ${item.name} now shows your photo.`);
}

async function pickProduct(ctx) {
  const { env, S } = ctx;
  const fd = await formData(ctx.request);
  const spot = spotById(String(fd.get('spot') || ''));
  if (!spot) return screen(ctx, 'That spot is not on the home page.', 'error');
  const slug = String(fd.get('slug') || '');
  const picks = Object.fromEntries(Object.entries(storedPicks(S)).filter(([k, v]) => spotById(k) && typeof v === 'string'));
  if (slug) {
    // the server decides: only an active product that has a photo can be shown
    const it = (await activeItems(env)).get(slug);
    if (!it || !it.photo_key) return screen(ctx, 'That product can\u2019t be shown right now (it is retired or has no photo).', 'error');
    picks[spot.id] = slug;
  } else delete picks[spot.id];
  await setSetting(env, HOME_SETTING, JSON.stringify(picks));
  return screen(ctx, slug ? 'Done. That spot now shows the product you picked.' : 'Done. That spot is back to the standard picture.');
}

function release(ctx) {
  const line = (label) => html`<p class="rel-line"><span>${label}</span><span class="rel-fill"></span></p>`;
  const body = html`<div class="release"><p class="no-print"><button class="btn" onclick="window.print()">Print this page</button> <a class="btn ghost" href="/admin/products">Back to Products</a></p>
<h1>Photo release from the family</h1>
<p>Taylor-Made Milestones makes keepsakes from photos. Before a photo of a person who has died appears on our website, social media or in a sample, a family member signs this page.</p>
${line('Name of the person in the photo(s)')}${line('Which photo(s) (describe or attach)')}
<p>I am the next of kin of the person named above, or I am a family member the family has asked to decide. I give Taylor-Made Milestones permission to show the photo(s) described above on its website and social media as an example of its work. I understand I can ask for them to be taken down at any time by telling Brittny, and they will come down from the website and from future posts.</p>
${line('My name')}${line('My relationship to the person')}${line('My phone or email')}${line('Signature')}${line('Date')}
<p class="small">Keep the signed page with your order records. Do not put a photo of a person who has died on the website until this is signed.</p></div>`;
  return view(ctx, 'products', 'Photo release form', body);
}

export const homepageRoutes = [
  ['GET', /^\/admin\/homepage$/, guard((ctx) => screen(ctx))],
  ['POST', /^\/admin\/homepage\/photo$/, guard(changePhoto)],
  ['POST', /^\/admin\/homepage\/pick$/, guard(pickProduct)],
  ['GET', /^\/admin\/release$/, guard(release)]
];
