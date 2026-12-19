import { addDays, diffDays, isDate, prettyYear } from './dates.js';

// Can Brittany make this need-by date, and is it a rush? Decided on the server from her settings, never from the browser.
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

// Turn what the buyer chose into priced lines. Prices come from the item config in D1 only.
export function priceLines(config, chosen) {
  const lines = [];
  for (const def of config.lines || []) {
    const c = chosen?.[def.key] || {};
    let qty = parseInt(c.qty, 10);
    if (!Number.isFinite(qty)) qty = def.qty_default ?? 0;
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

export function totals(subtotal, rushFee = 0) {
  const total = subtotal + rushFee;
  const deposit = Math.ceil(total / 2); // 50% deposit; the odd cent goes to the deposit
  return { total, deposit, balance: total - deposit };
}
export function cardPrice(n, s) {
  const v = { 1: Number(s.card_price_1), 2: Number(s.card_price_2), 3: Number(s.card_price_3) }[n];
  return Number.isFinite(v) ? v : null;
}
