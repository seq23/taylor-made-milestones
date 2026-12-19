// /admin/designs: Brittny's Heavenly Hello design library (card-designer-panel.md, "Design Library page").
// She uploads her own card art, tags it, then taps Keep (live) or Retire. Retire hides, never deletes; Restore brings it back.
// Her own uploads rank first in the gallery, then her pinned favourites, then the rest. Only admins reach any of this (guard).
// The art is stored in R2 and shown only through the guarded /admin/designs/art route: nothing here is public yet.
import { html, raw, redirect, formData, field, toInt, nowIso } from '../lib/util.js';
import { flash } from '../lib/layout.js';
import { view, guard } from './admin.js';
import { LIB_STYLES, OCC_EXTRA, occasionLabel, previewKey } from '../lib/library.js';
import { STYLES, STATUS_LABEL, FULL_W, FULL_H, checkArt, galleryOrder, occasionList, addDesign } from '../lib/designs.js';

const PAGE = 24;
const ALL_STYLES = { ...Object.fromEntries(Object.entries(STYLES).map(([k, l]) => [k, l.split(' (')[0]])), ...LIB_STYLES };
const TABS = ['waiting', 'live', 'retired'];
const TAB_STATUS = { waiting: 'draft', live: 'live', retired: 'retired' };

async function counts(env) {
  const out = { draft: 0, live: 0, retired: 0 };
  for (const r of (await env.DB.prepare('SELECT status, COUNT(*) n FROM card_designs GROUP BY status').all()).results) out[r.status] = r.n;
  return out;
}

async function screen(ctx, { msg = null, kind = 'ok', show = null, status = 200, vals = {} } = {}) {
  const { env, url, occasions } = ctx;
  const n = await counts(env);
  const tab = TABS.includes(show) ? show : TABS.includes(url.searchParams.get('show')) ? url.searchParams.get('show') : n.draft ? 'waiting' : 'live';
  const occKnown = [...occasions.map((o) => o.slug), ...Object.keys(OCC_EXTRA)];
  const occ = occKnown.find((s) => s === url.searchParams.get('occ')) || '';
  const sty = ALL_STYLES[url.searchParams.get('style')] ? url.searchParams.get('style') : '';
  const pg = Math.max(1, toInt(url.searchParams.get('p'), 1));
  const all = (await env.DB.prepare('SELECT * FROM card_designs WHERE status=?').bind(TAB_STATUS[tab]).all()).results;
  let rows = tab === 'live' ? galleryOrder(all) : all.slice().sort((a, b) => b.id - a.id);
  rows = rows.filter((d) => (!occ || d.occasions.includes(',' + occ + ',')) && (!sty || d.style === sty));
  const total = rows.length;
  rows = rows.slice((pg - 1) * PAGE, pg * PAGE);
  const names = Object.fromEntries(occasions.map((o) => [o.slug, o.name]));
  const qs = (o) => '?' + new URLSearchParams({ show: tab, ...(occ ? { occ } : {}), ...(sty ? { style: sty } : {}), ...o }).toString();
  const act = (d, a, label, cls = 'btn small ghost') => html`<form method="post" action="/admin/designs/${d.id}/${a}"><button class="${cls}">${label}</button></form>`;
  const card = (d) => html`<li class="dz-card" id="d${d.id}"><a class="dz-pic" href="/admin/designs/art/${d.id}/front" target="_blank" rel="noopener"><img src="/admin/designs/art/${d.id}/front?size=preview" alt="${d.name}, front of the card" loading="lazy" width="120" height="164"></a>
<div class="dz-main"><h3>${d.name}</h3>
<p class="small">${d.source === 'upload' ? 'Your upload' : d.source === 'ai' ? 'AI picture' : 'Library design'} \u00b7 ${ALL_STYLES[d.style] || d.style} \u00b7 ${occasionList(d.occasions).map((s) => occasionLabel(s, names)).join(', ') || 'no occasion'}${d.pinned ? ' \u00b7 pinned to the top' : ''}</p>
<p><span class="chip ${d.status === 'live' ? 'ok' : ''}">${STATUS_LABEL[d.status]}</span> ${d.back_key ? '' : html`<span class="chip">No back picture</span>`}</p>
${d.warning ? html`<p class="small dz-warn" role="note">${d.warning}</p>` : ''}
<div class="dz-acts">${d.status === 'draft' ? html`${act(d, 'keep', 'Keep it', 'btn small')}${act(d, 'retire', 'Retire')}` : ''}
${d.status === 'live' ? html`${act(d, 'up', 'Move up')}${act(d, 'down', 'Move down')}${act(d, d.pinned ? 'unpin' : 'pin', d.pinned ? 'Unpin' : 'Pin to top')}${act(d, 'retire', 'Retire')}` : ''}
${d.status === 'retired' ? act(d, 'restore', 'Add back', 'btn small') : ''}</div>
<form method="post" action="/admin/designs/${d.id}/rename" class="dz-rename"><label class="sr" for="rn${d.id}">New name for ${d.name}</label><input id="rn${d.id}" name="name" value="${d.name}" maxlength="60" required><button class="btn small ghost">Rename</button></form></div></li>`;
  const sel = (name, opts, cur, any) => html`<select name="${name}" aria-label="${any}"><option value="">${any}</option>${opts.map(([v, l]) => html`<option value="${v}" ${cur === v ? raw('selected') : ''}>${l}</option>`)}</select>`;
  const body = html`<h1>Card designs</h1>${msg ? flash(kind === 'ok' ? 'ok' : 'error', msg) : ''}
<p>The Heavenly Hello design library. Every design on the <b>Live</b> tab is shown to customers on the <a href="/card-designs" target="_blank" rel="noopener">Our card designs</a> page. Press <b>Retire</b> to hide one. You can also add your own card art, then press <b>Keep it</b> to make it live. Retiring never deletes: <b>Add back</b> brings a design back exactly as it was. Your own uploads are shown first, then the ones you pin.</p>
<details class="dz-up" ${vals.name || kind === 'error' ? raw('open') : ''}><summary class="btn">Add my own design</summary>
<form method="post" action="/admin/designs/upload" enctype="multipart/form-data">
<div class="field"><label for="dn">Name</label><input id="dn" name="name" maxlength="60" required value="${vals.name || ''}"></div>
<div class="field"><label for="df">Front picture (PNG or JPG)</label><input id="df" name="front" type="file" accept="image/png,image/jpeg,image/heic,image/heif" required><p class="help">A tall card, ${FULL_W} by ${FULL_H} px is best (5 by 7 inches with the printer's edge). Under 1,060 px wide is too small to print. Up to 15 MB.</p></div>
<div class="field"><label for="db">Back picture (optional)</label><input id="db" name="back" type="file" accept="image/png,image/jpeg,image/heic,image/heif"></div>
<div class="field"><label for="ds">Style</label><select id="ds" name="style" required>${Object.entries(STYLES).map(([k, l]) => html`<option value="${k}" ${vals.style === k ? raw('selected') : ''}>${l}</option>`)}</select></div>
<fieldset class="field"><legend>Occasions (pick every one it fits)</legend><div class="dz-occ">${occasions.map((o) => html`<label class="dz-check"><input type="checkbox" name="occ" value="${o.slug}" ${(vals.occ || []).includes(o.slug) ? raw('checked') : ''}> ${o.name}</label>`)}</div></fieldset>
<button class="btn">Save design</button><p class="help">It saves as <b>Waiting for your OK</b>. Nothing is live until you press Keep it.</p></form></details>
<nav class="chips dz-tabs" aria-label="Show">${TABS.map((t) => html`<a class="chip" href="/admin/designs?show=${t}" ${tab === t ? raw('aria-current="page"') : ''}>${{ waiting: 'Waiting', live: 'Live', retired: 'Retired' }[t]} (${n[TAB_STATUS[t]]})</a>`)}</nav>
<form method="get" action="/admin/designs" class="dz-filter"><input type="hidden" name="show" value="${tab}">${sel('occ', [...occasions.map((o) => [o.slug, o.name]), ...Object.entries(OCC_EXTRA)], occ, 'Every occasion')}${sel('style', Object.entries(ALL_STYLES), sty, 'Every style')}<button class="btn small ghost">Show</button></form>
${rows.length ? html`<ul class="dz-list">${rows.map(card)}</ul>` : html`<p class="dz-empty">${total === 0 && (occ || sty) ? 'Nothing matches that filter.' : tab === 'waiting' ? 'Nothing is waiting for your OK.' : tab === 'live' ? 'No live designs yet. Add your own above, then press Keep it.' : 'Nothing is retired.'}</p>`}
${total > pg * PAGE ? html`<p><a class="btn ghost" href="/admin/designs${qs({ p: pg + 1 })}">Show more</a></p>` : ''}`;
  return view(ctx, 'designs', 'Card designs', body, status);
}

async function upload(ctx) {
  const { env, occasions } = ctx;
  const fd = await formData(ctx.request);
  const name = field(fd, 'name', 60);
  const style = String(fd.get('style') || '');
  const occ = [...new Set(fd.getAll('occ').map(String))].filter((s) => occasions.some((o) => o.slug === s));
  const vals = { name, style, occ };
  const bad = (m) => screen(ctx, { msg: m, kind: 'error', status: 400, vals });
  if (name.length < 2) return bad('Give the design a name.');
  if (!STYLES[style]) return bad('Pick a style.');
  if (!occ.length) return bad('Pick at least one occasion.');
  const grab = async (k, label, need) => {
    const f = fd.get(k);
    if (!f || typeof f === 'string' || !(f.size > 0)) return need ? { error: `Choose the ${label} picture.` } : null;
    const buf = await f.arrayBuffer();
    const c = checkArt(buf, `The ${label} picture`);
    return c.error ? c : { ...c, buf };
  };
  const front = await grab('front', 'front', true); if (front.error) return bad(front.error);
  const back = await grab('back', 'back', false); if (back?.error) return bad(back.error);
  try { await addDesign(env, { name, style, occasions: occ, front, back }); } catch { return bad('That did not save. Nothing was added. Try again.'); }
  return screen(ctx, { msg: `Saved. "${name}" is waiting for your OK: press Keep it to make it live.`, show: 'waiting' });
}

async function act(ctx, id, action) {
  const { env } = ctx;
  const d = await env.DB.prepare('SELECT * FROM card_designs WHERE id=?').bind(toInt(id)).first();
  if (!d) return screen(ctx, { msg: 'That design is gone.', kind: 'error', status: 404 });
  const now = nowIso();
  const stale = () => screen(ctx, { msg: `"${d.name}" was changed already, so nothing was done. Look at it again below.`, kind: 'error', status: 409 });
  const set = async (sql, ...b) => (await env.DB.prepare(`UPDATE card_designs SET ${sql}, updated_at=? WHERE id=?`).bind(...b, now, d.id).run()).meta.changes;
  if (action === 'keep') {
    if (d.status !== 'draft' || !(await env.DB.prepare("UPDATE card_designs SET status='live', updated_at=? WHERE id=? AND status='draft'").bind(now, d.id).run()).meta.changes) return stale();
    return screen(ctx, { msg: `"${d.name}" is live.`, show: 'live' });
  }
  if (action === 'retire') {
    if (d.status === 'retired') return stale();
    if (!(await env.DB.prepare("UPDATE card_designs SET status='retired', prev_status=status, retired_at=?, updated_at=? WHERE id=? AND status IN ('draft','live')").bind(now, now, d.id).run()).meta.changes) return stale();
    return screen(ctx, { msg: `"${d.name}" is retired. It is hidden, not deleted: Add back brings it back.`, show: 'retired' });
  }
  if (action === 'restore') {
    if (d.status !== 'retired') return stale();
    const back = d.prev_status === 'live' ? 'live' : 'draft';
    if (!(await env.DB.prepare("UPDATE card_designs SET status=?, retired_at=NULL, updated_at=? WHERE id=? AND status='retired'").bind(back, now, d.id).run()).meta.changes) return stale();
    return screen(ctx, { msg: back === 'live' ? `"${d.name}" is back and live.` : `"${d.name}" is back, waiting for your OK.`, show: back === 'live' ? 'live' : 'waiting' });
  }
  if (action === 'pin' || action === 'unpin') {
    if (d.status === 'retired') return stale();
    await set('pinned=?', action === 'pin' ? 1 : 0);
    return screen(ctx, { msg: action === 'pin' ? `"${d.name}" is pinned to the top.` : `"${d.name}" is unpinned.`, show: d.status === 'live' ? 'live' : 'waiting' });
  }
  if (action === 'up' || action === 'down') {
    if (d.status !== 'live') return stale();
    const order = galleryOrder((await env.DB.prepare("SELECT * FROM card_designs WHERE status='live'").all()).results);
    const grp = (x) => (x.source === 'upload' ? 0 : x.pinned ? 1 : 2);
    const i = order.findIndex((x) => x.id === d.id), j = i + (action === 'up' ? -1 : 1);
    if (j < 0 || j >= order.length || grp(order[j]) !== grp(order[i])) return screen(ctx, { msg: `"${d.name}" is already ${action === 'up' ? 'first' : 'last'} in its group (your uploads, then pinned, then the rest).`, show: 'live' });
    [order[i], order[j]] = [order[j], order[i]];
    await env.DB.batch(order.map((x, n) => env.DB.prepare('UPDATE card_designs SET sort=? WHERE id=?').bind(n, x.id)));
    return screen(ctx, { msg: `Moved "${d.name}" ${action}.`, show: 'live' });
  }
  if (action === 'rename') {
    const fd = await formData(ctx.request);
    const name = field(fd, 'name', 60);
    if (name.length < 2) return screen(ctx, { msg: 'Give it a name of at least two letters.', kind: 'error', status: 400, show: d.status === 'retired' ? 'retired' : d.status === 'live' ? 'live' : 'waiting' });
    await set('name=?', name);
    return screen(ctx, { msg: `Renamed to "${name}".`, show: d.status === 'retired' ? 'retired' : d.status === 'live' ? 'live' : 'waiting' });
  }
  return screen(ctx, { msg: 'Unknown action.', kind: 'error', status: 400 });
}

// Guarded: this is the admin's own view of the art (print size, or the small preview). The public gallery has its own picture route (routes/gallery.js).
async function art(ctx, id, side) {
  const d = await ctx.env.DB.prepare('SELECT front_key,back_key,front_type,back_type,catalog_id FROM card_designs WHERE id=?').bind(toInt(id)).first();
  // The screen shows the small preview of a library card (the print file is several MB); opening the picture in its own tab shows print size.
  const small = d?.catalog_id && ctx.url.searchParams.get('size') === 'preview';
  const key = d && (small ? previewKey(d.catalog_id, side) : side === 'front' ? d.front_key : d.back_key);
  const obj = key ? await ctx.env.R2.get(key) : null;
  if (!obj) return new Response('Not found', { status: 404 });
  return new Response(obj.body, { headers: { 'content-type': side === 'front' ? d.front_type : d.back_type, 'cache-control': 'private, max-age=300', 'x-content-type-options': 'nosniff' } });
}

export const designRoutes = [
  ['GET', /^\/admin\/designs$/, guard((ctx) => screen(ctx))],
  ['GET', /^\/admin\/designs\/art\/(\d+)\/(front|back)$/, guard(art)],
  ['POST', /^\/admin\/designs\/upload$/, guard(upload)],
  ['POST', /^\/admin\/designs\/(\d+)\/(keep|retire|restore|pin|unpin|up|down|rename)$/, guard(act)]
];
