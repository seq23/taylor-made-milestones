// Tell Bing and the other IndexNow engines about new or changed pages (docs: https://www.indexnow.org/documentation).
// Run from a person's machine after a deploy: node scripts/indexnow.mjs heavenlyhello.co [/path ...]   (no paths = every landing page)
// The key file must already be live at https://<host>/<key>.txt (src/routes/seo.js serves it). A failure here is reported, never fatal to the site.
import { HH_PAGES, TMM_PAGES } from '../src/lib/landing-content.js';
import { INDEXNOW_KEY, INDEXNOW_ENDPOINT } from '../src/lib/indexnow.js';

const [host, ...paths] = process.argv.slice(2);
const hosts = { 'heavenlyhello.co': HH_PAGES, 'taylormademilestones.com': TMM_PAGES };
if (!hosts[host]) { console.error(`usage: node scripts/indexnow.mjs <${Object.keys(hosts).join('|')}> [/path ...]`); process.exit(2); }
const list = (paths.length ? paths : ['/', ...hosts[host].map((p) => `/${p.slug}`)]).map((p) => `https://${host}${p}`);

const key = await fetch(`https://${host}/${INDEXNOW_KEY}.txt`).then((r) => r.text()).catch(() => '');
if (key.trim() !== INDEXNOW_KEY) { console.error(`the key file is not live at https://${host}/${INDEXNOW_KEY}.txt; deploy first`); process.exit(1); }
const res = await fetch(INDEXNOW_ENDPOINT, { method: 'POST', headers: { 'content-type': 'application/json; charset=utf-8' }, body: JSON.stringify({ host, key: INDEXNOW_KEY, keyLocation: `https://${host}/${INDEXNOW_KEY}.txt`, urlList: list }) }).catch((e) => ({ status: 0, statusText: String(e) }));
console.log(`${host}: ${list.length} urls, IndexNow answered ${res.status} ${res.statusText || ''}`.trim());
process.exit(res.status === 200 || res.status === 202 ? 0 : 1);
