// One place that accepts a product photo from Brittny (Products edit form and the Home page screen): checked on the real bytes, stored
// under the app's own key scheme. Both screens call this so the rules cannot drift.
import { randomToken } from './util.js';
import { sniffImage } from './uploads.js';

export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

// `file` is a form File. Returns { none: true } when no file was sent, { error } when refused, or { key } once stored.
export async function putProductPhoto(env, file) {
  if (!file || typeof file === 'string' || !(file.size > 0)) return { none: true };
  if (file.size > MAX_PHOTO_BYTES) return { error: 'That photo is over 5 MB. Try a smaller copy.' };
  const buf = await file.arrayBuffer();
  if (buf.byteLength > MAX_PHOTO_BYTES) return { error: 'That photo is over 5 MB. Try a smaller copy.' };
  const info = sniffImage(buf);
  if (!info || info.type === 'image/heic') return { error: 'Please upload a JPG, PNG or WebP photo.' };
  const key = `product/${randomToken(12)}.${info.ext}`;
  await env.R2.put(key, buf, { httpMetadata: { contentType: info.type } });
  return { key };
}

// Delete an old photo object only when no product row still points at it.
export async function dropPhotoIfUnused(env, key) {
  if (!key) return;
  const used = await env.DB.prepare('SELECT 1 FROM items WHERE photo_key=? OR real_photo_key=? LIMIT 1').bind(key, key).first();
  if (!used) await env.R2.delete(key);
}
