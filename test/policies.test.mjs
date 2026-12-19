// Policies: stored in D1, tokens filled from Settings, edits versioned, restore, one "I agree" box logging the version,
// approval log kept N years, lighters never ship. Real routes against in-memory D1.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, req, login, text, loc, buildOrder, disposeAll } from './helper.mjs';
import { retention } from '../src/jobs.js';
import { loadSettings } from '../src/lib/db.js';
import { renderMarkdown } from '../src/lib/policies.js';
after(disposeAll);

const PAGES = ['/terms', '/privacy', '/returns', '/shipping', '/photo-rights', '/ai'];
const orderRow = (env, pub) => env.DB.prepare('SELECT * FROM orders WHERE public_id=?').bind(pub).first();
const ago = (days) => new Date(Date.now() - days * 86400000).toISOString();

test('all six policy pages render from the seed, with no raw {{token}} left and the footer links to each', async () => {
  const env = await makeEnv();
  for (const p of PAGES) {
    const r = await req(env, 'GET', p); const t = await text(r);
    assert.equal(r.status, 200, p);
    assert.ok(!/\{\{/.test(t), `${p} still has a raw token`);
    assert.ok(t.length > 2500, `${p} has real text`);
    for (const f of PAGES) assert.ok(t.includes(`href="${f}"`), `${p} footer links to ${f}`);
  }
  assert.equal((await req(env, 'GET', '/refunds')).status, 301);
  assert.equal(loc(await req(env, 'GET', '/refunds')), '/returns');
  // the seed notes that must NOT be public
  const terms = await text(await req(env, 'GET', '/terms'));
  assert.ok(!/not legal advice|Counsel notes/i.test(terms));
});

test('a number in a policy comes from Settings, so changing the rule changes the page', async () => {
  const env = await makeEnv();
  const cookie = await login(env);
  const before = await text(await req(env, 'GET', '/shipping'));
  assert.ok(before.includes('$15'), 'the flat shipping default shows');
  await env.DB.prepare("INSERT OR REPLACE INTO settings(key,value) VALUES('ship_small_cents','1234')").run();
  const after = await text(await req(env, 'GET', '/shipping'));
  assert.ok(after.includes('$12.34'), 'new rate shown');
  await env.DB.prepare("INSERT OR REPLACE INTO settings(key,value) VALUES('tok_reply_hours','13')").run();
  assert.ok((await text(await req(env, 'GET', '/terms'))).includes('13 hours') || (await text(await req(env, 'GET', '/privacy'))).includes('13'), 'wording token flows through');
  assert.ok(cookie);
});

test('editing a policy makes version 2 with an automatic date; restoring v1 makes v3; preview saves nothing; unknown blanks refused', async () => {
  const env = await makeEnv();
  const cookie = await login(env);
  const page = await text(await req(env, 'GET', '/admin/policies/shipping', { cookie }));
  assert.ok(page.includes('version 1'));
  const body = '## Our shipping\n\nWe ship small things for {{ship_small}}. Brand new text for the test, long enough to save.\n';
  const pv = await req(env, 'POST', '/admin/policies/shipping', { cookie, form: { title: 'Shipping', body, action: 'preview' } });
  assert.equal(pv.status, 200); assert.ok((await text(pv)).includes('Brand new text'));
  assert.equal((await env.DB.prepare("SELECT version v FROM policies WHERE slug='shipping'").first()).v, 1, 'preview saved nothing');
  const bad = await req(env, 'POST', '/admin/policies/shipping', { cookie, form: { title: 'Shipping', body: body + ' {{no_such_thing}}', action: 'save' } });
  assert.equal(bad.status, 400);
  assert.equal((await env.DB.prepare("SELECT version v FROM policies WHERE slug='shipping'").first()).v, 1, 'unknown blank not saved');
  const sv = await req(env, 'POST', '/admin/policies/shipping', { cookie, form: { title: 'Shipping', body, action: 'save', note: 'wording' } });
  assert.equal(sv.status, 303);
  const row = await env.DB.prepare("SELECT * FROM policies WHERE slug='shipping'").first();
  assert.equal(row.version, 2); assert.match(row.effective_date, /^\d{4}-\d\d-\d\d$/);
  assert.ok((await text(await req(env, 'GET', '/shipping'))).includes('Brand new text'));
  assert.equal((await req(env, 'POST', '/admin/policies/shipping/restore', { cookie, form: { version: '1' } })).status, 303);
  const r3 = await env.DB.prepare("SELECT * FROM policies WHERE slug='shipping'").first();
  assert.equal(r3.version, 3, 'restore is a new version, history is never rewritten');
  assert.ok(!r3.body_md.includes('Brand new text'));
  assert.equal((await env.DB.prepare("SELECT COUNT(*) n FROM policy_versions WHERE slug='shipping'").first()).n, 3);
  assert.equal((await req(env, 'POST', '/admin/policies/shipping/restore', { cookie, form: { version: '99' } })).status, 404);
  assert.equal((await req(env, 'GET', '/admin/policies/nope', { cookie })).status, 404);
});

test('her edits survive: the seed never overwrites an edited policy, and policies need the password', async () => {
  const env = await makeEnv();
  const cookie = await login(env);
  await req(env, 'POST', '/admin/policies/ai', { cookie, form: { title: 'AI', body: 'My own words about AI, saved by the owner for this test.', action: 'save' } });
  await text(await req(env, 'GET', '/terms')); // triggers ensurePolicies again
  assert.ok((await text(await req(env, 'GET', '/ai'))).includes('My own words'));
  for (const [m, p] of [['GET', '/admin/policies'], ['GET', '/admin/policies/ai'], ['POST', '/admin/policies/ai'], ['POST', '/admin/policies/ai/restore']]) {
    const r = await req(env, m, p, m === 'POST' ? { form: { title: 'x', body: 'x'.repeat(40) } } : {});
    assert.equal(r.status, 303, `${m} ${p} without a cookie`); assert.equal(loc(r), '/admin/login');
  }
});

test('markdown cannot inject script or javascript: links', () => {
  const out = renderMarkdown('<script>alert(1)</script>\n\nText [x](javascript:alert(1)) ![i](https://e.com/a.png) [ok](/terms) [m](mailto:a@b.co)');
  assert.ok(!/<script/i.test(out)); assert.ok(out.includes('&lt;script&gt;')); assert.ok(!/javascript:/i.test(out));
  assert.ok(out.includes('href="/terms"')); assert.ok(out.includes('href="mailto:a@b.co"'));
  assert.ok(!/<img/i.test(out));
});

test('checkout shows the summary and ONE agree box; the policy versions are logged on the order', async () => {
  const env = await makeEnv();
  const o = await buildOrder(env);
  const page = await text(await req(env, 'GET', `/checkout/${o.pub}?t=${o.t}`));
  assert.equal((page.match(/type="checkbox"/g) || []).length, 1, 'exactly one checkbox');
  assert.ok(/name="agree"/.test(page)); assert.ok(page.includes('class="policybox"'));
  for (const f of PAGES) assert.ok(page.includes(`href="${f}"`), `links to ${f}`);
  const no = await req(env, 'POST', `/checkout/${o.pub}`, { form: { t: o.t, delivery: 'pickup' } });
  assert.equal(no.status, 400);
  assert.equal((await orderRow(env, o.pub)).terms_version, null, 'nothing logged without agreeing');
  const cookie = await login(env);
  await req(env, 'POST', '/admin/policies/terms', { cookie, form: { title: 'Terms', body: 'Edited terms text that is long enough to be saved.', action: 'save' } });
  const ok = await req(env, 'POST', `/checkout/${o.pub}`, { form: { t: o.t, delivery: 'pickup', agree: '1' } });
  assert.ok([302, 303].includes(ok.status));
  const row = await orderRow(env, o.pub);
  assert.match(row.terms_version, /terms:2/); assert.match(row.terms_version, /returns:1/); assert.match(row.terms_version, /photo-rights:1/);
  assert.ok(row.terms_accepted_at && row.photo_warrant_at);
});

test('lighters are pickup-only: shipping is refused at checkout, even with a forged delivery', async () => {
  const env = await makeEnv();
  const o = await buildOrder(env, { slug: 'photo-lighters' });
  const r = await req(env, 'POST', `/checkout/${o.pub}`, { form: { t: o.t, delivery: 'ship', addr_line1: '1 Example Street', addr_city: 'Memphis', addr_state: 'TN', addr_zip: '38103', agree: '1' } });
  assert.equal(r.status, 400);
  assert.equal((await orderRow(env, o.pub)).ship_cents ?? 0, 0);
  assert.ok((await text(await req(env, 'GET', `/checkout/${o.pub}?t=${o.t}`))).includes('Pickup only'));
});

test('approval log: rows past keep_approval_years are deleted, younger rows and every order stay; the years are a Setting', async () => {
  const env = await makeEnv();
  const o = await buildOrder(env); const id = (await orderRow(env, o.pub)).id;
  for (const [ev, d] of [['old', 800], ['young', 400]]) await env.DB.prepare('INSERT INTO approval_log(order_id,event,at) VALUES(?,?,?)').bind(id, ev, ago(d)).run();
  let out = await retention(env, await loadSettings(env));
  assert.equal(out.approval_log, 1);
  assert.deepEqual((await env.DB.prepare('SELECT event FROM approval_log WHERE order_id=? AND event IN (?,?)').bind(id, 'old', 'young').all()).results.map((r) => r.event), ['young']);
  assert.ok(await orderRow(env, o.pub), 'the order stays');
  await env.DB.prepare("INSERT OR REPLACE INTO settings(key,value) VALUES('keep_approval_years','1')").run();
  out = await retention(env, await loadSettings(env));
  assert.equal(out.approval_log, 1, 'with 1 year the 400-day row goes too');
  const cookie = await login(env);
  assert.ok((await text(await req(env, 'GET', '/admin/settings', { cookie }))).includes('typed-name proof approval log'));
});

test('Settings: policy wording fields save, are logged with a date, and show in Recent changes', async () => {
  const env = await makeEnv();
  const cookie = await login(env);
  const page = await text(await req(env, 'GET', '/admin/settings', { cookie }));
  assert.ok(page.includes('Policy wording')); assert.ok(page.includes('name="tok_reply_hours"')); assert.ok(page.includes('name="pickup_address"'));
  assert.ok(page.includes('How people pay')); assert.ok(!/deposit/i.test(page.replace(/There is no deposit setting\./, '')));
  // post the form as the page has it, changing two wording fields
  const form = {};
  for (const m of page.matchAll(/<input[^>]*name="([^"]+)"[^>]*value="([^"]*)"/g)) if (!/type="checkbox"|type="hidden"|type="password"/.test(m[0])) form[m[1]] = m[2].replace(/&#39;|&amp;/g, '');
  form.tok_reply_hours = '12'; form.pickup_address = 'Free pickup: 5 Test Lot, Nashville, TN. We text you a time.';
  const r = await req(env, 'POST', '/admin/settings', { cookie, form });
  assert.equal(r.status, 303, await text(r).catch(() => ''));
  const log = (await env.DB.prepare("SELECT key,new_value,changed_at FROM settings_log WHERE key IN ('tok_reply_hours','pickup_address')").all()).results;
  assert.equal(log.length, 2); assert.match(log[0].changed_at, /^\d{4}-\d\d-\d\d/);
  const t = await text(await req(env, 'GET', '/admin/settings', { cookie }));
  assert.ok(t.includes('Recent changes') && t.includes('Nashville'));
  assert.ok((await text(await req(env, 'GET', '/shipping'))).includes('Nashville'));
});
