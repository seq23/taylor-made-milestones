import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, req, text, loc, outbox } from './helper.mjs';
import { handle } from '../src/index.js';

let env;
before(async () => { env = await makeEnv(); });
after(() => env.dispose());

async function draft(item) {
  const res = await handle(new Request('http://localhost/api/draft', { method: 'POST', headers: { origin: 'http://localhost' }, body: JSON.stringify(item ? { item } : {}) }), env, {});
  return res.json();
}
const soon = new Date(Date.now() + 40 * 864e5).toISOString().slice(0, 10);
const customForm = (d, extra = {}) => ({ need_by: soon, what: 'Tote bags', supply: 'we', words: 'Family reunion', qty: '12', occasion: 'party', name: 'Jordan Demo', email: 'jordan@example.com', ...extra });

test('a quote request emails the customer "we got your request" with no email key, and the page still works', async () => {
  assert.ok(!env.RESEND_API_KEY);
  const d = await draft('photo-magnets');
  const r = await req(env, 'POST', '/shop/photo-magnets', { form: { draft: d.draft, token: d.token, name: 'Jordan Demo', email: 'jordan@example.com', notes: 'Six tote bags with a family photo', need_by: '' } });
  assert.equal(r.status, 303);
  const mail = (await outbox(env)).find((m) => m.kind === 'request-received');
  assert.ok(mail, 'a request-received email is queued');
  assert.equal(mail.to_addr, 'jordan@example.com');
  assert.equal(mail.status, 'unsent', 'with no key it waits in the outbox');
  assert.match(mail.subject, /We got your request/);
  assert.match(mail.body, /Nothing has been charged/);
  assert.match(mail.body, new RegExp(`/order/${d.draft}\\?t=`));
  assert.doesNotMatch(mail.body, /within \d+ (hours|days)/i, 'no reply time we cannot keep');
});

test('a custom request emails the customer too, and a bad email address sends nothing', async () => {
  const bad = {};
  const rb = await req(env, 'POST', '/custom', { form: customForm(bad, { email: 'not-an-email' }) });
  assert.equal(rb.status, 400);
  assert.ok(!(await outbox(env)).some((m) => m.kind === 'request-received' && m.order_id && m.to_addr === 'not-an-email'));
  const d = {};
  const r = await req(env, 'POST', '/custom', { form: customForm(d) });
  assert.equal(r.status, 303, await text(r));
  const mails = (await outbox(env)).filter((m) => m.kind === 'request-received' && m.to_addr === 'jordan@example.com');
  assert.ok(mails.some((m) => /for Tote bags/.test(m.body)), 'names what was asked for');
});

test('a failing mail provider never turns the request into an error page', async () => {
  const e2 = await makeEnv({ RESEND_API_KEY: 'k', EMAIL_FROM: 'a@example.com' });
  const real = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error('network down'); };
  try {
    const r = await req(e2, 'POST', '/custom', { form: customForm({}) });
    assert.equal(r.status, 303);
    const m = (await outbox(e2)).find((x) => x.kind === 'request-received');
    assert.ok(m && m.status !== 'sent');
  } finally { globalThis.fetch = real; e2.dispose(); }
});

// Hostile review 19 Dec 2026: "no order lookup without the emailed token link".
import { buildOrder as bo2, payNow as pn2, outbox as ob2 } from './helper.mjs';
test('find my order: a match emails a fresh link to the order\'s own address that opens it; a miss says the same and sends nothing; the first link still works', async () => {
  const env = await makeEnv();
  const o = await bo2(env); await pn2(env, o);
  const pub = o.pub;
  assert.match(await text(await req(env, 'GET', '/order/find')), /Find my order/);
  const before = (await ob2(env)).length;
  const miss = await text(await req(env, 'POST', '/order/find', { form: { pub, email: 'someone@else.com' } }));
  assert.match(miss, /If that order number and email match/);
  assert.equal((await ob2(env)).length, before, 'a miss sends nothing');
  const hitRes = await text(await req(env, 'POST', '/order/find', { form: { pub: pub.toLowerCase(), email: 'PAT@example.com' } }));
  assert.match(hitRes, /If that order number and email match/);
  const mail = (await ob2(env)).find((m) => m.kind === 'order-link');
  assert.equal(mail.to_addr, 'pat@example.com');
  const link = mail.body.match(/\/order\/[A-Z0-9-]+\?t=[\w%-]+/)[0];
  assert.equal((await req(env, 'GET', link)).status, 200, 'the emailed link opens the order');
  assert.equal((await req(env, 'GET', `/order/${pub}?t=${o.t}`)).status, 200, 'the first link still works');
  assert.equal((await req(env, 'GET', `/order/${pub}?t=wrong`)).status, 404);
  for (let i = 0; i < 4; i++) await req(env, 'POST', '/order/find', { form: { pub, email: 'x@y.com' } });
  assert.equal((await req(env, 'POST', '/order/find', { form: { pub, email: 'pat@example.com' } })).status, 429, 'five tries an hour');
  await env.dispose();
});
