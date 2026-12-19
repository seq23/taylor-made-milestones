// /admin/text: Brittny changes a few lines of page text (and reviews home page photo changes). Nothing here goes live by itself:
// typing a line makes a SUGGESTION (a row in ask_changes, the same list Allona's suggestions use); it shows what the page says now
// and what it would say, and only Apply puts it on the site. Undo puts the exact old value back. The same cards show on /admin/ask.
// Docs: Cloudflare D1 https://developers.cloudflare.com/d1/worker-api/ · R2 https://developers.cloudflare.com/r2/api/workers/workers-api-reference/
import { html, raw, redirect, formData, field, toInt } from '../lib/util.js';
import { flash } from '../lib/layout.js';
import { view, guard } from './admin.js';
import { SITE_TEXT, TEXT_BY_KEY, loadSiteText } from '../lib/sitetext.js';
import { decide, runTool } from '../lib/allona.js';
import { HOME_SPOTS } from '../lib/catalog-layout.js';

const FOOTER_KEY = 'business_tagline'; // the footer line is a Setting; it goes through the same suggest, Apply, Undo cards (and Apply writes a settings_log row)
const jparse = (s) => { try { const v = JSON.parse(s); return v && typeof v === 'object' ? v : {}; } catch { return {}; } };
const SAFE_R2 = /^product\/[A-Za-z0-9_.-]+$/;
const STATUS = { pending: '', applied: 'On the site now.', discarded: 'Discarded. Nothing changed.', undone: 'Undone. The old one is back.', stale: 'Not applied: it was changed since. Suggest it again.', applying: 'Working on it.', undoing: 'Working on it.' };

// The before and after of one suggestion. Text is escaped by html``; photos are shown through admin-only image routes.
export function changeDetail(ch) {
  if (ch.kind === 'text') {
    const t = TEXT_BY_KEY[ch.target];
    const show = (v) => (v === '' || v == null ? (t && t.def ? t.def : '(nothing: this block is hidden)') : v);
    return html`<div class="pt-pair"><div class="pt-side"><span class="pt-tag">Now</span><p>${show(ch.old_value)}</p></div><div class="pt-side after"><span class="pt-tag">After</span><p>${show(ch.new_value)}</p></div></div>`;
  }
  if (ch.kind === 'setting') {
    const show = (v) => (v === '' || v == null ? '(empty)' : v);
    return html`<div class="pt-pair"><div class="pt-side"><span class="pt-tag">Now</span><p>${show(ch.old_value)}</p></div><div class="pt-side after"><span class="pt-tag">After</span><p>${show(ch.new_value)}</p></div></div>`;
  }
  if (ch.kind === 'homepick') {
    const spot = HOME_SPOTS.find((x) => x.id === ch.target);
    const pic = (slug, alt) => { const sl = slug || spot?.def || ''; return /^[a-z0-9-]+$/.test(sl) ? html`<img src="/img/product/${sl}" alt="${alt}" width="240" height="240" loading="lazy">` : html`<p class="pt-none">No photo</p>`; };
    return html`<div class="pt-pair"><div class="pt-side"><span class="pt-tag">Now</span>${pic(ch.old_value, 'The product shown there now')}</div><div class="pt-side after"><span class="pt-tag">After</span>${pic(ch.new_value, 'The product that would be shown')}</div></div>`;
  }
  if (ch.kind === 'photo') {
    const pic = (side, which) => { const k = jparse(side).photo_key; return k ? html`<img src="/admin/text/photo/${ch.id}/${which}" alt="${which === 'old' ? 'The photo there now' : 'The new photo'}" width="240" height="240" loading="lazy">` : html`<p class="pt-none">No photo yet</p>`; };
    return html`<div class="pt-pair"><div class="pt-side"><span class="pt-tag">Now</span>${pic(ch.old_value, 'old')}</div><div class="pt-side after"><span class="pt-tag">After</span>${pic(ch.new_value, 'new')}</div></div>`;
  }
  return '';
}

// One suggestion with its buttons. `base` is where the buttons post (the Ask screen and this screen each have their own route).
export function changeCard(ch, base) {
  const st = ch.status;
  const act = (a, label, cls = 'btn small') => html`<form method="post" action="${base}/${ch.id}/${a}"><button class="${cls}">${label}</button></form>`;
  return html`<div class="pt-card ${st === 'applied' ? 'applied' : st === 'pending' ? '' : 'done'}" id="c${ch.id}"><h3>Suggested change: ${ch.label}</h3>
${ch.reason ? html`<p class="why">Why: ${ch.reason}</p>` : ''}${changeDetail(ch)}
${st === 'pending' ? html`<p class="pt-live">Not on the site yet. It goes live only when you press Apply.</p>${act('apply', 'Apply')}${act('discard', 'Discard', 'btn small ghost')}` : st === 'applied' ? html`<span>${STATUS.applied}</span> ${act('undo', 'Undo', 'btn small ghost')}` : html`<span>${STATUS[st] || ''}</span>`}</div>`;
}

async function screen(ctx, msg = null, kind = 'ok') {
  const { env } = ctx;
  const T = await loadSiteText(env);
  const all = (await env.DB.prepare("SELECT * FROM ask_changes WHERE kind IN ('text','photo','homepick') OR (kind='setting' AND target IN ('business_tagline')) ORDER BY id DESC LIMIT 60").all()).results;
  const waiting = all.filter((c) => c.status === 'pending');
  const recent = all.filter((c) => c.status !== 'pending').slice(0, 12);
  const pendingFooter = waiting.some((c) => c.kind === 'setting' && c.target === FOOTER_KEY);
  const pendingBy = new Set(waiting.filter((c) => c.kind === 'text').map((c) => c.target));
  const edit = (t) => html`<form method="post" action="/admin/text/propose" class="pt-edit"><input type="hidden" name="key" value="${t.key}">
<div class="field"><label for="t-${t.key}">${t.where}</label><textarea id="t-${t.key}" name="new_text" maxlength="${t.max}"${t.optional ? '' : raw(' required')}>${T(t.key)}</textarea>
<p class="help">Up to ${t.max} letters. No prices here.${t.site === 'hh' ? ' Plain, gentle words: never a real message from the person who died, and no promise a card cures grief.' : ''}${pendingBy.has(t.key) ? ' A suggestion for this line is already waiting above.' : ''}</p></div>
<button class="btn small">Suggest this change</button></form>`;
  const footer = html`<form method="post" action="/admin/text/propose" class="pt-edit"><input type="hidden" name="key" value="${FOOTER_KEY}">
<div class="field"><label for="t-footer">Footer line (every page of the shop, under the shop name)</label><textarea id="t-footer" name="new_text" maxlength="300" required>${ctx.S.business_tagline}</textarea>
<p class="help">Up to 300 letters. No prices here.${pendingFooter ? ' A suggestion for this line is already waiting above.' : ''}</p></div>
<button class="btn small">Suggest this change</button></form>`;
  const group = (site, title) => html`<h3>${title}</h3>${SITE_TEXT.filter((t) => t.site === site).map(edit)}${site === 'tmm' ? footer : ''}`;
  const body = html`<link rel="stylesheet" href="/css/pagetext.css">
<h1>Page text</h1>${msg ? flash(kind === 'ok' ? 'ok' : 'error', msg) : ''}
<p>Change a few lines of words on the shop and the card page. Press <b>Suggest this change</b> and it shows here with the old and the new words. <b>Nothing changes on the site until you press Apply</b>, and Undo brings the old words back. Photos for the home page are suggested on <a href="/admin/homepage">Home page</a> and show here too.</p>
<h2 id="waiting">Waiting for your OK</h2>
${waiting.length ? waiting.map((c) => changeCard(c, '/admin/text/changes')) : html`<p>Nothing is waiting. Anything Allona suggests for the page words or home photos shows up here too.</p>`}
<h2>Change a line</h2>
${group('tmm', 'Taylor-Made Milestones home page')}${group('hh', 'Heavenly Hello home page')}
<h2>Recent changes</h2>
${recent.length ? recent.map((c) => changeCard(c, '/admin/text/changes')) : html`<p>No changes yet.</p>`}`;
  return view(ctx, 'pagetext', 'Page text', body);
}

async function propose(ctx) {
  const fd = await formData(ctx.request);
  const key = String(fd.get('key') || '');
  const r = key === FOOTER_KEY
    ? await runTool(ctx.env, ctx.S, 'manual', 'propose_setting_change', { key, new_value: field(fd, 'new_text', 300), reason: 'Brittny typed this' })
    : await runTool(ctx.env, ctx.S, 'manual', 'propose_text_change', { key, new_text: field(fd, 'new_text', 2000), reason: 'Brittny typed this' });
  if (r.error) return screen(ctx, r.error, 'error');
  return redirect('/admin/text#waiting');
}

async function changePost(ctx, id, action) {
  const r = await decide(ctx.env, ctx.S, toInt(id), action);
  return screen(ctx, r.ok || r.error, r.ok ? 'ok' : 'error');
}

// The old and new pictures of a photo suggestion, for the review cards. Admin only; the key comes from our own row.
async function photoImage(ctx, id, which) {
  const ch = await ctx.env.DB.prepare("SELECT old_value, new_value FROM ask_changes WHERE id=? AND kind='photo'").bind(toInt(id)).first();
  const key = ch ? jparse(which === 'old' ? ch.old_value : ch.new_value).photo_key : null;
  const obj = key && SAFE_R2.test(key) ? await ctx.env.R2.get(key) : null;
  if (!obj) return new Response('Not found', { status: 404 });
  return new Response(obj.body, { headers: { 'content-type': obj.httpMetadata?.contentType || 'image/jpeg', 'cache-control': 'private, max-age=300', 'x-content-type-options': 'nosniff' } });
}

export const pagetextRoutes = [
  ['GET', /^\/admin\/text$/, guard((ctx) => screen(ctx))],
  ['POST', /^\/admin\/text\/propose$/, guard(propose)],
  ['POST', /^\/admin\/text\/changes\/(\d+)\/(apply|discard|undo)$/, guard(changePost)],
  ['GET', /^\/admin\/text\/photo\/(\d+)\/(old|new)$/, guard(photoImage)]
];
