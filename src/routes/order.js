import { html, raw, money, clean, toInt, redirect, formData, field, nowIso, safeEqual, randomToken } from '../lib/util.js';
import { page, htmlResponse, flash } from '../lib/layout.js';
import { prettyYear } from '../lib/dates.js';
import { startCheckout, markPaid, verifyStripeSignature, handleStripeEvent, testCheckoutAllowed, linkTokenHash } from '../lib/payments.js';
import { sendEmail } from '../lib/email.js';
import { CARRIERS, trackingUrl } from '../lib/fulfil.js';
import { checkoutBox, policyVersionString } from '../lib/policies.js';
import { shipFee, shipMayBeLate } from '../lib/pricing.js';
import { invoiceView, invoiceText } from '../lib/invoice.js';
import { invoicePdf } from '../lib/invoicepdf.js';
import { pickupLine, taxPct, taxFor, isTnAddress, normState, normZip } from '../lib/delivery.js';
import { draftAuth, notifyOwner, stageLabel, deliveryLabel, tokenHash } from './common.js';
import { hit, logEvent } from '../lib/db.js';
import { clientIp, isEmail } from '../lib/util.js';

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
  const risk = shipLateRisk(ctx, o, item);
  const base = o.subtotal_cents + o.rush_fee_cents;
  const pickup = totalWithTax(S, base, true);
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
  ${shipCents ? html`<div class="row"><span>Total if shipped (${money(shipCents)} shipping, plus ${pct} tax on Tennessee addresses)</span><span>${money(base + shipCents)} to ${money(totalWithTax(S, base + shipCents, true).total)}</span></div>` : ''}
</div>
<p class="small">The total you pay is shown again, with the tax on its own line, on the payment page.</p>
<form method="post" action="/checkout/${pub}">
  <input type="hidden" name="t" value="${t}">
  <fieldset><legend>How would you like to get it?</legend>
    <label class="check"><input type="radio" name="delivery" value="pickup" ${v.delivery === 'pickup' ? raw('checked') : ''}><span>${pickupLine(S)} ${money(pickup.total)} with tax</span></label>
    <label class="check"><input type="radio" name="delivery" value="ship" ${v.delivery === 'ship' ? raw('checked') : ''}${shipCents === null ? raw(' disabled') : ''}><span>${shipLabel}</span></label>
    ${risk.late && shipCents !== null && item?.ship_class !== 'pickup' ? html`<p class="notice" role="note">Mail can take up to ${risk.transitDays} days after we finish, so a shipped order may arrive after ${prettyYear(o.need_by)}. If the date can\u2019t move, choose pickup.</p>
    <label class="check"><input type="checkbox" name="late_ok" value="1"${v.late_ok === '1' ? raw(' checked') : ''}><span>Ship it anyway: I understand it may arrive after ${prettyYear(o.need_by)}.</span></label>` : ''}
  </fieldset>
  <fieldset><legend>Shipping address (only if you choose shipping)</legend>
    <div class="field"><label for="addr_line1">Street address</label><input id="addr_line1" name="addr_line1" type="text" maxlength="120" autocomplete="address-line1" value="${v.addr_line1 || ''}"></div>
    <div class="field"><label for="addr_city">City</label><input id="addr_city" name="addr_city" type="text" maxlength="80" autocomplete="address-level2" value="${v.addr_city || ''}"></div>
    <div class="field"><label for="addr_state">State</label><input id="addr_state" name="addr_state" type="text" maxlength="20" autocomplete="address-level1" value="${v.addr_state || ''}"></div>
    <div class="field"><label for="addr_zip">ZIP</label><input id="addr_zip" name="addr_zip" type="text" inputmode="numeric" maxlength="10" autocomplete="postal-code" value="${v.addr_zip || ''}"></div>
  </fieldset>
  <fieldset><legend>Before you pay</legend>
    ${await checkoutBox(env, S)}
  </fieldset>
  <div class="actions"><button class="btn" type="submit">Continue to pay</button>
  <p class="small">Pay in full now. Nothing is made until you approve your proof, and you can still change the words after the proof.</p></div>
</form>`;
  return htmlResponse(page(ctx, { title: 'Checkout', noindex: true, body }));
}

// Making time (rush or standard) plus the mail, from her Settings: may a shipped order arrive after the need-by date?
function shipLateRisk(ctx, o, item) {
  const S = ctx.S;
  const transitDays = toInt(S.ship_transit_days, 5);
  const makeDays = o.rush ? toInt(S.rush_min_days, 2) : toInt(item?.lead_days, 5);
  return { late: shipMayBeLate({ needBy: o.need_by, today: ctx.today, makeDays, transitDays }), transitDays };
}
async function checkoutPost(ctx, pub) {
  const { env, S } = ctx;
  const fd = await formData(ctx.request);
  const t = field(fd, 't', 80);
  const o = await draftAuth(env, pub, t);
  if (!o || o.kind !== 'custom') return notFound(ctx);
  const values = { t, delivery: field(fd, 'delivery', 20), addr_line1: field(fd, 'addr_line1', 120), addr_city: field(fd, 'addr_city', 80), addr_state: field(fd, 'addr_state', 20), addr_zip: field(fd, 'addr_zip', 10), late_ok: fd.get('late_ok') === '1' ? '1' : '' };
  const again = (m) => checkoutGet({ ...ctx, url: new URL(`${ctx.url.origin}/checkout/${pub}?t=${encodeURIComponent(t)}`) }, pub, m, values).then((r) => new Response(r.body, { status: 400, headers: r.headers }));
  if (o.paid_at) return redirect(`/order/${pub}?t=${encodeURIComponent(t)}`);
  if (!o.total_cents || !o.need_by) return redirect('/shop');
  const item = await env.DB.prepare('SELECT * FROM items WHERE id=?').bind(o.item_id).first();
  if (!['pickup', 'ship'].includes(values.delivery)) return again('Please choose how you would like to get it.');
  const addr = { line1: values.addr_line1, city: values.addr_city, state: normState(values.addr_state), zip: normZip(values.addr_zip) };
  let shipCents = 0, taxable = true;
  if (values.delivery === 'ship') {
    shipCents = shipFee(S, item?.ship_class);
    if (shipCents === null) return again('This item can\u2019t be shipped at checkout. Pick pickup, or ask us for a shipping price.');
    if (addr.line1.length < 4 || addr.city.length < 2 || addr.state.length < 2 || !addr.zip) return again('Please enter the full address to ship to: street, city, state and a 5-digit ZIP.');
    taxable = isTnAddress(addr);
    const risk = shipLateRisk(ctx, o, item);
    if (risk.late && values.late_ok !== '1') return again(`Mail can take up to ${risk.transitDays} days after we finish, so a shipped order may arrive after ${prettyYear(o.need_by)}. Choose pickup, or tick \u201cShip it anyway\u201d.`);
  }
  if (fd.get('agree') !== '1') return again('Please tick the box to say you have read and agree to the terms and policies.');
  const termsVersion = await policyVersionString(env);
  const now = nowIso();
  // The total is rebuilt on the server from the saved subtotal, rush, the item's own ship class and the tax rule;
  // nothing here comes from the browser except the address that decides which rule applies.
  const base = o.subtotal_cents + o.rush_fee_cents + shipCents;
  const tax = taxFor(S, base, taxable);
  const total = base + tax;
  o.total_cents = total;
  await env.DB.prepare("UPDATE orders SET ship_cents=?, tax_cents=?, total_cents=?, delivery=?, ship_json=?, stage='awaiting_payment', terms_accepted_at=?, terms_version=?, photo_warrant_at=?, updated_at=? WHERE id=?")
    .bind(shipCents, tax, total, values.delivery, values.delivery === 'ship' ? JSON.stringify({ ...addr, address: addrLine(addr) }) : null, now, termsVersion, now, now, o.id).run();
  const r = await startCheckout(env, ctx.url, { order: o, kind: 'order', amountCents: o.total_cents, taxCents: tax, label: `${o.item_name} (${o.public_id})`, successPath: `/order/${pub}?t=${encodeURIComponent(t)}`, cancelPath: `/checkout/${pub}?t=${encodeURIComponent(t)}` });
  if (r.error) return again(r.error);
  return redirect(r.redirectUrl.startsWith('/test-checkout/') ? `${r.redirectUrl}?t=${encodeURIComponent(t)}` : r.redirectUrl);
}

// ---- Find my order: order number + email. The answer is the same whether or not they match, so nobody can test
// which orders or emails exist; on a match the link goes only to the email saved on the order. 5 tries an hour per IP.
const FIND_SAID = 'If that order number and email match an order, we just emailed you a link to it. Check your inbox (and spam) in a minute.';
function findPage(ctx, { msg = null, kind = 'ok', v = {} } = {}, status = 200) {
  const body = html`<h1>Find my order</h1>
${msg ? flash(kind, msg) : ''}
<p>Lost the email with your order link? Type your order number (it starts with the letters on your receipt, like TMM-) and the email you ordered with. We email you a fresh link.</p>
<form method="post" action="/order/find" novalidate>
<div class="field"><label for="f_pub">Order number</label><input id="f_pub" name="pub" maxlength="20" autocomplete="off" autocapitalize="characters" value="${v.pub || ''}" required></div>
<div class="field"><label for="f_email">Email you ordered with</label><input id="f_email" name="email" type="email" maxlength="200" autocomplete="email" value="${v.email || ''}" required></div>
<div class="actions"><button class="btn" type="submit">Email me my order link</button></div></form>
<p class="small">Still stuck? <a href="/contact">Contact us</a> and we will find it for you.</p>`;
  return htmlResponse(page(ctx, { title: 'Find my order', noindex: true, body }), status);
}
async function findGet(ctx) { return findPage(ctx); }
async function findPost(ctx) {
  const { env, S } = ctx;
  const fd = await formData(ctx.request);
  const v = { pub: field(fd, 'pub', 20).toUpperCase().replace(/\s+/g, ''), email: field(fd, 'email', 200).toLowerCase() };
  if (!v.pub || !isEmail(v.email)) return findPage(ctx, { msg: 'Please type your order number and a full email address.', kind: 'error', v }, 400);
  const rl = await hit(env, 'find:' + (await clientIp(ctx.request)), 5, 3600);
  if (!rl.allowed) return findPage(ctx, { msg: 'Too many tries. Please wait an hour, or contact us and we will find it for you.', kind: 'error', v }, 429);
  const o = await env.DB.prepare("SELECT * FROM orders WHERE public_id=? AND lower(email)=? AND stage<>'draft'").bind(v.pub, v.email).first();
  if (o) {
    const token = randomToken(18);
    await env.DB.prepare('UPDATE orders SET lookup_token_hash=?, updated_at=? WHERE id=?').bind(await tokenHash(token), nowIso(), o.id).run();
    const link = `${ctx.url.origin}${o.kind === 'card' ? `/cards/${o.public_id}/done` : `/order/${o.public_id}`}?t=${encodeURIComponent(token)}`;
    await sendEmail(env, { to: o.email, kind: 'order-link', orderId: o.id, subject: `Your order link (${o.public_id})`,
      body: `Hi${o.customer_name ? ' ' + o.customer_name : ''},\n\nHere is the link to your order ${o.public_id}:\n${link}\n\nThe link from your first email still works too. If you did not ask for this, you can ignore it; nobody else can see your order.\n\n${S.store_name}` }).catch(() => {});
  }
  return findPage(ctx, { msg: FIND_SAID });
}
// "Ask for a change": only on a paid order that is not finished, cancelled or refunded. The words go on the order's own log first
// (so they are never lost), then Brittny is emailed. Her reply comes by email, so this page never promises anything it cannot keep.
const CHANGE_OPEN = (o) => Boolean(o.paid_at) && !o.refunded_at && !['completed', 'cancelled'].includes(o.stage);
function changeBox(ctx, o) {
  if (!CHANGE_OPEN(o)) return '';
  const t = ctx.url.searchParams.get('t') || '';
  return html`<section class="changebox"><h2>Need to change something?</h2>
<form method="post" action="/order/${o.public_id}/change?t=${encodeURIComponent(t)}" data-form>
<div class="field"><label for="change_msg">Tell us what to change</label><textarea id="change_msg" name="message" rows="4" maxlength="1000" required></textarea></div>
<div class="actions"><button class="btn secondary" type="submit">Ask for a change</button></div></form>
<p class="small">We read it and reply by email${ctx.S.tok_reply_hours ? html` within ${ctx.S.tok_reply_hours} hours` : ''}. A change is not made until we confirm it.</p></section>`;
}

async function changePost(ctx, pub) {
  const { env, S } = ctx;
  const t = ctx.url.searchParams.get('t');
  const o = await draftAuth(env, pub, t);
  if (!o) return notFound(ctx);
  if (!CHANGE_OPEN(o)) return statusGet(ctx, pub, 'This order can no longer be changed from here. Please email us.', 'error', 400);
  const rl = await hit(env, `orderchange:${o.id}:${clientIp(ctx.request)}`, 5, 3600);
  if (!rl.allowed) return statusGet(ctx, pub, 'That is a lot of messages in a short time. Please wait a little, or email us.', 'error', 429);
  const msg = clean(String((await formData(ctx.request)).get('message') || ''), 1000);
  if (!msg) return statusGet(ctx, pub, 'Please write what you would like changed.', 'error', 400);
  // The same words pressed twice (a double tap) are one request, not two emails.
  const dup = await env.DB.prepare("SELECT 1 FROM approval_log WHERE order_id=? AND event='customer asked for a change' AND detail_json=? AND at > ? LIMIT 1")
    .bind(o.id, JSON.stringify({ message: msg }), new Date(Date.now() - 3600000).toISOString()).first();
  if (dup) return statusGet(ctx, pub, 'We already have that note. We will reply by email.');
  await logEvent(env, { orderId: o.id, event: 'customer asked for a change', detail: { message: msg }, ip: null, ua: ctx.request.headers.get('user-agent') });
  let sent = false;
  try {
    if (S.owner_email) sent = (await sendEmail(env, { to: S.owner_email, kind: 'change-request', orderId: o.id, subject: `CHANGE REQUEST: ${o.public_id}${o.customer_name ? ' from ' + o.customer_name : ''}`,
      body: `${o.customer_name || 'A customer'} asked for a change on order ${o.public_id} (${o.item_name || 'order'}, stage: ${stageLabel[o.stage] || o.stage}).\n\nThey wrote:\n${msg}\n\nReply to them at ${o.email || '(no email on the order)'}. It is also on the order's log.` })).ok === true;
  } catch { sent = false; }
  return statusGet(ctx, pub, sent ? 'We sent your note to us. We will reply by email. Nothing changes until we confirm it.' : 'Your note is saved on your order, but our email alert did not go through right now. Please also write to us from the Contact page so it is seen quickly.', sent ? 'ok' : 'error');
}

async function statusGet(ctx, pub, note = null, noteKind = 'ok', status = 200) {
  const { env, S } = ctx;
  const t = ctx.url.searchParams.get('t');
  const o = await draftAuth(env, pub, t);
  if (!o) return notFound(ctx);
  const lines = JSON.parse(o.lines_json || '[]');
  const proof = await env.DB.prepare("SELECT status FROM proofs WHERE order_id=? ORDER BY version DESC LIMIT 1").bind(o.id).first();
  let msg;
  if (o.kind === 'quote' && ['quote_requested', 'quote_sent'].includes(o.stage)) msg = o.stage === 'quote_requested' ? 'We got your request and will reply by email with a price and a date.' : 'We sent you a quote. Check your email.';
  else if (o.stage === 'draft') msg = 'This order is not finished yet.';
  else if (o.stage === 'awaiting_payment') msg = 'We have not received your payment yet. If you just paid, this page updates once the payment is confirmed. Nothing is charged until it says so.';
  else if (o.stage === 'paid') msg = 'Your payment is received. Next we make your proof and email you a link to check the names and dates.';
  else if (o.stage === 'proof_sent') msg = proof?.status === 'changes_requested' ? 'We got your changes and are making a new proof.' : 'Your proof is waiting for you. Please use the link in your email.';
  else if (o.stage === 'approved') msg = 'You approved your proof. We are getting it ready to make.';
  else if (o.stage === 'in_production') msg = 'Your order is being made.';
  else if (o.stage === 'ready') msg = o.delivery === 'pickup' ? 'It is ready for pickup. Watch for our text with your pickup time.' : 'It is ready. We will be in touch about delivery.';
  else if (o.stage === 'shipped') msg = o.tracking_number ? html`It is on its way by ${CARRIERS[o.carrier] || o.carrier}. Tracking number <a href="${trackingUrl(o.carrier, o.tracking_number)}" target="_blank" rel="noopener">${o.tracking_number}</a>.` : 'It is on its way.';
  else if (o.stage === 'completed') msg = 'All done. Thank you.';
  else if (o.stage === 'cancelled') msg = o.refunded_cents ? `This order is cancelled and ${money(o.refunded_cents)} was refunded to your card.` : 'This order is cancelled.';
  else msg = stageLabel[o.stage] || o.stage;
  const body = html`<h1>Order ${o.public_id}</h1>
<div class="notice ${o.stage === 'draft' || o.stage === 'awaiting_payment' ? '' : 'ok'}"><p class="status-line">${stageLabel[o.stage] || o.stage}</p><p>${msg}</p></div>
<div class="totalbox">
  ${o.item_name ? html`<div class="row"><span>Item</span><b>${o.item_name}</b></div>` : ''}
  ${o.need_by ? html`<div class="row"><span>Needed by</span><b>${prettyYear(o.need_by)}</b></div>` : ''}
  ${o.delivery ? html`<div class="row"><span>Getting it</span><b>${deliveryLabel[o.delivery]}</b></div>` : ''}
  ${o.delivery === 'pickup' ? html`<div class="row"><span>Pickup</span><b>${pickupLine(S)}</b></div>` : ''}
  ${lines.map((l) => html`<div class="row"><span>${l.label} \u00d7 ${l.qty}</span><span>${money(l.line_cents)}</span></div>`)}
  ${o.tax_cents ? html`<div class="row"><span>Tennessee sales tax (included in the total)</span><span>${money(o.tax_cents)}</span></div>` : ''}
  ${o.total_cents ? html`<div class="row total"><span>Total</span><span>${money(o.total_cents)}</span></div>
  <div class="row"><span>Payment</span><span>${o.paid_at ? 'Paid' : 'Not paid yet'}</span></div>` : ''}
</div>
${changeBox(ctx, o)}
<p class="small">Questions? Reply to any email from us or see <a href="/contact">Contact</a>. Keep this page\u2019s link private: it opens your order.</p>`;
  return htmlResponse(page(ctx, { title: `Order ${o.public_id}`, noindex: true, body: note ? html`${flash(noteKind, note)}${body}` : body }), status);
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

// A payment link we emailed or texted for a quoted order (the full price). The raw token is never stored.
// The page IS the invoice: every line, the shipping fee and the Tennessee tax, read from the saved order. If the saved parts do not add up to
// the amount on the link, nothing can be paid from it.
const stale = (ctx, token, why) => htmlResponse(page(ctx, { title: 'Payment', noindex: true, body: html`<h1>Payment</h1>${flash('error', why)}` }), 409);
async function linkGet(ctx, token) {
  const { env } = ctx;
  const row = await env.DB.prepare("SELECT p.*, o.public_id, o.item_name, o.customer_name, o.paid_at, o.lines_json, o.rush_fee_cents, o.ship_cents, o.tax_cents, o.total_cents FROM payments p JOIN orders o ON o.id=p.order_id WHERE p.link_token_hash=? AND p.status='link'").bind(await linkTokenHash(token)).first();
  if (!row) return notFound(ctx);
  const done = row.paid_at;
  const v = invoiceView(row, ctx.S);
  if (!done && (!v.consistent || v.total_cents !== row.amount_cents)) return stale(ctx, token, 'This invoice does not match its payment link, so it can\u2019t be paid from here. Nothing was charged. Please ask us to send it again.');
  const body = html`<h1>Invoice</h1>
<div class="totalbox"><div class="row"><span>Order</span><b>${row.public_id}</b></div>${v.rows.map((r) => html`<div class="row"><span>${r.text}</span><b>${money(r.cents)}</b></div>`)}<div class="row"><span><b>Total</b></span><b>${money(row.amount_cents)}</b></div></div>
${done ? html`<div class="notice ok"><p>This is already paid. Thank you.</p></div>` : html`<p class="small">Full payment now. Made-to-order items are final once you approve the proof: see our <a href="/terms">Terms</a>.</p><form method="post" action="/pay/${token}"><div class="actions"><button class="btn" type="submit">Pay ${money(row.amount_cents)}</button></div></form>`}
<p class="small"><a href="/pay/${token}/invoice.pdf" download>Download this invoice (PDF)</a></p>`;
  return htmlResponse(page(ctx, { title: 'Invoice', noindex: true, body }));
}
// The same invoice as a PDF. Same token, same consistency rule as the page: a mismatched, unknown or dead link gives no document.
async function linkPdf(ctx, token) {
  const { env } = ctx;
  const row = await env.DB.prepare("SELECT p.*, o.public_id, o.item_name, o.customer_name, o.paid_at, o.lines_json, o.rush_fee_cents, o.ship_cents, o.tax_cents, o.total_cents FROM payments p JOIN orders o ON o.id=p.order_id WHERE p.link_token_hash=? AND p.status='link'").bind(await linkTokenHash(token)).first();
  if (!row) return notFound(ctx);
  const v = invoiceView(row, ctx.S);
  if (!row.paid_at && (!v.consistent || v.total_cents !== row.amount_cents)) return stale(ctx, token, 'This invoice does not match its payment link, so there is nothing to download. Please ask us to send it again.');
  const bytes = await invoicePdf(v, { store: ctx.S.store_name, orderId: row.public_id, name: row.customer_name, dateText: prettyYear(ctx.today), paid: Boolean(row.paid_at), footer: row.paid_at ? 'Paid in full. Thank you.' : `Pay this invoice in full at the link we sent you. Questions: reply to our email.` });
  return new Response(bytes, { headers: { 'content-type': 'application/pdf', 'content-disposition': `attachment; filename="invoice-${row.public_id}.pdf"`, 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex' } });
}
async function linkPost(ctx, token) {
  const { env } = ctx;
  const row = await env.DB.prepare("SELECT * FROM payments WHERE link_token_hash=? AND status='link'").bind(await linkTokenHash(token)).first();
  if (!row) return notFound(ctx);
  const o = await env.DB.prepare('SELECT * FROM orders WHERE id=?').bind(row.order_id).first();
  if (o.paid_at) return redirect(`/pay/${token}`);
  const v = invoiceView(o, ctx.S);
  if (!v.consistent || v.total_cents !== row.amount_cents) return stale(ctx, token, 'This invoice does not match its payment link, so it can\u2019t be paid from here. Nothing was charged. Please ask us to send it again.');
  const r = await startCheckout(env, ctx.url, { order: o, kind: row.kind, amountCents: row.amount_cents, taxCents: Number(o.tax_cents) || 0, description: invoiceText(v), label: `${o.item_name || 'Order'} (${o.public_id})`, successPath: `/pay/${token}`, cancelPath: `/pay/${token}` });
  if (r.error) return htmlResponse(page(ctx, { title: 'Payment', noindex: true, body: html`${flash('error', r.error)}<p><a href="/pay/${token}">Back</a></p>` }), 502);
  return redirect(r.redirectUrl);
}

export const orderRoutes = [
  ['GET', /^\/checkout\/([A-Z0-9-]+)$/, (ctx, pub) => checkoutGet(ctx, pub)],
  ['POST', /^\/checkout\/([A-Z0-9-]+)$/, checkoutPost],
  ['GET', /^\/order\/find$/, findGet],
  ['POST', /^\/order\/find$/, findPost],
  ['GET', /^\/order\/([A-Z0-9-]+)$/, (ctx, pub) => statusGet(ctx, pub)],
  ['POST', /^\/order\/([A-Z0-9-]+)\/change$/, changePost],
  ['GET', /^\/test-checkout\/([\w-]+)$/, testGet],
  ['POST', /^\/test-checkout\/([\w-]+)$/, testPost],
  ['POST', /^\/webhooks\/stripe$/, webhook],
  ['GET', /^\/pay\/([\w-]+)$/, linkGet],
  ['GET', /^\/pay\/([\w-]+)\/invoice\.pdf$/, linkPdf],
  ['POST', /^\/pay\/([\w-]+)$/, linkPost]
];
