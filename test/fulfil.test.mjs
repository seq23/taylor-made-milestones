// Hostile review 19 Dec 2026: the shipping policy promises "We email you when it ships, with tracking", and the late-order
// promise says "refund in full". Both must be real code paths from the admin order page.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, req, text, login, buildOrder, payNow, outbox } from './helper.mjs';

let env, cookie;
before(async () => { env = await makeEnv(); cookie = await login(env); });
after(() => env.dispose());
const row = (pub) => env.DB.prepare('SELECT * FROM orders WHERE public_id=?').bind(pub).first();
async function paidOrder(stage = 'paid', delivery = 'pickup') {
  const o = await buildOrder(env);
  const { paid } = await payNow(env, o);
  assert.ok(paid, 'paid through the local TEST checkout');
  await env.DB.prepare('UPDATE orders SET stage=?, delivery=? WHERE public_id=?').bind(stage, delivery, o.pub).run();
  return { ...o, id: (await row(o.pub)).id };
}

test('mark shipped: tracking saved, stage Shipped, customer emailed the carrier link, status page shows it', async () => {
  const o = await paidOrder('ready', 'ship');
  const page = await text(await req(env, 'GET', `/admin/orders/${o.id}`, { cookie }));
  assert.match(page, /Mark shipped and email the tracking link/);
  const bad = await text(await req(env, 'POST', `/admin/orders/${o.id}/shipped`, { cookie, form: { carrier: 'usps', tracking: 'abc' } }));
  assert.match(bad, /doesn.t look right/);
  assert.equal((await row(o.pub)).stage, 'ready', 'a bad number changes nothing');
  await req(env, 'POST', `/admin/orders/${o.id}/shipped`, { cookie, form: { carrier: 'usps', tracking: '9400 1000 0000 0000 0000 00' } });
  const r = await row(o.pub);
  assert.equal(r.stage, 'shipped'); assert.equal(r.tracking_number, '9400100000000000000000'); assert.ok(r.shipped_at);
  const mail = (await outbox(env)).find((m) => m.kind === 'shipped' && m.order_id === o.id);
  assert.ok(mail, 'shipping email queued');
  assert.match(mail.body, /tools\.usps\.com\/go\/TrackConfirmAction\?tLabels=9400100000000000000000/);
  const cust = await text(await req(env, 'GET', `/order/${o.pub}?t=${o.t}`));
  assert.match(cust, /on its way by USPS/);
  const done = await req(env, 'POST', `/admin/orders/${o.id}/stage`, { cookie, form: { stage: 'completed' } });
  assert.equal(done.status, 303); assert.equal((await row(o.pub)).stage, 'completed', 'shipped can be marked done');
});

test('a pickup order cannot be marked shipped', async () => {
  const o = await paidOrder('ready', 'pickup');
  await req(env, 'POST', `/admin/orders/${o.id}/shipped`, { cookie, form: { carrier: 'usps', tracking: '9400100000000000000000' } });
  assert.equal((await row(o.pub)).stage, 'ready');
});

test('a paid order is cancelled only with a refund; the refund needs the confirm tick; customer is emailed', async () => {
  const o = await paidOrder('in_production');
  await req(env, 'POST', `/admin/orders/${o.id}/stage`, { cookie, form: { stage: 'cancelled' } });
  assert.equal((await row(o.pub)).stage, 'in_production', 'plain cancel refused on a paid order');
  await req(env, 'POST', `/admin/orders/${o.id}/refund`, { cookie, form: {} });
  assert.equal((await row(o.pub)).refunded_at, null, 'no tick, no refund');
  const ok = await text(await req(env, 'POST', `/admin/orders/${o.id}/refund`, { cookie, form: { confirm: '1' } }));
  assert.match(ok, /Refunded \$/);
  const r = await row(o.pub);
  assert.equal(r.stage, 'cancelled'); assert.equal(r.refunded_cents, r.total_cents);
  assert.ok((await outbox(env)).find((m) => m.kind === 'refund' && m.order_id === o.id));
  assert.match(await text(await req(env, 'GET', `/order/${o.pub}?t=${o.t}`)), /refunded to your card/);
  const twice = await text(await req(env, 'POST', `/admin/orders/${o.id}/refund`, { cookie, form: { confirm: '1' } }));
  assert.match(twice, /already refunded/);
});

test('Stripe refund: down leaves the order untouched; success sends an idempotent refund for the payment intent', async () => {
  const o = await paidOrder('paid');
  await env.DB.prepare("UPDATE payments SET provider='stripe', provider_payment_id='pi_test_1' WHERE order_id=?").bind(o.id).run();
  env.STRIPE_SECRET_KEY = 'sk_test_x';
  const real = globalThis.fetch; const sent = [];
  try {
    globalThis.fetch = async () => new Response(JSON.stringify({ error: { message: 'boom' } }), { status: 500 });
    const down = await text(await req(env, 'POST', `/admin/orders/${o.id}/refund`, { cookie, form: { confirm: '1' } }));
    assert.match(down, /Stripe did not refund it/);
    const r1 = await row(o.pub); assert.equal(r1.stage, 'paid'); assert.equal(r1.refunded_at, null);
    globalThis.fetch = async (url, init) => { sent.push({ url: String(url), headers: init.headers, body: String(init.body) }); return new Response(JSON.stringify({ id: 're_1' }), { status: 200 }); };
    await req(env, 'POST', `/admin/orders/${o.id}/refund`, { cookie, form: { confirm: '1' } });
    assert.equal(sent[0].url, 'https://api.stripe.com/v1/refunds');
    assert.match(sent[0].body, /payment_intent=pi_test_1/);
    assert.match(sent[0].headers['idempotency-key'], /^tmm-refund-\d+$/);
    assert.equal((await row(o.pub)).stage, 'cancelled');
    assert.equal((await env.DB.prepare('SELECT refund_id FROM payments WHERE order_id=? AND status=?').bind(o.id, 'paid').first()).refund_id, 're_1');
  } finally { globalThis.fetch = real; delete env.STRIPE_SECRET_KEY; }
});
