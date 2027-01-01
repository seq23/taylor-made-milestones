// Search landing pages, the sympathy start, robots / sitemap / llms.txt, IndexNow and the old /cards redirect (panel: search-landing-panel.md).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, req, text, disposeAll } from './helper.mjs';
import { HH_PAGES, TMM_PAGES } from '../src/lib/landing-content.js';
import { ctaSlug } from '../src/lib/landing.js';
import { INDEXNOW_KEY } from '../src/lib/indexnow.js';
import { SYSTEM_PROMPT } from '../src/lib/ai.js';

after(disposeAll);
const HH = 'https://heavenlyhello.co';
const TMM = 'https://taylormademilestones.com';
const hhEnv = () => makeEnv({ CARDS_HOST: 'heavenlyhello.co', MAIN_HOST: 'taylormademilestones.com' });
const get = async (env, path, origin) => { const r = await req(env, 'GET', path, { origin }); return [r, await text(r)]; };
const lds = (t) => [...t.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
const visible = (t) => t.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, ' ');

test('every Heavenly Hello page is 200 on its own host with one h1, title, meta, canonical, the honesty line and valid JSON-LD', async () => {
  const env = await hhEnv();
  assert.equal(HH_PAGES.length, 11);
  for (const p of HH_PAGES) {
    const [r, t] = await get(env, `/${p.slug}`, HH);
    assert.equal(r.status, 200, p.slug);
    assert.equal((t.match(/<h1[ >]/g) || []).length, 1, `${p.slug} h1 count`);
    assert.ok(t.includes(`<title>${p.title}</title>`), `${p.slug} title`);
    assert.match(t, /<meta name="description" content="[^"]{60,}">/, p.slug);
    assert.ok(t.includes(`<link rel="canonical" href="${HH}/${p.slug}">`), `${p.slug} canonical`);
    assert.match(t, /never their real words/, `${p.slug} honesty line`);
    assert.match(t, /Written by Brittny Taylor/, p.slug);
    const types = lds(t).map((x) => x['@type']);
    for (const need of ['Article', 'FAQPage', 'BreadcrumbList', 'Product']) assert.ok(types.includes(need), `${p.slug} lacks ${need}`);
    assert.ok(!t.includes('aggregateRating') && !t.includes('"Review"'), `${p.slug} must not invent ratings`);
    assert.ok(!/!/.test(visible(t)), `${p.slug} has an exclamation mark`);
    // every FAQ question in the JSON-LD is also on the page
    const faq = lds(t).find((x) => x['@type'] === 'FAQPage');
    for (const q of faq.mainEntity) assert.ok(t.includes(q.name.replace(/\u2019/g, '\u2019')), `${p.slug} FAQ ${q.name} not visible`);
  }
});

test('the card-from-heaven page keeps the legal conditions: honesty line, sender signs, never a real message, product name', async () => {
  const env = await hhEnv();
  const [, t] = await get(env, '/card-from-heaven', HH);
  const v = visible(t);
  assert.match(v, /never their real words/);
  assert.match(v, /written with love by the sender|signed as yours/i);
  assert.match(v, /not a message from the person who died|never their real words/i);
  assert.ok(!/real message from (heaven|them)\b(?! ?\?)/i.test(v.replace(/Is it a real message from them\?|Is this a real message from heaven\?/g, '')), 'never claims a real message');
  assert.ok(!/(speaking to you|medium|spirit contact|channel)/i.test(v));
  const prod = lds(t).find((x) => x['@type'] === 'Product');
  assert.equal(prod.name, 'Heavenly Hello keepsake card');
  assert.equal(prod.offers.price, '15.00');
});

test('pages belong to one site: a shop page on the card host and a card page on the shop host are a 404', async () => {
  const env = await hhEnv();
  assert.equal((await get(env, '/memorial-shirts-memphis', HH))[0].status, 404);
  assert.equal((await get(env, '/card-from-heaven', TMM))[0].status, 404);
  assert.equal((await get(env, '/card-from-heaven', HH))[0].status, 200);
  assert.equal((await get(env, '/memorial-shirts-memphis', TMM))[0].status, 200);
});

test('shop pages: Memphis in the h1, facts come from the items table, a price she edits shows at once, no funeral-home delivery promise', async () => {
  const env = await hhEnv();
  let [r, t] = await get(env, '/memorial-blanket-with-pictures', TMM);
  assert.equal(r.status, 200);
  assert.match(t, /Memphis/);
  assert.match(t, /\$95\.00|\$95\b/);
  await env.DB.prepare("UPDATE items SET config_json=json_set(config_json,'$.lines[0].unit_cents',9900) WHERE slug='memorial-blanket'").run();
  [, t] = await get(env, '/memorial-blanket-with-pictures', TMM);
  assert.match(t, /\$99/);
  for (const p of TMM_PAGES) {
    const [rr, tt] = await get(env, `/${p.slug}`, TMM);
    assert.equal(rr.status, 200, p.slug);
    assert.match(/<h1>([^<]*)<\/h1>/.exec(tt)[1], /Memphis/, `${p.slug} h1`);
    const types = lds(tt).map((x) => x['@type']);
    assert.ok(types.includes('FAQPage') && types.includes('BreadcrumbList'), p.slug);
    assert.ok(!types.includes('LocalBusiness'), 'no LocalBusiness without a public address and phone');
    assert.ok(!/deliver(ed|y)? to (the |your )?funeral home/i.test(visible(tt).replace(/We do not deliver to funeral homes/g, '')), p.slug);
  }
  // the quote-only page invents no price
  const [, fp] = await get(env, '/funeral-programs-memphis', TMM);
  assert.ok(lds(fp).some((x) => x['@type'] === 'Service'));
  assert.ok(!lds(fp).some((x) => x['@type'] === 'Product'));
});

test('a holiday page sends the card to the holiday while it can arrive, and to "just because" after the order-by date', async () => {
  const env = await hhEnv();
  const { results: occasions } = await env.DB.prepare('SELECT * FROM occasions').all();
  const p = HH_PAGES.find((x) => x.slug === 'first-christmas-without-a-loved-one');
  assert.equal(ctaSlug({ occasions, today: '2026-12-01' }, p), 'christmas');
  assert.equal(ctaSlug({ occasions, today: '2026-12-24' }, p), 'just-because');
  const all = HH_PAGES.find((x) => x.slug === 'what-to-send-someone-who-is-grieving');
  assert.equal(ctaSlug({ occasions, today: '2026-12-24' }, all), 'sympathy');
  // an occasion she switched off falls back, never a dead link
  await env.DB.prepare("UPDATE occasions SET active=0 WHERE slug='sympathy'").run();
  const { results: occ2 } = await env.DB.prepare('SELECT * FROM occasions').all();
  assert.equal(ctaSlug({ occasions: occ2, today: '2026-12-01' }, all), 'just-because');
});

test('the sympathy start exists, reads for a friend who may not have known them, and the AI is told so', async () => {
  const env = await hhEnv();
  const [, home] = await get(env, '/', HH);
  assert.match(home, /href="\/cards\/design\?o=sympathy"/);
  assert.match(home, /Someone who is grieving/);
  const [r, form] = await get(env, '/cards/new?o=sympathy&d=', HH);
  assert.equal(r.status, 200);
  assert.match(form, /The person who died/);
  assert.match(form, /do not need to have known them well/i);
  const [, plain] = await get(env, '/cards/new?o=birthday&d=', HH);
  assert.match(plain, /The person you miss/);
  assert.ok(!/do not need to have known them well/i.test(plain), 'the grieving wording stays on its own start');
  assert.match(SYSTEM_PROMPT, /Someone who is grieving/);
});

test('Heavenly Hello home: sympathy title, meta, Organization and WebSite JSON-LD, and links to every guide', async () => {
  const env = await hhEnv();
  const [, t] = await get(env, '/', HH);
  assert.match(t, /<title>Sympathy and remembrance cards mailed for you \| Heavenly Hello<\/title>/);
  assert.match(t, /name="description" content="A card for someone who is grieving/);
  assert.deepEqual(lds(t).map((x) => x['@type']).sort(), ['Organization', 'WebSite']);
  for (const p of HH_PAGES) assert.ok(t.includes(`href="/${p.slug}"`), `home links ${p.slug}`);
});

test('sitemap, robots and llms.txt list every page of the host, and only that host\u2019s pages', async () => {
  const env = await hhEnv();
  for (const [origin, pages, other] of [[HH, HH_PAGES, TMM_PAGES], [TMM, TMM_PAGES, HH_PAGES]]) {
    const [, sm] = await get(env, '/sitemap.xml', origin);
    for (const p of pages) assert.ok(sm.includes(`<loc>${origin}/${p.slug}</loc><lastmod>${p.updated}</lastmod>`), `${origin} sitemap lacks ${p.slug}`);
    for (const p of other) assert.ok(!sm.includes(`/${p.slug}<`), `${origin} sitemap lists ${p.slug}`);
    const [, ll] = await get(env, '/llms.txt', origin);
    for (const p of pages) assert.ok(ll.includes(`${origin}/${p.slug}`), `${origin} llms.txt lacks ${p.slug}`);
    const [, rb] = await get(env, '/robots.txt', origin);
    assert.match(rb, /Content-Signal: search=yes, ai-input=yes, ai-train=no/);
    assert.match(rb, new RegExp(`Sitemap: ${origin}/sitemap.xml`));
    for (const p of pages) assert.ok(!rb.includes(`Disallow: /${p.slug}`), `${p.slug} must not be blocked`);
  }
});

test('IndexNow: the key file is served on both hosts with exactly the key; another name is a 404', async () => {
  const env = await hhEnv();
  assert.match(INDEXNOW_KEY, /^[a-f0-9]{32}$/);
  for (const o of [HH, TMM]) {
    const [r, t] = await get(env, `/${INDEXNOW_KEY}.txt`, o);
    assert.equal(r.status, 200);
    assert.equal(t, INDEXNOW_KEY);
  }
  assert.equal((await get(env, '/00000000000000000000000000000000.txt', HH))[0].status, 404);
});

test('the shop\u2019s old /cards picker moves to the card line for good; a draft link under /cards/ keeps working', async () => {
  const env = await hhEnv();
  const r = await req(env, 'GET', '/cards', { origin: TMM });
  assert.equal(r.status, 301);
  assert.equal(r.headers.get('location'), 'https://heavenlyhello.co/');
  const r2 = await req(env, 'GET', '/cards/', { origin: TMM });
  assert.equal(r2.status, 301);
  assert.equal((await req(env, 'GET', '/cards/new?o=sympathy&d=', { origin: TMM })).status, 200);
  assert.equal((await req(env, 'GET', '/', { origin: HH })).status, 200);
});

test('a retired product is never where a shop page button goes: the next item on sale, else the custom form', async () => {
  const env = await hhEnv();
  const btn = (t) => [...t.matchAll(/<p class="lp-cta"><a class="btn" href="([^"]+)"/g)].map((m) => m[1].replace(/^https:\/\/[^/]+/, ''));
  let [, t] = await get(env, '/memorial-shirts-memphis', TMM);
  assert.deepEqual(btn(t), ['/shop/funeral-bulk-tees', '/shop/funeral-bulk-tees']);
  await env.DB.prepare("UPDATE items SET active=0 WHERE slug IN ('funeral-bulk-tees','tribute-tee-hoodie')").run();
  [, t] = await get(env, '/memorial-shirts-memphis', TMM);
  assert.deepEqual(btn(t), ['/shop/faith-tees', '/shop/faith-tees']);
  assert.ok(!t.includes('/shop/funeral-bulk-tees') && !t.includes('/shop/tribute-tee-hoodie'), 'no link to a retired item');
  await env.DB.prepare('UPDATE items SET active=0').run();
  [, t] = await get(env, '/memorial-shirts-memphis', TMM);
  assert.deepEqual(btn(t), ['/custom', '/custom']);
});

test('every landing page button has words on it, on both sites', async () => {
  const env = await hhEnv();
  for (const [pages, origin] of [[HH_PAGES, HH], [TMM_PAGES, TMM]]) {
    for (const p of pages) {
      const [, t] = await get(env, `/${p.slug}`, origin);
      const labels = [...t.matchAll(/<p class="lp-cta"><a class="btn" href="[^"]+">([^<]*)<\/a>/g)].map((m) => m[1].trim());
      assert.equal(labels.length, 2, `${p.slug} buttons`);
      for (const l of labels) assert.ok(l.length > 3 && l !== 'undefined', `${p.slug} has a blank button`);
    }
  }
});
