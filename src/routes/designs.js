// /admin/designs: Brittny's Heavenly Hello design library (card-designer-panel.md, "Design Library page").
// She uploads her own card art, tags it, then taps Keep (live) or Retire. Retire hides, never deletes; Restore brings it back.
// Her own uploads rank first in the gallery, then her pinned favourites, then the rest. Only admins reach any of this (guard).
// The art is stored in R2 and shown only through the guarded /admin/designs/art route: nothing here is public yet.
import { html, raw, redirect, formData, field, toInt, nowIso } from '../lib/util.js';
import { flash } from '../lib/layout.js';
import { view, guard } from './admin.js';
import { LIB_STYLES, OCC_EXTRA, occasionLabel, previewKey } from '../lib/library.js';
import { STYLES, STATUS_LABEL, FULL_W, FULL_H, prepareArt, galleryOrder, occasionList, addDesign } from '../lib/designs.js';
import { parseSetup, isSetUp, SHEET } from '../lib/printsetup.js';
import { loadDesignArt } from '../lib/designart.js';
import { renderCard } from '../lib/cardrender.js';
import { sampleDraft } from '../lib/ai.js';
import { makeDesigns, pressCost, PER_PRESS, AiNotConnected, AiLimit } from '../lib/aidesigns.js';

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
  const grpOf = (x) => (x.source === 'upload' ? 0 : x.pinned ? 1 : 2);
  const card = (d) => html`<li class="dz-card" id="d${d.id}" ${tab === 'live' ? raw(`draggable="true" data-id="${d.id}" data-grp="${grpOf(d)}"`) : ''}><a class="dz-pic" href="/admin/designs/art/${d.id}/front" target="_blank" rel="noopener"><img src="/admin/designs/art/${d.id}/front?size=preview" alt="${d.name}, front of the card" loading="lazy" width="120" height="164"></a>
<div class="dz-main"><h3>${d.name}</h3>
<p class="small">${d.source === 'upload' ? 'Your upload' : d.source === 'ai' ? 'AI picture' : 'Library design'} \u00b7 ${ALL_STYLES[d.style] || d.style} \u00b7 ${occasionList(d.occasions).map((s) => occasionLabel(s, names)).join(', ') || 'no occasion'}${d.pinned ? ' \u00b7 pinned to the top' : ''}</p>
<p><span class="chip ${d.status === 'live' ? 'ok' : ''}">${STATUS_LABEL[d.status]}</span> ${d.back_key ? '' : html`<span class="chip">No back picture</span>`}</p>
${d.warning ? html`<p class="small dz-warn" role="note">${d.warning}</p>` : ''}
<div class="dz-acts">${d.status === 'draft' ? html`${act(d, 'keep', 'Keep it', 'btn small')}${d.source === 'ai' ? act(d, 'redo', 'Redo') : ''}${act(d, 'retire', 'Retire')}` : ''}
${d.status === 'live' ? html`${act(d, 'up', 'Move up')}${act(d, 'down', 'Move down')}${act(d, d.pinned ? 'unpin' : 'pin', d.pinned ? 'Unpin' : 'Pin to top')}${act(d, 'retire', 'Retire')}` : ''}
${d.status === 'retired' ? act(d, 'restore', 'Add back', 'btn small') : ''}</div>
${d.source === 'upload' || d.source === 'ai' ? html`<p><a class="btn small ${isSetUp(parseSetup(d.print_json)) ? 'ghost' : ''}" href="/admin/designs/${d.id}/printing">${isSetUp(parseSetup(d.print_json)) ? 'Print setup' : 'Set up printing'}</a>${isSetUp(parseSetup(d.print_json)) ? '' : html` <span class="small">Mark the photo spot and where the words go.</span>`}</p>` : ''}<form method="post" action="/admin/designs/${d.id}/rename" class="dz-rename"><label class="sr" for="rn${d.id}">New name for ${d.name}</label><input id="rn${d.id}" name="name" value="${d.name}" maxlength="60" required><button class="btn small ghost">Rename</button></form></div></li>`;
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
<details class="dz-up" ${vals.make ? raw('open') : ''}><summary class="btn ghost">Make ${PER_PRESS} new designs</summary>
${env.RUNWARE_API_KEY ? html`<form method="post" action="/admin/designs/make">
<div class="field"><label for="mo">Occasion</label><select id="mo" name="occ" required>${occasions.map((o) => html`<option value="${o.slug}" ${vals.occ1 === o.slug ? raw('selected') : ''}>${o.name}</option>`)}</select></div>
<div class="field"><label for="ms">Style</label><select id="ms" name="style" required>${Object.entries(STYLES).map(([k, l]) => html`<option value="${k}" ${vals.style === k ? raw('selected') : ''}>${l}</option>`)}</select></div>
<div class="field"><label for="mw">Anything to add (optional)</label><input id="mw" name="words" maxlength="200" value="${vals.words || ''}" placeholder="sunflowers, a blue sky"><p class="help">Pictures only: the words on the card are printed by the shop, in the customer's language.</p></div>
<button class="btn">Make ${PER_PRESS} designs — ${pressCost()} on your Runware account</button><p class="help">They take about a minute and land on the <b>Waiting</b> tab. <b>Keep it</b> makes one live; <b>Redo</b> swaps one for a fresh try (${pressCost(1)}). Nothing is made unless you press this.</p></form>`
  : html`<p class="help">Runware is not connected yet, so this button is off. Once your Runware key is added to the shop, you can make new designs here. Each press costs ${pressCost()} on your own Runware account.</p>`}</details>
<nav class="chips dz-tabs" aria-label="Show">${TABS.map((t) => html`<a class="chip" href="/admin/designs?show=${t}" ${tab === t ? raw('aria-current="page"') : ''}>${{ waiting: 'Waiting', live: 'Live', retired: 'Retired' }[t]} (${n[TAB_STATUS[t]]})</a>`)}</nav>
<form method="get" action="/admin/designs" class="dz-filter"><input type="hidden" name="show" value="${tab}">${sel('occ', [...occasions.map((o) => [o.slug, o.name]), ...Object.entries(OCC_EXTRA)], occ, 'Every occasion')}${sel('style', Object.entries(ALL_STYLES), sty, 'Every style')}<button class="btn small ghost">Show</button></form>
${tab === 'live' && rows.length > 1 ? html`<p class="small">Drag a design to move it, or use Move up and Move down. Designs stay in their group: your uploads, then pinned, then the rest.</p><form method="post" action="/admin/designs/order" id="dz-order" hidden><input type="hidden" name="ids"></form>` : ''}
${rows.length ? html`<ul class="dz-list" ${tab === 'live' ? raw('data-reorder') : ''}>${rows.map(card)}</ul>` : html`<p class="dz-empty">${total === 0 && (occ || sty) ? 'Nothing matches that filter.' : tab === 'waiting' ? 'Nothing is waiting for your OK.' : tab === 'live' ? 'No live designs yet. Add your own above, then press Keep it.' : 'Nothing is retired.'}</p>`}
${total > pg * PAGE ? html`<p><a class="btn ghost" href="/admin/designs${qs({ p: pg + 1 })}">Show more</a></p>` : ''}`;
  return view(ctx, 'designs', 'Card designs', body, status, tab === 'live' ? ['/js/reorder.js'] : []);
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
    const c = await prepareArt(env, await f.arrayBuffer(), `The ${label} picture`);
    return c.error ? { error: c.error } : c;
  };
  const front = await grab('front', 'front', true); if (front.error) return bad(front.error);
  const back = await grab('back', 'back', false); if (back?.error) return bad(back.error);
  try { await addDesign(env, { name, style, occasions: occ, front, back }); } catch { return bad('That did not save. Nothing was added. Try again.'); }
  return screen(ctx, { msg: `Saved. "${name}" is waiting for your OK: press Keep it to make it live.`, show: 'waiting' });
}

// Drag to reorder (js/reorder.js): the page posts the ids it shows in their new order. Those designs keep the same places in the full order
// (a page shows 24), just shuffled among themselves; a move that would cross a group (uploads, pinned, the rest) or a list that changed meanwhile is refused.
async function reorder(ctx) {
  const { env } = ctx;
  const ids = String((await formData(ctx.request)).get('ids') || '').split(',').map((x) => toInt(x)).filter((x) => x > 0);
  const order = galleryOrder((await env.DB.prepare("SELECT * FROM card_designs WHERE status='live'").all()).results);
  const grp = (x) => (x.source === 'upload' ? 0 : x.pinned ? 1 : 2);
  const at = ids.map((id) => order.findIndex((x) => x.id === id));
  if (ids.length < 2 || new Set(ids).size !== ids.length || at.some((i) => i < 0)) return screen(ctx, { msg: 'The list changed while you were moving things, so nothing moved. Try again.', kind: 'error', status: 409, show: 'live' });
  const slots = [...at].sort((a, b) => a - b), moved = ids.map((id) => order.find((x) => x.id === id));
  if (slots.some((pos, k) => grp(order[pos]) !== grp(moved[k]))) return screen(ctx, { msg: 'Designs stay in their group (your uploads, then pinned, then the rest), so nothing moved.', kind: 'error', status: 400, show: 'live' });
  slots.forEach((pos, k) => { order[pos] = moved[k]; });
  await env.DB.batch(order.map((x, n) => env.DB.prepare('UPDATE card_designs SET sort=? WHERE id=?').bind(n, x.id)));
  return screen(ctx, { msg: 'Saved the new order.', show: 'live' });
}

// "Make 8": one press = one Runware call on her own key (aidesigns.js). The press is the only thing that ever spends.
async function make(ctx) {
  const { env, occasions } = ctx;
  const fd = await formData(ctx.request);
  const occ = occasions.find((o) => o.slug === String(fd.get('occ') || ''));
  const style = String(fd.get('style') || '');
  const words = field(fd, 'words', 200);
  const vals = { make: 1, occ1: occ?.slug, style, words };
  if (!occ) return screen(ctx, { msg: 'Pick an occasion.', kind: 'error', status: 400, vals });
  if (!STYLES[style]) return screen(ctx, { msg: 'Pick a style.', kind: 'error', status: 400, vals });
  try {
    const { made, failed } = await makeDesigns(env, { occasion: occ.slug, occasionName: occ.name, style, words });
    if (!made.length) return screen(ctx, { msg: 'Runware sent nothing back that would print, so nothing was added. Try again in a minute.', kind: 'error', status: 502, vals });
    return screen(ctx, { msg: `${made.length} new designs are waiting for your OK below.${failed ? ` ${failed} did not come out right and were left out.` : ''} Press Keep it on the ones you like.`, show: 'waiting' });
  } catch (e) {
    const status = e instanceof AiNotConnected ? 409 : e instanceof AiLimit ? 429 : 502;
    return screen(ctx, { msg: e.message, kind: 'error', status, vals });
  }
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
  if (action === 'redo') {
    if (d.source !== 'ai' || d.status !== 'draft') return stale();
    const occ = occasionList(d.occasions)[0];
    const o = ctx.occasions.find((x) => x.slug === occ);
    try {
      const { made } = await makeDesigns(env, { occasion: occ, occasionName: o?.name || occ, style: d.style, n: 1, name: d.name.replace(/ AI \d+$/, '') });
      if (!made.length) return screen(ctx, { msg: 'Runware sent nothing back that would print. The old one is still here; try again in a minute.', kind: 'error', status: 502, show: 'waiting' });
    } catch (e) {
      return screen(ctx, { msg: e.message, kind: 'error', status: e instanceof AiNotConnected ? 409 : e instanceof AiLimit ? 429 : 502, show: 'waiting' });
    }
    await env.DB.prepare("UPDATE card_designs SET status='retired', prev_status=status, retired_at=?, updated_at=? WHERE id=? AND status='draft'").bind(now, now, d.id).run();
    return screen(ctx, { msg: `Here is a fresh try for "${d.name}". The old one is on the Retired tab if you want it back.`, show: 'waiting' });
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

// Print setup for one of her uploads (printsetup.js): mark the photo spot on the front, and the words area on the back, or "print my back exactly as
// uploaded" with a spot for the small sign-off line. Drag on the picture to mark a box (js/printsetup.js); the exact millimetres are editable too, so it
// works by keyboard and without the script. "See it on a real card" renders the back with sample words through the same engine that prints.
const BOXES = ['photo', 'words', 'sign'];
const numIn = (k, a, v) => html`<label>${a}<input type="number" step="0.5" min="0" max="${a === 'x' || a === 'w' ? SHEET.w : SHEET.h}" name="${k}_${a}" value="${v ?? ''}" data-box="${k}" data-a="${a}" inputmode="decimal"></label>`;
const mm = (k, b) => html`<details class="dz-mm"><summary>Exact spot in millimetres</summary><div class="dz-mmrow">${['x', 'y', 'w', 'h'].map((a) => numIn(k, a, b?.[a]))}</div></details>`;
const rectOf = (k, b, cls) => html`<rect class="${cls}" data-rect="${k}" x="${b?.x ?? 0}" y="${b?.y ?? 0}" width="${b?.w ?? 0}" height="${b?.h ?? 0}"/>`;

async function setupGet(ctx, id, { msg = null, kind = 'ok', status = 200, vals = null } = {}) {
  const d = await ctx.env.DB.prepare("SELECT * FROM card_designs WHERE id=? AND source IN ('upload','ai')").bind(toInt(id)).first();
  if (!d) return screen(ctx, { msg: 'Print setup is for designs you uploaded. That one is gone or is a library design.', kind: 'error', status: 404 });
  const s = vals || parseSetup(d.print_json);
  const photoMode = s.photo ? s.shape : vals?.photoMode || 'none';
  const backMode = s.asIs ? 'asis' : 'words';
  const radio = (name, v, cur, label, help = '') => html`<label class="check"><input type="radio" name="${name}" value="${v}" ${cur === v ? raw('checked') : ''}><span>${label}${help ? html`<br><small>${help}</small>` : ''}</span></label>`;
  const body = html`<h1>Print setup: ${d.name}</h1>${msg ? flash(kind === 'ok' ? 'ok' : 'error', msg) : ''}
<p class="help">Your picture prints edge to edge. Tell us where the customer's photo goes, and where their words go on the back, so nothing covers your art.</p>
<form method="post" action="/admin/designs/${d.id}/printing" class="dz-setup">
<section class="card"><h2>Front: the customer's photo</h2>
<fieldset><legend>Photo spot</legend>${radio('photoMode', 'oval', photoMode, 'An oval spot')}${radio('photoMode', 'rect', photoMode, 'A rectangle spot')}${radio('photoMode', 'none', photoMode, 'No photo on this design', 'The card builder tells the customer this design has no photo.')}</fieldset>
<p class="small">Drag on the picture to mark where the photo goes.</p>
<svg class="dz-mark" viewBox="0 0 ${SHEET.w} ${SHEET.h}" data-draw="photo" role="img" aria-label="Front of ${d.name}. Drag to mark the photo spot."><image href="/admin/designs/art/${d.id}/front" x="0" y="0" width="${SHEET.w}" height="${SHEET.h}" preserveAspectRatio="none"/>${rectOf('photo', s.photo, 'dz-box photo')}</svg>
${mm('photo', s.photo)}</section>
${d.back_key ? html`<section class="card"><h2>Back: the words</h2>
<fieldset><legend>How the back prints</legend>${radio('backMode', 'words', backMode, 'Write the words in an area I mark', 'The verse (or the customer\u2019s own line) and the \u201cWritten with love by\u2026\u201d line, sized to fit inside it.')}${radio('backMode', 'asis', backMode, 'Print my back exactly as uploaded', 'Only the small \u201cWritten with love by\u2026\u201d line prints, in a spot you mark.')}</fieldset>
<p class="small">Drag on the picture: the words area for the first choice, the sign-off spot for the second.</p>
<svg class="dz-mark" viewBox="0 0 ${SHEET.w} ${SHEET.h}" data-draw="back" role="img" aria-label="Back of ${d.name}. Drag to mark where the words go."><image href="/admin/designs/art/${d.id}/back" x="0" y="0" width="${SHEET.w}" height="${SHEET.h}" preserveAspectRatio="none"/>${rectOf('words', s.words, 'dz-box words')}${rectOf('sign', s.sign, 'dz-box sign')}</svg>
<p class="small">Words area</p>${mm('words', s.words)}<p class="small">Sign-off spot</p>${mm('sign', s.sign)}
<fieldset><legend>Letter colour</legend>${radio('ink', 'dark', s.ink, 'Dark letters')}${radio('ink', 'light', s.ink, 'Light letters (for a dark picture)')}</fieldset>
<div class="field"><label for="en">Verse on the back (English)</label><input id="en" name="en" maxlength="140" value="${s.en}"><p class="help">Used when the customer writes no line of their own.</p></div>
<div class="field"><label for="es">Verse on the back (Spanish)</label><input id="es" name="es" maxlength="140" value="${s.es}" lang="es"><p class="help">For cards written in Spanish. Blank: the English verse is used.</p></div>
</section>` : html`<p class="help">This design has no back picture, so its back is drawn the usual way.</p>`}
<p><button class="btn">Save print setup</button> <a class="btn ghost" href="/admin/designs?show=${d.status === 'live' ? 'live' : d.status === 'retired' ? 'retired' : 'waiting'}">Back to designs</a></p>
</form>
${d.back_key && isSetUp(s) ? html`<section class="card"><h2>See it on a real card</h2><p class="small">The back, printed through the same engine as a real order, with sample names.</p><div class="dz-prev"><figure><img src="/admin/designs/${d.id}/preview/back" alt="Back of ${d.name} with sample words, English" width="270" height="370" loading="lazy"><figcaption>English</figcaption></figure><figure><img src="/admin/designs/${d.id}/preview/back?lang=es" alt="Back of ${d.name} with sample words, Spanish" width="270" height="370" loading="lazy"><figcaption>Spanish</figcaption></figure></div></section>` : ''}`;
  return view(ctx, 'designs', `Print setup: ${d.name}`, body, status, ['/js/printsetup.js']);
}

async function setupPost(ctx, id) {
  const { env } = ctx;
  const d = await env.DB.prepare("SELECT * FROM card_designs WHERE id=? AND source IN ('upload','ai')").bind(toInt(id)).first();
  if (!d) return screen(ctx, { msg: 'That design is gone.', kind: 'error', status: 404 });
  const fd = await formData(ctx.request);
  const get = (k) => String(fd.get(k) ?? '');
  const boxOf = (k) => Object.fromEntries(['x', 'y', 'w', 'h'].map((a) => [a, get(`${k}_${a}`)]));
  const photoMode = ['oval', 'rect', 'none'].includes(get('photoMode')) ? get('photoMode') : 'none';
  const backMode = get('backMode') === 'asis' ? 'asis' : 'words';
  const raw0 = { photo: photoMode === 'none' ? null : boxOf('photo'), shape: photoMode, words: d.back_key && backMode === 'words' ? boxOf('words') : null,
    asIs: d.back_key && backMode === 'asis' ? 1 : 0, sign: d.back_key && backMode === 'asis' ? boxOf('sign') : null, ink: get('ink'), en: get('en'), es: get('es') };
  const s = parseSetup(raw0);
  const again = (m) => setupGet(ctx, id, { msg: m, kind: 'error', status: 400, vals: { ...s, photoMode } });
  if (photoMode !== 'none' && !s.photo) return again('Drag on the front picture to mark the photo spot (at least 20 mm each way), or choose No photo.');
  if (d.back_key && backMode === 'words' && !s.words) return again('Drag on the back picture to mark where the words go (at least 25 mm each way).');
  if (d.back_key && backMode === 'asis' && !s.sign) return again('Drag on the back picture to mark the spot for the small sign-off line (at least 8 mm tall).');
  await env.DB.prepare('UPDATE card_designs SET print_json=?, rev=rev+1, updated_at=? WHERE id=?').bind(JSON.stringify(s), nowIso(), d.id).run();
  return setupGet(ctx, id, { msg: 'Saved. New cards made with this design print this way; cards already ordered keep the version they were made with.' });
}

// The back with sample words, through the real print engine (a PNG at print size).
async function preview(ctx, id, side) {
  const lang = ctx.url.searchParams.get('lang') === 'es' ? 'es' : 'en';
  const c = { id: null, order_id: null, design_ref: 'u' + toInt(id), lang, sender_name: lang === 'es' ? 'Ana' : 'Maya', loved_one: lang === 'es' ? 'la abuela Rosa' : 'Grandma Rose', back_line: null, recipient: 'Maya' };
  const design = await loadDesignArt(ctx.env, c);
  if (!design?.back) return new Response('No back picture to preview', { status: 404 });
  try {
    const pages = await renderCard(ctx.env, { card: c, turns: sampleDraft(c, ''), S: ctx.S, photo: null, design });
    return new Response(pages[side], { headers: { 'content-type': 'image/png', 'cache-control': 'private, no-store' } });
  } catch { return new Response('Preview could not be drawn', { status: 500 }); }
}

export const designRoutes = [
  ['GET', /^\/admin\/designs$/, guard((ctx) => screen(ctx))],
  ['GET', /^\/admin\/designs\/art\/(\d+)\/(front|back)$/, guard(art)],
  ['POST', /^\/admin\/designs\/upload$/, guard(upload)],
  ['POST', /^\/admin\/designs\/make$/, guard(make)],
  ['POST', /^\/admin\/designs\/order$/, guard(reorder)],
  ['GET', /^\/admin\/designs\/(\d+)\/printing$/, guard((ctx, id) => setupGet(ctx, id))],
  ['POST', /^\/admin\/designs\/(\d+)\/printing$/, guard(setupPost)],
  ['GET', /^\/admin\/designs\/(\d+)\/preview\/(back)$/, guard(preview)],
  ['POST', /^\/admin\/designs\/(\d+)\/(keep|retire|restore|pin|unpin|up|down|rename|redo)$/, guard(act)]
];
