import { html, raw, clean, redirect, formData, field, nowIso, sha256Hex, randomToken, ipHash } from '../lib/util.js';
import { page, htmlResponse, flash } from '../lib/layout.js';
import { logEvent } from '../lib/db.js';
import { prettyYear } from '../lib/dates.js';
import { sendEmail } from '../lib/email.js';
import { notifyOwner } from './common.js';

export const proofHash = (t) => sha256Hex('proof:' + String(t || ''));

// Called by the admin when Brittany sends a proof. Older open proofs become "superseded" so only the newest can be approved.
export async function createProof(env, S, order, fileIds, origin) {
  const token = randomToken(20), view = randomToken(20);
  const last = await env.DB.prepare('SELECT COALESCE(MAX(version),0) v FROM proofs WHERE order_id=?').bind(order.id).first();
  const version = last.v + 1;
  await env.DB.prepare("UPDATE proofs SET status='superseded' WHERE order_id=? AND status IN ('sent','changes_requested')").bind(order.id).run();
  const r = await env.DB.prepare("INSERT INTO proofs(order_id,version,token_hash,view_token_hash,file_ids,status,sent_at) VALUES(?,?,?,?,?,'sent',?)")
    .bind(order.id, version, await proofHash(token), await proofHash('view:' + view), JSON.stringify(fileIds), nowIso()).run();
  await env.DB.prepare("UPDATE orders SET stage=CASE WHEN stage IN ('deposit_paid','proof_sent','approved') THEN 'proof_sent' ELSE stage END, updated_at=? WHERE id=?").bind(nowIso(), order.id).run();
  await logEvent(env, { orderId: order.id, proofId: r.meta.last_row_id, event: 'proof_sent', detail: { version } });
  if (order.email) await sendEmail(env, { to: order.email, kind: 'proof', orderId: order.id, subject: `Your proof is ready to check (${order.public_id})`,
    body: `Hello ${order.customer_name || ''},\n\nYour proof is ready. Please look at every name and date, then approve it or tell us what to change:\n\n${origin}/proof/${token}\n\nNothing is made until you approve it.\n\n${S.business_name}` });
  return { id: r.meta.last_row_id, version, token, viewToken: view };
}

async function load(ctx, token, viewOnly) {
  const h = await proofHash(viewOnly ? 'view:' + token : token);
  const p = await ctx.env.DB.prepare(`SELECT * FROM proofs WHERE ${viewOnly ? 'view_token_hash' : 'token_hash'}=?`).bind(h).first();
  if (!p) return {};
  const o = await ctx.env.DB.prepare('SELECT * FROM orders WHERE id=?').bind(p.order_id).first();
  const latest = await ctx.env.DB.prepare('SELECT MAX(version) v FROM proofs WHERE order_id=?').bind(p.order_id).first();
  return { p, o, isLatest: latest.v === p.version };
}

const CHECKS = [['c_names', 'Every name is spelled correctly.'], ['c_dates', 'Every date is correct.'], ['c_photos', 'These are the photos I chose, and the layout is what I want.']];

async function proofPage(ctx, token, viewOnly = false, msg = null, kindMsg = 'error', status = 200) {
  const { p, o, isLatest } = await load(ctx, token, viewOnly);
  if (!p) return htmlResponse(page(ctx, { title: 'Proof', noindex: true, body: html`<h1>We couldn\u2019t find that proof</h1><p>Please use the link from your email. If it still doesn\u2019t work, <a href="/contact">contact us</a>.</p>` }), 404);
  const ids = JSON.parse(p.file_ids);
  const { results: files } = await ctx.env.DB.prepare(`SELECT id,content_type,filename FROM files WHERE order_id=? AND kind='proof' AND id IN (${ids.map(() => '?').join(',') || 'NULL'}) AND deleted_at IS NULL ORDER BY id`).bind(o.id, ...ids).all();
  const base = viewOnly ? `/proof/view/${token}` : `/proof/${token}`;
  if (!viewOnly) await logEvent(ctx.env, { orderId: o.id, proofId: p.id, event: 'proof_viewed', ip: await ipHash(ctx.request, ctx.env), ua: ctx.request.headers.get('user-agent') });
  const imgs = files.map((f) => f.content_type === 'application/pdf'
    ? html`<p><a class="btn" href="${base}/file/${f.id}">Open proof (PDF)</a></p>`
    : html`<a href="${base}/file/${f.id}"><img src="${base}/file/${f.id}" alt="Proof image ${f.filename}"></a>`);
  let action;
  if (p.status === 'approved') action = html`<div class="final"><p><b>Approved.</b> ${p.approved_name} approved this proof on ${new Date(p.approved_at).toUTCString()}. We are getting it ready to make.</p></div>`;
  else if (p.status === 'changes_requested') action = html`<div class="notice"><p><b>We got your changes.</b> We will email you a new proof. You wrote: \u201c${p.changes_text}\u201d</p></div>`;
  else if (p.status === 'superseded' || !isLatest) action = html`<div class="notice"><p>A newer proof has been sent. Please use the newest link in your email.</p></div>`;
  else if (viewOnly) action = html`<div class="notice"><p>This is a view-only copy. Only the person who ordered can approve.</p></div>`;
  else action = html`<form method="post" action="${base}/approve">
    <h2>Check, then approve</h2>
    <fieldset><legend>Please check each one</legend>${CHECKS.map(([k, t]) => html`<label class="check"><input type="checkbox" name="${k}" value="1" required><span>${t}</span></label>`)}</fieldset>
    <div class="field"><label for="signed">Type your full name to approve</label><input id="signed" name="signed" type="text" autocomplete="name" required><p class="help">Typing your name is your signature. We record the date and time.</p></div>
    <div class="actions"><button class="btn" type="submit">Approve this proof</button></div></form>
  <form method="post" action="${base}/changes"><h2>Need a change?</h2>
    <div class="field"><label for="changes">Tell us what to change</label><textarea id="changes" name="changes" maxlength="1500" required></textarea></div>
    <div class="actions"><button class="btn" type="submit">Send my changes</button></div></form>`;
  const body = html`<h1>Your proof</h1><p class="small">Order ${o.public_id} \u00b7 proof ${p.version}${o.need_by ? ' \u00b7 needed by ' + prettyYear(o.need_by) : ''}</p>
${msg ? flash(kindMsg, msg) : ''}
<p>${o.words ? html`You asked us to print: <b>${o.words}</b>` : ''}</p>
<div class="proofimgs">${imgs}</div>${action}`;
  return htmlResponse(page(ctx, { title: 'Your proof', noindex: true, body }), status);
}

async function approve(ctx, token) {
  const { p, o, isLatest } = await load(ctx, token, false);
  if (!p) return proofPage(ctx, token, false, null, 'error', 404);
  const fd = await formData(ctx.request);
  const signed = field(fd, 'signed', 100);
  if (p.status !== 'sent' || !isLatest) return proofPage(ctx, token, false, 'This proof can no longer be approved. A newer one may have been sent.', 'error', 409);
  if (CHECKS.some(([k]) => fd.get(k) !== '1')) return proofPage(ctx, token, false, 'Please tick every box after checking the proof.', 'error', 400);
  if (signed.length < 3) return proofPage(ctx, token, false, 'Please type your full name to approve.', 'error', 400);
  const now = nowIso();
  const up = await ctx.env.DB.prepare("UPDATE proofs SET status='approved', approved_name=?, approved_at=? WHERE id=? AND status='sent'").bind(signed, now, p.id).run();
  if (!up.meta.changes) return proofPage(ctx, token, false, 'This proof was already answered.', 'error', 409);
  await ctx.env.DB.prepare("UPDATE orders SET stage=CASE WHEN stage='proof_sent' THEN 'approved' ELSE stage END, updated_at=? WHERE id=?").bind(now, o.id).run();
  await logEvent(ctx.env, { orderId: o.id, proofId: p.id, event: 'proof_approved', name: signed, detail: { version: p.version, names_checked: true, dates_checked: true, photos_checked: true }, ip: await ipHash(ctx.request, ctx.env), ua: ctx.request.headers.get('user-agent') });
  await notifyOwner(ctx.env, ctx.S, { subject: `Proof approved: ${o.public_id}`, body: `${signed} approved proof ${p.version} for ${o.item_name}. Needed by ${o.need_by}. Open: /admin/orders/${o.id}`, kind: 'owner-alert', orderId: o.id });
  return redirect(`/proof/${token}`);
}
async function changes(ctx, token) {
  const { p, o, isLatest } = await load(ctx, token, false);
  if (!p) return proofPage(ctx, token, false, null, 'error', 404);
  const fd = await formData(ctx.request);
  const text = field(fd, 'changes', 1500);
  if (p.status !== 'sent' || !isLatest) return proofPage(ctx, token, false, 'This proof can no longer take changes. A newer one may have been sent.', 'error', 409);
  if (text.length < 3) return proofPage(ctx, token, false, 'Please tell us what to change.', 'error', 400);
  const now = nowIso();
  const up = await ctx.env.DB.prepare("UPDATE proofs SET status='changes_requested', changes_text=?, changes_at=? WHERE id=? AND status='sent'").bind(text, now, p.id).run();
  if (!up.meta.changes) return proofPage(ctx, token, false, 'This proof was already answered.', 'error', 409);
  await logEvent(ctx.env, { orderId: o.id, proofId: p.id, event: 'changes_requested', detail: { version: p.version, text }, ip: await ipHash(ctx.request, ctx.env), ua: ctx.request.headers.get('user-agent') });
  await notifyOwner(ctx.env, ctx.S, { subject: `Changes asked on ${o.public_id}`, body: `${o.customer_name} asked for changes to proof ${p.version}:\n\n${text}\n\nOpen: /admin/orders/${o.id}`, kind: 'owner-alert', orderId: o.id });
  return redirect(`/proof/${token}`);
}
async function file(ctx, token, fid, viewOnly) {
  const { p, o } = await load(ctx, token, viewOnly);
  if (!p) return new Response('Not found', { status: 404 });
  const id = Number(fid);
  if (!JSON.parse(p.file_ids).includes(id)) return new Response('Not found', { status: 404 });
  const f = await ctx.env.DB.prepare("SELECT * FROM files WHERE id=? AND order_id=? AND kind='proof' AND deleted_at IS NULL").bind(id, o.id).first();
  if (!f) return new Response('Not found', { status: 404 });
  const obj = await ctx.env.R2.get(f.r2_key);
  if (!obj) return new Response('Not found', { status: 404 });
  return new Response(obj.body, { headers: { 'content-type': f.content_type, 'cache-control': 'private, no-store' } });
}

export const proofRoutes = [
  ['GET', /^\/proof\/view\/([\w-]+)$/, (ctx, t) => proofPage(ctx, t, true)],
  ['GET', /^\/proof\/view\/([\w-]+)\/file\/(\d+)$/, (ctx, t, f) => file(ctx, t, f, true)],
  ['GET', /^\/proof\/([\w-]+)$/, (ctx, t) => proofPage(ctx, t, false)],
  ['GET', /^\/proof\/([\w-]+)\/file\/(\d+)$/, (ctx, t, f) => file(ctx, t, f, false)],
  ['POST', /^\/proof\/([\w-]+)\/approve$/, approve],
  ['POST', /^\/proof\/([\w-]+)\/changes$/, changes]
];
