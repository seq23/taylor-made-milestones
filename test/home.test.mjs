// Product groups, the home page's example tiles, the admin Home page screen, retire/add, honest sample captions, the live regroup plan.
import { fileURLToPath } from 'node:url';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { makeEnv, req, login, text, loc, png, fileOf, disposeAll } from './helper.mjs';
import { GROUPS, groupOf, HOME_SPOTS, HOME_SETTING, resolveSpots } from '../src/lib/catalog-layout.js';
import { SAMPLE_LINE } from '../src/routes/store.js';
import { plan } from '../scripts/regroup-prod.mjs';
import { items as catalogItems } from '../seed/catalog.mjs';

after(disposeAll);
const KEY = (n) => `product/AAAAAAAAAAAA${String(n).padStart(4, '0')}.jpg`; // 16 chars after product/
const withPhotos = async (env, slugs, real = false) => { let n = 1; for (const s of slugs) { const k = KEY(n++); await env.DB.prepare('UPDATE items SET photo_key=?, real_photo_key=? WHERE slug=?').bind(k, real ? k : null, s).run(); } };
const allSpotSlugs = () => [...new Set(HOME_SPOTS.map((s) => s.def))];
const get = async (env, path, o = {}) => { const r = await req(env, 'GET', path, o); return [r, await text(r)]; };

test('layout: every seed product sits in an active group, none ungrouped, and no active group is empty', async () => {
  const env = await makeEnv();
  const { results: items } = await env.DB.prepare('SELECT slug, category FROM items WHERE active=1').all();
  const { results: cats } = await env.DB.prepare('SELECT slug, active FROM categories').all();
  assert.equal(items.length, 50);
  const live = new Set(cats.filter((c) => c.active).map((c) => c.slug));
  for (const i of items) assert.ok(live.has(i.category), `${i.slug} is in ${i.category}, which is not an active group`);
  for (const c of live) assert.ok(items.some((i) => i.category === c), `active group ${c} is empty`);
  for (const s of ['cards', 'memorial-wear']) assert.equal(cats.find((c) => c.slug === s).active, 0, `${s} is switched off, not deleted`);
  assert.deepEqual(Object.fromEntries(GROUPS.map((g) => [g.slug, items.filter((i) => i.category === g.slug).length])), { memorial: 24, graduation: 2, home: 15, apparel: 5, party: 4, 'memorial-wear': 0, cards: 0 });
  for (const it of catalogItems) assert.ok(groupOf[it.slug], `${it.slug} is not placed by the layout`);
});

test('shop: the five groups are in order with jump chips and blurbs, memorial holds the buttons and tees, old group links still land', async () => {
  const env = await makeEnv();
  const [, h] = await get(env, '/shop');
  const sec = h.slice(h.indexOf('<h2 id="memorial"'), h.indexOf('<h2 id="graduation"'));
  assert.ok(sec.includes('/shop/memorial-buttons') && sec.includes('/shop/funeral-bulk-tees'), 'buttons and tees under memorial');
  assert.ok(sec.includes('/shop/memorial-blanket') && !sec.includes('/shop/senior-banner'));
  assert.deepEqual([...h.matchAll(/<h2 id="[a-z-]+">([^<]+)<\/h2>/g)].map((m) => m[1]), ['Memorial Keepsakes', 'Graduation', 'Personalized Gifts', 'Custom Apparel', 'Celebrations']);
  const chips = h.match(/<p class="chips" aria-label="Jump to a group">[\s\S]*?<\/p>/)[0];
  for (const g of GROUPS.filter((x) => x.active)) assert.ok(chips.includes(`href="#${g.slug}"`), `chip for ${g.slug}`);
  assert.ok(!chips.includes('#cards') && !chips.includes('>Cards<'), 'no Cards chip');
  assert.match(h, /<h2 id="memorial">Memorial Keepsakes<\/h2><p class="group-blurb">Programs, tables, slates/);
  assert.ok(h.includes('<span id="cards"></span><h2 id="party">'), 'old #cards link lands at the party group');
  assert.ok(h.includes('<span id="memorial-wear"></span><h2 id="memorial">'), 'old #memorial-wear link lands at the memorial group');
});

test('menu: Home, Shop All, the five groups and Contact Us, in that order; the cards app button is at the top and custom orders are in the footer', async () => {
  const env = await makeEnv();
  const [, h] = await get(env, '/shop');
  const menus = [...h.matchAll(/<nav class="nav[^>]*>([\s\S]*?)<\/nav>/g)].map((m) => [...m[1].matchAll(/<a href="([^"]+)"[^>]*>([^<]+)<\/a>/g)].map((x) => [x[1], x[2]]));
  const want = [['/', 'Home'], ['/shop', 'Shop All'], ['/shop#memorial', 'Memorial Keepsakes'], ['/shop#graduation', 'Graduation'], ['/shop#home', 'Personalized Gifts'], ['/shop#apparel', 'Custom Apparel'], ['/shop#party', 'Celebrations'], ['/contact', 'Contact Us']];
  assert.deepEqual(menus, [want, want], 'the wide row and the phone menu are the same');
  for (const [href] of want.filter(([x]) => x.includes('#'))) assert.ok(h.includes(`<h2 id="${href.split('#')[1]}">`), `${href} has somewhere to land`);
  const foot = h.slice(h.indexOf('<footer')); assert.ok(foot.includes('href="/custom"'));
  assert.ok(h.slice(h.indexOf('<header'), h.indexOf('</header>')).includes('<a class="nav-cards" href="/cards"'), 'the cards app button is in the header');
});

test('home: the memorial tile shows 4 photos, four single tiles, new hero, text-Brittny link, popular four, no service band', async () => {
  const env = await makeEnv();
  await env.DB.prepare("INSERT OR REPLACE INTO settings(key,value) VALUES('contact_phone','(901) 555-0142')").run();
  await withPhotos(env, allSpotSlugs());
  const [r, h] = await get(env, '/');
  assert.equal(r.status, 200);
  const tiles = h.match(/<a class="card occ [^>]*>[\s\S]*?<\/a>/g);
  assert.equal(tiles.length, 5);
  const n = (t) => (t.match(/<img /g) || []).length;
  assert.equal(n(tiles[0]), 4); assert.ok(tiles[0].includes('href="/shop#memorial"'));
  assert.ok(tiles[1].includes('href="/shop#graduation"'));
  for (const t of tiles.slice(1)) assert.equal(n(t), 1);
  assert.match(tiles[0], /See all 22/);
  assert.match(h, /<h1>Personalized Creations for Every&nbsp;Occasion, Every&nbsp;Celebration &amp; Every&nbsp;Memory<\/h1>\s*<p class="hero-sub"><span>Custom Memorial Keepsakes •<\/span> <span>Personalized Gifts •<\/span> <span>Graduation Essentials •<\/span> <span>Custom Apparel &amp; More<\/span><\/p>/);
  assert.match(h, /Pickup in Bartlett, TN or shipped anywhere in the US\./);
  assert.match(h, /href="sms:\+19015550142"[^>]*>Service coming up\? Text Brittny at /);
  const pop = h.slice(h.indexOf('Popular right now'));
  assert.deepEqual([...pop.slice(0, pop.indexOf('See everything')).matchAll(/href="\/shop\/([a-z0-9-]+)"/g)].map((m) => m[1]), ['memorial-buttons', 'funeral-bulk-tees', 'memorial-blanket', 'senior-banner']);
  assert.ok(!h.includes('Planning a service?'));
  assert.match(h, /<title>Memorial blankets, shirts and funeral programs in Memphis \| Taylor-Made Milestones<\/title>/);
  assert.match(h, /<meta name="description" content="Custom funeral programs, memorial buttons, memorial shirts/);
});

test('home: a spot with no photo is a plain tile, never a broken image', async () => {
  const env = await makeEnv(); // seed items have no photos
  const [, h] = await get(env, '/');
  const tiles = h.match(/<a class="card occ [^>]*>[\s\S]*?<\/a>/g);
  assert.equal(tiles.length, 5); for (const t of tiles) { assert.ok(!t.includes('<img '), 'no image tag'); assert.ok(t.includes('occ-ph')); }
});

test('fallback: a retired or photo-less pick, or garbage in the settings row, shows the standard picture', async () => {
  const env = await makeEnv();
  await withPhotos(env, [...allSpotSlugs(), 'photo-magnets', 'photo-keychains']);
  const items = new Map((await env.DB.prepare('SELECT * FROM items WHERE active=1').all()).results.map((i) => [i.slug, i]));
  const std = resolveSpots('', items).find((s) => s.id === 'party').item.slug;
  assert.equal(std, 'armbands');
  assert.equal(resolveSpots(JSON.stringify({ party: 'photo-magnets' }), items).find((s) => s.id === 'party').item.slug, 'photo-magnets');
  items.delete('photo-magnets');
  assert.equal(resolveSpots(JSON.stringify({ party: 'photo-magnets' }), items).find((s) => s.id === 'party').item.slug, std, 'retired pick falls back');
  assert.equal(resolveSpots(JSON.stringify({ party: 'wedding-vase' }), items).find((s) => s.id === 'party').item.slug, std, 'no-photo pick falls back');
  for (const bad of ['{nope', '[]', 'null', '"x"', '{"party":42}']) assert.equal(resolveSpots(bad, items).find((s) => s.id === 'party').item.slug, std, bad);
  // through the real page
  await env.DB.prepare("INSERT INTO settings(key,value) VALUES(?,?)").bind(HOME_SETTING, JSON.stringify({ party: 'photo-keychains' })).run();
  let [, h] = await get(env, '/'); assert.ok(h.includes('/img/product/photo-keychains'));
  await env.DB.prepare("UPDATE items SET active=0 WHERE slug='photo-keychains'").run();
  [, h] = await get(env, '/'); assert.ok(!h.includes('photo-keychains') && h.includes('/img/product/armbands'));
});

test('sample caption: shown on a script-loaded picture (tile, product page, add-on), gone once her own photo is uploaded', async () => {
  const env = await makeEnv();
  await env.DB.prepare("UPDATE items SET photo_key=? WHERE slug='memorial-blanket'").bind(KEY(1)).run(); // what load-photos-prod.mjs does
  let [, p] = await get(env, '/shop/memorial-blanket'); assert.ok(p.includes(SAMPLE_LINE), 'product page');
  let [, s] = await get(env, '/shop'); assert.ok(s.includes(SAMPLE_LINE), 'shop tile');
  const [, none] = await get(env, '/shop/memorial-bundle'); assert.ok(!none.includes(SAMPLE_LINE), 'no photo, no caption');
  await env.DB.prepare("UPDATE items SET real_photo_key=photo_key WHERE slug='memorial-blanket'").run();
  [, p] = await get(env, '/shop/memorial-blanket'); assert.ok(!p.includes(SAMPLE_LINE), 'her photo: no caption');
  await env.DB.prepare("UPDATE items SET photo_key=? WHERE slug='memorial-blanket'").bind(KEY(2)).run(); // a script later replaces it
  [, p] = await get(env, '/shop/memorial-blanket'); assert.ok(p.includes(SAMPLE_LINE), 'a script-loaded key never counts as hers');
});

const upload = (spot, bytes, name = 'a.png', type = 'image/png') => { const fd = new FormData(); fd.set('spot', spot); fd.set('photo', fileOf(bytes, name, type)); return fd; };

test('admin Home page: login needed, lists every spot with a picture, upload clears the sample caption for that product', async () => {
  const env = await makeEnv(); const cookie = await login(env);
  assert.equal(loc(await req(env, 'GET', '/admin/homepage')), '/admin/login');
  assert.equal(loc(await req(env, 'POST', '/admin/homepage/photo', { form: upload('party', png()) })), '/admin/login');
  await withPhotos(env, allSpotSlugs());
  const [r, h] = await get(env, '/admin/homepage', { cookie }); assert.equal(r.status, 200);
  for (const sp of HOME_SPOTS) assert.ok(h.includes(`name="spot" value="${sp.id}"`), sp.id);
  assert.equal((h.match(/<li class="hp-spot">/g) || []).length, HOME_SPOTS.length);
  assert.match(h, /<img src="\/img\/product\/armbands/);
  const put = await req(env, 'POST', '/admin/homepage/photo', { cookie, form: upload('party', png()) });
  assert.equal(put.status, 303); assert.equal(loc(put), '/admin/text#waiting');
  // a suggestion only: the product and the public page are unchanged until Apply
  let row = await env.DB.prepare("SELECT photo_key, real_photo_key FROM items WHERE slug='armbands'").first();
  assert.equal(row.real_photo_key, null, 'not applied yet');
  let [, p] = await get(env, '/shop/armbands'); assert.ok(p.includes(SAMPLE_LINE), 'still the sample caption before Apply');
  const ch = await env.DB.prepare("SELECT id FROM ask_changes WHERE kind='photo' AND status='pending'").first();
  const ok = await req(env, 'POST', `/admin/text/changes/${ch.id}/apply`, { cookie });
  assert.equal(ok.status, 200);
  row = await env.DB.prepare("SELECT photo_key, real_photo_key FROM items WHERE slug='armbands'").first();
  assert.ok(/^product\/[A-Za-z0-9_-]{16}\.png$/.test(row.photo_key) && row.real_photo_key === row.photo_key);
  assert.ok(await env.R2.get(row.photo_key), 'object stored');
  [, p] = await get(env, '/shop/armbands'); assert.ok(!p.includes(SAMPLE_LINE));
});

test('admin Home page: uploads are checked on the real bytes (type, size), unknown spots refused, nothing stored', async () => {
  const env = await makeEnv(); const cookie = await login(env);
  await withPhotos(env, allSpotSlugs());
  const before = await env.DB.prepare("SELECT photo_key FROM items WHERE slug='armbands'").first();
  const bad = async (fd, re) => { const r = await req(env, 'POST', '/admin/homepage/photo', { cookie, form: fd }); const t = await text(r); assert.match(t, re); };
  await bad(upload('party', new TextEncoder().encode('<script>alert(1)</script>'), 'a.png', 'image/png'), /JPG, PNG or WebP/);
  await bad(upload('party', new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63, 0, 0, 0, 0, 0, 0, 0, 0]), 'a.jpg', 'image/jpeg'), /JPG, PNG or WebP/);
  const big = new Uint8Array(5 * 1024 * 1024 + 10); big.set(png());
  await bad(upload('party', big), /over 5 MB/);
  await bad(upload('not-a-spot', png()), /not on the home page/);
  const fd = new FormData(); fd.set('spot', 'party'); await bad(fd, /Choose a photo first/);
  const after_ = await env.DB.prepare("SELECT photo_key, real_photo_key FROM items WHERE slug='armbands'").first();
  assert.equal(after_.photo_key, before.photo_key); assert.equal(after_.real_photo_key, null);
  const listed = await env.R2.list({ prefix: 'product/' }); assert.equal(listed.objects.length, 0);
});

test('admin Home page: "Suggest this one" is a suggestion; only Apply changes the page, Undo puts it back, the settings row only holds real spots', async () => {
  const env = await makeEnv(); const cookie = await login(env);
  await withPhotos(env, [...allSpotSlugs(), 'photo-keychains']);
  const pick = (spot, slug) => req(env, 'POST', '/admin/homepage/pick', { cookie, form: { spot, slug } });
  const stored = async () => (await env.DB.prepare('SELECT value FROM settings WHERE key=?').bind(HOME_SETTING).first())?.value;
  const cards = async () => (await env.DB.prepare("SELECT * FROM ask_changes WHERE kind='homepick' ORDER BY id").all()).results;
  const decide_ = (id, a) => req(env, 'POST', `/admin/text/changes/${id}/${a}`, { cookie });
  assert.match(await text(await pick('party', 'nope-not-a-product')), /can.t be shown/); assert.equal((await cards()).length, 0);
  assert.match(await text(await pick('party', 'wedding-vase')), /can.t be shown/, 'no photo');
  await env.DB.prepare("UPDATE items SET active=0 WHERE slug='photo-keychains'").run();
  assert.match(await text(await pick('party', 'photo-keychains')), /can.t be shown/, 'retired');
  assert.match(await text(await pick('bogus-spot', 'memorial-blanket')), /not on the home page/);
  assert.equal(await stored(), undefined); assert.equal((await cards()).length, 0, 'a refused pick makes no card');
  await env.DB.prepare("UPDATE items SET active=1 WHERE slug='photo-keychains'").run();
  // pressing the button only makes a suggestion: the page and the settings row do not change
  const r1 = await pick('party', 'photo-keychains'); assert.equal(r1.status, 303); assert.equal(loc(r1), '/admin/text#waiting');
  assert.equal(await stored(), undefined, 'nothing is live before Apply');
  assert.ok(!(await get(env, '/'))[1].includes('/img/product/photo-keychains'));
  const [c1] = await cards(); assert.equal(c1.status, 'pending'); assert.equal(c1.old_value, ''); assert.equal(c1.new_value, 'photo-keychains');
  const [, review] = await get(env, '/admin/text', { cookie }); assert.ok(review.includes('/img/product/photo-keychains') && review.includes('Apply'), 'before and after shown with Apply');
  await decide_(c1.id, 'apply');
  assert.deepEqual(JSON.parse(await stored()), { party: 'photo-keychains' });
  assert.ok((await get(env, '/'))[1].includes('/img/product/photo-keychains'));
  assert.equal((await env.DB.prepare("SELECT COUNT(*) n FROM settings_log WHERE key=?").bind(HOME_SETTING).first()).n, 1, 'a settings_log row on Apply');
  // a hand-damaged row: unknown spot ids are dropped on the next write
  await env.DB.prepare('UPDATE settings SET value=? WHERE key=?').bind(JSON.stringify({ party: 'photo-keychains', 'zzz': 'x' }), HOME_SETTING).run();
  await pick('home', 'photo-keychains'); const [c2] = (await cards()).slice(-1); await decide_(c2.id, 'apply');
  assert.deepEqual(Object.keys(JSON.parse(await stored())).sort(), ['home', 'party']);
  // Undo returns the exact old pick and logs it
  await decide_(c2.id, 'undo'); assert.deepEqual(JSON.parse(await stored()), { party: 'photo-keychains' });
  await pick('party', ''); const c3 = (await cards()).slice(-1)[0]; assert.equal(c3.old_value, 'photo-keychains'); assert.equal(c3.new_value, '');
  await decide_(c3.id, 'apply'); assert.deepEqual(JSON.parse(await stored()), {}, 'empty pick = standard picture');
  await decide_(c3.id, 'undo'); assert.deepEqual(JSON.parse(await stored()), { party: 'photo-keychains' });
  assert.equal((await env.DB.prepare("SELECT COUNT(*) n FROM settings_log WHERE key=?").bind(HOME_SETTING).first()).n, 5);
});

test('Home page picks: a stale card is refused, a product retired before Apply is refused, Undo works after the old product is retired, signed-out is sent to sign-in', async () => {
  const env = await makeEnv(); const cookie = await login(env);
  await withPhotos(env, [...allSpotSlugs(), 'photo-magnets']);
  const pick = (spot, slug) => req(env, 'POST', '/admin/homepage/pick', { cookie, form: { spot, slug } });
  const stored = async () => (await env.DB.prepare('SELECT value FROM settings WHERE key=?').bind(HOME_SETTING).first())?.value;
  const last = async () => (await env.DB.prepare("SELECT * FROM ask_changes WHERE kind='homepick' ORDER BY id DESC").first());
  const decide_ = (id, a) => req(env, 'POST', `/admin/text/changes/${id}/${a}`, { cookie });
  assert.equal(loc(await req(env, 'POST', '/admin/homepage/pick', { form: { spot: 'party', slug: 'photo-magnets' } })), '/admin/login');
  // retired between the suggestion and Apply
  await pick('party', 'photo-magnets'); const a = await last();
  await env.DB.prepare("UPDATE items SET active=0 WHERE slug='photo-magnets'").run();
  assert.match(await text(await decide_(a.id, 'apply')), /can.t be shown/); assert.equal(await stored(), undefined);
  assert.equal((await last()).status, 'pending', 'a refused Apply leaves the card pending');
  await env.DB.prepare("UPDATE items SET active=1 WHERE slug='photo-magnets'").run();
  // stale: the spot changed since the card was made
  await decide_(a.id, 'discard');
  await pick('party', 'photo-magnets'); const b = await last();
  await env.DB.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').bind(HOME_SETTING, JSON.stringify({ party: 'memorial-blanket' })).run();
  assert.match(await text(await decide_(b.id, 'apply')), /changed since/); assert.equal((await last()).status, 'stale');
  assert.deepEqual(JSON.parse(await stored()), { party: 'memorial-blanket' });
  // undo still works when the product it goes back to has been retired (the page falls back, never a broken tile)
  await pick('party', 'photo-magnets'); const c = await last(); await decide_(c.id, 'apply');
  await env.DB.prepare("UPDATE items SET active=0 WHERE slug='memorial-blanket'").run();
  await decide_(c.id, 'undo'); assert.deepEqual(JSON.parse(await stored()), { party: 'memorial-blanket' });
  const [r, h] = await get(env, '/'); assert.equal(r.status, 200); assert.ok(h.includes('/img/product/armbands'), 'the party tile falls back to its standard picture');
  // a forged card for a spot that does not exist changes nothing
  const ins = await env.DB.prepare("INSERT INTO ask_changes(convo,kind,target,field,label,old_value,new_value,reason,created_at) VALUES('x','homepick','nope','pick','<script>x</script>','', 'photo-magnets','',?)").bind(new Date().toISOString()).run();
  assert.match(await text(await decide_(ins.meta.last_row_id, 'apply')), /not on the home page/);
  assert.ok(!(await text(await req(env, 'GET', '/admin/text', { cookie }))).includes('<script>x</script>'), 'the label is escaped');
});

test('retire: the old link shows a friendly noindex page; the product leaves home, sitemap, llms.txt and checkout-health; bring back reverses it', async () => {
  const env = await makeEnv(); const cookie = await login(env);
  const id = (await env.DB.prepare("SELECT id FROM items WHERE slug='memorial-buttons'").first()).id;
  assert.equal(((await text(await req(env, 'GET', '/checkout-health'))).includes('memorial-buttons')), true);
  await req(env, 'POST', `/admin/products/${id}/hide`, { cookie });
  const [r, h] = await get(env, '/shop/memorial-buttons');
  assert.equal(r.status, 404);
  assert.match(h, /This item isn.t available right now/); assert.match(h, /name="robots" content="noindex/);
  assert.ok(h.includes('href="/shop#memorial"') && h.includes('href="/custom"'));
  assert.equal((await req(env, 'POST', '/shop/memorial-buttons', { form: { need_by: '2030-01-01' } })).status, 404, 'cannot be ordered');
  for (const path of ['/sitemap.xml', '/llms.txt', '/checkout-health', '/', '/shop']) { const [, t] = await get(env, path); assert.ok(!t.includes('/shop/memorial-buttons') && !t.includes('"memorial-buttons"'), `${path} still lists it`); }
  const [, list] = await get(env, '/admin/products', { cookie }); assert.ok(list.includes('Bring back') && list.includes('retired'));
  await req(env, 'POST', `/admin/products/${id}/hide`, { cookie });
  assert.equal((await req(env, 'GET', '/shop/memorial-buttons')).status, 200);
  assert.ok((await text(await req(env, 'GET', '/sitemap.xml'))).includes('/shop/memorial-buttons'));
  const [r404, t404] = await get(env, '/shop/never-existed'); assert.equal(r404.status, 404); assert.match(t404, /couldn.t find that item/);
});

test('add a product: it shows at once in its group, the sitemap and checkout-health', async () => {
  const env = await makeEnv(); const cookie = await login(env);
  const fd = new FormData();
  for (const [k, v] of Object.entries({ name: 'Baby Shower Banner', category: 'party', blurb: 'A banner.', mode: 'single', price: '35', lead_days: '7', active: '1' })) fd.set(k, v);
  const r = await req(env, 'POST', '/admin/products', { cookie, form: fd }); assert.equal(loc(r), '/admin/products?saved=1');
  const [, s] = await get(env, '/shop');
  const party = s.slice(s.indexOf('<h2 id="party"')); assert.ok(party.includes('/shop/baby-shower-banner'));
  assert.ok((await text(await req(env, 'GET', '/sitemap.xml'))).includes('/shop/baby-shower-banner'));
  assert.ok(JSON.parse(await text(await req(env, 'GET', '/checkout-health'))).products.some((p) => p.slug === 'baby-shower-banner'));
});

test('products form: her own photo clears the sample caption; removing it clears both keys; the old object goes only when nothing uses it', async () => {
  const env = await makeEnv(); const cookie = await login(env);
  await env.R2.put(KEY(9), new Uint8Array([1])); await env.DB.prepare("UPDATE items SET photo_key=? WHERE slug='photo-magnets'").bind(KEY(9)).run();
  const it = await env.DB.prepare("SELECT * FROM items WHERE slug='photo-magnets'").first();
  const fields = { name: it.name, category: it.category, blurb: it.blurb, mode: 'single', price: '12', lead_days: '5', active: '1' };
  const send = async (extra) => { const fd = new FormData(); for (const [k, v] of Object.entries(fields)) fd.set(k, v); for (const [k, v] of Object.entries(extra)) fd.set(k, v); return req(env, 'POST', `/admin/products/${it.id}`, { cookie, form: fd }); };
  assert.equal((await send({ photo: fileOf(png()) })).status, 303);
  let row = await env.DB.prepare("SELECT photo_key, real_photo_key FROM items WHERE slug='photo-magnets'").first();
  assert.ok(row.photo_key !== KEY(9) && row.real_photo_key === row.photo_key);
  assert.equal(await env.R2.get(KEY(9)), null, 'old sample object removed');
  assert.equal((await send({ photo: fileOf(new TextEncoder().encode('nope'), 'x.png') })).status, 400);
  await send({ remove_photo: '1' });
  row = await env.DB.prepare("SELECT photo_key, real_photo_key FROM items WHERE slug='photo-magnets'").first();
  assert.deepEqual(row, { photo_key: null, real_photo_key: null });
});

test('checkout-health: lists every active checkout product with a price, noindex; empty or priceless shop is not ok', async () => {
  const env = await makeEnv();
  const r = await req(env, 'GET', '/checkout-health'); const j = JSON.parse(await text(r));
  const n = (await env.DB.prepare("SELECT COUNT(*) n FROM items WHERE active=1 AND kind='checkout'").first()).n;
  assert.equal(j.ok, true); assert.equal(j.count, n); assert.equal(r.headers.get('x-robots-tag'), 'noindex');
  await env.DB.prepare("UPDATE items SET active=0").run();
  assert.equal(JSON.parse(await text(await req(env, 'GET', '/checkout-health'))).ok, false);
});

test('regroup plan: moves an old live shop into the new groups, never deletes, and a second run changes nothing', async () => {
  const env = await makeEnv();
  // put the shop back to how it is live today
  await env.DB.batch([
    env.DB.prepare("DELETE FROM categories WHERE slug='graduation'"),
    env.DB.prepare("UPDATE categories SET name='Memorial', sort=10, active=1, blurb='' WHERE slug='memorial'"),
    env.DB.prepare("UPDATE categories SET name='Parties and events', blurb='' WHERE slug='party'"),
    env.DB.prepare("UPDATE categories SET active=1, blurb='' WHERE slug='cards'"),
    env.DB.prepare("UPDATE items SET category='apparel', sort=500 WHERE slug IN ('memorial-buttons','funeral-bulk-tees','tribute-tee-hoodie','memorial-ribbons','photo-button','butterfly-pin')"),
    env.DB.prepare("UPDATE items SET category='cards' WHERE slug='congrats-baby-card'"),
    env.DB.prepare("UPDATE categories SET active=1 WHERE slug='memorial-wear'"),
    env.DB.prepare("INSERT INTO items(slug,name,category,kind,blurb,config_json,lead_days,active,sort) VALUES('brittny-added-in-wear','Added pin','memorial-wear','quote','x','{}',3,1,9997)"),
    env.DB.prepare("INSERT INTO items(slug,name,category,kind,blurb,config_json,lead_days,active,sort) VALUES('brittny-added-in-cards','Added','cards','quote','x','{}',3,1,9999), ('brittny-added','Added too','home','quote','x','{}',3,1,9998)")
  ]);
  const read = async () => ({ cats: (await env.DB.prepare('SELECT * FROM categories').all()).results, items: (await env.DB.prepare('SELECT slug,category,sort,active FROM items').all()).results });
  const run = async () => { const { cats, items } = await read(); const p = plan(cats, items); for (const s of p.sql) await env.DB.prepare(s).run(); return p; };
  const orders = (await env.DB.prepare('SELECT COUNT(*) n FROM orders').first()).n;
  const before = (await read()).items.length;
  const p1 = await run();
  assert.ok(p1.sql.length > 6 && p1.log.some((l) => l.includes('new group graduation')));
  assert.deepEqual(p1.unplaced.map((i) => i.slug), ['brittny-added'], 'her own product is left alone');
  const { cats, items } = await read();
  assert.equal(items.length, before, 'no product deleted');
  const live = new Set(cats.filter((c) => c.active).map((c) => c.slug));
  for (const i of items.filter((x) => x.active)) assert.ok(live.has(i.category), `${i.slug} left in ${i.category}`);
  assert.equal(items.find((i) => i.slug === 'brittny-added-in-cards').category, 'party', 'a product in the retired group moves, it does not vanish');
  assert.equal(items.find((i) => i.slug === 'brittny-added').category, 'home');
  assert.equal(items.find((i) => i.slug === 'brittny-added-in-wear').category, 'memorial');
  assert.equal(cats.find((c) => c.slug === 'memorial-wear').active, 0);
  assert.equal(cats.find((c) => c.slug === 'graduation').name, 'Graduation');
  assert.equal(items.find((i) => i.slug === 'memorial-buttons').category, 'memorial');
  assert.equal(cats.find((c) => c.slug === 'cards').active, 0);
  assert.equal((await run()).sql.length, 0, 'second run: nothing to change');
  assert.equal((await env.DB.prepare('SELECT COUNT(*) n FROM orders').first()).n, orders);
});

test('release form: printable, noindex, login needed, linked from Products and the Home page screen', async () => {
  const env = await makeEnv(); const cookie = await login(env);
  assert.equal(loc(await req(env, 'GET', '/admin/release')), '/admin/login');
  const [r, h] = await get(env, '/admin/release', { cookie });
  assert.equal(r.status, 200); assert.match(h, /name="robots" content="noindex/); assert.match(h, /Photo release from the family/); assert.match(h, /Signature/);
  assert.match((await get(env, '/admin/products', { cookie }))[1], /href="\/admin\/release"/);
  assert.match((await get(env, '/admin/homepage', { cookie }))[1], /href="\/admin\/release"/);
  assert.ok(!(await text(await req(env, 'GET', '/sitemap.xml'))).includes('release'));
});

test('words: the AI Disclosure carries the product-pictures line; phone nav and hero rules are as decided; the name is spelled Brittny', async () => {
  const env = await makeEnv();
  assert.ok((await get(env, '/ai'))[1].includes('Some product pictures are computer-made samples. We are replacing them with photos of our real work.'));
  const css = readFileSync(new URL('../public/css/app.css', import.meta.url), 'utf8');
  assert.ok(!/\.nav a\.nav-cards\{order:-1/.test(css), 'cards link no longer jumps above the nav on phones');
  assert.ok(css.includes('.hero h1{font-size:clamp(30px,8vw,44px)'));
  const bad = [];
  const walk = (d) => { for (const f of readdirSync(d)) { const p = d + '/' + f; if (statSync(p).isDirectory()) walk(p); else if (/\.(js|mjs|css|html|md|sql|txt)$/.test(f) && readFileSync(p, 'utf8').includes('Brittany')) bad.push(p); } };
  for (const d of ['src', 'public', 'seed', 'test', 'docs', 'scripts', 'migrations']) walk(fileURLToPath(new URL('../' + d, import.meta.url)));
  for (const f of ['CLAUDE.md', 'README.md', 'wrangler.toml', '.dev.vars.example']) if (readFileSync(new URL('../' + f, import.meta.url), 'utf8').includes('Brittany')) bad.push(f);
  assert.deepEqual(bad.filter((p) => !p.endsWith('home.test.mjs')), []);
});

test('product page picture is sized by the stylesheet, so a big real photo cannot push the phone screen sideways', async () => {
  const css = readFileSync(new URL('../public/css/app.css', import.meta.url), 'utf8');
  assert.match(css, /\.productHead\s*\.thumb\{[^}]*max-width:100%/);
  assert.match(css, /\.productHead\{display:grid[^}]*minmax\(0,1fr\)/);
});

// Hostile review 19 Dec 2026: health said ok while never touching Stripe, and left out the card line.
test('checkout-health opens a real Stripe checkout and expires it; Stripe down or a priceless card line is not ok; probe is cached', async () => {
  const env = await makeEnv({ STRIPE_SECRET_KEY: 'sk_test_x' });
  const real = globalThis.fetch; const calls = [];
  try {
    globalThis.fetch = async () => new Response(JSON.stringify({ error: { message: 'Invalid API Key' } }), { status: 401 });
    let j = JSON.parse(await text(await req(env, 'GET', '/checkout-health')));
    assert.equal(j.ok, false); assert.equal(j.stripe.ok, false); assert.match(j.stripe.detail, /Invalid API Key/);
    await env.DB.prepare("DELETE FROM settings WHERE key='health_stripe'").run();
    globalThis.fetch = async (url) => { calls.push(String(url)); return String(url).endsWith('/expire') ? new Response('{}', { status: 200 }) : new Response(JSON.stringify({ id: 'cs_h1', url: 'https://checkout.stripe.com/c/cs_h1', livemode: false }), { status: 200 }); };
    j = JSON.parse(await text(await req(env, 'GET', '/checkout-health')));
    assert.equal(j.ok, true); assert.equal(j.cards.ok, true);
    assert.deepEqual(calls, ['https://api.stripe.com/v1/checkout/sessions', 'https://api.stripe.com/v1/checkout/sessions/cs_h1/expire']);
    await req(env, 'GET', '/checkout-health');
    assert.equal(calls.length, 2, 'second read within 10 minutes uses the saved result');
    await env.DB.prepare("INSERT INTO settings(key,value) VALUES('card_price_2','0') ON CONFLICT(key) DO UPDATE SET value='0'").run();
    j = JSON.parse(await text(await req(env, 'GET', '/checkout-health')));
    assert.equal(j.cards.ok, false); assert.equal(j.ok, false);
  } finally { globalThis.fetch = real; }
});

test('the shop page has one "Every occasion" tab and the groups, no season tabs; an old season link still shows everything', async () => {
  const env = await makeEnv();
  for (const path of ['/shop', '/shop?season=christmas']) {
    const h = await text(await req(env, 'GET', path));
    assert.equal((h.match(/>Every occasion<\/a>/g) || []).length, 1);
    assert.ok(!h.includes('season='), 'no season tab');
    for (const g of ['memorial', 'graduation', 'home', 'apparel', 'party']) assert.ok(h.includes(`class="chip" href="#${g}"`), g);
    assert.ok(h.includes('/shop/memorial-buttons') && h.includes('/shop/armbands'), 'everything is listed');
  }
});
