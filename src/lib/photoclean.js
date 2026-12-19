// Orphan product-photo cleanup (retire, never kill). A photo Brittny attached but never used stays in R2 forever; this moves
// the ones nothing points at to the retired/ prefix, one logged row each, so a mistake can always be undone by copying back.
// Runs from the 08:15 UTC cron (2:15-3:15 AM Central), after retention, in its own try/catch.
import { PHOTO_KEY } from './sitetext.js';
import { nowIso } from './util.js';

const DAY = 86400000;
export const MIN_AGE_DAYS = 7;
const MAX_PER_RUN = 100;

// Every place a product photo key can be pointed at. instr() on purpose: a key is never treated as a pattern.
const REFERENCES = [
  ['a product', 'SELECT 1 FROM items WHERE photo_key=?1 OR real_photo_key=?1 LIMIT 1'],
  ['a setting', 'SELECT 1 FROM settings WHERE instr(value, ?1) > 0 LIMIT 1'],
  ['page text', 'SELECT 1 FROM site_text WHERE instr(value, ?1) > 0 LIMIT 1'],
  // any status: a rejected suggestion can be proposed again, an applied one needs the photo for its Undo
  ['a suggestion', 'SELECT 1 FROM ask_changes WHERE (instr(old_value, ?1) > 0 OR instr(new_value, ?1) > 0) LIMIT 1'],
  ['a customer upload', 'SELECT 1 FROM files WHERE r2_key=?1 LIMIT 1'],
  ['a card design', 'SELECT 1 FROM card_designs WHERE front_key=?1 OR back_key=?1 LIMIT 1'],
];
// Unknown is "in use": a database that cannot be read keeps the photo.
export async function referencedBy(env, key) {
  for (const [what, sql] of REFERENCES) if (await env.DB.prepare(sql).bind(key).first()) return what;
  return null;
}

const log = (env, job, summary) => env.DB.prepare('INSERT INTO job_runs(job,ran_at,summary) VALUES(?,?,?)').bind(job, nowIso(), summary).run();

export async function retirePhotos(env, now = new Date()) {
  const cutoff = now.getTime() - MIN_AGE_DAYS * DAY;
  let cursor, scanned = 0, retired = 0, kept = 0, failed = 0;
  scan: do {
    const page = await env.R2.list({ prefix: 'product/', cursor, limit: 500 });
    for (const o of page.objects) {
      if (retired + failed >= MAX_PER_RUN) break scan;
      scanned++;
      if (!PHOTO_KEY.test(o.key) || new Date(o.uploaded).getTime() > cutoff) continue;
      try {
        const used = await referencedBy(env, o.key); // checked right before the move, per photo
        if (used) { kept++; continue; }
        const src = await env.R2.get(o.key); if (!src) continue;
        const bytes = await src.arrayBuffer();
        await env.R2.put('retired/' + o.key, bytes, { httpMetadata: { contentType: src.httpMetadata?.contentType } });
        const copy = await env.R2.head('retired/' + o.key);
        if (!copy || copy.size !== bytes.byteLength) throw new Error('copy did not check out');
        await env.R2.delete(o.key); // only after the copy is read back
        await env.DB.prepare('DELETE FROM staged_photos WHERE r2_key=?').bind(o.key).run();
        await log(env, 'photo-retire', `${o.key} -> retired/${o.key} (${bytes.byteLength} bytes, attached ${new Date(o.uploaded).toISOString().slice(0, 10)}, used by nothing)`);
        retired++;
      } catch (e) {
        failed++; // the original stays where it was
        try { await log(env, 'FAILED photo-retire', `${o.key}: ${String(e.message || e).slice(0, 200)}`); } catch { /* the log is best effort */ }
      }
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  // Census line for the job check: `OUTPUT <n> photos-retired`. Zero is a normal answer here (nothing was orphaned), not a stop.
  const summary = `OUTPUT ${retired} photos-retired (scanned ${scanned}, in use ${kept}, failed ${failed})`;
  await log(env, 'photo-clean', summary);
  return { retired, scanned, kept, failed };
}
