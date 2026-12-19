// Pay-later (Klarna, Afterpay, Affirm) through Stripe Checkout. Each test has a mutation in scripts/mutations.json.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, req, buildOrder, signedWebhook, outbox, loc, disposeAll } from './helper.mjs';

after(() => disposeAll());
const WH = 'whsec_test_secret';
const stripeEnv = () => makeEnv({ STRIPE_SECRET_KEY: 'sk_test_fake', STRIPE_WEBHOOK_SECRET: WH });
const orderRow = (env, pub) => env.DB.prepare('SELECT * FROM orders WHERE public_id=?').bind(pub).first();
const payRow = (env, sid) => env.DB.prepare('SELECT * FROM payments WHERE provider_session_id=?').bind(sid).first();

// Real-Stripe-mode checkout with api.stripe.com mocked; the request body Stripe would receive is captured.
async function stripeOrder(env, sid = 'cs_test_bnpl') {
  const real = globalThis.fetch; const sent = [];
  globalThis.fetch = async (url, init) => { sent.push({ url: String(url), body: String(init?.body || '') }); return new Response(JSON.stringify({ id: sid, url: 'https://checkout.stripe.com/c/' + sid }), { status: 200 }); };
  try {
    const o = await buildOrder(env);
    const r = await req(env, 'POST', `/checkout/${o.pub}`, { form: { t: o.t, delivery: 'pickup', agree: '1' } });
    assert.equal(loc(r), 'https://checkout.stripe.com/c/' + sid);
    return { o, order: await orderRow(env, o.pub), pay: await payRow(env, sid), sent };
  } finally { globalThis.fetch = real; }
}
const ev = (type, pay, order, over = {}) => ({ type, data: { object: { id: pay.provider_session_id, payment_status: 'paid', amount_total: pay.amount_cents, payment_intent: 'pi_test', metadata: { order_id: String(order.id) }, ...over } } });

test('checkout names no payment_method_types, so Stripe picks methods (pay-later included) from her Dashboard', async () => {
  const { sent } = await stripeOrder(await stripeEnv());
  const call = sent.find((c) => c.url === 'https://api.stripe.com/v1/checkout/sessions');
  assert.ok(call, 'a Checkout Session was created');
  const p = new URLSearchParams(call.body);
  assert.equal(p.get('mode'), 'payment');
  assert.ok(![...p.keys()].some((k) => k.startsWith('payment_method_types')), 'payment_method_types must not be set');
});

test('an async pay-later success marks the order paid; a repeat does not pay twice', async () => {
  const env = await stripeEnv(); const { o, order, pay } = await stripeOrder(env);
  // the buyer left before the pay-later approval finished: completed says "unpaid", nothing is marked
  assert.equal((await signedWebhook(env, WH, ev('checkout.session.completed', pay, order, { payment_status: 'unpaid' }))).status, 200);
  assert.equal((await orderRow(env, o.pub)).paid_at, null);
  assert.equal((await signedWebhook(env, WH, ev('checkout.session.async_payment_succeeded', pay, order))).status, 200);
  assert.ok((await orderRow(env, o.pub)).paid_at, 'async_payment_succeeded pays it');
  const n = (await outbox(env)).length;
  assert.equal((await signedWebhook(env, WH, ev('checkout.session.async_payment_succeeded', pay, order))).status, 200);
  assert.equal((await outbox(env)).length, n, 'a repeated event sends no second set of emails');
});

test('completed with payment_status paid marks it paid', async () => {
  const env = await stripeEnv(); const { o, order, pay } = await stripeOrder(env);
  assert.equal((await signedWebhook(env, WH, ev('checkout.session.completed', pay, order))).status, 200);
  assert.ok((await orderRow(env, o.pub)).paid_at);
});

test('async_payment_failed leaves the order unpaid, marks the attempt failed, tells the buyer and the shop once', async () => {
  const env = await makeEnv({ STRIPE_SECRET_KEY: 'sk_test_fake', STRIPE_WEBHOOK_SECRET: WH, OWNER_EMAIL: 'owner@example.com' });
  const { o, order, pay } = await stripeOrder(env);
  assert.equal((await signedWebhook(env, WH, ev('checkout.session.async_payment_failed', pay, order, { payment_status: 'unpaid' }))).status, 200);
  assert.equal((await orderRow(env, o.pub)).paid_at, null, 'still unpaid');
  assert.equal((await payRow(env, pay.provider_session_id)).status, 'failed');
  const mail = (await outbox(env)).filter((m) => m.kind.startsWith('payment-failed'));
  assert.deepEqual(mail.map((m) => m.kind).sort(), ['payment-failed', 'payment-failed-owner']);
  assert.ok(!/same link/.test(mail[0].body + mail[1].body));
  await signedWebhook(env, WH, ev('checkout.session.async_payment_failed', pay, order, { payment_status: 'unpaid' }));
  assert.equal((await outbox(env)).filter((m) => m.kind.startsWith('payment-failed')).length, 2, 'idempotent: no repeat emails');
  // a late "paid" for a failed attempt is still checked against our own row, and the buyer can start again
  const again = await req(env, 'GET', `/checkout/${o.pub}?t=${o.t}`);
  assert.equal(again.status, 200, 'the order can be paid again');
});

test('a forged or mismatched async_payment_failed is refused and changes nothing', async () => {
  const env = await stripeEnv(); const { order, pay } = await stripeOrder(env);
  assert.equal((await signedWebhook(env, WH, ev('checkout.session.async_payment_failed', pay, order), { badSig: true })).status, 400);
  assert.equal((await signedWebhook(env, WH, ev('checkout.session.async_payment_failed', pay, order, { id: 'cs_unknown' }))).status, 400);
  assert.equal((await signedWebhook(env, WH, ev('checkout.session.async_payment_failed', pay, order, { metadata: { order_id: '9999' } }))).status, 400);
  assert.equal((await payRow(env, pay.provider_session_id)).status, 'pending');
  assert.equal((await outbox(env)).filter((m) => m.kind.startsWith('payment-failed')).length, 0);
});

test('a failed attempt cannot be flipped to paid by a later async_payment_failed after it was paid', async () => {
  const env = await stripeEnv(); const { o, order, pay } = await stripeOrder(env);
  await signedWebhook(env, WH, ev('checkout.session.completed', pay, order));
  await signedWebhook(env, WH, ev('checkout.session.async_payment_failed', pay, order));
  assert.ok((await orderRow(env, o.pub)).paid_at, 'a paid order stays paid');
  assert.equal((await payRow(env, pay.provider_session_id)).status, 'paid');
});
