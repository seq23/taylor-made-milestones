// /admin/ask: Allona, Brittny's helper. Works with no JavaScript: each question is a normal form post; the tool loop
// runs on the server (src/lib/allona.js). Suggested site changes show as cards with Apply / Discard, and Undo after.
import { html, raw, esc, redirect, formData, field, toInt, money, randomToken } from '../lib/util.js';
import { flash } from '../lib/layout.js';
import { setSetting } from '../lib/db.js';
import { view, guard } from './admin.js';
import { ask, decide, loadConvo, spentMicros, stagePhoto } from '../lib/allona.js';
import { changeCard } from './pagetext.js';

const STARTERS = [
  'How did sales go this month?',
  'What are my best sellers?',
  'Help me reply to a customer whose order is running late.',
  'Give me 3 Facebook post ideas for this week.',
  'Write a Google Flow prompt for a video of my memorial TV tray.',
  'What should I charge for a custom tumbler with a photo?',
  'How do I refund someone?'
];

async function currentConvo(env, S) {
  if (S.ask_convo) return S.ask_convo;
  const c = randomToken(9); await setSetting(env, 'ask_convo', c); return c;
}

// Model text -> safe HTML: escaped first, then **bold**, paragraphs and line breaks. No links, no raw HTML.
export function toHtml(text) {
  return String(text || '').trim().split(/\n{2,}/).map((p) => `<p>${esc(p).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\n/g, '<br>')}</p>`).join('');
}

function card(ch) {
  if (ch.kind === 'text' || ch.kind === 'photo' || ch.kind === 'homepick') return changeCard(ch, '/admin/ask/changes');
  const st = ch.status;
  const act = (a, label, cls = 'btn small') => html`<form method="post" action="/admin/ask/changes/${ch.id}/${a}"><button class="${cls}">${label}</button></form>`;
  const status = { pending: '', applied: 'Applied.', discarded: 'Discarded. Nothing changed.', undone: 'Undone.', stale: 'Not applied: it was changed since.' }[st] || '';
  return html`<div class="al-card ${st === 'applied' ? 'applied' : st === 'pending' ? '' : 'done'}"><b>Suggested change: ${ch.label}</b>
${ch.reason ? html`<p class="why">Why: ${ch.reason}</p>` : ''}
${st === 'pending' ? html`${act('apply', 'Apply')}${act('discard', 'Discard', 'btn small ghost')}` : st === 'applied' ? html`<span>${status}</span> ${act('undo', 'Undo', 'btn small ghost')}` : html`<span>${status}</span>`}</div>`;
}

async function page(ctx, msg = null, kind = 'ok') {
  const { env, S } = ctx;
  const convo = await currentConvo(env, S);
  const rows = await loadConvo(env, convo);
  const changes = (await env.DB.prepare('SELECT * FROM ask_changes WHERE convo=? ORDER BY id').bind(convo).all()).results;
  const name = S.helper_name || 'Allona';
  const spent = await spentMicros(env), cap = Number(S.ask_cap_cents || 0) * 10000;
  const shown = [];
  for (const r of rows) {
    const texts = r.content.filter((b) => b.type === 'text' && b.text?.trim()).map((b) => b.text);
    if (r.role === 'user' && texts.length) shown.push(html`<div class="al-msg you"><span class="al-who">You</span>${raw(toHtml(texts.join('\n\n')))}</div>`);
    if (r.role === 'assistant' && texts.length) shown.push(html`<div class="al-msg her"><span class="al-who">${name}</span>${raw(toHtml(texts.join('\n\n')))}</div>`);
    if (r.role === 'note' && texts.length) shown.push(html`<div class="al-msg note" role="status"><span class="al-who">${name}</span>${raw(toHtml(texts.join('\n\n')))}</div>`);
  }
  const noKey = !env.ANTHROPIC_API_KEY;
  const body = html`<link rel="stylesheet" href="/css/allona.css"><link rel="stylesheet" href="/css/pagetext.css">
<div class="al-head"><img src="${S.helper_avatar || '/img/allona.jpg'}" alt="" width="72" height="72"><div><h1>Ask ${name}</h1><p>Your helper for money, customers, marketing and running the shop. She can suggest small site changes; you press Apply.</p></div></div>
${msg ? flash(kind === 'ok' ? 'ok' : 'error', msg) : ''}
${noKey ? flash('error', html`${name} needs your Claude key before she can answer. It is added once in Cloudflare as the secret ANTHROPIC_API_KEY (see the handbook, Accounts).`) : ''}
<p class="al-spend">This month: ${money(spent / 10000)} of your ${money(cap / 10000)} limit. Change the limit in <a href="/admin/settings">Settings</a>.</p>
<div class="al-chat" aria-live="polite">${shown.length ? shown : html`<p>Ask anything about the business. Try one of these:</p>`}${changes.map(card)}</div>
${shown.length ? '' : html`<form method="post" action="/admin/ask" class="al-chips">${STARTERS.map((s) => html`<button name="q" value="${s}">${s}</button>`)}</form>`}
<form method="post" action="/admin/ask" class="al-ask" enctype="multipart/form-data">
  <div class="field"><label for="q">Your question</label><textarea id="q" name="q" maxlength="4000" required placeholder="Ask ${name} anything about the shop"></textarea>
  <div class="field"><label for="ph">Attach a photo (optional)</label><input id="ph" name="photo" type="file" accept="image/png,image/jpeg,image/webp,image/heic,image/heif"><p class="help">To put a photo on a home page tile, attach it and say which tile. She suggests it; nothing changes until you press Apply. JPG, PNG or WebP, up to 5 MB.</p></div>
  <p class="help">She can take up to a minute on money questions. She never sends emails, refunds or charges anyone.</p></div>
  <div class="al-row"><button class="btn" type="submit">Ask ${name}</button></div>
</form>
<form method="post" action="/admin/ask/new" class="al-row"><button class="btn small ghost">Start a new conversation</button></form>`;
  return view(ctx, 'ask', 'Ask ' + name, body);
}

async function askPost(ctx) {
  const { env, S } = ctx;
  const fd = await formData(ctx.request);
  let q = field(fd, 'q', 3900);
  if (!q) return redirect('/admin/ask');
  const convo = await currentConvo(env, S);
  if (!env.ANTHROPIC_API_KEY) return page(ctx, `${S.helper_name || 'Allona'} needs your Claude key first.`, 'err');
  const up = await stagePhoto(env, convo, fd.get('photo'));
  if (up.error) return page(ctx, up.error, 'err');
  if (up.id) q += `\n\n[photo attached: #${up.id}]`;
  await ask(env, S, convo, q, ctx.today, up.id || 0);
  return redirect('/admin/ask#q');
}
async function newPost(ctx) { await setSetting(ctx.env, 'ask_convo', randomToken(9)); return redirect('/admin/ask'); }
async function changePost(ctx, id, action) {
  const r = await decide(ctx.env, ctx.S, toInt(id), action);
  return page(ctx, r.ok || r.error, r.ok ? 'ok' : 'err');
}

export const allonaRoutes = [
  ['GET', /^\/admin\/ask$/, guard(page)],
  ['POST', /^\/admin\/ask$/, guard(askPost)],
  ['POST', /^\/admin\/ask\/new$/, guard(newPost)],
  ['POST', /^\/admin\/ask\/changes\/(\d+)\/(apply|discard|undo)$/, guard(changePost)]
];
