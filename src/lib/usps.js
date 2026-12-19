// USPS Ground Advantage RETAIL price for one parcel, from the tables in usps-data/ (public USPS sources, rebuilt by scripts/usps-refresh.mjs).
// ADMIN ONLY: this helps Brittny compare what the post office charges with the flat shipping fee. It never touches a customer price.
// Rules (checked against https://pe.usps.com/text/dmm300/Notice123.htm and DMM 133.1.4, 19 Dec 2026):
//  - under 16 oz: ounce tiers (4, 8, 12, 15.999); 16 oz and up: whole pounds, rounded up, to 70 lb.
//  - over 1,728 cubic inches (1 cu ft): the greater of actual and dimensional weight (each side rounded up to the inch, divided by 139, rounded up).
//    A dimensional weight over 70 lb is charged at the 70 lb price; an ACTUAL weight over 70 lb is refused.
//  - length plus girth over 108 in and up to 130 in: the oversized price; over 130 in: refused.
//  - surcharges: longest side over 22 and up to 30 in +$4.50; over 30 in +$10; over 2 cu ft (3,456 cu in) +$21.
import { ZONES, ZONES_EFFECTIVE } from './usps-data/zones.js';
import { RATES, RATES_EFFECTIVE } from './usps-data/rates.js';

export const DIM_DIVISOR = 139;
export const STALE_AFTER = '2027-01-17';          // the next USPS price change (proposed); after it the stored table is out of date
const STALE_MONTHS = 7;
export const REFUSALS = {
  BAD_ZIP: 'That ZIP code does not look right. Type the 5 digits.',
  NO_ZONE: 'USPS has no zone for that ZIP code from your pickup area.',
  BAD_SIZE: 'Type the length, width and height of the box in inches, and what it weighs.',
  OVER_70LB: 'USPS Ground Advantage takes parcels up to 70 pounds. This one weighs more.',
  OVER_SIZE: 'USPS Ground Advantage takes parcels up to 130 inches of length plus girth. This box is bigger.'
};
const refuse = (code) => ({ refused: code, message: REFUSALS[code] });
const up = (n) => Math.ceil(n - 1e-9);
const num = (v) => (v === '' || v == null ? NaN : Number(v));

export function zoneFor(origin3, zip, ounces) {
  const z = ZONES[origin3];
  if (!z) return null;
  const zip5 = Number(zip), zip3 = Math.floor(zip5 / 100);
  for (const [lo, hi, zone, svc] of z.exceptions) {
    if (zip5 < lo || zip5 > hi) continue;
    if (!svc || (svc.startsWith('USPS Ground Advantage (< 16') && ounces < 16)) return zone;
  }
  const r = z.ranges.find(([lo, hi]) => zip3 >= lo && zip3 <= hi);
  return r ? r[2] : null;
}

// stale: the stored prices are older than the table says they stay good (7 months after they took effect, or past the next change date).
export function tableStale(onDate) {
  const d = new Date(onDate + 'T00:00:00Z'), eff = new Date(RATES_EFFECTIVE + 'T00:00:00Z');
  eff.setUTCMonth(eff.getUTCMonth() + STALE_MONTHS);
  return onDate >= STALE_AFTER || d >= eff;
}

export function uspsGroundRetail({ zip, lbs = 0, oz = 0, l, w, h, onDate, origin = '381' }) {
  zip = String(zip || '').trim();
  if (!/^\d{5}$/.test(zip)) return refuse('BAD_ZIP');
  const L = num(l), W = num(w), H = num(h);
  const weightOz = (num(lbs) || 0) * 16 + (num(oz) || 0);
  if (![L, W, H].every((x) => x > 0 && x < 1000) || !(weightOz > 0) || weightOz > 100000) return refuse('BAD_SIZE');
  if (weightOz > 70 * 16) return refuse('OVER_70LB');
  const dims = [L, W, H].map(up).sort((a, b) => b - a);          // longest first, each rounded up to the next inch
  const cuIn = dims[0] * dims[1] * dims[2];
  const girthPlus = dims[0] + 2 * (dims[1] + dims[2]);
  if (girthPlus > 130) return refuse('OVER_SIZE');
  const zone = zoneFor(origin, zip, weightOz);
  if (!zone) return refuse('NO_ZONE');
  let dimApplied = false, billedLb = null, billedLabel, cents;
  let billedOz = weightOz;
  if (cuIn > 1728) {
    const dimLb = up(cuIn / DIM_DIVISOR);
    if (dimLb * 16 > weightOz) { dimApplied = true; billedOz = dimLb * 16; }
  }
  if (billedOz < 16) {
    const tier = billedOz <= 4 ? '4' : billedOz <= 8 ? '8' : billedOz <= 12 ? '12' : '15.999';
    cents = RATES.light[tier][zone - 1]; billedLabel = tier === '15.999' ? 'under 16 oz' : `up to ${tier} oz`;
  } else {
    billedLb = Math.min(70, up(billedOz / 16));
    cents = RATES.lbs[String(billedLb)][zone - 1]; billedLabel = `${billedLb} lb`;
  }
  const oversized = girthPlus > 108;
  if (oversized) cents = RATES.oversized[zone - 1];
  const extras = [];
  if (dims[0] > 30) extras.push(['Longest side over 30 in', 1000]); else if (dims[0] > 22) extras.push(['Longest side over 22 in', 450]);
  if (cuIn > 3456) extras.push(['Box over 2 cubic feet', 2100]);
  cents += extras.reduce((a, [, c]) => a + c, 0);
  const effective = RATES_EFFECTIVE;
  return { zone, billedLb, billedLabel, cents, tableDate: effective, zonesDate: ZONES_EFFECTIVE, dimApplied, oversized, extras: extras.map(([n, c]) => ({ label: n, cents: c })), stale: tableStale(onDate || new Date().toISOString().slice(0, 10)) };
}
