// The card line has its own address. Off a local host the menu and home page lead there; on localhost they stay on /cards so the preview works.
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
  const env = await makeEnv({ CARDS_HOST: 'heavenlyhello.co' });
  const h = await text(await req(env, 'GET', '/', { origin: SHOP }));
  assert.equal(navCards(h), 'https://heavenlyhello.co/');
  assert.equal(homeCard(h), 'https://heavenlyhello.co/');
  assert.match(h, /href="https:\/\/heavenlyhello\.co\/">Heavenly Hello cards</, 'the hero button too');
  assert.match(await text(await req(env, 'GET', '/shop', { origin: SHOP })), /nav-cards" href="https:\/\/heavenlyhello\.co\/"/);
});

test('localhost: the same links stay on /cards so the preview works', async () => {
  const env = await makeEnv({ CARDS_HOST: 'heavenlyhello.co' });
  const h = await text(await req(env, 'GET', '/'));
  assert.equal(navCards(h), '/cards'); assert.equal(homeCard(h), '/cards');
  assert.doesNotMatch(h, /heavenlyhello\.co/);
});

test('an empty or malformed domain setting never makes a broken off-site link', async () => {
  const env = await makeEnv({ CARDS_HOST: 'heavenlyhello.co' });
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
  assert.match(h, /nav-cards" href="\/cards"/, 'on its own host the card link stays put');
  assert.match(h, /<a href="https:\/\/shop\.example\/shop">Shop<\/a>/);
  assert.match(h, /<a href="https:\/\/shop\.example\/contact">Contact<\/a>/);
  assert.match(h, /href="https:\/\/shop\.example\/terms"/, 'policies');
  assert.match(h, /class="brand" href="https:\/\/shop\.example\/"/);
  // the shop host serves the shop home at its root, not the card app
  assert.doesNotMatch(await text(await req(env, 'GET', '/', { origin: SHOP })), /<h1>Heavenly Hello<\/h1>/);
});

test('with no MAIN_HOST set, links on the card host stay relative (nothing points at an empty host)', async () => {
  const env = await makeEnv({ CARDS_HOST: 'heavenlyhello.co' });
  const h = await text(await req(env, 'GET', '/', { origin: 'https://heavenlyhello.co' }));
  assert.match(h, /<a href="\/shop">Shop<\/a>/); assert.doesNotMatch(h, /https:\/\/\//);
});

test('no "Heaven Cards" placeholder text is left in src, seed, docs or scripts (only the guard constant)', () => {
  const root = new URL('..', import.meta.url).pathname; const hits = [];
  const walk = (d) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (/\.(js|mjs|md|sql|json|toml|css|html)$/.test(f) && readFileSync(p, 'utf8').includes(CARD_LINE_PLACEHOLDER)) hits.push(p.replace(root, '')); } };
  for (const d of ['src', 'seed', 'docs', 'scripts', 'public']) walk(join(root, d));
  const allowed = ['src/lib/config.js', 'scripts/mutations.json'];
  assert.deepEqual(hits.filter((h) => !allowed.includes(h)), []);
});
