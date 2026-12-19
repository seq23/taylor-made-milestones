// The launch check fails while the card line still has its placeholder name (her ruling, 18 Dec 2026).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, req, login, loc, text, disposeAll } from './helper.mjs';
import { launchProblems, DEFAULT_SETTINGS, CARD_LINE_PLACEHOLDER } from '../src/lib/config.js';
import { checkRows } from '../scripts/launch-check.mjs';

after(() => disposeAll());
const FACTS = { contact_email: 'hello@example.com', tok_owner_legal_name: 'Test Owner', tok_mailing_address: '1 Test St, Memphis, TN 38103', pickup_address: '2 Test Ave, Memphis, TN' };
const ready = { ...DEFAULT_SETTINGS, card_line_name: 'Real Name', card_line_short: 'Real', owner_email: 'owner@example.com', ...FACTS };

test('launchProblems fails on the placeholder card-line name, an empty one, or the short name, and passes when all are set', () => {
  assert.equal(DEFAULT_SETTINGS.card_line_name, 'Heavenly Hello'); assert.equal(DEFAULT_SETTINGS.card_line_domain, 'heavenlyhello.co');
  assert.equal(launchProblems({ ...DEFAULT_SETTINGS, owner_email: 'owner@example.com', ...FACTS }).length, 0, 'the shipped name passes the name check');
  assert.deepEqual(launchProblems(ready), []);
  for (const over of [{ card_line_name: CARD_LINE_PLACEHOLDER }, { card_line_name: '' }, { card_line_short: CARD_LINE_PLACEHOLDER }, { owner_email: '' }, { contact_email: '' }, { tok_owner_legal_name: '' }, { tok_mailing_address: '' }, { pickup_address: '' }]) {
    assert.ok(launchProblems({ ...ready, ...over }).length >= 1, JSON.stringify(over));
  }
});

test('launch-check script: placeholder row fails, real rows pass, the owner secret counts as an email', () => {
  const ph = [['card_line_name', CARD_LINE_PLACEHOLDER], ['card_line_short', CARD_LINE_PLACEHOLDER]].map(([key, value]) => ({ key, value }));
  assert.ok(checkRows(ph).some((p) => /placeholder/.test(p)), 'a placeholder row = fail');
  assert.ok(!checkRows([]).some((p) => /placeholder/.test(p)), 'the shipped default name passes');
  const rows = [['card_line_name', 'Real Name'], ['card_line_short', 'Real'], ...Object.entries(FACTS)].map(([key, value]) => ({ key, value }));
  assert.ok(checkRows(rows).some((p) => /email/.test(p)));
  assert.deepEqual(checkRows(rows, { OWNER_EMAIL: 'owner@example.com' }), []);
});

test('the admin queue shows the "before you open" list while the placeholder is set, and not after it is renamed', async () => {
  const env = await makeEnv(); const cookie = await login(env);
  await env.DB.prepare("INSERT OR REPLACE INTO settings(key,value) VALUES('card_line_name',?),('card_line_short',?)").bind(CARD_LINE_PLACEHOLDER, CARD_LINE_PLACEHOLDER).run();
  const q1 = await text(await req(env, 'GET', '/admin', { cookie }));
  assert.match(q1, /Before you open the shop/); assert.match(q1, /placeholder name/);
  await env.DB.prepare("INSERT OR REPLACE INTO settings(key,value) VALUES('card_line_name','Real Name'),('card_line_short','Real')").run();
  const q2 = await text(await req(env, 'GET', '/admin', { cookie }));
  assert.doesNotMatch(q2, /placeholder name/);
});
