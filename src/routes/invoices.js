// /admin/invoices: every invoice sent and whether it is paid, and "New invoice" for someone who asked by phone, text or Facebook.
// The invoice itself (lines, flat shipping, Tennessee tax, payment link) is built on the order page by src/routes/admin.js with src/lib/invoice.js.
// This screen never sets a price: a new invoice is an empty order with a name and a way to reach the person.
import { html, formData, field, isEmail, nowIso, publicId, redirect, money } from '../lib/util.js';
import { flash } from '../lib/layout.js';
import { view, guard } from './admin.js';
import { smsDigits } from '../lib/invoice.js';

async function listGet(ctx) {
  const { results } = await ctx.env.DB.prepare("SELECT id,public_id,customer_name,item_name,stage,paid_at,total_cents,tax_cents FROM orders WHERE kind='quote' AND total_cents > 0 AND stage NOT IN ('draft','quote_requested','cancelled') ORDER BY id DESC LIMIT 60").all();
  const open = results.filter((o) => !o.paid_at), paid = results.filter((o) => o.paid_at);
  const row = (o) => html`<a class="qrow" href="/admin/orders/${o.id}#invoice"><span class="what"><b>${o.customer_name || 'No name'}</b> <small>${o.public_id} \u00b7 ${o.item_name || 'Invoice'}</small></span><span class="chip">${money(o.total_cents)}${o.tax_cents ? ` incl. ${money(o.tax_cents)} tax` : ''}</span></a>`;
  return view(ctx, 'invoices', 'Invoices', html`<h1>Invoices</h1>
<p><a class="btn" href="/admin/invoices/new">New invoice</a></p>
<h2>Waiting to be paid (${open.length})</h2><div class="qlist">${open.length ? open.map(row) : html`<p>Nothing is waiting to be paid.</p>`}</div>
<h2>Paid (${paid.length})</h2><div class="qlist">${paid.length ? paid.map(row) : html`<p>No paid invoices yet.</p>`}</div>`);
}

function newForm(ctx, vals = {}, msg = null) {
  return view(ctx, 'invoices', 'New invoice', html`<p><a href="/admin/invoices">\u2190 Invoices</a></p><h1>New invoice</h1>
${msg ? flash('error', msg) : ''}<p>Start with who it is for. On the next page you add the lines, check the total and send it.</p>
<form method="post" action="/admin/invoices/new">
<div class="field"><label for="nm">Customer\u2019s name</label><input id="nm" name="name" maxlength="120" required value="${vals.name || ''}"></div>
<div class="field"><label for="ph">Phone (to text the link)</label><input id="ph" name="phone" type="tel" inputmode="tel" maxlength="30" value="${vals.phone || ''}"><p class="small">Use this number only to text them about this order.</p></div>
<div class="field"><label for="em">Email (leave empty if they have none)</label><input id="em" name="email" type="email" maxlength="200" value="${vals.email || ''}"></div>
<div class="field"><label for="wh">What it is for</label><input id="wh" name="what" maxlength="120" placeholder="For example: 150 funeral programs" value="${vals.what || ''}"></div>
<div class="actions"><button class="btn" type="submit">Start the invoice</button></div></form>`, msg ? 400 : 200);
}

async function newPost(ctx) {
  const fd = await formData(ctx.request);
  const vals = { name: field(fd, 'name', 120), phone: field(fd, 'phone', 30), email: field(fd, 'email', 200).toLowerCase(), what: field(fd, 'what', 120) };
  if (!vals.name) return newForm(ctx, vals, 'Type the customer\u2019s name.');
  if (vals.email && !isEmail(vals.email)) return newForm(ctx, vals, 'That email address does not look right. Leave it empty if they have none.');
  if (vals.phone && !smsDigits(vals.phone)) return newForm(ctx, vals, 'Type the phone number with its 10 digits, like 901 555 0100, or leave it empty.');
  if (!vals.email && !vals.phone) return newForm(ctx, vals, 'Add a phone number or an email, so there is a way to send the link.');
  const now = nowIso();
  const r = await ctx.env.DB.prepare("INSERT INTO orders(public_id,kind,stage,customer_name,email,phone,item_name,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)")
    .bind(publicId(), 'quote', 'quote_requested', vals.name, vals.email || null, vals.phone || null, vals.what || null, now, now).run();
  return redirect(`/admin/orders/${r.meta.last_row_id}#invoice`);
}

export const invoiceRoutes = [
  ['GET', /^\/admin\/invoices$/, guard(listGet)],
  ['GET', /^\/admin\/invoices\/new$/, guard((ctx) => newForm(ctx))],
  ['POST', /^\/admin\/invoices\/new$/, guard(newPost)]
];
