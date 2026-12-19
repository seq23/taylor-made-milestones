// Sales tax rules. Every amount is rebuilt on the server from these; the browser sends addresses, never money.
// The rate comes from Settings (tn_tax_pct), never typed again anywhere else. Fulfillment is shipping or free pickup only.

const STATES = { tennessee: 'TN', tn: 'TN' };
export const normState = (s) => { const k = String(s || '').trim().replace(/\./g, '').toLowerCase(); return STATES[k] || k.toUpperCase().slice(0, 2); };
const zip5 = (z) => (String(z || '').trim().match(/^(\d{5})(?:-\d{4})?$/) || [])[1] || '';
export const normZip = zip5;

// A Tennessee address is one whose state says Tennessee OR whose ZIP is in Tennessee's range (370-385), so a made-up state
// with a Tennessee ZIP is still taxed.
export function isTnAddress({ state, zip }) {
  const z = zip5(zip);
  return normState(state) === 'TN' || (z !== '' && Number(z.slice(0, 3)) >= 370 && Number(z.slice(0, 3)) <= 385);
}
export const taxPct = (S) => { const v = Number(S.tn_tax_pct); return Number.isFinite(v) && v >= 0 && v <= 15 ? v : 9.75; };
// Tax on pickup and Tennessee shipping addresses; none on shipping elsewhere.
export function taxFor(S, baseCents, taxable) { return taxable ? Math.round(baseCents * taxPct(S) / 100) : 0; }
// The one pickup sentence. The owner edits it in Settings (pickup_address); every page and email reads it from there.
// Whatever Brittny types, it reads as a meeting spot, never as a place she works or a store (Sequoia 19 Dec 2026: the Walmart lot "reads lik thats where she works").
export const pickupSpot = (S) => String(S.pickup_address || '').trim().replace(/^free\s+pickup\s*(at|:)?\s*/i, '');
export const pickupLine = (S) => pickupSpot(S) ? `Free pickup at a meeting spot (not a store): ${pickupSpot(S)}` : `Free pickup in Tennessee. We text you a time when your order is ready.`;
