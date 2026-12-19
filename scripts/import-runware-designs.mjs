// Loads the 100 Runware designs: art to R2 (print size + previews + Spanish), then one idempotent SQL file for D1.
// Usage: node scripts/import-runware-designs.mjs <designs/ai folder> <out dir> [--upload]
// Without --upload it only writes <out dir>/library.sql and a checklist. With --upload it also puts every file in R2 through the
// owner's wrangler wrapper (the CFB env var names it), remote, one at a time, a re-run overwrites with the same bytes.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { RUNWARE_CATALOG } from '../src/lib/runware-catalog.js';
import { artKeys, librarySql } from '../src/lib/library.js';

const [dir, out] = process.argv.slice(2); const upload = process.argv.includes('--upload');
if (!dir || !out) { console.error('usage: import-runware-designs.mjs <designs/ai> <out dir> [--upload]'); process.exit(2); }
const catalog = JSON.parse(readFileSync(join(dir, 'catalog.json'), 'utf8'));
const byId = new Map(catalog.map((d) => [d.id, d]));
const files = []; // [local path, r2 key]
for (const [cid] of RUNWARE_CATALOG) {
  const d = byId.get(cid); if (!d) { console.error('catalog.json has no', cid); process.exit(1); }
  const k = artKeys(cid);
  for (const [local, key] of [[d.en.front, k.front], [d.en.back, k.back], [d.en.front_preview, k.previewFront], [d.en.back_preview, k.previewBack], [d.es.front, k.esFront], [d.es.back, k.esBack], [d.es.front_preview, k.esPreviewFront], [d.es.back_preview, k.esPreviewBack]]) {
    const p = join(dir, local); if (!existsSync(p)) { console.error('missing file', p); process.exit(1); }
    files.push([p, key]);
  }
}
mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'library.sql'), librarySql());
console.log(`${files.length} files for ${RUNWARE_CATALOG.length} designs; SQL at ${join(out, 'library.sql')}`);
if (!upload) process.exit(0);
const cfb = process.env.CFB; if (!cfb) { console.error('set CFB to the wrangler wrapper path'); process.exit(2); }
const bucket = process.env.R2_BUCKET || 'taylor-made-milestones-files';
let done = 0, failed = 0, next = 0; // putting the same bytes under the same key again is harmless, so a re-run just repeats
const run = (p, key) => new Promise((resolve) => {
  const c = spawn(cfb, ['r2', 'object', 'put', `${bucket}/${key}`, '--file', p, '--content-type', 'image/png', '--remote'], { stdio: ['ignore', 'ignore', 'pipe'] });
  let err = ''; c.stderr.on('data', (d) => { err = (err + d).slice(-200); });
  c.on('close', (code) => resolve(code === 0 ? null : err));
});
const worker = async () => { while (next < files.length && !failed) { const [p, key] = files[next++]; let e = await run(p, key); for (let t = 0; e !== null && t < 3; t++) e = await run(p, key); /* a network blip: up to three more tries */ if (e !== null) { failed++; console.error('FAILED', key, e); } else if (++done % 25 === 0) console.log(`uploaded ${done}`); } };
await Promise.all(Array.from({ length: Number(process.env.UPLOADS || 8) }, worker)); // eight at a time: one wrangler call per file is slow
if (failed) process.exit(1);
console.log(`R2 done: uploaded ${done}`);
