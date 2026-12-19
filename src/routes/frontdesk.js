// Front desk (9b, 19 Dec 2026): what Brittny needs for requests that do not come through the website.
//   + New request: a request taken by phone, text, Instagram, Facebook, email or in person, entered in one form; it becomes an order (a quote
//     request) on the Orders list like any other, with where it came from.
//   Calendar: every open order on the day it is needed by, a month at a time.
//   Remind me: a day per order; her morning email lists it that day, once.
//   Quick texts: on every order with a phone number, a ready-made text filled in from the order, opened in Messages on her own phone with the
//     number already in (her words: "the customer number is preloaded and she can text them and it connects to her phone"). The site sends no text.
import { html, raw, redirect, formData, field, toInt, nowIso, isEmail, clean } from '../lib/util.js';
import { flash } from '../lib/layout.js';
import { diffDays, pretty, isDate } from '../lib/dates.js';
import { logEvent } from '../lib/db.js';
import { smsDigits } from '../lib/invoice.js';
import { view, guard } from './admin.js';
import { newDraft, stageLabel } from './common.js';
import { QUICK_BY_ID } from '../lib/quicktexts.js';
import { SOURCES, OPEN } from '../lib/frontdesk.js';


async function textedPost(ctx, id) {
  const o = await ctx.env.DB.prepare("SELECT id FROM orders WHERE id=? AND kind IN ('custom','quote')").bind(toInt(id)).first();
  if (!o) return new Response('Not found', { status: 404 });
  const fd = await formData(ctx.request);
  const q = QUICK_BY_ID[String(fd.get('q') || '')];
  await logEvent(ctx.env, { orderId: o.id, event: 'texted', name: q ? q.t : 'Own words' });
  return new Response(null, { status: 204 });
}

async function remindPost(ctx, id) {
  const { env, today } = ctx;
  const o = await env.DB.prepare("SELECT id FROM orders WHERE id=? AND kind IN ('custom','quote')").bind(toInt(id)).first();
  if (!o) return new Response('Not found', { status: 404 });
  const d = String((await formData(ctx.request)).get('remind_on') || '');
  if (d && (!isDate(d) || d < today)) return redirect(`/admin/orders/${o.id}?m=remind-bad`);
  await env.DB.prepare('UPDATE orders SET remind_on=?, reminded_at=NULL, updated_at=? WHERE id=?').bind(d || null, nowIso(), o.id).run();
  return redirect(`/admin/orders/${o.id}?m=${d ? 'remind-set' : 'remind-off'}`);
}

// ---- + New request ----
function newForm(ctx, v = {}, msg = null, status = 200) {
  const opt = (k, l) => html`<option value="${k}" ${v.source === k ? raw('selected') : ''}>${l}</option>`;
  const body = html`<p><a href="/admin/orders">\u2190 Orders</a></p><h1>New request</h1>${msg ? flash('error', msg) : ''}
<p class="help">For a request that came by phone, text, social media or in person. It goes on your Orders list like a website request.</p>
<form method="post" action="/admin/requests/new" class="card">
<div class="field"><label for="source">Where it came from</label><select id="source" name="source" required><option value="">Choose one</option>${Object.entries(SOURCES).map(([k, l]) => opt(k, l))}</select></div>
<div class="field"><label for="name">Their name</label><input id="name" name="name" maxlength="80" value="${v.name || ''}" required autocomplete="off"></div>
<div class="field"><label for="phone">Phone</label><input id="phone" name="phone" type="tel" inputmode="tel" maxlength="20" value="${v.phone || ''}" autocomplete="off"></div>
<label class="check"><input type="checkbox" name="sms_ok" value="1" ${v.sms_ok ? raw('checked') : ''}><span>They said it is OK to text them</span></label>
<div class="field"><label for="email">Email</label><input id="email" name="email" type="email" maxlength="120" value="${v.email || ''}" autocomplete="off"><p class="help">A phone number or an email, at least one.</p></div>
<div class="field"><label for="what">What they want</label><input id="what" name="what" maxlength="120" value="${v.what || ''}" required placeholder="12 tote bags for a family reunion"></div>
<div class="field"><label for="need_by">Need it by</label><input id="need_by" name="need_by" type="date" min="${ctx.today}" value="${v.need_by || ''}"></div>
<div class="field"><label for="notes">Notes (words, colours, sizes, anything they said)</label><textarea id="notes" name="notes" rows="4" maxlength="1500">${v.notes || ''}</textarea></div>
<div class="field"><label for="remind_on">Remind me on (optional)</label><input id="remind_on" name="remind_on" type="date" min="${ctx.today}" value="${v.remind_on || ''}"><p class="help">Your morning email lists it that day.</p></div>
<p><button class="btn">Add request</button></p></form>`;
  return view(ctx, 'queue', 'New request', body, status);
}

async function newPost(ctx) {
  const { env, today } = ctx;
  const fd = await formData(ctx.request);
  const v = { source: String(fd.get('source') || ''), name: field(fd, 'name', 80), phone: field(fd, 'phone', 20), email: field(fd, 'email', 120),
    what: field(fd, 'what', 120), need_by: String(fd.get('need_by') || ''), notes: clean(fd.get('notes'), 1500), remind_on: String(fd.get('remind_on') || ''), sms_ok: fd.get('sms_ok') === '1' };
  const bad = (m) => newForm(ctx, v, m, 400);
  if (!SOURCES[v.source]) return bad('Choose where the request came from.');
  if (v.name.length < 2) return bad('Type their name.');
  if (!v.phone && !v.email) return bad('Add a phone number or an email, so you can reach them.');
  if (v.phone && !smsDigits(v.phone)) return bad('Type the phone number with its 10 digits, like 901 555 0100.');
  if (v.email && !isEmail(v.email)) return bad('Check the email address.');
  if (v.what.length < 3) return bad('Say what they want, in a few words.');
  if (v.need_by && (!isDate(v.need_by) || v.need_by < today)) return bad('The need-by date must be today or later.');
  if (v.remind_on && (!isDate(v.remind_on) || v.remind_on < today)) return bad('The reminder date must be today or later.');
  const d = await newDraft(env, { kind: 'quote', itemName: v.what });
  await env.DB.prepare("UPDATE orders SET kind='quote', stage='quote_requested', customer_name=?, phone=?, email=?, item_name=?, need_by=?, notes=?, source=?, sms_ok=?, remind_on=?, custom_json=?, updated_at=? WHERE id=?")
    .bind(v.name, v.phone || null, v.email || null, v.what, v.need_by || null, v.notes || null, v.source, v.phone ? (v.sms_ok ? 1 : 0) : null, v.remind_on || null, JSON.stringify({ item: v.what, entered_by: 'owner', source: v.source }), nowIso(), d.id).run();
  await logEvent(env, { orderId: d.id, event: 'entered', name: `Entered by you: ${SOURCES[v.source]}` });
  return redirect(`/admin/orders/${d.id}?m=entered`);
}

// ---- calendar ----
const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
async function calendar(ctx) {
  const { env, today } = ctx;
  const m = /^(\d{4})-(\d{2})$/.exec(ctx.url.searchParams.get('m') || '') || /^(\d{4})-(\d{2})/.exec(today);
  let y = +m[1], mo = +m[2]; if (mo < 1 || mo > 12) { y = +today.slice(0, 4); mo = +today.slice(5, 7); }
  const key = (yy, mm) => `${yy}-${String(mm).padStart(2, '0')}`;
  const cur = key(y, mo), prev = mo === 1 ? key(y - 1, 12) : key(y, mo - 1), next = mo === 12 ? key(y + 1, 1) : key(y, mo + 1);
  const rows = (await env.DB.prepare(`SELECT id,public_id,item_name,customer_name,need_by,remind_on,stage,rush FROM orders WHERE ${OPEN} AND (substr(need_by,1,7)=? OR substr(remind_on,1,7)=?)`).bind(cur, cur).all()).results;
  const noDate = (await env.DB.prepare(`SELECT COUNT(*) n FROM orders WHERE ${OPEN} AND need_by IS NULL`).first()).n;
  const days = new Date(Date.UTC(y, mo, 0)).getUTCDate(), lead = new Date(Date.UTC(y, mo - 1, 1)).getUTCDay();
  const cell = (d) => {
    const iso = `${cur}-${String(d).padStart(2, '0')}`;
    const due = rows.filter((o) => o.need_by === iso), rem = rows.filter((o) => o.remind_on === iso);
    const left = diffDays(iso, today);
    return html`<li class="cal-day ${iso === today ? 'today' : ''} ${left < 0 ? 'past' : ''}"><span class="cal-n">${d}</span>${due.map((o) => html`<a class="cal-o ${o.rush ? 'rush' : ''}" href="/admin/orders/${o.id}">${o.item_name || 'Order'}${o.customer_name ? ' \u00b7 ' + o.customer_name.split(' ')[0] : ''}<small>${stageLabel[o.stage] || o.stage}</small></a>`)}${rem.map((o) => html`<a class="cal-r" href="/admin/orders/${o.id}">Remind: ${o.item_name || 'Order'}</a>`)}</li>`;
  };
  const body = html`<p><a href="/admin/orders">\u2190 Orders</a></p><h1>Calendar: ${MONTH[mo - 1]} ${y}</h1>
<p class="actions"><a class="btn small ghost" href="/admin/calendar?m=${prev}">\u2190 ${MONTH[(mo + 10) % 12]}</a> <a class="btn small ghost" href="/admin/calendar">This month</a> <a class="btn small ghost" href="/admin/calendar?m=${next}">${MONTH[mo % 12]} \u2192</a> <a class="btn small" href="/admin/requests/new">+ New request</a></p>
<p class="small">Each open order sits on the day it is needed by. Reminders you set show as Remind.${noDate ? ` ${noDate} open order${noDate === 1 ? ' has' : 's have'} no need-by date and ${noDate === 1 ? 'is' : 'are'} only on the Orders list.` : ''}</p>
<ol class="cal" aria-label="${MONTH[mo - 1]} ${y}">${Array.from({ length: lead }, () => html`<li class="cal-day blank" aria-hidden="true"></li>`)}${Array.from({ length: days }, (_, i) => cell(i + 1))}</ol>
${rows.length ? '' : html`<p>Nothing is due this month.</p>`}`;
  return view(ctx, 'queue', 'Calendar', body);
}

export const frontdeskRoutes = [
  ['GET', /^\/admin\/requests\/new$/, guard((ctx) => newForm(ctx))],
  ['POST', /^\/admin\/requests\/new$/, guard(newPost)],
  ['GET', /^\/admin\/calendar$/, guard(calendar)],
  ['POST', /^\/admin\/orders\/(\d+)\/texted$/, guard(textedPost)],
  ['POST', /^\/admin\/orders\/(\d+)\/remind$/, guard(remindPost)],
];
