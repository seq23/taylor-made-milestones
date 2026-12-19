// Microsoft Clarity (visitor recordings), added 19 Dec 2026. One project per site; the ids are public (they sit in every page's source).
// Setup docs: https://learn.microsoft.com/en-us/clarity/setup-and-installation/clarity-setup ; masking: .../clarity-masking
// Clarity is loaded ONLY on public pages. It is never loaded on /admin, the checkout, order, proof or pay pages, anything that carries a
// private link token in its address, or a card-builder page after it has a card's own address (their web addresses would reach Microsoft). A local or
// workers.dev address has no project, so a preview or test never records. If Clarity is down, the loader fails silently and the page works.
export const CLARITY_PROJECTS = { 'heavenlyhello.co': 'zvbdq7kcrv', 'taylormademilestones.com': 'zvbe2z3i2m' };

const PRIVATE_PREFIXES = ['/admin', '/api', '/webhooks', '/pay', '/test-checkout', '/checkout', '/order', '/proof'];
const hostOf = (url) => String(url?.hostname || '').toLowerCase().replace(/^www\./, '');

export function clarityPathAllowed(pathname, search = '') {
  const p = String(pathname || '/').toLowerCase();
  if (PRIVATE_PREFIXES.some((x) => (x.endsWith('/') ? p.startsWith(x) : p === x || p.startsWith(x + '/')))) return false;
  if (/^\/cards\/(?!new$)./.test(p)) return false; // /cards (the picker) and /cards/new (the start of the builder) are open; every card of someone's is not
  const q = new URLSearchParams(search);
  return !(q.has('t') || q.has('token') || q.has('draft'));
}

// The project id for this request, or '' when Clarity must not load.
export function clarityIdFor(url) {
  if (!url) return '';
  const id = CLARITY_PROJECTS[hostOf(url)] || '';
  return id && clarityPathAllowed(url.pathname, url.search) ? id : '';
}

// Pages where the person types or sees something personal get data-clarity-mask on <main>: the card builder, product pages (photo upload previews), the custom-order and contact
// forms, and the checkout, order, proof and pay pages (belt and braces: Clarity is not loaded on the token ones at all).
export function clarityMaskPath(pathname) {
  return /^\/(cards\/.|shop\/.|custom|contact|checkout|order|proof|pay)/i.test(String(pathname || ''));
}

// Only the pages Clarity is allowed on may carry its Content-Security-Policy opening.
export function clarityCsp(pathname, search = '') {
  return clarityPathAllowed(pathname, search) && !/^\/admin(\/|$)/i.test(String(pathname || ''));
}
