import { html, raw, redirect, formData, field, isEmail, clientIp } from '../lib/util.js';
import { hit } from '../lib/db.js';
import { sendEmail } from '../lib/email.js';
import { page, htmlResponse } from '../lib/layout.js';
import { pickupLine } from '../lib/delivery.js';

import { POLICY_PAGES, getPolicy, renderPolicy } from '../lib/policies.js';

// The six policy pages come from D1 (edited in /admin/policies); tokens fill from Settings at render.
const policyPage = (slug, current) => async (ctx) => {
  const row = await getPolicy(ctx.env, slug);
  if (!row) return htmlResponse(page(ctx, { title: 'Not found', noindex: true, body: html`<h1>Page not found</h1>` }), 404);
  const r = renderPolicy(ctx.S, row);
  return htmlResponse(page(ctx, { title: r.title, current, desc: r.title, canonical: `/${slug}`, body: html`<article class="prose policy"><h1>${r.title}</h1>${raw(r.htmlText)}</article>` }));
};

function contactBody(ctx, { msg = '', sent = false, v = {} } = {}) {
  const { S } = ctx;
  const mail = S.contact_email || '';
  return html`<h1>Contact</h1>
<p>${S.store_name} is a made-to-order shop${S.business_state ? ' in ' + S.business_state : ''}. There is no storefront: we work by text and email, and we meet you to hand over your order.</p>
${sent ? html`<div class="notice ok"><p>Thank you. We got your message and we will reply${S.tok_reply_hours ? ' within ' + S.tok_reply_hours + ' hours' : ' soon'}. A copy is on its way to your email.</p></div>` : ''}
${msg ? html`<div class="notice error"><p>${msg}</p></div>` : ''}
<div class="kv">
${mail ? html`<p>Email: <a href="mailto:${mail}">${mail}</a></p>` : ''}
${S.contact_phone ? html`<p>Text: ${S.contact_phone}</p>` : ''}
</div>
<h2>Pickup</h2>
<p>${pickupLine(S)}</p>
<form method="post" action="/contact" class="contactform">
  <div class="field"><label for="c_name">Your name</label><input id="c_name" name="name" type="text" maxlength="120" required value="${v.name || ''}"></div>
  <div class="field"><label for="c_email">Your email (our reply goes here)</label><input id="c_email" name="email" type="email" maxlength="200" required value="${v.email || ''}"></div>
  <div class="field"><label for="c_msg">Your message (include your order number if you have one)</label><textarea id="c_msg" name="message" maxlength="2000" required>${v.message || ''}</textarea></div>
  <div style="position:absolute;left:-9999px" aria-hidden="true"><label>Leave this empty<input name="website" tabindex="-1" autocomplete="off"></label></div>
  <div class="actions"><button class="btn" type="submit">Send message</button></div>
</form>`;
}
function contact(ctx) {
  return htmlResponse(page(ctx, { title: 'Contact', current: 'contact', desc: `Contact ${ctx.S.store_name}: send a message about an order, a custom request or pickup.`, canonical: '/contact', body: contactBody(ctx) }));
}
async function contactPost(ctx) {
  const { env, S } = ctx;
  const fd = await formData(ctx.request);
  const v = { name: field(fd, 'name', 120), email: field(fd, 'email', 200), message: field(fd, 'message', 2000) };
  const again = (msg, status = 400) => htmlResponse(page(ctx, { title: 'Contact', current: 'contact', body: contactBody(ctx, { msg, v }) }), status);
  if (fd.get('website')) return htmlResponse(page(ctx, { title: 'Contact', current: 'contact', body: contactBody(ctx, { sent: true }) })); // a bot filled the hidden field: pretend, store nothing
  const rl = await hit(env, 'contact:' + clientIp(ctx.request), 5, 3600);
  if (!rl.allowed) return again('Too many messages from here. Please wait a little and try again.', 429);
  if (v.name.length < 2) return again('Please tell us your name.');
  if (!isEmail(v.email)) return again('Please check your email address. Our reply goes there.');
  if (v.message.length < 5) return again('Please write your message.');
  await sendEmail(env, { to: S.owner_email || '(owner email not set)', subject: `Website message from ${v.name}`, kind: 'owner-alert', body: `${v.name} <${v.email}> wrote:\n\n${v.message}` });
  await sendEmail(env, { to: v.email, subject: `We got your message (${S.store_name})`, kind: 'ack', body: `Hello ${v.name},\n\nWe got your message and will reply${S.tok_reply_hours ? ' within ' + S.tok_reply_hours + ' hours' : ' soon'}.\n\nYour message:\n${v.message}\n\n${S.store_name}` });
  return htmlResponse(page(ctx, { title: 'Contact', current: 'contact', body: contactBody(ctx, { sent: true }) }));
}

export const legalRoutes = [
  ...POLICY_PAGES.map((p) => ['GET', new RegExp(`^${p.path}$`), policyPage(p.slug, p.slug)]),
  ['GET', /^\/refunds$/, () => redirect('/returns', 301)],
  ['GET', /^\/contact$/, contact],
  ['POST', /^\/contact$/, contactPost]
];
