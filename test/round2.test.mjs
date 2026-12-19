// Round 2 (19 Dec 2026): Brittny's uploaded designs print her way, and cards can be written in Spanish.
// Her words: "brittny will upload designs for front and back of the cards with words inside".
// Before: a cream panel covered the middle of her uploaded back, and a customer's photo was silently dropped on her uploads.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeEnv, req, login, text, png, disposeAll } from './helper.mjs';
import { pagesSvg, photoSlot, renderCard } from '../src/lib/cardrender.js';
import { parseSetup, uploadSpec, isSetUp } from '../src/lib/printsetup.js';
import { loadDesignArt } from '../src/lib/designart.js';
import { hasPhotoSpot, verseOf, frontPreview } from '../src/lib/pickui.js';
import { buildUserMessage } from '../src/lib/ai.js';
import { backSignoff } from '../src/routes/common.js';
import { createEngine } from '../src/lib/resvg-engine.js';

after(disposeAll);
const FD = new URL('../public/fonts/print/', import.meta.url);
const rd = (f) => new Uint8Array(readFileSync(new URL(f, FD)));
const fonts = { serif: rd('PlayfairDisplay.ttf'), italic: rd('PlayfairDisplay-Italic.ttf'), script: rd('GreatVibes-Regular.ttf') };
const TURNS = [{ voice: 'loved_one', text: 'My dearest, I miss you.' }, { voice: 'living', text: 'I miss you too.' }];
const card = { occasion_name: 'Happy Birthday', back_line: null, sender_name: 'Maya', loved_one: 'Grandma Rose', lang: 'en' };
const VEIL = /<rect x="14" y="52" width="107" height="84"/;
const up = (setup) => ({ spec: uploadSpec(parseSetup(setup)), upload: true, front: new Uint8Array(1), back: new Uint8Array(1) });
const photo = { bytes: new Uint8Array(1), w: 1200, h: 800, orient: 1 };

test('setup: boxes are clamped to the sheet, a box too small is dropped, bad JSON is "not set up"', () => {
  const s = parseSetup({ photo: { x: 120, y: 10, w: 80, h: 60 }, words: { x: 10, y: 10, w: 10, h: 10 }, ink: 'light', en: 'x'.repeat(300) });
  assert.deepEqual(s.photo, null, 'clamped to 15 mm wide: under the 20 mm floor, dropped');
  assert.equal(s.words, null, 'a 10 mm words area holds nothing: dropped');
  assert.equal(s.ink, 'light'); assert.equal(s.en.length, 140);
  assert.deepEqual(parseSetup({ photo: { x: 100, y: 150, w: 80, h: 80 } }).photo, { x: 100, y: 150, w: 35, h: 35 });
  assert.equal(isSetUp(parseSetup('{not json')), false);
  assert.equal(isSetUp(parseSetup(null)), false);
});

test('her back "exactly as uploaded": no panel covers it, only the sign-off prints, inside her spot', () => {
  const sign = { x: 20, y: 160, w: 95, h: 12 };
  const svg = pagesSvg({ card, turns: TURNS, S: {}, fonts, design: up({ asIs: 1, sign }) }).back;
  assert.doesNotMatch(svg, VEIL, 'no cream panel over her art');
  assert.doesNotMatch(svg, /Great Vibes/, 'no verse is written');
  assert.match(svg, /Written with love by Maya/);
  for (const m of svg.matchAll(/<text x="([\d.]+)" y="([\d.]+)"/g)) { assert.equal(Number(m[1]), 67.5); assert.ok(Number(m[2]) > 160 && Number(m[2]) < 172, 'inside her spot'); }
});

test('her words area: the verse and sign-off are written on her art inside the area, no panel', () => {
  const words = { x: 30, y: 100, w: 80, h: 60 };
  const svg = pagesSvg({ card, turns: TURNS, S: {}, fonts, design: up({ words, en: 'Your love is still holding me up.' }) }).back;
  assert.doesNotMatch(svg, VEIL);
  assert.match(svg, /Your love is still holding me up|Your love is still/);
  const ys = [...svg.matchAll(/<text x="([\d.]+)" y="([\d.]+)"/g)].map((m) => [Number(m[1]), Number(m[2])]);
  assert.ok(ys.length >= 2);
  for (const [x, y] of ys) { assert.equal(x, 70); assert.ok(y > 100 && y < 160, `line at ${y} sits inside the area`); }
});

test('an upload not set up yet still prints readable: the panel, as before', () => {
  const svg = pagesSvg({ card, turns: TURNS, S: {}, fonts, design: up(null) }).back;
  assert.match(svg, VEIL);
});

test('her photo spot: the customer photo is placed and clipped there; no spot, no photo', () => {
  const withSpot = up({ photo: { x: 30, y: 40, w: 75, h: 60 }, shape: 'rect' });
  assert.deepEqual(photoSlot(withSpot.spec), { x: 30, y: 40, w: 75, h: 60 });
  const f = pagesSvg({ card, turns: TURNS, S: {}, fonts, photo, design: withSpot }).front;
  assert.match(f, /art\.invalid\/photo/); assert.match(f, /<clipPath id="pc"><rect x="30" y="40" width="75" height="60"/);
  const oval = pagesSvg({ card, turns: TURNS, S: {}, fonts, photo, design: up({ photo: { x: 30, y: 40, w: 75, h: 60 } }) }).front;
  assert.match(oval, /<ellipse cx="67.5" cy="70"/);
  const none = pagesSvg({ card, turns: TURNS, S: {}, fonts, photo, design: up({}) }).front;
  assert.doesNotMatch(none, /art\.invalid\/photo/);
});

test('the card builder knows: a design with no photo spot says so; one with a spot shows the photo there', () => {
  const lib = { ref: 'mothers-day-signature-01', name: 'M' };
  const mine = { ref: 'u7', name: 'Rose', setup: parseSetup({ photo: { x: 30, y: 40, w: 75, h: 60 } }) };
  const flat = { ref: 'u8', name: 'Plain', setup: parseSetup({}) };
  assert.equal(hasPhotoSpot(lib), true); assert.equal(hasPhotoSpot(mine), true); assert.equal(hasPhotoSpot(flat), false);
  const html = String(frontPreview(mine, '/api/photo/x/1'));
  assert.match(html, /clipPath id="pspot"><ellipse cx="67.5" cy="70"/); assert.match(html, /href="\/api\/photo\/x\/1"/);
  assert.doesNotMatch(String(frontPreview(flat, '/api/photo/x/1')), /api\/photo/);
});

test('Spanish: the letter is asked for in Spanish, the sign-off and her verse print in Spanish', () => {
  assert.match(buildUserMessage({ ...card, lang: 'es' }, 'Birthday'), /Spanish/);
  assert.doesNotMatch(buildUserMessage(card, 'Birthday'), /Spanish/);
  assert.equal(backSignoff('Ana', 'la abuela Rosa', 'es'), 'Escrito con amor por Ana, imaginando una conversación con la abuela Rosa.');
  const mine = { ref: 'u7', setup: parseSetup({ en: 'Always with you.', es: 'Siempre contigo.' }) };
  assert.equal(verseOf(mine, 'es'), 'Siempre contigo.'); assert.equal(verseOf({ ref: 'u7', setup: parseSetup({ en: 'Always.' }) }, 'es'), 'Always.');
  const svg = pagesSvg({ card: { ...card, lang: 'es' }, turns: TURNS, S: {}, fonts, design: up({ words: { x: 20, y: 60, w: 95, h: 80 }, en: 'Always with you.', es: 'Siempre contigo.' }) }).back;
  assert.match(svg, /Siempre contigo/); assert.match(svg, /Escrito con amor por Maya/);
});

// ---- the admin screen and the stored setup ----
const file = (bytes) => new File([bytes], 'a.png', { type: 'image/png' });
async function withUpload() {
  const env = await makeEnv(); const cookie = await login(env);
  const fd = new FormData(); fd.set('name', 'Rose Garden'); fd.set('style', 'soft'); fd.append('occ', 'sympathy');
  fd.set('front', file(png(2125, 2913))); fd.set('back', file(png(2125, 2913)));
  await req(env, 'POST', '/admin/designs/upload', { form: fd, cookie });
  const d = await env.DB.prepare("SELECT * FROM card_designs WHERE source='upload'").first();
  return { env, cookie, d };
}
const post = (env, cookie, id, o) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, String(v)); return req(env, 'POST', `/admin/designs/${id}/printing`, { form: f, cookie }); };

test('admin: Set up printing saves her spots and bumps the design version; a missing spot is refused in words', async () => {
  const { env, cookie, d } = await withUpload();
  assert.match(await text(await req(env, 'GET', '/admin/designs', { cookie })), /Set up printing/);
  const page = await text(await req(env, 'GET', `/admin/designs/${d.id}/printing`, { cookie }));
  assert.match(page, /Print my back exactly as uploaded/); assert.match(page, /js\/printsetup\.js/);
  const bad = await post(env, cookie, d.id, { photoMode: 'oval', backMode: 'words' });
  assert.equal(bad.status, 400); assert.match(await text(bad), /mark the photo spot/);
  const ok = await post(env, cookie, d.id, { photoMode: 'rect', photo_x: 30, photo_y: 40, photo_w: 75, photo_h: 60, backMode: 'asis', sign_x: 20, sign_y: 160, sign_w: 95, sign_h: 12, ink: 'light', en: 'Always.', es: 'Siempre.' });
  assert.equal(ok.status, 200);
  const r = await env.DB.prepare('SELECT print_json, rev FROM card_designs WHERE id=?').bind(d.id).first();
  const s = JSON.parse(r.print_json);
  assert.equal(r.rev, 2); assert.equal(s.shape, 'rect'); assert.equal(s.asIs, 1); assert.equal(s.words, null); assert.equal(s.ink, 'light');
  assert.equal((await req(env, 'GET', `/admin/designs/${d.id}/printing`)).status, 303, 'signed-out visitors are sent to sign in');
  // the print path reads it: the art loader hands cardrender her spots
  const art = await loadDesignArt(env, { design_ref: 'u' + d.id, order_id: null, id: null });
  assert.equal(art.spec.asIs, 1); assert.deepEqual(art.spec.slot, { x: 30, y: 40, w: 75, h: 60 });
});

test('admin: "See it on a real card" renders her back through the print engine at print size', async () => {
  const { env, cookie, d } = await withUpload();
  await post(env, cookie, d.id, { photoMode: 'none', backMode: 'words', words_x: 20, words_y: 60, words_w: 95, words_h: 80 });
  env.CARD_FONTS = fonts; env.CARD_ENGINE = createEngine(readFileSync(new URL('../node_modules/@resvg/resvg-wasm/index_bg.wasm', import.meta.url)));
  const r = await req(env, 'GET', `/admin/designs/${d.id}/preview/back?lang=es`, { cookie });
  assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'image/png');
  const b = new Uint8Array(await r.arrayBuffer());
  assert.equal(new DataView(b.buffer).getUint32(16), 2125, 'print width');
});
