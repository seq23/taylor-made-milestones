// Choosing a design for a card. The ref is a library catalog id or 'u<id>' (one of the shop's uploads) and is checked here, on the server, every time:
// a ref that is unknown, retired, malformed or made up gets the default design, never an error page and never anything but a live design.
import { publicGallery, CATALOG_ID } from './library.js';

// Only these two shapes are ever looked up or used in a storage key.
export const isRef = (s) => typeof s === 'string' && (/^u\d+$/.test(s) || CATALOG_ID.test(s));

// The default for an occasion: the first shop-made (library) design for it, else the first library design, else anything live. null when nothing is live.
export const pickDefault = (designs, occ) => {
  const lib = designs.filter((d) => !d.upload);
  return lib.find((d) => d.occasions.includes(occ)) || lib[0] || designs[0] || null;
};

// -> the live design for `ref`; else the one for `keep` (the card's current design) when it is still live; else the default.
export async function resolveDesign(env, ref, occ, keep = '') {
  const { designs } = await publicGallery(env);
  const by = (r) => (isRef(r) ? designs.find((d) => d.ref === r) : null);
  return by(ref) || by(keep) || pickDefault(designs, occ);
}

// The designs to show for an occasion; all of them when asked, or when the occasion has none made for it.
export const designsFor = (designs, occ, all) => {
  const own = designs.filter((d) => d.occasions.includes(occ));
  return all || !own.length ? designs : own;
};

export const thumbSrc = (ref) => `/card-designs/img/${ref}/front?s=thumb`;

// Where "Start a card with this design" goes: the flow with the design chosen and the occasion when the shop has one (the one being browsed first,
// else the design's first), otherwise the occasion page, which keeps the design. Only active shop occasions count.
export const startHref = (ctx, d, prefer = '') => {
  const live = new Set((ctx.occasions || []).filter((o) => o.active).map((o) => o.slug));
  const o = (prefer && live.has(prefer) && d.occasions.includes(prefer) && prefer) || d.occasions.find((x) => live.has(x));
  return o ? `/cards/new?o=${o}&d=${d.ref}` : `/cards/occasion?d=${d.ref}`;
};
