// The pricing ruling (pricing.md): rush only when faster than the turnaround, flat shipping by size class, tiers, add-ons,
// the suggested-price calculator and the pay-later line. Dates are tested on the pure functions (the app's "today" is Central time).
import { fileURLToPath } from 'node:url';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { makeEnv, req, buildOrder, text, loc, disposeAll } from './helper.mjs';
import { needByCheck, rushFee, shipFee, priceLines, addonLines, totals } from '../src/lib/pricing.js';
import { suggestPrice, charm } from '../src/lib/quotecalc.js';
import { DEFAULT_SETTINGS as D, NUM_SETTINGS, parseNumSetting } from '../src/lib/config.js';
import { addDays } from '../src/lib/dates.js';

after(() => disposeAll());
const today = '2027-03-01';
const chk = (daysOut, over = {}) => needByCheck({ needBy: addDays(today, daysOut), today, leadDays: 10, rushOpen: true, rushMinDays: 2, ...over });

test('rush applies only when the date is faster than the item\u2019s own turnaround', () => {
  assert.equal(chk(10).rush, false, 'exactly the turnaround is a normal order');
  assert.equal(chk(30).rush, false);
  assert.deepEqual([chk(9).ok, chk(9).rush], [true, true], 'one day faster is rush');
  assert.deepEqual([chk(2).ok, chk(2).rush], [true, true], 'the rush floor');
  assert.equal(chk(1).ok, false, 'faster than rush_min_days is refused, never a free rush');
  assert.equal(chk(9, { rushOpen: false }).ok, false, 'rush closed: a fast date is refused');
  assert.equal(chk(10, { rushOpen: false }).ok, true);
  assert.equal(chk(5, { leadDays: 3 }).rush, false, 'a 3-day item needs no rush at 5 days out');
});

test('rush fee is 25 percent with a $10 minimum, and the under-48-hour tier is out of reach at the default floor', () => {
  const fee = (sub, days) => rushFee(D, sub, addDays(today, days), today);
  assert.equal(fee(2000, 5), 1000, '25% of $20 is $5, raised to the $10 minimum');
  assert.equal(fee(10000, 5), 2500);
  assert.equal(fee(4000, 5), 1000, 'exactly at the minimum');
  assert.equal(fee(4004, 5), 1001);
  assert.equal(fee(10000, 1), 5000, 'the hot tier exists in code');
  assert.equal(chk(1).ok, false, 'but a date that close is refused at rush_min_days=2');
});

test('through the real order route: a date inside the turnaround pays no rush, a faster one does', async () => {
  const env = await makeEnv();
  const slow = await buildOrder(env, { needInDays: 40 });
  const fast = await buildOrder(env, { needInDays: 4 });
  const row = (o) => env.DB.prepare('SELECT * FROM orders WHERE public_id=?').bind(o.pub).first();
  const a = await row(slow), b = await row(fast);
  assert.equal(a.rush_fee_cents, 0); assert.equal(a.total_cents, a.subtotal_cents);
  assert.ok(b.rush_fee_cents >= 1000, 'rush fee charged'); assert.equal(b.total_cents, b.subtotal_cents + b.rush_fee_cents);
});

test('shipping is ONE flat rate for every size class; tables and trays have no checkout price; a forged price is ignored', async () => {
  assert.deepEqual(['small', 'medium', 'large'].map((c) => shipFee(D, c)), [1500, 1500, 1500]);
  assert.deepEqual(['small', 'medium', 'large'].map((c) => shipFee({ ...D, ship_small_cents: '1800', ship_medium_cents: '5', ship_large_cents: '9' }, c)), [1800, 1800, 1800], 'one setting drives all three; the old medium and large keys are ignored');
  assert.equal(shipFee(D, null), null); assert.equal(shipFee(D, 'table'), null); assert.equal(shipFee(D, undefined), null);
  assert.equal(shipFee({ ...D, ship_small_cents: 'abc' }, 'small'), null, 'a broken setting is quote-only, never free');
  const env = await makeEnv();
  const o = await buildOrder(env, { needInDays: 40 });
  const before = await env.DB.prepare('SELECT o.subtotal_cents s, i.ship_class c FROM orders o JOIN items i ON i.id=o.item_id WHERE o.public_id=?').bind(o.pub).first();
  const r = await req(env, 'POST', `/checkout/${o.pub}`, { form: { t: o.t, delivery: 'ship', addr_line1: '1 Example Street', addr_city: 'Exampleville', addr_state: 'TN', addr_zip: '38103', ship_cents: '1', total_cents: '1', agree: '1' } });
  const pay = await env.DB.prepare('SELECT p.amount_cents a FROM payments p JOIN orders o ON o.id=p.order_id WHERE o.public_id=?').bind(o.pub).first();
  assert.equal(r.status, 303, await text(r));
  const base = before.s + shipFee(D, before.c);
  assert.equal(pay.a, base + Math.round(base * 9.75 / 100), 'charged the server-side subtotal plus the class fee plus Tennessee tax');
});

test('suggested price: 3 sample inputs match the formula, and the charm ladder rounds up', () => {
  // price = (cogs*qty + minutes*$20/60*qty + $0.30) / (1 - margin - 2.9%); margin 50% single, 40% bundle or 10+
  const a = suggestPrice(D, { cogsCents: 900, minutes: 20, qty: 1 });
  assert.deepEqual([a.laborCents, a.rawCents, a.suggestedCents, a.bulk], [667, 3391, 3500, false], 'the worked example: $9, 20 min, 1 = $35');
  const b = suggestPrice(D, { cogsCents: 500, minutes: 5, qty: 10 });
  assert.deepEqual([b.bulk, b.rawCents, b.suggestedCents], [true, 11729, 12500], "10 pieces: (5000 + 1667 labor + 30) / (1 - 40% - 2.9%) = 11729, up the ladder");
  const c = suggestPrice(D, { cogsCents: 5000, minutes: 60, qty: 1, bundle: true, designFeeCents: 1500 });
  assert.deepEqual([c.bulk, c.rawCents, c.suggestedCents], [true, 13812, 14500], 'a bundle plus the design fee, rounded up the ladder');
  assert.equal(suggestPrice(D, { cogsCents: 900, minutes: 20, qty: 0 }).ok, false);
  assert.equal(suggestPrice({ ...D, margin_single_pct: '97' }, { cogsCents: 900, minutes: 20, qty: 1 }).ok, false, 'no room in the margin: refused, not a nonsense price');
  assert.deepEqual([0, 1500, 1501, 1900, 9500, 9501, 10500, 19500, 19501, 21000, 21001].map(charm), [1500, 1500, 1900, 1900, 9500, 10500, 10500, 19500, 21000, 21000, 23500]);
});

test('tier totals are the posted tier price plus the size option per piece; an amount that is not a tier is refused', () => {
  const cfg = { lines: [{ key: 'tee', label: 'Tee', tiers: [{ qty: 1, cents: 6500 }, { qty: 2, cents: 12000 }], options: [{ id: 's', label: 'S', delta_cents: 0 }, { id: 'xl', label: 'XL', delta_cents: 500 }] }] };
  assert.equal(priceLines(cfg, { tee: { qty: '1', option: 's' } }).subtotal, 6500);
  assert.equal(priceLines(cfg, { tee: { qty: '2', option: 'xl' } }).subtotal, 13000);
  assert.equal(priceLines(cfg, { tee: { qty: '2', option: 'nope' } }).subtotal, 12000, 'an unknown option falls back to the first, never to a cheaper price');
  assert.equal(priceLines(cfg, { tee: { qty: '3' } }).ok, false);
  assert.equal(priceLines(cfg, { tee: { qty: '0' } }).ok, false);
  assert.equal(totals(13000, 2500, 1000).total, 16500);
});

test('add-ons: priced from the shop, quantity 0 to 10 only, inactive or non-add-on items refused', () => {
  const item = (o = {}) => ({ name: 'Single button', slug: 'single-button', active: 1, config: { addon: true, lines: [{ unit_cents: 500 }] }, ...o });
  assert.equal(addonLines([{ item: item(), qty: 3 }]).lines[0].line_cents, 1500);
  for (const qty of [-1, 11, 1.5]) assert.equal(addonLines([{ item: item(), qty }]).ok, false, String(qty));
  assert.equal(addonLines([{ item: item({ active: 0 }), qty: 1 }]).ok, false);
  assert.equal(addonLines([{ item: item({ config: { lines: [{ unit_cents: 1 }] } }), qty: 1 }]).ok, false);
  assert.deepEqual(addonLines([{ item: item(), qty: 0 }]), { ok: true, lines: [] });
});

test('the pay-later line shows on products of $50 or more and not below, following the setting', async () => {
  const env = await makeEnv();
  const items = (await env.DB.prepare("SELECT slug, config_json FROM items WHERE active=1 AND slug IN ('memorial-blanket','memorial-garden-flag')").all()).results;
  assert.equal(items.length, 2);
  const has = async () => ({ big: /Pay in 4/.test(await text(await req(env, 'GET', '/shop/memorial-blanket'))), small: /Pay in 4/.test(await text(await req(env, 'GET', '/shop/memorial-garden-flag'))) });
  assert.deepEqual(await has(), { big: true, small: false });
  await env.DB.prepare("INSERT OR REPLACE INTO settings(key,value) VALUES('bnpl_note_min_cents','1000')").run();
  assert.deepEqual(await has(), { big: true, small: true });
});

test('settings numbers: dollars become cents, out-of-range and junk are refused, dates must be real', () => {
  const spec = (key) => NUM_SETTINGS.find((n) => n.key === key);
  assert.deepEqual(parseNumSetting(spec('ship_small_cents'), '$12.50'), { value: '1250' });
  assert.ok(parseNumSetting(spec('ship_small_cents'), '201').error);
  assert.ok(parseNumSetting(spec('ship_small_cents'), '-1').error);
  assert.ok(parseNumSetting(spec('ship_small_cents'), 'abc').error);
  assert.ok(parseNumSetting(spec('ship_small_cents'), '').error);
  assert.deepEqual(parseNumSetting(spec('rush_pct'), '25%'), { value: '25' });
  assert.deepEqual(parseNumSetting(spec('orderby_christmas_heavy'), '12-01'), { value: '12-01' });
  assert.ok(parseNumSetting(spec('orderby_christmas_heavy'), '02-30').error);
  assert.ok(parseNumSetting(spec('orderby_christmas_heavy'), '12/01').error);
});

test('generated seed files are current: build-seed --check passes for the catalog and the policies', () => {
  const r = spawnSync('node', ['scripts/build-seed.mjs', '--check'], { encoding: 'utf8', cwd: fileURLToPath(new URL('..', import.meta.url)) });
  assert.equal(r.status, 0, r.stdout + r.stderr);
});
