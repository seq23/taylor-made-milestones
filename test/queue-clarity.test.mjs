// 19 Dec 2026: Microsoft Clarity (visitor recordings). Public pages only: never /admin, never a page that carries a private link, masks on
// every place a person types or sees something personal, the privacy page names it, and the loader can never break a page.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { makeEnv, req, text, login, buildOrder, disposeAll } from './helper.mjs';
import { CLARITY_PROJECTS } from '../src/lib/clarity.js';
import { securityHeaders } from '../src/index.js';
import { POLICY_UPGRADES, CLARITY_BULLET, CLARITY_COOKIES } from '../src/lib/policies.js';
after(disposeAll);

const HH = 'https://heavenlyhello.co', TMM = 'https://taylormademilestones.com';
const hasScript = (html) => /<script src="\/js\/clarity\.js" data-clarity-id="[a-z0-9]+" defer><\/script>/.test(html);
const csp = (res) => res.headers.get('content-security-policy');

test('the right Clarity project loads on each site, picked by host, and not on a local or preview address', async () => {
  const env = await makeEnv();
  assert.deepEqual(CLARITY_PROJECTS, { 'heavenlyhello.co': 'zvbdq7kcrv', 'taylormademilestones.com': 'zvbe2z3i2m' });
  const hh = await req(env, 'GET', '/cards', { origin: HH }); const hhHtml = await text(hh);
  assert.match(hhHtml, /data-clarity-id="zvbdq7kcrv"/);
  const tmm = await req(env, 'GET', '/shop', { origin: TMM }); assert.match(await text(tmm), /data-clarity-id="zvbe2z3i2m"/);
  const www = await req(env, 'GET', '/shop', { origin: 'https://www.taylormademilestones.com' }); // www redirects; the real page is the bare domain
  assert.equal(www.status, 301);
  const local = await req(env, 'GET', '/shop'); assert.ok(!hasScript(await text(local)), 'a local address never records');
  const preview = await req(env, 'GET', '/shop', { origin: 'https://taylor-made-milestones.example.workers.dev' }); assert.ok(!hasScript(await text(preview)));
  assert.match(csp(hh), /script-src[^;]*https:\/\/\*\.clarity\.ms/); assert.match(csp(hh), /connect-src[^;]*https:\/\/\*\.clarity\.ms/); assert.match(csp(hh), /img-src[^;]*https:\/\/\*\.clarity\.ms/);
});

test('Clarity is never on /admin: no script tag and a Content-Security-Policy that would refuse it', async () => {
  const env = await makeEnv();
  const login0 = await req(env, 'GET', '/admin/login', { origin: TMM }); const lh = await text(login0);
  assert.ok(!hasScript(lh) && !/clarity/i.test(lh)); assert.ok(!/clarity/i.test(csp(login0)));
  const cookie = await login(env);
  for (const p of ['/admin', '/admin/orders', '/admin/settings', '/admin/cards']) {
    const r = await req(env, 'GET', p, { origin: TMM, cookie }); const h = await text(r);
    assert.equal(r.status, 200, p); assert.ok(!hasScript(h) && !/clarity/i.test(h), p + ' has no Clarity'); assert.ok(!/clarity/i.test(csp(r)), p + ' CSP');
  }
  assert.ok(!/clarity/i.test(securityHeaders({}, '/admin/orders')['content-security-policy']));
});

test('Clarity is not on checkout, order, proof, pay pages or a card of someone\'s, nor on any address carrying a private token', async () => {
  const env = await makeEnv();
  const o = await buildOrder(env, { needInDays: 40 });
  for (const p of [`/checkout/${o.pub}?t=${o.t}`, `/order/${o.pub}?t=${o.t}`, '/proof/abc123', '/pay/abc123', '/cards/ABC-123/1/draft?t=abc', '/cards/ABC-123/add', '/shop/memorial-blanket?draft=X&t=Y', '/shop?token=abc', '/custom?t=abc']) {
    const r = await req(env, 'GET', p, { origin: TMM }); const h = await text(r);
    assert.ok(!hasScript(h), p + ' has no Clarity script'); assert.ok(!/clarity/i.test(csp(r)), p + ' CSP');
  }
  // the checkout page is also masked as a second lock
  assert.match(await text(await req(env, 'GET', `/checkout/${o.pub}?t=${o.t}`, { origin: TMM })), /<main id="main"[^>]*data-clarity-mask="true"/);
});

test('masks: the card builder, custom and contact forms, and the product order form carry data-clarity-mask', async () => {
  const env = await makeEnv();
  const nb = await text(await req(env, 'GET', '/cards/new?o=birthday&d=', { origin: HH }));
  assert.match(nb, /<main id="main"[^>]*data-clarity-mask="true"/); assert.match(nb, /data-clarity-id="zvbdq7kcrv"/, 'the builder start is recorded, masked');
  for (const p of ['/custom', '/contact']) assert.match(await text(await req(env, 'GET', p, { origin: TMM })), /<main id="main"[^>]*data-clarity-mask="true"/, p);
  assert.match(await text(await req(env, 'GET', '/shop/memorial-blanket', { origin: TMM })), /<form method="post" action="\/shop\/memorial-blanket"[^>]*data-clarity-mask="true"/);
  assert.ok(!/<main id="main"[^>]*data-clarity-mask/.test(await text(await req(env, 'GET', '/shop', { origin: TMM }))), 'public catalog pages stay readable in heatmaps');
});

function runLoader({ path = '/shop', search = '', id = 'zvbdq7kcrv', broken = false } = {}) {
  const inserted = []; const win = {};
  const doc = { currentScript: { getAttribute: () => id }, createElement: () => ({}), getElementsByTagName: () => [{ parentNode: { insertBefore: (el) => { if (broken) throw new Error('blocked'); inserted.push(el.src); } } }] };
  vm.runInNewContext(readFileSync(new URL('../public/js/clarity.js', import.meta.url), 'utf8'), { window: win, document: doc, location: { pathname: path, search } });
  return inserted;
}
test('the loader starts Clarity only on a public page with a good id, and a Clarity outage or block never throws', () => {
  assert.deepEqual(runLoader(), ['https://www.clarity.ms/tag/zvbdq7kcrv']);
  assert.deepEqual(runLoader({ path: '/cards/new', search: '?o=birthday' }), ['https://www.clarity.ms/tag/zvbdq7kcrv']);
  for (const path of ['/admin', '/admin/orders', '/checkout/TMM-1', '/order/TMM-1', '/proof/x', '/pay/x', '/api/draft', '/cards/TMM-1/1/draft']) assert.deepEqual(runLoader({ path }), [], path);
  for (const search of ['?t=abc', '?x=1&token=abc', '?draft=TMM-1']) assert.deepEqual(runLoader({ search }), [], search);
  for (const id of ['', 'a', 'x"><script>', 'ZVBDQ7KCRV!!']) assert.deepEqual(runLoader({ id }), [], 'bad id ' + id);
  assert.doesNotThrow(() => runLoader({ broken: true }));
});

const OLD_PRIVACY_TAIL = (b) => b.replace(CLARITY_COOKIES, '### Cookies\nWe use only the cookies the site needs to work: your cart, checkout, and a security check against bots. No ad trackers and no selling of browsing data.\n').replace(CLARITY_BULLET, '');
test('the privacy page names Microsoft Clarity: a saved page is upgraded to a new version, a page she edited still gets the paragraph, and it runs once', async () => {
  const env = await makeEnv();
  const seeded = (await env.DB.prepare("SELECT body_md b FROM policies WHERE slug='privacy'").first()) || (await req(env, 'GET', '/privacy'), await env.DB.prepare("SELECT body_md b FROM policies WHERE slug='privacy'").first());
  assert.match(seeded.b, /Microsoft Clarity/, 'a new database starts with it');
  const old = OLD_PRIVACY_TAIL(seeded.b); assert.ok(!/Clarity/.test(old));
  await env.DB.prepare("UPDATE policies SET body_md=? WHERE slug='privacy'").bind(old).run();
  await env.DB.prepare("DELETE FROM settings WHERE key LIKE 'policy_upgrade_%'").run();
  const live = await text(await req(env, 'GET', '/privacy', { origin: TMM }));
  assert.match(live, /Microsoft Clarity/); assert.ok(!/only the cookies the site needs/.test(live), 'the old "only cookies" sentence is gone');
  const row = await env.DB.prepare("SELECT version v, body_md b FROM policies WHERE slug='privacy'").first();
  assert.equal(row.v, 2); assert.equal(row.b, seeded.b, 'the upgrade produces exactly the new seed text');
  assert.equal((await env.DB.prepare("SELECT note n FROM policy_versions WHERE slug='privacy' AND version=2").first()).n, 'Names Microsoft Clarity analytics');
  assert.equal((await env.DB.prepare("SELECT count(*) n FROM policy_versions WHERE slug='privacy'").first()).n, 2, 'the history keeps the earlier version');
  await text(await req(env, 'GET', '/privacy')); assert.equal((await env.DB.prepare("SELECT version v FROM policies WHERE slug='privacy'").first()).v, 2, 'runs once');

  const env2 = await makeEnv(); await req(env2, 'GET', '/privacy');
  const edited = old.replace('### Cookies\nWe use only the cookies', '### Cookies\nWe use just the cookies');
  await env2.DB.prepare("UPDATE policies SET body_md=? WHERE slug='privacy'").bind(edited).run();
  await env2.DB.prepare("DELETE FROM settings WHERE key LIKE 'policy_upgrade_%'").run();
  await req(env2, 'GET', '/privacy');
  const r2 = await env2.DB.prepare("SELECT version v, body_md b FROM policies WHERE slug='privacy'").first();
  assert.equal(r2.v, 2); assert.ok(r2.b.includes('We use just the cookies the site needs'), 'her wording is kept'); assert.match(r2.b, /Microsoft Clarity/);
  assert.ok(POLICY_UPGRADES.some((u) => u.id === 'clarity_privacy_2026_12_19'));
});
