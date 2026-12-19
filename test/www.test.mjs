// www.<domain> goes to the bare domain with path and query kept (one address per page for search engines).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, disposeAll } from './helper.mjs';
import { handle } from '../src/index.js';

after(() => disposeAll());
test('www host redirects 301 to the bare domain, keeping path and query', async () => {
  const env = await makeEnv();
  for (const [from, to] of [['https://www.taylormademilestones.com/shop/x?a=1', 'https://taylormademilestones.com/shop/x?a=1'], ['https://www.heavenlyhello.co/', 'https://heavenlyhello.co/']]) {
    const r = await handle(new Request(from), env);
    assert.equal(r.status, 301);
    assert.equal(r.headers.get('location'), to);
  }
});
test('the bare domain is not redirected', async () => {
  const env = await makeEnv();
  const r = await handle(new Request('https://taylormademilestones.com/'), env);
  assert.notEqual(r.status, 301);
});
