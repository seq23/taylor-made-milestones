// Mutation proof: for each money or private-data check, break the fix on purpose, run the test that guards it, and
// require it to go RED. The source file is always restored. Usage: node scripts/mutation-proof.mjs [id ...]
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const list = JSON.parse(readFileSync(new URL('./mutations.json', import.meta.url), 'utf8'));
const only = process.argv.slice(2);
const rows = [];
let bad = 0;
for (const m of list) {
  if (only.length && !only.includes(m.id)) continue;
  const path = new URL('../' + m.file, import.meta.url);
  const original = readFileSync(path, 'utf8');
  let mutated = original;
  for (const e of m.edits) {
    if (!mutated.includes(e.find)) { rows.push([m.id, 'BAD MUTATION (text not found)', e.find.slice(0, 50)]); bad++; mutated = null; break; }
    mutated = e.all ? mutated.split(e.find).join(e.replace) : mutated.replace(e.find, () => e.replace);
  }
  if (mutated === null) continue;
  try {
    writeFileSync(path, mutated);
    const r = spawnSync('node', ['--test', '--test-concurrency=1', '--test-timeout=60000', '--test-reporter=dot', '--test-name-pattern=' + m.test, m.files || 'test/'], { cwd: new URL('../', import.meta.url).pathname, encoding: 'utf8', timeout: 120000 });
    const red = r.status !== 0;
    if (!red) bad++;
    rows.push([m.id, red ? 'RED (good)' : 'GREEN (the test proves nothing)', m.fix]);
  } finally { writeFileSync(path, original); }
}
for (const r of rows) console.log(r.join(' | '));
console.log(bad ? `\n${bad} mutation(s) NOT caught` : `\nall ${rows.length} mutations caught`);
process.exit(bad ? 1 : 0);
