// Local delivery and sales tax rules. Every amount is rebuilt on the server from these; the browser sends addresses, never money.
// Rates come from Settings (local_delivery_cents, tn_tax_pct), never typed again anywhere else.
import { todayIn, isDate } from './dates.js';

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
// Local delivery is Memphis only: city Memphis, Tennessee, ZIP 381xx.
export function isLocalAddress({ city, state, zip }) {
  return String(city || '').trim().toLowerCase() === 'memphis' && normState(state) === 'TN' && zip5(zip).startsWith('381');
}
export const localFee = (S) => { const v = Math.round(Number(S.local_delivery_cents)); return Number.isFinite(v) && v >= 0 ? v : 1500; };
export const taxPct = (S) => { const v = Number(S.tn_tax_pct); return Number.isFinite(v) && v >= 0 && v <= 15 ? v : 9.75; };
// Tax on pickup, local delivery and Tennessee shipping addresses; none on shipping elsewhere.
export function taxFor(S, baseCents, taxable) { return taxable ? Math.round(baseCents * taxPct(S) / 100) : 0; }
export const isTime = (t) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(t || ''));
// The service date must be real, today or later, and not before the date the order can be ready.
export function serviceDateProblem(date, needBy, today = todayIn()) {
  if (!isDate(date)) return 'Please choose the date of the service.';
  if (date < today) return 'The service date can\u2019t be in the past.';
  if (needBy && date < needBy) return 'That date is earlier than the \u201cneeded by\u201d date on your order. Please choose the same day or later.';
  return null;
}
