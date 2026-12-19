// Two small jobs the search-loop engine runs around its own work (called from the caller workflows):
//   node scripts/search-loop-prep.mjs reserved   -> writes each site's reserved-titles.json from landing-content.js,
//                                                   so the engine never writes a question page that repeats a landing page.
//   node scripts/search-loop-prep.mjs index      -> writes public/_q/<site>/index.json from the question pages on disk,
//                                                   which the Worker reads for the /questions/ list and the sitemap.
// `--check` (reserved) exits 1 when the files on disk are not what landing-content.js says.
import fs from 'node:fs';
import path from 'node:path';
import { HH_PAGES, TMM_PAGES } from '../src/lib/landing-content.js';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const SITES = { hh: HH_PAGES, tmm: TMM_PAGES };

export const reservedFor = (site) => JSON.stringify(SITES[site].map((p) => ({ route: '/' + p.slug, title: p.title })), null, 2) + '\n';

const dec = (s) => s.replace(/&(amp|lt|gt|quot|#39|apos);/g, (m, n) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", apos: "'" }[n]));

// One entry per page folder that holds an index.html with a title and a canonical link. A folder that does not is skipped, never listed.
export function buildIndex(site, root = ROOT) {
  const dir = path.join(root, 'public/_q', site, 'questions');
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const slug of fs.readdirSync(dir).sort()) {
    const file = path.join(dir, slug, 'index.html');
    if (!/^[a-z0-9][a-z0-9-]{0,100}$/.test(slug) || !fs.existsSync(file)) continue;
    const h = fs.readFileSync(file, 'utf8');
    const title = h.match(/<title>([^<]+)<\/title>/)?.[1];
    const mod = h.match(/"dateModified":"(\d{4}-\d{2}-\d{2})/)?.[1] || h.match(/<time datetime="(\d{4}-\d{2}-\d{2})/)?.[1];
    if (!title || !mod) continue;
    out.push({ slug, title: dec(title), lastmod: mod });
  }
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [cmd, flag] = process.argv.slice(2);
  if (cmd === 'reserved') {
    let bad = 0;
    for (const site of Object.keys(SITES)) {
      const file = path.join(ROOT, 'data', `search-loop-${site}`, 'reserved-titles.json');
      if (flag === '--check') { if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== reservedFor(site)) { console.error(`STALE ${file}`); bad = 1; } }
      else { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, reservedFor(site)); }
    }
    process.exit(bad);
  } else if (cmd === 'index') {
    for (const site of Object.keys(SITES)) {
      const list = buildIndex(site);
      const file = path.join(ROOT, 'public/_q', site, 'index.json');
      if (!list.length && !fs.existsSync(path.dirname(file))) continue;
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify({ pages: list }, null, 2) + '\n');
      console.log(`${site}: ${list.length} question pages`);
    }
  } else { console.error('usage: search-loop-prep.mjs reserved [--check] | index'); process.exit(2); }
}
