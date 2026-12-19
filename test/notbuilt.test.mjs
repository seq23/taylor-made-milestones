// The customer-facing "not built" batch (19 Dec 2026): turnaround text, the order-page change request, design thumbnails.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, req, text, disposeAll, buildOrder, payNow, outbox } from './helper.mjs';

after(() => disposeAll());
const setS = (env, k, v) => env.DB.prepare('INSERT OR REPLACE INTO settings(key,value) VALUES(?,?)').bind(k, v).run();

test('product pages show Brittny\u2019s turnaround and reply words from Settings, big and small items apart', async () => {
  const env = await makeEnv();
  const heavy = await env.DB.prepare("SELECT slug FROM items WHERE active=1 AND heavy=1 ORDER BY id LIMIT 1").first();
  const light = await env.DB.prepare("SELECT slug FROM items WHERE active=1 AND heavy=0 AND kind='checkout' ORDER BY id LIMIT 1").first();
  assert.ok(heavy && light, 'seed has both kinds');
  await setS(env, 'tok_turnaround_large', 'about 3 weeks, we are busy');
  await setS(env, 'tok_turnaround_small', 'just 2 days');
  await setS(env, 'tok_reply_hours', '9');
  const big = await text(await req(env, 'GET', '/shop/' + heavy.slug));
  const small = await text(await req(env, 'GET', '/shop/' + light.slug));
  assert.match(big, /data-turnaround[^>]*>[^<]*<b>Turnaround:<\/b> about 3 weeks, we are busy\./);
  assert.match(big, /We reply within 9 hours\./);
  assert.match(small, /<b>Turnaround:<\/b> just 2 days\./);
  assert.ok(!small.includes('about 3 weeks'), 'a small item never shows the big-item words');
  await setS(env, 'tok_turnaround_small', '<script>x</script>');
  assert.ok(!(await text(await req(env, 'GET', '/shop/' + light.slug))).includes('<script>x</script>'), 'owner text is escaped');
});

async function paidOrder(env) {
  await setS(env, 'owner_email', 'owner@example.test');
  const b = await buildOrder(env);
  const p = await payNow(env, b);
  assert.ok(p.paid, 'the test order is paid');
  return b;
}
const changes = (env, id) => env.DB.prepare("SELECT detail_json FROM approval_log WHERE order_id=? AND event='customer asked for a change'").bind(id).all().then((r) => r.results);
const stubMail = (ok) => { const real = globalThis.fetch; globalThis.fetch = async () => (ok ? new Response(JSON.stringify({ id: 'em_1' }), { status: 200 }) : new Response('nope', { status: 500 })); return () => { globalThis.fetch = real; }; };

test('order page: a paid order can ask for a change; it is logged on the order and emailed to the owner', async () => {
  const env = await makeEnv({ RESEND_API_KEY: 'k', EMAIL_FROM: 'a@example.test' });
  const b = await paidOrder(env);
  const page = await text(await req(env, 'GET', `/order/${b.pub}?t=${b.t}`));
  assert.match(page, /Ask for a change/);
  const undo = stubMail(true);
  try {
    const r = await req(env, 'POST', `/order/${b.pub}/change?t=${b.t}`, { form: { message: 'Please make the name Sam Example Jr.' } });
    const html = await text(r);
    assert.equal(r.status, 200);
    assert.match(html, /We sent your note to us/);
    const o = await env.DB.prepare('SELECT id FROM orders WHERE public_id=?').bind(b.pub).first();
    assert.equal((await changes(env, o.id)).length, 1, 'logged on the order');
    const mail = (await outbox(env)).filter((m) => m.kind === 'change-request');
    assert.equal(mail.length, 1);
    assert.equal(mail[0].to_addr, 'owner@example.test');
    assert.match(mail[0].subject, /CHANGE REQUEST/);
    assert.match(mail[0].body, /Sam Example Jr\./);
    // a double press of the same words is one request
    await req(env, 'POST', `/order/${b.pub}/change?t=${b.t}`, { form: { message: 'Please make the name Sam Example Jr.' } });
    assert.equal((await outbox(env)).filter((m) => m.kind === 'change-request').length, 1, 'no second email');
    assert.equal((await changes(env, o.id)).length, 1, 'no second log row');
  } finally { undo(); }
});

test('change request: wrong token, empty note and a closed order change nothing', async () => {
  const env = await makeEnv();
  const b = await paidOrder(env);
  const o = await env.DB.prepare('SELECT id FROM orders WHERE public_id=?').bind(b.pub).first();
  const bad = await req(env, 'POST', `/order/${b.pub}/change?t=not-the-token`, { form: { message: 'hello' } });
  assert.equal(bad.status, 404);
  const empty = await req(env, 'POST', `/order/${b.pub}/change?t=${b.t}`, { form: { message: '   ' } });
  assert.equal(empty.status, 400);
  await env.DB.prepare("UPDATE orders SET refunded_at='2027-01-01T00:00:00Z' WHERE id=?").bind(o.id).run();
  const closed = await req(env, 'POST', `/order/${b.pub}/change?t=${b.t}`, { form: { message: 'too late' } });
  assert.equal(closed.status, 400);
  assert.ok(!(await text(await req(env, 'GET', `/order/${b.pub}?t=${b.t}`))).includes('Ask for a change'), 'no button on a refunded order');
  assert.equal((await changes(env, o.id)).length, 0);
  assert.equal((await outbox(env)).filter((m) => m.kind === 'change-request').length, 0);
});

test('change request: when the email cannot go out the page says so and the note is still saved', async () => {
  const env = await makeEnv({ RESEND_API_KEY: 'k', EMAIL_FROM: 'a@example.test' });
  const b = await paidOrder(env);
  const undo = stubMail(false);
  try {
    const html = await text(await req(env, 'POST', `/order/${b.pub}/change?t=${b.t}`, { form: { message: 'Change the date please' } }));
    assert.ok(!html.includes('We sent your note'), 'never claims it was sent');
    assert.match(html, /saved on your order, but our email alert did not go through/);
    const o = await env.DB.prepare('SELECT id FROM orders WHERE public_id=?').bind(b.pub).first();
    assert.equal((await changes(env, o.id)).length, 1);
  } finally { undo(); }
});

test('change request: a note on an order that is not paid yet is refused', async () => {
  const env = await makeEnv();
  const b = await buildOrder(env);
  const r = await req(env, 'POST', `/order/${b.pub}/change?t=${b.t}`, { form: { message: 'hi' } });
  assert.equal(r.status, 400);
});

// ---- item 1: design thumbnails ----
const HHO = 'https://heavenlyhello.co';
const mkHH = (extra = {}) => makeEnv({ CARDS_HOST: 'heavenlyhello.co', MAIN_HOST: 'taylormademilestones.com', ...extra });
const FULL = new Uint8Array(200000).fill(7);
const fakeImages = (calls, { fail = false } = {}) => ({
  input(stream) {
    return { transform: (o) => ({ output: (f) => { calls.push({ w: o.width, fmt: f.format }); if (fail) throw new Error('9422 over the free limit');
      return { response: () => new Response(new Uint8Array(30000).fill(9), { headers: { 'content-type': 'image/webp' } }) }; } }) };
  }
});
async function seedDesign(env) {
  const { loadLibrary, previewKey } = await import('../src/lib/library.js');
  const { RUNWARE_CATALOG } = await import('../src/lib/runware-catalog.js');
  await loadLibrary(env);
  const cid = RUNWARE_CATALOG[3][0];
  await env.R2.put(previewKey(cid, 'front'), FULL, { httpMetadata: { contentType: 'image/png' } });
  return cid;
}
const getImg = (env, cid, q = '') => req(env, 'GET', `/card-designs/img/${cid}/front${q}`, { origin: HHO });

test('design thumbnails: the gallery asks for a small webp, it is made once, kept in R2 and far smaller than the full picture', async () => {
  const calls = [];
  const env = await mkHH({ IMAGES: fakeImages(calls) });
  const cid = await seedDesign(env);
  const page = await text(await req(env, 'GET', '/card-designs', { origin: HHO }));
  assert.ok(page.includes(`/card-designs/img/${cid}/front?s=thumb`), 'gallery cards point at the thumbnail');
  const r = await getImg(env, cid, '?s=thumb');
  assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'image/webp'); assert.equal(r.headers.get('x-thumb'), '1');
  const bytes = (await r.arrayBuffer()).byteLength;
  assert.ok(bytes >= 1000 && bytes <= 80000 && bytes < FULL.length / 2, `thumbnail ${bytes} bytes`);
  const again = await getImg(env, cid, '?s=thumb');
  assert.equal((await again.arrayBuffer()).byteLength, bytes);
  assert.equal(calls.length, 1, 'the second look is served from R2, not transformed again');
  assert.deepEqual(calls[0], { w: 480, fmt: 'image/webp' });
  const full = await getImg(env, cid);
  assert.equal(full.headers.get('content-type'), 'image/png'); assert.equal((await full.arrayBuffer()).byteLength, FULL.length, 'the detail page still gets the full picture');
});

test('design thumbnails: no Images binding, or the free limit reached, falls back to the full picture and never breaks the page', async () => {
  const none = await mkHH();
  const cid = await seedDesign(none);
  const a = await getImg(none, cid, '?s=thumb');
  assert.equal(a.status, 200); assert.equal(a.headers.get('x-thumb'), null); assert.equal((await a.arrayBuffer()).byteLength, FULL.length);
  const calls = [];
  const over = await mkHH({ IMAGES: fakeImages(calls, { fail: true }) });
  const cid2 = await seedDesign(over);
  const b = await getImg(over, cid2, '?s=thumb');
  assert.equal(b.status, 200); assert.equal(b.headers.get('x-thumb'), null); assert.equal((await b.arrayBuffer()).byteLength, FULL.length);
  assert.equal(calls.length, 1, 'it tried the transform');
  const gone = await getImg(over, 'not-a-design', '?s=thumb');
  assert.equal(gone.status, 404, 'an unknown design is still 404');
});

test('change request: more than 5 different notes an hour on one order are refused', async () => {
  const env = await makeEnv();
  const b = await paidOrder(env);
  const post = (n) => req(env, 'POST', `/order/${b.pub}/change?t=${b.t}`, { form: { message: 'TEST note number ' + n } });
  for (let n = 1; n <= 5; n++) assert.equal((await post(n)).status, 200, 'note ' + n);
  assert.equal((await post(6)).status, 429, 'the sixth is refused');
});
