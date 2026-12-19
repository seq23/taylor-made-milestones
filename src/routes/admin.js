import { zipSync } from 'fflate';
import { safeEqual } from '../lib/util.js';
import { html, raw, money, clean, isEmail, toInt, redirect, formData, field, nowIso, clientIp, randomToken, dollarsToCents, esc } from '../lib/util.js';
import { page, htmlResponse, flash } from '../lib/layout.js';
import { NUM_SETTINGS, parseNumSetting, launchProblems } from '../lib/config.js';
import { suggestPrice } from '../lib/quotecalc.js';
import { diffDays, pretty, prettyYear, isDate, occasionStatus } from '../lib/dates.js';
import { setSetting, logEvent } from '../lib/db.js';
import { attemptLogin, clearCookie, isAuthed, issueCookie, hasPassword, setupPassword, changePassword, startReset, resetTokenValid, finishReset, loginConfigured, MIN_PASSWORD } from '../lib/auth.js';
import { storeUpload } from '../lib/uploads.js';
import { sendEmail, trySend } from '../lib/email.js';
import { linkTokenHash, isLocalHost } from '../lib/payments.js';
import { stageLabel, deliveryLabel, notifyOwner, backSignoff } from './common.js';
import { createProof } from './proof.js';
import { SIDES, SCREENS, tabsFor, byKey, sideOf, otherSide } from '../lib/adminscreens.js';
import { EDITABLE_TOKENS, tokenSettingKey } from '../lib/policies.js';
import { quoteRushApplies } from '../lib/pricing.js';
import { buildInvoice, invoiceView, invoiceText, smsDigits, MAX_LINES } from '../lib/invoice.js';
import { isTnAddress } from '../lib/delivery.js';
import { CARRIERS, cleanTracking, trackingUrl, refundInFull } from '../lib/fulfil.js';
import { quickTexts, remindForm, sourceLabel } from '../lib/frontdesk.js';

const A = { admin: true, noindex: true, wide: true };
const q = encodeURIComponent;
// Two sides (Taylor-Made Milestones, Heavenly Hello) plus a small shared Shop settings area; every list comes from src/lib/adminscreens.js.
const tabs = (cur) => {
  const side = sideOf(cur);
  if (side === 'home') return html`<div class="adminbar"><p class="youare">You are in: <b>Admin home</b></p><div class="adminmeta"><a href="/admin/help">How do I\u2026?</a><a href="/admin/shop">Shop settings</a><form method="post" action="/admin/logout"><button class="linkbtn" type="submit">Sign out</button></form></div></div>`;
  const me = SIDES[side], other = SIDES[otherSide(side)];
  return html`<div class="adminbar"><p class="youare">You are in: <b>${me.label}</b></p>
${side === 'shop' ? html`<a class="switch" href="/admin">\u2190 Back to the two sides</a>` : html`<a class="switch" href="${other.home}">Switch to ${other.short}</a>`}
<nav class="tabsnav" aria-label="${me.label}">${tabsFor(side).map((t) => html`<a href="${t.href}"${cur === t.key ? raw(' aria-current="page"') : ''}>${t.tab}</a>`)}</nav>
<div class="adminmeta"><a href="/admin">Home</a><a href="/admin/help">How do I\u2026?</a>${side === 'shop' ? '' : html`<a href="/admin/shop">Shop settings</a>`}<form method="post" action="/admin/logout"><button class="linkbtn" type="submit">Sign out</button></form></div></div>`;
};
export const view = (ctx, cur, title, body, status = 200, scripts = []) => htmlResponse(page(ctx, { title, ...A, scripts: ['/js/copy.js', ...scripts], side: sideOf(cur), body: html`${tabs(cur)}${body}` }), status);
const helpGet = (ctx) => view(ctx, 'help', 'How do I\u2026?', html`<h1>How do I\u2026?</h1><p class="help">Every screen in the admin, with the steps. Tap Open to go there. Not here? <a href="/admin/ask">Ask Allona</a>.</p>
${SCREENS.filter((s) => s.key !== 'help').map((s) => html`<section class="card"><h2>${s.where}</h2><p>${s.does}</p><ol>${s.steps.map((t) => html`<li>${t}</li>`)}</ol><p><a class="btn small" href="${s.href}">Open ${s.tab}</a></p></section>`)}`);
const notFound = (ctx) => view(ctx, '', 'Not found', html`<h1>Not found</h1><p><a href="/admin">Back to the admin home</a></p>`, 404);

// Every admin route except login goes through this. No cookie, bad cookie, or auth not configured: sent to the login page.
export const guard = (fn) => async (ctx, ...a) => {
  if (!(await isAuthed(ctx.request, ctx.env))) return redirect('/admin/login');
  return fn(ctx, ...a);
};

// ---- login, first-run password, forgot and reset
const newPwFields = (idp = '') => html`<div class="field"><label for="np${idp}">New password</label><input id="np${idp}" name="np" type="password" autocomplete="new-password" minlength="${MIN_PASSWORD}" required data-strength><p class="help">At least ${MIN_PASSWORD} characters. A few words in a row is best. <strong id="strength" aria-live="polite"></strong></p></div>
<div class="field"><label for="np2${idp}">Type it again</label><input id="np2${idp}" name="np2" type="password" autocomplete="new-password" minlength="${MIN_PASSWORD}" required></div>`;
const authPage = (ctx, title, body, status = 200) => htmlResponse(page(ctx, { title, admin: true, noindex: true, scripts: ['/js/strength.js'], body }), status);
async function loginPage(ctx, msg = null, status = 200, info = null) {
  if (!(await hasPassword(ctx.env))) return redirect('/admin/setup');
  const ready = loginConfigured(ctx.env);
  return authPage(ctx, 'Sign in', html`<h1>Shop sign in</h1>
${msg ? flash('error', msg) : ''}${info ? flash('ok', info) : ''}${ready ? '' : flash('error', 'Sign-in is not set up yet. See HOW-TO-RUN-IT: the ADMIN_SESSION_KEY secret is missing.')}
<form method="post" action="/admin/login" class="narrow"><div class="field"><label for="pass">Password</label><input id="pass" name="pass" type="password" autocomplete="current-password" required></div>
<div class="actions"><button class="btn" type="submit">Sign in</button></div></form>
<p class="help"><a href="/admin/forgot">Forgot your password?</a></p>`, status);
}
async function loginPost(ctx) {
  const fd = await formData(ctx.request);
  const r = await attemptLogin(ctx.env, clientIp(ctx.request), String(fd.get('pass') || ''), ctx.url.protocol === 'https:');
  if (!r.ok) return loginPage(ctx, r.error, r.locked ? 429 : 401);
  return redirect('/admin', 303, { 'set-cookie': r.cookie });
}
// "Create your password": reachable ONLY while no owner password exists (after that it just goes to the sign-in page).
// The first password needs the ADMIN_SETUP_CODE secret (in the link we open for her), so a stranger who finds /admin first cannot claim the shop. Local preview needs no code.
const setupCode = (ctx, fd = null) => String((fd && fd.get('code')) || ctx.url.searchParams.get('code') || '');
const setupAllowed = (ctx, code) => ctx.env.ADMIN_SETUP_CODE ? safeEqual(code, ctx.env.ADMIN_SETUP_CODE) : isLocalHost(ctx.url);
const setupLocked = (ctx) => authPage(ctx, 'Set-up link needed', html`<h1>This shop is waiting for its owner</h1><p>Open the set-up link the owner was given to create the admin password.</p>`, 403);
async function setupPage(ctx, msg = null, status = 200, code = null) {
  if (await hasPassword(ctx.env)) return redirect('/admin/login');
  code = code ?? setupCode(ctx);
  if (!setupAllowed(ctx, code)) return setupLocked(ctx);
  return authPage(ctx, 'Create your password', html`<h1>Create your password</h1>
<p>Welcome. Choose the password you will use to sign in to your shop's admin. Only you will know it.</p>${msg ? flash('error', msg) : ''}
<form method="post" action="/admin/setup" class="narrow"><input type="hidden" name="code" value="${code}">${ctx.S.owner_email ? '' : html`<div class="field"><label for="email">Your email address</label><input id="email" name="email" type="email" autocomplete="email" required><p class="help">Order alerts and password reset links are sent here. You can change it later in Settings.</p></div>`}${newPwFields()}<div class="actions"><button class="btn" type="submit">Save my password</button></div></form>`, status);
}
async function setupPost(ctx) {
  const fd = await formData(ctx.request);
  if (await hasPassword(ctx.env)) return redirect('/admin/login');
  const code = setupCode(ctx, fd);
  if (!setupAllowed(ctx, code)) return setupLocked(ctx);
  const needEmail = !ctx.S.owner_email;
  const r = await setupPassword(ctx.env, clientIp(ctx.request), String(fd.get('np') || ''), String(fd.get('np2') || ''), needEmail ? field(fd, 'email', 200) : null);
  if (r.exists) return redirect('/admin/login');
  if (!r.ok) return setupPage(ctx, r.error, 400, code);
  return redirect('/admin', 303, { 'set-cookie': await issueCookie(ctx.env, ctx.url.protocol === 'https:') });
}
const forgotPage = (ctx, done = false, status = 200) => authPage(ctx, 'Forgot your password', html`<h1>Forgot your password?</h1>
${done ? flash('ok', 'If an email address is set up for this shop, a reset link is on its way. It works once and expires in 30 minutes.') : ''}
<p>We will email a reset link to the owner email address saved in Settings.</p>
<form method="post" action="/admin/forgot" class="narrow"><div class="actions"><button class="btn" type="submit">Email me a reset link</button></div></form>
<p class="help"><a href="/admin/login">Back to sign in</a></p>`, status);
async function forgotPost(ctx) {
  const r = await startReset(ctx.env, clientIp(ctx.request), ctx.S.owner_email, sendEmail, ctx.url.origin);
  if (r.limited) return authPage(ctx, 'Forgot your password', html`<h1>Please wait</h1><p>Too many reset requests. Try again in an hour.</p>`, 429);
  return forgotPage(ctx, true);
}
async function resetPage(ctx, token, msg = null, status = 200) {
  if (!(await resetTokenValid(ctx.env, token))) return authPage(ctx, 'Link expired', html`<h1>This link has expired or was already used</h1><p><a href="/admin/forgot">Send me a new one</a></p>`, 410);
  return authPage(ctx, 'Choose a new password', html`<h1>Choose a new password</h1>${msg ? flash('error', msg) : ''}
<form method="post" action="/admin/reset/${token}" class="narrow">${newPwFields()}<div class="actions"><button class="btn" type="submit">Save new password</button></div></form>`, status);
}
async function resetPost(ctx, token) {
  const fd = await formData(ctx.request);
  const r = await finishReset(ctx.env, clientIp(ctx.request), token, String(fd.get('np') || ''), String(fd.get('np2') || ''));
  if (r.expired) return resetPage(ctx, token);
  if (!r.ok) return resetPage(ctx, token, r.error, 400);
  return redirect('/admin/login', 303, { 'set-cookie': clearCookie() });
}
const logout = async () => redirect('/admin/login', 303, { 'set-cookie': clearCookie() });

// ---- queue
async function queue(ctx) {
  const { env, today } = ctx;
  const { results } = await env.DB.prepare("SELECT * FROM orders WHERE kind IN ('custom','quote') AND stage NOT IN ('draft','awaiting_payment','cancelled','completed') ORDER BY COALESCE(need_by,'9999-12-31'), id").all();
  const { results: waiting } = await env.DB.prepare("SELECT COUNT(*) n FROM cards WHERE status IN ('paid','printed')").all();
  const row = (o) => {
    const left = o.need_by ? diffDays(o.need_by, today) : null;
    const cls = left === null ? '' : left < 0 ? 'late' : left <= 3 ? 'soon' : '';
    return html`<a class="qrow ${cls}" href="/admin/orders/${o.id}"><span class="when">${o.need_by ? html`<b>${pretty(o.need_by)}</b><small>${left < 0 ? 'past' : left === 0 ? 'today' : left + ' day' + (left === 1 ? '' : 's')}</small>` : html`<b>No date</b>`}</span>
<span class="what"><b>${o.item_name || 'Order'}</b> <small>${o.public_id}${o.customer_name ? ' \u00b7 ' + o.customer_name : ''}${o.rush ? ' \u00b7 RUSH' : ''}</small></span>
<span class="chip">${stageLabel[o.stage] || o.stage}</span></a>`;
  };
  return view(ctx, 'queue', 'Orders', html`<h1>Orders, soonest need-by first</h1>
<p class="actions"><a class="btn" href="/admin/requests/new">+ New request</a> <a class="btn ghost" href="/admin/calendar">Calendar</a></p>
${waiting[0].n ? html`<p><a href="/admin/cards">${waiting[0].n} Heavenly Hello card${waiting[0].n === 1 ? '' : 's'} waiting to print or mail</a></p>` : ''}
<div class="qlist">${results.length ? results.map(row) : html`<p>No open orders yet.</p>`}</div>`);
}

// ---- home: two big doors, plus the small shared Shop settings area
async function home(ctx) {
  const { env } = ctx;
  const open = (await env.DB.prepare("SELECT COUNT(*) n FROM orders WHERE kind IN ('custom','quote') AND stage NOT IN ('draft','awaiting_payment','cancelled','completed')").first()).n;
  const cards = (await env.DB.prepare("SELECT COUNT(*) n FROM cards WHERE status IN ('paid','printed')").first()).n;
  const todo = launchProblems(ctx.S);
  const door = (side, count) => html`<a class="door door-${side}" href="${SIDES[side].home}"><span class="dname">${SIDES[side].label}</span><span class="dblurb">${SIDES[side].blurb}</span>${count}<span class="dgo">Open</span></a>`;
  return view(ctx, 'home', 'Admin', html`${todo.length ? html`<section class="panel launch" aria-label="Before you open the shop"><h2>Before you open the shop</h2><ul>${todo.map((x) => html`<li>${x}</li>`)}</ul><p class="small"><a href="/admin/settings">Open Settings</a></p></section>` : ''}
<h1>Which side today?</h1>
<div class="doors">${door('tmm', html`<span class="dcount">${open} open order${open === 1 ? '' : 's'}</span>`)}${door('hh', html`<span class="dcount">${cards} card${cards === 1 ? '' : 's'} to print or mail</span>`)}</div>
<p class="small"><a href="/admin/shop">Shop settings</a>: settings, policies, outbox and Ask Allona</p>`);
}
const shopHome = (ctx) => view(ctx, 'shop', 'Shop settings', html`<h1>Shop settings</h1><p>These are shared by both sides.</p>
<div class="qlist">${tabsFor('shop').map((t) => html`<a class="qrow" href="${t.href}"><span class="what"><b>${t.tab}</b> <small>${byKey(t.key).does}</small></span></a>`)}</div>`);

// ---- order detail
// "Suggested price" helper: cost of goods, minutes and how many in; a charm price out. A suggestion only; the price box below stays hers.
// Does the rush fee apply to this quote? The need-by date and Settings decide (the item's own turnaround, else the default); null = no.
async function quoteRush(ctx, o) {
  const item = o.item_id ? await ctx.env.DB.prepare('SELECT lead_days FROM items WHERE id=?').bind(o.item_id).first() : null;
  const lead = item?.lead_days || toInt(ctx.S.lead_days_heavy, 10);
  return quoteRushApplies(ctx.S, { needBy: o.need_by, today: ctx.today, leadDays: lead }) ? { needBy: o.need_by, today: ctx.today, lead } : null;
}
async function quoteHelper(ctx, o) {
  const sp = ctx.url.searchParams;
  const dollars = (k) => { const x = Number(String(sp.get(k) || '').replace(/[$,]/g, '')); return sp.get(k) !== null && sp.get(k) !== '' && Number.isFinite(x) ? Math.round(x * 100) : NaN; };
  const asked = sp.has('cogs');
  const fee = { none: 0, custom: Number(ctx.S.design_fee_custom_cents) || 0, program: Number(ctx.S.design_fee_program_cents) || 0 }[sp.get('fee') || 'none'] ?? 0;
  const sug = asked ? suggestPrice(ctx.S, { cogsCents: dollars('cogs'), minutes: Number(sp.get('min')), qty: Number(sp.get('qty') || 1), bundle: sp.get('bundle') === '1', designFeeCents: fee }) : null;
  ctx.sug = sug;
  const cat = o.item_id ? await ctx.env.DB.prepare('SELECT c.market_high_cents h FROM items i JOIN categories c ON c.slug=i.category WHERE i.id=?').bind(o.item_id).first() : null;
  const high = sug?.ok && cat?.h && sug.suggestedCents > cat.h;
  const opt = (k, l, c) => html`<option value="${k}"${(sp.get('fee') || 'none') === k ? raw(' selected') : ''}>${l}${c ? ` (${money(c)})` : ''}</option>`;
  return html`<form method="get" action="/admin/orders/${o.id}" class="panel inset"><h3>Suggested price</h3>
<div class="field"><label for="cg">What the materials cost you, each (dollars)</label><input id="cg" name="cogs" inputmode="decimal" value="${sp.get('cogs') || ''}"></div>
<div class="field"><label for="mn">Minutes to make one</label><input id="mn" name="min" inputmode="numeric" value="${sp.get('min') || ''}"></div>
<div class="field"><label for="qy">How many</label><input id="qy" name="qty" inputmode="numeric" value="${sp.get('qty') || '1'}"></div>
<label class="check"><input type="checkbox" name="bundle" value="1"${sp.get('bundle') === '1' ? raw(' checked') : ''}><span>This is a bundle</span></label>
<div class="field"><label for="df">Design fee</label><select id="df" name="fee">${opt('none', 'None')}${opt('custom', 'Custom design', fee && ctx.S.design_fee_custom_cents)}${opt('program', 'Funeral program or multi-page', ctx.S.design_fee_program_cents)}</select></div>
<button class="btn ghost" type="submit">Suggest a price</button>
${sug ? (sug.ok ? html`<p role="status"><b>Suggested: ${money(sug.suggestedCents)}</b> <span class="small">(materials and your time ${money(sug.baseCents)}; ${sug.bulk ? 'bundle or 10+' : 'single'} margin)</span></p>${high ? html`<p class="small">Above what local shops charge: suggest a cheaper blank or a bundle.</p>` : ''}` : flash('error', sug.error)) : ''}</form>`;
}
// ---- invoice: the lines she types, the flat shipping tick, the Tennessee tax tick. "Check the total" shows the numbers and saves nothing.
function invoiceRows(ctx, o) {
  const fv = ctx.formVals;
  if (fv) return Array.from({ length: MAX_LINES }, (_, i) => ({ label: fv.get('d' + i) || '', qty: fv.get('q' + i) || '', each: fv.get('p' + i) || '' }));
  let saved = [];
  try { saved = JSON.parse(o.lines_json || '[]'); } catch { saved = []; }
  saved = saved.filter((l) => l && l.each_cents > 0);
  let rows = saved.map((l) => ({ label: l.label, qty: String(l.qty), each: (l.each_cents / 100).toFixed(2) }));
  if (!rows.length && o.total_cents && !o.tax_cents && !o.ship_cents) rows = [{ label: o.item_name || '', qty: '1', each: (o.total_cents / 100).toFixed(2) }];
  if (!rows.length && ctx.sug?.ok) rows = [{ label: o.item_name || '', qty: '1', each: (ctx.sug.suggestedCents / 100).toFixed(2) }];
  return rows;
}
function invoiceForm(ctx, o, ship) {
  if (!['quote_requested', 'quote_sent'].includes(o.stage)) return html`<p class="small">This invoice is closed: ${o.paid_at ? 'it is paid' : 'the order has moved on'}.</p>`;
  const fv = ctx.formVals;
  const rows = invoiceRows(ctx, o);
  const shipOn = fv ? fv.get('ship') === '1' : Boolean(o.ship_cents) || o.delivery === 'ship';
  const taxOn = fv ? fv.get('tax') === '1' : !(ship && !isTnAddress({ state: ship.state, zip: ship.zip }));
  const flat = Number(ctx.S.ship_small_cents) || 0;
  const pv = ctx.preview;
  const ri = ctx.rushInfo;
  const rushOn = ri && (fv ? fv.get('rush') === '1' : o.stage === 'quote_requested' || Number(o.rush_fee_cents) > 0);
  const v = pv?.ok ? invoiceView({ lines_json: JSON.stringify(pv.lines), rush_fee_cents: pv.rush_fee_cents, ship_cents: pv.ship_cents, tax_cents: pv.tax_cents, total_cents: pv.total_cents }) : null;
  return html`${pv && !pv.ok ? flash('error', pv.error) : ''}
${v ? html`<div class="invsum" aria-live="polite"><h3>This is what the customer will see</h3>${v.rows.map((r) => html`<div class="row"><span>${r.text}</span><b>${money(r.cents)}</b></div>`)}<div class="row total"><span>Total</span><b>${money(v.total_cents)}</b></div><p class="small">Nothing is sent yet. Press the send button below to email it and make the payment link.</p></div>` : ''}
<form method="post" action="/admin/orders/${o.id}/quote">
${Array.from({ length: MAX_LINES }, (_, i) => { const r = rows[i] || { label: '', qty: '', each: '' }; return html`<fieldset class="invrow"><legend>Line ${i + 1}</legend>
<div class="field"><label for="d${i}">What it is</label><input id="d${i}" name="d${i}" maxlength="120" value="${r.label}"></div>
<div class="field half"><label for="q${i}">How many</label><input id="q${i}" name="q${i}" inputmode="numeric" value="${r.qty}"></div>
<div class="field half"><label for="p${i}">Price each ($)</label><input id="p${i}" name="p${i}" inputmode="decimal" value="${r.each}"></div></fieldset>`; })}
${ri ? html`<div class="field check"><label><input type="checkbox" name="rush" value="1"${rushOn ? raw(' checked') : ''}> Add the rush fee: they need it by ${prettyYear(o.need_by)}, sooner than our usual ${ri.lead} days (the fee comes from Settings: ${ctx.S.rush_pct}% of the lines, at least ${money(Number(ctx.S.rush_min_cents))}). Untick to waive it.</label></div>` : ''}
<div class="field check"><label><input type="checkbox" name="ship" value="1"${shipOn ? raw(' checked') : ''}> Add the flat shipping fee (${money(flat)})</label></div>
<div class="field check"><label><input type="checkbox" name="tax" value="1"${taxOn ? raw(' checked') : ''}> Charge Tennessee sales tax (pickup and Tennessee addresses; untick for an address in another state)</label></div>
<div class="field"><label for="qn">Note to the customer</label><textarea id="qn" name="note" maxlength="600"></textarea></div>
<div class="actions"><button class="btn secondary" name="act" value="check" type="submit">Check the total</button> <button class="btn" name="act" value="send" type="submit">Send the invoice and payment link</button></div></form>`;
}
function payLinkPanel(ctx, o) {
  if (!ctx.payUrl) return '';
  const d = smsDigits(o.phone);
  const first = String(o.customer_name || '').trim().split(/\s+/)[0];
  const body = `Hi${first ? ' ' + first : ''}, here is your invoice from ${ctx.S.store_name}, ${money(ctx.payTotal)} in full: ${ctx.payUrl}`;
  return html`<section class="panel" id="paylink"><h2>Payment link</h2>
<p>Send this to the customer. It stops working if you send a new invoice, and it is only shown now, so copy it before you leave this page.</p>
<div class="field"><label for="plink">Link</label><input id="plink" readonly value="${ctx.payUrl}"></div>
<div class="actions"><button class="btn secondary" type="button" data-copy="plink">Copy link</button> ${d ? html`<a class="btn" href="sms:${d}?&body=${encodeURIComponent(body)}">Text it</a>` : html`<span class="small">No phone number on this order, so there is no Text button.</span>`}</div></section>`;
}

const FRONT_MSG = { entered: ['ok', 'Request added. It is on your Orders list and the calendar.'], 'remind-set': ['ok', 'Reminder set.'], 'remind-off': ['ok', 'Reminder cleared.'], 'remind-bad': ['err', 'Pick a reminder day of today or later.'] };
async function orderGet(ctx, id, msg = null, kind = 'ok') {
  const { env, today } = ctx;
  if (!msg && FRONT_MSG[ctx.url.searchParams.get('m')]) [kind, msg] = FRONT_MSG[ctx.url.searchParams.get('m')];
  const o = await env.DB.prepare("SELECT * FROM orders WHERE id=? AND kind IN ('custom','quote')").bind(toInt(id)).first();
  if (!o) return notFound(ctx);
  const { results: files } = await env.DB.prepare("SELECT * FROM files WHERE order_id=? AND deleted_at IS NULL ORDER BY kind, id").bind(o.id).all();
  const { results: proofs } = await env.DB.prepare('SELECT id,version,status,sent_at,approved_name,approved_at,changes_text FROM proofs WHERE order_id=? ORDER BY version DESC').bind(o.id).all();
  const { results: log } = await env.DB.prepare('SELECT event,name,at FROM approval_log WHERE order_id=? ORDER BY id DESC LIMIT 30').bind(o.id).all();
  const lines = JSON.parse(o.lines_json || '[]');
  const photos = files.filter((f) => f.kind === 'photo'), proofFiles = files.filter((f) => f.kind === 'proof');
  const left = o.need_by ? diffDays(o.need_by, today) : null;
  const ship = o.ship_json ? JSON.parse(o.ship_json) : null;
  const canProof = Boolean(o.paid_at) && o.stage !== 'cancelled';
  const needsRefund = Boolean(o.paid_at) && !o.refunded_at && o.stage !== 'cancelled';
  const body = html`<p><a href="/admin/orders">\u2190 Orders</a></p><h1>${o.item_name || 'Order'} <small>${o.public_id}</small></h1>
${msg ? flash(kind === 'ok' ? 'ok' : 'error', msg) : ''}
<div class="cols">
<section class="panel"><h2>Order</h2><div class="kv">
<p><b>Stage</b> ${stageLabel[o.stage] || o.stage}</p>
<p><b>Came from</b> ${sourceLabel(o.source)}</p>
<p><b>Need by</b> ${o.need_by ? html`${prettyYear(o.need_by)} (${left < 0 ? 'past' : left + ' days'})` : 'none'}${o.rush ? ' \u00b7 RUSH' : ''}</p>
<p><b>Customer</b> ${o.customer_name || ''} \u00b7 ${o.email ? html`<a href="mailto:${o.email}">${o.email}</a>` : 'no email'}${o.phone ? html` \u00b7 <a href="tel:${smsDigits(o.phone) || o.phone}">${o.phone}</a>` : ''}</p>
<p><b>Getting it</b> ${deliveryLabel[o.delivery] || 'Not chosen yet'}</p>
${ship ? html`<p><b>Ship to</b> ${ship.address || Object.values(ship).filter(Boolean).join(', ')}</p>` : ''}
${o.words ? html`<p><b>Words, exactly as typed</b></p><pre class="words">${o.words}</pre>` : ''}${o.notes ? html`<p><b>Request</b></p><pre class="words">${o.notes}</pre>` : ''}
${lines.map((l) => html`<p>${l.label}${l.option ? ' (' + l.option + ')' : ''} \u00d7 ${l.qty} \u00b7 ${money(l.line_cents)}</p>`)}
${o.ship_cents ? html`<p><b>Shipping (flat fee)</b> ${money(o.ship_cents)}</p>` : ''}
${o.tax_cents ? html`<p><b>Tennessee sales tax</b> ${money(o.tax_cents)} (included in the total)</p>` : ''}
${o.total_cents ? html`<p><b>Total</b> ${money(o.total_cents)} \u00b7 ${o.paid_at ? 'paid in full' : 'not paid yet'}</p>` : ''}
</div></section>
<section class="panel"><h2>Photos (${photos.length})</h2>
<div class="proofimgs">${photos.map((f) => html`<a href="/admin/file/${f.id}" target="_blank"><img alt="${f.filename}" src="/admin/file/${f.id}">${f.low_res ? html`<small class="err">low resolution</small>` : ''}</a>`)}</div>
${photos.length ? html`<p><a class="btn" href="/admin/orders/${o.id}/zip">Download all photos (zip)</a></p>` : html`<p>No photos.</p>`}</section></div>
${quickTexts(o, ctx.S)}${remindForm(o, today)}
<section class="panel"><h2>Stage</h2>
<form method="post" action="/admin/orders/${o.id}/stage" class="stagebtns">
${['in_production', 'ready', 'completed'].map((s) => html`<button class="btn" name="stage" value="${s}" type="submit" ${o.stage === s ? raw('disabled') : ''}>${stageLabel[s]}</button>`)}
${needsRefund ? '' : html`<button class="linkbtn" name="stage" value="cancelled" type="submit">Cancel this order</button>`}</form>
${o.tracking_number ? html`<p><b>Shipped</b> ${CARRIERS[o.carrier] || o.carrier} <a href="${trackingUrl(o.carrier, o.tracking_number)}" target="_blank" rel="noopener">${o.tracking_number}</a>${o.shipped_at ? ' \u00b7 ' + prettyYear(o.shipped_at.slice(0, 10)) : ''}</p>` : ''}
${o.delivery === 'ship' && ['in_production', 'ready', 'shipped'].includes(o.stage) ? html`<form method="post" action="/admin/orders/${o.id}/shipped" class="shipform">
<div class="field half"><label for="carrier">Carrier</label><select id="carrier" name="carrier">${Object.entries(CARRIERS).map(([k, v]) => html`<option value="${k}"${o.carrier === k ? raw(' selected') : ''}>${v}</option>`)}</select></div>
<div class="field half"><label for="trk">Tracking number</label><input id="trk" name="tracking" maxlength="60" autocomplete="off" value="${o.tracking_number || ''}" required></div>
<div class="actions"><button class="btn" type="submit">${o.tracking_number ? 'Fix the tracking number and email it again' : 'Mark shipped and email the tracking link'}</button></div></form>` : ''}
${needsRefund ? html`<form method="post" action="/admin/orders/${o.id}/refund" class="refundform">
<div class="field check"><label><input type="checkbox" name="confirm" value="1" required> Yes, cancel this order and refund ${money(o.total_cents || 0)} in full to the customer's card</label></div>
<div class="actions"><button class="linkbtn" type="submit">Cancel and refund in full</button></div></form>` : ''}
${o.refunded_cents ? html`<p><b>Refunded</b> ${money(o.refunded_cents)}${o.refunded_at ? ' \u00b7 ' + prettyYear(o.refunded_at.slice(0, 10)) : ''}</p>` : ''}
<p class="small">Payment is marked paid only by the payment itself, never by a button here. A refund goes back through Stripe, and the customer is emailed.</p></section>
<section class="panel"><h2>Proof</h2>
${proofs.map((p) => html`<p><b>Version ${p.version}</b> \u00b7 ${p.status}${p.approved_name ? ` \u00b7 approved by ${p.approved_name} ${p.approved_at}` : ''}${p.changes_text ? html`<br>Changes asked: ${p.changes_text}` : ''}</p>`)}
${canProof ? html`<form method="post" action="/admin/orders/${o.id}/proof" enctype="multipart/form-data">
<div class="field"><label for="pf">Proof images or PDF (up to 6)</label><input id="pf" name="proof" type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif,application/pdf" multiple></div>
<div class="actions"><button class="btn" type="submit">Send proof to the customer</button></div></form>` : html`<p class="small">A proof can be sent once the payment is received.</p>`}
${proofFiles.length ? html`<p class="small">${proofFiles.length} proof file${proofFiles.length === 1 ? '' : 's'} stored.</p>` : ''}</section>
${o.kind === 'quote' || o.stage === 'quote_requested' || o.stage === 'quote_sent' ? html`<section class="panel" id="invoice"><h2>Invoice</h2>
${await quoteHelper(ctx, o)}
${(ctx.rushInfo = await quoteRush(ctx, o), '')}${invoiceForm(ctx, o, ship)}</section>` : ''}
${payLinkPanel(ctx, o)}
<section class="panel"><h2>Notes (only you see these)</h2><form method="post" action="/admin/orders/${o.id}/notes"><div class="field"><label for="an" class="sr">Notes</label><textarea id="an" name="notes" maxlength="2000">${o.admin_notes || ''}</textarea></div><div class="actions"><button class="btn" type="submit">Save notes</button></div></form></section>
<section class="panel"><h2>Approval log</h2>${log.length ? log.map((l) => html`<p class="small">${l.at} \u00b7 ${l.event}${l.name ? ' \u00b7 ' + l.name : ''}</p>`) : html`<p class="small">Nothing yet.</p>`}</section>`;
  return view(ctx, 'queue', `Order ${o.public_id}`, body, msg && kind !== 'ok' ? 400 : 200, ['/js/quicktexts.js']);
}

const TRANSITIONS = { in_production: ['approved'], ready: ['in_production', 'approved'], completed: ['ready', 'shipped'], cancelled: ['paid', 'proof_sent', 'approved', 'in_production', 'ready', 'quote_requested', 'quote_sent', 'awaiting_payment'] };
async function stagePost(ctx, id) {
  const o = await ctx.env.DB.prepare('SELECT * FROM orders WHERE id=?').bind(toInt(id)).first();
  if (!o) return notFound(ctx);
  const want = String((await formData(ctx.request)).get('stage') || '');
  // Never a money stage from here: paid states change only through a payment.
  if (!TRANSITIONS[want]) return orderGet(ctx, id, 'That stage can\u2019t be set by hand.', 'err');
  // A paid order is cancelled only through the refund form, so no paid order is left cancelled and unrefunded.
  if (want === 'cancelled' && o.paid_at && !o.refunded_at) return orderGet(ctx, id, 'This order is paid. Use \u201cCancel and refund in full\u201d so the customer gets their money back.', 'err');
  if (!TRANSITIONS[want].includes(o.stage)) return orderGet(ctx, id, want === 'in_production' ? 'The customer has not approved a proof yet.' : `Can\u2019t move from \u201c${stageLabel[o.stage] || o.stage}\u201d to \u201c${stageLabel[want]}\u201d.`, 'err');
  const now = nowIso();
  await ctx.env.DB.prepare("UPDATE orders SET stage=?, completed_at=CASE WHEN ?='completed' THEN COALESCE(completed_at, ?) ELSE completed_at END, updated_at=? WHERE id=?").bind(want, want, now, now, o.id).run();
  return redirect(`/admin/orders/${o.id}`);
}
async function shippedPost(ctx, id) {
  const { env, S } = ctx;
  const o = await env.DB.prepare("SELECT * FROM orders WHERE id=? AND kind IN ('custom','quote')").bind(toInt(id)).first();
  if (!o) return notFound(ctx);
  if (o.delivery !== 'ship' || !['in_production', 'ready', 'shipped'].includes(o.stage)) return orderGet(ctx, id, 'Only an order being shipped, once it is made, can be marked shipped.', 'err');
  const fd = await formData(ctx.request);
  const carrier = String(fd.get('carrier') || '');
  const number = cleanTracking(fd.get('tracking'));
  if (!CARRIERS[carrier]) return orderGet(ctx, id, 'Choose the carrier.', 'err');
  if (!number) return orderGet(ctx, id, 'That tracking number doesn\u2019t look right: use the letters and numbers from the label.', 'err');
  const now = nowIso();
  await env.DB.prepare("UPDATE orders SET stage='shipped', carrier=?, tracking_number=?, shipped_at=COALESCE(shipped_at, ?), updated_at=? WHERE id=?").bind(carrier, number, now, now, o.id).run();
  if (!o.email) return orderGet(ctx, id, 'Marked shipped. This order has no email address, so text the customer the tracking number.', 'err');
  const link = trackingUrl(carrier, number);
  const mail = await sendEmail(env, { to: o.email, kind: 'shipped', orderId: o.id, subject: `Your order is on its way (${o.public_id})`,
    body: `Hi ${o.customer_name || 'there'},\n\nYour ${o.item_name || 'order'} is on its way by ${CARRIERS[carrier]}.\n\nTracking number: ${number}\nTrack it here: ${link}\n\nIf anything looks wrong when it arrives, just reply to this email.\n\n${S.store_name}` });
  return orderGet(ctx, id, mail?.ok === false ? 'Marked shipped, but the email did not send. Check the Emails screen.' : `Marked shipped. ${o.email} was emailed the tracking link.`, mail?.ok === false ? 'err' : 'ok');
}
async function refundPost(ctx, id) {
  const { env, S } = ctx;
  const o = await env.DB.prepare("SELECT * FROM orders WHERE id=? AND kind IN ('custom','quote')").bind(toInt(id)).first();
  if (!o) return notFound(ctx);
  const fd = await formData(ctx.request);
  if (fd.get('confirm') !== '1') return orderGet(ctx, id, 'Tick the box to confirm the refund.', 'err');
  if (!o.paid_at || o.refunded_at) return orderGet(ctx, id, o.refunded_at ? 'This order is already refunded.' : 'This order is not paid, so there is nothing to refund.', 'err');
  const r = await refundInFull(env, o);
  if (!r.ok) return orderGet(ctx, id, r.error, 'err');
  const now = nowIso();
  await env.DB.prepare("UPDATE orders SET stage='cancelled', updated_at=? WHERE id=?").bind(now, o.id).run();
  await logEvent(env, { orderId: o.id, event: `refunded ${money(r.cents)} and cancelled` }).catch(() => {});
  if (o.email) await sendEmail(env, { to: o.email, kind: 'refund', orderId: o.id, subject: `Your refund (${o.public_id})`,
    body: `Hi ${o.customer_name || 'there'},\n\nYour order ${o.public_id} is cancelled and we refunded ${money(r.cents)} in full to the card you paid with. Banks usually show it within 5 to 10 business days.\n\nIf you have any questions, just reply to this email.\n\n${S.store_name}` });
  return orderGet(ctx, id, `Refunded ${money(r.cents)} and cancelled.${o.email ? ' The customer was emailed.' : ''}`);
}
async function notesPost(ctx, id) {
  const fd = await formData(ctx.request);
  await ctx.env.DB.prepare('UPDATE orders SET admin_notes=?, updated_at=? WHERE id=?').bind(field(fd, 'notes', 2000), nowIso(), toInt(id)).run();
  return redirect(`/admin/orders/${toInt(id)}`);
}
async function proofPost(ctx, id) {
  const { env, S } = ctx;
  const o = await env.DB.prepare("SELECT * FROM orders WHERE id=? AND kind IN ('custom','quote')").bind(toInt(id)).first();
  if (!o) return notFound(ctx);
  if (!o.paid_at) return orderGet(ctx, id, 'The payment is not received yet, so a proof can\u2019t be sent.', 'err');
  if (!o.email) return orderGet(ctx, id, 'This order has no email address.', 'err');
  const fd = await formData(ctx.request);
  const fs = fd.getAll('proof').filter((f) => f && typeof f !== 'string' && f.size > 0).slice(0, 6);
  if (!fs.length) return orderGet(ctx, id, 'Choose at least one image or PDF.', 'err');
  const ids = [];
  for (const f of fs) {
    const r = await storeUpload(env, { orderId: o.id, kind: 'proof', file: f, allowPdf: true });
    if (!r.ok) return orderGet(ctx, id, r.error, 'err');
    ids.push(r.id);
  }
  await createProof(env, S, o, ids, ctx.url.origin);
  return orderGet(ctx, id, 'Proof sent. It is in the Outbox until email is switched on.');
}

// Makes a fresh payment link for the order's saved total (the old link stops working) and emails it if the customer has an email.
// Returns the link (shown to her once; only a hash of it is stored) and what happened to the email.
async function payLink(env, order, kind, amount, label, origin, S, extra = '') {
  const token = randomToken(20);
  await env.DB.prepare("UPDATE payments SET status='superseded' WHERE order_id=? AND kind=? AND status='link'").bind(order.id, kind).run();
  await env.DB.prepare("INSERT INTO payments(order_id,kind,amount_cents,status,link_token_hash,created_at) VALUES(?,?,?,'link',?,?)").bind(order.id, kind, amount, await linkTokenHash(token), nowIso()).run();
  const url = `${origin}/pay/${token}`;
  const mail = await sendEmail(env, { to: order.email, kind: 'paylink', orderId: order.id, subject: `${label} (${order.public_id})`,
    body: `Hello ${order.customer_name || ''},\n\n${extra}${extra ? '\n\n' : ''}You can pay ${money(amount)} here:\n\n${url}\n\n${S.store_name}` });
  return { url, mail };
}
async function quotePost(ctx, id) {
  const o = await ctx.env.DB.prepare("SELECT * FROM orders WHERE id=? AND stage IN ('quote_requested','quote_sent') AND paid_at IS NULL").bind(toInt(id)).first();
  if (!o) return orderGet(ctx, id, 'This order is not waiting for an invoice.', 'err');
  const fd = await formData(ctx.request);
  ctx.formVals = fd;
  const rows = Array.from({ length: MAX_LINES }, (_, i) => ({ label: fd.get('d' + i), qty: fd.get('q' + i), each: fd.get('p' + i) }));
  const ri = await quoteRush(ctx, o); ctx.rushInfo = ri;
  const inv = buildInvoice(ctx.S, rows, { shipping: fd.get('ship') === '1', taxable: fd.get('tax') === '1', rush: ri && fd.get('rush') === '1' ? { needBy: ri.needBy, today: ri.today } : null });
  if (fd.get('act') === 'check' || !inv.ok) {
    ctx.preview = inv;
    return orderGet(ctx, id, inv.ok ? null : 'The invoice is not ready: fix the line below.', inv.ok ? 'ok' : 'err');
  }
  await ctx.env.DB.prepare("UPDATE orders SET lines_json=?, subtotal_cents=?, rush=?, rush_fee_cents=?, ship_cents=?, tax_cents=?, total_cents=?, stage='quote_sent', updated_at=? WHERE id=?")
    .bind(JSON.stringify(inv.lines), inv.subtotal_cents, inv.rush_fee_cents ? 1 : 0, inv.rush_fee_cents, inv.ship_cents, inv.tax_cents, inv.total_cents, nowIso(), o.id).run();
  const v = invoiceView({ lines_json: JSON.stringify(inv.lines), rush_fee_cents: inv.rush_fee_cents, ship_cents: inv.ship_cents, tax_cents: inv.tax_cents, total_cents: inv.total_cents });
  const note = field(fd, 'note', 600);
  const sent = await payLink(ctx.env, { ...o, total_cents: inv.total_cents }, 'order', inv.total_cents, 'Your invoice', ctx.url.origin, ctx.S,
    `Here is your invoice. Pay it in full with the link below and we start your order.\n\n${invoiceText(v)}${note ? '\n\n' + note : ''}`);
  ctx.formVals = null; ctx.payUrl = sent.url; ctx.payTotal = inv.total_cents;
  const how = sent.mail.ok ? 'Invoice emailed with a payment link.' : sent.mail.reason === 'no-recipient' ? 'Invoice saved. This order has no email, so nothing was emailed: send the link below by text.' : 'Invoice saved. Email is not switched on yet, so it is waiting in the Outbox: send the link below by text.';
  return orderGet(ctx, id, how);
}

async function zip(ctx, id) {
  const o = await ctx.env.DB.prepare('SELECT id,public_id FROM orders WHERE id=?').bind(toInt(id)).first();
  if (!o) return notFound(ctx);
  const { results } = await ctx.env.DB.prepare("SELECT * FROM files WHERE order_id=? AND kind='photo' AND deleted_at IS NULL ORDER BY id").bind(o.id).all();
  const out = {};
  for (const f of results) { const obj = await ctx.env.R2.get(f.r2_key); if (obj) out[`${String(f.id).padStart(3, '0')}-${f.filename}`] = new Uint8Array(await obj.arrayBuffer()); }
  if (!Object.keys(out).length) return notFound(ctx);
  return new Response(zipSync(out, { level: 0 }), { headers: { 'content-type': 'application/zip', 'content-disposition': `attachment; filename="${o.public_id}-photos.zip"`, 'cache-control': 'private, no-store' } });
}
async function adminFile(ctx, id) {
  const f = await ctx.env.DB.prepare('SELECT * FROM files WHERE id=? AND deleted_at IS NULL').bind(toInt(id)).first();
  if (!f) return new Response('Not found', { status: 404 });
  const obj = await ctx.env.R2.get(f.r2_key);
  if (!obj) return new Response('Not found', { status: 404 });
  return new Response(obj.body, { headers: { 'content-type': f.content_type, 'cache-control': 'private, no-store' } });
}

// ---- cards
const backLine = (c, S) => c.back_line ? html`<p>${c.back_line}</p>` : '';
async function cardPrint(ctx, id) {
  const { env, S } = ctx;
  const c = await env.DB.prepare("SELECT c.*, o.public_id FROM cards c JOIN orders o ON o.id=c.order_id WHERE c.id=? AND c.status IN ('paid','printed','mailed')").bind(toInt(id)).first();
  if (!c || !c.approved_turns_json) return notFound(ctx);
  const turns = JSON.parse(c.approved_turns_json), addr = JSON.parse(c.address_json || '{}');
  const ph = await env.DB.prepare("SELECT id FROM files WHERE card_id=? AND kind='card_photo' AND deleted_at IS NULL").bind(c.id).first();
  const w = Number(S.card_w_in) || 5, h = Number(S.card_h_in) || 7;
  const doc = html`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex"><title>Print ${c.public_id} card ${c.position}</title>
<link rel="stylesheet" href="/css/fonts.css"><link rel="stylesheet" href="/css/tokens.css"><link rel="stylesheet" href="/css/print.css"><link rel="stylesheet" href="/css/print-card.css?w=${w}&h=${h}"></head><body class="printdoc">
<p class="noprint">Print each of the 3 pages. Page size ${w} \u00d7 ${h} in. Check the words once more below. <button class="btn" id="print" type="button">Print</button></p>
<section class="sheet front">${ph ? html`<img alt="" src="/admin/file/${ph.id}">` : ''}<h1>${c.occasion_name}</h1></section>
<section class="sheet inside">${turns.map((t) => html`<p class="turn ${t.voice}">${t.text}</p>`)}</section>
<section class="sheet back">${backLine(c, S)}<p class="signoff">${backSignoff(c.sender_name, c.loved_one, c.lang)}</p><p class="brandline">${S.card_line_name} \u00b7 ${S.card_line_domain}</p></section>
<section class="sheet envelope"><p class="addr">${addr.a_name}<br>${addr.a_line1}${addr.a_line2 ? html`<br>${addr.a_line2}` : ''}<br>${addr.a_city}, ${addr.a_state} ${addr.a_zip}</p></section>
<script src="/js/print.js" defer></script></body></html>`;
  return htmlResponse(doc.toString());
}
async function printCss(ctx) {
  const w = Math.min(12, Math.max(2, Number(ctx.url.searchParams.get('w')) || 5)), h = Math.min(12, Math.max(2, Number(ctx.url.searchParams.get('h')) || 7));
  return new Response(`@page{size:${w}in ${h}in;margin:0}`, { headers: { 'content-type': 'text/css; charset=utf-8', 'cache-control': 'private, no-store' } });
}
async function cardMailed(ctx, id) {
  const c = await ctx.env.DB.prepare("SELECT c.*, o.email, o.public_id FROM cards c JOIN orders o ON o.id=c.order_id WHERE c.id=? AND c.status IN ('paid','printed')").bind(toInt(id)).first();
  if (!c) return redirect('/admin/cards');
  const kp = await ctx.env.DB.prepare('SELECT status FROM card_prints WHERE card_id=?').bind(c.id).first();
  if (kp && ['placed', 'printed', 'mailed'].includes(kp.status)) return redirect('/admin/cards'); // Cardly has it: it mails it, never also by hand
  const up = await ctx.env.DB.prepare("UPDATE cards SET status='mailed', mailed_at=? WHERE id=? AND status IN ('paid','printed')").bind(nowIso(), c.id).run();
  if (up.meta.changes) await ctx.env.DB.prepare("UPDATE card_prints SET status='hand_mailed', reason='Mailed by hand.', locked_until=NULL, updated_at=? WHERE card_id=? AND status NOT IN ('placed','printed','mailed')").bind(nowIso(), c.id).run();
  if (up.meta.changes && c.email) await sendEmail(ctx.env, { to: c.email, kind: 'mailed', orderId: c.order_id, subject: `Your card is in the mail (${c.public_id})`, body: `Your ${c.occasion_name} card for ${c.recipient} is on its way.\n\nIt goes by USPS First-Class with no tracking, so it usually takes a few days. If it has not arrived in ${ctx.S.tok_card_lost_report_days || '21'} days, write back and we will reprint it and mail it again at no charge.\n\n${ctx.S.store_name}` });
  return redirect('/admin/cards');
}

// ---- settings
const money2 = (c) => (Number(c) / 100).toFixed(2);
const numVal = (spec, S) => (spec.kind === 'dollars' ? money2(S[spec.key]) : S[spec.key] ?? '');
const numPanels = (S) => [...new Set(NUM_SETTINGS.map((n) => n.group))].map((g) => html`<section class="panel"><h2>${g}</h2>${NUM_SETTINGS.filter((n) => n.group === g).map((n) => html`<div class="field"><label for="n_${n.key}">${n.label}</label><input id="n_${n.key}" name="n_${n.key}" inputmode="decimal" value="${numVal(n, S)}"></div>`)}</section>`);
async function settingsGet(ctx, msg = null, kind = 'ok') {
  const { env, S } = ctx;
  const t = (k, label, help = '', type = 'text') => html`<div class="field"><label for="${k}">${label}</label><input id="${k}" name="${k}" type="${type}" value="${S[k] || ''}">${help ? html`<p class="help">${help}</p>` : ''}</div>`;
  const chk = (k, label) => html`<label class="check"><input type="checkbox" name="${k}" value="1" ${S[k] === '1' ? raw('checked') : ''}><span>${label}</span></label>`;
  const occ = ctx.occasions.map((o) => { const st = occasionStatus(o, ctx.today); return html`<fieldset><legend>${o.name}${st.holiday ? ` (next ${pretty(st.date)})` : ''}</legend>
<label class="check"><input type="checkbox" name="occ_${o.id}_active" value="1" ${o.active ? raw('checked') : ''}><span>Show this occasion</span></label>
${st.holiday ? html`<div class="field"><label for="occ_${o.id}_cut">Order-by cutoff: days before</label><input id="occ_${o.id}_cut" name="occ_${o.id}_cut" inputmode="numeric" value="${o.cutoff_days}"></div>
<div class="field"><label for="occ_${o.id}_dt">One-time date for this holiday (YYYY-MM-DD, optional)</label><input id="occ_${o.id}_dt" name="occ_${o.id}_dt" value="${o.date_override || ''}"></div>
<div class="field"><label for="occ_${o.id}_ob">Order-by date for that one-time date (YYYY-MM-DD, optional)</label><input id="occ_${o.id}_ob" name="occ_${o.id}_ob" value="${o.order_by_override || ''}"></div>` : ''}</fieldset>`; });
  const body = html`<h1>Settings</h1>${msg ? flash(kind === 'ok' ? 'ok' : 'error', msg) : ''}
<form method="post" action="/admin/settings">
<section class="panel"><h2>Your shop</h2>${t('store_name', 'Shop name')}${t('business_tagline', 'Tagline')}${t('business_state', 'State shown in the footer')}${t('pickup_address', 'Pickup spot', 'Where you meet customers to hand over orders. It shows on the Contact page, product pages, checkout and emails. Change it here any time.')}${t('contact_email', 'Public contact email', '', 'email')}${t('contact_phone', 'Public text or phone number', '', 'tel')}${t('owner_email', 'Your email for order alerts and the 7 AM summary', 'Not shown to customers.', 'email')}</section>
<section class="panel"><h2>Card line name</h2>${t('card_line_name', 'Name', 'Shown on every card page, email, the card back and in Terms.')}${t('card_line_short', 'Short name')}${t('card_line_domain', 'Web address printed on the card back')}</section>
<section class="panel"><h2>Prices and rush</h2>${chk('rush_open', 'Rush is open')}
${t('rush_note', 'Note shown beside rush')}
<div class="field"><label for="cp1">Card price, 1 card (dollars)</label><input id="cp1" name="cp1" inputmode="decimal" value="${money2(S.card_price_1)}"></div>
<div class="field"><label for="cp2">2 cards</label><input id="cp2" name="cp2" inputmode="decimal" value="${money2(S.card_price_2)}"></div>
<div class="field"><label for="cp3">3 cards</label><input id="cp3" name="cp3" inputmode="decimal" value="${money2(S.card_price_3)}"></div>
</section>
${numPanels(S)}
<section class="panel"><h2>Policy wording</h2><p class="small">These fill the blanks in your policy pages (see <a href="/admin/policies">Policies</a>). Prices, rush and shipping come from the sections above, so they always match.</p>${EDITABLE_TOKENS.map((tk) => t(tokenSettingKey(tk), tk.label))}</section>
<section class="panel"><h2>How people pay</h2><p>Everyone pays the full price at checkout. Quoted custom orders: you send the quote, the customer pays it in full, then work starts. There is no deposit setting.</p></section>
<section class="panel"><h2>Banner</h2>${chk('banner_enabled', 'Show the seasonal banner')}<div class="field"><label for="banner_override">Your own banner text (replaces the automatic one)</label><input id="banner_override" name="banner_override" value="${S.banner_override || ''}"></div></section>
<section class="panel"><h2>Occasions and order-by dates</h2>${occ}</section>
<div class="actions"><button class="btn" type="submit">Save settings</button></div></form>
<section class="panel"><h2>Change password</h2><form method="post" action="/admin/settings/password"><div class="field"><label for="cur">Current password</label><input id="cur" name="cur" type="password" autocomplete="current-password" required></div>${newPwFields('c')}<div class="actions"><button class="btn" type="submit">Change password</button></div><p class="help">Changing it signs every other device out.</p></form></section>`;
  const { results: log } = await env.DB.prepare('SELECT key,old_value,new_value,changed_at FROM settings_log ORDER BY id DESC LIMIT 40').all();
  const history = html`<section class="panel"><h2>Recent changes</h2>${log.length ? html`<table class="plist"><tr><th>When</th><th>Setting</th><th>Was</th><th>Now</th></tr>${log.map((r) => html`<tr><td>${r.changed_at.slice(0, 10)}</td><td>${r.key}</td><td>${r.old_value}</td><td>${r.new_value}</td></tr>`)}</table>` : html`<p class="small">Nothing changed yet.</p>`}</section>`;
  return view(ctx, 'settings', 'Settings', html`${body}${history}`, msg && kind !== 'ok' ? 400 : 200);
}
const TEXT_KEYS = ['store_name', 'business_tagline', 'business_state', 'pickup_address', 'contact_phone', 'card_line_name', 'card_line_short', 'card_line_domain', 'rush_note', 'banner_override', ...EDITABLE_TOKENS.map(tokenSettingKey)];
async function settingsPost(ctx) {
  const { env } = ctx;
  const fd = await formData(ctx.request);
  const set = [];
  for (const k of TEXT_KEYS) set.push([k, field(fd, k, 300)]);
  for (const k of ['contact_email', 'owner_email']) { const v = field(fd, k, 200); if (v && !isEmail(v)) return settingsGet(ctx, 'That email address does not look right.', 'err'); set.push([k, v]); }
  if (!set.find(([k]) => k === 'store_name')[1] || !field(fd, 'card_line_name', 100)) return settingsGet(ctx, 'The shop name and card line name can\u2019t be empty.', 'err');
  for (const k of ['rush_open', 'banner_enabled']) set.push([k, fd.get(k) === '1' ? '1' : '0']);
  for (const spec of NUM_SETTINGS) { const r = parseNumSetting(spec, fd.get('n_' + spec.key)); if (r.error) return settingsGet(ctx, r.error, 'err'); set.push([spec.key, r.value]); }
  for (const [f, k] of [['cp1', 'card_price_1'], ['cp2', 'card_price_2'], ['cp3', 'card_price_3']]) { const c = dollarsToCents(fd.get(f)); if (c === null || c < 100) return settingsGet(ctx, 'Card prices must be dollar amounts of at least $1.', 'err'); set.push([k, c]); }
  const stmts = [];
  // validate every occasion field BEFORE writing anything: all or nothing (products are edited in /admin/products)
  for (const o of ctx.occasions) {
    const hol = o.kind === 'holiday'; const cut = hol ? toInt(fd.get(`occ_${o.id}_cut`), -1) : o.cutoff_days; const ob = hol ? field(fd, `occ_${o.id}_ob`, 10) : ''; const dt = hol ? field(fd, `occ_${o.id}_dt`, 10) : '';
    if (cut < 0 || cut > 60) return settingsGet(ctx, `${o.name}: cutoff days must be 0 to 60.`, 'err');
    if (ob && !isDate(ob)) return settingsGet(ctx, `${o.name}: the order-by date must look like 2027-02-05.`, 'err');
    if (dt && !isDate(dt)) return settingsGet(ctx, `${o.name}: the date must look like 2027-02-14.`, 'err');
    stmts.push(env.DB.prepare('UPDATE occasions SET active=?, cutoff_days=?, date_override=?, order_by_override=? WHERE id=?').bind(fd.get(`occ_${o.id}_active`) === '1' ? 1 : 0, cut, dt || null, ob || null, o.id));
  }
  // every changed value is logged with its date (old and new; settings never hold passwords or keys)
  for (const [k, v] of set) if (String(ctx.S[k] ?? '') !== String(v)) stmts.push(env.DB.prepare('INSERT INTO settings_log(key,old_value,new_value,changed_at) VALUES(?,?,?,?)').bind(k, String(ctx.S[k] ?? ''), String(v), nowIso()));
  for (const [k, v] of set) stmts.push(env.DB.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').bind(k, String(v)));
  await env.DB.batch(stmts);
  return redirect('/admin/settings?saved=1');
}
async function passwordPost(ctx) {
  const fd = await formData(ctx.request);
  const r = await changePassword(ctx.env, clientIp(ctx.request), String(fd.get('cur') || ''), String(fd.get('np') || ''), String(fd.get('np2') || ''));
  if (!r.ok) return settingsGet(ctx, r.error, 'err');
  return redirect('/admin/settings?saved=1', 303, { 'set-cookie': await issueCookie(ctx.env, ctx.url.protocol === 'https:') });
}

// ---- outbox
async function outboxGet(ctx, msg = null) {
  const { results } = await ctx.env.DB.prepare('SELECT * FROM outbox ORDER BY id DESC LIMIT 100').all();
  const keyed = Boolean(ctx.env.RESEND_API_KEY && ctx.env.EMAIL_FROM);
  return view(ctx, 'outbox', 'Outbox', html`<h1>Outbox</h1>${keyed ? '' : flash('error', 'Email is not switched on (no RESEND_API_KEY). Every message below was saved here and was NOT sent.')}${msg ? flash('ok', msg) : ''}
${results.map((m) => html`<details class="panel"><summary><b>${m.subject}</b> \u00b7 to ${m.to_addr} \u00b7 ${m.status === 'sent' ? 'sent' : 'NOT SENT'} \u00b7 ${m.created_at}</summary><pre class="words">${m.body}</pre>${m.error ? html`<p class="err">${m.error}</p>` : ''}
${m.status !== 'sent' ? html`<form method="post" action="/admin/outbox/${m.id}/retry"><button class="btn" type="submit">Try sending again</button></form>` : ''}</details>`)}${results.length ? '' : html`<p>Nothing yet.</p>`}`);
}
async function outboxRetry(ctx, id) {
  const r = await trySend(ctx.env, toInt(id));
  return outboxGet(ctx, r.ok ? 'Sent.' : 'Still not sent: ' + (r.reason || 'unknown'));
}

export const adminRoutes = [
  ['GET', /^\/admin\/login$/, (ctx) => loginPage(ctx)],
  ['GET', /^\/admin\/setup$/, (ctx) => setupPage(ctx)],
  ['POST', /^\/admin\/setup$/, setupPost],
  ['GET', /^\/admin\/forgot$/, (ctx) => forgotPage(ctx)],
  ['POST', /^\/admin\/forgot$/, forgotPost],
  ['GET', /^\/admin\/reset\/([\w-]+)$/, (ctx, t) => resetPage(ctx, t)],
  ['POST', /^\/admin\/reset\/([\w-]+)$/, (ctx, t) => resetPost(ctx, t)],
  ['POST', /^\/admin\/login$/, loginPost],
  ['POST', /^\/admin\/logout$/, logout],
  ['GET', /^\/admin$/, guard(home)],
  ['GET', /^\/admin\/orders$/, guard(queue)],
  ['GET', /^\/admin\/shop$/, guard(shopHome)],
  ['GET', /^\/admin\/help$/, guard(helpGet)],
  ['GET', /^\/admin\/orders\/(\d+)$/, guard((ctx, id) => orderGet(ctx, id))],
  ['POST', /^\/admin\/orders\/(\d+)\/stage$/, guard(stagePost)],
  ['POST', /^\/admin\/orders\/(\d+)\/shipped$/, guard(shippedPost)],
  ['POST', /^\/admin\/orders\/(\d+)\/refund$/, guard(refundPost)],
  ['POST', /^\/admin\/orders\/(\d+)\/notes$/, guard(notesPost)],
  ['POST', /^\/admin\/orders\/(\d+)\/proof$/, guard(proofPost)],
  ['POST', /^\/admin\/orders\/(\d+)\/quote$/, guard(quotePost)],
  ['GET', /^\/admin\/orders\/(\d+)\/zip$/, guard(zip)],
  ['GET', /^\/admin\/file\/(\d+)$/, guard(adminFile)],
  ['GET', /^\/admin\/cards\/(\d+)\/print$/, guard(cardPrint)],
  ['POST', /^\/admin\/cards\/(\d+)\/mailed$/, guard(cardMailed)],
  ['GET', /^\/css\/print-card\.css$/, printCss],
  ['GET', /^\/admin\/settings$/, guard((ctx) => settingsGet(ctx, ctx.url.searchParams.get('saved') ? 'Saved.' : null))],
  ['POST', /^\/admin\/settings$/, guard(settingsPost)],
  ['POST', /^\/admin\/settings\/password$/, guard(passwordPost)],
  ['GET', /^\/admin\/outbox$/, guard((ctx) => outboxGet(ctx))],
  ['POST', /^\/admin\/outbox\/(\d+)\/retry$/, guard(outboxRetry)]
];
