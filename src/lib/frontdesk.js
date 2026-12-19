// Front desk pieces shared by the order page (routes/admin.js), the front-desk screens (routes/frontdesk.js) and the morning email (jobs.js).
// No route imports here, so nothing loops back into admin.js.
import { html, raw, nowIso } from './util.js';
import { pretty } from './dates.js';
import { smsDigits } from './invoice.js';
import { menuOrder, factsOf, fullText, smsHref } from './quicktexts.js';

export const SOURCES = { phone: 'Phone call', text: 'Text message', instagram: 'Instagram', facebook: 'Facebook', email: 'Email', in_person: 'In person', other: 'Other' };
export const sourceLabel = (s) => (s ? SOURCES[s] || 'Other' : 'Website');
export const OPEN = "kind IN ('custom','quote') AND stage NOT IN ('draft','awaiting_payment','cancelled','completed')";

// ---- quick texts panel (on the order page) ----
export function quickTexts(o, S) {
  if (!smsDigits(o.phone)) return '';
  const c = factsOf(o), list = menuOrder(o.stage), first = list[0], body = fullText(first, c, S);
  return html`<section class="panel qt" aria-labelledby="qt${o.id}"><h2 id="qt${o.id}">Text ${c.first}</h2>
${o.sms_ok === 0 ? html`<p class="small dz-warn" role="note">They did not say texting is OK. Call or email unless they do.</p>` : ''}
<form class="qtform" method="post" action="/admin/orders/${o.id}/texted" data-phone="${smsDigits(o.phone)}">
<div class="field"><label for="qtpick${o.id}">Ready-made text</label><select id="qtpick${o.id}" name="q">${list.map((q, i) => html`<option value="${q.id}" data-body="${fullText(q, c, S)}" ${i === 0 ? raw('selected') : ''}>${i < 3 ? '\u2605 ' : ''}${q.t}</option>`)}</select><p class="help">\u2605 fit this order's stage. Anything shown as __ is not on file: type it in first.</p></div>
<div class="field"><label for="qtbody${o.id}">Your text (change any word)</label><textarea id="qtbody${o.id}" name="body" rows="4" maxlength="600">${body}</textarea></div>
<p class="actions"><a class="btn" data-qt-open href="${smsHref(o.phone, body)}">Open in Messages</a> <button class="btn secondary" type="button" data-copy="qtbody${o.id}">Copy text</button></p>
<p class="small">Opens on your iPhone, or your Mac if it is linked to your iPhone, with ${o.customer_name || 'their'} number filled in. You press Send. We note "Texted" on this order.</p>
</form></section>`;
}

// ---- remind me ----
export const remindForm = (o, today) => html`<section class="panel"><h2>Remind me</h2>
<form method="post" action="/admin/orders/${o.id}/remind" class="row"><label for="rem${o.id}">Remind me on</label><input id="rem${o.id}" type="date" name="remind_on" min="${today}" value="${o.remind_on || ''}"><button class="btn small">${o.remind_on ? 'Change' : 'Set reminder'}</button></form>
<p class="small">${o.remind_on ? (o.reminded_at ? `Reminded you on ${pretty(o.remind_on)}.` : `Your morning email reminds you on ${pretty(o.remind_on)}.`) : 'Pick a day and your morning email will list this order that day.'}${o.remind_on ? ' Clear the date and press Change to stop it.' : ''}</p></section>`;

// The morning email's reminder lines: due today or earlier and not yet sent. Marked sent by the caller once the email is queued.
export async function dueReminders(env, today) {
  return (await env.DB.prepare(`SELECT id,public_id,item_name,customer_name,need_by,remind_on FROM orders WHERE remind_on IS NOT NULL AND remind_on<=? AND reminded_at IS NULL AND ${OPEN} ORDER BY remind_on, id`).bind(today).all()).results;
}
export async function markReminded(env, ids) {
  if (!ids.length) return;
  const now = nowIso();
  await env.DB.batch(ids.map((i) => env.DB.prepare('UPDATE orders SET reminded_at=? WHERE id=? AND reminded_at IS NULL').bind(now, i)));
}

