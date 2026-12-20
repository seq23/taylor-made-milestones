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
  if (Math.abs(info.width / info.height - want) / want > SHAPE_SLACK) {
    // Fixable when a card-shaped piece cut from the middle is still wide enough to print (prepareArt crops it).
    const cropW = Math.min(info.width, info.height * want);
    return { error: `${label} is ${info.width} by ${info.height}, the wrong shape for a card. It must be a tall card, about ${FULL_W} by ${FULL_H} (5 by 7 inches with the printer's edge).`, fixable: cropW >= MIN_W, type: info.type };
  }
  if (info.width < MIN_W) return { error: `${label} is only ${info.width} px wide, too small to print. It needs at least ${MIN_W}, and ${FULL_W} is best.` };
  const warning = info.width < FULL_W ? `Low resolution (${info.width} px wide, ${FULL_W} is best): it may print soft.` : '';
  return { type: info.type, ext: info.ext, width: info.width, height: info.height, warning };
}

// JPEG colour channels from its frame header: 3 for screen colours, 4 for print colours (CMYK, which can print muddy). 0 if not a JPEG or unreadable.
export function jpegComponents(buf) {
  const b = new Uint8Array(buf);
  if (b[0] !== 0xff || b[1] !== 0xd8) return 0;
  for (let i = 2; i + 9 < b.length;) {
    if (b[i] !== 0xff) { i++; continue; }
    const m = b[i + 1];
    if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
    const len = (b[i + 2] << 8) | b[i + 3];
    if ((m >= 0xc0 && m <= 0xcf) && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return b[i + 9];
    i += 2 + len;
  }
  return 0;
}

// Fit art to the card exactly: cut the card shape from the middle, size it to 2,125 x 2,913, and save it in screen colours (RGB), through the
// IMAGES binding (Cloudflare Images). No binding, or it fails (for example past the free monthly limit): null, and the caller refuses in words as before.
export async function fitToCard(env, buf, type) {
  if (!env.IMAGES) return null;
  try {
    const fmt = type === 'image/png' ? 'image/png' : 'image/jpeg';
    const out = await env.IMAGES.input(new Blob([buf]).stream()).transform({ width: FULL_W, height: FULL_H, fit: 'cover', gravity: 'center' }).output({ format: fmt, quality: 92 });
    const b = await out.response().arrayBuffer();
    const c = checkArt(b);
    return c.error ? null : { ...c, buf: b };
  } catch { return null; }
}

// The upload path (her ask: crop to fit and fix the colours instead of refusing). Art that is right is kept byte for byte. The wrong shape, when a
// card-shaped piece of it is still big enough, is cropped from the middle; print colours (CMYK) are changed to RGB. Each says so in a note on the design.
// Anything else (too small, not a picture, HEIC) is refused in words, exactly as before.
export async function prepareArt(env, buf, label = 'The picture') {
  const c = checkArt(buf, label);
  const cmyk = !c.error && c.type === 'image/jpeg' && jpegComponents(buf) === 4;
  if (!c.error && !cmyk) return { ...c, buf };
  if (c.error && !c.fixable) return c;
  const f = await fitToCard(env, buf, c.type);
  if (f) return { ...f, warning: [f.warning, cmyk ? `${label} was in print colours (CMYK); it was changed to screen colours (RGB) so it prints true.` : `${label} was cropped from the middle to the card shape: check the edges.`].filter(Boolean).join(' ') };
  return cmyk ? { error: `${label} is in print colours (CMYK), which can print muddy. Save it as RGB, then upload it again.` } : { error: c.error };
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

export async function addDesign(env, { name, style, occasions, front, back, source = 'upload', printJson = null }) {
  const key = (side, c) => `design/${randomToken(12)}-${side}.${c.ext}`;
  const fk = key('front', front), bk = back ? key('back', back) : null;
  const stored = [];
  try {
    await env.R2.put(fk, front.buf, { httpMetadata: { contentType: front.type } });
    stored.push(fk);
    if (bk) {
      await env.R2.put(bk, back.buf, { httpMetadata: { contentType: back.type } });
      stored.push(bk);
    }
    const now = nowIso();
    const low = (await env.DB.prepare("SELECT MIN(sort) m FROM card_designs WHERE source='upload'").first())?.m ?? 0;
    const warning = [front.warning, back?.warning && 'Back: ' + back.warning].filter(Boolean).join(' ');
    const r = await env.DB.prepare("INSERT INTO card_designs(name,source,style,occasions,status,sort,front_key,back_key,front_type,back_type,width,height,warning,print_json,created_at,updated_at) VALUES(?,?,?,?,'draft',?,?,?,?,?,?,?,?,?,?,?)")
      .bind(clean(name, 60), source === 'ai' ? 'ai' : 'upload', style, occasionString(occasions), low - 1, fk, bk, front.type, back?.type ?? null, front.width, front.height, warning, printJson, now, now).run();
    return { id: r.meta.last_row_id };
  } catch (e) {
    await Promise.allSettled(stored.map(async (key) => env.R2.delete(key)));
    throw e;
  }
}
