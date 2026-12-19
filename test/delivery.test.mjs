// Tennessee sales tax and the pickup or shipping choice. The server rebuilds every amount; the browser only sends addresses.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, req, text, loc, login, buildOrder, signedWebhook, disposeAll } from './helper.mjs';

after(() => disposeAll());
const orderRow = (env, pub) => env.DB.prepare('SELECT * FROM orders WHERE public_id=?').bind(pub).first();
const payRow = (env, id) => env.DB.prepare('SELECT * FROM payments WHERE order_id=? ORDER BY id DESC').bind(id).first();
const MEM = { addr_line1: '1 Example Street', addr_city: 'Memphis', addr_state: 'TN', addr_zip: '38103' };
const tax = (n, pct = 9.75) => Math.round(n * pct / 100);
async function post(env, o, form) { return req(env, 'POST', `/checkout/${o.pub}`, { form: { t: o.t, agree: '1', ...form } }); }

test('tax: pickup and Tennessee shipping are taxed; shipping elsewhere is not; a made-up state with a Tennessee ZIP is still taxed', async () => {
  const env = await makeEnv();
  const run = async (form) => { const o = await buildOrder(env); const r = await post(env, o, form); assert.equal(r.status, 303, await text(r)); return orderRow(env, o.pub); };
  const pu = await run({ delivery: 'pickup' });
  assert.equal(pu.tax_cents, tax(pu.subtotal_cents + pu.rush_fee_cents)); assert.equal(pu.total_cents, pu.subtotal_cents + pu.rush_fee_cents + pu.tax_cents);
  const tn = await run({ delivery: 'ship', ...MEM });
  assert.equal(tn.tax_cents, tax(tn.subtotal_cents + tn.rush_fee_cents + tn.ship_cents), 'shipping is part of the taxed amount');
  const ca = await run({ delivery: 'ship', addr_line1: '1 Example Way', addr_city: 'Fresno', addr_state: 'CA', addr_zip: '93650' });
  assert.equal(ca.tax_cents, 0); assert.equal(ca.total_cents, ca.subtotal_cents + ca.rush_fee_cents + ca.ship_cents);
  const fake = await run({ delivery: 'ship', addr_line1: '1 Example Way', addr_city: 'Memphis', addr_state: 'ZZ', addr_zip: '38103' });
  assert.ok(fake.tax_cents > 0, 'a fake state does not dodge the tax when the ZIP is Tennessee');
  const full = await run({ delivery: 'ship', addr_line1: '1 Example Way', addr_city: 'Memphis', addr_state: 'Tennessee', addr_zip: '38103-1234' });
  assert.ok(full.tax_cents > 0, 'the state spelled out is Tennessee too');
});

test('the tax rate is a Setting: change it and the charge, the checkout page and the terms all follow', async () => {
  const env = await makeEnv();
  await env.DB.prepare("INSERT OR REPLACE INTO settings(key,value) VALUES('tn_tax_pct','8')").run();
  const o = await buildOrder(env);
  const page = await text(await req(env, 'GET', `/checkout/${o.pub}?t=${o.t}`)); assert.match(page, /sales tax \(8%\)/);
  const r = await post(env, o, { delivery: 'pickup' }); assert.equal(r.status, 303);
  const row = await orderRow(env, o.pub); const base = row.subtotal_cents + row.rush_fee_cents;
  assert.equal(row.total_cents, base + tax(base, 8));
  assert.match(await text(await req(env, 'GET', '/terms')), /8%/);
});

test('Stripe gets the item and the tax as two lines that add up to the payment row, and the webhook still matches that amount', async () => {
  const WH = 'whsec_test_secret';
  const env = await makeEnv({ STRIPE_SECRET_KEY: 'sk_test_fake', STRIPE_WEBHOOK_SECRET: WH });
  const real = globalThis.fetch; let body;
  globalThis.fetch = async (url, init) => { body = new URLSearchParams(String(init.body)); return new Response(JSON.stringify({ id: 'cs_tax_1', url: 'https://checkout.stripe.com/c/cs_tax_1' }), { status: 200 }); };
  let o, row, pay;
  try {
    o = await buildOrder(env);
    const r = await post(env, o, { delivery: 'pickup' }); assert.equal(loc(r), 'https://checkout.stripe.com/c/cs_tax_1');
    row = await orderRow(env, o.pub); pay = await payRow(env, row.id);
  } finally { globalThis.fetch = real; }
  const item = Number(body.get('line_items[0][price_data][unit_amount]')), t = Number(body.get('line_items[1][price_data][unit_amount]'));
  assert.equal(body.get('line_items[1][price_data][product_data][name]'), 'Tennessee sales tax');
  assert.equal(t, row.tax_cents); assert.equal(item + t, pay.amount_cents); assert.equal(pay.amount_cents, row.total_cents);
  const ev = { type: 'checkout.session.completed', data: { object: { id: 'cs_tax_1', payment_status: 'paid', amount_total: item + t, payment_intent: 'pi_x', metadata: { order_id: String(row.id) } } } };
  assert.equal((await signedWebhook(env, WH, ev)).status, 200);
  assert.ok((await orderRow(env, o.pub)).paid_at, 'paid when Stripe reports the item plus tax');
});

test('pickup-only items can only be picked up, and shipping an item with no shipping price is refused', async () => {
  const env = await makeEnv(); const o = await buildOrder(env, { slug: 'photo-lighters' });
  assert.equal((await post(env, o, { delivery: 'ship', ...MEM })).status, 400);
  const r = await post(env, o, { delivery: 'pickup' }); assert.equal(r.status, 303, await text(r));
});

// Her ruling 18 Dec 2026: fulfillment is shipping or free pickup. Delivery must never come back at checkout.
test('no delivery option or delivery fee at checkout, and the pickup spot is the one in Settings', async () => {
  const env = await makeEnv(); const o = await buildOrder(env);
  const page = await text(await req(env, 'GET', `/checkout/${o.pub}?t=${o.t}`));
  assert.doesNotMatch(page, /value="local"|value="delivery"|funeral_home|service_date|I-240|local delivery/i, 'no delivery radio or fields');
  assert.deepEqual([...page.matchAll(/name="delivery" value="(\w+)"/g)].map((m) => m[1]).sort(), ['pickup', 'ship']);
  assert.match(page, /Free pickup at a meeting spot \(not a store\): Walmart parking lot, 8400 US-64, Bartlett, TN 38133\. We text you a time when your order is ready\./);
  for (const delivery of ['local', 'delivery', 'funeral_home']) {
    const r = await post(env, o, { delivery, ...MEM, service_date: o.need, service_time: '10:00' });
    assert.equal(r.status, 400, `${delivery} is refused`);
  }
  const row = await orderRow(env, o.pub); assert.equal(row.delivery, null); assert.equal(row.ship_cents, 0);
  for (const path of ['/', '/shipping', '/terms', '/returns', '/privacy', '/shop/memorial-bundle', '/llms.txt']) {
    const body = await text(await req(env, 'GET', path));
    assert.doesNotMatch(body, /I-240|local delivery|deliver(ed)? locally|deliver locally|funeral home\./i, `${path} says nothing about local delivery`);
  }
  await env.DB.prepare("INSERT OR REPLACE INTO settings(key,value) VALUES('pickup_address','Free pickup: 1 Test Lot, Bartlett, TN. We text you a time.')").run();
  assert.match(await text(await req(env, 'GET', `/checkout/${o.pub}?t=${o.t}`)), /Free pickup at a meeting spot \(not a store\): 1 Test Lot, Bartlett, TN\. We text you a time\./);
  assert.match(await text(await req(env, 'GET', '/shipping')), /1 Test Lot/);
});

// Sequoia 19 Dec 2026: the Walmart lot "reads lik thats where she works". Whatever Brittny types in Settings, it reads as a meeting spot.
import { pickupLine as pl } from '../src/lib/delivery.js';
test('the pickup line always reads as a meeting spot, never a workplace, with or without her own "Free pickup:" prefix', () => {
  for (const v of ['Walmart parking lot, 8400 US-64, Bartlett, TN 38133', 'Free pickup: Walmart parking lot, 8400 US-64, Bartlett, TN 38133']) {
    const line = pl({ pickup_address: v });
    assert.match(line, /^Free pickup at a meeting spot \(not a store\): Walmart parking lot/);
    assert.ok(!/Free pickup:.*Free pickup/i.test(line), 'no doubled prefix');
  }
});

// Hostile review 19 Dec 2026: a date 3 days out passed with shipping, with no word that the mail takes days too.
test('checkout warns when a shipped order may land after the need-by date, and needs "ship it anyway" to go on; a far date is not warned', async () => {
  const env = await makeEnv();
  await env.DB.prepare("INSERT INTO settings(key,value) VALUES('ship_transit_days','20') ON CONFLICT(key) DO UPDATE SET value='20'").run();
  const ship = { delivery: 'ship', agree: '1', addr_line1: '1 Example Way', addr_city: 'Memphis', addr_state: 'TN', addr_zip: '38103' };
  const near = await buildOrder(env, { needInDays: 7 });
  const page = await text(await req(env, 'GET', `/checkout/${near.pub}?t=${near.t}`));
  assert.match(page, /may arrive after/);
  const refused = await req(env, 'POST', `/checkout/${near.pub}`, { form: { t: near.t, ...ship } });
  assert.equal(refused.status, 400); assert.match(await text(refused), /Ship it anyway/);
  const ok = await req(env, 'POST', `/checkout/${near.pub}`, { form: { t: near.t, ...ship, late_ok: '1' } });
  assert.equal(ok.status, 303, 'with the tick it goes on to pay');
  const pick = await buildOrder(env, { needInDays: 7 });
  assert.equal((await req(env, 'POST', `/checkout/${pick.pub}`, { form: { t: pick.t, delivery: 'pickup', agree: '1' } })).status, 303, 'pickup is never held');
  const far = await buildOrder(env, { needInDays: 60 });
  assert.doesNotMatch(await text(await req(env, 'GET', `/checkout/${far.pub}?t=${far.t}`)), /may arrive after/);
  assert.equal((await req(env, 'POST', `/checkout/${far.pub}`, { form: { t: far.t, ...ship } })).status, 303);
});

// Sequoia 19 Dec 2026: "some things have ask for a quote the first option". On a priced item, checkout is the one button; customizing is a small link.
test('a priced product page has one main button, Continue to checkout; customizing is a small link, not a button', async () => {
  const env = await makeEnv();
  const p = await text(await req(env, 'GET', '/shop/memorial-blanket'));
  assert.match(p, /<button class="btn" type="submit">Continue to checkout/);
  assert.doesNotMatch(p, /class="btn[^"]*" href="\/custom\?item=/, 'no button-styled customize link');
  assert.match(p, /Ask us to customize it<\/a>/);
});
