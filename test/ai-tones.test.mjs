// The card form's tone choices and the AI prompt read ONE list (hostile review 19 Dec 2026: the default "warm" had no prompt rule,
// and "gentle", meaning no religion, still got Heaven framing).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SYSTEM_PROMPT, TONES, TONE_LABELS } from '../src/lib/ai.js';

test('every tone the form offers has a rule in the prompt, and the form offers only those', () => {
  assert.deepEqual(Object.keys(TONE_LABELS).sort(), Object.keys(TONES).sort());
  for (const k of Object.keys(TONES)) assert.ok(SYSTEM_PROMPT.includes(`"${k}" (`), `prompt has a rule for ${k}`);
});

test('the gentle tone forbids Heaven and afterlife framing', () => {
  assert.match(SYSTEM_PROMPT, /when it is "gentle", never mention Heaven/);
  assert.match(TONES.gentle, /no religion or afterlife/);
});

import { clarityMaskPath } from '../src/lib/clarity.js';
test('product pages, where photos are uploaded and previewed, are masked from Clarity', () => {
  assert.ok(clarityMaskPath('/shop/memorial-buttons'));
  assert.ok(!clarityMaskPath('/shop'), 'the shop list itself has nothing personal');
});
