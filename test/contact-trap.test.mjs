// The contact form's bot trap must be hidden by a stylesheet class. The site's style-src 'self' blocks inline styles,
// so a style="" attribute left the box in plain view, and a customer who typed in it lost their message.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeEnv, disposeAll } from './helper.mjs';
import { handle } from '../src/index.js';

after(() => disposeAll());
test('the contact form bot trap is hidden by CSS, not by a blocked inline style', async () => {
  const env = await makeEnv();
  const r = await handle(new Request('https://taylormademilestones.com/contact'), env);
  assert.equal(r.status, 200);
  const h = await r.text();
  assert.match(h, /<div class="offscreen" aria-hidden="true"><label>Leave this empty<input name="website"/);
  assert.doesNotMatch(h, /\sstyle="/);
  assert.match(readFileSync(new URL('../public/css/app.css', import.meta.url), 'utf8'), /\.offscreen\{position:absolute;left:-9999px\}/);
});
