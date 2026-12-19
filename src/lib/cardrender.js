// The four pages of a Heavenly Hello card as SVG, then PNG at Cardly's size. ONE layout: the admin page preview and the print order both come from here.
// Canvas: 135 x 185 mm (a 125 x 175 mm card with 5 mm bleed); Cardly wants 2125 x 2913 px. Only the APPROVED snapshot is ever passed in.
import fontkit from '@pdf-lib/fontkit';
import { backSignoff } from '../routes/common.js';

export const W = 135, H = 185, PX_W = 2125, PX_H = 2913;
export const BOX = { x: 18, y: 22, w: 99, h: 141 };      // letter box on each inside page, mm (inside the trim and its safe margin)
export const SIZES_MM = [5.29, 4.94, 4.59, 4.23, 3.88, 3.70]; // 15 pt down to 10.5 pt (panel ruling)
const GOLD = '#b8893b', PINK = '#d4467f', INK = '#2a2118', PAPER = '#fbf6ee';
// The engine only asks for pictures whose address is an http(s) one (a "photo:1" address is skipped without a word and nothing is drawn), so
// every picture is given a made-up https address here and its bytes are handed over under that address. Nothing is ever fetched from it.
const HREF = { photo: 'https://art.invalid/photo', front: 'https://art.invalid/design-front', back: 'https://art.invalid/design-back' };
export class CardTooLong extends Error {}

const esc = (s) => String(s ?? '').replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' })[c]);
const FILES = { serif: 'PlayfairDisplay.ttf', italic: 'PlayfairDisplay-Italic.ttf', script: 'GreatVibes-Regular.ttf' };

let fontCache;
export async function loadFonts(env) {
  if (env.CARD_FONTS) return env.CARD_FONTS;
  if (fontCache) return fontCache;
  const out = {};
  for (const [k, f] of Object.entries(FILES)) {
    const r = await env.ASSETS.fetch('https://assets.local/fonts/print/' + f);
    if (!r.ok) throw new Error('print font missing: ' + f);
    out[k] = new Uint8Array(await r.arrayBuffer());
  }
  return (fontCache = out);
}

const faces = new WeakMap();
const measurer = (fonts, key) => {
  let f = faces.get(fonts[key]);
  if (!f) { f = fontkit.create(fonts[key]); faces.set(fonts[key], f); }
  return (text, size) => f.layout(text).advanceWidth / f.unitsPerEm * size;
};

// Greedy word wrap; a word wider than the line is cut. Returns lines.
export function wrapText(measure, text, size, maxW) {
  const lines = []; let cur = '';
  for (const word of String(text).split(/\s+/).filter(Boolean)) {
    let w = word;
    while (measure(w, size) > maxW) { // a single huge word
      let n = w.length; while (n > 1 && measure(w.slice(0, n), size) > maxW) n--;
      if (cur) { lines.push(cur); cur = ''; }
      lines.push(w.slice(0, n)); w = w.slice(n);
    }
    const t = cur ? cur + ' ' + w : w;
    if (cur && measure(t, size) > maxW) { lines.push(cur); cur = w; } else cur = t;
  }
  if (cur) lines.push(cur);
  return lines;
}

// Flow the turns (paragraphs) over two pages. Returns { size, left: [lines], right: [lines] } or throws CardTooLong.
export function flowLetter(fonts, turns) {
  const m = { loved_one: measurer(fonts, 'serif'), living: measurer(fonts, 'italic') };
  for (const size of SIZES_MM) {
    const lead = size * 1.5, perPage = Math.floor(BOX.h / lead);
    const all = [];
    turns.forEach((t, i) => {
      if (i) all.push({ gap: true });
      for (const l of wrapText(m[t.voice] || m.loved_one, t.text, size, BOX.w)) all.push({ text: l, italic: t.voice === 'living' });
    });
    const left = []; let k = 0;
    while (k < all.length && left.length < perPage) left.push(all[k++]);
    while (left.length && left[left.length - 1].gap) { left.pop(); k--; }
    // prefer to break at a paragraph gap that is not far back
    if (k < all.length) { for (let b = left.length - 1; b >= Math.floor(left.length * 0.6); b--) if (left[b].gap) { k = b + 1; left.length = b; break; } }
    const right = all.slice(k).filter((l, i) => !(i === 0 && l.gap));
    const rows = (a) => a.length;
    if (rows(right) <= perPage) return { size, lead, left, right };
  }
  throw new CardTooLong('The letter is too long to print at a readable size.');
}

const frame = (inset = 9) => `<rect x="${inset}" y="${inset}" width="${W - 2 * inset}" height="${H - 2 * inset}" fill="none" stroke="${GOLD}" stroke-width="0.35"/>`;
const wrapSvg = (inner, defs = '') => `<svg xmlns="http://www.w3.org/2000/svg" width="${PX_W}" height="${PX_H}" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><defs>${defs}</defs><rect width="${W}" height="${H}" fill="${PAPER}"/>${inner}</svg>`;
const centered = (lines, { y, size, lead, family, fill = INK, style = 'normal' }) => lines.map((l, i) => `<text x="${W / 2}" y="${(y + i * lead).toFixed(2)}" font-family="${family}" font-size="${size}" font-style="${style}" text-anchor="middle" fill="${fill}">${esc(l)}</text>`).join('');

// EXIF orientation 1-8 from JPEG bytes (phones save sideways pictures with a tag). 1 when absent or not a JPEG.
export function exifOrientation(b) {
  if (!(b[0] === 0xff && b[1] === 0xd8)) return 1;
  let i = 2;
  while (i + 4 < b.length && b[i] === 0xff) {
    const mk = b[i + 1], len = (b[i + 2] << 8) | b[i + 3];
    if (mk === 0xe1 && b[i + 4] === 0x45 && b[i + 5] === 0x78) { // "Ex"
      const t = i + 10, le = b[t] === 0x49, dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
      const u16 = (o) => dv.getUint16(t + o, le), u32 = (o) => dv.getUint32(t + o, le);
      const n = u16(u32(4));
      for (let k = 0; k < n; k++) { const o = u32(4) + 2 + k * 12; if (u16(o) === 0x0112) return u16(o + 8) || 1; }
      return 1;
    }
    i += 2 + len;
  }
  return 1;
}
// Natural size of a JPEG/PNG/WebP is read by the upload check; the caller passes it in (w, h) as stored.
export function photoTransform(orient, w, h) {
  // returns { w, h, t } where t is an SVG transform that draws a w x h picture upright inside a box of the swapped size when needed.
  const swap = orient >= 5;
  const tf = { 1: '', 2: `matrix(-1 0 0 1 ${w} 0)`, 3: `matrix(-1 0 0 -1 ${w} ${h})`, 4: `matrix(1 0 0 -1 0 ${h})`, 5: 'matrix(0 1 1 0 0 0)', 6: `matrix(0 1 -1 0 ${h} 0)`, 7: `matrix(0 -1 -1 0 ${h} ${w})`, 8: `matrix(0 -1 1 0 0 ${w})` }[orient] ?? '';
  return { w: swap ? h : w, h: swap ? w : h, t: tf };
}

// A card with a chosen design (card.design_ref) prints the design's own art. `design` = { spec, upload, front, back } from designart.js: front and back are
// the art's bytes when that side was read, or null when it could not be, and that side is then drawn exactly as a card with no design is.
const SLOT = { c: { x: 38.5, y: 34, w: 58, h: 66 }, h: { x: 41, y: 33, w: 53, h: 58 } };
export const photoSlot = (spec) => spec?.slot || SLOT[spec?.s] || null; // an upload's own photo spot (printsetup.js), else the library oval
const VEIL = { x: 14, y: 52, w: 107, h: 84, rx: 6 };
function designFront({ design, photo }) {
  const art = `<image href="${HREF.front}" x="0" y="0" width="${W}" height="${H}" preserveAspectRatio="none"/>`;
  const slot = photoSlot(design.spec);
  if (!photo || !slot) return { svg: art, defs: '' };
  // The customer's photo goes in the picture's own oval, cover-fitted (centred, never stretched), over the placeholder glow. A "signature" design
  // has a soft edge, so its photo fades out at the rim instead of ending in a hard line.
  const { w, h, t } = photoTransform(photo.orient, photo.w, photo.h);
  const s = Math.max(slot.w / w, slot.h / h), dw = w * s, dh = h * s;
  const ox = slot.x + (slot.w - dw) / 2, oy = slot.y + (slot.h - dh) / 2, cx = slot.x + slot.w / 2, cy = slot.y + slot.h / 2;
  const img = `<g transform="translate(${ox.toFixed(3)} ${oy.toFixed(3)}) scale(${s.toFixed(5)})"><g transform="${t}"><image href="${HREF.photo}" x="0" y="0" width="${photo.w}" height="${photo.h}" preserveAspectRatio="none"/></g></g>`;
  if (design.spec.f) {
    const defs = `<filter id="fb" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="3"/></filter><mask id="pm" maskUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${H}"><ellipse cx="${cx}" cy="${cy}" rx="${slot.w / 2 - 4}" ry="${slot.h / 2 - 4}" fill="#fff" filter="url(#fb)"/></mask>`;
    return { svg: art + `<g mask="url(#pm)">${img}</g>`, defs };
  }
  const shape = design.spec.shape === 'rect' ? `<rect x="${slot.x}" y="${slot.y}" width="${slot.w}" height="${slot.h}" rx="1.5"/>` : `<ellipse cx="${cx}" cy="${cy}" rx="${slot.w / 2}" ry="${slot.h / 2}"/>`;
  return { svg: art + `<g clip-path="url(#pc)">${img}</g>`, defs: `<clipPath id="pc">${shape}</clipPath>` };
}
// The design's back has a panel with a verse and a "{sender}" placeholder baked in. We cover that panel with a plain one of the same colour and shape and
// write our own words on it: the sender's line for the back if they wrote one, else the design's verse, and always the "Written with love by..." line.
// In a box: lines centred on the box's middle (an uploaded design's words area or sign-off spot).
const inBox = (b, lines, { y, size, lead, family, fill, style = 'normal' }) => lines.map((l, i) => `<text x="${(b.x + b.w / 2).toFixed(2)}" y="${(y + i * lead).toFixed(2)}" font-family="${family}" font-size="${size}" font-style="${style}" text-anchor="middle" fill="${fill}">${esc(l)}</text>`).join('');
// Brittny's uploaded back with her print setup (printsetup.js): "exactly as uploaded" writes only the sign-off, in her spot; a words area gets the verse
// and the sign-off written straight on her art, sized down until they fit inside it. Nothing covers her art in either case.
function uploadBack({ card, design, fonts }) {
  const sp = design.spec, mS = measurer(fonts, 'script'), mI = measurer(fonts, 'italic');
  const art = `<image href="${HREF.back}" x="0" y="0" width="${W}" height="${H}" preserveAspectRatio="none"/>`;
  const signText = backSignoff(card.sender_name, card.loved_one, card.lang);
  const fitSign = (b, maxSize) => { let size = maxSize, l = wrapText(mI, signText, size, b.w - 4); while (size > 2.6 && l.length * size * 1.45 > b.h) { size -= 0.2; l = wrapText(mI, signText, size, b.w - 4); } return { size, l }; };
  if (sp.asIs) {
    const b = sp.sign, { size, l } = fitSign(b, 3.8);
    return art + inBox(b, l, { y: b.y + (b.h - (l.length - 1) * size * 1.45) / 2 + size * 0.35, size, lead: size * 1.45, family: 'Playfair Display', fill: sp.k, style: 'italic' });
  }
  const b = sp.words, verse = card.back_line || (card.lang === 'es' ? sp.es : sp.en) || '';
  const signBox = { x: b.x, y: b.y + b.h * 0.72, w: b.w, h: b.h * 0.28 }, { size: ss, l: sl } = fitSign(signBox, 3.8);
  const room = b.h * 0.68;
  let size = 8, lines = verse ? wrapText(mS, verse, size, b.w - 6) : [];
  while (size > 4 && lines.length * size * 1.25 > room) { size -= 0.25; lines = wrapText(mS, verse, size, b.w - 6); }
  const vTop = b.y + (room - lines.length * size * 1.25) / 2 + size;
  return art + inBox(b, lines, { y: vTop, size, lead: size * 1.25, family: 'Great Vibes', fill: sp.k }) +
    inBox(signBox, sl, { y: signBox.y + ss * 1.1, size: ss, lead: ss * 1.45, family: 'Playfair Display', fill: sp.k, style: 'italic' });
}
function designBack({ card, design, fonts, S }) {
  if (design.upload && (design.spec.asIs || design.spec.words)) return uploadBack({ card, design, fonts });
  const sp = design.spec, mS = measurer(fonts, 'script'), mI = measurer(fonts, 'italic');
  const verse = card.back_line || (card.lang === 'es' ? sp.es : sp.en) || '';
  let size = 8, lines = verse ? wrapText(mS, verse, size, 90) : [];
  while (size > 5.5 && lines.length > Math.floor(38 / (size * 1.25)) + 1) { size -= 0.5; lines = wrapText(mS, verse, size, 90); }
  const sign = wrapText(mI, backSignoff(card.sender_name, card.loved_one, card.lang), 3.8, 90), v = VEIL;
  return `<image href="${HREF.back}" x="0" y="0" width="${W}" height="${H}" preserveAspectRatio="none"/><rect x="${v.x}" y="${v.y}" width="${v.w}" height="${v.h}" rx="${v.rx}" fill="${sp.v}"/>` +
    centered(lines, { y: 70, size, lead: size * 1.25, family: 'Great Vibes', fill: design.upload ? GOLD : sp.k }) +
    centered(sign, { y: 118, size: 3.8, lead: 5.6, family: 'Playfair Display', fill: sp.k, style: 'italic' }) +
    (design.upload ? centered([`${S.card_line_name || 'Heavenly Hello'} \u00b7 ${S.card_line_domain || 'heavenlyhello.co'}`], { y: 165, size: 3, lead: 0, family: 'Playfair Display', fill: PINK }) : '');
}

export function pagesSvg({ card, turns, S, fonts, photo, design }) {
  const out = {};
  const title = card.occasion_name || 'With love';
  const mS = measurer(fonts, 'script');
  let front;
  if (photo) {
    const { w, h, t } = photoTransform(photo.orient, photo.w, photo.h);
    const bx = 17, by = 22, bw = 101, bh = 100, s = Math.max(bw / w, bh / h), dw = w * s, dh = h * s;
    const ox = bx + (bw - dw) / 2, oy = by + (bh - dh) / 2;
    front = `<clipPath id="ph"><rect x="${bx}" y="${by}" width="${bw}" height="${bh}" rx="2"/></clipPath>
<g clip-path="url(#ph)"><g transform="translate(${ox.toFixed(3)} ${oy.toFixed(3)}) scale(${s.toFixed(5)})"><g transform="${t}"><image href="${HREF.photo}" x="0" y="0" width="${photo.w}" height="${photo.h}" preserveAspectRatio="none"/></g></g></g>
<rect x="${bx}" y="${by}" width="${bw}" height="${bh}" rx="2" fill="none" stroke="${GOLD}" stroke-width="0.6"/>`;
  } else front = `<circle cx="${W / 2}" cy="78" r="27" fill="none" stroke="${GOLD}" stroke-width="0.5"/><circle cx="${W / 2}" cy="78" r="3" fill="${PINK}"/>`;
  let ts = 15; while (ts > 8 && mS(title, ts) > 100) ts -= 1;
  out.front = wrapSvg(frame() + front + centered([title], { y: photo ? 148 : 140, size: ts, lead: 0, family: 'Great Vibes', fill: GOLD }) +
    centered(['HEAVENLY HELLO'], { y: 166, size: 3.2, lead: 0, family: 'Playfair Display', fill: PINK }).replace('<text ', '<text letter-spacing="0.8" '));
  if (design?.front) { const d = designFront({ design, photo }); out.front = wrapSvg(d.svg, d.defs); }
  const fl = flowLetter(fonts, turns);
  const page = (lines) => {
    let y = BOX.y + fl.size, s = '';
    for (const l of lines) { if (!l.gap) s += `<text x="${BOX.x}" y="${y.toFixed(2)}" font-family="Playfair Display" font-size="${fl.size}" font-style="${l.italic ? 'italic' : 'normal'}" fill="${INK}">${esc(l.text)}</text>`; y += l.gap ? fl.lead * 0.6 : fl.lead; }
    return s;
  };
  // gaps count as a full line in flowLetter (conservative), so drawing them shorter never overflows.
  out.inside_left = wrapSvg(page(fl.left));
  out.inside_right = wrapSvg(page(fl.right));
  const mI = measurer(fonts, 'italic');
  if (design?.back) { out.back = wrapSvg(designBack({ card, design, fonts, S })); return out; }
  const back = card.back_line ? wrapText(mS, card.back_line, 8, 90) : [];
  const sign = wrapText(mI, backSignoff(card.sender_name, card.loved_one, card.lang), 3.8, 90);
  out.back = wrapSvg(frame() + centered(back, { y: 70, size: 8, lead: 10, family: 'Great Vibes', fill: GOLD }) +
    centered(sign, { y: 112, size: 3.8, lead: 5.6, family: 'Playfair Display', fill: INK, style: 'italic' }) +
    centered([`${S.card_line_name || 'Heavenly Hello'} \u00b7 ${S.card_line_domain || 'heavenlyhello.co'}`], { y: 165, size: 3, lead: 0, family: 'Playfair Display', fill: PINK }));
  return out;
}

export async function getEngine(env) { return env.CARD_ENGINE || (await import('./resvg-worker.js')).engine; }

// -> { front, inside_left, inside_right, back } PNG bytes, each 2125 x 2913 (checked).
export async function renderCard(env, args) {
  const fonts = await loadFonts(env), eng = await getEngine(env);
  const svgs = pagesSvg({ ...args, fonts });
  const list = [fonts.serif, fonts.italic, fonts.script];
  const pages = {};
  for (const k of ['front', 'inside_left', 'inside_right', 'back']) {
    const d = args.design, images = {};
    if (k === 'front' && args.photo && (!d?.front || photoSlot(d.spec))) images[HREF.photo] = args.photo.bytes;
    if (k === 'front' && d?.front) images[HREF.front] = d.front;
    if (k === 'back' && d?.back) images[HREF.back] = d.back;
    const r = await eng.render(svgs[k], { fonts: list, images, width: PX_W });
    if (r.width !== PX_W || r.height !== PX_H) throw new Error(`rendered ${r.width}x${r.height}, Cardly needs ${PX_W}x${PX_H}`);
    pages[k] = r.png;
  }
  return pages;
}
