import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, req, text, loc } from './helper.mjs';

let env;
before(async () => { env = await makeEnv(); });
after(() => env.dispose());

async function newCard(extra = {}) {
  const nr = await req(env, 'POST', '/cards/new', { form: { o: 'birthday', email: 'casey@example.com', loved_one: 'Grandma Example', recipient: 'Mom', recipient_calls_them: 'Mama', they_call_recipient: 'Sweetpea', relationship: 'her mother', m1: 'She sang while she baked.', m2: 'She saved the last biscuit for me.', m3: 'She called every Sunday.', tone: 'warm', how_they_talked: 'gentle and funny', ...extra } });
  assert.equal(nr.status, 303, await text(nr));
  const m = loc(nr).match(/\/cards\/([\w-]+)\/(\d+)\/draft\?t=(.+)$/); assert.ok(m, loc(nr));
  return { pub: m[1], cid: m[2], t: m[3] };
}
const lines = ['Hi Sweetpea, I miss you.', 'I miss you more, Mama.', 'Save me a biscuit.', 'Always, Sweetpea.'];
const myWords = { turn_0: lines[0], voice_0: 'loved_one', turn_1: lines[1], voice_1: 'living', turn_2: lines[2], voice_2: 'loved_one', turn_3: lines[3], voice_3: 'living' };
const finishForm = (state, zip, extra = {}) => ({ sender_name: 'Casey Demo', back_line: '', a_name: 'Mom Example', a_line1: '1 Example Street', a_city: 'Exampleville', a_state: state, a_zip: zip, attest_family: '1', attest_welcome: '1', attest_read: '1', ...extra });

async function readyCard(state, zip) {
  const c = await newCard();
  const sv = await req(env, 'POST', `/cards/${c.pub}/${c.cid}/save?t=${c.t}`, { form: myWords }); assert.equal(sv.status, 303, await text(sv));
  const f = await req(env, 'POST', `/cards/${c.pub}/${c.cid}/finish?t=${c.t}`, { form: finishForm(state, zip) }); assert.equal(f.status, 303, await text(f));
  return c;
}

test('write it yourself: the draft page offers four empty lines and saving them needs no AI key', async () => {
  assert.ok(!env.ANTHROPIC_API_KEY, 'this test runs with no AI key');
  const c = await newCard();
  const page = await text(await req(env, 'GET', `/cards/${c.pub}/${c.cid}/draft?t=${c.t}&write=1`));
  assert.equal((page.match(/<textarea/g) || []).length, 4, 'four lines to fill in');
  assert.doesNotMatch(page, /drafted with AI/);
  const sv = await req(env, 'POST', `/cards/${c.pub}/${c.cid}/save?t=${c.t}`, { form: myWords });
  assert.equal(sv.status, 303);
  const row = await env.DB.prepare('SELECT turns_json FROM cards WHERE id=?').bind(c.cid).first();
  assert.deepEqual(JSON.parse(row.turns_json).map((x) => x.text), lines);
});

test('the AI path with no key or an AI error ends on a page that offers the write-it-yourself path, never a dead end', async () => {
  const c = await newCard();
  const away = 'https://shop.example.com';   // not a local host, so no sample draft is made up
  const gen = await req(env, 'POST', `/cards/${c.pub}/${c.cid}/generate?t=${c.t}`, { form: {}, origin: away });
  const html = await text(gen);
  assert.equal(gen.status, 400);
  assert.match(html, /Drafting isn.t available right now/);
  assert.match(html, /Write it yourself/);
  assert.match(html, /write=1/, 'the link goes to the write-it-yourself page');
  const used = await env.DB.prepare('SELECT draft_count FROM cards WHERE id=?').bind(c.cid).first();
  assert.equal(used.draft_count, 0, 'a failed draft is not counted');
});

test('saving fewer than two lines is refused and keeps you on the write-it-yourself page', async () => {
  const c = await newCard();
  const sv = await req(env, 'POST', `/cards/${c.pub}/${c.cid}/save?t=${c.t}`, { form: { turn_0: 'Only one line', voice_0: 'loved_one' } });
  const html = await text(sv);
  assert.equal(sv.status, 400);
  assert.match(html, /at least two lines/);
  assert.equal((html.match(/<textarea/g) || []).length, 4, 'still on the write-it-yourself page');
  const row = await env.DB.prepare('SELECT turns_json FROM cards WHERE id=?').bind(c.cid).first();
  assert.ok(!row.turns_json);
});

test('the finish page shows the real printed back text before payment', async () => {
  const c = await newCard();
  await req(env, 'POST', `/cards/${c.pub}/${c.cid}/save?t=${c.t}`, { form: myWords });
  const page = await text(await req(env, 'GET', `/cards/${c.pub}/${c.cid}/finish?t=${c.t}`));
  assert.match(page, /Back, as it will be printed/);
  assert.match(page, /Written with love by .*, imagining a conversation with Grandma Example\./);
  const typed = await text(await req(env, 'POST', `/cards/${c.pub}/${c.cid}/finish?t=${c.t}`, { form: { ...finishForm('TN', '38104'), sender_name: 'Casey Demo', a_zip: 'bad' } }));
  assert.match(typed, /Written with love by Casey Demo, imagining a conversation with Grandma Example\./);
});

test('card checkout: a Tennessee mailing address adds tax, the charge equals the stored total, and the browser cannot change it', async () => {
  const c = await readyCard('TN', '38104');
  const page = await text(await req(env, 'GET', `/cards/${c.pub}/checkout?t=${c.t}`));
  assert.match(page, /Tennessee sales tax \(9\.75%/);
  assert.match(page, /\$1\.46/);
  assert.match(page, /Pay \$16\.46/);
  assert.match(page, /written by me, imagining a conversation with Grandma Example/);
  assert.doesNotMatch(page, /drafted with AI/, 'no AI clause when she wrote every word');
  assert.match(page, /60 minutes/);
  const ck = await req(env, 'POST', `/cards/${c.pub}/checkout`, { form: { t: c.t, agree: '1', ai: '1', total: '1', tax: '0', amount: '100' } });
  assert.match(loc(ck), /^\/test-checkout\//, await text(ck));
  const o = await env.DB.prepare('SELECT * FROM orders WHERE public_id=?').bind(c.pub).first();
  assert.equal(o.subtotal_cents, 1500); assert.equal(o.tax_cents, 146); assert.equal(o.total_cents, 1646);
  const pay = await env.DB.prepare('SELECT amount_cents FROM payments WHERE order_id=?').bind(o.id).first();
  assert.equal(pay.amount_cents, 1646);
});

test('card checkout: a mailing address outside Tennessee pays no tax; a Tennessee ZIP with a made-up state still does', async () => {
  const ca = await readyCard('CA', '90210');
  const pCa = await text(await req(env, 'GET', `/cards/${ca.pub}/checkout?t=${ca.t}`));
  assert.match(pCa, /Pay \$15</);
  await req(env, 'POST', `/cards/${ca.pub}/checkout`, { form: { t: ca.t, agree: '1', ai: '1' } });
  assert.equal((await env.DB.prepare('SELECT tax_cents FROM orders WHERE public_id=?').bind(ca.pub).first()).tax_cents, 0);
  const fake = await readyCard('ZZ', '38104');
  await req(env, 'POST', `/cards/${fake.pub}/checkout`, { form: { t: fake.t, agree: '1', ai: '1' } });
  assert.equal((await env.DB.prepare('SELECT tax_cents FROM orders WHERE public_id=?').bind(fake.pub).first()).tax_cents, 146);
});

test('card checkout page and done page state the mailing promise from settings', async () => {
  const c = await readyCard('TN', '38104');
  const page = await text(await req(env, 'GET', `/cards/${c.pub}/checkout?t=${c.t}`));
  assert.match(page, /USPS First-Class/);
  assert.match(page, /3 business days/);
  assert.doesNotMatch(page, /1 business day/);
});

test('the done page and the mailed email promise only what the settings and policy say', async () => {
  const c = await readyCard('TN', '38104');
  const ck = await req(env, 'POST', `/cards/${c.pub}/checkout`, { form: { t: c.t, agree: '1', ai: '1' } });
  const sid = loc(ck).split('?')[0].split('/').pop();
  await req(env, 'POST', `/test-checkout/${sid}`, { form: { t: c.t, result: 'pay' } });
  const done = await text(await req(env, 'GET', `/cards/${c.pub}/done?t=${c.t}`));
  assert.match(done, /USPS First-Class within 3 business days, with no tracking/);
  assert.match(done, /within 60 minutes of paying/);
  assert.doesNotMatch(done, /1 business day/);
  const { login } = await import('./helper.mjs');
  const cookie = await login(env);
  const mailed = await req(env, 'POST', `/admin/cards/${c.cid}/mailed`, { cookie });
  assert.equal(mailed.status, 303);
  const mail = await env.DB.prepare("SELECT body FROM outbox WHERE kind='mailed' ORDER BY id DESC LIMIT 1").first();
  assert.match(mail.body, /no tracking/);
  assert.match(mail.body, /21 days/);
  assert.doesNotMatch(mail.body, /usually takes a few days in the mail\. If it doesn/);
});

test('a paid card order cannot be checked out again: no second charge row, and the done page says it is paid', async () => {
  const c = await readyCard('TN', '38104');
  const ck = await req(env, 'POST', `/cards/${c.pub}/checkout`, { form: { t: c.t, agree: '1', ai: '1' } });
  const sid = loc(ck).split('?')[0].split('/').pop();
  await req(env, 'POST', `/test-checkout/${sid}`, { form: { t: c.t, result: 'pay' } });
  const again = await req(env, 'POST', `/cards/${c.pub}/checkout`, { form: { t: c.t, agree: '1', ai: '1' } });
  assert.equal(again.status, 404);
  const rows = await env.DB.prepare('SELECT COUNT(*) n FROM payments p JOIN orders o ON o.id=p.order_id WHERE o.public_id=?').bind(c.pub).first();
  assert.equal(rows.n, 1);
  const o = await env.DB.prepare('SELECT stage, total_cents FROM orders WHERE public_id=?').bind(c.pub).first();
  assert.equal(o.stage, 'paid'); assert.equal(o.total_cents, 1646);
  assert.match(await text(await req(env, 'GET', `/cards/${c.pub}/done?t=${c.t}`)), /We received your payment/);
});

test('Spanish card: the choice is stored, anything else is English, and the back line is written in Spanish', async () => {
  const es = await newCard({ lang: 'es' }), odd = await newCard({ lang: 'fr' });
  const row = (cid) => env.DB.prepare('SELECT lang FROM cards WHERE id=?').bind(Number(cid)).first();
  assert.equal((await row(es.cid)).lang, 'es'); assert.equal((await row(odd.cid)).lang, 'en');
  await req(env, 'POST', `/cards/${es.pub}/${es.cid}/save?t=${es.t}`, { form: myWords });
  const page = await text(await req(env, 'GET', `/cards/${es.pub}/${es.cid}/finish?t=${es.t}`));
  assert.match(page, /Escrito con amor/);
});
