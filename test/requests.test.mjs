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
