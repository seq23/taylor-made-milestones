// Invoices for quoted orders: lines she types (what, how many, price each), the flat shipping fee if she ticks it, and Tennessee sales tax.
// ONE place builds the numbers (buildInvoice) and ONE place reads them back for every surface (invoiceView): the admin page, the email,
// the customer's pay page and the Stripe checkout all show the same lines, so the total cannot differ between them.
// All money is whole cents. The tax rate comes from Settings (tn_tax_pct); the shipping fee from Settings (ship_small_cents). Nothing here sets a price.
import { taxFor } from './delivery.js';
import { shipFee, rushFee } from './pricing.js';
import { clean, money } from './util.js';

export const MAX_LINES = 6;
export const MAX_QTY = 10000;
export const MAX_TOTAL_CENTS = 5000000; // $50,000: a typo guard, far above any order here

// "12", "12.5", "$1,200.00" -> cents. Anything else (negative, 3 decimals, letters, empty) -> null.
export function parseCents(s) {
  const t = String(s ?? '').replace(/[$,\s]/g, '');
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(t)) return null;
  const [d, c = ''] = t.split('.');
  return Number(d) * 100 + Number((c + '00').slice(0, 2));
}

// rows: [{ label, qty, each }] as typed. A row left completely empty is skipped; a half-filled row is refused, never guessed.
export function buildInvoice(S, rows, { shipping = false, taxable = false, rush = null } = {}) {  // rush: { needBy, today } adds the Settings rush fee on the lines
  const lines = [];
  for (let i = 0; i < rows.length; i++) {
    const label = clean(rows[i].label, 120), qtyS = String(rows[i].qty ?? '').trim(), eachS = String(rows[i].each ?? '').trim();
    if (!label && !qtyS && !eachS) continue;
    const n = i + 1;
    if (!label) return { ok: false, error: `Line ${n} needs a description.` };
    if (!/^\d{1,5}$/.test(qtyS) || Number(qtyS) < 1 || Number(qtyS) > MAX_QTY) return { ok: false, error: `Line ${n}: how many must be a whole number from 1 to ${MAX_QTY}.` };
    const each = parseCents(eachS);
    if (each === null || each < 1) return { ok: false, error: `Line ${n}: the price each must be in dollars, like 2.50.` };
    const qty = Number(qtyS);
    lines.push({ label, qty, each_cents: each, line_cents: qty * each });
  }
  if (!lines.length) return { ok: false, error: 'Add at least one line: what it is, how many and the price each.' };
  let ship = 0;
  if (shipping) {
    const f = shipFee(S, 'small');
    if (f === null) return { ok: false, error: 'The shipping fee in Settings is not a valid number, so shipping can\u2019t be added. Fix it in Settings first.' };
    ship = f;
  }
  const subtotal = lines.reduce((a, l) => a + l.line_cents, 0);
  const rushCents = rush ? rushFee(S, subtotal, rush.needBy, rush.today) : 0;
  const tax = taxFor(S, subtotal + rushCents + ship, Boolean(taxable));
  const total = subtotal + rushCents + ship + tax;
  if (total < 100) return { ok: false, error: 'The total must be at least $1.' };
  if (total > MAX_TOTAL_CENTS) return { ok: false, error: `The total is over ${money(MAX_TOTAL_CENTS)}. Check the quantities and prices.` };
  return { ok: true, lines, subtotal_cents: subtotal, rush_fee_cents: rushCents, ship_cents: ship, tax_cents: tax, total_cents: total };
}

// Read a saved order back as display rows. A quote saved before invoices existed has no lines: it shows as one line for its total.
// consistent=false means the saved parts do not add up to the saved total: the pay page then refuses to take payment.
export function invoiceView(o, S = {}) {
  let saved = [];
  try { saved = JSON.parse(o.lines_json || '[]'); } catch { saved = []; }
  const total = Number(o.total_cents) || 0, ship = Number(o.ship_cents) || 0, tax = Number(o.tax_cents) || 0, rush = Number(o.rush_fee_cents) || 0;
  let lines = saved.filter((l) => l && Number.isInteger(l.line_cents));
  if (!lines.length && total > 0 && !ship && !tax && !rush) lines = [{ label: o.item_name || 'Your order', qty: 1, each_cents: total, line_cents: total }];
  const sum = lines.reduce((a, l) => a + l.line_cents, 0) + rush + ship + tax;
  const rows = lines.map((l) => ({ text: l.qty > 1 ? `${l.label} \u00d7 ${l.qty} at ${money(l.each_cents ?? Math.round(l.line_cents / l.qty))} each` : l.label, cents: l.line_cents }));
  if (rush) rows.push({ text: 'Rush fee (needed sooner than our usual turnaround)', cents: rush });
  if (ship) rows.push({ text: 'Shipping (flat fee)', cents: ship });
  if (tax) rows.push({ text: 'Tennessee sales tax', cents: tax });
  return { rows, total_cents: total, consistent: lines.length > 0 && sum === total };
}

// The same rows as plain text, for the email and the Stripe description.
export const invoiceText = (v) => v.rows.map((r) => `${r.text}: ${money(r.cents)}`).concat(`Total: ${money(v.total_cents)}`).join('\n');

// A phone number for tel:/sms: links: 10 digits (a leading 1 dropped), else null.
export function smsDigits(phone) {
  let d = String(phone || '').replace(/\D/g, '');
  if (d.length === 11 && d.startsWith('1')) d = d.slice(1);
  return d.length === 10 ? d : null;
}
