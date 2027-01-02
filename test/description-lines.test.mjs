// Line breaks the owner types in a product description show on the product page.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeEnv, disposeAll } from './helper.mjs';
import { handle } from '../src/index.js';

after(() => disposeAll());
test('a product description keeps its line breaks', async () => {
  const env = await makeEnv();
  await env.DB.prepare('UPDATE items SET blurb=? WHERE slug=?').bind('Line one.\nLine two.', 'heavenly-times-vase').run();
  const r = await handle(new Request('https://taylormademilestones.com/shop/heavenly-times-vase'), env);
  assert.equal(r.status, 200);
  assert.match(await r.text(), /<p class="desc">Line one\.\nLine two\.<\/p>/);
  assert.match(readFileSync(new URL('../public/css/app.css', import.meta.url), 'utf8'), /\.productHead \.desc\{white-space:pre-line\}/);
});
