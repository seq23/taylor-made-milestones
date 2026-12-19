import { addDays, diffDays, isDate, prettyYear } from './dates.js';

// Can Brittny make this need-by date, and is it a rush? Decided on the server from her settings, never from the browser.
export function needByCheck({ needBy, today, leadDays, rushOpen, rushMinDays, maxDays = 365 }) {
  const earliestStandard = addDays(today, leadDays);
  const earliestRush = rushOpen ? addDays(today, rushMinDays) : null;
  const base = { earliestStandard, earliestRush };
  if (!needBy || !isDate(needBy)) return { ok: false, rush: false, error: 'Please choose the date you need it by.', ...base };
  if (needBy < today) return { ok: false, rush: false, error: 'That date has already passed. Please choose a later date.', ...base };
  if (diffDays(needBy, today) > maxDays) return { ok: false, rush: false, error: 'That is further out than we can book. Please choose a nearer date.', ...base };
  if (needBy >= earliestStandard) return { ok: true, rush: false, ...base };
  if (rushOpen && needBy >= earliestRush) return { ok: true, rush: true, ...base };
  const hint = rushOpen
    ? `The soonest we can make is ${prettyYear(earliestRush)} with rush.`
    : `Rush is closed right now. The soonest we can make is ${prettyYear(earliestStandard)}.`;
  return { ok: false, rush: false, error: `We can\u2019t promise ${prettyYear(needBy)}. ${hint} You can text us if the date can\u2019t move.`, ...base };
}

// Shipped orders: making time plus the mail. True when, made on time, a mailed order could still land after the need-by date.
export function shipMayBeLate({ needBy, today, makeDays, transitDays }) {
  if (!needBy || !isDate(needBy)) return false;
  return addDays(today, Math.max(0, makeDays) + Math.max(0, transitDays)) > needBy;
}

// Turn what the buyer chose into priced lines. Prices come from the item config in D1 only.
export function priceLines(config, chosen) {
  const lines = [];
  for (const def of config.lines || []) {
    const c = chosen?.[def.key] || {};
    let qty = parseInt(c.qty, 10);
    if (!Number.isFinite(qty)) qty = def.qty_default ?? 0;
    if (def.tiers?.length) {
      // Posted tiers ("1 for $65, 2 for $120"): the amount must be one of the tiers saved on the item. The price is the tier's, never the browser's.
      const tier = def.tiers.find((t) => t.qty === qty);
      if (!tier) return { ok: false, error: `${def.label}: please choose one of the amounts listed.` };
      // An option (a size) adds its extra per piece on top of the posted tier price.
      const opt = def.options?.length ? (def.options.find((o) => o.id === c.option) || def.options[0]) : null;
      const line = tier.cents + (opt?.delta_cents || 0) * qty;
      lines.push({ key: def.key, label: def.label, option: opt?.label || null, qty, unit_cents: Math.round(line / qty), line_cents: line, tier: true });
      continue;
    }
    if (qty === 0 && (def.qty_min ?? 1) === 0) continue;
    const min = def.qty_min ?? 1, max = def.qty_max ?? 500;
    if (qty < min || qty > max) return { ok: false, error: `${def.label}: please choose between ${min} and ${max}.` };
    let unit = def.unit_cents, optLabel = null;
    if (def.options?.length) {
      const opt = def.options.find((o) => o.id === c.option) || def.options[0];
      unit += opt.delta_cents || 0; optLabel = opt.label;
    }
    lines.push({ key: def.key, label: def.label, option: optLabel, qty, unit_cents: unit, line_cents: unit * qty });
  }
  if (!lines.length) return { ok: false, error: 'Please choose at least one item.' };
  return { ok: true, lines, subtotal: lines.reduce((s, l) => s + l.line_cents, 0) };
}

// Rush fee: a percent of the subtotal, with a floor. Charged only when the need-by date is faster than the item's own standard turnaround
// (needByCheck says so); a date that fits the normal turnaround never pays it. Under rush_hot_days from today the higher tier applies.
export function rushFee(S, subtotal, needBy, today) {
  const n = (k, d) => { const v = Number(S[k]); return Number.isFinite(v) && v >= 0 ? v : d; };
  const hot = diffDays(needBy, today) < n('rush_hot_days', 2);
  const pct = hot ? n('rush_hot_pct', 50) : n('rush_pct', 25);
  const floor = hot ? n('rush_hot_min_cents', 2500) : n('rush_min_cents', 1000);
  return Math.max(Math.round(subtotal * pct / 100), Math.round(floor));
}
// Quotes: the rush fee applies when rush is open and the need-by date is sooner than the normal turnaround (the item's own, else the heavy default).
// The date alone decides; the owner may waive it, but can never add it for a date that fits the normal turnaround.
export function quoteRushApplies(S, { needBy, today, leadDays }) {
  if (S.rush_open !== '1' || !needBy || !isDate(needBy) || !isDate(today)) return false;
  const lead = Number(leadDays) > 0 ? Number(leadDays) : (Number(S.lead_days_heavy) > 0 ? Number(S.lead_days_heavy) : 10);
  return needBy < addDays(today, lead);
}
// ONE flat shipping rate for every shippable item (ship_small_cents; the medium and large keys are kept but ignored).
// null = quote only (tables and trays) or an unknown class: shipping is not offered at checkout.
export function shipFee(S, shipClass) {
  if (!['small', 'medium', 'large'].includes(shipClass)) return null;
  const v = Number(S.ship_small_cents);
  return Number.isFinite(v) && v >= 0 ? Math.round(v) : null;
}
// Add-ons ("a single button, $5 each, with any order"): priced from the add-on items saved in the shop, never from the browser.
// addons = [{ item, qty }]. A qty outside 0..10 is refused. Returns lines to append to the order's lines.
export function addonLines(addons) {
  const lines = [];
  for (const { item, qty } of addons) {
    if (!Number.isInteger(qty) || qty < 0 || qty > 10) return { ok: false, error: `${item.name}: please choose 0 to 10.` };
    if (qty === 0) continue;
    const def = (item.config?.lines || [])[0];
    if (!item.config?.addon || !item.active || !def?.unit_cents) return { ok: false, error: `${item.name} is not available as an add-on.` };
    lines.push({ key: 'addon:' + item.slug, label: item.name + ' (add-on)', option: null, qty, unit_cents: def.unit_cents, line_cents: def.unit_cents * qty });
  }
  return { ok: true, lines };
}
export function totals(subtotal, rushFee = 0, shipping = 0) {
  const total = subtotal + rushFee + shipping;
  return { total }; // full payment at checkout; there is no deposit or balance
}
export function cardPrice(n, s) {
  const v = { 1: Number(s.card_price_1), 2: Number(s.card_price_2), 3: Number(s.card_price_3) }[n];
  return Number.isFinite(v) ? v : null;
}
