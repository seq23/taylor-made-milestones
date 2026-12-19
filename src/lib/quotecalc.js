// The "suggested price" helper for the quote screen. Formula and ladder from pricing.md section 3. A suggestion only: Brittany can always type her own price.
// margin = (price - cost - labor - card fee) / price, so price = (cost + labor + fixed fee) / (1 - margin - card fee %).

// Charm prices: 15, 19, 25, 29 ... 75, 85, 95, then every $10 ending in 5 up to 195, then every $25 from 210 (ending in 5 or 0).
export function charmLadder() {
  const out = [15, 19, 25, 29, 35, 39, 45, 49, 55, 59, 65, 69, 75, 85, 95];
  for (let d = 105; d <= 195; d += 10) out.push(d);
  for (let d = 210; d <= 5000; d += 25) out.push(d);
  return out.map((d) => d * 100);
}
const LADDER = charmLadder();
// Round UP to the next charm price. Below the ladder's first rung returns that rung. Above the last rung returns whole dollars.
export function charm(cents) {
  for (const c of LADDER) if (cents <= c) return c;
  return Math.ceil(cents / 100) * 100;
}

// in: { cogsCents, minutes, qty, bundle, designFeeCents }; S: settings. Returns { ok, ... } or { ok:false, error }.
export function suggestPrice(S, { cogsCents, minutes, qty, bundle = false, designFeeCents = 0 }) {
  const num = (k, d) => { const n = Number(S[k]); return Number.isFinite(n) ? n : d; };
  if (![cogsCents, minutes, qty].every(Number.isFinite) || cogsCents < 0 || minutes < 0 || !(qty >= 1)) return { ok: false, error: 'Enter the cost, the minutes and how many.' };
  const laborCents = Math.round(minutes * (num('labor_rate_cents', 2000) / 60) * qty);
  const baseCents = cogsCents * qty + laborCents;
  const bulk = bundle || qty >= num('bulk_min_qty', 10);
  const margin = num(bulk ? 'margin_bulk_pct' : 'margin_single_pct', bulk ? 40 : 50) / 100;
  const feePct = num('fee_pct', 2.9) / 100;
  const divisor = 1 - margin - feePct;
  if (!(divisor > 0.05)) return { ok: false, error: 'The margin and card fee in Settings leave no room for a price.' };
  const rawCents = Math.ceil((baseCents + num('fee_fixed_cents', 30)) / divisor) + designFeeCents;
  return { ok: true, bulk, laborCents, baseCents, rawCents, suggestedCents: charm(rawCents) };
}
