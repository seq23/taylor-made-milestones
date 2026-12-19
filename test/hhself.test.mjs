// Heavenly Hello: "Write it myself" on step 1 (no memories, no AI) and the self-serve cancel within the window (hold first, then refund; never after Cardly).
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, req, text, loc } from './helper.mjs';
import { windowOpen } from '../src/lib/cardcancel.js';

let env; const realFetch = globalThis.fetch; let aiCalls = [];
before(async () => { env = await makeEnv(); });
after(() => { globalThis.fetch = realFetch; env.dispose(); });
beforeEach(async () => {
  aiCalls = [];
  globalThis.fetch = async (url, init) => { aiCalls.push(String(url)); throw new Error('network is down in this test'); };
  env.ANTHROPIC_API_KEY = 'sk-test'; env.STRIPE_SECRET_KEY = undefined;
  await env.DB.exec("DELETE FROM card_prints; DELETE FROM outbox; DELETE FROM rate_limits; DELETE FROM settings WHERE key='tok_card_cancel_minutes'");
});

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

// ---------- Write it myself ----------
test('write it myself: names only, no memories, no AI call, lands on the four empty lines', async () => {
  const r = await req(env, 'POST', '/cards/new', { form: { ...base, write_myself: '1' } });
  assert.equal(r.status, 303);
  const c = tok(r); assert.ok(c.write, 'goes to the write-it-yourself page');
  const row = await env.DB.prepare('SELECT memories_json FROM cards WHERE id=?').bind(c.cid).first();
  assert.deepEqual(JSON.parse(row.memories_json), []);
  const page = await text(await req(env, 'GET', `/cards/${c.pub}/${c.cid}/draft?t=${c.t}&write=1`));
  assert.equal((page.match(/<textarea/g) || []).length, 4);
  assert.doesNotMatch(page, /have us draft it from your memories/);
  assert.deepEqual(aiCalls, [], 'no network call of any kind');
});

test('the normal button still needs memories, and write it myself still needs both names and the email', async () => {
  const n0 = (await env.DB.prepare('SELECT COUNT(*) n FROM cards').first()).n;
  const normal = await req(env, 'POST', '/cards/new', { form: base });
  assert.equal(normal.status, 400); assert.match(await text(normal), /share a little more/);
  for (const bad of [{ loved_one: 'G' }, { recipient: '' }, { email: 'nope' }]) {
    const r = await req(env, 'POST', '/cards/new', { form: { ...base, write_myself: '1', ...bad } });
    assert.equal(r.status, 400, JSON.stringify(bad));
  }
  assert.equal((await env.DB.prepare('SELECT COUNT(*) n FROM cards').first()).n, n0, 'nothing was stored by a refused form');
});

test('the AI is never asked about a card that has no memories, even if someone posts to the draft button', async () => {
  const c = await paidless();
  const r = await req(env, 'POST', `/cards/${c.pub}/${c.cid}/generate?t=${c.t}`, { form: {} });
  assert.equal(r.status, 400); assert.match(await text(r), /no memories/);
  assert.deepEqual(aiCalls, []);
  assert.equal((await env.DB.prepare('SELECT draft_count FROM cards WHERE id=?').bind(c.cid).first()).draft_count, 0, 'no draft was used up');
  async function paidless() { return tok(await req(env, 'POST', '/cards/new', { form: { ...base, write_myself: '1' } })); }
});

test('the step-1 page offers the write-it-myself button', async () => {
  const page = await text(await req(env, 'GET', '/cards/new?o=birthday&d='));
  assert.match(page, /name="write_myself" value="1"/);
});

// ---------- Cancel ----------
test('windowOpen: 59 minutes is open, 60 and 61 are closed, a missing or broken date is closed', () => {
  const S = {}; const now = Date.parse('2026-12-01T12:00:00Z'), ago = (m) => new Date(now - m * 60000).toISOString();
  assert.equal(windowOpen(ago(59), S, now), true);
  assert.equal(windowOpen(ago(60), S, now), false);
  assert.equal(windowOpen(ago(61), S, now), false);
  assert.equal(windowOpen(null, S, now), false);
  assert.equal(windowOpen('garbage', S, now), false);
  assert.equal(windowOpen(ago(90), { tok_card_cancel_minutes: '120' }, now), true, 'the policy number is the window');
});

test('cancel at 59 minutes: card held, order refunded in full, customer and owner told, done page says so', async () => {
  const c = await paid({ ago: 59 });
  const before = await text(await req(env, 'GET', `/cards/${c.pub}/done?t=${c.t}`));
  assert.match(before, /Cancel this card/);
  const r = await cancel(c);
  assert.equal(r.status, 200); const page = await text(r);
  assert.match(page, /is cancelled and \$16\.46 is refunded/);
  const o = await order(c);
  assert.equal(o.stage, 'cancelled'); assert.equal(o.refunded_cents, 1646); assert.ok(o.refunded_at);
  assert.equal((await card(c)).status, 'cancelled'); assert.equal((await print(c)).status, 'cancelled');
  const mail = await env.DB.prepare("SELECT to_addr, subject FROM outbox WHERE kind='refund'").first().catch(() => null);
  assert.ok(mail || (await env.DB.prepare("SELECT 1 x FROM outbox WHERE kind='refund'").first()), 'the customer was emailed');
  const after = await text(await req(env, 'GET', `/cards/${c.pub}/done?t=${c.t}`));
  assert.doesNotMatch(after, /Cancel this card/); assert.doesNotMatch(after, /We print your card/);
});

test('cancel at 61 minutes is refused: no refund, the card stays paid and no button is offered', async () => {
  const c = await paid({ ago: 61 });
  assert.doesNotMatch(await text(await req(env, 'GET', `/cards/${c.pub}/done?t=${c.t}`)), /Cancel this card/);
  const r = await cancel(c);
  assert.equal(r.status, 400); assert.match(await text(r), /That time is over/);
  const o = await order(c); assert.equal(o.refunded_at, null); assert.equal(o.stage, 'paid');
  assert.equal((await card(c)).status, 'paid'); assert.equal(await print(c), null);
});

test('a card that has gone to Cardly can never be cancelled: placed, sending, claimed, held-for-a-possible-order and printed', async () => {
  for (const row of [{ status: 'placed', cardly_order_id: 'ord-1' }, { status: 'placing', place_started_at: '2026-12-01T00:00:00Z' }, { status: 'held', place_started_at: '2026-12-01T00:00:00Z' },
    { status: 'waiting', locked_until: new Date(Date.now() + 600000).toISOString() }, { status: 'waiting', place_started_at: '2026-12-01T00:00:00Z' }, { status: 'waiting', cardly_order_id: 'ord-2' }, { status: 'printed' }, { status: 'mailed' }]) {
    const c = await paid({ ago: 30, printRow: row });
    const r = await cancel(c);
    assert.equal(r.status, 400, JSON.stringify(row)); assert.match(await text(r), /no longer be cancelled/);
    const o = await order(c); assert.equal(o.refunded_at, null, JSON.stringify(row));
    assert.equal((await card(c)).status, 'paid', 'rolled back'); assert.equal((await print(c)).status, row.status, 'the print row is untouched');
  }
});

test('a card still waiting or needing art OK is held by the cancel and then cannot be queued or sent', async () => {
  for (const status of ['waiting', 'needs_art_ok', 'no_credit']) {
    const c = await paid({ ago: 10, printRow: { status } });
    assert.equal((await cancel(c)).status, 200);
    assert.equal((await print(c)).status, 'cancelled');
    const { adminAct, enqueueDue, queueNow } = await import('../src/lib/cardprint.js');
    for (const act of ['send', 'retry', 'hold']) await adminAct(env, {}, (await print(c)).id, act);
    assert.equal((await print(c)).status, 'cancelled', 'no admin button revives it');
    assert.equal(await queueNow(env, Number(c.cid)), false);
    await enqueueDue(env, { cardly_auto_from: '2020-01-01T00:00:00.000Z' });
    assert.equal((await print(c)).status, 'cancelled');
  }
});

test('the refund fails (Stripe unreachable): the card stays held and is not claimed refunded; the owner is told; a retry refunds once', async () => {
  const c = await paid({ ago: 20 });
  const o0 = await order(c);
  await env.DB.prepare("UPDATE payments SET provider='stripe', provider_payment_id='pi_test_1' WHERE order_id=?").bind(o0.id).run();
  env.STRIPE_SECRET_KEY = 'sk_test_x';
  const r = await cancel(c);
  assert.equal(r.status, 502); const page = await text(r);
  assert.match(page, /refund did not go through/); assert.doesNotMatch(page, /is refunded/);
  let o = await order(c); assert.equal(o.refunded_at, null); assert.notEqual(o.stage, 'cancelled');
  assert.equal((await card(c)).status, 'cancelled', 'the card is held, it will not print'); assert.equal((await print(c)).status, 'cancelled');
  assert.ok(await env.DB.prepare("SELECT 1 x FROM approval_log WHERE order_id=? AND event LIKE '%refund failed%'").bind(o0.id).first());
  assert.match(await text(await req(env, 'GET', `/cards/${c.pub}/done?t=${c.t}`)), /Try the refund again/);
  // Stripe comes back: one refund call, then a second press does not refund twice.
  let refunds = 0;
  globalThis.fetch = async (url) => { if (String(url).endsWith('/v1/refunds')) { refunds++; return new Response(JSON.stringify({ id: 're_1' }), { status: 200 }); } throw new Error('unexpected ' + url); };
  const r2 = await cancel(c); assert.equal(r2.status, 200); assert.match(await text(r2), /is refunded/);
  const r3 = await cancel(c); assert.match(await text(r3), /already cancelled and refunded/);
  assert.equal(refunds, 1);
  o = await order(c); assert.equal(o.refunded_cents, 1646); assert.equal(o.stage, 'cancelled');
});

test('a forged or missing token, a wrong order, and an unpaid order all get a 404 and change nothing', async () => {
  const c = await paid({ ago: 5 }); const other = await paid({ ago: 5 });
  for (const path of [`/cards/${c.pub}/cancel?t=forged`, `/cards/${c.pub}/cancel`, `/cards/${c.pub}/cancel?t=${other.t}`]) {
    assert.equal((await req(env, 'POST', path)).status, 404, path);
  }
  const unpaid = tok(await req(env, 'POST', '/cards/new', { form: { ...base, write_myself: '1' } }));
  assert.equal((await cancel(unpaid)).status, 404);
  assert.equal((await order(c)).refunded_at, null); assert.equal((await card(c)).status, 'paid');
});

test('a GET never cancels or refunds', async () => {
  const c = await paid({ ago: 5 });
  await req(env, 'GET', `/cards/${c.pub}/cancel?t=${c.t}`);
  assert.equal((await order(c)).refunded_at, null);
});

test('a two-card order is cancelled whole, with one refund; if one card cannot be held, none is cancelled', async () => {
  const c = await paid({ ago: 10 });
  const add = await req(env, 'POST', `/cards/${c.pub}/add?t=${c.t}`, { form: { ...base, write_myself: '1' } }).catch(() => null);
  // adding a card to a paid order is refused (the order is settled), so build the second card directly
  assert.equal(add.status, 404);
  const o = await order(c); const now = new Date().toISOString();
  await env.DB.prepare("INSERT INTO cards(order_id,position,occasion_name,loved_one,recipient,status,turns_json,approved_turns_json,approved_hash,approved_at,created_at) SELECT order_id,2,occasion_name,loved_one,recipient,'paid',turns_json,approved_turns_json,approved_hash,approved_at,created_at FROM cards WHERE id=?").bind(c.cid).run();
  const second = (await env.DB.prepare('SELECT id FROM cards WHERE order_id=? AND position=2').bind(o.id).first()).id;
  await env.DB.prepare("INSERT INTO card_prints(card_id,status,next_at,cardly_order_id,created_at,updated_at) VALUES(?,'placed',?,'ord-9',?,?)").bind(second, now, now, now).run();
  const r = await cancel(c);
  assert.equal(r.status, 400);
  assert.equal((await card(c)).status, 'paid', 'the first card is let go again'); assert.equal(await print(c), null, 'and its hold row removed');
  assert.equal((await order(c)).refunded_at, null);
  await env.DB.prepare("DELETE FROM card_prints WHERE card_id=?").bind(second).run();
  const r2 = await cancel(c); assert.equal(r2.status, 200);
  assert.equal((await env.DB.prepare("SELECT COUNT(*) n FROM cards WHERE order_id=? AND status='cancelled'").bind(o.id).first()).n, 2);
  assert.match(await text(r2), /is cancelled and \$16\.46 is refunded/);
});

test('the done page promise matches the button: the window comes from the policy number', async () => {
  await env.DB.prepare("INSERT OR REPLACE INTO settings(key,value) VALUES('tok_card_cancel_minutes','30')").run();
  const c = await paid({ ago: 31 });
  const page = await text(await req(env, 'GET', `/cards/${c.pub}/done?t=${c.t}`));
  assert.doesNotMatch(page, /Cancel this card/); assert.match(page, /30 minutes/);
});

test('the cancel button is rate-limited, so a script cannot hammer the refund path', async () => {
  const c = await paid({ ago: 70 });
  let last;
  for (let i = 0; i < 14; i++) last = await cancel(c);
  assert.equal(last.status, 429);
});

test('the admin Cards list shows a customer-cancelled card as cancelled, with no way to print or mail it', async () => {
  const { login } = await import('./helper.mjs');
  const c = await paid({ ago: 10 });
  await cancel(c);
  const cookie = await login(env);
  const page = await text(await req(env, 'GET', '/admin/cards', { cookie }));
  const row = page.split('class="qrow"').find((x) => x.includes(c.pub));
  assert.ok(row, 'the cancelled card is listed');
  assert.match(row, /Cancelled by the customer/);
  assert.doesNotMatch(row, /Send to Cardly|Send now|Mark hand-mailed|Retry/);
});

test('a card whose own status says it left the paid state is refused even when it has no print row', async () => {
  for (const status of ['printed', 'mailed']) {
    const c = await paid({ ago: 10 });
    await env.DB.prepare('UPDATE cards SET status=? WHERE id=?').bind(status, c.cid).run();
    const r = await cancel(c);
    assert.equal(r.status, 400, status); assert.match(await text(r), /already on its way/);
    assert.equal((await order(c)).refunded_at, null, status);
    assert.equal(await print(c), null, 'no hold row was left behind');
  }
});

test('when the refund fails the owner gets a NEEDS YOU email naming the order', async () => {
  await env.DB.prepare("INSERT OR REPLACE INTO settings(key,value) VALUES('owner_email','owner@example.com')").run();
  const c = await paid({ ago: 20 });
  const o0 = await order(c);
  await env.DB.prepare("UPDATE payments SET provider='stripe', provider_payment_id='pi_test_2' WHERE order_id=?").bind(o0.id).run();
  env.STRIPE_SECRET_KEY = 'sk_test_x';
  assert.equal((await cancel(c)).status, 502);
  const m = await env.DB.prepare("SELECT subject, body FROM outbox WHERE kind='cardcancel'").first();
  assert.ok(m, 'the owner was emailed'); assert.match(m.subject, /NEEDS YOU/); assert.ok(m.subject.includes(o0.public_id));
  await env.DB.prepare("DELETE FROM settings WHERE key='owner_email'").run();
});

test('holdOrder alone refuses a card whose status is not paid and leaves no hold row behind', async () => {
  const { holdOrder } = await import('../src/lib/cardcancel.js');
  const c = await paid({ ago: 10 });
  await env.DB.prepare("UPDATE cards SET status='printed' WHERE id=?").bind(c.cid).run();
  assert.equal(await holdOrder(env, [{ id: Number(c.cid), status: 'paid' }]), false);
  assert.equal(await print(c), null); assert.equal((await card(c)).status, 'printed');
});
