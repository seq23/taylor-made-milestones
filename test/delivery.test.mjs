// Local delivery and Tennessee sales tax. The server rebuilds every amount; the browser only sends addresses.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, req, text, loc, login, buildOrder, signedWebhook, disposeAll } from './helper.mjs';

after(() => disposeAll());
const orderRow = (env, pub) => env.DB.prepare('SELECT * FROM orders WHERE public_id=?').bind(pub).first();
const payRow = (env, id) => env.DB.prepare('SELECT * FROM payments WHERE order_id=? ORDER BY id DESC').bind(id).first();
const MEM = { addr_line1: '1 Example Street', addr_city: 'Memphis', addr_state: 'TN', addr_zip: '38103' };
const tax = (n, pct = 9.75) => Math.round(n * pct / 100);
async function post(env, o, form) { return req(env, 'POST', `/checkout/${o.pub}`, { form: { t: o.t, agree: '1', ...form } }); }
const local = (o, over = {}) => ({ delivery: 'local', ...MEM, service_date: o.need, service_time: '10:00', ...over });

test('local delivery adds the $15 setting and the tax, stores the address and service time, and charges exactly that', async () => {
  const env = await makeEnv(); const o = await buildOrder(env);
  const r = await post(env, o, local(o, { funeral_home_name: 'Example Funeral Home', total_cents: '1', tax_cents: '0', ship_cents: '0' }));
  assert.equal(r.status, 303, await text(r));
  const row = await orderRow(env, o.pub);
  const base = row.subtotal_cents + row.rush_fee_cents + 1500;
  assert.equal(row.ship_cents, 1500); assert.equal(row.tax_cents, tax(base)); assert.equal(row.total_cents, base + tax(base));
  assert.equal((await payRow(env, row.id)).amount_cents, row.total_cents, 'the payment row is the server total, never the posted one');
  const lj = JSON.parse(row.local_json);
  assert.deepEqual([lj.line1, lj.city, lj.zip, lj.service_date, lj.service_time], ['1 Example Street', 'Memphis', '38103', o.need, '10:00']);
  const cookie = await login(env);
  const d = await text(await req(env, 'GET', `/admin/orders/${row.id}`, { cookie }));
  assert.match(d, /1 Example Street, Memphis, TN 38103/); assert.match(d, /Tennessee sales tax/);
});

test('local delivery outside Memphis, with a missing address, date or time, or on a past date is refused with a kind message and charges nothing', async () => {
  const env = await makeEnv(); const o = await buildOrder(env);
  const far = await post(env, o, local(o, { addr_city: 'Nashville', addr_zip: '37203' }));
  assert.equal(far.status, 400); assert.match(await text(far), /only inside I-240 in Memphis[^<]*shipping or pickup/);
  assert.equal((await post(env, o, local(o, { addr_city: 'Memphis', addr_state: 'AR', addr_zip: '72301' }))).status, 400, 'a Memphis-named city in another state');
  assert.equal((await post(env, o, local(o, { addr_zip: '38501' }))).status, 400, 'right city name, wrong ZIP');
  assert.equal((await post(env, o, local(o, { addr_line1: '' }))).status, 400, 'no street');
  assert.equal((await post(env, o, local(o, { service_date: '' }))).status, 400, 'no date');
  assert.equal((await post(env, o, local(o, { service_date: '2020-01-01' }))).status, 400, 'past date');
  assert.equal((await post(env, o, local(o, { service_date: '2026-02-30' }))).status, 400, 'not a real date');
  assert.equal((await post(env, o, local(o, { service_time: '' }))).status, 400, 'no time');
  assert.equal((await post(env, o, local(o, { service_time: '25:99' }))).status, 400, 'not a time');
  const earlier = new Date(new Date(o.need + 'T12:00:00Z').getTime() - 86400000).toISOString().slice(0, 10);
  assert.equal((await post(env, o, local(o, { service_date: earlier }))).status, 400, 'before the needed-by date');
  const row = await orderRow(env, o.pub);
  assert.equal(row.delivery, null); assert.equal(row.local_json, null);
  assert.equal((await env.DB.prepare('SELECT COUNT(*) n FROM payments WHERE order_id=?').bind(row.id).first()).n, 0);
});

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

test('tax rate and delivery fee are Settings: change them and the charge, the checkout page and the shipping policy all follow', async () => {
  const env = await makeEnv();
  await env.DB.prepare("INSERT OR REPLACE INTO settings(key,value) VALUES('local_delivery_cents','2000'),('tn_tax_pct','8')").run();
  const o = await buildOrder(env);
  const page = await text(await req(env, 'GET', `/checkout/${o.pub}?t=${o.t}`));
  assert.match(page, /Local delivery inside I-240, including to a funeral home: \$20/); assert.match(page, /sales tax \(8%\)/);
  const r = await post(env, o, local(o)); assert.equal(r.status, 303);
  const row = await orderRow(env, o.pub); const base = row.subtotal_cents + row.rush_fee_cents + 2000;
  assert.equal(row.total_cents, base + tax(base, 8));
  const ship = await text(await req(env, 'GET', '/shipping'));
  assert.match(ship, /\$20 for local delivery/); assert.doesNotMatch(ship, /\$15 for local delivery/);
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
    const r = await post(env, o, local(o)); assert.equal(loc(r), 'https://checkout.stripe.com/c/cs_tax_1');
    row = await orderRow(env, o.pub); pay = await payRow(env, row.id);
  } finally { globalThis.fetch = real; }
  const item = Number(body.get('line_items[0][price_data][unit_amount]')), t = Number(body.get('line_items[1][price_data][unit_amount]'));
  assert.equal(body.get('line_items[1][price_data][product_data][name]'), 'Tennessee sales tax');
  assert.equal(t, row.tax_cents); assert.equal(item + t, pay.amount_cents); assert.equal(pay.amount_cents, row.total_cents);
  const ev = { type: 'checkout.session.completed', data: { object: { id: 'cs_tax_1', payment_status: 'paid', amount_total: item + t, payment_intent: 'pi_x', metadata: { order_id: String(row.id) } } } };
  assert.equal((await signedWebhook(env, WH, ev)).status, 200);
  assert.ok((await orderRow(env, o.pub)).paid_at, 'paid when Stripe reports the item plus tax');
});

test('pickup-only items can still be delivered locally, and shipping an item with no shipping price is refused', async () => {
  const env = await makeEnv(); const o = await buildOrder(env, { slug: 'photo-lighters' });
  assert.equal((await post(env, o, { delivery: 'ship', ...MEM })).status, 400);
  const r = await post(env, o, local(o)); assert.equal(r.status, 303, await text(r));
});
