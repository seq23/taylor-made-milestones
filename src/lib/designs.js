// Heavenly Hello design library: the rules in one place, so the screen and the tests share them.
// Checked on the REAL BYTES (never the file name or the browser's content type). Sizes follow card-designer-panel.md:
// Cardly's full card with bleed is 2,125 x 2,913 px; under 1,060 px wide blocks; smaller than full warns "may print soft".
import { sniffImage } from './uploads.js';
import { nowIso, randomToken, clean } from './util.js';

export const STYLES = { signature: 'Signature (bold, colourful)', elevated: 'Elevated (quiet)', soft: 'Soft', faith: 'Faith' };
export const MAX_ART_BYTES = 15 * 1024 * 1024;
export const FULL_W = 2125, FULL_H = 2913, MIN_W = 1060, SHAPE_SLACK = 0.03;
export const STATUS_LABEL = { draft: 'Waiting for your OK', live: 'Live', retired: 'Retired' };

// buf: ArrayBuffer. Returns { type, ext, width, height, warning } or { error } in plain words.
export function checkArt(buf, label = 'The picture') {
  if (!buf || buf.byteLength === 0) return { error: `${label} is empty.` };
  if (buf.byteLength > MAX_ART_BYTES) return { error: `${label} is over 15 MB. Export a smaller copy.` };
  const info = sniffImage(buf);
  if (!info) return { error: `${label} is not a picture the printer can use. Use a PNG or JPG.` };
  if (info.type === 'image/heic') return { error: `${label} is an iPhone HEIC file. Export it as a JPG first, then upload that.` };
  if (info.type !== 'image/png' && info.type !== 'image/jpeg') return { error: `${label} must be a PNG or JPG.` };
  if (!info.width || !info.height) return { error: `${label} could not be read. Export it again as a PNG or JPG.` };
  const want = FULL_W / FULL_H;
  if (Math.abs(info.width / info.height - want) / want > SHAPE_SLACK) return { error: `${label} is ${info.width} by ${info.height}, the wrong shape for a card. It must be a tall card, about ${FULL_W} by ${FULL_H} (5 by 7 inches with the printer's edge).` };
  if (info.width < MIN_W) return { error: `${label} is only ${info.width} px wide, too small to print. It needs at least ${MIN_W}, and ${FULL_W} is best.` };
  const warning = info.width < FULL_W ? `Low resolution (${info.width} px wide, ${FULL_W} is best): it may print soft.` : '';
  return { type: info.type, ext: info.ext, width: info.width, height: info.height, warning };
}

export const occasionList = (s) => String(s || '').split(',').filter(Boolean);
export const occasionString = (slugs) => ',' + [...new Set(slugs)].join(',') + ',';

// Gallery order (her ruling 18 Dec 2026): her own uploads first, then her pinned favourites, then the rest.
// Within a group by `sort`, then newest first. Only live designs are ever shown.
export function galleryOrder(rows) {
  const rank = (d) => (d.source === 'upload' ? 0 : d.pinned ? 1 : 2);
  return rows.filter((d) => d.status === 'live').slice().sort((a, b) => rank(a) - rank(b) || a.sort - b.sort || b.id - a.id);
}

// What the public gallery will read: live designs only, optionally for one occasion and style. Retired and waiting designs never appear.
export async function galleryDesigns(env, { occasion = '', style = '' } = {}) {
  const { results } = await env.DB.prepare("SELECT * FROM card_designs WHERE status='live'").all();
  return galleryOrder(results).filter((d) => (!occasion || d.occasions.includes(',' + occasion + ',')) && (!style || d.style === style));
}

export async function addDesign(env, { name, style, occasions, front, back }) {
  const key = (side, c) => `design/${randomToken(12)}-${side}.${c.ext}`;
  const fk = key('front', front), bk = back ? key('back', back) : null;
  await env.R2.put(fk, front.buf, { httpMetadata: { contentType: front.type } });
  if (bk) await env.R2.put(bk, back.buf, { httpMetadata: { contentType: back.type } });
  const now = nowIso();
  const low = (await env.DB.prepare("SELECT MIN(sort) m FROM card_designs WHERE source='upload'").first())?.m ?? 0;
  const warning = [front.warning, back?.warning && 'Back: ' + back.warning].filter(Boolean).join(' ');
  try {
    const r = await env.DB.prepare("INSERT INTO card_designs(name,source,style,occasions,status,sort,front_key,back_key,front_type,back_type,width,height,warning,created_at,updated_at) VALUES(?,?,?,?,'draft',?,?,?,?,?,?,?,?,?,?)")
      .bind(clean(name, 60), 'upload', style, occasionString(occasions), low - 1, fk, bk, front.type, back?.type ?? null, front.width, front.height, warning, now, now).run();
    return { id: r.meta.last_row_id };
  } catch (e) {
    await env.R2.delete(fk); if (bk) await env.R2.delete(bk); // never leave art with no row
    throw e;
  }
}
