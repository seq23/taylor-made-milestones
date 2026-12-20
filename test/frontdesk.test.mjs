// Front desk (9b, 19 Dec 2026): + New request, the calendar, Remind me in the morning email, and quick texts that open on Brittny's own phone.
// Her words: "this should be like pnp repo where the customer number is preloaded and she can text them and it connects to her phone".
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, req, login, text, loc, outbox, disposeAll } from './helper.mjs';
import { smsHref, fullText, factsOf, QUICK_BY_ID, menuOrder } from '../src/lib/quicktexts.js';
import { dailyBrief } from '../src/jobs.js';
import { loadSettings, setSetting } from '../src/lib/db.js';
import { addDays, todayIn } from '../src/lib/dates.js';

after(disposeAll);
const soon = new Date(Date.now() + 20 * 864e5).toISOString().slice(0, 10);
const form = (o) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, String(v)); return f; };
const good = { source: 'instagram', name: 'Jordan Demo', phone: '1 (901) 555-0100', sms_ok: '1', email: '', what: '12 tote bags', need_by: soon, notes: 'Navy and gold', remind_on: '' };
async function setup() { const env = await makeEnv(); const cookie = await login(env); return { env, cookie }; }
const add = (env, cookie, o) => req(env, 'POST', '/admin/requests/new', { form: form(o), cookie });

test('quick texts: filled from the order, signed by Brittny, the number preloaded (a leading 1 dropped); no number, no link', () => {
  const o = { customer_name: 'Jordan Demo', item_name: '12 tote bags', need_by: '2027-01-08', public_id: 'TMM-ABC123', stage: 'quote_requested', total_cents: 0 };
  const body = fullText(QUICK_BY_ID.date, factsOf(o), { store_name: 'Taylor-Made Milestones' });
  assert.equal(body, 'Hi Jordan! Just checking: you need 12 tote bags by Jan 8. Does that still work?\n\u2014 Brittny at Taylor-Made Milestones');
  assert.equal(smsHref('1 (901) 555-0100', 'Hi there'), 'sms:9015550100?&body=Hi%20there');
  assert.equal(smsHref('555-0100', 'x'), '');
  assert.match(fullText(QUICK_BY_ID.pay, factsOf({ ...o, total_cents: 0 }), {}), /\$__ is still due/, 'an amount not on file is a blank to fill in, never made up');
  assert.deepEqual(menuOrder('ready').slice(0, 3).map((q) => q.id), ['ready', 'shipped', 'late'], 'the texts that fit the stage come first');
});

test('+ New request: refused in words without where it came from or a way to reach them; saved as a quote request with its source', async () => {
  const { env, cookie } = await setup();
  for (const [o, m] of [[{ ...good, source: '' }, /where the request came from/], [{ ...good, phone: '', email: '' }, /phone number or an email/], [{ ...good, phone: '555' }, /10 digits/], [{ ...good, need_by: '2020-01-01' }, /today or later/]]) {
    const r = await add(env, cookie, o); assert.equal(r.status, 400); assert.match(await text(r), m);
  }
  assert.equal((await env.DB.prepare("SELECT COUNT(*) n FROM orders WHERE source IS NOT NULL").first()).n, 0, 'a refused form saves nothing');
  const r = await add(env, cookie, good);
  assert.equal(r.status, 303);
  const o = await env.DB.prepare('SELECT * FROM orders WHERE source IS NOT NULL').first();
  assert.equal(o.stage, 'quote_requested'); assert.equal(o.kind, 'quote'); assert.equal(o.source, 'instagram'); assert.equal(o.sms_ok, 1); assert.equal(o.need_by, soon);
  assert.equal(loc(r), `/admin/orders/${o.id}?m=entered`);
  const page = await text(await req(env, 'GET', loc(r), { cookie }));
  assert.match(page, /Request added/); assert.match(page, /Came from<\/b> Instagram/);
  assert.match(page, /href="sms:9015550100\?&amp;body=Hi%20Jordan!%20Got%20your%20request%20for%2012%20tote%20bags/, 'Open in Messages, number and text filled in');
  assert.match(page, /js\/quicktexts\.js/);
  assert.match(await text(await req(env, 'GET', '/admin/orders', { cookie })), /\+ New request/);
  assert.equal((await req(env, 'POST', '/admin/requests/new', { form: form(good) })).status, 303, 'signed out: sent to sign in');
  assert.equal((await env.DB.prepare("SELECT COUNT(*) n FROM orders WHERE source IS NOT NULL").first()).n, 1);
});

test('quick texts: no consent shows a note; no phone shows no Text panel; tapping notes "Texted" on the order', async () => {
  const { env, cookie } = await setup();
  await add(env, cookie, { ...good, sms_ok: '' });
  const o = await env.DB.prepare('SELECT * FROM orders WHERE source IS NOT NULL').first();
  assert.match(await text(await req(env, 'GET', `/admin/orders/${o.id}`, { cookie })), /did not say texting is OK/);
  const r = await req(env, 'POST', `/admin/orders/${o.id}/texted`, { form: form({ q: 'photos' }), cookie });
  assert.equal(r.status, 204);
  const log = await env.DB.prepare("SELECT name FROM approval_log WHERE order_id=? AND event='texted'").bind(o.id).first();
  assert.equal(log.name, 'Send me your photos');
  await add(env, cookie, { ...good, name: 'Email Only', phone: '', email: 'e@example.com' });
  const e = await env.DB.prepare("SELECT id FROM orders WHERE customer_name='Email Only'").first();
  assert.doesNotMatch(await text(await req(env, 'GET', `/admin/orders/${e.id}`, { cookie })), /Open in Messages/);
});

test('Remind me: the morning email lists the order on its day, once; the calendar shows it on its need-by day', async () => {
  const { env, cookie } = await setup();
  await add(env, cookie, good);
  const o = await env.DB.prepare('SELECT * FROM orders WHERE source IS NOT NULL').first();
  assert.equal(loc(await req(env, 'POST', `/admin/orders/${o.id}/remind`, { form: form({ remind_on: '2020-01-01' }), cookie })), `/admin/orders/${o.id}?m=remind-bad`);
  const shopToday = todayIn();
  const reminderDay = addDays(shopToday, 1);
  const response = await req(env, 'POST', `/admin/orders/${o.id}/remind`, { form: form({ remind_on: reminderDay }), cookie });
  assert.equal(loc(response), `/admin/orders/${o.id}?m=remind-set`);
  await setSetting(env, 'owner_email', 'owner@example.com');
  await dailyBrief(env, await loadSettings(env), new Date(`${shopToday}T18:00:00Z`), { force: true });
  assert.doesNotMatch((await outbox(env)).filter((m) => m.kind === 'brief').at(-1).body, /Reminders for today/, 'does not remind early');
  const reminderTime = new Date(`${reminderDay}T18:00:00Z`);
  await dailyBrief(env, await loadSettings(env), reminderTime, { force: true });
  const mail = (await outbox(env)).filter((m) => m.kind === 'brief');
  assert.match(mail.at(-1).body, new RegExp(`Reminders for today:\\n- ${o.public_id} 12 tote bags for Jordan Demo`));
  await dailyBrief(env, await loadSettings(env), reminderTime, { force: true });
  assert.doesNotMatch((await outbox(env)).filter((m) => m.kind === 'brief').at(-1).body, /Reminders for today/, 'reminds once');
  const cal = await text(await req(env, 'GET', `/admin/calendar?m=${soon.slice(0, 7)}`, { cookie }));
  assert.match(cal, new RegExp(`href="/admin/orders/${o.id}">12 tote bags \u00b7 Jordan`));
});
