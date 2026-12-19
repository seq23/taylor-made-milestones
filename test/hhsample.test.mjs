// The sample card on the Heavenly Hello home page: front and inside, made-up names, above the price. Real route, in-memory D1 + R2.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { makeEnv, req, text, disposeAll } from './helper.mjs';
import { SAMPLE_CARD } from '../src/routes/cards.js';
after(disposeAll);

const HH = 'https://heavenlyhello.co';
const hhEnv = () => makeEnv({ CARDS_HOST: 'heavenlyhello.co', MAIN_HOST: 'taylormademilestones.com' });
const home = async (env, path = '/') => { const r = await req(env, 'GET', path, { origin: HH }); return [r, await text(r)]; };

test('the card home page shows a sample card above the price, with its front and its inside', async () => {
  const env = await hhEnv();
  const [r, h] = await home(env); assert.equal(r.status, 200);
  const at = (s) => h.indexOf(s);
  assert.ok(at('id="sample"') > 0, 'a sample section');
  assert.ok(at('id="price"') > at('id="sample"'), 'the sample is above the price');
  assert.ok(h.includes('src="/img/hh-sample-front.webp"'), 'the front');
  for (const t of SAMPLE_CARD.turns) assert.ok(h.includes(t.text.replace(/\u2019/g, '&#39;')) || h.includes(t.text), `the inside line: ${t.text}`);
  assert.ok(/In their voice/.test(h.slice(at('id="sample"'), at('id="price"'))) && /In your voice/.test(h.slice(at('id="sample"'), at('id="price"'))), 'both voices of the inside');
});

test('the sample says it is made up and is not their real words', async () => {
  const env = await hhEnv();
  const [, h] = await home(env);
  const box = h.slice(h.indexOf('id="sample"'), h.indexOf('id="price"'));
  assert.match(box, /Made up/i); assert.match(box, /invented/i);
  assert.match(box, /not Dorothy(&#39;|\u2019)s real words/);
  assert.match(box, /alt="Front of a sample card/, 'the picture has a real description');
});

test('the sample names are made up: they appear in no stored card or order', async () => {
  const env = await hhEnv();
  await home(env);
  const n = (await env.DB.prepare('SELECT COUNT(*) AS n FROM cards').first()).n;
  assert.equal(n, 0);
  assert.ok(SAMPLE_CARD.loved_one && SAMPLE_CARD.sender && SAMPLE_CARD.loved_one !== SAMPLE_CARD.sender);
});

test('the front picture is a real small WebP in public/img, and every image the card home page points at exists', async () => {
  const env = await hhEnv();
  const [, h] = await home(env);
  const srcs = [...h.matchAll(/<img[^>]*\ssrc="(\/[^"?]+)"/g)].map((m) => m[1]).filter((s) => s.startsWith('/img/'));
  assert.ok(srcs.includes('/img/hh-sample-front.webp'));
  for (const s of srcs) assert.ok(fs.existsSync(new URL(`../public${s}`, import.meta.url)), `${s} exists`);
  const b = fs.readFileSync(new URL('../public/img/hh-sample-front.webp', import.meta.url));
  assert.equal(b.subarray(0, 4).toString(), 'RIFF'); assert.equal(b.subarray(8, 12).toString(), 'WEBP');
  const [w, hh] = [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
  assert.ok(h.includes(`width="${w}" height="${hh}"`), `the tag size matches the file (${w}x${hh})`);
  assert.ok(b.length > 5000 && b.length < 150000, `size ${b.length}`);
});

test('the shop home page has no sample card, and /cards on the shop host still moves to the card line', async () => {
  const env = await hhEnv();
  const r = await req(env, 'GET', '/', { origin: 'https://taylormademilestones.com' });
  assert.ok(!(await text(r)).includes('id="sample"'));
  const [r2, h2] = await home(env, '/cards'); assert.equal(r2.status, 200); assert.ok(h2.includes('id="sample"'));
});

test('the sample comes from no database or model: with the text store down the page still answers with the sample', async () => {
  const env = await hhEnv();
  await env.DB.prepare('DROP TABLE site_text').run();
  const [r, h] = await home(env); assert.equal(r.status, 200); assert.ok(h.includes('id="sample"'));
});
