// Heavenly Hello cards -> Cardly: the Cards page, its buttons, the previews and the Cardly webhook.
import { html, redirect, toInt, nowIso } from '../lib/util.js';
import { hit, setSetting } from '../lib/db.js';
import { guard, view } from './admin.js';
import { getBalance } from '../lib/cardly.js';
import { adminAct, queueNow, syncPlaced, pagesFor, LOW_BALANCE, TOPUP_URL } from '../lib/cardprint.js';

const LABEL = {
  waiting: ['Waiting to print', ''], needs_art_ok: ['Check the art', 'alert'], no_credit: ['Held: add Cardly credit', 'alert'], held: ['Held', 'alert'], placing: ['Sending', ''],
  placed: ['Ordered at Cardly', 'ok'], printed: ['Printing at Cardly', 'ok'], mailed: ['Mailed', 'ok'], failed: ['Needs you', 'alert'], hand_mailed: ['Mailed by hand', 'ok'], cancelled: ['Cancelled by the customer', '']
};
const safeUrl = (u) => (typeof u === 'string' && u.startsWith('https://') ? u : null);
const when = (iso) => (iso ? String(iso).slice(0, 16).replace('T', ' ') + ' UTC' : '');

const act = (c, name, label, cls = 'btn') => html`<form method="post" action="/admin/cards/${c.id}/cardly/${name}"><button class="${cls}" type="submit">${label}</button></form>`;

async function cardsGet(ctx) {
  const { env, S } = ctx;
  const { results } = await env.DB.prepare(`SELECT c.*, o.public_id, k.status AS ps, k.reason, k.preview_card_url, k.preview_envelope_url, k.dispatch_date, k.arrive_min, k.arrive_max, k.next_at, k.cardly_order_id
    FROM cards c JOIN orders o ON o.id=c.order_id LEFT JOIN card_prints k ON k.card_id=c.id WHERE c.status IN ('paid','printed','mailed','cancelled')
    ORDER BY CASE c.status WHEN 'mailed' THEN 1 ELSE 0 END, c.id DESC LIMIT 200`).all();
  let bal = null;
  if (env.CARDLY_API_KEY) { try { const b = await getBalance(env); bal = Number.isFinite(b) ? b : null; } catch { bal = null; } }
  const on = S.cardly_auto_send === '1';
  const balLine = !env.CARDLY_API_KEY ? html`<p class="notice">Cardly is not connected on this site yet.</p>`
    : bal === null ? html`<p class="notice err">Cardly balance: unknown right now (Cardly did not answer). <a href="${TOPUP_URL}">Top up</a></p>`
    : html`<p class="notice ${bal > LOW_BALANCE ? 'ok' : 'err'}">Cardly balance: <b>${bal}</b> credit${bal === 1 ? '' : 's'}. ${bal > LOW_BALANCE ? '' : html`Low. `}<a href="${TOPUP_URL}">Top up</a> (auto top-up is off).</p>`;
  const switchBox = html`<section class="panel"><h2>Automatic printing</h2><p>Automatic printing is <b>${on ? 'ON' : 'OFF'}</b>. When it is on, each paid card is printed and mailed by Cardly about ${S.tok_card_cancel_minutes || 60} minutes after payment (the buyer's cancel window). Cards paid before it was switched on are not sent by themselves: use "Send to Cardly" on a card, or mail it by hand.</p>
<form method="post" action="/admin/cards/auto"><input type="hidden" name="on" value="${on ? '0' : '1'}"><button class="btn" type="submit">${on ? 'Turn automatic printing off' : 'Turn automatic printing on'}</button></form></section>`;
  const row = (c) => {
    const [lab, cls] = c.ps ? LABEL[c.ps] || [c.ps, ''] : c.status === 'mailed' ? ['Mailed', 'ok'] : ['Not sent to Cardly', ''];
    const inCardly = ['placed', 'printed', 'mailed'].includes(c.ps);
    const btns = c.text_deleted_at ? html`<small>words deleted</small>` : html`
${['held', 'failed', 'no_credit', 'needs_art_ok'].includes(c.ps) ? act(c, 'retry', 'Retry') : ''}
${c.ps === 'needs_art_ok' ? act(c, 'artok', 'Art looks right') : ''}
${(!c.ps && c.status === 'paid') || c.ps === 'waiting' ? act(c, 'send', c.ps ? 'Send now' : 'Send to Cardly') : ''}
${['waiting', 'needs_art_ok', 'no_credit', 'failed'].includes(c.ps) ? act(c, 'hold', 'Hold', 'btn ghost') : ''}
${!inCardly && !['mailed', 'cancelled'].includes(c.status) ? act(c, 'hand', 'Mark hand-mailed', 'btn ghost') : ''}`;
    const pv = [safeUrl(c.preview_card_url) && html`<a href="${c.preview_card_url}" target="_blank" rel="noopener">Cardly card preview</a>`, safeUrl(c.preview_envelope_url) && html`<a href="${c.preview_envelope_url}" target="_blank" rel="noopener">envelope</a>`].filter(Boolean);
    return html`<div class="qrow"><span class="what"><b>${c.occasion_name}</b> for ${c.recipient || 'someone'} <small>${c.public_id} \u00b7 card ${c.position}</small>
${c.reason ? html`<small class="err">${c.reason}</small>` : ''}${c.ps === 'waiting' && c.next_at ? html`<small>Prints after ${when(c.next_at)}</small>` : ''}${c.arrive_min ? html`<small>Arrives about ${c.arrive_min}${c.arrive_max && c.arrive_max !== c.arrive_min ? ' to ' + c.arrive_max : ''}${c.dispatch_date ? ', sent ' + c.dispatch_date : ''}</small>` : ''}</span>
<span class="chip ${cls}">${lab}</span>
${c.text_deleted_at ? '' : html`<span class="links"><a href="/admin/cards/${c.id}/print" target="_blank">Print page</a> ${['front', 'inside_left', 'inside_right', 'back'].map((p) => html`<a href="/admin/cards/${c.id}/pages/${p}.png" target="_blank">${p.replace('_', ' ')}</a> `)}${pv}</span>`}
${btns}</div>`;
  };
  return view(ctx, 'cards', 'Cards', html`<h1>Cards to print and mail</h1>${balLine}${switchBox}<p class="small">Printing uses the words the buyer approved at payment, not later edits. Mailed cards have their words and photo deleted after ${S.keep_card_days} days.</p>${results.length ? results.map(row) : html`<p>No paid cards yet.</p>`}`);
}

async function autoPost(ctx) {
  const f = await ctx.request.formData(), on = f.get('on') === '1';
  if (on && ctx.S.cardly_auto_send !== '1') await setSetting(ctx.env, 'cardly_auto_from', new Date(Date.now() - (Number(ctx.S.tok_card_cancel_minutes) || 60) * 60000).toISOString());
  await setSetting(ctx.env, 'cardly_auto_send', on ? '1' : '0');
  return redirect('/admin/cards');
}

async function cardAct(ctx, cardId, name) {
  const id = toInt(cardId);
  let k = await ctx.env.DB.prepare('SELECT id FROM card_prints WHERE card_id=?').bind(id).first();
  if (name === 'send' && !k) { await queueNow(ctx.env, id); k = await ctx.env.DB.prepare('SELECT id FROM card_prints WHERE card_id=?').bind(id).first(); }
  if (name === 'hand' && !k) { // no print row: the old hand path (cardMailed) already handles a card Cardly never saw
    return redirect(`/admin/cards/${id}/mailed`, 307);
  }
  if (k) await adminAct(ctx.env, ctx.S, k.id, name);
  if (name === 'hand' && k) {
    const r = await ctx.env.DB.prepare("SELECT status FROM card_prints WHERE id=?").bind(k.id).first();
    if (r && r.status === 'hand_mailed') await ctx.env.DB.prepare("UPDATE cards SET status='mailed', mailed_at=? WHERE id=? AND status IN ('paid','printed')").bind(nowIso(), id).run();
  }
  return redirect('/admin/cards');
}

// What will be printed, page by page, from the approved snapshot: exactly the images sent to Cardly.
async function pagePng(ctx, cardId, page) {
  const c = await ctx.env.DB.prepare("SELECT c.*, o.public_id FROM cards c JOIN orders o ON o.id=c.order_id WHERE c.id=? AND c.approved_turns_json IS NOT NULL AND c.text_deleted_at IS NULL").bind(toInt(cardId)).first();
  if (!c) return new Response('Not found', { status: 404 });
  try {
    const pages = await pagesFor(ctx.env, ctx.S, c);
    return new Response(pages[page], { headers: { 'content-type': 'image/png', 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex' } });
  } catch (e) { return new Response('This card cannot be drawn: ' + String(e.message || e).slice(0, 200), { status: 422, headers: { 'cache-control': 'no-store' } }); }
}

// Cardly's webhook is only a nudge: its body is never read or believed; we ask Cardly where our orders are.
async function webhook(ctx) {
  const ok = new Response('{"ok":true}', { headers: { 'content-type': 'application/json' } });
  try {
    if (!ctx.env.CARDLY_API_KEY) return ok;
    if (!(await hit(ctx.env, 'cardly-webhook', 30, 60)).allowed) return ok;
    await syncPlaced(ctx.env, ctx.S);
  } catch { /* the 10-minute cron syncs anyway */ }
  return ok;
}

export const cardlyRoutes = [
  ['GET', /^\/admin\/cards$/, guard(cardsGet)],
  ['POST', /^\/admin\/cards\/auto$/, guard(autoPost)],
  ['POST', /^\/admin\/cards\/(\d+)\/cardly\/(hold|retry|artok|send|hand)$/, guard(cardAct)],
  ['GET', /^\/admin\/cards\/(\d+)\/pages\/(front|inside_left|inside_right|back)\.png$/, guard(pagePng)],
  ['POST', /^\/webhooks\/cardly$/, webhook]
];
