// Add the "Product pictures" section to the LIVE AI Disclosure as a NEW policy version (her earlier text and edits are kept; history is never rewritten).
//   CFB=<Brittny-only wrangler wrapper> node scripts/policy-pictures-prod.mjs        dry run
//   CFB=... node scripts/policy-pictures-prod.mjs --go                                write
// Touches only `policies` (slug ai) and one new `policy_versions` row. Idempotent: if the line is already there it does nothing.
import { execFileSync } from 'node:child_process';
const DB = 'taylor-made-milestones';
const GO = process.argv.includes('--go');
const LINE = 'Some product pictures are computer-made samples. We are replacing them with photos of our real work.';
const die = (m) => { console.error('STOP: ' + m); process.exit(1); };
const CFB = process.env.CFB || die('set CFB to the Brittny-only wrangler wrapper.');
const q = (s) => "'" + String(s).replace(/'/g, "''") + "'";
function d1(sql) {
  const out = execFileSync(CFB, ['d1', 'execute', DB, '--remote', '--json', '--command', sql], { encoding: 'utf8', maxBuffer: 20 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
  const r = JSON.parse(out.slice(out.indexOf('[')))[0];
  if (!r || r.success !== true) throw new Error('D1 did not report success');
  return r.results || [];
}
let row;
try { row = d1("SELECT title, body_md, version FROM policies WHERE slug='ai'")[0]; } catch (e) { die('could not read the live policy (' + e.message + ')'); }
if (!row) { console.log('The live AI Disclosure is not stored yet: it will be created from seed/policies/ai.md, which already has the line. Nothing to do.'); process.exit(0); }
if (row.body_md.includes(LINE)) { console.log(`Already there (version ${row.version}). Nothing to do.`); process.exit(0); }
const body = row.body_md.replace(/\s+$/, '') + '\n\n### Product pictures\n' + LINE + '\n';
const v = row.version + 1;
const day = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Chicago' });
const now = new Date().toISOString();
console.log(`${GO ? 'WRITE' : 'DRY RUN'}: AI Disclosure version ${row.version} -> ${v}, adds a "Product pictures" section (${body.length - row.body_md.length} characters).`);
if (!GO) process.exit(0);
d1(`INSERT INTO policy_versions(slug,version,title,body_md,saved_at,effective_date,note) VALUES('ai',${v},${q(row.title)},${q(body)},${q(now)},${q(day)},'Added product pictures line'); UPDATE policies SET body_md=${q(body)}, version=${v}, updated_at=${q(now)}, effective_date=${q(day)} WHERE slug='ai'`);
console.log('done.');
