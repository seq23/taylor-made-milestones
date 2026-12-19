// The Heavenly Hello library of 100 Runware card designs: where its art lives, how it loads (once, never twice), and what the public
// gallery reads (live designs from card_designs; the built-in catalog only when the table cannot be read or has never been loaded).
import { RUNWARE_CATALOG } from './runware-catalog.js';
import { galleryDesigns, occasionList } from './designs.js';
import { nowIso } from './util.js';
import { parseSetup } from './printsetup.js';

export const LIB_STYLES = { elegant: 'Elegant', minimal: 'Minimal', 'busy-fun': 'Busy and fun', floral: 'Floral', urban: 'Urban', vintage: 'Vintage', faith: 'Faith' };
// Occasions the shop has no row for yet (extras): shown with a name, never a slug.
export const OCC_EXTRA = { kwanzaa: 'Kwanzaa', hanukkah: 'Hanukkah', 'lunar-new-year': 'Lunar New Year', 'dia-de-los-muertos': 'D\u00eda de los Muertos', diwali: 'Diwali', juneteenth: 'Juneteenth', 'eid-al-fitr': 'Eid al-Fitr', ramadan: 'Ramadan', 'rosh-hashanah': 'Rosh Hashanah', 'dia-de-las-madres': 'D\u00eda de las Madres', 'dia-del-padre': 'D\u00eda del Padre', quinceanera: 'Quincea\u00f1era', graduation: 'Graduation', 'heavenly-birthday': 'Heavenly birthday' };
export const occasionLabel = (slug, names = {}) => names[slug] || OCC_EXTRA[slug] || String(slug).replace(/-/g, ' ');
export const CATALOG_ID = /^[a-z0-9][a-z0-9-]{2,80}$/;

// One convention for every file of one design, so a card's art is found from its catalog id alone (the database is not needed to find it).
export function artKeys(cid) {
  const b = `design/runware/${cid}/`;
  return { front: b + 'front.png', back: b + 'back.png', previewFront: b + 'front-preview.png', previewBack: b + 'back-preview.png',
    esFront: b + 'front-es.png', esBack: b + 'back-es.png', esPreviewFront: b + 'front-preview-es.png', esPreviewBack: b + 'back-preview-es.png' };
}
export const previewKey = (cid, side, lang) => { const k = artKeys(cid); return lang === 'es' ? (side === 'back' ? k.esPreviewBack : k.esPreviewFront) : (side === 'back' ? k.previewBack : k.previewFront); };

const INSERT = `INSERT INTO card_designs(name,source,style,occasions,status,pinned,sort,front_key,back_key,front_type,back_type,width,height,created_at,updated_at,catalog_id,headline,headline_es)
SELECT ?,'library',?,?,'live',0,?,?,?,'image/png','image/png',2125,2913,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM card_designs WHERE catalog_id=?)`;
const insertBinds = ([cid, name, occ, style, en, es], i, now) => { const k = artKeys(cid); return [name, style, `,${occ},`, i, k.front, k.back, now, now, cid, en, es, cid]; };

// All 100 are live by default (her words 19 Dec 2026). Idempotent: a catalog id already in the table is skipped, and no existing row is touched.
export async function loadLibrary(env, catalog = RUNWARE_CATALOG, now = nowIso()) {
  const before = (await env.DB.prepare("SELECT COUNT(*) n FROM card_designs WHERE catalog_id IS NOT NULL").first()).n;
  await env.DB.batch(catalog.map((r, i) => env.DB.prepare(INSERT).bind(...insertBinds(r, i, now))));
  const after = (await env.DB.prepare("SELECT COUNT(*) n FROM card_designs WHERE catalog_id IS NOT NULL").first()).n;
  return { added: after - before, total: after };
}
// The same inserts as plain SQL text, for the remote database (run through the owner's wrangler wrapper).
export function librarySql(catalog = RUNWARE_CATALOG, now = nowIso()) {
  const q = (v) => (typeof v === 'number' ? String(v) : "'" + String(v).replace(/'/g, "''") + "'");
  return catalog.map((r, i) => { const b = insertBinds(r, i, now); let n = 0; return INSERT.replace(/\?/g, () => q(b[n++])); }).join(';\n') + ';\n';
}

const shape = (d) => ({ setup: d.source === 'upload' || d.source === 'ai' ? parseSetup(d.print_json) : null, rev: d.rev ?? 1, ref: d.catalog_id || 'u' + d.id, name: d.name, style: d.style, occasions: occasionList(d.occasions), headline: d.headline || '', headlineEs: d.headline_es || '', hasBack: !!d.back_key, upload: d.source === 'upload' || d.source === 'ai', library: !!d.catalog_id });
const fromCatalog = ([cid, name, occ, style, en, es]) => ({ ref: cid, name, style, occasions: [occ], headline: en, headlineEs: es, hasBack: true, upload: false, library: true });

// What the public gallery shows. Live designs only (Retire hides, Keep shows), uploads first, then pinned. If the table cannot be read, or the
// library has never been loaded into it, the built-in Runware catalog is shown after any live uploads, so the page is never empty on an
// outage (the old drawn set is never used). Once the library is loaded the table alone decides: a retired design stays hidden.
export async function libraryLoaded(env) {
  try { return (await env.DB.prepare('SELECT COUNT(*) n FROM card_designs WHERE catalog_id IS NOT NULL').first()).n > 0; } catch { return null; }
}
export async function publicGallery(env) {
  const loaded = await libraryLoaded(env);
  let own = [];
  if (loaded !== null) { try { own = (await galleryDesigns(env)).map(shape); } catch { own = []; } }
  if (loaded) return { designs: own, fallback: false };
  return { designs: [...own, ...RUNWARE_CATALOG.map(fromCatalog)], fallback: true };
}
export const catalogRow = (cid) => RUNWARE_CATALOG.find((r) => r[0] === cid) || null;
