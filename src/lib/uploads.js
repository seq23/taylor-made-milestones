// Upload checks run on the REAL BYTES: the browser's filename and content-type are ignored.
import { UPLOAD } from './config.js';
import { nowIso, randomToken } from './util.js';

const ASCII = (b, o, s) => [...s].every((c, i) => b[o + i] === c.charCodeAt(0));

// Returns { type, ext, width, height } or null when the bytes are not an accepted image.
export function sniffImage(buf) {
  const b = new Uint8Array(buf);
  if (b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { type: 'image/jpeg', ext: 'jpg', ...jpegSize(b) };
  if (ASCII(b, 1, 'PNG') && b[0] === 0x89) return { type: 'image/png', ext: 'png', width: dv(b).getUint32(16), height: dv(b).getUint32(20) };
  if (ASCII(b, 0, 'RIFF') && ASCII(b, 8, 'WEBP')) return { type: 'image/webp', ext: 'webp', ...webpSize(b) };
  if (ASCII(b, 4, 'ftyp')) { // HEIC/HEIF (iPhone). Stored as-is; Brittny opens it on her phone/Mac.
    const brand = String.fromCharCode(...b.slice(8, 12));
    if (['heic', 'heix', 'hevc', 'hevx', 'mif1', 'msf1', 'heim', 'heis'].includes(brand)) return { type: 'image/heic', ext: 'heic', width: null, height: null };
  }
  return null;
}
// Proofs Brittny uploads may also be PDFs.
export function sniffProof(buf) {
  const img = sniffImage(buf);
  if (img && img.type !== 'image/heic') return img;
  const b = new Uint8Array(buf);
  if (b.length > 5 && ASCII(b, 0, '%PDF-')) return { type: 'application/pdf', ext: 'pdf', width: null, height: null };
  return null;
}
const dv = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);
function jpegSize(b) {
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) { i++; continue; }
    const m = b[i + 1];
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { height: (b[i + 5] << 8) | b[i + 6], width: (b[i + 7] << 8) | b[i + 8] };
    i += 2 + ((b[i + 2] << 8) | b[i + 3]);
  }
  return { width: null, height: null };
}
function webpSize(b) {
  if (ASCII(b, 12, 'VP8X')) return { width: 1 + (b[24] | (b[25] << 8) | (b[26] << 16)), height: 1 + (b[27] | (b[28] << 8) | (b[29] << 16)) };
  if (ASCII(b, 12, 'VP8L')) { const v = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24); return { width: (v & 0x3fff) + 1, height: ((v >> 14) & 0x3fff) + 1 }; }
  if (ASCII(b, 12, 'VP8 ')) return { width: (b[26] | (b[27] << 8)) & 0x3fff, height: (b[28] | (b[29] << 8)) & 0x3fff };
  return { width: null, height: null };
}

export function isLowRes(info, minPx) {
  if (!info.width || !info.height || !minPx) return false;
  return Math.min(info.width, info.height) < minPx;
}

// Store one customer photo. All caps are checked here against D1 (what the server knows), never against what the client says.
export async function storeUpload(env, { orderId, cardId = null, kind, file, minPx = 0, allowPdf = false, caps = UPLOAD }) {
  if (!file || typeof file === 'string' || typeof file.arrayBuffer !== 'function') return { ok: false, error: 'No file was sent.' };
  if (file.size > caps.maxBytes) return { ok: false, error: `That file is over ${Math.round(caps.maxBytes / 1048576)} MB. Try a smaller copy.` };
  const buf = await file.arrayBuffer();
  if (buf.byteLength > caps.maxBytes) return { ok: false, error: `That file is over ${Math.round(caps.maxBytes / 1048576)} MB. Try a smaller copy.` };
  const info = allowPdf ? sniffProof(buf) : sniffImage(buf);
  if (!info) return { ok: false, error: allowPdf ? 'Please send a photo (JPG, PNG, WebP, HEIC) or a PDF.' : 'Please send a photo (JPG, PNG, WebP or HEIC).' };
  // The card printer cannot read HEIC, so a card photo that is still a HEIC (a browser without the converter, or a client
  // that skipped it) is refused here, at upload, and never found out at print time.
  if (kind === 'card_photo' && info.type === 'image/heic') return { ok: false, error: 'That is an iPhone HEIC photo, and the printer needs a JPG. Please choose a JPG or PNG copy of it.' };
  // card photos are counted per card (one each); everything else per order
  const cnt = kind === 'card_photo'
    ? await env.DB.prepare("SELECT COUNT(*) n, COALESCE(SUM(bytes),0) b FROM files WHERE order_id=? AND kind=? AND card_id=? AND deleted_at IS NULL").bind(orderId, kind, cardId).first()
    : await env.DB.prepare("SELECT COUNT(*) n, COALESCE(SUM(bytes),0) b FROM files WHERE order_id=? AND kind=? AND deleted_at IS NULL").bind(orderId, kind).first();
  const maxFiles = kind === 'card_photo' ? caps.maxCardPhotos : caps.maxFilesPerOrder;
  if (cnt.n >= maxFiles) return { ok: false, error: kind === 'card_photo' ? 'One photo per card. Remove the current one first.' : `That is the most photos one order can hold (${maxFiles}).` };
  if (cnt.b + buf.byteLength > caps.maxTotalBytes) return { ok: false, error: 'That would be more photo data than one order can hold. Remove one or send smaller copies.' };
  const key = `${kind}/${orderId}/${randomToken(12)}.${info.ext}`;
  await env.R2.put(key, buf, { httpMetadata: { contentType: info.type } });
  const lowRes = isLowRes(info, minPx) ? 1 : 0;
  const filename = String(file.name || 'photo').replace(/[^\w.\- ]/g, '_').slice(0, 80);
  const r = await env.DB.prepare('INSERT INTO files(order_id,card_id,kind,r2_key,filename,content_type,bytes,width,height,low_res,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)')
    .bind(orderId, cardId, kind, key, filename, info.type, buf.byteLength, info.width, info.height, lowRes, nowIso()).run();
  return { ok: true, id: r.meta.last_row_id, lowRes: !!lowRes, width: info.width, height: info.height, type: info.type, filename };
}
