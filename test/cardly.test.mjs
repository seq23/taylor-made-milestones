// Heavenly Hello -> Cardly. Money rules: approved words only, omitAddress, one order per card, 402 holds, test mode never counts as placed.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeEnv, req, login, text, loc, outbox, png } from './helper.mjs';
import { runCardPrints, processOne, syncPlaced, adminAct, queueNow, lowBalanceCheck, recipientOf, backoff } from '../src/lib/cardprint.js';
import { loadSettings, setSetting } from '../src/lib/db.js';
import { createEngine } from '../src/lib/resvg-engine.js';
import { renderCard, flowLetter, CardTooLong, exifOrientation } from '../src/lib/cardrender.js';
import { orderBody, placeOrder } from '../src/lib/cardly.js';
import { sha256Hex } from '../src/lib/util.js';

const FD = new URL('../public/fonts/print/', import.meta.url);
const fonts = { serif: new Uint8Array(readFileSync(new URL('PlayfairDisplay.ttf', FD))), italic: new Uint8Array(readFileSync(new URL('PlayfairDisplay-Italic.ttf', FD))), script: new Uint8Array(readFileSync(new URL('GreatVibes-Regular.ttf', FD))) };
const fakePng = new Uint8Array([137, 80, 78, 71]);
const stubEngine = { async render() { return { png: fakePng, width: 2125, height: 2913 }; } };
const J = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });

let env, mock, n = 0;
const NOW = () => new Date().toISOString();
const later = (min) => new Date(Date.now() + min * 60000).toISOString();
function makeMock() {
  const m = { calls: [], place: () => J({ data: { order: { id: 'ord-' + (++m.n) }, balance: 9 } }), balance: () => J({ data: { balance: 9 } }), order: () => J({ data: { items: [{ timings: {} }] } }), n: 0 };
  m.fetch = async (url, init) => {
    const path = new URL(url).pathname.replace(/^\/v2/, ''); const body = init.body ? JSON.parse(init.body) : null;
    m.calls.push({ method: init.method, path, headers: init.headers, body });
    if (path === '/art') return J({ data: { id: 'art-1' } });
    if (path === '/orders/preview') return J({ data: { order: { creditCost: 1, delivery: [{ dispatch: '2026-12-21', estimatedMinArrival: '2026-12-24', estimatedMaxArrival: '2026-12-28' }] }, preview: { urls: { card: 'https://cardly.test/c.pdf', envelope: 'https://cardly.test/e.pdf' } } } });
    if (path === '/orders/place') return m.place(body);
    if (path === '/account/balance') return m.balance();
    if (path.startsWith('/orders/')) return m.order(path);
    return J({}, 404);
  };
  m.of = (p) => m.calls.filter((c) => c.path === p);
  return m;
}
const TURNS = [{ voice: 'loved_one', text: 'My dearest, I miss you.' }, { voice: 'living', text: 'I miss you too.' }];
const ADDR = { a_name: 'Jane Q Doe', a_line1: '1 Main St', a_line2: '', a_city: 'Memphis', a_state: 'TN', a_zip: '38103' };
async function seed({ turns = TURNS, addr = ADDR, minutesAgo = 120, status = 'paid', pay = true, hash } = {}) {
  const pub = 'TMM-T' + (++n), at = new Date(Date.now() - minutesAgo * 60000).toISOString(), tj = JSON.stringify(turns);
  const o = await env.DB.prepare("INSERT INTO orders(public_id,kind,stage,email,created_at,updated_at) VALUES(?,'card','paid','buyer@example.com',?,?)").bind(pub, at, at).run();
  const oid = o.meta.last_row_id;
  const c = await env.DB.prepare("INSERT INTO cards(order_id,position,occasion_name,recipient,loved_one,sender_name,back_line,turns_json,approved_turns_json,approved_hash,approved_at,address_json,status,created_at) VALUES(?,1,'Happy Birthday','Mom','Grandma','Sam','Always yours',?,?,?,?,?,?,?)")
    .bind(oid, tj, tj, hash ?? (await sha256Hex(tj)), at, JSON.stringify(addr), status, at).run();
  if (pay) await env.DB.prepare("INSERT INTO payments(order_id,kind,amount_cents,status,provider,created_at,paid_at) VALUES(?,'card',1000,'paid','test',?,?)").bind(oid, at, at).run();
  return { id: c.meta.last_row_id, oid, pub };
}
const prints = async () => (await env.DB.prepare('SELECT * FROM card_prints ORDER BY id').all()).results;
const printOf = (cardId) => env.DB.prepare('SELECT * FROM card_prints WHERE card_id=?').bind(cardId).first();
const S = () => loadSettings(env);
const cardsRow = (id) => env.DB.prepare('SELECT * FROM cards WHERE id=?').bind(id).first();

before(async () => { env = await makeEnv(); });
after(() => env.dispose());
beforeEach(async () => {
  mock = makeMock();
  env.CARDLY_API_KEY = 'live_key'; env.CARDLY_FETCH = mock.fetch; env.CARD_FONTS = fonts; env.CARD_ENGINE = stubEngine;
  await env.DB.exec("DELETE FROM card_prints; DELETE FROM payments; DELETE FROM cards; DELETE FROM orders; DELETE FROM outbox; DELETE FROM settings;");
  await setSetting(env, 'cardly_auto_send', '1'); await setSetting(env, 'cardly_art_check_first', '0'); await setSetting(env, 'cardly_auto_from', '2020-01-01T00:00:00.000Z');
});

test('auto-send OFF (the default) sends nothing and queues nothing; it still syncs', async () => {
  await env.DB.exec("DELETE FROM settings");
  assert.equal((await S()).cardly_auto_send, '0');
  const c = await seed();
  const r = await runCardPrints(env, later(5));
  assert.equal(r.auto, false);
  assert.equal(mock.of('/orders/place').length, 0); assert.equal((await prints()).length, 0); assert.equal((await cardsRow(c.id)).status, 'paid');
});
test('no Cardly key: the cron does nothing at all', async () => {
  delete env.CARDLY_API_KEY; const c = await seed(); await runCardPrints(env, later(5));
  assert.equal(mock.calls.length, 0); assert.equal((await prints()).length, 0); assert.ok(c);
});
test('a paid card is ordered once, with omitAddress, an Idempotency-Key and the PO number', async () => {
  const c = await seed(); await runCardPrints(env, later(5));
  const [pl] = mock.of('/orders/place');
  assert.ok(pl, 'placed');
  assert.equal(pl.body.lines[0].sender.omitAddress, true);
  assert.ok(pl.headers['Idempotency-Key'].startsWith('hh-card-TMM-T') && pl.headers['Idempotency-Key'] === pl.body.purchaseOrderNumber);
  assert.equal(pl.body.lines[0].recipient.firstName, 'Jane'); assert.equal(pl.body.lines[0].recipient.lastName, 'Q Doe'); assert.equal(pl.body.lines[0].recipient.postcode, '38103');
  const pv = mock.of('/orders/preview')[0]; assert.equal(pv.body.sender.omitAddress, true);
  const k = await printOf(c.id); assert.equal(k.status, 'placed'); assert.equal(k.cardly_order_id, 'ord-1'); assert.equal((await cardsRow(c.id)).status, 'printed');
});
test('the client refuses a body without omitAddress and an order without an Idempotency-Key', async () => {
  assert.equal(orderBody({ artId: 'a', recipient: {} }).lines[0].sender.omitAddress, true);
  await assert.rejects(placeOrder(env, { artId: 'a', recipient: {}, reference: 'r' }), /Idempotency/);
});
test('two cron runs at once place one order', async () => {
  await seed();
  await Promise.all([runCardPrints(env, later(5)), runCardPrints(env, later(5))]);
  assert.equal(mock.of('/orders/place').length, 1);
});
test('the 60-minute cancel window: nothing prints before it ends', async () => {
  const c = await seed({ minutesAgo: 10 });
  await runCardPrints(env, NOW()); assert.equal(mock.of('/orders/place').length, 0);
  assert.equal((await printOf(c.id)).status, 'waiting');
  await runCardPrints(env, later(55)); assert.equal(mock.of('/orders/place').length, 1);
});
test('cards paid before auto-send was switched on are left for hand mailing', async () => {
  const old = await seed({ minutesAgo: 60 * 24 * 3 }); await setSetting(env, 'cardly_auto_from', '');
  await runCardPrints(env, NOW());
  assert.equal((await S()).cardly_auto_from.length > 10, true);
  assert.equal(await printOf(old.id), null); assert.equal(mock.of('/orders/place').length, 0);
});
test('only the APPROVED words print: a later edit of the draft is ignored', async () => {
  const c = await seed();
  await env.DB.prepare("UPDATE cards SET turns_json=? WHERE id=?").bind(JSON.stringify([{ voice: 'loved_one', text: 'EDITED AFTER PAYING' }]), c.id).run();
  let seen = '';
  env.CARD_ENGINE = { async render(svg) { seen += svg; return { png: fakePng, width: 2125, height: 2913 }; } };
  await runCardPrints(env, later(5));
  assert.ok(seen.includes('I miss you'), 'approved text rendered'); assert.ok(!seen.includes('EDITED AFTER PAYING'));
});
test('approved words that no longer match their hash are never printed', async () => {
  const c = await seed({ hash: 'deadbeef' }); await runCardPrints(env, later(5));
  assert.equal(mock.of('/orders/place').length, 0); assert.equal(mock.of('/art').length, 0);
  const k = await printOf(c.id); assert.equal(k.status, 'failed'); assert.match(k.reason, /do not match/);
});
test('402 holds the card, emails the owner once a day, and it prints by itself when credit returns', async () => {
  await setSetting(env, 'owner_email', 'owner@example.com');
  const c = await seed();
  mock.place = () => J({ state: { messages: ['no credit'] } }, 402);
  await runCardPrints(env, later(5));
  let k = await printOf(c.id);
  assert.equal(k.status, 'no_credit'); assert.equal((await cardsRow(c.id)).status, 'paid'); assert.ok(k.art_id, 'art kept');
  const mails = (await outbox(env)).filter((m) => /Add Cardly credit/.test(m.subject)); assert.equal(mails.length, 1);
  assert.equal(mails[0].to_addr, 'owner@example.com');
  mock.balance = () => J({ data: { balance: 0 } });
  await runCardPrints(env, later(40)); await runCardPrints(env, later(80)); // still no credit: held, no spam, no order
  assert.equal((await printOf(c.id)).status, 'no_credit'); assert.equal((await outbox(env)).filter((m) => /Add Cardly credit/.test(m.subject)).length, 1);
  mock.place = () => J({ data: { order: { id: 'ord-late' }, balance: 5 } }); mock.balance = () => J({ data: { balance: 5 } });
  await runCardPrints(env, later(120));
  k = await printOf(c.id); assert.equal(k.status, 'placed'); assert.equal(k.cardly_order_id, 'ord-late');
});
test('an unreadable balance leaves held cards held (never approves)', async () => {
  const c = await seed(); mock.place = () => J({}, 402); await runCardPrints(env, later(5));
  mock.balance = () => { throw new Error('offline'); }; mock.place = () => J({ data: { order: { id: 'x' } } });
  await runCardPrints(env, later(60));
  assert.equal((await printOf(c.id)).status, 'no_credit'); assert.equal(mock.of('/orders/place').length, 1);
});
test('Cardly down, busy or 5xx: the card waits with a growing backoff and is not lost; the same Idempotency-Key is reused', async () => {
  const c = await seed();
  for (const mk of [() => J({}, 503), () => J({}, 429), () => { throw new Error('network'); }]) {
    mock.place = mk; await env.DB.prepare("UPDATE card_prints SET status='waiting', next_at=?, locked_until=NULL WHERE card_id=?").bind(NOW(), c.id).run().catch(() => {});
    await runCardPrints(env, later(10 + 5 * mock.calls.length % 7));
    const k = await printOf(c.id); assert.equal(k.status, 'waiting'); assert.ok(k.attempts >= 1);
  }
  assert.ok(backoff(2) > backoff(1) && backoff(99) <= 6 * 3600000);
  const keys = new Set(mock.of('/orders/place').map((x) => x.headers['Idempotency-Key'])); assert.equal(keys.size, 1);
  mock.place = () => J({ data: { order: { id: 'ok-1' }, balance: 9 } });
  await env.DB.prepare("UPDATE card_prints SET next_at=? WHERE card_id=?").bind(NOW(), c.id).run();
  await runCardPrints(env, later(60)); assert.equal((await printOf(c.id)).status, 'placed');
});
test('after 6 failed tries the card is marked needing you, with a reason and an owner email', async () => {
  await setSetting(env, 'owner_email', 'owner@example.com');
  const c = await seed(); mock.place = () => J({}, 503);
  for (let i = 0; i < 6; i++) { await env.DB.prepare("UPDATE card_prints SET next_at=?, locked_until=NULL WHERE card_id=?").bind(NOW(), c.id).run().catch(() => {}); await runCardPrints(env, later(10 + i)); }
  const k = await printOf(c.id); assert.equal(k.status, 'failed'); assert.match(k.reason, /check Cardly/);
  assert.ok((await outbox(env)).some((m) => /did not print/.test(m.subject)));
});
test('a test-mode answer is never recorded as placed', async () => {
  const c = await seed(); mock.place = () => J({ testMode: true, data: { order: { id: 'fake' } } });
  await runCardPrints(env, later(5));
  const k = await printOf(c.id); assert.notEqual(k.status, 'placed'); assert.equal(k.cardly_order_id, null); assert.equal((await cardsRow(c.id)).status, 'paid');
});
test('Cardly refusing the key holds cards and emails once; nothing is dropped', async () => {
  await setSetting(env, 'owner_email', 'owner@example.com');
  const c = await seed(); env.CARDLY_FETCH = async () => J({}, 401);
  await runCardPrints(env, later(5));
  assert.equal((await printOf(c.id)).status, 'held'); assert.ok((await outbox(env)).some((m) => /refused the key/.test(m.subject)));
});
test('a 422 from Cardly fails the card with the reason and does not retry', async () => {
  const c = await seed(); mock.place = () => J({ state: { messages: [{ message: 'bad address' }] } }, 422);
  await runCardPrints(env, later(5));
  const k = await printOf(c.id); assert.equal(k.status, 'failed'); assert.match(k.reason, /bad address/); assert.equal(mock.of('/orders/place').length, 1);
});
test('an incomplete address fails before anything is sent', async () => {
  const c = await seed({ addr: { ...ADDR, a_zip: '' } }); await runCardPrints(env, later(5));
  assert.equal(mock.calls.length, 0); const k = await printOf(c.id); assert.equal(k.status, 'failed'); assert.match(k.reason, /postcode/);
  assert.equal(recipientOf({ a_name: 'Cher' }).r.lastName, '');
});
test('a card with no paid payment is not queued or ordered', async () => {
  const c = await seed({ pay: false }); await runCardPrints(env, later(5));
  assert.equal(await printOf(c.id), null); assert.equal(mock.of('/orders/place').length, 0);
});
test('first-20 art gate: the card waits for "Art looks right", then prints', async () => {
  await setSetting(env, 'cardly_art_check_first', '20'); await setSetting(env, 'owner_email', 'owner@example.com');
  const c = await seed(); await runCardPrints(env, later(5));
  assert.equal((await printOf(c.id)).status, 'needs_art_ok'); assert.equal(mock.of('/orders/place').length, 0);
  assert.ok((await outbox(env)).some((m) => /Check the art/.test(m.subject)));
  await runCardPrints(env, later(30)); assert.equal(mock.of('/orders/place').length, 0, 'still waiting');
  await adminAct(env, await S(), (await printOf(c.id)).id, 'artok'); await runCardPrints(env, later(40));
  assert.equal((await printOf(c.id)).status, 'placed');
});
test('art gate counts only tapped cards: two taps lift it for the rest', async () => {
  await setSetting(env, 'cardly_art_check_first', '2');
  const a = await seed(), b = await seed();
  await runCardPrints(env, later(5));
  assert.deepEqual((await prints()).map((k) => k.status), ['needs_art_ok', 'needs_art_ok']);
  await adminAct(env, await S(), (await printOf(a.id)).id, 'artok'); await runCardPrints(env, later(10));
  assert.deepEqual([(await printOf(a.id)).status, (await printOf(b.id)).status], ['placed', 'needs_art_ok']);
  await adminAct(env, await S(), (await printOf(b.id)).id, 'artok'); const c = await seed(); await runCardPrints(env, later(15));
  assert.deepEqual([(await printOf(b.id)).status, (await printOf(c.id)).status], ['placed', 'placed']);
});
test('a card held by hand is never ordered; Retry puts it back; a hand-mailed card is never ordered', async () => {
  const a = await seed(), b = await seed();
  await queueNow(env, a.id); await queueNow(env, b.id);
  await adminAct(env, await S(), (await printOf(a.id)).id, 'hold'); await adminAct(env, await S(), (await printOf(b.id)).id, 'hand');
  await runCardPrints(env, later(5)); assert.equal(mock.of('/orders/place').length, 0);
  await adminAct(env, await S(), (await printOf(a.id)).id, 'retry'); await runCardPrints(env, later(10));
  assert.equal(mock.of('/orders/place').length, 1); assert.equal((await printOf(b.id)).status, 'hand_mailed');
});
test('a card already ordered cannot be hand-mailed from the page (no double mailing)', async () => {
  const c = await seed(); await runCardPrints(env, later(5));
  assert.equal(await adminAct(env, await S(), (await printOf(c.id)).id, 'hand'), false); assert.equal((await printOf(c.id)).status, 'placed');
});
test('a placing row stuck for 12 hours is held, never ordered again by itself', async () => {
  const c = await seed(); await queueNow(env, c.id);
  await env.DB.prepare("UPDATE card_prints SET place_started_at=? WHERE card_id=?").bind(new Date(Date.now() - 13 * 3600000).toISOString(), c.id).run();
  await runCardPrints(env, later(5));
  assert.equal((await printOf(c.id)).status, 'held'); assert.equal(mock.of('/orders/place').length, 0);
});
test('sync: lodged = printing, shipped = mailed + one customer email, even when run twice or forged', async () => {
  const c = await seed(); await runCardPrints(env, later(5));
  mock.order = () => J({ data: { items: [{ timings: { lodged: '2026-12-20T10:00:00Z' } }] } });
  await syncPlaced(env, await S()); assert.equal((await printOf(c.id)).status, 'printed');
  mock.order = async () => { await new Promise((r) => setTimeout(r, 20)); return J({ data: { items: [{ timings: { lodged: '2026-12-20T10:00:00Z', shipped: '2026-12-21T10:00:00Z' } }] } }); };
  await Promise.all([syncPlaced(env, await S()), syncPlaced(env, await S())]);
  assert.equal((await printOf(c.id)).status, 'mailed'); assert.equal((await cardsRow(c.id)).status, 'mailed');
  assert.equal((await outbox(env)).filter((m) => /in the mail/.test(m.subject)).length, 1);
});
test('webhook: always 200, ignores the body, triggers a re-check; a forged "shipped" changes nothing', async () => {
  const c = await seed(); await runCardPrints(env, later(5));
  const before = mock.of('/orders/ord-1').length;
  const res = await req(env, 'POST', '/webhooks/cardly', { form: { event: 'contact.order.sent', orderId: 'ord-1', shipped: '1' }, origin: 'https://evil.example' });
  assert.equal(res.status, 200);
  assert.equal(mock.of('/orders/ord-1').length, before + 1, 'asked Cardly instead of trusting the body');
  assert.equal((await printOf(c.id)).status, 'placed');
});
test('low balance: at 3 or fewer after a placed order, one email a day with the Top Up link', async () => {
  await setSetting(env, 'owner_email', 'owner@example.com');
  mock.place = () => J({ data: { order: { id: 'o1' }, balance: 3 } });
  await seed(); await seed(); await runCardPrints(env, later(5));
  const low = (await outbox(env)).filter((m) => /credit is low/.test(m.subject));
  assert.equal(low.length, 1); assert.match(low[0].subject, /3 cards left/); assert.match(low[0].body, /taylor-made-milestones\.cardly\.net\/manage\/credits\/purchase/);
  assert.equal(await lowBalanceCheck(env, await S(), 2, 1), false, 'not twice in a day');
});
test('low balance: 4 sends nothing; an unreadable balance sends nothing and does not throw', async () => {
  await setSetting(env, 'owner_email', 'owner@example.com');
  assert.equal(await lowBalanceCheck(env, await S(), 4, 1), false);
  mock.balance = () => { throw new Error('x'); }; assert.equal(await lowBalanceCheck(env, await S(), undefined, 1), false);
  assert.equal((await outbox(env)).length, 0);
  mock.balance = () => J({ data: { balance: 1 } }); assert.equal(await lowBalanceCheck(env, await S(), undefined, 1), true);
  assert.match((await outbox(env))[0].subject, /1 card left/);
});

// ---- the renderer
test('letter fitting: short letters use 15 pt, long ones shrink, impossible ones fail with CardTooLong (never truncated)', () => {
  assert.equal(flowLetter(fonts, [{ voice: 'loved_one', text: 'Hi.' }]).size, 5.29);
  const mid = flowLetter(fonts, [{ voice: 'loved_one', text: 'word '.repeat(330) }]); assert.ok(mid.size < 5.29);
  assert.throws(() => flowLetter(fonts, [{ voice: 'loved_one', text: 'word '.repeat(5000) }]), CardTooLong);
  const all = flowLetter(fonts, [{ voice: 'loved_one', text: 'alpha beta gamma '.repeat(60) }]);
  assert.equal([...all.left, ...all.right].filter((l) => l.text).map((l) => l.text).join(' '), 'alpha beta gamma '.repeat(60).trim());
});
test('a too-long letter fails the card with a reason and sends nothing', async () => {
  const c = await seed({ turns: [{ voice: 'loved_one', text: 'word '.repeat(6000) }] });
  env.CARD_ENGINE = undefined; env.CARD_ENGINE = stubEngine;
  await runCardPrints(env, later(5));
  const k = await printOf(c.id); assert.equal(k.status, 'failed'); assert.match(k.reason, /too long/); assert.equal(mock.of('/art').length, 0);
});
test('EXIF orientation is read from a JPEG', () => {
  const j = new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0, 0x22, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0, 0, 0]);
  assert.equal(exifOrientation(j), 6); assert.equal(exifOrientation(new Uint8Array([1, 2, 3])), 1);
});
test('the REAL resvg wasm engine draws four 2125 x 2913 pages with no return address anywhere', async () => {
  const wasm = readFileSync(new URL('../node_modules/@resvg/resvg-wasm/index_bg.wasm', import.meta.url));
  const svgs = [];
  const real = createEngine(wasm);
  const eng = { async render(svg, o) { svgs.push(svg); return real.render(svg, o); } };
  const pages = await renderCard({ CARD_FONTS: fonts, CARD_ENGINE: eng }, { card: { occasion_name: 'Happy Birthday', back_line: 'Always yours', sender_name: 'Sam', loved_one: 'Grandma' }, turns: TURNS, S: {} });
  for (const k of ['front', 'inside_left', 'inside_right', 'back']) { const p = pages[k]; assert.deepEqual([...p.slice(0, 4)], [137, 80, 78, 71]); assert.equal(new DataView(p.buffer, p.byteOffset).getUint32(16), 2125); assert.equal(new DataView(p.buffer, p.byteOffset).getUint32(20), 2913); }
  assert.ok(!/Main St|Memphis|\b38103\b/.test(svgs.join('')));
});
test('a failing render engine holds the card with a reason, never "placed"', async () => {
  const c = await seed(); env.CARD_ENGINE = { async render() { throw new Error('out of memory'); } };
  await runCardPrints(env, later(5));
  const k = await printOf(c.id); assert.equal(k.status, 'failed'); assert.match(k.reason, /could not be made/); assert.equal(mock.of('/orders/place').length, 0);
});

// ---- the Cards page
test('Cards page: balance, switch, Retry on held cards, previews; unreadable balance shows unknown; logged-out is refused', async () => {
  const cookie = await login(env);
  const held = await seed(), plain = await seed();
  await queueNow(env, held.id); await adminAct(env, await S(), (await printOf(held.id)).id, 'hold');
  let html = await text(await req(env, 'GET', '/admin/cards', { cookie }));
  assert.match(html, /Cardly balance: <b>9<\/b>/); assert.match(html, /Automatic printing is <b>ON<\/b>/);
  assert.match(html, new RegExp(`/admin/cards/${held.id}/cardly/retry`)); assert.match(html, /Send to Cardly/); assert.match(html, /cardly\/hand/);
  mock.balance = () => J({}, 500);
  assert.match(await text(await req(env, 'GET', '/admin/cards', { cookie })), /balance: unknown/);
  assert.equal((await req(env, 'GET', '/admin/cards')).status, 303);
  assert.equal((await req(env, 'POST', `/admin/cards/${held.id}/cardly/retry`)).status, 303);
  assert.equal((await printOf(held.id)).status, 'held', 'no cookie, no change');
  const r = await req(env, 'POST', `/admin/cards/${held.id}/cardly/retry`, { cookie }); assert.equal(loc(r), '/admin/cards');
  assert.equal((await printOf(held.id)).status, 'waiting');
  const png1 = await req(env, 'GET', `/admin/cards/${plain.id}/pages/front.png`, { cookie }); assert.equal(png1.headers.get('content-type'), 'image/png');
});
test('the switch: turning it on from the page stamps the start; off stops sending', async () => {
  const cookie = await login(env);
  await setSetting(env, 'cardly_auto_send', '0'); await setSetting(env, 'cardly_auto_from', '');
  await req(env, 'POST', '/admin/cards/auto', { cookie, form: { on: '1' } });
  const s = await S(); assert.equal(s.cardly_auto_send, '1'); assert.ok(s.cardly_auto_from);
  await req(env, 'POST', '/admin/cards/auto', { cookie, form: { on: '0' } }); assert.equal((await S()).cardly_auto_send, '0');
});
test('hand-marking a card from the old Mark mailed path also stops Cardly from ordering it', async () => {
  const cookie = await login(env);
  const c = await seed(); await queueNow(env, c.id);
  await req(env, 'POST', `/admin/cards/${c.id}/mailed`, { cookie });
  await runCardPrints(env, later(5)); assert.equal(mock.of('/orders/place').length, 0); assert.equal((await printOf(c.id)).status, 'hand_mailed');
});
test('the old "Mark mailed" button is refused for a card Cardly already has (no double mailing)', async () => {
  const cookie = await login(env);
  const c = await seed(); await runCardPrints(env, later(5));
  await req(env, 'POST', `/admin/cards/${c.id}/mailed`, { cookie });
  assert.equal((await cardsRow(c.id)).status, 'printed'); assert.equal((await printOf(c.id)).status, 'placed');
});
