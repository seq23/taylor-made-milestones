// Heavenly Hello: a customer picks a design, sees it large, starts a card from it, and the design they picked is the one that prints.
// Real Worker routes on an in-memory D1/R2; the real resvg wasm engine for the pixel tests.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { makeEnv, req, text, loc, png, disposeAll } from './helper.mjs';
import { loadLibrary, artKeys } from '../src/lib/library.js';
import { RUNWARE_CATALOG } from '../src/lib/runware-catalog.js';
import { DESIGN_SPEC } from '../src/lib/designspec.js';
import { createEngine } from '../src/lib/resvg-engine.js';
import { renderCard } from '../src/lib/cardrender.js';
import { pagesFor, runCardPrints } from '../src/lib/cardprint.js';
import { loadDesignArt } from '../src/lib/designart.js';
import { loadSettings, setSetting } from '../src/lib/db.js';
import { sha256Hex } from '../src/lib/util.js';

after(disposeAll);
const HH = 'https://heavenlyhello.co';
const FD = new URL('../public/fonts/print/', import.meta.url);
const rd = (f) => new Uint8Array(readFileSync(new URL(f, FD)));
const fonts = { serif: rd('PlayfairDisplay.ttf'), italic: rd('PlayfairDisplay-Italic.ttf'), script: rd('GreatVibes-Regular.ttf') };
const wasm = readFileSync(new URL('../node_modules/@resvg/resvg-wasm/index_bg.wasm', import.meta.url));
const real = createEngine(wasm);
const TURNS = [{ voice: 'loved_one', text: 'My dearest, I miss you.' }, { voice: 'living', text: 'I miss you too.' }];
const MD = 'mothers-day-floral-01', MD2 = 'mothers-day-signature-01', KW = 'kwanzaa-urban-01';

const mk = async () => { const env = await makeEnv({ CARDS_HOST: 'heavenlyhello.co', MAIN_HOST: 'taylormademilestones.com' }); await loadLibrary(env); env.CARD_FONTS = fonts; return env; };
const get = (env, path) => req(env, 'GET', path, { origin: HH });
const post = (env, path, form) => req(env, 'POST', path, { origin: HH, form });
const seedArt = (env, key, w = 2125, h = 2913) => env.R2.put(key, png(w, h), { httpMetadata: { contentType: 'image/png' } });
const retire = (env, cid) => env.DB.prepare("UPDATE card_designs SET status='retired' WHERE catalog_id=?").bind(cid).run();
const capture = () => { const calls = []; return { calls, eng: { async render(svg, o) { calls.push({ svg, images: o.images || {} }); return { png: new Uint8Array([137, 80, 78, 71]), width: 2125, height: 2913 }; } } }; };

// A tiny PNG reader (8-bit RGBA or RGB) so a test can look at real pixels.
function decode(p) {
  const dv = new DataView(p.buffer, p.byteOffset), w = dv.getUint32(16), h = dv.getUint32(20), ct = p[25], bpp = ct === 6 ? 4 : 3;
  let i = 8; const idat = [];
  while (i < p.length) { const len = dv.getUint32(i), type = String.fromCharCode(...p.slice(i + 4, i + 8)); if (type === 'IDAT') idat.push(p.slice(i + 8, i + 8 + len)); i += 12 + len; }
  const raw = inflateSync(Buffer.concat(idat)), stride = w * bpp, out = new Uint8Array(h * stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? out[y * stride + x - bpp] : 0, b = y ? out[(y - 1) * stride + x] : 0, c = x >= bpp && y ? out[(y - 1) * stride + x - bpp] : 0;
      let v = row[x];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const pp = a + b - c, pa = Math.abs(pp - a), pb = Math.abs(pp - b), pc = Math.abs(pp - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      out[y * stride + x] = v & 255;
    }
  }
  return { w, h, bpp, px: (x, y) => [...out.subarray(y * stride + x * bpp, y * stride + x * bpp + 3)], out };
}
const solid = async (hex) => (await real.render(`<svg xmlns="http://www.w3.org/2000/svg" width="135mm" height="185mm" viewBox="0 0 135 185"><rect width="135" height="185" fill="${hex}"/></svg>`, { fonts: [], images: {}, width: 2125 })).png;

// A paid card on a paid order, with the design it was made from.
let n = 0;
async function seed(env, { ref = null, lang = null, status = 'paid', turns = TURNS, oid = null } = {}) {
  const at = new Date(Date.now() - 7200000).toISOString(), tj = JSON.stringify(turns), pub = 'TMM-D' + (++n);
  if (!oid) oid = (await env.DB.prepare("INSERT INTO orders(public_id,kind,stage,email,created_at,updated_at,paid_at) VALUES(?,'card','paid','buyer@example.com',?,?,?)").bind(pub, at, at, at).run()).meta.last_row_id;
  const pos = (await env.DB.prepare('SELECT COUNT(*) n FROM cards WHERE order_id=?').bind(oid).first()).n + 1;
  const r = await env.DB.prepare("INSERT INTO cards(order_id,position,occasion_name,recipient,loved_one,sender_name,back_line,turns_json,approved_turns_json,approved_hash,approved_at,address_json,status,created_at,design_ref) VALUES(?,?,'Happy Mothers Day','Mom','Grandma','Sam','Always yours',?,?,?,?,?,?,?,?)")
    .bind(oid, pos, tj, tj, await sha256Hex(tj), at, JSON.stringify({ a_name: 'Jane Q Doe', a_line1: '1 Main St', a_city: 'Memphis', a_state: 'TN', a_zip: '38103' }), status, at, ref).run();
  const id = r.meta.last_row_id;
  await env.DB.prepare("INSERT OR IGNORE INTO payments(order_id,kind,amount_cents,status,provider,created_at,paid_at) VALUES(?,'card',1000,'paid','test',?,?)").bind(oid, at, at).run();
  return { id, oid, row: await env.DB.prepare('SELECT c.*, o.public_id, o.email FROM cards c JOIN orders o ON o.id=c.order_id WHERE c.id=?').bind(id).first() };
}
const S = (env) => loadSettings(env);

// ---- print path
test('a card with no design is drawn exactly as before this change (the four pages match main byte for byte)', async () => {
  const { calls, eng } = capture();
  await renderCard({ CARD_FONTS: fonts, CARD_ENGINE: eng }, { card: { occasion_name: 'Happy Birthday', back_line: 'Always yours', sender_name: 'Sam', loved_one: 'Grandma' }, turns: TURNS, S: {} });
  const got = calls.map((c) => createHash('sha256').update(c.svg).digest('hex'));
  // sha256 of each page's SVG, taken from origin/main before this change
  assert.deepEqual(got, ['a95e25dd0e87ecf2b628f3c3185e1de3a254f6fa434abdd6a9db6a96a9c3e478', '0e0e6d411165c7fdd7b23ab8512e71d88ccb498d16e3724b0cab0c75f77f4ecf', '51d80351e2ca0ca063c000e96d180180649b99d5cf118def4f7d6226e92422c2', '71f7816482a0c54fb07357a0c5c9b2cd7f0857a20b3794cc6b212127c0a20f26']);
  assert.ok(calls.every((c) => !Object.keys(c.images).length), 'no picture is handed to the engine');
});

test('a paid card with no design goes through pagesFor drawn, reads no design art and logs nothing', async () => {
  const env = await mk(); const { calls, eng } = capture(); env.CARD_ENGINE = eng;
  const c = await seed(env);
  await pagesFor(env, await S(env), c.row);
  assert.equal(calls.length, 4);
  assert.ok(calls.every((x) => !/art\.invalid\/design/.test(x.svg)));
  assert.equal((await env.DB.prepare("SELECT COUNT(*) n FROM approval_log WHERE event='design_art_fallback'").first()).n, 0);
});

test('the REAL engine draws a customer photo on the front (before this fix the photo href never resolved and the photo never printed)', async () => {
  const photo = new Uint8Array(readFileSync(new URL('../public/img/allona.jpg', import.meta.url)));
  const card = { occasion_name: 'Happy Birthday', back_line: '', sender_name: 'Sam', loved_one: 'Grandma' };
  const base = await renderCard({ CARD_FONTS: fonts, CARD_ENGINE: real }, { card, turns: TURNS, S: {} });
  const withPhoto = await renderCard({ CARD_FONTS: fonts, CARD_ENGINE: real }, { card, turns: TURNS, S: {}, photo: { bytes: photo, w: 1200, h: 800, orient: 1 } });
  const a = decode(base.front), b = decode(withPhoto.front);
  let diff = 0; for (let i = 0; i < a.out.length; i += a.bpp * 7) if (Math.abs(a.out[i] - b.out[i]) + Math.abs(a.out[i + 1] - b.out[i + 1]) > 40) diff++;
  assert.ok(diff / (a.out.length / a.bpp / 7) > 0.04, `the photo changed ${(100 * diff / (a.out.length / a.bpp / 7)).toFixed(1)}% of the front`);
  assert.deepEqual(decode(base.inside_left).out, decode(withPhoto.inside_left).out, 'inside pages are untouched');
});

test('the REAL engine prints the design front and back; the inside pages stay as they were', async () => {
  const red = await solid('#ff0000'), blue = await solid('#0000ff');
  const card = { occasion_name: 'Happy Mothers Day', back_line: '', sender_name: 'Sam', loved_one: 'Grandma' };
  const spec = DESIGN_SPEC[MD];
  const plain = await renderCard({ CARD_FONTS: fonts, CARD_ENGINE: real }, { card, turns: TURNS, S: {} });
  const pages = await renderCard({ CARD_FONTS: fonts, CARD_ENGINE: real }, { card, turns: TURNS, S: {}, design: { ref: MD, spec, upload: false, front: red, back: blue } });
  const f = decode(pages.front), b = decode(pages.back);
  assert.deepEqual(f.px(60, 60), [255, 0, 0], 'the front is the design art');
  assert.deepEqual(b.px(60, 60), [0, 0, 255], 'the back is the design art');
  assert.deepEqual(decode(pages.inside_left).out, decode(plain.inside_left).out); assert.deepEqual(decode(pages.inside_right).out, decode(plain.inside_right).out);
});

test('a design card with a customer photo puts the photo in the design\'s own oval and the design art around it', async () => {
  const red = await solid('#ff0000');
  const photo = new Uint8Array(readFileSync(new URL('../public/img/allona.jpg', import.meta.url)));
  const card = { occasion_name: 'Happy Mothers Day', back_line: '', sender_name: 'Sam', loved_one: 'Grandma' };
  const pages = await renderCard({ CARD_FONTS: fonts, CARD_ENGINE: real }, { card, turns: TURNS, S: {}, photo: { bytes: photo, w: 1200, h: 800, orient: 1 }, design: { ref: MD, spec: DESIGN_SPEC[MD], upload: false, front: red, back: null } });
  const f = decode(pages.front), mm = 2125 / 135, ox = Math.round(67.5 * mm), oy = Math.round(67 * mm);
  assert.deepEqual(f.px(60, 60), [255, 0, 0], 'the corner is the design');
  const c = f.px(ox, oy); assert.ok(!(c[0] > 250 && c[1] < 5 && c[2] < 5), `the centre of the oval is the photo, not red: ${c}`);
});

test('an uploaded (flat) design takes no photo: the finished picture prints whole', async () => {
  const env = await mk(); const { calls, eng } = capture(); env.CARD_ENGINE = eng;
  const ins = await env.DB.prepare("INSERT INTO card_designs(name,source,style,occasions,status,pinned,sort,front_key,back_key,front_type,back_type,width,height,created_at,updated_at) VALUES('Her upload','upload','',',birthday,','live',0,0,'design/u/f.png',NULL,'image/png',NULL,2125,2913,?,?)").bind('2026-01-01', '2026-01-01').run();
  const ref = 'u' + ins.meta.last_row_id; await seedArt(env, 'design/u/f.png');
  const c = await seed(env, { ref });
  await env.DB.prepare("INSERT INTO files(order_id,card_id,kind,r2_key,filename,content_type,bytes,created_at) VALUES(?,?,'card_photo','photo/x.jpg','x.jpg','image/jpeg',10,?)").bind(c.oid, c.id, '2026-01-01').run();
  // the photo file is missing from storage: a finished picture has no photo spot, so this must not fail the card
  await pagesFor(env, await S(env), c.row);
  const front = calls[0];
  assert.ok(front.images['https://art.invalid/design-front'], 'the upload is the front'); assert.ok(!front.images['https://art.invalid/photo'], 'no photo is laid over a finished picture');
});

// ---- the card carries the pick to the printer
test('pagesFor hands the engine THAT design\'s front and back, from its own storage keys', async () => {
  const env = await mk(); const { calls, eng } = capture(); env.CARD_ENGINE = eng;
  const k = artKeys(MD); await seedArt(env, k.front); await seedArt(env, k.back);
  const c = await seed(env, { ref: MD });
  await pagesFor(env, await S(env), c.row);
  const mdFront = (await (await env.R2.get(k.front)).arrayBuffer()).byteLength;
  assert.equal(calls[0].images['https://art.invalid/design-front'].byteLength, mdFront, 'front art given');
  assert.ok(calls[3].images['https://art.invalid/design-back'], 'back art given');
  assert.ok(!calls[1].images['https://art.invalid/design-front'] && !calls[2].images['https://art.invalid/design-front'], 'inside pages get no design art');
});

test('a three-card order prints each card with its own design', async () => {
  const env = await mk(); const { calls, eng } = capture(); env.CARD_ENGINE = eng;
  const refs = [MD, MD2, KW]; const bytes = {};
  for (const [i, r] of refs.entries()) { const b = png(2125 + i, 2913 + Math.round(i * 1.37)); bytes[r] = b.byteLength; await env.R2.put(artKeys(r).front, b); }
  const first = await seed(env, { ref: MD }); const second = await seed(env, { ref: MD2, oid: first.oid }); const third = await seed(env, { ref: KW, oid: first.oid });
  const got = [];
  for (const c of [first, second, third]) { calls.length = 0; await pagesFor(env, await S(env), c.row); got.push(calls[0].images['https://art.invalid/design-front']); }
  assert.ok(got.every(Boolean), 'each card has art');
  assert.equal(new Set(got.map((g) => createHash('sha256').update(g).digest('hex'))).size, 3, 'three different fronts');
});

test('the Spanish art is read when the card is Spanish, and the English art otherwise', async () => {
  const env = await mk(); const k = artKeys(MD);
  await env.R2.put(k.front, png(2125, 2913)); await env.R2.put(k.esFront, png(2126, 2914));
  const en = await loadDesignArt(env, { id: 1, order_id: 1, design_ref: MD }), es = await loadDesignArt(env, { id: 1, order_id: 1, design_ref: MD, lang: 'es' });
  assert.equal(en.front.byteLength, 33); assert.equal(es.front.byteLength, 33);
  assert.equal(new DataView(en.front.buffer, en.front.byteOffset).getUint32(16), 2125); assert.equal(new DataView(es.front.buffer, es.front.byteOffset).getUint32(16), 2126);
});

test('a design retired between the pick and the payment still prints (it is the design the buyer chose and paid for)', async () => {
  const env = await mk(); const { calls, eng } = capture(); env.CARD_ENGINE = eng;
  await seedArt(env, artKeys(MD).front);
  const c = await seed(env, { ref: MD }); await retire(env, MD);
  await pagesFor(env, await S(env), c.row);
  assert.ok(calls[0].images['https://art.invalid/design-front']);
});

test('outage: the art file is missing or unreadable, the card prints with the drawn front, a note is logged, and the print does not fail', async () => {
  const env = await mk(); await setSetting(env, 'cardly_auto_send', '1'); await setSetting(env, 'cardly_art_check_first', '0');
  const { calls, eng } = capture(); env.CARD_ENGINE = eng;
  env.CARDLY_API_KEY = 'live_key';
  env.CARDLY_FETCH = async (url, init) => {
    const p = new URL(url).pathname.replace(/^\/v2/, ''), J = (o) => new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } });
    if (p === '/art') return J({ data: { id: 'art-1' } });
    if (p === '/orders/preview') return J({ data: { order: { creditCost: 1, delivery: [{ dispatch: '2026-12-21', estimatedMinArrival: '2026-12-24', estimatedMaxArrival: '2026-12-28' }] }, preview: { urls: { card: 'https://x.example/c.png' } } } });
    if (p === '/orders/place') return J({ data: { order: { id: 'ord-1' }, balance: 9 } });
    return J({ data: { balance: 9 } });
  };
  const c = await seed(env, { ref: MD });                 // nothing in R2 for MD
  const pages = await pagesFor(env, await S(env), c.row);
  assert.equal(Object.keys(pages).length, 4, 'four pages still made');
  assert.ok(!calls[0].images['https://art.invalid/design-front'], 'the front falls back to the drawn one');
  const note = await env.DB.prepare("SELECT detail_json FROM approval_log WHERE event='design_art_fallback' AND card_id=?").bind(c.id).first();
  assert.match(note.detail_json, /could not be read/);
  const r2 = env.R2; env.R2 = { get: async () => { throw new Error('R2 is down'); }, put: r2.put.bind(r2) };
  const down = await pagesFor(env, await S(env), c.row);
  assert.equal(Object.keys(down).length, 4, 'storage down: still four pages, drawn'); env.R2 = r2;
  await env.R2.put(artKeys(MD).front, new Uint8Array([1, 2, 3]));   // junk, not a picture
  assert.equal((await loadDesignArt(env, c.row)).front, null, 'a file that is not a picture is not used');
  await env.R2.put(artKeys(MD).front, png(500, 500));               // a picture too small to print
  assert.equal((await loadDesignArt(env, c.row)).front, null, 'a too-small picture is not used');
  await env.R2.put(artKeys(MD).front, png(2125, 2125));             // wrong shape
  assert.equal((await loadDesignArt(env, c.row)).front, null, 'a wrong-shaped picture is not used');
});

test('a ref that is tampered with, unknown or from a path trick is never read from storage', async () => {
  const env = await mk(); const reads = []; const real2 = env.R2.get.bind(env.R2); env.R2 = { get: async (k) => { reads.push(k); return real2(k); }, put: env.R2.put.bind(env.R2) };
  for (const ref of ['../../secret', 'u99999', 'U1', 'NOT-A-DESIGN', 'design/runware/x', '', 'kwanzaa-urban-01/../../x']) {
    reads.length = 0;
    const r = await loadDesignArt(env, { id: 1, order_id: 1, design_ref: ref });
    if (ref) assert.equal(r, null, `"${ref}" prints as the drawn card`);
    assert.ok(!reads.some((k) => k.includes('..') || k.includes('secret')), `${ref}: ${reads}`);
  }
});

// ---- the pages a customer sees
test('the design page: front large, name, occasion, style, language switch and the start button', async () => {
  const env = await mk();
  const r = await get(env, `/card-designs/${MD}`); const h = await text(r);
  assert.equal(r.status, 200);
  const row = RUNWARE_CATALOG.find((x) => x[0] === MD);
  assert.ok(h.includes(row[1]), 'name'); assert.match(h, new RegExp(`/card-designs/img/${MD}/front`));
  assert.match(h, /Start a card with this design/); assert.match(h, new RegExp(`href="/cards/new\\?o=mothers-day&amp;d=${MD}"`));
  assert.match(h, /English/); assert.match(h, /Espa\u00f1ol/);
  const es = await text(await get(env, `/card-designs/${MD}?lang=es`));
  assert.ok(es.includes(row[5]) || es.includes(row[4]), 'a headline'); assert.match(es, new RegExp(`/card-designs/img/${MD}/front\\?lang=es|/card-designs/img/${MD}/front-es|lang=es`));
});

test('the design page of a design the shop does not sell an occasion for (Kwanzaa) asks for the occasion and keeps the design', async () => {
  const env = await mk();
  const h = await text(await get(env, `/card-designs/${KW}`));
  assert.match(h, new RegExp(`href="/cards/occasion\\?d=${KW}"`));
  const o = await text(await get(env, `/cards/occasion?d=${KW}`));
  assert.match(o, /Which occasion/); assert.match(o, new RegExp(`/cards/new\\?o=[a-z-]+&(amp;)?d=${KW}`));
  assert.equal((await get(env, '/cards/occasion?d=nonsense')).status, 303, 'a bad ref leaves the page');
});

test('abuse: a retired, unknown or malformed design page is a 404, never someone else\'s art', async () => {
  const env = await mk(); await retire(env, MD);
  for (const p of [`/card-designs/${MD}`, '/card-designs/not-a-design', '/card-designs/u99999', '/card-designs/..%2F..%2Fadmin', '/card-designs/%00', `/card-designs/${MD.toUpperCase()}`]) {
    assert.equal((await get(env, p)).status, 404, p);
  }
  const g = await text(await get(env, '/card-designs'));
  assert.ok(!g.includes(`/card-designs/${MD}"`) && !g.includes(`/card-designs/${MD}?`), 'the retired design is not linked from the gallery');
});

test('the gallery: every card links to its design page; Occasion and Style are two labelled selects that work with no script', async () => {
  const env = await mk();
  const h = await text(await get(env, '/card-designs?occ=mothers-day&style=' + RUNWARE_CATALOG.find((x) => x[0] === MD)[3]));
  assert.match(h, new RegExp(`<a class="gal-link" href="/card-designs/${MD}\\?`));
  assert.match(h, /<form class="gal-filter" method="get"/);
  assert.match(h, /<label[^>]*for="f-occ"/); assert.match(h, /<label[^>]*for="f-style"/);
  assert.match(h, /<select id="f-occ" name="occ"/); assert.match(h, /<select id="f-style" name="style"/);
  assert.match(h, /<option value="mothers-day" selected>/, 'the query is kept in the select');
  assert.match(h, /<button[^>]*type="submit"|<button class="btn"/); assert.match(h, /src="\/js\/filter\.js"/);
  assert.doesNotMatch(h, /<script>|onchange=|style="/, 'no inline script or style (the CSP forbids them)');
  const js = readFileSync(new URL('../public/js/filter.js', import.meta.url), 'utf8'); assert.match(js, /submit/);
  const css = readFileSync(new URL('../public/css/heavenly.css', import.meta.url), 'utf8'); assert.match(css, /\.gal-sel select\{min-height:48px/);
});

test('outage: with D1 down the gallery and the design page still show the catalog', async () => {
  const env = await mk(); await env.DB.prepare('DROP TABLE card_designs').run();
  const g = await get(env, '/card-designs'); assert.equal(g.status, 200); assert.match(await text(g), new RegExp(`/card-designs/${MD}`));
  const d = await get(env, `/card-designs/${MD}`); assert.equal(d.status, 200); assert.match(await text(d), /Start a card with this design/);
  assert.equal((await get(env, '/card-designs/not-a-design')).status, 404);
});

// ---- the flow
test('the flow: occasion, then Pick a design (filtered, with All designs), then the rest, with Step N of 5 and the pick on every later step', async () => {
  const env = await mk();
  const home = await text(await get(env, '/cards'));
  assert.match(home, /href="\/cards\/design\?o=mothers-day"/, 'a picker tile goes to the design step');
  const skip = await get(env, '/cards/new?o=mothers-day'); assert.equal(skip.status, 303); assert.match(loc(skip), /^\/cards\/design\?o=mothers-day/);
  const g = await text(await get(env, '/cards/design?o=mothers-day'));
  assert.match(g, /Pick a design/); assert.match(g, new RegExp(`href="/cards/new\\?o=mothers-day&amp;d=${MD}"`));
  assert.match(g, /All designs/); assert.match(g, /Step 1 of 5/);
  assert.ok(!g.includes(`d=${KW}"`), 'filtered to the occasion');
  assert.match(await text(await get(env, '/cards/design?o=mothers-day&all=1')), new RegExp(`d=${KW}"`));
  const form = await text(await get(env, `/cards/new?o=mothers-day&d=${MD}`));
  assert.match(form, /Step 2 of 5/); assert.match(form, /Change design/); assert.match(form, new RegExp(`name="d" value="${MD}"`)); assert.match(form, new RegExp(`/card-designs/img/${MD}/front`));
  assert.equal((await get(env, '/cards/design?o=not-an-occasion')).status, 303);
});

const MEM = { o: 'mothers-day', email: 'test@example.com', loved_one: 'TEST Grandma Example', recipient: 'Mom', recipient_calls_them: 'Mama', they_call_recipient: 'Sweetpea', relationship: 'her mother', m1: 'TEST She sang while she baked.', m2: 'TEST She saved the last biscuit for me.', m3: 'TEST She called every Sunday.', tone: 'warm', how_they_talked: 'gentle and funny' };
const idsOf = (l) => { const m = l.match(/\/cards\/([\w-]+)\/(\d+)\/draft\?t=(.+)$/); return m && { pub: m[1], cid: m[2], t: m[3] }; };
const refOf = async (env, cid) => (await env.DB.prepare('SELECT design_ref FROM cards WHERE id=?').bind(cid).first()).design_ref;

test('the promise end to end: pick on the design page, start, the card stores that design, pay, and the printer is handed that design\'s art (TEST submission)', async () => {
  const env = await mk(); const { calls, eng } = capture(); env.CARD_ENGINE = eng;
  const start = (await text(await get(env, `/card-designs/${MD2}`))).match(/href="(\/cards\/new\?[^"]+)"/)[1].replace(/&amp;/g, '&');
  assert.match((await text(await get(env, start))), /Change design/);
  const r = await post(env, '/cards/new', { ...MEM, d: MD2 }); assert.equal(r.status, 303, await text(r));
  const ids = idsOf(loc(r)); assert.ok(ids, loc(r));
  assert.equal(await refOf(env, ids.cid), MD2, 'the design is saved on the card');
  assert.match(await text(await get(env, `/cards/${ids.pub}/${ids.cid}/draft?t=${ids.t}`)), new RegExp(`/card-designs/img/${MD2}/front`));
  // pay it (the money path is proven in cardly/cards tests; here the card is marked paid and approved as the real checkout does)
  const k = artKeys(MD2); await seedArt(env, k.front);
  const row = await env.DB.prepare('SELECT * FROM cards WHERE id=?').bind(ids.cid).first();
  const tj = JSON.stringify(TURNS); await env.DB.prepare("UPDATE cards SET status='paid', approved_turns_json=?, approved_hash=? WHERE id=?").bind(tj, await sha256Hex(tj), ids.cid).run();
  await env.DB.prepare("UPDATE orders SET paid_at=?, stage='paid' WHERE id=?").bind('2026-01-01', row.order_id).run();
  const paid = await env.DB.prepare('SELECT c.*, o.public_id, o.email FROM cards c JOIN orders o ON o.id=c.order_id WHERE c.id=?').bind(ids.cid).first();
  await pagesFor(env, await S(env), paid);
  assert.equal(calls[0].images['https://art.invalid/design-front'].byteLength, (await (await env.R2.get(k.front)).arrayBuffer()).byteLength);
  assert.match(calls[0].svg, /design-front/);
  await env.DB.prepare("UPDATE orders SET email='test-submission@example.invalid' WHERE id=?").bind(row.order_id).run(); // the stored TEST row is marked
});

test('abuse: a forged design on the form (unknown, path trick, retired, someone else\'s upload) gets the default design, never an error', async () => {
  const env = await mk(); await retire(env, MD);
  for (const d of ['../../etc/passwd', 'u99999', 'NOPE', '', 'x'.repeat(500), MD, 'a b']) {
    const r = await post(env, '/cards/new', { ...MEM, d }); assert.equal(r.status, 303, `${d.slice(0, 20)}: ${(await text(r)).slice(0, 80)}`);
    const ids = idsOf(loc(r)); const ref = await refOf(env, ids.cid);
    assert.notEqual(ref, d || '#', 'a forged ref is never stored'); assert.notEqual(ref, MD, 'a retired design is never stored');
    assert.ok(ref === null || RUNWARE_CATALOG.some((x) => x[0] === ref), `stored ${ref}`);
  }
  const g = await get(env, `/cards/new?o=mothers-day&d=${encodeURIComponent('../x')}`); assert.equal(g.status, 200);
  assert.ok(!(await text(g)).includes('../x'));
});

test('a card can use its own upload (u<id>) only while that upload is live', async () => {
  const env = await mk();
  const ins = await env.DB.prepare("INSERT INTO card_designs(name,source,style,occasions,status,pinned,sort,front_key,back_key,front_type,back_type,width,height,created_at,updated_at) VALUES('Her upload','upload','',',mothers-day,','live',0,0,'design/u/f.png',NULL,'image/png',NULL,2125,2913,?,?)").bind('2026-01-01', '2026-01-01').run();
  const ref = 'u' + ins.meta.last_row_id;
  let ids = idsOf(loc(await post(env, '/cards/new', { ...MEM, d: ref }))); assert.equal(await refOf(env, ids.cid), ref);
  await env.DB.prepare("UPDATE card_designs SET status='retired' WHERE id=?").bind(ins.meta.last_row_id).run();
  ids = idsOf(loc(await post(env, '/cards/new', { ...MEM, d: ref }))); assert.notEqual(await refOf(env, ids.cid), ref);
});

test('Change design: a draft card can switch; an invalid pick keeps the current design; a paid card cannot', async () => {
  const env = await mk();
  const ids = idsOf(loc(await post(env, '/cards/new', { ...MEM, d: MD })));
  const page = await get(env, `/cards/${ids.pub}/${ids.cid}/design?t=${ids.t}&back=draft`); assert.equal(page.status, 200);
  assert.match(await text(page), new RegExp(`name="d" value="${MD2}"`));
  const ok = await post(env, `/cards/${ids.pub}/${ids.cid}/design?t=${ids.t}&back=draft`, { d: MD2 }); assert.equal(ok.status, 303);
  assert.equal(await refOf(env, ids.cid), MD2);
  await post(env, `/cards/${ids.pub}/${ids.cid}/design?t=${ids.t}&back=draft`, { d: '../bad' });
  assert.equal(await refOf(env, ids.cid), MD2, 'a forged pick keeps the current design');
  const bad = await post(env, `/cards/${ids.pub}/${ids.cid}/design?t=${ids.t}&back=https://evil.example`, { d: MD2 }); assert.equal(bad.status, 303); assert.ok(!loc(bad).includes('evil'), loc(bad));
  assert.equal((await post(env, `/cards/${ids.pub}/${ids.cid}/design?t=wrong`, { d: MD })).status, 404, 'no access token, no change');
  const oid = (await env.DB.prepare('SELECT order_id FROM cards WHERE id=?').bind(ids.cid).first()).order_id;
  await env.DB.prepare("UPDATE orders SET paid_at='2026-01-01' WHERE id=?").bind(oid).run();
  assert.equal((await post(env, `/cards/${ids.pub}/${ids.cid}/design?t=${ids.t}&back=draft`, { d: MD })).status, 404, 'once paid the design is locked');
  assert.equal(await refOf(env, ids.cid), MD2);
  await env.DB.prepare("UPDATE orders SET paid_at=NULL WHERE id=?").bind(oid).run(); await env.DB.prepare("UPDATE cards SET status='approved' WHERE id=?").bind(ids.cid).run();
  assert.equal((await post(env, `/cards/${ids.pub}/${ids.cid}/design?t=${ids.t}&back=draft`, { d: MD })).status, 404, 'only a draft card changes design');
});

test('another card on the same order picks its own design; the strip shows on the finish step and at checkout', async () => {
  const env = await mk();
  const ids = idsOf(loc(await post(env, '/cards/new', { ...MEM, d: MD2 })));
  const add = await get(env, `/cards/${ids.pub}/add?t=${ids.t}`); assert.equal(add.status, 200); assert.match(loc(add) || await text(add), /design|Pick a design|Another card/i);
  const second = await post(env, `/cards/${ids.pub}/add?t=${ids.t}`, { ...MEM, d: MD }); assert.equal(second.status, 303, (await text(second)).slice(0, 200));
  const refs = (await env.DB.prepare('SELECT design_ref FROM cards WHERE order_id=(SELECT order_id FROM cards WHERE id=?) ORDER BY position').bind(ids.cid).all()).results.map((r) => r.design_ref);
  assert.deepEqual(refs, [MD2, MD]);
  const words = { turn_0: 'TEST one', voice_0: 'loved_one', turn_1: 'TEST two', voice_1: 'living', turn_2: 'TEST three', voice_2: 'loved_one', turn_3: 'TEST four', voice_3: 'living' };
  assert.equal((await post(env, `/cards/${ids.pub}/${ids.cid}/save?t=${ids.t}`, words)).status, 303);
  const fin = await text(await get(env, `/cards/${ids.pub}/${ids.cid}/finish?t=${ids.t}`)); assert.match(fin, /Step 4 of 5/); assert.match(fin, /Change design/);
  const co = await text(await get(env, `/cards/${ids.pub}/checkout?t=${ids.t}`)); assert.match(co, /Step 5 of 5/); assert.match(co, new RegExp(`/card-designs/img/${MD2}/front`)); assert.match(co, new RegExp(`/card-designs/img/${MD}/front`));
});

test('the admin art-check uses the same renderer, so the tap she gives is on what prints', async () => {
  const src = readFileSync(new URL('../src/lib/cardprint.js', import.meta.url), 'utf8');
  assert.equal((src.match(/renderCard\(/g) || []).length, 1, 'one renderCard call: pagesFor');
  assert.match(src, /pagesFor\(env, S, c\)/);
  assert.ok((readFileSync(new URL('../src/routes/cardly.js', import.meta.url), 'utf8').match(/pagesFor\(/g) || []).length >= 1, 'the admin check calls pagesFor');
});

test('a queued paid card whose design file is missing is still ordered with Cardly, not failed', async () => {
  const env = await mk(); const { eng } = capture(); env.CARD_ENGINE = eng; env.CARDLY_API_KEY = 'live_key';
  await setSetting(env, 'cardly_auto_send', '1'); await setSetting(env, 'cardly_art_check_first', '0'); await setSetting(env, 'cardly_auto_from', '2020-01-01T00:00:00.000Z');
  const J = (o) => new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } });
  const placed = [];
  env.CARDLY_FETCH = async (url) => { const p = new URL(url).pathname.replace(/^\/v2/, ''); if (p === '/art') return J({ data: { id: 'a' } }); if (p === '/orders/preview') return J({ data: { order: { creditCost: 1, delivery: [{ dispatch: '2026-12-21', estimatedMinArrival: '2026-12-24', estimatedMaxArrival: '2026-12-28' }] }, preview: { urls: { card: 'https://x.example/c.png' } } } }); if (p === '/orders/place') { placed.push(p); return J({ data: { order: { id: 'ord-1' }, balance: 9 } }); } return J({ data: { balance: 9 } }); };
  const c = await seed(env, { ref: MD });                    // no art in storage
  await runCardPrints(env, new Date(Date.now() + 300000).toISOString());
  const k = await env.DB.prepare('SELECT status, reason FROM card_prints WHERE card_id=?').bind(c.id).first();
  assert.ok(k, 'the card was queued'); assert.notEqual(k.status, 'failed', k.reason); assert.equal(placed.length, 1, 'it was ordered');
  assert.equal((await env.DB.prepare("SELECT COUNT(*) n FROM approval_log WHERE event='design_art_fallback' AND card_id=?").bind(c.id).first()).n >= 1, true, 'and the fallback was noted');
});
