// Launch check: fails (exit 1) while anything must still change before the shop is public, above all the card line's
// placeholder name. Reads the real Settings rows from D1 through wrangler.
//   node scripts/launch-check.mjs            (local database)
//   node scripts/launch-check.mjs --remote   (the live database, after deploy; set OWNER_EMAIL in the environment if the
//                                             owner email lives in the Worker secret rather than in Settings)
// A database that cannot be read is "unknown" and fails: it never passes by default.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DEFAULT_SETTINGS, launchProblems } from '../src/lib/config.js';

export function checkRows(rows, env = {}) {
  const S = { ...DEFAULT_SETTINGS, ...Object.fromEntries(rows.map((r) => [r.key, r.value])) };
  if (!S.owner_email && env.OWNER_EMAIL) S.owner_email = env.OWNER_EMAIL;
  return launchProblems(S);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const where = process.argv.includes('--remote') ? '--remote' : '--local';
  const r = spawnSync('npx', ['wrangler', 'd1', 'execute', 'DB', where, '--json', '--command', 'SELECT key, value FROM settings'], { encoding: 'utf8' });
  let rows;
  try { rows = JSON.parse(r.stdout)[0].results; } catch { rows = null; }
  if (r.status !== 0 || !Array.isArray(rows)) { console.error('LAUNCH CHECK UNKNOWN: could not read the Settings table.\n' + (r.stderr || '').slice(0, 400)); process.exit(2); }
  const problems = checkRows(rows, process.env);
  if (problems.length) { console.error('NOT READY TO LAUNCH:\n- ' + problems.join('\n- ')); process.exit(1); }
  console.log('Launch check passed.');
}
