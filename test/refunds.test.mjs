// Refunds on Heavenly Hello card orders (items 4 and 5): the admin "Cancel and refund" button, the customer's "Try the refund again",
// a late cancel when the printer has stopped, and the rule that a refund can never be more than what was paid.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, req, login, text, loc } from './helper.mjs';
import { refundInFull } from '../src/lib/fulfil.js';

let env, cookie; const realFetch = globalThis.fetch; let stripeCalls = [];
before(async () => { env = await makeEnv(); cookie = await login(env); });
after(() => { globalThis.fetch = realFetch; env.dispose(); });
beforeEach(async () => {
  stripeCalls = [];
  globalThis.fetch = async (url) => { throw new Error('network is down in this test: ' + url); };
  env.ANTHROPIC_API_KEY = 'sk-test'; env.STRIPE_SECRET_KEY = undefined;
  await env.DB.exec("DELETE FROM card_prints; DELETE FROM outbox; DELETE FROM rate_limits");
});
// Stripe answers: ids refunded OK, or fails for payment ids in `failFor`.
const stripeUp = (failFor = []) => { globalThis.fetch = async (url, init) => {
  if (!String(url).endsWith('/v1/refunds')) throw new Error('unexpected ' + url);
  const body = String(init.body); const pi = (body.match(/payment_intent=([^&]+)/) || [])[1];
  stripeCalls.push({ pi, key: init.headers['Idempotency-Key'] || init.headers['idempotency-key'] });
  if (failFor.includes(pi)) return new Response(JSON.stringify({ error: { message: 'card_declined' } }), { status: 402 });
  return new Response(JSON.stringify({ id: 're_' + pi }), { status: 200 });
}; };

const base = { o: 'birthday', email: 'casey@example.com', loved_one: 'Grandma Example', recipient: 'Mom' };
const memories = { m1: 'She sang while she baked.', m2: 'She saved the last biscuit for me.', m3: 'She called every Sunday.' };
const lines = { turn_0: 'Hi Sweetpea, I miss you.', voice_0: 'loved_one', turn_1: 'I miss you more, Mama.', voice_1: 'living', turn_2: 'Save me a biscuit.', voice_2: 'loved_one', turn_3: 'Always, Sweetpea.', voice_3: 'living' };
const fin = { sender_name: 'Casey Demo', back_line: '', a_name: 'Mom Example', a_line1: '1 Example Street', a_city: 'Exampleville', a_state: 'TN', a_zip: '38104', attest_family: '1', attest_welcome: '1', attest_read: '1' };
const tok = (res) => { const m = loc(res).match(/\/cards\/([\w-]+)\/(\d+)\/draft\?t=([^&]+)(&write=1)?$/); assert.ok(m, loc(res)); return { pub: m[1], cid: m[2], t: m[3], write: !!m[4] }; };

// A card that has been written, paid (test checkout, so the refund path is the local one) and is `ago` minutes old. printRow seeds a print row.
async function paid({ ago = 5, printRow = null, own = true } = {}) {
  const r = await req(env, 'POST', '/cards/new', { form: own ? { ...base, write_myself: '1' } : { ...base, ...memories } });
  const c = tok(r);
  assert.equal((await req(env, 'POST', `/cards/${c.pub}/${c.cid}/save?t=${c.t}`, { form: lines })).status, 303);
  assert.equal((await req(env, 'POST', `/cards/${c.pub}/${c.cid}/finish?t=${c.t}`, { form: fin })).status, 303);
  const ck = await req(env, 'POST', `/cards/${c.pub}/checkout`, { form: { t: c.t, agree: '1', ai: '1' } });
  await req(env, 'POST', `/test-checkout/${loc(ck).split('?')[0].split('/').pop()}`, { form: { t: c.t, result: 'pay' } });
  const at = new Date(Date.now() - ago * 60000).toISOString();
  await env.DB.prepare('UPDATE orders SET paid_at=? WHERE public_id=?').bind(at, c.pub).run();
  await env.DB.prepare('UPDATE cards SET approved_at=? WHERE id=?').bind(at, c.cid).run();
  if (printRow) {
    const { status, ...rest } = printRow; const now = new Date().toISOString();
    await env.DB.prepare('INSERT INTO card_prints(card_id,status,next_at,locked_until,cardly_order_id,place_started_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)')
      .bind(c.cid, status, now, rest.locked_until ?? null, rest.cardly_order_id ?? null, rest.place_started_at ?? null, now, now).run();
  }
  return c;
}
const cancel = (c, t = c.t) => req(env, 'POST', `/cards/${c.pub}/cancel?t=${t}`);
const order = (c) => env.DB.prepare('SELECT * FROM orders WHERE public_id=?').bind(c.pub).first();
const card = (c) => env.DB.prepare('SELECT status FROM cards WHERE id=?').bind(c.cid).first();
const print = (c) => env.DB.prepare('SELECT * FROM card_prints WHERE card_id=?').bind(c.cid).first();
const adminRefund = (c, form = { confirm: '1' }, ck = cookie) => req(env, 'POST', `/admin/cards/${c.cid}/refund`, { form, cookie: ck });
const mails = () => env.DB.prepare("SELECT to_addr, subject FROM outbox WHERE kind='refund'").all().then((r) => r.results);
async function makeStripe(c, pays = 1) { // turn the order's test payment into real-looking Stripe payments (split into `pays` equal-ish parts)
  const o = await order(c); const p = await env.DB.prepare('SELECT * FROM payments WHERE order_id=?').bind(o.id).first();
  const each = Math.floor(p.amount_cents / pays); const ids = [];
  await env.DB.prepare("UPDATE payments SET provider='stripe', provider_payment_id=?, amount_cents=? WHERE id=?").bind('pi_a_' + o.id, pays === 1 ? p.amount_cents : each, p.id).run();
  ids.push(p.id);
  for (let i = 1; i < pays; i++) {
    const amt = i === pays - 1 ? p.amount_cents - each * (pays - 1) : each;
    const r = await env.DB.prepare("INSERT INTO payments(order_id,kind,amount_cents,status,provider,provider_payment_id,created_at) VALUES(?,?,?,'paid','stripe',?,?)").bind(o.id, p.kind, amt, 'pi_' + String.fromCharCode(97 + i) + '_' + o.id, new Date().toISOString()).run();
    ids.push(r.meta.last_row_id);
  }
  env.STRIPE_SECRET_KEY = 'sk_test_x'; return { o, ids };
}
const paidSum = (o) => env.DB.prepare("SELECT COALESCE(SUM(amount_cents),0) s FROM payments WHERE order_id=? AND status='paid'").bind(o.id).first().then((r) => r.s);

test('admin Cards shows a Cancel and refund button with a confirm box on a paid card, and none once it is refunded', async () => {
  const c = await paid({ ago: 300 });
  const page = await text(await req(env, 'GET', '/admin/cards', { cookie }));
  assert.match(page, new RegExp(`action="/admin/cards/${c.cid}/refund"`)); assert.match(page, /Cancel and refund/); assert.match(page, /name="confirm"/);
  assert.equal((await adminRefund(c)).status, 200);
  assert.doesNotMatch(await text(await req(env, 'GET', '/admin/cards', { cookie })), new RegExp(`/admin/cards/${c.cid}/refund`));
});

test('admin refund: without the confirm box, without signing in, and on an unknown card nothing is refunded', async () => {
  const c = await paid({ ago: 300 });
  const r = await adminRefund(c, {}); assert.equal(r.status, 400); assert.match(await text(r), /Tick the box/);
  const anon = await req(env, 'POST', `/admin/cards/${c.cid}/refund`, { form: { confirm: '1' } });
  assert.equal(anon.status, 303); assert.match(loc(anon), /login/);
  assert.equal((await adminRefund({ cid: 99999 })).status, 404);
  const o = await order(c); assert.equal(o.refunded_at, null); assert.equal(o.refunded_cents || 0, 0); assert.equal((await card(c)).status, 'paid');
});

test('admin refund: the whole order is refunded once, the card is cancelled, the buyer is emailed, and a second press says already refunded', async () => {
  const c = await paid({ ago: 300, printRow: { status: 'needs_art_ok' } });
  const r = await adminRefund(c); assert.equal(r.status, 200); assert.match(await text(r), /Cancelled and refunded \$16\.46/);
  const o = await order(c); assert.equal(o.stage, 'cancelled'); assert.equal(o.refunded_cents, 1646); assert.ok(o.refunded_at);
  assert.equal((await card(c)).status, 'cancelled'); assert.equal((await print(c)).status, 'cancelled');
  assert.equal((await mails()).length, 1);
  const again = await adminRefund(c); assert.equal(again.status, 400); assert.match(await text(again), /already refunded/);
  assert.equal((await order(c)).refunded_cents, 1646); assert.equal((await mails()).length, 1);
});

test('admin refund: a card Cardly already has is refused, nobody is refunded, and the page offers no button for it', async () => {
  const c = await paid({ ago: 300, printRow: { status: 'placed', cardly_order_id: 'ord-9' } });
  assert.doesNotMatch(await text(await req(env, 'GET', '/admin/cards', { cookie })), new RegExp(`/admin/cards/${c.cid}/refund`));
  const r = await adminRefund(c); assert.equal(r.status, 400); assert.match(await text(r), /already at Cardly/);
  const o = await order(c); assert.equal(o.refunded_at, null); assert.equal((await card(c)).status, 'paid'); assert.equal((await print(c)).status, 'placed');
});

test('admin refund when Stripe is down says not refunded, keeps the card held, then Try the refund again refunds exactly once', async () => {
  const c = await paid({ ago: 300 }); const { o } = await makeStripe(c);
  const r = await adminRefund(c); assert.equal(r.status, 502); const page = await text(r);
  assert.match(page, /Not refunded/); assert.doesNotMatch(page, /Cancelled and refunded/);
  assert.match(page, /Try the refund again/);
  const mid = await order(c); assert.equal(mid.refunded_at, null); assert.notEqual(mid.stage, 'cancelled');
  assert.equal((await card(c)).status, 'cancelled', 'held, it will not print'); assert.equal((await mails()).length, 0, 'no refund email before the money moved');
  stripeUp();
  assert.equal((await adminRefund(c)).status, 200); assert.equal((await adminRefund(c)).status, 400);
  assert.equal(stripeCalls.length, 1); assert.equal(stripeCalls[0].key, `tmm-refund-${(await env.DB.prepare('SELECT id FROM payments WHERE order_id=?').bind(o.id).first()).id}`);
  const done = await order(c); assert.equal(done.refunded_cents, await paidSum(done)); assert.equal(done.stage, 'cancelled');
});

test('Stripe says no (a declined refund) is also shown as not refunded, never as refunded', async () => {
  const c = await paid({ ago: 300 }); const { o } = await makeStripe(c); stripeUp(['pi_a_' + o.id]);
  const r = await adminRefund(c); assert.equal(r.status, 502); assert.doesNotMatch(await text(r), /Cancelled and refunded/);
  assert.equal((await order(c)).refunded_at, null);
});

test('a partial refund (two payments, the second fails) records only what went back; the retry refunds only the rest; the total equals what was paid', async () => {
  const c = await paid({ ago: 300 }); const { o, ids } = await makeStripe(c, 2); const paidTotal = await paidSum(o);
  stripeUp(['pi_b_' + o.id]);
  assert.equal((await adminRefund(c)).status, 502);
  let now = await order(c);
  const first = await env.DB.prepare('SELECT amount_cents FROM payments WHERE id=?').bind(ids[0]).first();
  assert.equal(now.refunded_cents, first.amount_cents); assert.ok(now.refunded_cents < paidTotal); assert.equal(now.refunded_at, null);
  assert.equal(stripeCalls.length, 2);
  stripeUp(); stripeCalls = [];
  assert.equal((await adminRefund(c)).status, 200);
  assert.equal(stripeCalls.length, 1, 'only the payment still unrefunded is sent'); assert.equal(stripeCalls[0].pi, 'pi_b_' + o.id);
  now = await order(c); assert.equal(now.refunded_cents, paidTotal); assert.ok(now.refunded_at);
});

test('a double press at the same moment, and refundInFull called again and again, can never refund more than was paid', async () => {
  const c = await paid({ ago: 300 }); const { o } = await makeStripe(c, 2); const paidTotal = await paidSum(o); stripeUp();
  const both = await Promise.all([adminRefund(c), adminRefund(c)]);
  assert.ok(both.some((r) => r.status === 200), both.map((r) => r.status).join());
  for (let i = 0; i < 3; i++) await refundInFull(env, await order(c)).catch(() => {});
  const done = await order(c); assert.equal(done.refunded_cents, paidTotal);
  assert.ok(stripeCalls.length <= 4); assert.equal((await env.DB.prepare('SELECT COUNT(*) n FROM payments WHERE order_id=? AND refund_id IS NOT NULL').bind(o.id).first()).n, 2);
});

test('the customer Try the refund again: a wrong token is 404 and refunds nothing; the right token refunds once', async () => {
  const c = await paid({ ago: 20 }); const { o } = await makeStripe(c);
  assert.equal((await cancel(c)).status, 502);
  assert.match(await text(await req(env, 'GET', `/cards/${c.pub}/done?t=${c.t}`)), /Try the refund again/);
  stripeUp();
  assert.equal((await cancel(c, 'not-the-token')).status, 404); assert.equal(stripeCalls.length, 0); assert.equal((await order(c)).refunded_at, null);
  assert.equal((await cancel(c)).status, 200); assert.equal(stripeCalls.length, 1);
  assert.equal((await order(c)).refunded_cents, await paidSum(o));
});

test('a late cancel (after the window) works only when the printer has stopped and Cardly has nothing', async () => {
  for (const status of ['needs_art_ok', 'no_credit', 'failed']) {
    const c = await paid({ ago: 300, printRow: { status } });
    assert.match(await text(await req(env, 'GET', `/cards/${c.pub}/done?t=${c.t}`)), /Cancel this card/, status);
    const r = await cancel(c); assert.equal(r.status, 200, status); assert.match(await text(r), /is refunded/);
    assert.equal((await order(c)).refunded_cents, 1646); assert.equal((await print(c)).status, 'cancelled');
  }
});

test('a late cancel is refused for a held, waiting, placed or claimed card, and for a failed card that was ever sent to Cardly', async () => {
  for (const row of [{ status: 'held' }, { status: 'waiting' }, { status: 'placed', cardly_order_id: 'o1' }, { status: 'failed', place_started_at: '2026-12-01T00:00:00Z' }, { status: 'failed', cardly_order_id: 'o2' }, { status: 'needs_art_ok', locked_until: new Date(Date.now() + 600000).toISOString() }]) {
    const c = await paid({ ago: 300, printRow: row });
    assert.doesNotMatch(await text(await req(env, 'GET', `/cards/${c.pub}/done?t=${c.t}`)), /Cancel this card/, JSON.stringify(row));
    const r = await cancel(c); assert.equal(r.status, 400, JSON.stringify(row));
    assert.equal((await order(c)).refunded_at, null, JSON.stringify(row)); assert.equal((await print(c)).status, row.status);
  }
});
