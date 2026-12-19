// The self-service card: a FEW fixed layouts, a FEW colour themes each, 1-3 photo slots, one conversation.
// Everything is laid out ONCE in "design units" (the trim is 1000 x 1400 = 5x7 in). The browser preview (SVG), the print PDF
// and the page images for the print partner are all drawn from the SAME list of operations, so the preview is what prints.
// There is no free colour picker and no free placement: a customer can only pick from the lists below.

export const TRIM = { w: 1000, h: 1400, inchesW: 5, inchesH: 7 };
export const SAFE = 90;                 // text stays this far inside the trim edge (about 0.45 in)
export const PAGES = ['front', 'inside_left', 'inside_right', 'back'];
export const MIN_DPI = 150;             // below this a photo is flagged soft BEFORE checkout
export const MAX_ZOOM = 3;

export const FONTS = {
  display: { family: 'DM Serif Display', file: 'dm-serif-display-400.ttf', weight: 400 },
  body: { family: 'Figtree', file: 'figtree-400.ttf', weight: 400 },
  bold: { family: 'Figtree', file: 'figtree-600.ttf', weight: 600 },
};

// Four colour themes per layout. bg = page, fg = text on it, accent = the one pop colour, band = the strip behind the title.
const T = {
  blackwhite: { id: 'blackwhite', name: 'Black and white', bg: '#ffffff', fg: '#0b0b0c', accent: '#0b0b0c', band: '#0b0b0c', onBand: '#ffffff' },
  blackpink: { id: 'blackpink', name: 'Black and hot pink', bg: '#0b0b0c', fg: '#ffffff', accent: '#ff2d8e', band: '#ff2d8e', onBand: '#0b0b0c' },
  blush: { id: 'blush', name: 'Soft blush', bg: '#ffe6f2', fg: '#3a0f25', accent: '#c8006b', band: '#3a0f25', onBand: '#ffe6f2' },
  navy: { id: 'navy', name: 'Midnight blue', bg: '#10203a', fg: '#f4f1ea', accent: '#9bc4ff', band: '#f4f1ea', onBand: '#10203a' },
  sage: { id: 'sage', name: 'Sage', bg: '#e6efe6', fg: '#1d2f22', accent: '#2f6b45', band: '#1d2f22', onBand: '#e6efe6' },
  ivory: { id: 'ivory', name: 'Ivory', bg: '#faf6ee', fg: '#2a2118', accent: '#8a5a2b', band: '#2a2118', onBand: '#faf6ee' },
};

// slots: where each photo goes on the FRONT (x, y, w, h in design units, trim-relative; a slot that touches an edge runs into the bleed).
export const TEMPLATES = [
  { id: 'full', name: 'Full photo', blurb: 'One photo fills the front. The title sits in a bar at the bottom.', photos: 1,
    slots: [{ x: 0, y: 0, w: 1000, h: 1400, bleed: true }], title: { y: 1180, h: 220, band: true, align: 'center' },
    themes: ['blackwhite', 'blackpink', 'blush', 'navy'] },
  { id: 'top', name: 'Photo on top', blurb: 'A big photo, then the title underneath on a clean page.', photos: 1,
    slots: [{ x: 0, y: 0, w: 1000, h: 900, bleed: true }], title: { y: 960, h: 360, band: false, align: 'center' },
    themes: ['blackwhite', 'blush', 'sage', 'ivory'] },
  { id: 'frame', name: 'Framed photo', blurb: 'One photo in a frame, with room around it.', photos: 1,
    slots: [{ x: 130, y: 130, w: 740, h: 800 }], title: { y: 990, h: 320, band: false, align: 'center' },
    themes: ['ivory', 'blackpink', 'navy', 'blackwhite'] },
  { id: 'duo', name: 'Two photos', blurb: 'Two photos side by side, title below.', photos: 2,
    slots: [{ x: 90, y: 150, w: 400, h: 620 }, { x: 510, y: 150, w: 400, h: 620 }], title: { y: 850, h: 440, band: false, align: 'center' },
    themes: ['blush', 'blackwhite', 'sage', 'blackpink'] },
  { id: 'trio', name: 'Three photos', blurb: 'One large photo and two small ones, title below.', photos: 3,
    slots: [{ x: 90, y: 130, w: 820, h: 480 }, { x: 90, y: 630, w: 400, h: 330 }, { x: 510, y: 630, w: 400, h: 330 }], title: { y: 1020, h: 300, band: false, align: 'center' },
    themes: ['blackwhite', 'navy', 'ivory', 'blush'] },
];

export const template = (id) => TEMPLATES.find((t) => t.id === id) || null;
export const theme = (tpl, id) => (tpl.themes.includes(id) ? T[id] : null);
export const themesOf = (tpl) => tpl.themes.map((id) => T[id]);

// Contrast of two #rrggbb colours (WCAG ratio). Used by a test: every theme pair must stay readable.
export function contrast(a, b) {
  const lum = (h) => { const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

// ---------- photo placement ("auto-crop with simple zoom and position") ----------
// crop = { zoom: 1..3, cx: 0..1, cy: 0..1 }: the point (cx, cy) of the photo sits at the middle of the slot, and the photo always covers the slot.
export function cleanCrop(c) {
  const n = (v, lo, hi, d) => { const x = Number(v); return Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d; };
  return { zoom: n(c && c.zoom, 1, MAX_ZOOM, 1), cx: n(c && c.cx, 0, 1, 0.5), cy: n(c && c.cy, 0, 1, 0.5) };
}
export function placePhoto(box, img, crop) {
  const c = cleanCrop(crop);
  const s = Math.max(box.w / img.width, box.h / img.height) * c.zoom;
  const dw = img.width * s, dh = img.height * s;
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const x = clamp(box.x + box.w / 2 - c.cx * dw, box.x + box.w - dw, box.x);
  const y = clamp(box.y + box.h / 2 - c.cy * dh, box.y + box.h - dh, box.y);
  // pixels of the PHOTO that land in this slot, over the slot's printed inches -> dots per inch
  const inchW = (box.w / TRIM.w) * TRIM.inchesW;
  const dpi = Math.round(((box.w / dw) * img.width) / inchW);
  return { x, y, w: dw, h: dh, dpi, soft: dpi < MIN_DPI };
}

// ---------- text fitting ----------
export function wrap(measure, font, size, text, maxW) {
  const out = [];
  for (const para of String(text).split(/\n/)) {
    let line = '';
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const t = line ? `${line} ${word}` : word;
      if (measure(font, size, t) <= maxW || !line) line = t; else { out.push(line); line = word; }
    }
    out.push(line);
  }
  return out;
}
// Largest size (down to min) at which the text fits the box; fits=false means it does not fit even at min.
export function fit(measure, font, text, box, { max = 64, min = 24, lead = 1.25 } = {}) {
  for (let size = max; size >= min; size -= 2) {
    const lines = wrap(measure, font, size, text, box.w);
    if (lines.length * size * lead <= box.h && lines.every((l) => measure(font, size, l) <= box.w)) return { size, lines, fits: true, lead };
  }
  return { size: min, lines: wrap(measure, font, min, text, box.w), fits: false, lead };
}

// ---------- the four pages ----------
// card = { design: { template, theme, photos: [{ fileId, width, height, crop }] }, title, turns: [{ voice, text }], sender, backLine, lovedOne, brand }
// measure(fontKey, size, text) -> width in design units (supplied by the caller from the real font files).
export function layoutCard(card, measure, bleed) {
  const tpl = template(card.design && card.design.template);
  const th = tpl && theme(tpl, card.design.theme);
  if (!tpl || !th) throw new Error('unknown template or theme');
  const issues = [];
  const page = (name, ops) => ({ name, w: TRIM.w + 2 * bleed, h: TRIM.h + 2 * bleed, bleed, ops });
  const full = (fill) => ({ t: 'rect', x: -bleed, y: -bleed, w: TRIM.w + 2 * bleed, h: TRIM.h + 2 * bleed, fill });
  const txt = (lines, x, y, size, font, fill, anchor, lead = 1.25) => lines.map((l, i) => ({ t: 'text', x, y: y + size + i * size * lead, size, font, fill, anchor, text: l }));

  // FRONT
  const front = [full(th.bg)];
  const photos = (card.design.photos || []).slice(0, tpl.photos);
  tpl.slots.forEach((s, i) => {
    const p = photos[i];
    const box = s.bleed ? { x: s.x - bleed, y: s.y - bleed, w: s.w + 2 * bleed, h: s.h + 2 * bleed } : s;
    if (!p) { issues.push({ kind: 'photo_missing', slot: i }); front.push({ t: 'rect', ...box, fill: th.accent }); return; }
    const pl = placePhoto(box, { width: p.width, height: p.height }, p.crop);
    if (pl.soft) issues.push({ kind: 'photo_soft', slot: i, dpi: pl.dpi });
    front.push({ t: 'image', slot: i, fileId: p.fileId, clip: box, draw: pl });
  });
  const tb = tpl.title;
  if (tb.band) front.push({ t: 'rect', x: -bleed, y: tb.y, w: TRIM.w + 2 * bleed, h: tb.h + bleed, fill: th.band });
  const tfill = tb.band ? th.onBand : th.fg;
  const tf = fit(measure, 'display', card.title, { w: TRIM.w - 2 * SAFE, h: tb.h - 70 }, { max: 84, min: 36, lead: 1.1 });
  if (!tf.fits) issues.push({ kind: 'title_long' });
  const ty = tb.y + (tb.h - tf.lines.length * tf.size * tf.lead) / 2 - tf.size * 0.2;
  front.push(...txt(tf.lines, TRIM.w / 2, ty, tf.size, 'display', tfill, 'middle', tf.lead));

  // INSIDE LEFT: the conversation. Two voices, set differently: theirs in the display face, yours in the body face.
  const il = [full(th.bg)];
  const turns = card.turns || [];
  const boxW = TRIM.w - 2 * SAFE, boxH = TRIM.h - 2 * SAFE - 40;
  let size = 44, laid;
  for (; size >= 26; size -= 2) {
    let y = 0; const items = [];
    for (const t of turns) {
      const font = t.voice === 'loved_one' ? 'display' : 'body';
      const lines = wrap(measure, font, size, t.text, boxW);
      items.push({ t, font, lines, y }); y += lines.length * size * 1.3 + size * 0.7;
    }
    laid = { items, h: y - size * 0.7 };
    if (laid.h <= boxH) break;
  }
  if (!laid || laid.h > boxH) issues.push({ kind: 'words_long' });
  const top = SAFE + 20 + Math.max(0, (boxH - (laid ? laid.h : 0)) / 2);
  for (const it of laid ? laid.items : []) il.push(...txt(it.lines, SAFE, top + it.y, size, it.font, it.t.voice === 'loved_one' ? th.accent : th.fg, 'start', 1.3));

  // INSIDE RIGHT: the sender's closing, centred.
  const ir = [full(th.bg), ...txt(['With love,'], TRIM.w / 2, 560, 44, 'body', th.fg, 'middle'), ...txt([card.sender || ''], TRIM.w / 2, 640, 72, 'display', th.accent, 'middle', 1.1)];
  if (measure('display', 72, card.sender || '') > TRIM.w - 2 * SAFE) issues.push({ kind: 'sender_long' });

  // BACK: the sender-name line and the brand, nothing else (no AI wording is printed on the card).
  const bf = fit(measure, 'body', card.backLine || '', { w: TRIM.w - 2 * SAFE - 60, h: 260 }, { max: 40, min: 26, lead: 1.35 });
  if (!bf.fits) issues.push({ kind: 'back_long' });
  const back = [full(th.bg), ...txt(bf.lines, TRIM.w / 2, 520, bf.size, 'body', th.fg, 'middle', bf.lead),
    { t: 'rect', x: TRIM.w / 2 - 40, y: 1140, w: 80, h: 6, fill: th.accent },
    ...txt([card.brand || ''], TRIM.w / 2, 1170, 34, 'display', th.fg, 'middle')];

  return { pages: [page('front', front), page('inside_left', il), page('inside_right', ir), page('back', back)], issues };
}

// Draws one page as SVG. `href(fileId)` gives the address (or a data: URI for rendering) of a photo.
export function pageToSvg(pg, href, esc = (s) => s) {
  const vb = `${-pg.bleed} ${-pg.bleed} ${pg.w} ${pg.h}`;
  let defs = '', body = '', n = 0;
  for (const o of pg.ops) {
    if (o.t === 'rect') body += `<rect x="${o.x}" y="${o.y}" width="${o.w}" height="${o.h}" fill="${o.fill}"/>`;
    else if (o.t === 'image') {
      const id = `c${n++}`;
      defs += `<clipPath id="${id}"><rect x="${o.clip.x}" y="${o.clip.y}" width="${o.clip.w}" height="${o.clip.h}"/></clipPath>`;
      body += `<g clip-path="url(#${id})"><image href="${esc(href(o.fileId))}" x="${o.draw.x}" y="${o.draw.y}" width="${o.draw.w}" height="${o.draw.h}" preserveAspectRatio="none"/></g>`;
    } else if (o.t === 'text') {
      const f = FONTS[o.font];
      body += `<text x="${o.x}" y="${o.y}" font-family="${f.family}" font-size="${o.size}" font-weight="${f.weight}" fill="${o.fill}" text-anchor="${o.anchor}">${esc(o.text)}</text>`;
    }
  }
  return { vb, defs, body, w: pg.w, h: pg.h };
}
