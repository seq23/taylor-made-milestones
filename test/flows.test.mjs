import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, req, text, loc, login, buildOrder, payNow, outbox, png, pdf, fileOf } from './helper.mjs';

let env;
before(async () => { env = await makeEnv(); });
after(() => env.dispose());

test('pages render and say the shop name', async () => {
  for (const p of ['/', '/shop', '/shop/memorial-blanket', '/shop/photo-magnets', '/shop/photo-lighters', '/cards', '/terms', '/privacy', '/returns', '/shipping', '/photo-rights', '/ai', '/contact']) {
    const r = await req(env, 'GET', p);
    assert.equal(r.status, 200, p);
    assert.match(await text(r), /Taylor-Made Milestones/, p);
  }
  assert.equal((await req(env, 'GET', '/nope')).status, 404);
});

test('order flow: build, pay via TEST checkout, admin sends proof, customer approves', async () => {
  const o = await buildOrder(env, { slug: 'memorial-bundle' });
  assert.equal(o.res.status, 303, 'order form accepted: ' + o.res.status);
  assert.match(loc(o.res), /^\/checkout\//);
  const ck = await req(env, 'GET', loc(o.res)); assert.equal(ck.status, 200);
  const paid = await payNow(env, o, 'local');
  assert.equal(paid.paid, false, 'local delivery needs the address and the service date');
  const r = await req(env, 'POST', `/checkout/${o.pub}`, { form: { t: o.t, delivery: 'local', funeral_home_name: 'Example Funeral Home', addr_line1: '1 Example Street', addr_city: 'Memphis', addr_state: 'TN', addr_zip: '38103', service_date: o.need, service_time: '10:00', agree: '1' } });
  assert.match(loc(r), /^\/test-checkout\//);
  const row = await env.DB.prepare('SELECT * FROM orders WHERE public_id=?').bind(o.pub).first();
  assert.equal(row.paid_at, null, 'not paid until the payment itself');
  const sid = loc(r).split('?')[0].split('/').pop();
  await req(env, 'POST', `/test-checkout/${sid}`, { form: { t: o.t, result: 'pay' } });
  const paidRow = await env.DB.prepare('SELECT * FROM orders WHERE public_id=?').bind(o.pub).first();
  assert.ok(paidRow.paid_at); assert.equal(paidRow.stage, 'paid');
  // admin
  const cookie = await login(env);
  assert.ok(cookie);
  const q = await text(await req(env, 'GET', '/admin', { cookie })); assert.match(q, new RegExp(o.pub));
  const d = await req(env, 'GET', `/admin/orders/${paidRow.id}`, { cookie }); assert.equal(d.status, 200);
  const z = await req(env, 'GET', `/admin/orders/${paidRow.id}/zip`, { cookie }); assert.equal(z.status, 200); assert.equal(z.headers.get('content-type'), 'application/zip');
  const fd = new FormData(); fd.append('proof', fileOf(png(1200, 1200), 'proof.png')); fd.append('proof', fileOf(pdf(), 'proof.pdf', 'application/pdf'));
  const pr = await req(env, 'POST', `/admin/orders/${paidRow.id}/proof`, { cookie, form: fd }); assert.equal(pr.status, 200, await text(pr));
  const mails = await outbox(env); const proofMail = mails.find((m) => m.kind === 'proof');
  const token = proofMail.body.match(/\/proof\/([\w-]+)/)[1];
  assert.equal((await req(env, 'GET', `/proof/${token}`)).status, 200);
  // approval needs the checklist and a typed name
  const bad = await req(env, 'POST', `/proof/${token}/approve`, { form: { signed: 'Pat Example' } }); assert.equal(bad.status, 400);
  const ok = await req(env, 'POST', `/proof/${token}/approve`, { form: { c_names: '1', c_dates: '1', c_photos: '1', signed: 'Pat Example' } }); assert.equal(ok.status, 303);
  assert.equal((await env.DB.prepare('SELECT stage FROM orders WHERE id=?').bind(paidRow.id).first()).stage, 'approved');
  const again = await req(env, 'POST', `/proof/${token}/approve`, { form: { c_names: '1', c_dates: '1', c_photos: '1', signed: 'Pat Example' } }); assert.equal(again.status, 409);
  const st = await req(env, 'POST', `/admin/orders/${paidRow.id}/stage`, { cookie, form: { stage: 'in_production' } }); assert.equal(st.status, 303);
  await req(env, 'POST', `/admin/orders/${paidRow.id}/stage`, { cookie, form: { stage: 'ready' } });
  const dn = await req(env, 'POST', `/admin/orders/${paidRow.id}/stage`, { cookie, form: { stage: 'completed' } }); assert.equal(dn.status, 303);
  const fin = await env.DB.prepare('SELECT stage, completed_at FROM orders WHERE id=?').bind(paidRow.id).first(); assert.equal(fin.stage, 'completed'); assert.ok(fin.completed_at, 'retention clock starts');
});

test('quote flow: request, admin quote, pay link', async () => {
  const d = await (await req(env, 'POST', '/api/draft', { headers: { 'content-type': 'application/json' } })).status;
  const res = await (await import('../src/index.js')).handle(new Request('http://localhost/api/draft', { method: 'POST', headers: { origin: 'http://localhost' }, body: JSON.stringify({ item: 'photo-magnets' }) }), env, {});
  const { draft, token } = await res.json();
  const r = await req(env, 'POST', '/shop/photo-magnets', { form: { draft, token, name: 'Jordan Demo', email: 'jordan@example.com', notes: 'Six tote bags with a family photo', need_by: '' } });
  assert.equal(r.status, 303);
  const row = await env.DB.prepare('SELECT * FROM orders WHERE public_id=?').bind(draft).first();
  assert.equal(row.stage, 'quote_requested');
  const cookie = await login(env);
  const q = await req(env, 'POST', `/admin/orders/${row.id}/quote`, { cookie, form: { total: '120.00', note: 'Thanks!' } });
  assert.equal(q.status, 200);
  const o = await env.DB.prepare('SELECT * FROM orders WHERE id=?').bind(row.id).first();
  assert.equal(o.total_cents, 12000); assert.equal(o.stage, 'quote_sent');
});

test.skip('card flow: pick, memories, AI sample draft, edit, finish, checkout, paid, admin print and mailed', async () => {
  const occ = (await env.DB.prepare("SELECT slug FROM occasions WHERE slug='birthday'").first()).slug;
  const nr = await req(env, 'POST', '/cards/new', { form: { o: occ, email: 'casey@example.com', loved_one: 'Grandma Example', recipient: 'Mom', recipient_calls_them: 'Mama', they_call_recipient: 'Sweetpea', relationship: 'her mother', m1: 'She sang while she baked.', m2: 'She always saved the last biscuit for me.', m3: 'She called every Sunday.', tone: 'warm', how_they_talked: 'gentle and funny' } });
  assert.equal(nr.status, 303, await text(nr));
  const draftUrl = loc(nr); const m = draftUrl.match(/\/cards\/([\w-]+)\/(\d+)\/draft\?t=(.+)$/); assert.ok(m, draftUrl);
  const [, pub, cid, t] = m;
  const gen = await req(env, 'POST', `/cards/${pub}/${cid}/generate?t=${t}`, { form: {} }); assert.equal(gen.status, 303, await text(gen));
  const dr = await text(await req(env, 'GET', loc(gen))); assert.match(dr, /drafted with AI/);
  const card = await env.DB.prepare('SELECT * FROM cards WHERE id=?').bind(cid).first();
  const turns = JSON.parse(card.turns_json); assert.ok(turns.length >= 2);
  const sv = { }; turns.forEach((x, i) => { sv['turn_' + i] = x.text + ' (edited)'; sv['voice_' + i] = x.voice; });
  const s = await req(env, 'POST', `/cards/${pub}/${cid}/save?t=${t}`, { form: sv }); assert.equal(s.status, 303, await text(s));
  const f = await req(env, 'POST', `/cards/${pub}/${cid}/finish?t=${t}`, { form: { sender_name: 'Casey Demo', back_line: '', a_name: 'Mom Example', a_line1: '1 Sample Street', a_city: 'Exampleville', a_state: 'TN', a_zip: '00000', attest_family: '1', attest_welcome: '1', attest_read: '1' } });
  assert.equal(f.status, 303, await text(f));
  const ck = await req(env, 'POST', `/cards/${pub}/checkout`, { form: { t, agree: '1', ai: '1' } });
  assert.match(loc(ck), /^\/test-checkout\//, await text(ck));
  const sid = loc(ck).split('?')[0].split('/').pop();
  await req(env, 'POST', `/test-checkout/${sid}`, { form: { t, result: 'pay' } });
  const paid = await env.DB.prepare('SELECT * FROM cards WHERE id=?').bind(cid).first();
  assert.equal(paid.status, 'paid'); assert.ok(paid.approved_turns_json.includes('(edited)'));
  const cookie = await login(env);
  const list = await text(await req(env, 'GET', '/admin/cards', { cookie })); assert.match(list, /Mark mailed/);
  const pp = await text(await req(env, 'GET', `/admin/cards/${cid}/print`, { cookie })); assert.match(pp, /Mom Example/); assert.match(pp, /\(edited\)/);
  const mm = await req(env, 'POST', `/admin/cards/${cid}/mailed`, { cookie }); assert.equal(mm.status, 303);
  assert.equal((await env.DB.prepare('SELECT status FROM cards WHERE id=?').bind(cid).first()).status, 'mailed');
});

test('admin settings save and card line name is one setting', async () => {
  const cookie = await login(env);
  const page = await text(await req(env, 'GET', '/admin/settings', { cookie })); assert.match(page, /Card line name/);
  const form = new URLSearchParams(); 
  const names = [...page.matchAll(/name="([^"]+)"(?: type="(?:text|email|tel)")?[^>]*value="([^"]*)"/g)];
  const f = {}; for (const [, k, v] of names) f[k] = v.replace(/&#39;/g, "'").replace(/&amp;/g, '&');
  f.card_line_name = 'Another Name'; f.card_line_short = 'Another'; f.card_line_domain = 'anothername.example';
  const r = await req(env, 'POST', '/admin/settings', { cookie, form: f }); assert.equal(r.status, 303, await text(r));
  const cards = await text(await req(env, 'GET', '/cards')); assert.match(cards, /Another/); assert.doesNotMatch(cards, /Still Talking/);
  const terms = await text(await req(env, 'GET', '/terms')); assert.match(terms, /Another Name/); assert.doesNotMatch(terms, /Still Talking/);
});
