// Two-sided admin: Taylor-Made Milestones and Heavenly Hello, plus a small shared Shop settings area.
// Real routes, in-memory D1. The screen list (src/lib/adminscreens.js) must match the real routers both ways.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, req, login, text, loc } from './helper.mjs';
import { SCREENS, SIDES, tabsFor } from '../src/lib/adminscreens.js';
import { adminRoutes } from '../src/routes/admin.js';
import { allonaRoutes } from '../src/routes/allona.js';
import { productRoutes } from '../src/routes/products.js';
import { homepageRoutes } from '../src/routes/homepage.js';
import { pagetextRoutes } from '../src/routes/pagetext.js';
import { policyAdminRoutes } from '../src/routes/policies-admin.js';
import { shipAdminRoutes } from '../src/routes/ship.js';
import { invoiceRoutes } from '../src/routes/invoices.js';
import { cardlyRoutes } from '../src/routes/cardly.js';
import { designRoutes } from '../src/routes/designs.js';

let env, cookie;
before(async () => { env = await makeEnv(); cookie = await login(env); });
after(() => env.dispose());

const navOf = (html) => { const m = html.match(/<nav class="tabsnav"[^>]*>([\s\S]*?)<\/nav>/); return m ? [...m[1].matchAll(/<a href="([^"]+)"[^>]*>([^<]+)<\/a>/g)].map((x) => [x[1], x[2]]) : []; };
const get = async (p) => text(await req(env, 'GET', p, { cookie }));
const SIDE_PAGES = { tmm: '/admin/orders', hh: '/admin/cards', shop: '/admin/settings' };

test('each side shows only its own tabs, at most 5, and says where you are', async () => {
  for (const [side, path] of Object.entries(SIDE_PAGES)) {
    const h = await get(path);
    const nav = navOf(h);
    const own = tabsFor(side).map((t) => [t.href, t.tab]);
    assert.deepEqual(nav, own, side + ' nav is exactly its own screens');
    assert.ok(nav.length >= 1 && nav.length <= 5, side + ' tab count ' + nav.length);
    for (const other of Object.keys(SIDE_PAGES).filter((k) => k !== side)) for (const t of tabsFor(other)) assert.ok(!nav.some((n) => n[0] === t.href), `${side} nav must not carry ${t.href}`);
    assert.ok(h.includes('You are in: <b>' + SIDES[side].label + '</b>'), side + ' you-are line');
    assert.ok(h.includes(`class="admin side-${side}"`), side + ' body class');
  }
  const t = await get('/admin/orders'), c = await get('/admin/cards');
  assert.match(t, /href="\/admin\/cards">Switch to Heavenly Hello/);
  assert.match(c, /href="\/admin\/orders">Switch to Taylor-Made/);
  assert.doesNotMatch(t, />Cards</); assert.doesNotMatch(c, />Orders</); assert.doesNotMatch(c, />Products</);
  assert.doesNotMatch(t, />Policies</, 'shared items are not in the side tab bars');
});

test('home has two big doors and a Shop settings link; Queue content lives at /admin/orders', async () => {
  const h = await get('/admin');
  assert.match(h, /class="door door-tmm" href="\/admin\/orders"/); assert.match(h, /class="door door-hh" href="\/admin\/cards"/);
  assert.match(h, /href="\/admin\/shop"/);
  assert.equal(navOf(h).length, 0, 'home has no tab bar');
  const shop = await get('/admin/shop');
  for (const k of ['/admin/settings', '/admin/policies', '/admin/outbox', '/admin/ask']) assert.ok(shop.includes(`href="${k}"`), k);
});

test('every old /admin URL still opens (no 404, no lost screen)', async () => {
  const o = (await env.DB.prepare("SELECT id FROM orders LIMIT 1").first());
  const old = ['/admin/products', '/admin/products/new', '/admin/cards', '/admin/settings', '/admin/policies', '/admin/outbox', '/admin/ask', '/admin/orders'];
  if (o) old.push('/admin/orders/' + o.id);
  for (const p of old) assert.equal((await req(env, 'GET', p, { cookie })).status, 200, p);
  assert.equal((await req(env, 'GET', '/admin', { cookie })).status, 200);
  const anon = await req(env, 'GET', '/admin/orders');
  assert.equal(anon.status, 303); assert.equal(loc(anon), '/admin/login', 'signed-out visitors still go to sign in');
});

import { frontdeskRoutes } from '../src/routes/frontdesk.js';
const PUBLIC_AUTH = /login|setup|forgot|reset|print-card/; // sign-in flow and the shared print stylesheet are not screens
const routes = [...adminRoutes, ...allonaRoutes, ...productRoutes, ...homepageRoutes, ...pagetextRoutes, ...policyAdminRoutes, ...shipAdminRoutes, ...invoiceRoutes, ...designRoutes, ...frontdeskRoutes, ...cardlyRoutes].filter(([m, re]) => m === 'GET' && !PUBLIC_AUTH.test(re.source));
const allPaths = SCREENS.flatMap((s) => s.paths.map((p) => [s, p]));

test('drift: every real GET admin route belongs to a listed screen', () => {
  for (const [, re] of routes) assert.ok(allPaths.some(([, p]) => re.test(p)), `no screen lists a path for ${re.source}`);
  assert.ok(routes.length >= 10, 'the check saw the routers');
});
test('drift: every listed screen path is a real route', () => {
  for (const [s, p] of allPaths) assert.ok(routes.some(([, re]) => re.test(p)), `${s.key} lists ${p}, which no route serves`);
});
test('each screen explains itself (where, what, steps) for Allona and the help link', () => {
  for (const s of SCREENS) { assert.ok(s.where && s.does && s.steps.length >= 1, s.key); assert.ok(s.paths.includes(s.href), s.key + ' href is one of its paths'); }
});

test('How do I...? link is on every admin page and opens a guide built from the screen list', async () => {
  for (const p of ['/admin', '/admin/orders', '/admin/cards', '/admin/shop', '/admin/settings', '/admin/products', '/admin/help']) assert.match(await get(p), /<a href="\/admin\/help">How do I\u2026\?<\/a>/, p);
  const h = await get('/admin/help');
  for (const s of SCREENS.filter((x) => x.key !== 'help')) { assert.ok(h.includes(s.where.replace(/&/g, '&amp;')), s.key + ' is in the guide'); assert.ok(h.includes(`href="${s.href}"`), s.key + ' has an Open button'); }
  const anon = await req(env, 'GET', '/admin/help'); assert.equal(anon.status, 303); assert.equal(loc(anon), '/admin/login');
  assert.equal(navOf(await get('/admin/settings')).length, 5, 'help is a link, not a sixth tab');
});

test("Allona's how-to guide is generated from the same screen list", async () => {
  const { systemPrompt } = await import('../src/lib/allona.js');
  const p = systemPrompt({ store_name: 'X', card_line_name: 'Y' }, '2026-12-19');
  for (const s of SCREENS) { assert.ok(p.includes(s.where + ': ' + s.does), s.key + ' where+does'); for (const t of s.steps) assert.ok(p.includes(t), s.key + ' step: ' + t); }
});

// Sequoia 19 Dec 2026: "make sure that is all in the runbook ... all latest workflows she needs". The in-admin how-to (and Allona's guide) names the ship and refund steps too.
test('How do I...? and Allona\u2019s guide explain shipping with a tracking number and cancelling with a refund', async () => {
  const { guideText } = await import('../src/lib/adminscreens.js');
  const g = guideText();
  assert.match(g, /Mark shipped and email the tracking link/);
  assert.match(g, /Cancel and refund in full/);
  assert.match(g, /Pirate Ship/);
});
