// The pieces of the card flow that show a design: the grid on the "Pick a design" step, the small "your design" strip with Change design, and the
// finish-step front with the customer's photo laid over the design's photo oval. Pure markup; the routes decide what each link does.
import { html, raw } from './util.js';
import { thumbSrc } from './pick.js';
import { LIB_STYLES } from './library.js';
import { STYLES } from './designs.js';
import { DESIGN_SPEC } from './designspec.js';
import { SHEET } from './printsetup.js';

const STYLE_NAMES = { ...STYLES, ...LIB_STYLES };

// The photo spot for the finish-step preview: a library design's oval (a CSS class), or the spot Brittny marked on her own upload (inline box).
// An upload she marked no photo spot on is a finished picture: hasPhotoSpot is false and the builder says there is no photo to add.
export const slotClass = (ref) => (DESIGN_SPEC[ref] ? `slot-${DESIGN_SPEC[ref].s}` : '');
export const hasPhotoSpot = (d) => !!(d && (DESIGN_SPEC[d.ref] || d.setup?.photo));
// The back verse: a library design's own, or the words Brittny wrote for her upload (Spanish falls back to her English when she left it blank).
export const verseOf = (d, lang = 'en') => {
  const es = lang === 'es';
  if (d && DESIGN_SPEC[d.ref]) return DESIGN_SPEC[d.ref][es ? 'es' : 'en'];
  return d?.setup ? (es ? d.setup.es || d.setup.en : d.setup.en) : '';
};

const inner = (d) => html`<img src="${thumbSrc(d.ref)}" alt="${d.name}" width="425" height="583" loading="lazy" decoding="async"><b>${d.name}</b><small>${STYLE_NAMES[d.style] || ''}</small>`;

// links: each tile is a link (pick(ref) -> url). With post set, each tile is a submit button named d inside one form instead.
export function designGrid(designs, { pick, larger, post }) {
  const tile = (d) => html`<li class="gal-card">${post ? html`<button class="gal-link pickbtn" type="submit" name="d" value="${d.ref}" aria-label="Use ${d.name}">${inner(d)}</button>` : html`<a class="gal-link" href="${pick(d.ref)}" aria-label="Use ${d.name}">${inner(d)}</a>`}<a class="small gal-more" href="${larger(d.ref)}">See ${d.name} larger</a></li>`;
  const ul = html`<ul class="gal">${designs.map(tile)}</ul>`;
  return post ? html`<form method="post" action="${post}">${ul}</form>` : ul;
}

// The chosen design, small, with the way to change it. A design that has left the shelf is named in words (its picture is no longer served).
export const designStrip = (d, changeHref, gone = false) => d
  ? html`<div class="designstrip"><img src="${thumbSrc(d.ref)}" alt="" width="52" height="71"><p><span class="small">Your design</span><b>${d.name}</b></p>${changeHref ? html`<a class="chg" href="${changeHref}">Change design</a>` : ''}</div>`
  : gone ? html`<div class="designstrip"><p><span class="small">Your design</span><b>Your chosen design is no longer on our shelf. It will still print as you chose it.</b></p>${changeHref ? html`<a class="chg" href="${changeHref}">Change design</a>` : ''}</div>` : '';

// The front on the finish step: the design's picture, with the photo placed in its oval (the same place the printer puts it).
// An upload with Brittny's own photo spot is drawn as an SVG on the sheet's millimetres (the page allows no inline styles), clipped the way the printer clips.
export const frontPreview = (d, photoSrc) => {
  const b = d.setup?.photo;
  if (b) {
    const clip = d.setup.shape === 'rect' ? html`<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="1.5"/>` : html`<ellipse cx="${b.x + b.w / 2}" cy="${b.y + b.h / 2}" rx="${b.w / 2}" ry="${b.h / 2}"/>`;
    return html`<div class="dfront"><svg class="art" viewBox="0 0 ${SHEET.w} ${SHEET.h}" role="img" aria-label="Front of your card: ${d.name}${photoSrc ? ', with your photo' : ''}"><defs><clipPath id="pspot">${clip}</clipPath></defs><image href="${thumbSrc(d.ref)}" x="0" y="0" width="${SHEET.w}" height="${SHEET.h}" preserveAspectRatio="none"/>${photoSrc ? html`<image href="${photoSrc}" x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" preserveAspectRatio="xMidYMid slice" clip-path="url(#pspot)"/>` : ''}</svg></div>`;
  }
  return html`<div class="dfront ${slotClass(d.ref)}"><img class="art" src="${thumbSrc(d.ref)}" alt="Front of your card: ${d.name}" width="425" height="583">${photoSrc && hasPhotoSpot(d) ? html`<img class="pic" alt="Your photo" src="${photoSrc}">` : ''}</div>`;
};
