// Brittny's print setup for a card design she uploaded (her words 19 Dec 2026: "brittny will upload designs for front and back of the cards with words
// inside"). Her art is a finished picture, so she says where things go instead of us guessing:
//   photo  — the spot on the FRONT where a customer's photo is placed (oval or rectangle), or none: then the card builder says there is no photo to add;
//   words  — the area on the BACK where the verse and the "Written with love by…" line are written straight onto her art (no panel over it);
//   asIs   — "print my back exactly as uploaded": nothing is written on her back except the small sign-off line, in the `sign` spot she marks;
//   ink    — dark or light letters, whichever reads on her art; en / es — her own verse for the back, in English and Spanish.
// Not set up yet (no words area, not asIs): the words go on a soft panel in the middle of the back, as before, so a card always prints readable.
// All boxes are millimetres on the 135 x 185 mm print sheet, clamped to it; a box too small to hold anything is dropped, never printed tiny.
export const SHEET = { w: 135, h: 185 };
export const INKS = { dark: '#2a2118', light: '#ffffff' };
export const DEFAULT_SIGN = { x: 17.5, y: 163, w: 100, h: 10 };
const MIN = { photo: 20, words: 25, sign: 8 };
const r1 = (n) => Math.round(n * 10) / 10;
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const str = (s, n) => String(s ?? '').replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, n);

export function box(b, min) {
  if (!b || typeof b !== 'object') return null;
  let [x, y, w, h] = [b.x, b.y, b.w, b.h].map(Number);
  if (![x, y, w, h].every(Number.isFinite)) return null;
  x = clamp(x, 0, SHEET.w); y = clamp(y, 0, SHEET.h);
  w = clamp(w, 0, SHEET.w - x); h = clamp(h, 0, SHEET.h - y);
  return w >= min && h >= min ? { x: r1(x), y: r1(y), w: r1(w), h: r1(h) } : null;
}

// Any stored or posted value -> a clean setup. Bad JSON is "not set up", never an error at print time.
export function parseSetup(v) {
  let o = v;
  if (typeof v === 'string' || v == null) { try { o = JSON.parse(v || '{}'); } catch { o = {}; } }
  if (!o || typeof o !== 'object') o = {};
  return {
    photo: box(o.photo, MIN.photo), shape: o.shape === 'rect' ? 'rect' : 'oval',
    words: box(o.words, MIN.words), asIs: o.asIs ? 1 : 0, sign: box(o.sign, MIN.sign),
    ink: o.ink === 'light' ? 'light' : 'dark', en: str(o.en, 140), es: str(o.es, 140),
  };
}
export const isSetUp = (s) => !!(s.photo || s.words || s.asIs);

// The spec cardrender draws an uploaded design with.
export const uploadSpec = (s) => ({ upload: true, slot: s.photo, shape: s.shape, words: s.words, asIs: s.asIs, sign: s.sign || DEFAULT_SIGN, k: INKS[s.ink], v: '#fbf6ee', f: 0, en: s.en, es: s.es || s.en });
