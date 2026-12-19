// Our own form posts must pass even though no-referrer makes Chrome send "Origin: null"; real cross-site posts are refused.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crossSite } from '../src/index.js';
const url = new URL('https://shop.example/admin/setup');
const r = (h) => new Request(url, { method: 'POST', headers: h });
test('same-origin form post with Origin: null (Chrome + no-referrer) is allowed', () => {
  assert.equal(crossSite(r({ origin: 'null', 'sec-fetch-site': 'same-origin' }), url), false);
});
test('cross-site and same-site posts are refused', () => {
  assert.equal(crossSite(r({ origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' }), url), true);
  assert.equal(crossSite(r({ origin: 'https://sub.shop.example', 'sec-fetch-site': 'same-site' }), url), true);
});
test('without Sec-Fetch-Site: a foreign or null origin is refused, our own origin passes', () => {
  assert.equal(crossSite(r({ origin: 'https://evil.example' }), url), true);
  assert.equal(crossSite(r({ origin: 'null' }), url), true);
  assert.equal(crossSite(r({ origin: 'https://shop.example' }), url), false);
  assert.equal(crossSite(r({}), url), false);
});
