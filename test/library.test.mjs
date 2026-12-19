// Heavenly Hello design library: the 100 Runware designs load once, all live; the public gallery follows Keep/Retire; an outage shows the catalog.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, req, login, text, png, disposeAll } from './helper.mjs';
import { loadLibrary, librarySql, artKeys, previewKey } from '../src/lib/library.js';
import { RUNWARE_CATALOG } from '../src/lib/runware-catalog.js';

after(disposeAll);
const HH = 'https://heavenlyhello.co';
const hh = (env, path, o = {}) => req(env, 'GET', path, { origin: HH, ...o });
const mk = () => makeEnv({ CARDS_HOST: 'heavenlyhello.co', MAIN_HOST: 'taylormademilestones.com' });
const cards = (h) => (h.match(/<li class="gal-card">/g) || []).length;
const n = async (env, where = '1=1') => (await env.DB.prepare(`SELECT COUNT(*) n FROM card_designs WHERE ${where}`).first()).n;
const put = (env, key) => env.R2.put(key, new Uint8Array([1, 2, 3]), { httpMetadata: { contentType: 'image/png' } });

test('the built-in catalog has 100 unique designs, all with an English and a Spanish headline', () => {
  assert.equal(RUNWARE_CATALOG.length, 100);
  assert.equal(new Set(RUNWARE_CATALOG.map((r) => r[0])).size, 100);
  assert.ok(RUNWARE_CATALOG.every((r) => r[4] && r[5]));
});

test('fresh database: the import makes 100 live designs; a second run adds none and changes no row', async () => {
  const env = await mk();
  const r1 = await loadLibrary(env);
  assert.deepEqual([r1.added, r1.total], [100, 100]);
  assert.equal(await n(env, "status='live' AND source='library'"), 100);
  assert.equal(await n(env, "status='draft'"), 0, 'none waits for her OK');
  const before = JSON.stringify((await env.DB.prepare('SELECT * FROM card_designs ORDER BY id').all()).results);
  const r2 = await loadLibrary(env, RUNWARE_CATALOG, '2030-01-01T00:00:00.000Z');
  assert.equal(r2.added, 0); assert.equal(await n(env), 100);
  assert.equal(JSON.stringify((await env.DB.prepare('SELECT * FROM card_designs ORDER BY id').all()).results), before);
});

test('the import never touches a design she already has, and a retired library design stays retired on a re-run', async () => {
  const env = await mk();
  await env.DB.prepare("INSERT INTO card_designs(name,source,style,occasions,status,front_key,front_type,created_at,updated_at) VALUES('Mine','upload','soft',',sympathy,','live','design/mine.png','image/png','x','x')").run();
  await loadLibrary(env);
  const first = RUNWARE_CATALOG[0][0];
  await env.DB.prepare("UPDATE card_designs SET status='retired' WHERE catalog_id=?").bind(first).run();
  await loadLibrary(env);
  assert.equal((await env.DB.prepare("SELECT status FROM card_designs WHERE catalog_id=?").bind(first).first()).status, 'retired');
  assert.equal((await env.DB.prepare("SELECT name,status FROM card_designs WHERE source='upload'").first()).name, 'Mine');
  assert.equal(await n(env), 101);
});

test('the SQL for the live database makes the same 100 live rows and is safe to run twice', async () => {
  const env = await mk();
  const stmts = librarySql().split(/;\s*\n/).map((s) => s.trim()).filter(Boolean);
  assert.equal(stmts.length, 100);
  for (let i = 0; i < 2; i++) for (const s of stmts) await env.DB.prepare(s).run();
  assert.equal(await n(env, "status='live' AND source='library'"), 100); assert.equal(await n(env), 100);
  assert.match(librarySql([["o'x-1", "Ma'am's rose", 'sympathy', 'floral', "It's", 'Es']]), /'Ma''am''s rose'/);
});

test('public gallery: all 100 designs show by default, extras included, with every occasion and style to filter by', async () => {
  const env = await mk(); await loadLibrary(env);
  const r = await hh(env, '/card-designs'); const h = await text(r);
  assert.equal(r.status, 200); assert.equal(cards(h), 100);
  assert.match(h, /100 designs/); assert.doesNotMatch(h, /noindex/);
  for (const label of ['Kwanzaa', 'Hanukkah', 'Valentine', 'Elegant', 'Busy and fun']) assert.ok(h.includes(label), label);
  assert.match(h, /<select id="f-occ" name="occ"[^>]*>[\s\S]*<option value="kwanzaa">Kwanzaa<\/option>/, 'an extra occasion is in the dropdown with its name');
  const k = await text(await hh(env, '/card-designs?occ=kwanzaa'));
  const want = RUNWARE_CATALOG.filter((r2) => r2[2] === 'kwanzaa').length;
  assert.ok(want > 0 && cards(k) === want, `kwanzaa ${cards(k)} vs ${want}`);
  const s = await text(await hh(env, '/card-designs?style=faith'));
  assert.equal(cards(s), RUNWARE_CATALOG.filter((r2) => r2[3] === 'faith').length);
  const both = await text(await hh(env, '/card-designs?occ=sympathy&style=nonsense'));
  assert.match(both, /No designs match/);
});

test('Retire hides a design on the public page and its picture; Restore brings it back', async () => {
  const env = await mk(); await loadLibrary(env);
  const cookie = await login(env);
  const cid = RUNWARE_CATALOG[3][0]; await put(env, previewKey(cid, 'front'));
  assert.equal((await hh(env, `/card-designs/img/${cid}/front`)).status, 200);
  const id = (await env.DB.prepare('SELECT id FROM card_designs WHERE catalog_id=?').bind(cid).first()).id;
  await req(env, 'POST', `/admin/designs/${id}/retire`, { cookie, form: {} });
  assert.equal(cards(await text(await hh(env, '/card-designs'))), 99);
  assert.equal((await hh(env, `/card-designs/img/${cid}/front`)).status, 404, 'a retired design picture is gone');
  await req(env, 'POST', `/admin/designs/${id}/restore`, { cookie, form: {} });
  assert.equal(cards(await text(await hh(env, '/card-designs'))), 100);
  assert.equal((await hh(env, `/card-designs/img/${cid}/front`)).status, 200);
});

test('retiring all of them leaves an honest empty page, not the built-in catalog', async () => {
  const env = await mk(); await loadLibrary(env);
  await env.DB.prepare("UPDATE card_designs SET status='retired'").run();
  const h = await text(await hh(env, '/card-designs'));
  assert.equal(cards(h), 0); assert.match(h, /No designs match/);
});

test('outage: with the designs table unreadable, or the library never loaded, the page lists the 100 Runware designs', async () => {
  const empty = await mk();
  assert.equal(cards(await text(await hh(empty, '/card-designs'))), 100, 'never loaded');
  const noCol = await mk(); await loadLibrary(noCol);
  await noCol.DB.prepare('DROP INDEX card_designs_catalog').run(); await noCol.DB.prepare('ALTER TABLE card_designs DROP COLUMN catalog_id').run();
  assert.equal(cards(await text(await hh(noCol, '/card-designs'))), 100, 'migration not applied yet');
  const gone = await mk(); await gone.DB.prepare('DROP TABLE card_designs').run();
  const r = await hh(gone, '/card-designs'); const h = await text(r);
  assert.equal(r.status, 200); assert.equal(cards(h), 100); assert.equal(r.headers.get('cache-control'), 'no-store');
  const cid = RUNWARE_CATALOG[0][0]; await put(gone, previewKey(cid, 'front'));
  assert.equal((await hh(gone, `/card-designs/img/${cid}/front`)).status, 200, 'pictures are found by the catalog id alone');
  assert.equal((await hh(gone, '/card-designs/img/not-a-design/front')).status, 404);
});

test('the old drawn designs never appear: every picture on the page is a catalog design', async () => {
  const env = await mk(); await loadLibrary(env);
  const h = await text(await hh(env, '/card-designs'));
  const refs = [...h.matchAll(/\/card-designs\/img\/([a-z0-9-]+)\/front/g)].map((m) => m[1]);
  const ids = new Set(RUNWARE_CATALOG.map((r) => r[0]));
  assert.equal(refs.length, 100); assert.ok(refs.every((x) => ids.has(x)));
});

test('Spanish: the pictures and captions switch to the Spanish card, and the link keeps the language', async () => {
  const env = await mk(); await loadLibrary(env);
  const h = await text(await hh(env, '/card-designs?lang=es'));
  const [cid, , , , , es] = RUNWARE_CATALOG[0];
  assert.ok(h.includes(`/card-designs/img/${cid}/front?s=thumb&amp;lang=es`), 'the thumbnail link keeps the language');
  assert.ok(h.includes(es.replace(/&/g, '&amp;').replace(/'/g, '&#39;')) || h.includes(es), 'Spanish headline in the alt text');
  assert.match(h, /<input type="hidden" name="lang" value="es">/, 'the dropdowns keep the language');
  assert.ok(h.includes(`href="/card-designs/${cid}?lang=es"`), 'each design links to its page, keeping the language');
  await put(env, artKeys(cid).esPreviewFront);
  assert.equal((await hh(env, `/card-designs/img/${cid}/front?lang=es`)).status, 200);
  assert.equal((await hh(env, `/card-designs/img/${cid}/back?lang=es`)).status, 404, 'no Spanish back stored here');
});

test('a design name from the admin is escaped on the public page', async () => {
  const env = await mk(); await loadLibrary(env); const cookie = await login(env);
  const id = (await env.DB.prepare('SELECT id FROM card_designs ORDER BY id LIMIT 1').first()).id;
  await req(env, 'POST', `/admin/designs/${id}/rename`, { cookie, form: { name: '<script>alert(1)</script>"x' } });
  const h = await text(await hh(env, '/card-designs'));
  assert.doesNotMatch(h, /<script>alert\(1\)/); assert.match(h, /&lt;script&gt;alert\(1\)/);
});

test('the gallery is the card line only: on the shop address it is not found, and the shop never lists it', async () => {
  const env = await mk(); await loadLibrary(env);
  assert.equal((await req(env, 'GET', '/card-designs', { origin: 'https://taylormademilestones.com' })).status, 404);
  assert.equal((await req(env, 'GET', `/card-designs/img/${RUNWARE_CATALOG[0][0]}/front`, { origin: 'https://taylormademilestones.com' })).status, 404);
});

test('admin: the Live tab counts 100 library cards and shows the small picture; the cards page links to the gallery', async () => {
  const env = await mk(); await loadLibrary(env); const cookie = await login(env);
  const h = await text(await req(env, 'GET', '/admin/designs?show=live', { cookie }));
  assert.match(h, /Live \(100\)/); assert.match(h, /Waiting \(0\)/); assert.match(h, /Library design/); assert.match(h, /size=preview/);
  const first = (await env.DB.prepare('SELECT id,catalog_id FROM card_designs ORDER BY id LIMIT 1').first());
  await put(env, previewKey(first.catalog_id, 'front'));
  assert.equal((await req(env, 'GET', `/admin/designs/art/${first.id}/front?size=preview`, { cookie })).status, 200);
  assert.match(await text(await hh(env, '/cards')), /href="\/card-designs"/);
});
