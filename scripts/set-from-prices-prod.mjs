// Puts a "from" price on the five quote-only products of the LIVE shop (the admin Products form does the same one at a time).
//
//   CFB=<Brittny-only wrangler wrapper> node scripts/set-from-prices-prod.mjs         dry run: reads remote D1, prints what it would set
//   CFB=... node scripts/set-from-prices-prod.mjs --go                                  write
//
// Touches ONLY items.config_json of these slugs, ONLY while the item is still quote-only and has no "from" yet, and ONLY the one key
// `from` (json_set). A price Brittny already typed, a product she turned into a priced one, orders and customers are never touched.
// Idempotent: a second run changes nothing. Where each number comes from (pricing.md, 18 Dec 2026):
//   funeral-programs        $155  50 programs with design included (program design $75 + printing), more quoted (coordinator, audit 19 Dec)
//   memorial-keepsake-set   $25   license plate $25, easel print $25, pillow $35 (pricing.md row 68)
//   photo-magnets           $15   the quote calculator's floor for one small magnet (cost $1.50, 5 min -> $4.88 -> first charm price)
//   party-decor             $65   calculator floor: $8 vendor print, 15 min, $35 custom design fee -> $65  (assumed cost: she confirms)
//   custom-outfits          $65   calculator floor: $7 blank, 20 min, $35 custom design fee -> $65          (assumed cost: she confirms)
// The last two use assumed costs: she changes either in Products (If quote only: "from" price) and this script never overwrites her.
import { execFileSync } from 'node:child_process';

export const FROM = [
  ['funeral-programs', 15500, '50 programs, design included; more quoted'],
  ['memorial-keepsake-set', 2500, 'license plate $25, easel print $25, pillow $35'],
  ['photo-magnets', 1500, 'one photo magnet; more quoted'],
  ['party-decor', 6500, 'a custom piece; the exact price depends on what you need'],
  ['custom-outfits', 6500, 'one custom outfit; sets and groups quoted'],
];
export const UPDATE_SQL = "UPDATE items SET config_json=json_set(config_json,'$.from',json(?)) WHERE slug=? AND kind<>'checkout' AND json_extract(config_json,'$.from') IS NULL";
export const plan = (rows) => FROM.map(([slug, cents, note]) => {
  const r = rows.find((x) => x.slug === slug);
  if (!r) return { slug, skip: 'not in the shop' };
  if (r.kind === 'checkout') return { slug, skip: 'now a priced product, left alone' };
  let cfg; try { cfg = JSON.parse(r.config_json || '{}'); } catch { return { slug, skip: 'config unreadable, left alone' }; }
  if (cfg.from) return { slug, skip: 'already has a "from" price, left alone' };
  return { slug, set: { cents, note } };
});

if (import.meta.url === `file://${process.argv[1]}`) {
  const GO = process.argv.includes('--go'); const CFB = process.env.CFB || '';
  const die = (m) => { console.error('STOP: ' + m); process.exit(1); };
  if (!CFB) die('set CFB to the wrangler wrapper');
  const q = (s) => "'" + String(s).replace(/'/g, "''") + "'";
  const d1 = (sql) => { const out = execFileSync(CFB, ['d1', 'execute', 'taylor-made-milestones', '--remote', '--json', '--command', sql], { encoding: 'utf8' }); const r = JSON.parse(out.slice(out.indexOf('[')))[0]; if (!r || r.success !== true) die('D1 did not report success'); return r.results || []; };
  const rows = d1(`SELECT slug, kind, config_json FROM items WHERE slug IN (${FROM.map(([s]) => q(s)).join(',')})`);
  const steps = plan(rows);
  for (const s of steps) console.log(s.set ? `${GO ? 'SET ' : 'WOULD SET '}${s.slug}: from $${s.set.cents / 100} (${s.set.note})` : `skip ${s.slug}: ${s.skip}`);
  if (GO) for (const s of steps.filter((x) => x.set)) {
    d1(UPDATE_SQL.replace('json(?)', `json(${q(JSON.stringify(s.set))})`).replace('slug=?', `slug=${q(s.slug)}`));
  }
  if (GO) { const back = d1(`SELECT slug, json_extract(config_json,'$.from.cents') c FROM items WHERE slug IN (${FROM.map(([s]) => q(s)).join(',')})`); for (const s of steps.filter((x) => x.set)) if (!back.some((b) => b.slug === s.slug && b.c === s.set.cents)) die(`read-back failed for ${s.slug}`); console.log('read back: ok'); }
}
