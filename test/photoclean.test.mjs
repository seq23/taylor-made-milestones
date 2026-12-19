// Orphan-photo cleanup: a photo nothing points at moves to retired/ (never deleted, logged); a photo anything points at stays.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, png, disposeAll } from './helper.mjs';
import { retirePhotos } from '../src/lib/photoclean.js';
import { runScheduled } from '../src/jobs.js';
after(disposeAll);

const K = (c) => `product/${String(c).repeat(16)}.png`;
const LATER = new Date(Date.now() + 30 * 86400000); // every object just written is "30 days old" at this clock
const put = (env, k, bytes = png()) => env.R2.put(k, bytes, { httpMetadata: { contentType: 'image/png' } });
const has = async (env, k) => !!(await env.R2.head(k));
const runs = async (env, job) => (await env.DB.prepare('SELECT summary FROM job_runs WHERE job=? ORDER BY id').bind(job).all()).results.map((r) => r.summary);
const change = (env, status, old_value, new_value) => env.DB.prepare("INSERT INTO ask_changes(convo,kind,target,field,label,old_value,new_value,status,created_at) VALUES('c','photo','1','photo','x',?,?,?,'2026-01-01')").bind(old_value, new_value, status).run();

test('an old orphan photo is moved to retired/ with its bytes and type intact, the original is gone, and it is logged', async () => {
  const env = await makeEnv(); const bytes = png();
  await put(env, K('a'), bytes);
  await env.DB.prepare("INSERT INTO staged_photos(convo,r2_key,created_at) VALUES('c',?,'2026-01-01')").bind(K('a')).run();
  const r = await retirePhotos(env, LATER);
  assert.equal(r.retired, 1);
  assert.equal(await has(env, K('a')), false, 'original moved');
  const moved = await env.R2.get('retired/' + K('a'));
  assert.ok(moved, 'kept under retired/'); assert.equal(moved.httpMetadata.contentType, 'image/png');
  assert.deepEqual(new Uint8Array(await moved.arrayBuffer()), new Uint8Array(bytes));
  assert.equal((await env.DB.prepare('SELECT COUNT(*) n FROM staged_photos WHERE r2_key=?').bind(K('a')).first()).n, 0);
  assert.match((await runs(env, 'photo-retire'))[0], new RegExp(K('a').replace('/', '\\/')));
  assert.match((await runs(env, 'photo-clean'))[0], /^OUTPUT 1 photos-retired/);
  assert.equal((await retirePhotos(env, LATER)).retired, 0, 'a second run finds nothing more');
});

test('a photo under 7 days old, and a key that is not a product photo, are never touched', async () => {
  const env = await makeEnv();
  await put(env, K('b')); await put(env, 'product/not-a-photo-key.png'); await put(env, 'design/library-1.png');
  const r = await retirePhotos(env, new Date(Date.now() + 6 * 86400000)); // 6 days after upload
  assert.equal(r.retired, 0);
  const r2 = await retirePhotos(env, LATER);
  assert.equal(r2.retired, 1, 'only the real photo key');
  assert.equal(await has(env, 'product/not-a-photo-key.png'), true);
  assert.equal(await has(env, 'design/library-1.png'), true);
});

const KINDS = [
  ['a product photo', (env, k) => env.DB.prepare("UPDATE items SET photo_key=? WHERE slug='photo-magnets'").bind(k).run()],
  ['a product real photo', (env, k) => env.DB.prepare("UPDATE items SET real_photo_key=? WHERE slug='photo-magnets'").bind(k).run()],
  ['a setting', (env, k) => env.DB.prepare("INSERT INTO settings(key,value) VALUES('home_photos',?)").bind(JSON.stringify({ hero: { photo_key: k } })).run()],
  ['page text', (env, k) => env.DB.prepare("INSERT INTO site_text(key,value,updated_at) VALUES('home_about',?,'2026-01-01')").bind('see ' + k).run()],
  ['a pending suggestion (new value)', (env, k) => change(env, 'pending', '{}', JSON.stringify({ photo_key: k }))],
  ['a pending suggestion (old value)', (env, k) => change(env, 'pending', JSON.stringify({ photo_key: k }), '{}')],
  ['an applied suggestion (its Undo needs it)', (env, k) => change(env, 'applied', JSON.stringify({ photo_key: k }), '{}')],
  ['a discarded suggestion (it can be proposed again)', (env, k) => change(env, 'discarded', '{}', JSON.stringify({ photo_key: k }))],
  ['an undone suggestion', (env, k) => change(env, 'undone', '{}', JSON.stringify({ photo_key: k }))],
  ['a stale suggestion', (env, k) => change(env, 'stale', '{}', JSON.stringify({ photo_key: k }))],
  ['a customer upload record', (env, k) => env.DB.prepare("INSERT INTO files(order_id,kind,r2_key,content_type,bytes,created_at) VALUES(1,'photo',?,'image/png',10,'2026-01-01')").bind(k).run()],
  ['a card design (front)', (env, k) => env.DB.prepare("INSERT INTO card_designs(name,style,front_key,front_type,created_at,updated_at) VALUES('d','x',?,'image/png','2026-01-01','2026-01-01')").bind(k).run()],
  ['a card design (back)', (env, k) => env.DB.prepare("INSERT INTO card_designs(name,style,front_key,back_key,front_type,created_at,updated_at) VALUES('d','x','design/f.png',?,'image/png','2026-01-01','2026-01-01')").bind(k).run()],
  ['an applying suggestion', (env, k) => change(env, 'applying', '{}', JSON.stringify({ photo_key: k }))],
];
for (const [name, point] of KINDS) {
  test(`a photo used by ${name} is kept where it is`, async () => {
    const env = await makeEnv(); await put(env, K('c')); await put(env, K('d'));
    await point(env, K('c'));
    const r = await retirePhotos(env, LATER);
    assert.equal(await has(env, K('c')), true, 'in use: untouched');
    assert.equal(await has(env, 'retired/' + K('c')), false);
    assert.equal(await has(env, K('d')), false, 'the real orphan beside it still moved');
    assert.equal(r.kept, 1);
  });
}

test('if the copy cannot be written the original stays, and the failure is logged and visible', async () => {
  const env = await makeEnv(); await put(env, K('g'));
  const broken = { ...env, DB: env.DB, R2: { list: (o) => env.R2.list(o), get: (k) => env.R2.get(k), head: (k) => env.R2.head(k), delete: (k) => env.R2.delete(k), put: async () => { throw new Error('r2 down'); } } };
  const r = await retirePhotos(broken, LATER);
  assert.equal(r.retired, 0); assert.equal(r.failed, 1);
  assert.equal(await has(env, K('g')), true, 'never deleted without the copy');
  assert.match((await runs(env, 'FAILED photo-retire'))[0], /r2 down/);
});

test('if the copy is not what was read the original stays', async () => {
  const env = await makeEnv(); await put(env, K('h'));
  const lying = { ...env, R2: { list: (o) => env.R2.list(o), get: (k) => env.R2.get(k), delete: (k) => env.R2.delete(k), put: (k, v, o) => env.R2.put(k, v, o), head: async (k) => (k.startsWith('retired/') ? null : env.R2.head(k)) } };
  assert.equal((await retirePhotos(lying, LATER)).failed, 1);
  assert.equal(await has(env, K('h')), true);
});

test('if the database cannot be read nothing is moved (unknown means in use)', async () => {
  const env = await makeEnv(); await put(env, K('i'));
  const sick = { ...env, DB: { prepare: (sql) => (/FROM items WHERE photo_key/.test(sql) ? { bind: () => ({ first: async () => { throw new Error('d1 down'); } }) } : env.DB.prepare(sql)) } };
  const r = await retirePhotos(sick, LATER);
  assert.equal(r.retired, 0);
  assert.equal(await has(env, K('i')), true);
});

test('the real 08:15 cron runs the cleanup after retention, and a cleanup failure is logged without stopping retention', async () => {
  const env = await makeEnv(); await put(env, K('j'));
  await runScheduled({ cron: '15 8 * * *' }, env); // young photo: kept, but the census row proves the cleanup ran
  assert.match((await runs(env, 'photo-clean'))[0], /^OUTPUT 0 photos-retired/);
  assert.equal((await runs(env, 'retention')).length, 1);
  const noR2 = { ...env, R2: { list: async () => { throw new Error('r2 list down'); }, head: (k) => env.R2.head(k) } };
  await runScheduled({ cron: '15 8 * * *' }, noR2);
  assert.match((await runs(env, 'FAILED photo-clean'))[0], /r2 list down/);
  assert.equal((await runs(env, 'retention')).length, 2, 'retention still ran');
});
