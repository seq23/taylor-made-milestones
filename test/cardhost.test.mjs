// The card line has its own address. Off a local host the menu and home page lead there; on localhost they stay on /cards so the preview works.
import { fileURLToPath } from 'node:url';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { makeEnv, req, text, disposeAll } from './helper.mjs';
import { CARD_LINE_PLACEHOLDER } from '../src/lib/config.js';

after(() => disposeAll());
const SHOP = 'https://shop.example';
const navCards = (h) => h.match(/<a class="nav-cards" href="([^"]*)"/)?.[1];
const homeCard = (h) => h.match(/<a class="card card-line" href="([^"]*)"/)?.[1];

test('production host: the menu and the home page link off to the card line address', async () => {
  const env = await makeEnv({ CARDS_HOST: 'heavenlyhello.co', MAIN_HOST: '' });
  const h = await text(await req(env, 'GET', '/', { origin: SHOP }));
  assert.equal(navCards(h), 'https://heavenlyhello.co/');
  assert.equal(homeCard(h), 'https://heavenlyhello.co/');
  assert.doesNotMatch(h, /href="\/cards/, 'no card link on the production page stays on /cards');
  assert.match(await text(await req(env, 'GET', '/shop', { origin: SHOP })), /nav-cards" href="https:\/\/heavenlyhello\.co\/"/);
});

test('localhost: the same links stay on /cards so the preview works', async () => {
  const env = await makeEnv({ CARDS_HOST: 'heavenlyhello.co', MAIN_HOST: '' });
  const h = await text(await req(env, 'GET', '/'));
  assert.equal(navCards(h), '/cards'); assert.equal(homeCard(h), '/cards');
  assert.doesNotMatch(h, /heavenlyhello\.co/);
});

test('an empty or malformed domain setting never makes a broken off-site link', async () => {
  const env = await makeEnv({ CARDS_HOST: 'heavenlyhello.co', MAIN_HOST: '' });
  for (const v of ['', 'not a domain', 'evil.example/"><script>']) {
    await env.DB.prepare("INSERT OR REPLACE INTO settings(key,value) VALUES('card_line_domain',?)").bind(v).run();
    const h = await text(await req(env, 'GET', '/', { origin: SHOP }));
    assert.equal(navCards(h), '/cards', JSON.stringify(v));
  }
});

test('the card line host serves the card app at its root, and links back to the shop use the main domain', async () => {
  const env = await makeEnv({ CARDS_HOST: 'heavenlyhello.co', MAIN_HOST: 'shop.example' });
  const root = await req(env, 'GET', '/', { origin: 'https://heavenlyhello.co' });
  assert.equal(root.status, 200);
  const h = await text(root);
  assert.match(h, /<h1>Heavenly Hello<\/h1>/, 'the card app, not the shop home');
  assert.match(h, /class="hh-word" href="\/cards"/, 'on its own host the wordmark stays on the card app');
  assert.match(h, /<a href="https:\/\/shop\.example\/shop">Shop<\/a>/);
  assert.match(h, /<a href="https:\/\/shop\.example\/contact">Contact<\/a>/);
  assert.match(h, /href="https:\/\/shop\.example\/terms"/, 'policies');
  assert.match(h, /class="hh-by" href="https:\/\/shop\.example\/">by Taylor-Made Milestones/, 'the small line back to the shop uses the main domain');
  // the shop host serves the shop home at its root, not the card app
  assert.doesNotMatch(await text(await req(env, 'GET', '/', { origin: SHOP })), /<h1>Heavenly Hello<\/h1>/);
});

test('with no MAIN_HOST set, links on the card host stay relative (nothing points at an empty host)', async () => {
  const env = await makeEnv({ CARDS_HOST: 'heavenlyhello.co', MAIN_HOST: '' });
  const h = await text(await req(env, 'GET', '/', { origin: 'https://heavenlyhello.co' }));
  assert.match(h, /<a href="\/shop">Shop<\/a>/); assert.doesNotMatch(h, /https:\/\/\//);
});

test('no "Heaven Cards" placeholder text is left in src, seed, docs or scripts (only the guard constant)', () => {
  const root = fileURLToPath(new URL('..', import.meta.url)); const hits = [];
  const walk = (d) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (/\.(js|mjs|md|sql|json|toml|css|html)$/.test(f) && readFileSync(p, 'utf8').includes(CARD_LINE_PLACEHOLDER)) hits.push(p.replace(root, '').replaceAll('\\', '/')); } };
  for (const d of ['src', 'seed', 'docs', 'scripts', 'public']) walk(join(root, d));
  const allowed = ['src/lib/config.js', 'scripts/mutations.json'];
  assert.deepEqual(hits.filter((h) => !allowed.includes(h)), []);
});

test('card pages carry the heavenly theme (light only, own header and footer, no shop band); shop pages do not', async () => {
  const env = await makeEnv({ CARDS_HOST: 'heavenlyhello.co', MAIN_HOST: 'shop.example' });
  const cardPages = [
    await text(await req(env, 'GET', '/cards')),
    await text(await req(env, 'GET', '/cards/new?o=christmas&d=')),
    await text(await req(env, 'GET', '/', { origin: 'https://heavenlyhello.co' })),
    await text(await req(env, 'GET', '/nope', { origin: 'https://heavenlyhello.co' }))
  ];
  for (const h of cardPages) {
    assert.match(h, /<body class="heavenly">/);
    assert.match(h, /href="\/css\/heavenly\.css"/);
    assert.match(h, /<meta name="color-scheme" content="light">/, 'light only');
    assert.match(h, /class="hh-top"/); assert.match(h, /class="hh-foot"/);
    assert.doesNotMatch(h, /class="top"|class="band"|nav-cta|tmm-horizontal|tmm-icon/, 'no shop band, shop menu or shop logo');
    assert.match(h, /class="hh-logo" src="\/img\/logo\/hh-wordmark\.svg" alt="Heavenly Hello"/, 'the Heavenly Hello logo in the header');
    assert.match(h, /rel="icon" href="\/img\/logo\/hh-icon\.svg"/, 'the Heavenly Hello tab icon');
  }
  const shop = await text(await req(env, 'GET', '/shop', { origin: SHOP }));
  assert.doesNotMatch(shop, /class="heavenly"|heavenly\.css|hh-top/);
  assert.match(shop, /<header class="top">/);
  assert.match(shop, /class="logo" src="\/img\/logo\/tmm-horizontal-on-dark\.svg"/, 'the shop logo in the header');
  assert.match(shop, /rel="icon" href="\/img\/logo\/tmm-icon\.svg"/, 'the shop tab icon');
  assert.doesNotMatch(shop, /hh-icon/); assert.match(shop, /content="light dark"/);
});

test('the heavenly stylesheet has no black or hot pink and ignores dark mode', () => {
  const css = readFileSync(new URL('../public/css/heavenly.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(css, /prefers-color-scheme/);
  assert.doesNotMatch(css, /#ff2d8e|#c8006b|#ff5fa8|#ffe6f2|#0b0b0c|#000\b|#000000/i);
  assert.match(css, /color-scheme:light/);
});

test('the card landing carries the product copy: hero button, four steps, prices from settings, the honest line, the AI line', async () => {
  const env = await makeEnv({ CARDS_HOST: 'heavenlyhello.co', MAIN_HOST: '' });
  await env.DB.prepare("INSERT OR REPLACE INTO settings(key,value) VALUES('card_price_2','3100')").run();
  const h = await text(await req(env, 'GET', '/cards'));
  assert.match(h, /<a class="btn" href="#occasions">Start a card<\/a>/);
  assert.equal((h.match(/<ol class="hh-steps">[\s\S]*?<\/ol>/)?.[0].match(/<li>/g) || []).length, 4);
  assert.match(h, /\$31/, 'the price comes from settings, not the page'); assert.match(h, /\$15/); assert.match(h, /\$40/);
  assert.match(h, /It is not their real words, and the card never says it is/);
  assert.match(h, /drafted with AI/);
  assert.doesNotMatch(h, /hurry|last chance|only \d+ left|countdown|act now/i);
});
