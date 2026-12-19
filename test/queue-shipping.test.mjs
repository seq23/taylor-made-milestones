// 19 Dec 2026: ONE flat shipping rate. The words customers read must match the amount charged, on every page that talks about shipping.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, req, text, login, buildOrder, disposeAll } from './helper.mjs';
import { POLICY_UPGRADES } from '../src/lib/policies.js';
after(disposeAll);

const OLD_SHIPPING = `# Shipping and Pickup

*Effective {{effective_date}}*

### Pickup (free)
{{pickup_line}} Please pick up within {{pickup_hold_days}} days.

### Shipping rates
We ship to {{ship_countries}} only. Flat rates, charged at checkout:
- Small items (under 1 lb, like buttons, ribbons, pins, magnets): {{ship_small}}
- Medium items (1-3 lb, like shirts, tumblers, purses): {{ship_medium}}
- Large items (3-5 lb, like blankets, wrapping paper, small bundles): {{ship_large}}
- Tables, trays and table bundles: pickup, or shipping by quote.

Lighters are pickup only.
`;

test('flat shipping: /shipping, llms.txt and the checkout page all say one flat $15, and a real order is charged exactly $15', async () => {
  const env = await makeEnv();
  const ship = await text(await req(env, 'GET', '/shipping'));
  assert.match(ship, /one flat rate of \$15 per order/);
  assert.ok(!/Small items \(under|Medium items \(1-3|Large items \(3-5/.test(ship), 'no size tiers left on the shipping page');
  const llms = await text(await req(env, 'GET', '/llms.txt'));
  assert.match(llms, /one flat rate per order \(\$15 at checkout/); assert.ok(!/by size/.test(llms));
  const o = await buildOrder(env, { needInDays: 40 });
  const page = await text(await req(env, 'GET', `/checkout/${o.pub}?t=${o.t}`));
  assert.match(page, /adds \$15 flat/);
  const r = await req(env, 'POST', `/checkout/${o.pub}`, { form: { t: o.t, delivery: 'ship', addr_line1: '1 Example Street', addr_city: 'Exampleville', addr_state: 'CA', addr_zip: '93650', agree: '1' } });
  assert.equal(r.status, 303);
  assert.equal((await env.DB.prepare('SELECT ship_cents s FROM orders WHERE public_id=?').bind(o.pub).first()).s, 1500);
});

test('the shop settings show ONE shipping field, and the product screen offers no size tiers', async () => {
  const env = await makeEnv();
  const cookie = await login(env);
  const set = await text(await req(env, 'GET', '/admin/settings', { cookie }));
  assert.match(set, /Flat shipping, any item, per order/); assert.ok(!/Shipping, (small|medium|large) items/.test(set));
  const p = await text(await req(env, 'GET', '/admin/products/new', { cookie }));
  assert.ok(!/Medium \(flat rate\)|Large \(flat rate\)|Small \(flat rate\)/.test(p)); assert.match(p, /Ships at the flat shipping rate/);
});

test('a saved shipping page that still has the three tiers is upgraded to a NEW version once, history kept; an edited page is left alone', async () => {
  const env = await makeEnv();
  await req(env, 'GET', '/shipping'); // seeds the policies
  await env.DB.prepare("UPDATE policies SET body_md=? WHERE slug='shipping'").bind(OLD_SHIPPING).run();
  await env.DB.prepare("DELETE FROM settings WHERE key LIKE 'policy_upgrade_%'").run();
  const live = await text(await req(env, 'GET', '/shipping'));
  assert.match(live, /one flat rate of \$15 per order/); assert.ok(!/Medium items/.test(live));
  const row = await env.DB.prepare("SELECT version v, body_md b FROM policies WHERE slug='shipping'").first();
  assert.equal(row.v, 2); assert.ok(row.b.includes('Lighters are pickup only.'), 'the rest of her page is kept');
  const v = await env.DB.prepare("SELECT version, note, body_md b FROM policy_versions WHERE slug='shipping' ORDER BY version").all();
  assert.equal(v.results.length, 2); assert.equal(v.results[1].note, 'One flat shipping rate');
  await text(await req(env, 'GET', '/shipping')); await text(await req(env, 'GET', '/shipping'));
  assert.equal((await env.DB.prepare("SELECT version v FROM policies WHERE slug='shipping'").first()).v, 2, 'runs once');

  const env2 = await makeEnv();
  await req(env2, 'GET', '/shipping');
  const edited = OLD_SHIPPING.replace('Small items', 'Tiny items');
  await env2.DB.prepare("UPDATE policies SET body_md=? WHERE slug='shipping'").bind(edited).run();
  await env2.DB.prepare("DELETE FROM settings WHERE key LIKE 'policy_upgrade_%'").run();
  await text(await req(env2, 'GET', '/shipping'));
  const r2 = await env2.DB.prepare("SELECT version v, body_md b FROM policies WHERE slug='shipping'").first();
  assert.equal(r2.v, 1); assert.equal(r2.b, edited, 'her own edit is never overwritten');
  assert.match((await env2.DB.prepare("SELECT value FROM settings WHERE key='policy_upgrade_ship_flat_2026_12_19'").first()).value, /skipped/);
  assert.ok(POLICY_UPGRADES.length >= 1);
});
