// Owner ruling 18 Dec 2026: "the color scheme on that site is going to be pink and white and gold" (no blue on Heavenly Hello).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const hue = (hex) => {
  let h = hex.slice(1); if (h.length === 3) h = [...h].map((c) => c + c).join('');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  if (d < 0.03) return null; // greys and whites have no hue worth judging
  const H = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (H * 60 + 360) % 360;
};

test('Heavenly Hello CSS has no blue colour (pink, white and gold only)', () => {
  const css = fs.readFileSync(new URL('../public/css/heavenly.css', import.meta.url), 'utf8');
  const hexes = css.match(/#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b/g) || [];
  const rgbs = [...css.matchAll(/rgba?\((\d+),\s*(\d+),\s*(\d+)/g)].map((m) => '#' + m.slice(1, 4).map((n) => Number(n).toString(16).padStart(2, '0')).join(''));
  const blue = [...hexes, ...rgbs].filter((c) => { const h = hue(c); return h !== null && h >= 180 && h <= 260; });
  assert.deepEqual(blue, [], `blue colours on Heavenly Hello: ${blue.join(', ')}`);
});

test('the admin stylesheet has no blue colour (Taylor-Made black and pink, Heavenly Hello pink, white and gold)', () => {
  const css = fs.readFileSync(new URL('../public/css/admin.css', import.meta.url), 'utf8');
  const blue = (css.match(/#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b/g) || []).filter((c) => { const h = hue(c); return h !== null && h >= 180 && h <= 260; });
  assert.deepEqual(blue, [], `blue colours in admin.css: ${blue.join(', ')}`);
});
