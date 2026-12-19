import { html, raw, money, clean, toInt, redirect, formData, field, nowIso, safeEqual, randomToken } from '../lib/util.js';
import { page, htmlResponse, flash } from '../lib/layout.js';
import { prettyYear } from '../lib/dates.js';
import { startCheckout, markPaid, verifyStripeSignature, handleStripeEvent, testCheckoutAllowed, linkTokenHash } from '../lib/payments.js';
import { sendEmail } from '../lib/email.js';
import { checkoutBox, policyVersionString } from '../lib/policies.js';
import { shipFee } from '../lib/pricing.js';
import { localFee, taxPct, taxFor, isTnAddress, isLocalAddress, normState, normZip, serviceDateProblem, isTime } from '../lib/delivery.js';
import { draftAuth, notifyOwner, stageLabel, deliveryLabel } from './common.js';

const notFound = (ctx) => htmlResponse(page(ctx, { title: 'Not found', noindex: true, body: html`<h1>We couldn\u2019t find that order</h1><p>Please use the link from your email.</p>` }), 404);

export async function afterPaid(env, S, order, kind, token = null) {
  const link = token ? `\n\nSee your order: /order/${order.public_id}?t=${token}` : '';
  const amt = order.total_cents;
  if (order.email) await sendEmail(env, { to: order.email, subject: `We received your payment (${order.public_id})`, kind: 'receipt', orderId: order.id,
    body: `Thank you${order.customer_name ? ', ' + order.customer_name : ''}.\n\nWe received your payment of ${money(amt)}${order.tax_cents ? ` (includes ${money(order.tax_cents)} Tennessee sales tax)` : ''} for order ${order.public_id}.${kind === 'card' ? '' : '\n\nNext we make your proof. Nothing is made until you approve it.'}${link}\n\n${S.store_name}` });
  await notifyOwner(env, S, { subject: `Payment received: ${order.public_id}`, body: `${order.customer_name || 'A customer'} paid ${money(amt)} on ${order.item_name || 'a card order'}.\nNeed by: ${order.need_by || 'n/a'}\nOpen: /admin/orders/${order.id}`, kind: 'owner-alert', orderId: order.id });
}

const addrLine = (a) => `${a.line1}, ${a.city}, ${a.state} ${a.zip}`;
const totalWithTax = (S, base, taxable) => { const tax = taxFor(S, base, taxable); return { tax, total: base + tax }; };

async function checkoutGet(ctx, pub, errMsg = null, values = {}) {
  const { env, S } = ctx;
  const t = ctx.url.searchParams.get('t') || values.t;
  const o = await draftAuth(env, pub, t);
  if (!o || o.kind !== 'custom') return notFound(ctx);
  if (o.paid_at) return redirect(`/order/${pub}?t=${encodeURIComponent(t)}`);
  if (!o.total_cents) return redirect(`/shop`);
  const item = await env.DB.prepare('SELECT * FROM items WHERE id=?').bind(o.item_id).first();
  const lines = JSON.parse(o.lines_json || '[]');
  const v = { delivery: o.delivery || 'pickup', addr_state: 'TN', ...values };
  const shipCents = shipFee(S, item?.ship_class);
  const base = o.subtotal_cents + o.rush_fee_cents;
  const pickup = totalWithTax(S, base, true);
  const local = totalWithTax(S, base + localFee(S), true);
  const pct = `${taxPct(S)}%`;
  const shipLabel = item?.ship_class === 'pickup' ? 'Pickup only for this item' : shipCents === null ? 'Shipping is a quote for this item: ask us, then we send you a link to pay' : `Ship to me (adds ${money(shipCents)} flat; Tennessee sales tax is added to Tennessee addresses)`;
  const body = html`<h1>Checkout</h1>
${errMsg ? flash('error', errMsg) : ''}
<h2>Your order</h2>
<div class="totalbox">
  <div class="row"><span>Needed by</span><b>${prettyYear(o.need_by)}${o.rush ? ' (rush)' : ''}</b></div>
  ${lines.map((l) => html`<div class="row"><span>${l.label}${l.option ? ' \u00b7 ' + l.option : ''} \u00d7 ${l.qty}</span><span>${money(l.line_cents)}</span></div>`)}
  ${o.rush ? html`<div class="row"><span>Rush fee</span><span>${money(o.rush_fee_cents)}</span></div>` : ''}
  <div class="row"><span>Items</span><span>${money(base)}</span></div>
  <div class="row"><span>Pickup: Tennessee sales tax (${pct})</span><span>${money(pickup.tax)}</span></div>
  <div class="row total"><span>Total with pickup</span><span>${money(pickup.total)}</span></div>
  <div class="row"><span>Total with local delivery (${money(localFee(S))} delivery and ${money(local.tax)} tax)</span><span>${money(local.total)}</span></div>
  ${shipCents ? html`<div class="row"><span>Total if shipped (${money(shipCents)} shipping, plus ${pct} tax on Tennessee addresses)</span><span>${money(base + shipCents)} to ${money(totalWithTax(S, base + shipCents, true).total)}</span></div>` : ''}
</div>
<p class="small">The total you pay is shown again, with the tax on its own line, on the payment page.</p>
<form method="post" action="/checkout/${pub}">
  <input type="hidden" name="t" value="${t}">
  <fieldset><legend>How would you like to get it?</legend>
    <label class="check"><input type="radio" name="delivery" value="pickup" ${v.delivery === 'pickup' ? raw('checked') : ''}><span>Pickup${S.pickup_address ? '. ' + S.pickup_address : ' in ' + S.pickup_city}. ${money(pickup.total)} with tax</span></label>
    <label class="check"><input type="radio" name="delivery" value="local" ${v.delivery === 'local' ? raw('checked') : ''}><span>Local delivery inside I-240, including to a funeral home: ${money(localFee(S))}. ${money(local.total)} with tax</span></label>
    <label class="check"><input type="radio" name="delivery" value="ship" ${v.delivery === 'ship' ? raw('checked') : ''}${shipCents === null ? raw(' disabled') : ''}><span>${shipLabel}</span></label>
  </fieldset>
  <fieldset><legend>Address (for local delivery or shipping)</legend>
    <div class="field"><label for="addr_line1">Street address</label><input id="addr_line1" name="addr_line1" type="text" maxlength="120" autocomplete="address-line1" value="${v.addr_line1 || ''}"></div>
    <div class="field"><label for="addr_city">City</label><input id="addr_city" name="addr_city" type="text" maxlength="80" autocomplete="address-level2" value="${v.addr_city || ''}"></div>
    <div class="field"><label for="addr_state">State</label><input id="addr_state" name="addr_state" type="text" maxlength="20" autocomplete="address-level1" value="${v.addr_state || ''}"></div>
    <div class="field"><label for="addr_zip">ZIP</label><input id="addr_zip" name="addr_zip" type="text" inputmode="numeric" maxlength="10" autocomplete="postal-code" value="${v.addr_zip || ''}"></div>
  </fieldset>
  <fieldset><legend>Local delivery only</legend>
    <div class="field"><label for="funeral_home_name">Funeral home or venue name (optional)</label><input id="funeral_home_name" name="funeral_home_name" type="text" maxlength="120" value="${v.funeral_home_name || ''}">
      <label for="funeral_home_email">Funeral home email (optional)</label><input id="funeral_home_email" name="funeral_home_email" type="email" maxlength="200" value="${v.funeral_home_email || ''}"></div>
    <div class="field"><label for="service_date">Service or delivery date</label><input id="service_date" name="service_date" type="date" value="${v.service_date || ''}"></div>
    <div class="field"><label for="service_time">Time it needs to be there by</label><input id="service_time" name="service_time" type="time" value="${v.service_time || ''}"></div>
  </fieldset>
  <fieldset><legend>Before you pay</legend>
    ${await checkoutBox(env, S)}
  </fieldset>
  <div class="actions"><button class="btn" type="submit">Continue to pay</button>
  <p class="small">Pay in full now. Nothing is made until you approve your proof, and you can still change the words after the proof.</p></div>
</form>`;
  return htmlResponse(page(ctx, { title: 'Checkout', noindex: true, body }));
}

async function checkoutPost(ctx, pub) {
  const { env, S } = ctx;
  const fd = await formData(ctx.request);
  const t = field(fd, 't', 80);
  const o = await draftAuth(env, pub, t);
  if (!o || o.kind !== 'custom') return notFound(ctx);
  const values = { t, delivery: field(fd, 'delivery', 20), funeral_home_name: field(fd, 'funeral_home_name', 120), funeral_home_email: field(fd, 'funeral_home_email', 200),
    addr_line1: field(fd, 'addr_line1', 120), addr_city: field(fd, 'addr_city', 80), addr_state: field(fd, 'addr_state', 20), addr_zip: field(fd, 'addr_zip', 10), service_date: field(fd, 'service_date', 10), service_time: field(fd, 'service_time', 5) };
  const again = (m) => checkoutGet({ ...ctx, url: new URL(`${ctx.url.origin}/checkout/${pub}?t=${encodeURIComponent(t)}`) }, pub, m, values).then((r) => new Response(r.body, { status: 400, headers: r.headers }));
  if (o.paid_at) return redirect(`/order/${pub}?t=${encodeURIComponent(t)}`);
  if (!o.total_cents || !o.need_by) return redirect('/shop');
  const item = await env.DB.prepare('SELECT * FROM items WHERE id=?').bind(o.item_id).first();
  if (!['pickup', 'ship', 'local'].includes(values.delivery)) return again('Please choose how you would like to get it.');
  const addr = { line1: values.addr_line1, city: values.addr_city, state: normState(values.addr_state), zip: normZip(values.addr_zip) };
  let shipCents = 0, taxable = true, localJson = null;
  if (values.delivery === 'ship') {
    shipCents = shipFee(S, item?.ship_class);
    if (shipCents === null) return again('This item can\u2019t be shipped at checkout. Pick pickup or local delivery, or ask us for a shipping price.');
    if (addr.line1.length < 4 || addr.city.length < 2 || addr.state.length < 2 || !addr.zip) return again('Please enter the full address to ship to: street, city, state and a 5-digit ZIP.');
    taxable = isTnAddress(addr);
  } else if (values.delivery === 'local') {
    if (addr.line1.length < 4 || addr.city.length < 2 || !addr.zip) return again('Please enter the street address, city and 5-digit ZIP for the delivery.');
    if (!isLocalAddress(addr)) return again('Local delivery is only inside I-240 in Memphis, TN. For an address outside Memphis, please choose shipping or pickup.');
    const dp = serviceDateProblem(values.service_date, o.need_by, ctx.today);
    if (dp) return again(dp);
    if (!isTime(values.service_time)) return again('Please tell us the time it needs to be there by.');
    shipCents = localFee(S);
    localJson = JSON.stringify({ ...addr, service_date: values.service_date, service_time: values.service_time });
  }
  if (fd.get('agree') !== '1') return again('Please tick the box to say you have read and agree to the terms and policies.');
  const termsVersion = await policyVersionString(env);
  const now = nowIso();
  // The total is rebuilt on the server from the saved subtotal, rush, the item's own ship class (or the local fee) and the tax rule;
  // nothing here comes from the browser except the address that decides which rule applies.
  const base = o.subtotal_cents + o.rush_fee_cents + shipCents;
  const tax = taxFor(S, base, taxable);
  const total = base + tax;
  o.total_cents = total;
  const venue = values.delivery === 'local' ? values.funeral_home_name || null : null;
  await env.DB.prepare("UPDATE orders SET ship_cents=?, tax_cents=?, total_cents=?, delivery=?, funeral_home_name=?, funeral_home_email=?, ship_json=?, local_json=?, stage='awaiting_payment', terms_accepted_at=?, terms_version=?, photo_warrant_at=?, updated_at=? WHERE id=?")
    .bind(shipCents, tax, total, values.delivery, venue, values.delivery === 'local' ? values.funeral_home_email || null : null, values.delivery === 'ship' ? JSON.stringify({ ...addr, address: addrLine(addr) }) : null, localJson, now, termsVersion, now, now, o.id).run();
  const r = await startCheckout(env, ctx.url, { order: o, kind: 'order', amountCents: o.total_cents, taxCents: tax, label: `${o.item_name} (${o.public_id})`, successPath: `/order/${pub}?t=${encodeURIComponent(t)}`, cancelPath: `/checkout/${pub}?t=${encodeURIComponent(t)}` });
  if (r.error) return again(r.error);
  return redirect(r.redirectUrl.startsWith('/test-checkout/') ? `${r.redirectUrl}?t=${encodeURIComponent(t)}` : r.redirectUrl);
}

async function statusGet(ctx, pub) {
  const { env, S } = ctx;
  const t = ctx.url.searchParams.get('t');
  const o = await draftAuth(env, pub, t);
  if (!o) return notFound(ctx);
  const lines = JSON.parse(o.lines_json || '[]');
  const local = o.local_json ? JSON.parse(o.local_json) : null;
  const proof = await env.DB.prepare("SELECT status FROM proofs WHERE order_id=? ORDER BY version DESC LIMIT 1").bind(o.id).first();
  let msg;
  if (o.kind === 'quote') msg = o.stage === 'quote_requested' ? 'We got your request and will reply by email with a price and a date.' : 'We sent you a quote. Check your email.';
  else if (o.stage === 'draft') msg = 'This order is not finished yet.';
  else if (o.stage === 'awaiting_payment') msg = 'We have not received your payment yet. If you just paid, this page updates once the payment is confirmed. Nothing is charged until it says so.';
  else if (o.stage === 'paid') msg = 'Your payment is received. Next we make your proof and email you a link to check the names and dates.';
  else if (o.stage === 'proof_sent') msg = proof?.status === 'changes_requested' ? 'We got your changes and are making a new proof.' : 'Your proof is waiting for you. Please use the link in your email.';
  else if (o.stage === 'approved') msg = 'You approved your proof. We are getting it ready to make.';
  else if (o.stage === 'in_production') msg = 'Your order is being made.';
  else if (o.stage === 'ready') msg = o.delivery === 'pickup' ? `It is ready for pickup. ${S.pickup_address}` : o.delivery === 'local' ? 'It is ready. We will deliver it to the address and by the date and time you gave us.' : 'It is ready. We will be in touch about delivery.';
  else if (o.stage === 'completed') msg = 'All done. Thank you.';
  else msg = stageLabel[o.stage] || o.stage;
  const body = html`<h1>Order ${o.public_id}</h1>
<div class="notice ${o.stage === 'draft' || o.stage === 'awaiting_payment' ? '' : 'ok'}"><p class="status-line">${stageLabel[o.stage] || o.stage}</p><p>${msg}</p></div>
<div class="totalbox">
  ${o.item_name ? html`<div class="row"><span>Item</span><b>${o.item_name}</b></div>` : ''}
  ${o.need_by ? html`<div class="row"><span>Needed by</span><b>${prettyYear(o.need_by)}</b></div>` : ''}
  ${o.delivery ? html`<div class="row"><span>Getting it</span><b>${deliveryLabel[o.delivery]}</b></div>` : ''}
  ${local ? html`<div class="row"><span>Deliver to</span><b>${local.line1}, ${local.city}, ${local.state} ${local.zip}, by ${local.service_time} on ${prettyYear(local.service_date)}</b></div>` : ''}
  ${lines.map((l) => html`<div class="row"><span>${l.label} \u00d7 ${l.qty}</span><span>${money(l.line_cents)}</span></div>`)}
  ${o.tax_cents ? html`<div class="row"><span>Tennessee sales tax (included in the total)</span><span>${money(o.tax_cents)}</span></div>` : ''}
  ${o.total_cents ? html`<div class="row total"><span>Total</span><span>${money(o.total_cents)}</span></div>
  <div class="row"><span>Payment</span><span>${o.paid_at ? 'Paid' : 'Not paid yet'}</span></div>` : ''}
</div>
<p class="small">Questions? Reply to any email from us or see <a href="/contact">Contact</a>. Keep this page\u2019s link private: it opens your order.</p>`;
  return htmlResponse(page(ctx, { title: `Order ${o.public_id}`, noindex: true, body }));
}

// The local TEST checkout. It exists only when no Stripe key is set AND the host is localhost (or ALLOW_TEST_CHECKOUT=1).
async function testGet(ctx, sid, errored = false) {
  if (!testCheckoutAllowed(ctx.env, ctx.url)) return new Response('Not found', { status: 404 });
  const pay = await ctx.env.DB.prepare("SELECT p.*, o.public_id FROM payments p JOIN orders o ON o.id=p.order_id WHERE p.provider_session_id=? AND p.provider='local-test'").bind(sid).first();
  if (!pay) return new Response('Not found', { status: 404 });
  const t = ctx.url.searchParams.get('t') || '';
  const body = html`<h1>TEST payment</h1>
<div class="notice"><p><b>This is a test.</b> No card is used and no money moves. On the real site this page is Stripe\u2019s secure payment page.</p></div>
<div class="totalbox"><div class="row"><span>Order</span><b>${pay.public_id}</b></div><div class="row"><span>${pay.kind === 'card' ? 'Card order' : 'Payment'}</span><b>${money(pay.amount_cents)}</b></div></div>
${pay.status === 'paid' ? html`<p>This TEST payment is already complete.</p>` : html`<form method="post" action="/test-checkout/${sid}"><input type="hidden" name="t" value="${t}"><div class="actions"><button class="btn" name="result" value="pay" type="submit">Complete TEST payment</button><button class="linkbtn" name="result" value="cancel" type="submit">Cancel</button></div></form>`}`;
  return htmlResponse(page(ctx, { title: 'TEST payment', noindex: true, body }));
}
async function testPost(ctx, sid) {
  if (!testCheckoutAllowed(ctx.env, ctx.url)) return new Response('Not found', { status: 404 });
  const fd = await formData(ctx.request);
  const t = field(fd, 't', 80);
  const pay = await ctx.env.DB.prepare("SELECT p.*, o.public_id FROM payments p JOIN orders o ON o.id=p.order_id WHERE p.provider_session_id=? AND p.provider='local-test'").bind(sid).first();
  if (!pay) return new Response('Not found', { status: 404 });
  const back = pay.kind === 'card' ? `/cards/${pay.public_id}/checkout?t=${encodeURIComponent(t)}` : `/checkout/${pay.public_id}?t=${encodeURIComponent(t)}`;
  if (fd.get('result') !== 'pay') return redirect(back);
  const r = await markPaid(ctx.env, pay.id, { providerPaymentId: 'test', expectCents: pay.amount_cents });
  if (r.ok && !r.already) await afterPaid(ctx.env, ctx.S, r.order, pay.kind === 'card' ? 'card' : pay.kind, t || null);
  return redirect(pay.kind === 'card' ? `/cards/${pay.public_id}/done?t=${encodeURIComponent(t)}` : t ? `/order/${pay.public_id}?t=${encodeURIComponent(t)}` : '/');
}

async function webhook(ctx) {
  const secret = ctx.env.STRIPE_WEBHOOK_SECRET;
  const raw = await ctx.request.text();
  if (!secret) return new Response('webhook not configured', { status: 400 });
  if (!(await verifyStripeSignature(raw, ctx.request.headers.get('stripe-signature'), secret))) return new Response('bad signature', { status: 400 });
  let event; try { event = JSON.parse(raw); } catch { return new Response('bad body', { status: 400 }); }
  const r = await handleStripeEvent(ctx.env, event);
  if (r.ok && r.failedPayment) {
    // The buyer's pay-later approval fell through: nothing was charged, the order stays unpaid. Tell them, and tell the shop.
    await sendEmail(ctx.env, { to: r.order.email, kind: 'payment-failed', orderId: r.order.id, subject: `Your payment did not go through (${r.order.public_id})`,
      body: `Hi ${r.order.customer_name || 'there'},\n\nThe payment for order ${r.order.public_id} did not go through, so nothing was charged and nothing has been made yet.\n\nYou are welcome to try again from your order page and choose a different way to pay. If you are stuck, just reply to this email and we will help.\n\n${ctx.S.store_name}` });
    await notifyOwner(ctx.env, ctx.S, { subject: `Payment failed: ${r.order.public_id}`, body: `A pay-later payment for ${r.order.public_id} was declined. The order is still unpaid.`, kind: 'payment-failed-owner', orderId: r.order.id });
  } else if (r.ok && !r.ignored && !r.already) await afterPaid(ctx.env, ctx.S, r.order, r.kind);
  return new Response(r.ok ? 'ok' : r.reason || 'refused', { status: r.ok ? 200 : 400 });
}

// A payment link we emailed for a quoted order (the full price). The raw token is never stored.
async function linkGet(ctx, token) {
  const { env } = ctx;
  const row = await env.DB.prepare("SELECT p.*, o.public_id, o.item_name, o.customer_name, o.paid_at FROM payments p JOIN orders o ON o.id=p.order_id WHERE p.link_token_hash=? AND p.status='link'").bind(await linkTokenHash(token)).first();
  if (!row) return notFound(ctx);
  const done = row.paid_at;
  const body = html`<h1>Payment</h1>
<div class="totalbox"><div class="row"><span>Order</span><b>${row.public_id}</b></div><div class="row"><span>${row.item_name || ''}</span><b>${money(row.amount_cents)}</b></div></div>
${done ? html`<div class="notice ok"><p>This is already paid. Thank you.</p></div>` : html`<form method="post" action="/pay/${token}"><div class="actions"><button class="btn" type="submit">Pay ${money(row.amount_cents)}</button></div></form>`}`;
  return htmlResponse(page(ctx, { title: 'Payment', noindex: true, body }));
}
async function linkPost(ctx, token) {
  const { env } = ctx;
  const row = await env.DB.prepare("SELECT * FROM payments WHERE link_token_hash=? AND status='link'").bind(await linkTokenHash(token)).first();
  if (!row) return notFound(ctx);
  const o = await env.DB.prepare('SELECT * FROM orders WHERE id=?').bind(row.order_id).first();
  if (o.paid_at) return redirect(`/pay/${token}`);
  const r = await startCheckout(env, ctx.url, { order: o, kind: row.kind, amountCents: row.amount_cents, label: `${o.item_name || 'Order'} (${o.public_id})`, successPath: `/pay/${token}`, cancelPath: `/pay/${token}` });
  if (r.error) return htmlResponse(page(ctx, { title: 'Payment', noindex: true, body: html`${flash('error', r.error)}<p><a href="/pay/${token}">Back</a></p>` }), 502);
  return redirect(r.redirectUrl);
}

export const orderRoutes = [
  ['GET', /^\/checkout\/([A-Z0-9-]+)$/, (ctx, pub) => checkoutGet(ctx, pub)],
  ['POST', /^\/checkout\/([A-Z0-9-]+)$/, checkoutPost],
  ['GET', /^\/order\/([A-Z0-9-]+)$/, statusGet],
  ['GET', /^\/test-checkout\/([\w-]+)$/, testGet],
  ['POST', /^\/test-checkout\/([\w-]+)$/, testPost],
  ['POST', /^\/webhooks\/stripe$/, webhook],
  ['GET', /^\/pay\/([\w-]+)$/, linkGet],
  ['POST', /^\/pay\/([\w-]+)$/, linkPost]
];
