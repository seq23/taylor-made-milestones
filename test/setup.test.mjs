// A fresh machine: migrations, seed and the demo orders all load into an empty database, and nothing refers to a
// deposit or balance column (full payment only). Mirrors `npm run setup`.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { makeEnv, disposeAll } from './helper.mjs';

after(() => disposeAll());
const sqlOf = (rel) => readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const stmts = (sql) => sql.split(/;\s*(?:\n|$)/).map((s) => s.replace(/^\s*--.*$/gm, '').trim()).filter(Boolean);

test('npm run setup works on an empty database: demo.sql loads after migrations and seed', async () => {
  const env = await makeEnv();
  for (const s of stmts(sqlOf('seed/demo.sql'))) await env.DB.prepare(s).run();
  const rows = (await env.DB.prepare("SELECT public_id, total_cents, paid_at FROM orders WHERE public_id LIKE 'TMM-DEMO%'").all()).results;
  // all four load: a demo row whose item slug is no longer in the catalog would be silently skipped
  assert.deepEqual(rows.map((r) => r.public_id).sort(), ['TMM-DEMO01', 'TMM-DEMO02', 'TMM-DEMO03', 'TMM-DEMOC1']);
  assert.ok(rows.filter((r) => /DEMO0[12]/.test(r.public_id)).every((r) => r.total_cents > 0 && r.paid_at));
});

test('no deposit or balance column anywhere: the orders table, the seed and the source are full-payment only', async () => {
  const env = await makeEnv();
  const cols = (await env.DB.prepare('PRAGMA table_info(orders)').all()).results.map((c) => c.name);
  assert.ok(!cols.some((c) => /deposit|balance/.test(c)), cols.join(','));
  for (const dir of ['src/routes', 'src/lib']) for (const f of readdirSync(new URL('../' + dir + '/', import.meta.url)).filter((x) => x.endsWith('.js'))) {
    assert.ok(!/deposit_cents|balance_cents/.test(sqlOf(`${dir}/${f}`)), `${dir}/${f} still names a deposit or balance column`);
  }
  assert.ok(!/deposit_cents|balance_cents/.test(sqlOf('seed/demo.sql')));
});
