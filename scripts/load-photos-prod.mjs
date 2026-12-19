// Put the AI product photos on the LIVE shop: each image goes into the R2 bucket under the app's own key scheme
// (product/<12 random bytes, base64url>.jpg, as src/routes/products.js does) and the item row's photo_key is set.
//
//   CFB=<Brittany-only wrangler wrapper> node scripts/load-photos-prod.mjs            dry run (reads remote D1 only)
//   CFB=... node scripts/load-photos-prod.mjs --go                                     write
//   flags: --dir <photos dir> (default ../photos/ai)   --only <slug>   --replace-existing
//
// What it touches: the R2 objects it creates, and `items.photo_key` for one slug at a time. Never orders, customers,
// settings or any other table. An item that already has a photo (Brittany's own upload) is skipped unless
// --replace-existing. If the remote read fails the run stops (nothing is guessed); if the row update fails the object it
// just wrote is deleted again. No token or secret is read or printed here: all Cloudflare calls go through $CFB.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { items } from '../seed/catalog.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const DB = 'taylor-made-milestones';
const BUCKET = 'taylor-made-milestones-files';
const MAX_BYTES = 5 * 1024 * 1024;
const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,80}$/;
const KEY_RE = /^product\/[A-Za-z0-9_-]{16}\.jpg$/;

const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };
const GO = flag('--go');
const REPLACE = flag('--replace-existing');
const ONLY = opt('--only');
const DIR = resolve(opt('--dir') || join(here, '..', '..', 'photos', 'ai'));
const die = (m) => { console.error('STOP: ' + m); process.exit(1); };

const CFB = process.env.CFB || die('set CFB to the Brittany-only wrangler wrapper (never the global wrangler).');
const cf = (a) => execFileSync(CFB, a, { encoding: 'utf8', maxBuffer: 20 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
// D1 results come back as JSON, possibly after wrangler banner lines.
function d1(sql) {
  const out = cf(['d1', 'execute', DB, '--remote', '--json', '--command', sql]);
  const parsed = JSON.parse(out.slice(out.indexOf('[')));
  const r = parsed[0];
  if (!r || r.success !== true) throw new Error('D1 did not report success');
  return r;
}

// 1. The local photos: only catalog slugs, real JPEGs, a sane size.
if (!existsSync(DIR)) die(`photo folder not found: ${DIR}`);
const catalog = new Set(items.map((i) => i.slug));
const local = new Map();
for (const f of readdirSync(DIR)) {
  if (!f.endsWith('.jpg')) continue;
  const slug = f.slice(0, -4);
  if (!catalog.has(slug) || !SLUG_RE.test(slug)) { console.log(`skip ${f}: not a catalog item`); continue; }
  const size = statSync(join(DIR, f)).size;
  const head = readFileSync(join(DIR, f)).subarray(0, 3);
  if (!(head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff)) { console.log(`skip ${slug}: not a JPEG`); continue; }
  if (size > MAX_BYTES || size < 1000) { console.log(`skip ${slug}: ${size} bytes is outside 1 KB to 5 MB`); continue; }
  local.set(slug, join(DIR, f));
}
if (ONLY && !local.has(ONLY)) die(`no usable photo for --only ${ONLY}`);

// 2. The live rows (read only). A failed read is "unknown": stop.
let rows;
try { rows = d1('SELECT slug, photo_key FROM items').results; }
catch (e) { die('could not read the live items table, so nothing is known and nothing was written (' + String(e.message).split('\n')[0] + ')'); }
if (!Array.isArray(rows) || rows.length === 0) die('the live items table came back empty; refusing to guess.');
const live = new Map(rows.map((r) => [r.slug, r.photo_key || null]));

// 3. The plan.
const plan = [];
for (const [slug, file] of local) {
  if (ONLY && slug !== ONLY) continue;
  if (!live.has(slug)) { console.log(`skip ${slug}: no such item on the live shop`); continue; }
  const old = live.get(slug);
  if (old && !REPLACE) { console.log(`skip ${slug}: already has a photo (use --replace-existing to swap it)`); continue; }
  if (old && !KEY_RE.test(old)) { console.log(`skip ${slug}: its current photo key looks unusual, left alone`); continue; }
  plan.push({ slug, file, old });
}
console.log(`${GO ? 'WRITE' : 'DRY RUN'}: ${plan.length} photo(s) to load, ${live.size} live items, ${local.size} local photos.`);
if (!GO) {
  for (const p of plan) console.log(`  would load ${p.slug}${p.old ? ' (replacing ' + p.old + ')' : ''}`);
  console.log('Nothing was written. Re-run with --go to write.');
  process.exit(0);
}

// 4. Write: object first, then the row; if the row fails, remove the object we just wrote.
let ok = 0, failed = 0;
for (const p of plan) {
  const key = `product/${randomBytes(12).toString('base64url')}.jpg`;
  if (!KEY_RE.test(key)) { console.log(`FAIL ${p.slug}: generated key looked wrong`); failed++; continue; }
  try {
    cf(['r2', 'object', 'put', `${BUCKET}/${key}`, '--file', p.file, '--content-type', 'image/jpeg', '--remote', '--force']);
  } catch (e) { console.log(`FAIL ${p.slug}: upload failed (${String(e.message).split('\n')[0]})`); failed++; continue; }
  try {
    const guard = p.old ? `photo_key = '${p.old}'` : 'photo_key IS NULL';
    const r = d1(`UPDATE items SET photo_key = '${key}' WHERE slug = '${p.slug}' AND ${guard}`);
    if (r.meta?.changes !== 1) throw new Error(`expected 1 row changed, got ${r.meta?.changes}`);
  } catch (e) {
    console.log(`FAIL ${p.slug}: row not updated (${String(e.message).split('\n')[0]}); removing the new object`);
    try { cf(['r2', 'object', 'delete', `${BUCKET}/${key}`, '--remote']); } catch { console.log(`  could not remove ${key}: orphan left in the bucket`); }
    failed++; continue;
  }
  if (p.old) { try { cf(['r2', 'object', 'delete', `${BUCKET}/${p.old}`, '--remote']); } catch { console.log(`  old object ${p.old} left in the bucket`); } }
  console.log(`OK ${p.slug} -> ${key}`);
  ok++;
}
console.log(`${ok} loaded, ${failed} failed.`);
process.exit(failed ? 1 : 0);
