// The journeys file is the list of what a customer must be able to do. This test fails if a journey could
// write something (no stop_before as the last step), if a site has no must journey, or if the file is unreadable.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const cfg = JSON.parse(readFileSync(new URL('../journeys.json', import.meta.url), 'utf8'));

test('every journey ends at a stop_before, so the walk never writes', () => {
  assert.ok(cfg.journeys.length >= 4);
  for (const j of cfg.journeys) {
    const last = j.steps[j.steps.length - 1];
    assert.ok(last && typeof last.stop_before === 'string' && last.stop_before.length > 2, `${j.id} must end at stop_before`);
    assert.equal(j.steps.filter((s) => 'stop_before' in s).length, 1, `${j.id} has exactly one stop_before`);
  }
});

test('each site has a must-have journey and every journey names a real site', () => {
  for (const site of Object.keys(cfg.sites)) {
    assert.ok(cfg.journeys.some((j) => j.site === site && j.must === true), `${site} needs a must journey`);
  }
  for (const j of cfg.journeys) assert.ok(cfg.sites[j.site], `${j.id} names an unknown site ${j.site}`);
});

test('the caller workflow points at the shared journeys workflow and the config', () => {
  const y = readFileSync(new URL('../.github/workflows/journeys.yml', import.meta.url), 'utf8');
  assert.match(y, /uses: seq23\/seq-bin\/\.github\/workflows\/journeys\.yml@v1/);
  assert.match(y, /config: journeys\.json/);
});
