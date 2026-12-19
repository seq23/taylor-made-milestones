// /admin/ship: the postage comparison. Zones are checked against USPS's own zone tool (postcalc.usps.com GetZone, origin 38133, 20 Dec 2026);
// prices against USPS Notice 123 (effective 4 Oct 2026). The page never writes a price.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, req, login, text, loc } from './helper.mjs';
import { uspsGroundRetail, zoneFor, tableStale } from '../src/lib/usps.js';
import { RATES } from '../src/lib/usps-data/rates.js';

let env, cookie;
before(async () => { env = await makeEnv(); cookie = await login(env); });
after(() => env.dispose());
const small = { lbs: 1, l: 8, w: 6, h: 3, onDate: '2026-12-20' };
const get = async (qs) => text(await req(env, 'GET', '/admin/ship' + qs, { cookie }));

test('zones match the USPS zone tool for 14 ZIPs from the Bartlett area (381)', () => {
  const oracle = { '90210': 7, '99501': 8, '96813': 8, '10001': 5, '38018': 1, '60601': 4, '78701': 4, '00901': 8, '59101': 6, '96910': 8, '80202': 5, '98101': 8, '04101': 6, '33101': 5 };
  for (const [zip, z] of Object.entries(oracle)) assert.equal(uspsGroundRetail({ zip, ...small }).zone, z, zip);
});

test('a 5-digit exception: under 16 oz is zone 4, 16 oz and over uses the 3-digit chart', () => {
  assert.equal(zoneFor('381', '96250', 8), 4);
  assert.equal(zoneFor('381', '96250', 20), 8);
  assert.equal(zoneFor('381', '96950', 8), 8, 'all-service exception');
});

test('prices come from the notice: weight tiers round up, ounces under 16, whole pounds from 16', () => {
  const p = (o) => uspsGroundRetail({ zip: '38018', l: 6, w: 4, h: 2, onDate: '2026-12-20', ...o });
  assert.equal(p({ oz: 4 }).cents, 840); assert.equal(p({ oz: 4.1 }).cents, 840, 'up to 8 oz is the same row'); assert.equal(p({ oz: 8.5 }).cents, 1005);
  assert.equal(p({ oz: 15 }).cents, 1005); assert.equal(p({ lbs: 1 }).cents, 1005, 'exactly 1 lb');
  assert.equal(p({ lbs: 1, oz: 1 }).cents, 1130, '1 lb 1 oz bills as 2 lb');
  assert.equal(p({ lbs: 5 }).cents, 1375);
  assert.equal(uspsGroundRetail({ zip: '10001', lbs: 3, l: 6, w: 4, h: 2, onDate: '2026-12-20' }).cents, RATES.lbs[3][4]);
  assert.equal(uspsGroundRetail({ zip: '99501', lbs: 5, l: 6, w: 4, h: 2, onDate: '2026-12-20' }).cents, 2745);
});

test('every refusal is named and carries a sentence', () => {
  const r = (o) => uspsGroundRetail({ ...small, ...o });
  assert.equal(r({ zip: '1234' }).refused, 'BAD_ZIP'); assert.equal(r({ zip: '12a45' }).refused, 'BAD_ZIP'); assert.equal(r({ zip: '' }).refused, 'BAD_ZIP');
  assert.equal(r({ zip: '38018', lbs: 70, oz: 1 }).refused, 'OVER_70LB');
  assert.equal(r({ zip: '38018', l: 60, w: 30, h: 20 }).refused, 'OVER_SIZE', '60 + 2*(30+20) = 160');
  assert.equal(r({ zip: '38018', l: 0 }).refused, 'BAD_SIZE'); assert.equal(r({ zip: '38018', lbs: 0, oz: 0 }).refused, 'BAD_SIZE'); assert.equal(r({ zip: '38018', l: 'x' }).refused, 'BAD_SIZE');
  assert.equal(r({ zip: '00001' }).refused, 'NO_ZONE');
  for (const o of [{ zip: '1' }, { zip: '38018', lbs: 71 }, { zip: '38018', l: 60, w: 30, h: 20 }, { zip: '38018', l: 0 }, { zip: '00001' }]) assert.match(r(o).message, /\w{4,} \w+ \w+/, 'a sentence, not a code');
  assert.equal(r({ zip: '38018', lbs: 70 }).refused, undefined, '70 lb exactly is allowed');
  assert.equal(r({ zip: '38018', l: 50, w: 20, h: 20, lbs: 5 }).refused, undefined, '50 + 80 = 130 is the limit, allowed');
});

test('dimensional weight on a tray-size box: divisor 139, each side rounded up, over 1,728 cu in only', () => {
  const tray = uspsGroundRetail({ zip: '38018', lbs: 4, l: 20, w: 16, h: 12, onDate: '2026-12-20' }); // 3840 cu in / 139 = 27.6 -> 28 lb
  assert.equal(tray.dimApplied, true); assert.equal(tray.billedLb, 28);
  const rounded = uspsGroundRetail({ zip: '38018', lbs: 1, l: 12.2, w: 12, h: 12, onDate: '2026-12-20' }); // 13 x 12 x 12 = 1872 -> 13.5 -> 14 lb
  assert.equal(rounded.billedLb, 14);
  const exactly = uspsGroundRetail({ zip: '38018', lbs: 3, l: 12, w: 12, h: 12, onDate: '2026-12-20' }); // exactly 1,728 = not over
  assert.equal(exactly.dimApplied, false); assert.equal(exactly.billedLb, 3);
  const heavy = uspsGroundRetail({ zip: '38018', lbs: 30, l: 20, w: 16, h: 12, onDate: '2026-12-20' });
  assert.equal(heavy.dimApplied, false, 'actual weight wins when greater'); assert.equal(heavy.billedLb, 30);
  const huge = uspsGroundRetail({ zip: '38018', lbs: 2, l: 36, w: 20, h: 20, onDate: '2026-12-20' }); // 14,400 cu in -> 104 lb dim, but charged at 70 lb
  assert.equal(huge.billedLb, 70); assert.equal(huge.dimApplied, true); assert.equal(huge.oversized, true, '36 + 80 = 116 in');
});

test('oversized price and surcharges', () => {
  const o = uspsGroundRetail({ zip: '38018', lbs: 5, l: 48, w: 12, h: 12, onDate: '2026-12-20' }); // 48 + 48 = 96: not oversized
  assert.equal(o.oversized, false); assert.ok(o.extras.some((e) => e.cents === 1000), 'over 30 in adds $10');
  const big = uspsGroundRetail({ zip: '38018', lbs: 5, l: 40, w: 20, h: 10, onDate: '2026-12-20' }); // 40 + 60 = 100
  assert.equal(big.oversized, false);
  const ov = uspsGroundRetail({ zip: '38018', lbs: 5, l: 50, w: 20, h: 12, onDate: '2026-12-20' }); // 50 + 64 = 114
  assert.equal(ov.oversized, true); assert.equal(ov.cents, 11600 + 1000 + 2100);
  assert.equal(uspsGroundRetail({ zip: '38018', lbs: 5, l: 24, w: 6, h: 6, onDate: '2026-12-20' }).extras[0].cents, 450, '22 to 30 in adds $4.50');
  assert.equal(uspsGroundRetail({ zip: '38018', lbs: 5, l: 22, w: 6, h: 6, onDate: '2026-12-20' }).extras.length, 0, 'exactly 22 in adds nothing');
});

test('stale warning: past the next USPS change date or 7 months after the table, never blocks the answer', () => {
  assert.equal(tableStale('2026-12-20'), false); assert.equal(tableStale('2027-01-16'), false); assert.equal(tableStale('2027-01-17'), true);
  const r = uspsGroundRetail({ zip: '38018', ...small, onDate: '2027-02-01' });
  assert.equal(r.stale, true); assert.ok(r.cents > 0);
});

test('the page: anonymous goes to sign-in; signed in shows the answer, the flat-fee line, the source date and the label link', async () => {
  const a = await req(env, 'GET', '/admin/ship?zip=90210'); assert.equal(a.status, 303); assert.equal(loc(a), '/admin/login');
  const b = await req(env, 'POST', '/admin/ship/boxes', { form: { origin: '380' } }); assert.equal(b.status, 303); assert.equal(loc(b), '/admin/login');
  const h = await get('?zip=90210&box=0&l=8&w=6&h=3&lb=1&oz=0');
  assert.match(h, /\$12\.70 at the post office/); assert.match(h, /USPS zone 7/); assert.match(h, /Your flat \$15 covers it/);
  assert.match(h, /prices effective Sun, Oct 4, 2026|prices effective [A-Za-z]{3}, Oct 4, 2026/); assert.match(h, /Buy the label cheaper on Pirate Ship/);
  const s = await get('?zip=99501&box=0&l=8&w=6&h=3&lb=5&oz=0');
  assert.match(s, /Short by \$12\.45 against your flat \$15/);
  assert.doesNotMatch(h, /may be out of date/);
  const bad = await get('?zip=12&l=8&w=6&h=3&lb=1'); assert.match(bad, /I can.t price that/); assert.match(bad, /5 digits/);
  const empty = await get(''); assert.doesNotMatch(empty, /\$[\d.]+ at the post office/); assert.doesNotMatch(empty, /price that/);
});

test('boxes: saved with a log row, picked by number, validated all-or-nothing, and no price ever changes', async () => {
  const before = await env.DB.prepare("SELECT key,value FROM settings WHERE key LIKE '%cents%' OR key LIKE 'card_price%' ORDER BY key").all();
  const form = { b0n: 'Tray box', b0l: '20', b0w: '16', b0h: '12', b0lb: '4', b0oz: '0', b1n: 'Card mailer', b1l: '9', b1w: '6', b1h: '1', b1lb: '0', b1oz: '5', origin: '381' };
  const r = await req(env, 'POST', '/admin/ship/boxes', { cookie, form }); assert.equal(r.status, 303);
  const h = await get('?zip=38018&box=1');
  assert.match(h, /Tray box \(20 x 16 x 12 in/); assert.match(h, /billed as 28 lb|Billed as 28 lb/);
  assert.match(await get('?zip=38018&box=2'), /up to 8 oz/);
  assert.ok(await env.DB.prepare("SELECT 1 x FROM settings_log WHERE key='ship_boxes'").first());
  const bad = await req(env, 'POST', '/admin/ship/boxes', { cookie, form: { b0n: 'Half', b0l: '5', origin: '381' } }); assert.equal(bad.status, 400);
  const bad2 = await req(env, 'POST', '/admin/ship/boxes', { cookie, form: { ...form, origin: '999' } }); assert.equal(bad2.status, 400);
  const bad3 = await req(env, 'POST', '/admin/ship/boxes', { cookie, form: { b0n: 'Big', b0l: '90', b0w: '5', b0h: '5', b0lb: '1', origin: '381' } }); assert.equal(bad3.status, 400);
  assert.match(await get('?zip=38018&box=1'), /Tray box/, 'a refused save keeps the old boxes');
  const after = await env.DB.prepare("SELECT key,value FROM settings WHERE key LIKE '%cents%' OR key LIKE 'card_price%' ORDER BY key").all();
  assert.deepEqual(after.results, before.results, 'saving boxes and checking postage change no price');
  await get('?zip=90210&box=0&l=8&w=6&h=3&lb=1');
  const again = await env.DB.prepare("SELECT key,value FROM settings WHERE key LIKE '%cents%' OR key LIKE 'card_price%' ORDER BY key").all();
  assert.deepEqual(again.results, before.results, 'a postage check writes nothing');
});

test('no street address, phone or home ZIP is stored in the usps data or the page code', async () => {
  const fs = await import('node:fs');
  for (const f of ['src/lib/usps.js', 'src/routes/ship.js', 'scripts/usps-refresh.mjs']) assert.doesNotMatch(fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8'), /\b\d{3}[-. ]\d{3}[-. ]\d{4}\b/, f);
});
