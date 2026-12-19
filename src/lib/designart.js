// The print-size art of the design a card was made with (cards.design_ref), read from R2 when the card is printed or previewed.
// It never fails the print: art that cannot be read (missing, not a PNG or JPG, the wrong shape) is dropped for that side, a note goes on the order's
// log, and that side is drawn the way a card with no design is. A design retired after it was picked still prints: the shelf does not matter here,
// only the card's own ref does. The ref was checked when it was stored and is checked again here before it is ever part of a storage key.
import { artKeys, CATALOG_ID } from './library.js';
import { sniffImage } from './uploads.js';
import { DESIGN_SPEC } from './designspec.js';
import { logEvent } from './db.js';
import { parseSetup, uploadSpec } from './printsetup.js';

const SHAPE = 2125 / 2913;

async function readArt(env, key) {
  if (!key) return null;
  try {
    const o = await env.R2.get(key);
    if (!o) return null;
    const b = new Uint8Array(await o.arrayBuffer()), i = sniffImage(b);
    if (!i || (i.type !== 'image/png' && i.type !== 'image/jpeg') || !i.width || !i.height || i.width < 1000) return null;
    if (Math.abs(i.width / i.height - SHAPE) / SHAPE > 0.03) return null;
    return b;
  } catch { return null; }
}

// -> null (no design: the card is drawn as today) or { ref, spec, upload, front, back } with front/back = bytes or null.
export async function loadDesignArt(env, c) {
  const ref = c.design_ref;
  if (!ref) return null;
  const note = (what) => logEvent(env, { orderId: c.order_id, cardId: c.id, event: 'design_art_fallback', detail: { ref, what } }).catch(() => {});
  let fk = null, bk = null, spec, upload = false;
  if (/^u\d+$/.test(ref)) {
    const d = await env.DB.prepare("SELECT front_key,back_key,print_json FROM card_designs WHERE id=? AND source IN ('upload','ai')").bind(Number(ref.slice(1))).first().catch(() => null);
    if (d) { fk = d.front_key; bk = d.back_key; spec = uploadSpec(parseSetup(d.print_json)); upload = true; }
  } else if (CATALOG_ID.test(ref) && Object.hasOwn(DESIGN_SPEC, ref)) {
    const k = artKeys(ref), es = c.lang === 'es';
    fk = es ? k.esFront : k.front; bk = es ? k.esBack : k.back; spec = DESIGN_SPEC[ref];
  }
  if (!spec) { await note('design not recognised, printed with the drawn card'); return null; }
  const front = await readArt(env, fk), back = await readArt(env, bk);
  if (!front) await note('front art could not be read, front printed drawn');
  if (bk && !back) await note('back art could not be read, back printed drawn');
  return { ref, spec, upload, front, back };
}
