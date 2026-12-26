// A text box written without type= gets the site's text-box style, the same as type="text" (26 Dec 2026: the order
// number box on Find my order was a tiny browser default, because the style listed types only).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = (f) => readFileSync(new URL(`../public/css/${f}`, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const selectors = (f) => [...css(f).matchAll(/([^{}]+)\{[^}]*\}/g)].map((m) => m[1].split(',').map((s) => s.trim()));

for (const [file, scope] of [['app.css', ''], ['heavenly.css', '.heavenly ']]) {
  test(`${file}: every rule that styles text boxes also styles one with no type`, () => {
    const rules = selectors(file).filter((s) => s.includes(`${scope}input[type=text]`));
    assert.ok(rules.length > 0, 'the text box rule was found');
    for (const s of rules) assert.ok(s.includes(`${scope}input:not([type])`), s.join(', '));
  });
}
