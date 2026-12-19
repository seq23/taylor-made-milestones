// Money and private-data checks. Every test here has a matching mutation in scripts/mutations.json
// (break the fix, this test goes red) and `npm run mutation-proof` re-runs that table.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, req, login, png, pdf, fileOf, buildOrder, payDeposit, outbox, text, loc, signedWebhook, disposeAll, ORIGIN, PASS } from './helper.mjs';
import { handle } from '../src/index.js';
import { retention } from '../src/jobs.js';
import { adminRoutes } from '../src/routes/admin.js';

after(() => disposeAll());
const WH = 'whsec_test_secret';
const stripeEnv = () => makeEnv({ STRIPE_SECRET_KEY: 'sk_test_fake', STRIPE_WEBHOOK_SECRET: WH });
const orderRow = (env, pub) => env.DB.prepare('SELECT * FROM orders WHERE public_id=?').bind(pub).first();

// Start a real-Stripe-mode deposit checkout with api.stripe.com mocked. Returns the payment row.
async function stripeDeposit(env, sessionId = 'cs_test_1') {
  const real = globalThis.fetch;
  globalThis.fetch = async (url) => {
    assert.equal(String(url), 'https://api.stripe.com/v1/checkout/sessions');
    return new Response(JSON.stringify({ id: sessionId, url: 'https://checkout.stripe.com/c/' + sessionId }), { status: 200 });
  };
  try {
    const o = await buildOrder(env);
    assert.equal(o.res.status, 303);
    const r = await req(env, 'POST', `/checkout/${o.pub}`, { form: { t: o.t, delivery: 'pickup', terms: '1', refund: '1', photos: '1' } });
    assert.equal(loc(r), 'https://checkout.stripe.com/c/' + sessionId, 'goes to Stripe, not the local TEST page');
    const order = await orderRow(env, o.pub);
    const pay = await env.DB.prepare("SELECT * FROM payments WHERE provider_session_id=?").bind(sessionId).first();
    return { o, order, pay };
  } finally { globalThis.fetch = real; }
}
const completed = (pay, order, over = {}) => ({ type: 'checkout.session.completed', data: { object: { id: pay.provider_session_id, payment_status: 'paid', amount_total: pay.amount_cents, payment_intent: 'pi_test', metadata: { order_id: String(order.id) }, ...over } } });

test('paid only by a verified webhook: bad signature, stale time, wrong amount, wrong order, unpaid status, unknown session all leave it unpaid', async () => {
  const env = await stripeEnv();
  const { o, order, pay } = await stripeDeposit(env);
  assert.equal(pay.provider, 'stripe');
  const unpaid = async (why) => assert.equal((await orderRow(env, o.pub)).deposit_paid_at, null, why);
  assert.equal((await signedWebhook(env, WH, completed(pay, order), { badSig: true })).status, 400); await unpaid('bad signature');
  assert.equal((await signedWebhook(env, 'a-different-secret', completed(pay, order))).status, 400); await unpaid('signed with another secret');
  assert.equal((await signedWebhook(env, WH, completed(pay, order), { t: Math.floor(Date.now() / 1000) - 3600 })).status, 400); await unpaid('replayed old signature');
  assert.equal((await signedWebhook(env, WH, completed(pay, order, { amount_total: 100 }))).status, 400); await unpaid('wrong amount');
  assert.equal((await signedWebhook(env, WH, completed(pay, order, { metadata: { order_id: '9999' } }))).status, 400); await unpaid('wrong order');
  assert.equal((await signedWebhook(env, WH, completed(pay, order, { payment_status: 'unpaid' }))).status, 200); await unpaid('not paid yet');
  assert.equal((await signedWebhook(env, WH, completed(pay, order, { id: 'cs_unknown' }))).status, 400); await unpaid('unknown session');
  // the browser cannot say "I paid": the success page and the local TEST route do nothing in Stripe mode
  assert.equal((await req(env, 'POST', `/test-checkout/${pay.provider_session_id}`, { form: { t: o.t, result: 'pay' } })).status, 404); await unpaid('TEST route in Stripe mode');
  assert.equal((await req(env, 'GET', `/order/${o.pub}?t=${o.t}&paid=1`)).status, 200); await unpaid('?paid=1 on the order page');
});

test('a verified webhook pays once; a replay does not pay or email twice; no webhook secret refuses everything', async () => {
  const env = await stripeEnv();
  const { o, order, pay } = await stripeDeposit(env);
  const first = await signedWebhook(env, WH, completed(pay, order)); assert.equal(first.status, 200);
  const row = await orderRow(env, o.pub); assert.ok(row.deposit_paid_at); assert.equal(row.stage, 'deposit_paid');
  const mails = (await outbox(env)).length;
  assert.equal((await signedWebhook(env, WH, completed(pay, order))).status, 200);
  assert.equal((await outbox(env)).length, mails, 'replay sends no second email');
  assert.equal((await env.DB.prepare("SELECT COUNT(*) n FROM payments WHERE order_id=? AND status='paid'").bind(order.id).first()).n, 1);
  const env2 = await makeEnv({ STRIPE_SECRET_KEY: 'sk_test_fake' }); // key but no webhook secret
  const x = await signedWebhook(env2, WH, completed(pay, order)); assert.equal(x.status, 400);
});

test('the TEST checkout exists only with no Stripe key AND localhost (or the explicit flag)', async () => {
  const env = await makeEnv();
  const o = await buildOrder(env);
  const r = await req(env, 'POST', `/checkout/${o.pub}`, { form: { t: o.t, delivery: 'pickup', terms: '1', refund: '1', photos: '1' } });
  const sid = loc(r).split('?')[0].split('/').pop();
  const at = (host, e = env) => handle(new Request(`https://${host}/test-checkout/${sid}`, { method: 'POST', headers: { origin: `https://${host}`, 'content-type': 'application/x-www-form-urlencoded' }, body: `t=${o.t}&result=pay` }), e, {});
  assert.equal((await at('shop.example.com')).status, 404, 'a real hostname cannot use the TEST page');
  assert.equal((await orderRow(env, o.pub)).deposit_paid_at, null);
  const withFlag = await makeEnv({ ALLOW_TEST_CHECKOUT: '1' });
  const o2 = await buildOrder(withFlag); const r2 = await req(withFlag, 'POST', `/checkout/${o2.pub}`, { form: { t: o2.t, delivery: 'pickup', terms: '1', refund: '1', photos: '1' } });
  assert.match(loc(r2), /^\/test-checkout\//, 'the explicit flag opens it on a preview host');
  const keyed = await makeEnv({ STRIPE_SECRET_KEY: 'sk_test_fake' });
  const sid3 = 'test_forged'; const o3 = await buildOrder(keyed);
  const ord3 = await orderRow(keyed, o3.pub);
  await keyed.DB.prepare("INSERT INTO payments(order_id,kind,amount_cents,status,provider,provider_session_id,created_at) VALUES(?,?,?,?,?,?,?)").bind(ord3.id, 'deposit', 100, 'pending', 'local-test', sid3, new Date().toISOString()).run();
  assert.equal((await req(keyed, 'POST', `/test-checkout/${sid3}`, { form: { t: o3.t, result: 'pay' } })).status, 404, 'with a Stripe key, even a planted TEST row cannot be paid');
  assert.equal((await orderRow(keyed, o3.pub)).deposit_paid_at, null);
});

test('no payment without the three boxes; stage "paid_in_full" cannot be set from admin', async () => {
  const env = await makeEnv();
  const o = await buildOrder(env);
  for (const missing of ['terms', 'refund', 'photos']) {
    const form = { t: o.t, delivery: 'pickup', terms: '1', refund: '1', photos: '1' }; delete form[missing];
    const r = await req(env, 'POST', `/checkout/${o.pub}`, { form });
    assert.equal(r.status, 400, `${missing} unchecked is refused`);
    assert.equal((await env.DB.prepare('SELECT COUNT(*) n FROM payments WHERE order_id=?').bind((await orderRow(env, o.pub)).id).first()).n, 0, 'no payment row started');
  }
  const cookie = await login(env);
  const id = (await orderRow(env, o.pub)).id;
  for (const stage of ['paid_in_full', 'approved', 'deposit_paid', 'bogus']) {
    const r = await req(env, 'POST', `/admin/orders/${id}/stage`, { cookie, form: { stage } });
    assert.ok(r.status >= 300, 'answered');
    assert.notEqual((await orderRow(env, o.pub)).stage, stage, `${stage} not settable`);
  }
});

test('the server decides price and rush: forged totals, deposit, rush flag and stage in the form are ignored', async () => {
  const env = await makeEnv();
  const forged = { total_cents: '1', deposit_cents: '1', subtotal_cents: '1', rush: '1', rush_fee_cents: '0', stage: 'approved', deposit_paid_at: '2020-01-01' };
  const a = await buildOrder(env, { needInDays: 40, extra: forged }); assert.equal(a.res.status, 303);
  const ra = await orderRow(env, a.pub);
  assert.ok(ra.total_cents > 1000, 'total comes from the price list'); assert.equal(ra.deposit_cents, Math.ceil(ra.total_cents / 2));
  assert.equal(ra.rush, 0); assert.equal(ra.rush_fee_cents, 0); assert.equal(ra.deposit_paid_at, null); assert.notEqual(ra.stage, 'approved');
  // a short lead time with rush OPEN costs the settings fee, whatever the form says
  const b = await buildOrder(env, { needInDays: 3, extra: forged }); assert.equal(b.res.status, 303);
  const rb = await orderRow(env, b.pub); assert.equal(rb.rush, 1); assert.equal(rb.rush_fee_cents, 2500);
  // rush CLOSED: the same short date is refused on the server
  await env.DB.prepare("INSERT INTO settings(key,value) VALUES('rush_open','0') ON CONFLICT(key) DO UPDATE SET value='0'").run();
  const c = await buildOrder(env, { needInDays: 3, extra: forged }); assert.equal(c.res.status, 400);
  const rc = await orderRow(env, c.pub); assert.equal(rc.rush, 0); assert.equal(rc.total_cents ?? 0, 0, 'no price is stored for a refused date');
});

test('uploads: fake image bytes, over 10 MB, the 21st file, the total cap, a PDF on the customer form and a wrong token are all refused', async () => {
  const env = await makeEnv();
  const d = await (await handle(new Request(ORIGIN + '/api/draft', { method: 'POST', headers: { origin: ORIGIN }, body: JSON.stringify({ item: 'memorial-blanket' }) }), env, {})).json();
  const up = async (file, over = {}) => { const fd = new FormData(); fd.set('draft', over.draft ?? d.draft); fd.set('token', over.token ?? d.token); fd.set('kind', 'photo'); fd.set('file', file); return handle(new Request(ORIGIN + '/api/upload', { method: 'POST', headers: { origin: ORIGIN }, body: fd }), env, {}); };
  const count = async () => (await env.DB.prepare('SELECT COUNT(*) n FROM files').first()).n;
  assert.equal((await up(fileOf(new TextEncoder().encode('<script>alert(1)</script>'), 'evil.png'))).status, 400);
  assert.equal((await up(fileOf(pdf(), 'doc.pdf', 'application/pdf'))).status, 400, 'a PDF is not a customer photo');
  assert.equal((await up(fileOf(png(), 'ok.png'), { token: 'wrong-token' })).status, 403, 'a wrong token is refused');
  assert.equal(await count(), 0, 'nothing stored by any refused upload');
  const big = new Uint8Array(10 * 1024 * 1024 + 1); big.set(png().slice(0, 64));
  assert.equal((await up(fileOf(big, 'big.png'))).status, 400); assert.equal(await count(), 0);
  const small = png(40, 40);
  for (let i = 0; i < 20; i++) assert.equal((await up(fileOf(small, `p${i}.png`))).status, 200, 'photo ' + (i + 1));
  const r21 = await up(fileOf(small, 'p21.png')); assert.equal(r21.status, 400); assert.equal(await count(), 20);
  // the byte total: lower the stored total by faking 59.9 MB already used, then add a normal photo
  const id = (await orderRow(env, d.draft)).id;
  await env.DB.prepare('DELETE FROM files WHERE order_id=?').bind(id).run();
  await env.DB.prepare("INSERT INTO files(order_id,kind,r2_key,filename,content_type,bytes,created_at) VALUES(?,?,?,?,?,?,?)").bind(id, 'photo', 'photo/x/fake.png', 'x.png', 'image/png', 60 * 1024 * 1024 - 10, new Date().toISOString()).run();
  assert.equal((await up(fileOf(png(), 'over.png'))).status, 400, 'total bytes cap holds');
});

test('admin: five bad passcodes lock the door even for the right one; forged and stale cookies are refused; every admin route needs the cookie', async () => {
  const env = await makeEnv();
  for (let i = 0; i < 5; i++) assert.equal((await req(env, 'POST', '/admin/login', { form: { pass: 'wrong-' + i } })).status, 401);
  const locked = await req(env, 'POST', '/admin/login', { form: { pass: PASS } });
  assert.equal(locked.status, 429); assert.equal(locked.headers.get('set-cookie'), null);
  // forged cookies
  const good = await login(await makeEnv());
  const parts = good.split('=')[1].split('.');
  for (const c of [`tmm_admin=${parts[0]}.${parts[1]}.deadbeef`, `tmm_admin=99999999999.x.y`, 'tmm_admin=', 'tmm_admin=1.2']) {
    assert.equal((await req(env, 'GET', '/admin', { cookie: c })).status, 303, c);
  }
  // every guarded route, with no cookie
  for (const [method, re] of adminRoutes) {
    const src = re.source;
    if (/login|logout|print-card/.test(src)) continue;
    const path = src.replace(/^\^/, '').replace(/\$$/, '').replace(/\\\//g, '/').replace(/\\\./g, '.').replace(/\(\\d\+\)/g, '1');
    const r = await req(env, method, path);
    assert.equal(r.status, 303, `${method} ${path} must redirect to login`); assert.equal(loc(r), '/admin/login');
  }
});

test('admin: a new passcode must be 10+ characters and ends every old session', async () => {
  const env = await makeEnv();
  const cookie = await login(env);
  const short = await req(env, 'POST', '/admin/settings/passcode', { cookie, form: { np: 'short' } });
  assert.notEqual(short.status, 303); assert.equal((await req(env, 'GET', '/admin', { cookie })).status, 200, 'still signed in after a refused change');
  const ok = await req(env, 'POST', '/admin/settings/passcode', { cookie, form: { np: 'a-brand-new-passcode' } }); assert.equal(ok.status, 303);
  assert.equal((await req(env, 'GET', '/admin', { cookie })).status, 303, 'the old cookie is dead');
  assert.equal((await req(env, 'POST', '/admin/login', { form: { pass: PASS } })).status, 401, 'the old passcode is dead');
  assert.equal((await req(env, 'POST', '/admin/login', { form: { pass: 'a-brand-new-passcode' } })).status, 303);
});

// ---- retention
async function putFile(env, orderId, { cardId = null, kind = 'photo' } = {}) {
  const key = `${kind}/${orderId}/${crypto.randomUUID()}.png`;
  await env.R2.put(key, png(8, 8));
  const r = await env.DB.prepare("INSERT INTO files(order_id,card_id,kind,r2_key,filename,content_type,bytes,created_at) VALUES(?,?,?,?,?,?,?,?)").bind(orderId, cardId, kind, key, 'x.png', 'image/png', 10, new Date().toISOString()).run();
  return { id: r.meta.last_row_id, key };
}
const ago = (days) => new Date(Date.now() - days * 86400000).toISOString();
const exists = async (env, key) => (await env.R2.get(key)) !== null;
async function newCard(env) {
  const nr = await req(env, 'POST', '/cards/new', { form: { o: 'birthday', email: 'casey@example.com', loved_one: 'Grandma Example', recipient: 'Mom', recipient_calls_them: 'Mama', they_call_recipient: 'Sweetpea', relationship: 'her mother', m1: 'She sang while she baked.', m2: 'She saved the last biscuit.', m3: 'She called every Sunday.', tone: 'warm', how_they_talked: 'gentle' } });
  const [, pub, cid, t] = loc(nr).match(/\/cards\/([\w-]+)\/(\d+)\/draft\?t=(.+)$/);
  return { pub, cid: Number(cid), t, orderId: (await orderRow(env, pub)).id };
}
async function settings(env) { return Object.fromEntries((await env.DB.prepare('SELECT key,value FROM settings').all()).results.map((r) => [r.key, r.value])); }

test('retention: a card mailed 90+ days ago loses its photo and words; 10 days ago is untouched', async () => {
  const env = await makeEnv();
  const old = await newCard(env), fresh = await newCard(env);
  const fOld = await putFile(env, old.orderId, { cardId: old.cid, kind: 'card_photo' }), fFresh = await putFile(env, fresh.orderId, { cardId: fresh.cid, kind: 'card_photo' });
  const set = (c, days) => env.DB.prepare("UPDATE cards SET status='mailed', mailed_at=?, turns_json='[{\"voice\":\"living\",\"text\":\"hi\"}]', approved_turns_json='[{\"voice\":\"living\",\"text\":\"hi\"}]', address_json='{\"a\":1}' WHERE id=?").bind(ago(days), c.cid).run();
  await set(old, 91); await set(fresh, 10);
  const out = await retention(env, await settings(env));
  assert.equal(out.card_text, 1);
  const co = await env.DB.prepare('SELECT * FROM cards WHERE id=?').bind(old.cid).first();
  assert.equal(co.turns_json, null); assert.equal(co.approved_turns_json, null); assert.equal(co.address_json, null); assert.ok(co.text_deleted_at);
  assert.equal(await exists(env, fOld.key), false, 'photo gone from storage');
  const cf = await env.DB.prepare('SELECT * FROM cards WHERE id=?').bind(fresh.cid).first();
  assert.ok(cf.turns_json && cf.address_json && !cf.text_deleted_at); assert.equal(await exists(env, fFresh.key), true);
});

test('retention: memorial files go a year after completion but the order row and approval log stay; money, proofs and unlisted objects are never touched', async () => {
  const env = await makeEnv();
  const done = await buildOrder(env), recent = await buildOrder(env), paid = await buildOrder(env), proofed = await buildOrder(env), stale = await buildOrder(env);
  const idOf = async (o) => (await orderRow(env, o.pub)).id;
  const [dId, rId, pId, prId, sId] = [await idOf(done), await idOf(recent), await idOf(paid), await idOf(proofed), await idOf(stale)];
  await env.DB.prepare("UPDATE orders SET kind='custom', stage='paid_in_full', completed_at=? WHERE id=?").bind(ago(366), dId).run();
  await env.DB.prepare("UPDATE orders SET kind='custom', stage='paid_in_full', completed_at=? WHERE id=?").bind(ago(100), rId).run();
  await env.DB.prepare("INSERT INTO approval_log(order_id,event,at) VALUES(?,?,?)").bind(dId, 'proof_approved', ago(400)).run();
  await env.DB.prepare("UPDATE orders SET created_at=?, stage='awaiting_deposit' WHERE id IN (?,?,?)").bind(ago(60), pId, prId, sId).run();
  await env.DB.prepare("INSERT INTO payments(order_id,kind,amount_cents,status,created_at) VALUES(?,?,?,?,?)").bind(pId, 'deposit', 5000, 'paid', ago(59)).run();
  await env.DB.prepare("INSERT INTO proofs(order_id,version,token_hash,view_token_hash,file_ids,status,sent_at) VALUES(?,?,?,?,?,?,?)").bind(prId, 1, 'h1', 'h2', '[]', 'sent', ago(59)).run();
  const keys = {}; for (const [n, id] of Object.entries({ done: dId, recent: rId, paid: pId, proofed: prId, stale: sId })) keys[n] = (await env.DB.prepare('SELECT r2_key FROM files WHERE order_id=?').bind(id).first()).r2_key;
  await env.R2.put('photo/unlisted/never-in-the-files-table.png', png(8, 8));
  const out = await retention(env, await settings(env));
  assert.equal(out.order_files, 1);
  assert.equal(await exists(env, keys.done), false, 'a completed order past a year loses its photo');
  assert.ok(await orderRow(env, done.pub), 'the order row stays'); assert.equal((await env.DB.prepare('SELECT COUNT(*) n FROM approval_log WHERE order_id=?').bind(dId).first()).n, 1, 'the approval log stays');
  assert.equal(await exists(env, keys.recent), true, '100 days is kept');
  assert.equal(await exists(env, keys.paid), true, 'an order with a paid payment is kept'); assert.ok(await orderRow(env, paid.pub));
  assert.equal(await exists(env, keys.proofed), true, 'an order with a proof is kept'); assert.ok(await orderRow(env, proofed.pub));
  assert.equal(await orderRow(env, stale.pub), null, 'an unpaid order past 30 days with no proof is deleted');
  assert.equal(await exists(env, keys.stale), false);
  assert.equal(await exists(env, 'photo/unlisted/never-in-the-files-table.png'), true, 'retention never lists the bucket');
});

test('retention: a stale draft is deleted, a one-day-old draft is not; an R2 failure keeps the row and the words for tomorrow', async () => {
  const env = await makeEnv();
  const oldDraft = await buildOrder(env), newDraft = await buildOrder(env);
  await env.DB.prepare("UPDATE orders SET stage='draft', created_at=? WHERE public_id=?").bind(ago(8), oldDraft.pub).run();
  await env.DB.prepare("UPDATE orders SET stage='draft', created_at=? WHERE public_id=?").bind(ago(1), newDraft.pub).run();
  const out = await retention(env, await settings(env));
  assert.equal(out.drafts, 1); assert.equal(await orderRow(env, oldDraft.pub), null); assert.ok(await orderRow(env, newDraft.pub));
  // R2 failure
  const c = await newCard(env); const f = await putFile(env, c.orderId, { cardId: c.cid, kind: 'card_photo' });
  await env.DB.prepare("UPDATE cards SET status='mailed', mailed_at=?, turns_json='[{\"voice\":\"living\",\"text\":\"keep me\"}]' WHERE id=?").bind(ago(120), c.cid).run();
  const realDelete = env.R2.delete.bind(env.R2); env.R2 = Object.assign(Object.create(env.R2), { delete: async () => { throw new Error('r2 down'); } });
  const bad = await retention(env, await settings(env));
  assert.equal(bad.failed >= 1, true); assert.equal(bad.card_text, 0, 'text is not reported deleted');
  const kept = await env.DB.prepare('SELECT * FROM cards WHERE id=?').bind(c.cid).first(); assert.ok(kept.turns_json && !kept.text_deleted_at, 'words kept so the next run finishes');
  assert.equal((await env.DB.prepare('SELECT deleted_at FROM files WHERE id=?').bind(f.id).first()).deleted_at, null);
  env.R2 = Object.getPrototypeOf(env.R2); void realDelete;
  assert.equal((await retention(env, await settings(env))).card_text, 1, 'the next night finishes it');
});

// ---- the five-draft cap
test('the 5-draft cap holds: a 6th is refused, 8 at once give exactly 5, and an AI failure does not use one', async () => {
  const env = await makeEnv();
  const c = await newCard(env);
  const gen = () => req(env, 'POST', `/cards/${c.pub}/${c.cid}/generate?t=${c.t}`, { form: {} });
  const count = async () => (await env.DB.prepare('SELECT draft_count n FROM cards WHERE id=?').bind(c.cid).first()).n;
  await Promise.all(Array.from({ length: 8 }, gen));
  assert.equal(await count(), 5, '8 at once give exactly 5');
  const sixth = await gen(); assert.match(await text(sixth), /used all 5/); assert.equal(await count(), 5);
  assert.equal(JSON.parse((await env.DB.prepare('SELECT drafts_json j FROM cards WHERE id=?').bind(c.cid).first()).j).length, 5);
  // AI down, key set: the count rolls back and no customer text goes anywhere but Anthropic's own API
  const env2 = await makeEnv({ ANTHROPIC_API_KEY: 'sk-ant-fake' });
  const c2 = await newCard(env2); const seen = [];
  const real = globalThis.fetch; globalThis.fetch = async (u) => { seen.push(String(u)); return new Response('boom', { status: 500 }); };
  try {
    const r = await req(env2, 'POST', `/cards/${c2.pub}/${c2.cid}/generate?t=${c2.t}`, { form: {} });
    assert.match(await text(r), /didn.t use one of your drafts/);
  } finally { globalThis.fetch = real; }
  assert.deepEqual(seen, ['https://api.anthropic.com/v1/messages']);
  assert.equal((await env2.DB.prepare('SELECT draft_count n FROM cards WHERE id=?').bind(c2.cid).first()).n, 0, 'a failed draft is not charged to the customer');
});

test('with no AI key on a real hostname the builder says it is unavailable; it never shows fake sample text as if it were a draft', async () => {
  const env = await makeEnv();
  const c = await newCard(env);
  const r = await handle(new Request(`https://shop.example.com/cards/${c.pub}/${c.cid}/generate?t=${c.t}`, { method: 'POST', headers: { origin: 'https://shop.example.com' }, body: '' }), env, {});
  assert.match(await text(r), /isn.t available right now/);
  assert.equal((await env.DB.prepare('SELECT draft_count n FROM cards WHERE id=?').bind(c.cid).first()).n, 0);
});

// ---- proofs
test('proof approval: two at once give one 303 and one 409; a superseded proof, a view-only link and another order\u2019s file are refused', async () => {
  const env = await makeEnv();
  const cookie = await login(env);
  const o = await buildOrder(env); const paid = await payDeposit(env, o); assert.ok(paid.paid);
  const id = (await orderRow(env, o.pub)).id;
  const send = async (name) => { const fd = new FormData(); fd.append('proof', fileOf(png(1200, 1200), name)); const r = await req(env, 'POST', `/admin/orders/${id}/proof`, { cookie, form: fd }); assert.equal(r.status, 200, await text(r)); const m = (await outbox(env)).filter((x) => x.kind === 'proof').pop(); return { token: m.body.match(/\/proof\/([\w-]+)/)[1], view: (m.body.match(/\/proof\/view\/([\w-]+)/) || [])[1] }; };
  const v1 = await send('v1.png'); const v2 = await send('v2.png');
  const ok = { c_names: '1', c_dates: '1', c_photos: '1', signed: 'Pat Example' };
  assert.equal((await req(env, 'POST', `/proof/${v1.token}/approve`, { form: ok })).status, 409, 'the old version cannot be approved');
  assert.equal((await env.DB.prepare("SELECT stage FROM orders WHERE id=?").bind(id).first()).stage, 'proof_sent');
  const [a, b] = await Promise.all([req(env, 'POST', `/proof/${v2.token}/approve`, { form: ok }), req(env, 'POST', `/proof/${v2.token}/approve`, { form: ok })]);
  assert.deepEqual([a.status, b.status].sort(), [303, 409]);
  assert.equal((await env.DB.prepare("SELECT COUNT(*) n FROM approval_log WHERE order_id=? AND event='proof_approved'").bind(id).first()).n, 1, 'one approval on the record');
  // the other order's proof file is not served through this proof
  const o2 = await buildOrder(env); await payDeposit(env, o2); const id2 = (await orderRow(env, o2.pub)).id;
  const fd = new FormData(); fd.append('proof', fileOf(png(1200, 1200), 'other.png')); await req(env, 'POST', `/admin/orders/${id2}/proof`, { cookie, form: fd });
  const otherFile = (await env.DB.prepare("SELECT id FROM files WHERE order_id=? AND kind='proof'").bind(id2).first()).id;
  assert.equal((await req(env, 'GET', `/proof/${v2.token}/file/${otherFile}`)).status, 404);
  // a view-only token is a different secret and cannot approve
  if (v2.view) assert.equal((await req(env, 'POST', `/proof/${v2.view}/approve`, { form: ok })).status, 404);
  assert.equal((await req(env, 'POST', `/proof/not-a-real-token/approve`, { form: ok })).status, 404);
});

test('card checkout needs the three attestations, the AI box, terms and refund; a card of someone else\u2019s token is not found', async () => {
  const env = await makeEnv();
  const c = await newCard(env);
  const finish = (over = {}) => req(env, 'POST', `/cards/${c.pub}/${c.cid}/finish?t=${c.t}`, { form: { sender_name: 'Casey Demo', back_line: '', a_name: 'Mom Example', a_line1: '1 Sample Street', a_city: 'Exampleville', a_state: 'TN', a_zip: '00000', attest_family: '1', attest_welcome: '1', attest_read: '1', ...over } });
  await req(env, 'POST', `/cards/${c.pub}/${c.cid}/generate?t=${c.t}`, { form: {} });
  for (const k of ['attest_family', 'attest_welcome', 'attest_read']) { const r = await finish({ [k]: '' }); assert.equal(r.status, 400, k); }
  assert.equal((await finish()).status, 303);
  for (const k of ['terms', 'refund', 'ai']) {
    const form = { t: c.t, terms: '1', refund: '1', ai: '1' }; delete form[k];
    const r = await req(env, 'POST', `/cards/${c.pub}/checkout`, { form }); assert.equal(r.status, 400, k + ' unchecked');
  }
  assert.equal((await req(env, 'GET', `/cards/${c.pub}/${c.cid}/draft?t=wrong`)).status, 404);
});
