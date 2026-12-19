// Payment adapter. "Paid" is only ever written by markPaid(), and markPaid() is only reached from
// (a) the verified Stripe webhook or (b) the local TEST checkout, which is refused unless we are on localhost
// (or ALLOW_TEST_CHECKOUT=1). The browser never says "I paid".
// Docs: https://docs.stripe.com/payments/checkout , https://docs.stripe.com/webhooks
import { nowIso, safeEqual, randomToken, sha256Hex } from './util.js';

export const stripeConfigured = (env) => Boolean(env.STRIPE_SECRET_KEY);
export function isLocalHost(url) { return ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || url.hostname.endsWith('.localhost'); }
export function testCheckoutAllowed(env, url) { return !stripeConfigured(env) && (isLocalHost(url) || env.ALLOW_TEST_CHECKOUT === '1'); }

// Create a pending payment row and a hosted checkout. Returns { redirectUrl } or { error }.
export async function startCheckout(env, url, { order, kind, amountCents, label, successPath, cancelPath, taxCents = 0, description = '' }) {
  const created = nowIso();
  const ins = await env.DB.prepare("INSERT INTO payments(order_id,kind,amount_cents,status,created_at) VALUES(?,?,?,'pending',?)").bind(order.id, kind, amountCents, created).run();
  const paymentId = ins.meta.last_row_id;
  if (!stripeConfigured(env)) {
    if (!testCheckoutAllowed(env, url)) {
      await env.DB.prepare("UPDATE payments SET status='failed' WHERE id=?").bind(paymentId).run();
      return { error: 'Payments are not switched on yet. Your order is saved and nothing was charged.' };
    }
    const sid = 'test_' + randomToken(12);
    await env.DB.prepare("UPDATE payments SET provider='local-test', provider_session_id=? WHERE id=?").bind(sid, paymentId).run();
    return { redirectUrl: `/test-checkout/${sid}` };
  }
  try {
    const p = new URLSearchParams();
    p.set('mode', 'payment');
    p.set('line_items[0][quantity]', '1');
    p.set('line_items[0][price_data][currency]', 'usd');
    // amountCents is the TOTAL (what the payments row holds and what the webhook must match). Tax is its own line, so the
    // customer sees it on Stripe's page too; the two lines add up to the total, so amount_total still equals the row.
    const tax = Number.isInteger(taxCents) && taxCents > 0 && taxCents < amountCents ? taxCents : 0;
    p.set('line_items[0][price_data][unit_amount]', String(amountCents - tax));
    p.set('line_items[0][price_data][product_data][name]', label);
    if (description) p.set('line_items[0][price_data][product_data][description]', String(description).slice(0, 1000));
    if (tax) {
      p.set('line_items[1][quantity]', '1');
      p.set('line_items[1][price_data][currency]', 'usd');
      p.set('line_items[1][price_data][unit_amount]', String(tax));
      p.set('line_items[1][price_data][product_data][name]', 'Tennessee sales tax');
    }
    p.set('success_url', url.origin + successPath);
    p.set('cancel_url', url.origin + cancelPath);
    p.set('client_reference_id', String(order.id));
    p.set('metadata[order_id]', String(order.id));
    p.set('metadata[payment_id]', String(paymentId));
    p.set('metadata[kind]', kind);
    if (order.email) p.set('customer_email', order.email);
    const res = await fetch('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers: { authorization: `Bearer ${env.STRIPE_SECRET_KEY}`, 'content-type': 'application/x-www-form-urlencoded' },
      body: p
    });
    const data = await res.json();
    if (!res.ok || !data.url) throw new Error('stripe ' + res.status);
    await env.DB.prepare("UPDATE payments SET provider='stripe', provider_session_id=? WHERE id=?").bind(data.id, paymentId).run();
    return { redirectUrl: data.url };
  } catch {
    await env.DB.prepare("UPDATE payments SET status='failed' WHERE id=?").bind(paymentId).run();
    return { error: 'We couldn\u2019t reach the payment page just now. Your order is saved and nothing was charged. Please try again in a minute.' };
  }
}

// The single place an order becomes paid.
export async function markPaid(env, paymentId, { providerPaymentId = null, expectCents = null } = {}) {
  const pay = await env.DB.prepare('SELECT * FROM payments WHERE id=?').bind(paymentId).first();
  if (!pay) return { ok: false, reason: 'unknown-payment' };
  if (pay.status === 'paid') return { ok: true, already: true, pay };
  if (pay.status !== 'pending') return { ok: false, reason: 'not-pending' }; // superseded, failed or a link row: never silently swallowed
  if (expectCents !== null && expectCents !== pay.amount_cents) return { ok: false, reason: 'amount-mismatch' };
  const now = nowIso();
  const up = await env.DB.prepare("UPDATE payments SET status='paid', paid_at=?, provider_payment_id=? WHERE id=? AND status='pending'").bind(now, providerPaymentId, paymentId).run();
  if (!up.meta.changes) return { ok: true, already: true, pay };
  const order = await env.DB.prepare('SELECT * FROM orders WHERE id=?').bind(pay.order_id).first();
  if (pay.kind === 'order') {
    await env.DB.prepare("UPDATE orders SET paid_at=?, stage=CASE WHEN stage IN ('awaiting_payment','quote_sent') THEN 'paid' ELSE stage END, updated_at=? WHERE id=?").bind(now, now, order.id).run();
  } else if (pay.kind === 'card') {
    await env.DB.prepare("UPDATE orders SET paid_at=?, stage='paid', updated_at=? WHERE id=?").bind(now, now, order.id).run();
    // The words that get printed are frozen HERE, at payment time, from what the buyer last saved; the print page reads only this snapshot.
    const { results: cs } = await env.DB.prepare("SELECT id, turns_json FROM cards WHERE order_id=? AND status='draft' AND turns_json IS NOT NULL").bind(order.id).all();
    for (const c of cs) await env.DB.prepare("UPDATE cards SET status='paid', approved_turns_json=?, approved_hash=?, approved_at=? WHERE id=?").bind(c.turns_json, await sha256Hex(c.turns_json), now, c.id).run();
  }
  return { ok: true, pay, order, kind: pay.kind };
}

// Stripe signature: header "t=<unix>,v1=<hex hmac of `${t}.${rawBody}`>". Reject anything older than 5 minutes.
export async function verifyStripeSignature(rawBody, header, secret, now = Date.now()) {
  if (!secret || !header) return false;
  const kv = Object.fromEntries(header.split(',').map((s) => s.split('=')));
  const t = kv.t; const sigs = header.split(',').filter((s) => s.startsWith('v1=')).map((s) => s.slice(3));
  if (!t || !sigs.length || Math.abs(now / 1000 - Number(t)) > 300) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${t}.${rawBody}`));
  const hex = [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, '0')).join('');
  return sigs.some((s) => safeEqual(s, hex));
}

// Handle a verified event. Only checkout.session.completed with payment_status "paid", matching our own row and amount, counts.
// Pay-later methods (Klarna, Afterpay, Affirm) can finish after the customer leaves: async_payment_succeeded pays it,
// async_payment_failed marks the attempt failed and leaves the order unpaid so they can try again. (docs.stripe.com/payments/payment-methods/dynamic-payment-methods)
export async function handleStripeEvent(env, event) {
  const s = event.data?.object || {};
  if (event.type === 'checkout.session.async_payment_failed') {
    const pay = await env.DB.prepare('SELECT * FROM payments WHERE provider_session_id=? AND provider=?').bind(s.id, 'stripe').first();
    if (!pay) return { ok: false, reason: 'unknown-session' };
    if (String(s.metadata?.order_id) !== String(pay.order_id)) return { ok: false, reason: 'order-mismatch' };
    const up = await env.DB.prepare("UPDATE payments SET status='failed' WHERE id=? AND status='pending'").bind(pay.id).run();
    if (!up.meta.changes) return { ok: true, ignored: true };
    const order = await env.DB.prepare('SELECT * FROM orders WHERE id=?').bind(pay.order_id).first();
    return { ok: true, failedPayment: true, pay, order };
  }
  if (event.type !== 'checkout.session.completed' && event.type !== 'checkout.session.async_payment_succeeded') return { ok: true, ignored: true };
  if (s.payment_status !== 'paid') return { ok: true, ignored: true };
  const pay = await env.DB.prepare('SELECT * FROM payments WHERE provider_session_id=? AND provider=?').bind(s.id, 'stripe').first();
  if (!pay) return { ok: false, reason: 'unknown-session' };
  if (String(s.metadata?.order_id) !== String(pay.order_id)) return { ok: false, reason: 'order-mismatch' };
  return await markPaid(env, pay.id, { providerPaymentId: s.payment_intent || null, expectCents: s.amount_total });
}
export async function linkTokenHash(token) { return sha256Hex('pay:' + token); }

// Checkout health (her rule checkout-live, 18 Dec 2026): prove Stripe really opens a checkout page with the live key,
// the same way a customer's order does (price_data line, hosted page), then expire it at once so nobody can pay it.
// The result is kept 10 minutes so a public health URL cannot be used to spam Stripe. Down = ok:false, never a pass.
// Docs: https://docs.stripe.com/api/checkout/sessions/create , https://docs.stripe.com/api/checkout/sessions/expire
const PROBE_TTL_MS = 10 * 60 * 1000;
export async function stripeCheckoutProbe(env, url, now = Date.now()) {
  if (!stripeConfigured(env)) return testCheckoutAllowed(env, url) ? { ok: true, detail: 'local TEST checkout (no Stripe key here)' } : { ok: false, detail: 'Stripe key not set' };
  try {
    const row = await env.DB.prepare("SELECT value FROM settings WHERE key='health_stripe'").first();
    const c = row ? JSON.parse(row.value) : null;
    if (c && now - c.at < PROBE_TTL_MS) return { ok: c.ok, detail: c.detail, checked_at: new Date(c.at).toISOString(), cached: true };
  } catch { /* no cache: probe */ }
  const auth = { authorization: `Bearer ${env.STRIPE_SECRET_KEY}`, 'content-type': 'application/x-www-form-urlencoded' };
  let ok = false, detail;
  try {
    const p = new URLSearchParams({ mode: 'payment', 'line_items[0][quantity]': '1', 'line_items[0][price_data][currency]': 'usd', 'line_items[0][price_data][unit_amount]': '100', 'line_items[0][price_data][product_data][name]': 'Checkout health check (expired at once, never charged)', success_url: url.origin + '/', cancel_url: url.origin + '/', 'metadata[health]': '1' });
    const res = await fetch('https://api.stripe.com/v1/checkout/sessions', { method: 'POST', headers: auth, body: p });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.id || !String(data.url || '').startsWith('https://checkout.stripe.com/')) detail = `Stripe refused the checkout (${data?.error?.message || 'error ' + res.status})`;
    else {
      const ex = await fetch(`https://api.stripe.com/v1/checkout/sessions/${data.id}/expire`, { method: 'POST', headers: auth });
      ok = true; detail = `checkout opened (${data.livemode ? 'live' : 'test'} mode)${ex.ok ? ', then expired' : ', expire failed (it lapses by itself in 24 hours)'}`;
    }
  } catch { detail = 'Stripe could not be reached'; }
  try { await env.DB.prepare("INSERT INTO settings(key,value) VALUES('health_stripe',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(JSON.stringify({ at: now, ok, detail })).run(); } catch { /* still answer */ }
  return { ok, detail, checked_at: new Date(now).toISOString() };
}
