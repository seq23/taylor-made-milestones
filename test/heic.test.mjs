// iPhone photos just work (her ask 19 Dec 2026). Real Chromium opens the real pages, a real HEIC file is chosen, and the
// bytes the server stores must be a JPEG. Every test here has a mutation in scripts/mutations.json.
import { fileURLToPath } from 'node:url';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { makeEnv, req, loc, disposeAll, login, PASS } from './helper.mjs';
import { serve } from './browser-server.mjs';
import { sniffImage } from '../src/lib/uploads.js';

after(() => disposeAll());
const fx = (n) => fileURLToPath(new URL('./fixtures/' + n, import.meta.url));
const startBrowser = () => chromium.launch();

async function withPage(env, fn, viewport = { width: 390, height: 844 }) {
  const srv = await serve(env), browser = await startBrowser();
  try { const page = await (await browser.newContext({ viewport })).newPage(); return await fn(page, srv.url); }
  finally { await browser.close(); await srv.close(); }
}
async function newCard(env, base) {
  const nr = await fetch(base + '/cards/new', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ o: 'birthday', email: 'casey@example.com', loved_one: 'Grandma Example', recipient: 'Mom', recipient_calls_them: 'Mama', they_call_recipient: 'Sweetpea', relationship: 'her mother', m1: 'She sang while she baked.', m2: 'She saved the last biscuit.', m3: 'She called every Sunday.', tone: 'warm', how_they_talked: 'gentle' }) });
  const [, pub, cid, t] = nr.headers.get('location').match(/\/cards\/([\w-]+)\/(\d+)\/draft\?t=(.+)$/);
  return { pub, cid, t };
}
const stored = async (env, kind) => {
  const f = await env.DB.prepare('SELECT * FROM files WHERE kind=? AND deleted_at IS NULL ORDER BY id DESC').bind(kind).first();
  if (!f) return null;
  return { f, bytes: new Uint8Array(await (await env.R2.get(f.r2_key)).arrayBuffer()) };
};

test('the fixtures really are HEIC (a fixture that is not HEIC would prove nothing)', () => {
  for (const n of ['landscape.heic', 'portrait.heic', 'oriented6.heic']) assert.equal(sniffImage(readFileSync(fx(n)))?.type, 'image/heic', n);
});

test('a HEIC chosen on the shop page is converted in the browser and stored as a JPEG', async () => {
  const env = await makeEnv();
  await withPage(env, async (page, base) => {
    await page.goto(base + '/shop/memorial-blanket');
    await page.setInputFiles('#photos', fx('landscape.heic'));
    await page.waitForSelector('.photos .ph', { timeout: 30000 });
    assert.equal(await page.locator('[data-status]').innerText(), '');
  });
  const s = await stored(env, 'photo');
  assert.ok(s, 'a photo was stored');
  assert.equal(sniffImage(s.bytes)?.type, 'image/jpeg', 'the stored bytes are a JPEG');
  assert.equal(s.f.content_type, 'image/jpeg');
  assert.match(s.f.filename, /\.jpg$/);
  assert.deepEqual([sniffImage(s.bytes).width, sniffImage(s.bytes).height], [120, 80], 'the picture keeps its size');
});

test('a portrait HEIC keeps its upright shape (rotation is not lost)', async () => {
  const env = await makeEnv();
  await withPage(env, async (page, base) => {
    await page.goto(base + '/shop/memorial-blanket');
    await page.setInputFiles('#photos', fx('portrait.heic'));
    await page.waitForSelector('.photos .ph', { timeout: 30000 });
  });
  const i = sniffImage((await stored(env, 'photo')).bytes);
  assert.equal(i.type, 'image/jpeg'); assert.deepEqual([i.width, i.height], [80, 120]);
});

test('a HEIC that carries an EXIF turn comes out upright (taller than wide, as the phone shows it)', async () => {
  const env = await makeEnv();
  await withPage(env, async (page, base) => {
    await page.goto(base + '/shop/memorial-blanket');
    await page.setInputFiles('#photos', fx('oriented6.heic'));
    await page.waitForSelector('.photos .ph', { timeout: 30000 });
  });
  const i = sniffImage((await stored(env, 'photo')).bytes);
  assert.equal(i.type, 'image/jpeg'); assert.ok(i.height > i.width, `upright, got ${i.width}x${i.height}`);
});

test('a card photo picked as HEIC reaches the card as a JPEG, so the printer never sees a HEIC', async () => {
  const env = await makeEnv();
  await withPage(env, async (page, base) => {
    const c = await newCard(env, base);
    await env.DB.prepare('UPDATE cards SET turns_json=? WHERE id=?').bind(JSON.stringify([{ voice: 'living', text: 'Happy birthday.' }, { voice: 'loved_one', text: 'I love you.' }]), c.cid).run();
    await page.goto(`${base}/cards/${c.pub}/${c.cid}/finish?t=${c.t}`);
    await page.setInputFiles('#photos', fx('landscape.heic'));
    await page.waitForSelector('.photos .ph', { timeout: 30000 });
  });
  const s = await stored(env, 'card_photo');
  assert.equal(sniffImage(s.bytes)?.type, 'image/jpeg');
});

test('a mixed pick of one HEIC and one JPG sends both, each as a JPEG', async () => {
  const env = await makeEnv();
  await withPage(env, async (page, base) => {
    await page.goto(base + '/shop/memorial-blanket');
    const jpg = Buffer.from(await (await fetch(base + '/img/allona.jpg')).arrayBuffer());
    await page.setInputFiles('#photos', [{ name: 'a.heic', mimeType: 'image/heic', buffer: readFileSync(fx('landscape.heic')) }, { name: 'b.jpg', mimeType: 'image/jpeg', buffer: jpg }]);
    await page.waitForFunction(() => document.querySelectorAll('.photos .ph').length === 2, null, { timeout: 30000 });
  });
  const rows = (await env.DB.prepare("SELECT content_type FROM files WHERE kind='photo'").all()).results;
  assert.deepEqual(rows.map((r) => r.content_type), ['image/jpeg', 'image/jpeg']);
});

test('the decoder failing to load says so in plain words and sends nothing', async () => {
  const env = await makeEnv();
  await withPage(env, async (page, base) => {
    await page.route('**/js/vendor/libheif-bundle.js', (r) => r.abort());
    await page.goto(base + '/shop/memorial-blanket');
    await page.setInputFiles('#photos', fx('landscape.heic'));
    await page.waitForFunction(() => /couldn.t open that iPhone photo/.test(document.querySelector('[data-status]').textContent), null, { timeout: 30000 });
    assert.equal(await page.locator('.photos .ph').count(), 0);
  });
  assert.equal(await stored(env, 'photo'), null, 'the HEIC was not sent as it was');
});

test('a client that skips the converter and sends a HEIC as a card photo is refused at upload with "choose a JPG"', async () => {
  const env = await makeEnv();
  const srv = await serve(env);
  try {
    const c = await newCard(env, srv.url);
    const fd = new FormData(); fd.set('draft', c.pub); fd.set('token', c.t); fd.set('kind', 'card_photo'); fd.set('card', c.cid);
    fd.set('file', new File([readFileSync(fx('landscape.heic'))], 'x.jpg', { type: 'image/jpeg' })); // claims JPEG
    const r = await fetch(srv.url + '/api/upload', { method: 'POST', body: fd });
    const j = await r.json();
    assert.ok(!j.ok); assert.match(j.error, /choose a JPG/);
  } finally { await srv.close(); }
  assert.equal(await stored(env, 'card_photo'), null);
});

test('admin file inputs convert a HEIC too (the product photo)', async () => {
  const env = await makeEnv();
  const srv = await serve(env), browser = await startBrowser();
  try {
    const cookie = await login(env);
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await ctx.addCookies([{ name: cookie.split('=')[0], value: cookie.slice(cookie.indexOf('=') + 1), url: srv.url }]);
    const page = await ctx.newPage();
    const id = (await env.DB.prepare('SELECT id FROM items ORDER BY id LIMIT 1').first()).id;
    await page.goto(`${srv.url}/admin/products/${id}`);
    await page.setInputFiles('#photo', fx('landscape.heic'));
    await page.waitForFunction(() => document.querySelector('#photo').files[0]?.type === 'image/jpeg', null, { timeout: 30000 });
    assert.match(await page.evaluate(() => document.querySelector('#photo').files[0].name), /\.jpg$/);
  } finally { await browser.close(); await srv.close(); }
});
