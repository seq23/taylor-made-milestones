// Move the LIVE shop's products into the new groups (src/lib/catalog-layout.js is the one source). Idempotent: a second run changes nothing.
//
//   CFB=<Brittny-only wrangler wrapper> node scripts/regroup-prod.mjs         dry run: reads remote D1, prints every change, writes nothing
//   CFB=... node scripts/regroup-prod.mjs --go                                  write (apply migration 0004 first: it adds categories.blurb)
//
// Touches ONLY `categories` (name, blurb, sort, active, market_high_cents; adds a missing group) and `items.category` / `items.sort`.
// Never orders, customers, settings, photos or any row's deletion. A live product the layout does not know (one Brittny added) is
// left where it is, except one sitting in a retired group, which moves where LEGACY_ANCHORS says so it does not vanish. If a read fails the
// run stops. After writing it reads back and stops (exit 1) if any active product is left in a missing or retired group.
import { execFileSync } from 'node:child_process';
import { GROUPS, LEGACY_ANCHORS, groupOf, itemSort } from '../src/lib/catalog-layout.js';

const DB = 'taylor-made-milestones';
const GO = process.argv.includes('--go');
const die = (m) => { console.error('STOP: ' + m); process.exit(1); };
const CFB = process.env.CFB || '';
const q = (s) => "'" + String(s).replace(/'/g, "''") + "'";
const cf = (a) => execFileSync(CFB, a, { encoding: 'utf8', maxBuffer: 20 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
function d1(sql) {
  const out = cf(['d1', 'execute', DB, '--remote', '--json', '--command', sql]);
  const r = JSON.parse(out.slice(out.indexOf('[')))[0];
  if (!r || r.success !== true) throw new Error('D1 did not report success');
  return r.results || [];
}

export function plan(cats, items) {
  const sql = []; const log = [];
  const haveCat = new Map(cats.map((c) => [c.slug, c]));
  const hasBlurb = cats.length > 0 && 'blurb' in cats[0];
  for (const g of GROUPS) {
    const c = haveCat.get(g.slug);
    if (!c) {
      log.push(`+ new group ${g.slug} "${g.name}" (sort ${g.sort})`);
      sql.push(`INSERT OR IGNORE INTO categories(slug,name,sort,active,market_high_cents,blurb) VALUES(${q(g.slug)},${q(g.name)},${g.sort},${g.active},${g.market_high_cents},${q(g.blurb)})`);
    }
    if (!c || c.name !== g.name || c.sort !== g.sort || c.active !== g.active || c.market_high_cents !== g.market_high_cents || (hasBlurb && c.blurb !== g.blurb)) {
      if (c) log.push(`~ group ${g.slug}: "${c.name}" sort ${c.sort} active ${c.active}  ->  "${g.name}" sort ${g.sort} active ${g.active}`);
      sql.push(`UPDATE categories SET name=${q(g.name)},sort=${g.sort},active=${g.active},market_high_cents=${g.market_high_cents},blurb=${q(g.blurb)} WHERE slug=${q(g.slug)}`);
    }
  }
  const unplaced = [];
  for (const it of items) {
    let cat = groupOf[it.slug]; let sort = itemSort[it.slug];
    if (!cat) { if (LEGACY_ANCHORS[it.category]) { cat = LEGACY_ANCHORS[it.category]; sort = it.sort; } else { unplaced.push(it); continue; } }
    if (it.category !== cat || (sort !== it.sort)) {
      log.push(`~ item ${it.slug}: ${it.category}/${it.sort}  ->  ${cat}/${sort}`);
      sql.push(`UPDATE items SET category=${q(cat)},sort=${sort} WHERE slug=${q(it.slug)}`);
    }
  }
  const liveSlugs = new Set(items.map((i) => i.slug));
  const missing = Object.keys(groupOf).filter((s) => !liveSlugs.has(s));
  return { sql, log, unplaced, missing, hasBlurb };
}

if (process.argv[1] && process.argv[1].endsWith('regroup-prod.mjs')) {
  if (!CFB) die('set CFB to the Brittny-only wrangler wrapper (never the global wrangler).');
  let cats, items;
  try {
    cats = d1('SELECT * FROM categories');
    items = d1('SELECT slug,category,sort,active FROM items');
  } catch (e) { die('could not read the live shop (' + e.message + '); nothing changed.'); }
  const p = plan(cats, items);
  console.log(`${GO ? 'WRITE' : 'DRY RUN'}: ${cats.length} groups, ${items.length} products read`);
  p.log.forEach((l) => console.log(l));
  if (!p.hasBlurb) console.log('! categories.blurb is missing live: apply migration 0004 before --go');
  if (p.unplaced.length) console.log('= left where they are (not in the layout): ' + p.unplaced.map((i) => `${i.slug}(${i.category})`).join(', '));
  if (p.missing.length) console.log('= in the layout but not live: ' + p.missing.join(', '));
  console.log(`${p.sql.length} statement(s) to run`);
  if (!GO) { console.log('dry run only; nothing written. Add --go to write.'); process.exit(0); }
  if (!p.hasBlurb) die('migration 0004 not applied; refusing to write.');
  if (p.sql.length) d1(p.sql.join('; '));
  const catsAfter = d1('SELECT slug,active FROM categories');
  const live = new Map(catsAfter.map((c) => [c.slug, c.active]));
  const stranded = d1('SELECT slug,category FROM items WHERE active=1').filter((i) => live.get(i.category) !== 1);
  if (stranded.length) die('products left in a missing or retired group: ' + stranded.map((i) => i.slug).join(', '));
  console.log('done: every active product is in an active group.');
}
