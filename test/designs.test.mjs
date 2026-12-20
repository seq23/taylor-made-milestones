// /admin/designs: Heavenly Hello design library (item 5). Runs the real routes against in-memory D1/R2.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, req, login, text, loc, png, disposeAll } from './helper.mjs';
import { galleryDesigns, checkArt } from '../src/lib/designs.js';

after(disposeAll);
const FULL = () => png(2125, 2913);
const jpeg = (w, h) => { const b = new Uint8Array(40); b.set([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, h >> 8, h & 255, w >> 8, w & 255, 3]); return b; };
const file = (bytes, name = 'a.png', type = 'image/png') => new File([bytes], name, { type });
async function setup() { const env = await makeEnv(); const cookie = await login(env); return { env, cookie }; }
async function upload(env, cookie, { front = file(FULL()), back, name = 'Rose Garden', style = 'soft', occ = ['sympathy'] } = {}) {
  const fd = new FormData(); fd.set('name', name); fd.set('style', style); for (const o of occ) fd.append('occ', o);
  if (front) fd.set('front', front); if (back) fd.set('back', back);
  return req(env, 'POST', '/admin/designs/upload', { form: fd, cookie });
}
const row = (env, id) => env.DB.prepare('SELECT * FROM card_designs WHERE id=?').bind(id).first();
const act = (env, cookie, id, a, form = {}) => req(env, 'POST', `/admin/designs/${id}/${a}`, { form, cookie });
const count = async (env) => (await env.DB.prepare('SELECT COUNT(*) n FROM card_designs').first()).n;

test('signed out: every designs route sends to sign-in, POSTs change nothing', async () => {
  const { env } = await setup();
  for (const [m, p] of [['GET', '/admin/designs'], ['GET', '/admin/designs/art/1/front'], ['POST', '/admin/designs/upload'], ...['keep', 'retire', 'restore', 'pin', 'unpin', 'up', 'down', 'rename'].map((a) => ['POST', `/admin/designs/1/${a}`])]) {
    const r = await req(env, m, p, m === 'POST' ? { form: { name: 'x' } } : {});
    assert.equal(r.status, 303, `${m} ${p}`); assert.match(loc(r), /\/admin/);
  }
  assert.equal(await count(env), 0);
});

test('upload: a good full-size card becomes a waiting draft, not live, with its art stored', async () => {
  const { env, cookie } = await setup();
  const r = await upload(env, cookie, { back: file(FULL()) });
  assert.equal(r.status, 200);
  const d = await row(env, 1);
  assert.equal(d.status, 'draft'); assert.equal(d.source, 'upload'); assert.equal(d.warning, ''); assert.equal(d.width, 2125);
  assert.ok(await env.R2.get(d.front_key)); assert.ok(await env.R2.get(d.back_key));
  assert.equal((await galleryDesigns(env)).length, 0, 'a draft is never in the gallery');
  const pic = await req(env, 'GET', '/admin/designs/art/1/front', { cookie });
  assert.equal(pic.status, 200); assert.equal(pic.headers.get('content-type'), 'image/png'); assert.equal(pic.headers.get('x-content-type-options'), 'nosniff');
});

test('TEST upload removes stored art when the back write or database operation fails', async (t) => {
  for (const failure of ['back write', 'sort lookup', 'insert']) {
    await t.test(failure, async () => {
      const { env, cookie } = await setup();
      const failingEnv = {
        ...env,
        R2: {
          put(key, ...args) {
            if (failure === 'back write' && key.endsWith('-back.png')) throw new Error('TEST back write failed');
            return env.R2.put(key, ...args);
          },
          delete: env.R2.delete.bind(env.R2),
        },
        DB: {
          prepare(sql) {
            if (failure === 'sort lookup' && sql.startsWith('SELECT MIN(sort)')) throw new Error('TEST sort lookup failed');
            if (failure === 'insert' && sql.startsWith('INSERT INTO card_designs')) throw new Error('TEST insert failed');
            return env.DB.prepare(sql);
          },
        },
      };
      const response = await upload(failingEnv, cookie, { name: 'TEST card', back: file(FULL()) });
      assert.equal(response.status, 400);
      assert.equal(await count(env), 0);
      assert.equal((await env.R2.list({ prefix: 'design/' })).objects.length, 0, 'no orphaned card art');
    });
  }
});

test('upload refuses what is not a good card picture, on the real bytes, and stores nothing', async () => {
  const { env, cookie } = await setup();
  const bad = [
    ['a renamed text file', file(new TextEncoder().encode('hello this is not a picture at all'), 'card.png', 'image/png')],
    ['a PDF named .jpg', file(new TextEncoder().encode('%PDF-1.4 1 0 obj<<>>endobj'), 'card.jpg', 'image/jpeg')],
    ['HEIC', file(new Uint8Array([0, 0, 0, 24, ...'ftypheic'].map((c) => (typeof c === 'string' ? c.charCodeAt(0) : c)).concat(new Array(20).fill(0))), 'x.heic', 'image/heic')],
    ['WebP', file(new Uint8Array([...'RIFF'].map((c) => c.charCodeAt(0)).concat([0, 0, 0, 0], [...'WEBPVP8L'].map((c) => c.charCodeAt(0)), new Array(20).fill(0))), 'x.webp', 'image/webp')],
    ['wrong shape (square)', file(png(2000, 2000))],
    ['too small (900 px wide)', file(png(900, 1234))],
    ['over 15 MB (a real full-size PNG padded past the cap)', file((() => { const b = new Uint8Array(15 * 1024 * 1024 + 1); b.set(FULL()); return b; })(), 'big.png')],
  ];
  for (const [label, f] of bad) {
    const r = await upload(env, cookie, { front: f });
    assert.equal(r.status, 400, label);
  }
  assert.equal(await count(env), 0);
  assert.equal((await env.R2.list({ prefix: 'design/' })).objects.length, 0, 'no art left behind');
  assert.match(await text(await upload(env, cookie, { front: file(new TextEncoder().encode('not a picture here, just text')) })), /not a picture/);
  assert.match(await text(await upload(env, cookie, { front: file(new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112, 104, 101, 105, 99, 0, 0, 0, 0, 0, 0, 0, 0])) })), /HEIC.*JPG/);
});

test('checkArt: sizes block under 1060 px, warn under 2125, pass at full size; JPEG read too', () => {
  assert.ok(checkArt(png(900, 1234).buffer).error);
  const mid = checkArt(png(1200, 1645).buffer); assert.ok(!mid.error); assert.match(mid.warning, /soft/);
  assert.equal(checkArt(FULL().buffer).warning, '');
  const j = checkArt(jpeg(2125, 2913).buffer); assert.ok(!j.error); assert.equal(j.type, 'image/jpeg');
  assert.ok(checkArt(jpeg(2913, 2125).buffer).error, 'a landscape picture is the wrong shape');
});

test('a low-resolution upload is saved with a visible warning', async () => {
  const { env, cookie } = await setup();
  await upload(env, cookie, { front: file(png(1200, 1645)) });
  assert.match((await row(env, 1)).warning, /soft/);
  assert.match(await text(await req(env, 'GET', '/admin/designs', { cookie })), /may print soft/);
});

test('upload needs a name, a known style and a known occasion (client values are not trusted)', async () => {
  const { env, cookie } = await setup();
  assert.equal((await upload(env, cookie, { name: 'x' })).status, 400);
  assert.equal((await upload(env, cookie, { style: 'bogus' })).status, 400);
  assert.equal((await upload(env, cookie, { occ: ['not-an-occasion'] })).status, 400);
  assert.equal((await upload(env, cookie, { front: null })).status, 400);
  assert.equal(await count(env), 0);
});

test('keep makes it live; retire hides but never deletes; restore brings it back where it was', async () => {
  const { env, cookie } = await setup();
  await upload(env, cookie);
  assert.equal((await act(env, cookie, 1, 'keep')).status, 200);
  assert.equal((await row(env, 1)).status, 'live');
  assert.equal((await galleryDesigns(env)).length, 1);
  assert.equal((await act(env, cookie, 1, 'keep')).status, 409, 'keeping twice is refused as stale');
  const before = await row(env, 1);
  await act(env, cookie, 1, 'retire');
  const gone = await row(env, 1);
  assert.equal(gone.status, 'retired'); assert.equal(gone.prev_status, 'live');
  assert.ok(await env.R2.get(gone.front_key), 'retiring keeps the art');
  assert.equal((await galleryDesigns(env)).length, 0);
  assert.equal((await act(env, cookie, 1, 'retire')).status, 409);
  await act(env, cookie, 1, 'restore');
  const back = await row(env, 1);
  assert.equal(back.status, 'live'); assert.equal(back.front_key, before.front_key);
  assert.equal((await galleryDesigns(env)).length, 1);
  assert.equal((await act(env, cookie, 1, 'restore')).status, 409, 'restoring a live design is refused');
  // a retired draft returns to waiting, never straight to live
  await upload(env, cookie, { name: 'Second one' }); await act(env, cookie, 2, 'retire'); await act(env, cookie, 2, 'restore');
  assert.equal((await row(env, 2)).status, 'draft');
  assert.equal(await count(env), 2, 'nothing was ever deleted');
});

test('gallery order: her uploads first, then pinned library designs, then the rest', async () => {
  const { env, cookie } = await setup();
  const lib = (name, pinned, sort) => env.DB.prepare("INSERT INTO card_designs(name,source,style,occasions,status,pinned,sort,front_key,front_type,created_at,updated_at) VALUES(?,'library','soft',',sympathy,','live',?,?,'x','image/png','t','t')").bind(name, pinned, sort).run();
  await lib('Library plain', 0, 0); await lib('Library pinned', 1, 5);
  await upload(env, cookie, { name: 'Mine one' }); await act(env, cookie, 3, 'keep');
  assert.deepEqual((await galleryDesigns(env)).map((d) => d.name), ['Mine one', 'Library pinned', 'Library plain']);
  assert.equal((await galleryDesigns(env, { occasion: 'birthday' })).length, 0, 'filters by occasion');
  assert.equal((await galleryDesigns(env, { style: 'faith' })).length, 0, 'filters by style');
  await upload(env, cookie, { name: 'Mine two' }); await act(env, cookie, 4, 'keep');
  assert.equal((await galleryDesigns(env))[0].name, 'Mine two', 'the newest upload is first');
  await act(env, cookie, 4, 'down');
  assert.deepEqual((await galleryDesigns(env)).slice(0, 2).map((d) => d.name), ['Mine one', 'Mine two']);
  const edge = await act(env, cookie, 4, 'down'); assert.match(await text(edge), /already last/);
  assert.equal((await galleryDesigns(env))[2].name, 'Library pinned', 'a move never crosses out of its group');
  await act(env, cookie, 1, 'pin'); assert.equal((await row(env, 1)).pinned, 1);
  await act(env, cookie, 1, 'unpin'); assert.equal((await row(env, 1)).pinned, 0);
});

test('rename works, refuses a one-letter name, and escapes what it shows', async () => {
  const { env, cookie } = await setup();
  await upload(env, cookie);
  assert.equal((await act(env, cookie, 1, 'rename', { name: 'A' })).status, 400);
  await act(env, cookie, 1, 'rename', { name: '<script>alert(1)</script> Lilies' });
  const page = await text(await req(env, 'GET', '/admin/designs', { cookie }));
  assert.ok(!page.includes('<script>alert(1)'));
  assert.match(page, /&lt;script&gt;/);
});

test('a missing design is a 404 and the art route 404s without a stored file', async () => {
  const { env, cookie } = await setup();
  assert.equal((await act(env, cookie, 99, 'keep')).status, 404);
  assert.equal((await req(env, 'GET', '/admin/designs/art/99/front', { cookie })).status, 404);
});

test('the designs tab and screen show for Heavenly Hello with counts', async () => {
  const { env, cookie } = await setup();
  await upload(env, cookie);
  const page = await text(await req(env, 'GET', '/admin/designs', { cookie }));
  assert.match(page, /Waiting/); assert.match(page, /Keep it/); assert.match(page, /Retire/);
});
