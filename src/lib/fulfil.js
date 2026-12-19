// Shipping with tracking, and refunds in full, both started from the admin order page.
// Docs: https://docs.stripe.com/api/refunds/create , https://docs.stripe.com/error-codes#charge-already-refunded
import { nowIso } from './util.js';

export const CARRIERS = { usps: 'USPS', ups: 'UPS', fedex: 'FedEx' };
const TRACK = {
  usps: (n) => `https://tools.usps.com/go/TrackConfirmAction?tLabels=${n}`,
  ups: (n) => `https://www.ups.com/track?tracknum=${n}`,
  fedex: (n) => `https://www.fedex.com/fedextrack/?trknbr=${n}`
};
// A tracking number is letters and digits only (spaces and dashes typed from a label are dropped), 8 to 40 long.
export function cleanTracking(raw) {
  const n = String(raw || '').toUpperCase().replace(/[\s-]/g, '');
  return /^[A-Z0-9]{8,40}$/.test(n) ? n : null;
}
export function trackingUrl(carrier, number) { return TRACK[carrier] && number ? TRACK[carrier](encodeURIComponent(number)) : null; }

// Refund every paid payment on the order in full. Returns { ok, cents } or { ok:false, error }.
// The order is marked refunded only for payments Stripe confirmed; a Stripe outage leaves the order exactly as it was.
export async function refundInFull(env, order) {
  const { results: pays } = await env.DB.prepare("SELECT * FROM payments WHERE order_id=? AND status='paid' AND refund_id IS NULL").bind(order.id).all();
  if (!pays.length) return { ok: false, error: 'There is no payment on this order to refund.' };
  let cents = 0;
  for (const p of pays) {
    let refundId;
    if (p.provider === 'local-test') refundId = 'test_refund_' + p.id;
    else if (p.provider === 'stripe' && p.provider_payment_id && env.STRIPE_SECRET_KEY) {
      try {
        const res = await fetch('https://api.stripe.com/v1/refunds', {
          method: 'POST',
          headers: { authorization: `Bearer ${env.STRIPE_SECRET_KEY}`, 'content-type': 'application/x-www-form-urlencoded', 'idempotency-key': `tmm-refund-${p.id}` },
          body: new URLSearchParams({ payment_intent: p.provider_payment_id, 'metadata[order_id]': String(order.id), 'metadata[payment_id]': String(p.id) })
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.id) refundId = data.id;
        else if (data?.error?.code === 'charge_already_refunded') refundId = 'already_refunded_in_stripe';
        else return { ok: false, cents: await recordRefunded(env, order.id, { final: false }), error: `Stripe did not refund it (${data?.error?.message || 'error ' + res.status}). Nothing was changed on this payment; try again or refund it in the Stripe app.` };
      } catch {
        return { ok: false, cents: await recordRefunded(env, order.id, { final: false }), error: 'Stripe could not be reached, so nothing was refunded. Try again in a minute.' };
      }
    } else return { ok: false, cents, error: 'This payment has no Stripe record to refund from here. Refund it in the Stripe app.' };
    // Only the press that actually claims the payment counts it; Stripe's idempotency key returns the same refund to a second press.
    const claim = await env.DB.prepare('UPDATE payments SET refund_id=? WHERE id=? AND refund_id IS NULL').bind(refundId, p.id).run();
    if (claim?.meta?.changes) cents += p.amount_cents;
  }
  const total = await recordRefunded(env, order.id);
  return { ok: true, cents: total };
}
// What the order says it refunded is always the sum of its refunded payments (never added to), so a double press or a retry after a partial
// failure cannot make it more than was paid.
async function recordRefunded(env, orderId, { final = true } = {}) {
  const now = nowIso();
  await env.DB.prepare(`UPDATE orders SET refunded_cents=(SELECT COALESCE(SUM(amount_cents),0) FROM payments WHERE order_id=? AND refund_id IS NOT NULL), ${final ? 'refunded_at=COALESCE(refunded_at,?),' : ''} updated_at=? WHERE id=?`).bind(...(final ? [orderId, now, now, orderId] : [orderId, now, orderId])).run();
  return (await env.DB.prepare('SELECT refunded_cents c FROM orders WHERE id=?').bind(orderId).first())?.c || 0;
}
