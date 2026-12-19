// What a buyer reads must never contain placeholder text, with or without the owner's facts filled in.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, req, text, buildOrder, disposeAll } from './helper.mjs';

after(() => disposeAll());
const BAD = [/sample/i, /to be added/i, /\(\)/, /\bat \./, /\bat ,/, /lorem/i, /\{\{/, /undefined/, /\bnull\b/, /\[object/];
// The two honest sample sentences are required wording (AI Disclosure, picture caption); any other "sample" is still placeholder text.
const APPROVED = [/Some product pictures are computer-made samples\./g, /Sample pictures?: yours (?:is|are) printed with your photos/g];
const strip = (t) => APPROVED.reduce((a, re) => a.replace(re, ''), t);
const PAGES = ['/', '/shop', '/custom', '/contact', '/terms', '/privacy', '/shipping', '/returns', '/photo-rights', '/ai', '/shop/memorial-bundle', '/shop/photo-lighters', '/llms.txt'];

async function sweep(env, label) {
  for (const p of PAGES) {
    const r = await req(env, 'GET', p, { origin: 'https://shop.example' }); assert.equal(r.status, 200, `${label} ${p}`);
    const t = strip(await text(r));
    for (const re of BAD) assert.doesNotMatch(t, re, `${label}: ${p} contains ${re}`);
  }
  const o = await buildOrder(env);
  const ck = await text(await req(env, 'GET', `/checkout/${o.pub}?t=${o.t}`, { origin: 'https://shop.example' }));
  for (const re of BAD) assert.doesNotMatch(ck, re, `${label}: checkout contains ${re}`);
}

test('no placeholder text on any buyer page or checkout when the owner has entered nothing yet', async () => { await sweep(await makeEnv(), 'empty'); });

test('no placeholder text once the owner facts are filled in either', async () => {
  const env = await makeEnv();
  await env.DB.prepare("INSERT OR REPLACE INTO settings(key,value) VALUES('contact_email','hello@example.com'),('tok_owner_legal_name','Test Owner'),('tok_mailing_address','1 Test St, Memphis, TN 38103')").run();
  await sweep(env, 'filled');
});
