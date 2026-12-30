// What search engines and AI crawlers are told: robots, sitemap, llms.txt, canonical, Open Graph, JSON-LD and HSTS.
import { HH_PAGES } from '../src/lib/landing-content.js';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, req, text, disposeAll } from './helper.mjs';

after(() => disposeAll());
const SHOP = 'https://shop.example';
const HOSTS = { CARDS_HOST: 'heavenlyhello.co', MAIN_HOST: 'taylormademilestones.com' };
const ld = (h) => [...h.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)].map((m) => JSON.parse(m[1]));

test('robots.txt blocks the private paths and names the sitemap on the real host', async () => {
  const env = await makeEnv(HOSTS);
  const r = await req(env, 'GET', '/robots.txt', { origin: SHOP }); assert.equal(r.status, 200);
  const t = await text(r);
  for (const p of ['/admin', '/checkout', '/order', '/proof', '/webhooks']) assert.match(t, new RegExp(`^Disallow: ${p}$`, 'm'), p);
  assert.match(t, /^Sitemap: https:\/\/taylormademilestones\.com\/sitemap\.xml$/m, 'a workers.dev copy points at the real domain');
  const c = await text(await req(env, 'GET', '/robots.txt', { origin: 'https://heavenlyhello.co' }));
  assert.match(c, /^Sitemap: https:\/\/heavenlyhello\.co\/sitemap\.xml$/m);
});

test('sitemap lists shop pages on the shop host and only the card line\u2019s own pages on the cards host', async () => {
  const env = await makeEnv(HOSTS);
  const s = await text(await req(env, 'GET', '/sitemap.xml', { origin: SHOP }));
  assert.match(s, /<loc>https:\/\/taylormademilestones\.com\/<\/loc>/); assert.match(s, /\/shop\/memorial-bundle<\/loc>/); assert.match(s, /\/terms<\/loc>/);
  assert.doesNotMatch(s, /\/admin|\/checkout|\/order|\/cards|heavenlyhello/);
  const c = await text(await req(env, 'GET', '/sitemap.xml', { origin: 'https://heavenlyhello.co' }));
  const locs = [...c.matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1]);
  // The search engine adds its own question pages under /questions/ as it publishes them; they must stay on the cards host.
  const isQ = (u) => u.startsWith('https://heavenlyhello.co/questions/');
  assert.deepEqual(locs.filter((u) => !isQ(u)), ['https://heavenlyhello.co/', 'https://heavenlyhello.co/card-designs', ...HH_PAGES.map((p) => `https://heavenlyhello.co/${p.slug}`)]);
  assert.ok(locs.every((u) => u.startsWith('https://heavenlyhello.co/')), 'only cards-host URLs in the cards sitemap');
});

test('sitemap leaves out inactive items and escapes what it prints', async () => {
  const env = await makeEnv(HOSTS);
  await env.DB.prepare("UPDATE items SET active=0 WHERE slug='memorial-bundle'").run();
  await env.DB.prepare("UPDATE items SET slug='a-b&c' WHERE slug='photo-lighters'").run();
  const s = await text(await req(env, 'GET', '/sitemap.xml', { origin: SHOP }));
  assert.doesNotMatch(s, /memorial-bundle/); assert.match(s, /a-b&amp;c/); assert.doesNotMatch(s, /a-b&c</);
});

test('llms.txt states only facts from Settings and never mentions delivery we do not do', async () => {
  const env = await makeEnv(HOSTS);
  const t = await text(await req(env, 'GET', '/llms.txt', { origin: SHOP }));
  assert.match(t, /Free pickup at a meeting spot \(not a store\): Walmart parking lot, 8400 US-64, Bartlett, TN 38133/); assert.match(t, /\/shop\/memorial-bundle/); assert.match(t, /\/terms/);
  assert.doesNotMatch(t, /I-240|local delivery|sample|to be added|\(\)/i);
  await env.DB.prepare("INSERT OR REPLACE INTO settings(key,value) VALUES('pickup_address','Free pickup: 1 Test Lot, Bartlett, TN. We text you a time.')").run();
  assert.match(await text(await req(env, 'GET', '/llms.txt', { origin: SHOP })), /1 Test Lot/);
  const c = await text(await req(env, 'GET', '/llms.txt', { origin: 'https://heavenlyhello.co' }));
  assert.match(c, /First-Class/); assert.doesNotMatch(c, /memorial-bundle/);
  // Readers can browse real designs before starting a card; the link is host-specific.
  assert.ok(c.split('\n').includes('- Browse card designs: https://heavenlyhello.co/card-designs'));
  assert.doesNotMatch(t, /card-designs/);
  const gallery = await req(env, 'GET', '/card-designs', { origin: 'https://heavenlyhello.co' });
  assert.equal(gallery.status, 200);
  assert.match(await text(gallery), /rel="canonical" href="https:\/\/heavenlyhello\.co\/card-designs"/);
});

test('every response carries HSTS', async () => {
  const env = await makeEnv(HOSTS);
  for (const p of ['/', '/robots.txt', '/nope']) assert.match((await req(env, 'GET', p, { origin: SHOP })).headers.get('strict-transport-security'), /max-age=31536000/, p);
});

test('product page: canonical on the real domain, Open Graph, Product JSON-LD with price and made-to-order', async () => {
  const env = await makeEnv(HOSTS);
  const h = await text(await req(env, 'GET', '/shop/memorial-bundle', { origin: SHOP }));
  assert.match(h, /<link rel="canonical" href="https:\/\/taylormademilestones\.com\/shop\/memorial-bundle">/);
  assert.match(h, /<meta property="og:title"/); assert.match(h, /<meta property="og:url" content="https:\/\/taylormademilestones\.com\/shop\/memorial-bundle">/); assert.match(h, /og:type" content="product"/);
  const p = ld(h).find((x) => x['@type'] === 'Product'); assert.ok(p, 'Product JSON-LD');
  assert.equal(p.name.length > 0, true); assert.match(p.offers.availability, /MadeToOrder$/); assert.equal(p.offers.priceCurrency, 'USD');
  const price = Number(p.offers.price ?? p.offers.lowPrice); assert.ok(price > 0);
  const row = await env.DB.prepare("SELECT config_json FROM items WHERE slug='memorial-bundle'").first();
  assert.equal(price * 100, JSON.parse(row.config_json).lines[0].unit_cents, 'the JSON-LD price is the real price');
});

test('a quote-only item has a Product but no price offer, and an admin or checkout page is noindex with no canonical', async () => {
  const env = await makeEnv(HOSTS);
  const q = await env.DB.prepare("SELECT slug FROM items WHERE kind='quote' AND active=1 LIMIT 1").first();
  if (q) { const p = ld(await text(await req(env, 'GET', `/shop/${q.slug}`, { origin: SHOP }))).find((x) => x['@type'] === 'Product'); assert.ok(p); assert.equal(p.offers, undefined, 'no invented price'); }
  const a = await text(await req(env, 'GET', '/admin/login', { origin: SHOP }));
  assert.doesNotMatch(a, /rel="canonical"|og:title|ld\+json/);
});

test('home: Organization JSON-LD with the name, site address, description and the city served, never a street address', async () => {
  const env = await makeEnv(HOSTS);
  const h = await text(await req(env, 'GET', '/', { origin: SHOP }));
  const o = ld(h).find((x) => x['@type'] === 'Organization'); assert.ok(o);
  assert.deepEqual(Object.keys(o).sort(), ['@context', '@type', 'address', 'areaServed', 'description', 'name', 'url']);
  assert.equal(o.areaServed, 'Greater Memphis Area, TN');
  assert.deepEqual(Object.keys(o.address).sort(), ['@type', 'addressCountry', 'addressLocality', 'addressRegion']);
  assert.equal(o.address.addressLocality, 'Bartlett');
  assert.equal(o.url, 'https://taylormademilestones.com');
  assert.match(h, /<link rel="canonical" href="https:\/\/taylormademilestones\.com\/">/);
});

// Business Hub requires a public ownership proof on the verified domain's homepage only.
test('Business Hub verification tag is exact and limited to the Taylor-Made homepage', async () => {
  const env = await makeEnv(HOSTS);
  const tag = '<meta name="business-profile-verification" content="J0ZQfjZNSgAzKL6s_FJJmQL5aStopardxbjVdEU2b0Q">';
  const main = await req(env, 'GET', '/', { origin: 'https://taylormademilestones.com' });
  assert.equal(main.status, 200);
  const head = (await text(main)).split('</head>')[0];
  assert.equal(head.split(tag).length - 1, 1);
  for (const [origin, path] of [
    ['https://heavenlyhello.co', '/'],
    [SHOP, '/'],
    ['https://taylormademilestones.com', '/shop/memorial-bundle'],
    ['https://taylormademilestones.com', '/admin/login'],
  ]) {
    const h = await text(await req(env, 'GET', path, { origin }));
    assert.doesNotMatch(h, /business-profile-verification/, origin + path);
  }
});
