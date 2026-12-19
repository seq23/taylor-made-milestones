// /admin/ship: what the post office would charge to ship one parcel to a ZIP, next to the flat shipping fee customers pay.
// A read-only comparison for Brittny. It never writes a price, never changes checkout. Her saved boxes (names and sizes only) are the one thing it stores.
import { html, redirect, formData, field, nowIso, money } from '../lib/util.js';
import { flash } from '../lib/layout.js';
import { prettyYear } from '../lib/dates.js';
import { view, guard } from './admin.js';
import { uspsGroundRetail } from '../lib/usps.js';

export const MAX_BOXES = 8;
export const ORIGINS = ['380', '381'];
const PIRATE = 'https://www.pirateship.com/';

export function parseBoxes(s) {
  try { const a = JSON.parse(s || '[]'); return Array.isArray(a) ? a.filter((b) => b && b.name && b.l > 0 && b.w > 0 && b.h > 0).slice(0, MAX_BOXES) : []; } catch { return []; }
}
const val = (q, k) => q.get(k) ?? '';

async function shipGet(ctx, msg = null, kind = 'ok', status = 200) {
  const { S, url, today } = ctx; const q = url.searchParams;
  const boxes = parseBoxes(S.ship_boxes), flat = parseInt(S.ship_small_cents, 10) || 0;
  const pick = parseInt(q.get('box') || '0', 10);
  const saved = pick >= 1 && boxes[pick - 1] ? boxes[pick - 1] : null;
  let result = null;
  if (q.get('zip') !== null) {
    const src = saved ? { l: saved.l, w: saved.w, h: saved.h, lbs: saved.lb || 0, oz: saved.oz || 0 } : { l: q.get('l'), w: q.get('w'), h: q.get('h'), lbs: q.get('lb'), oz: q.get('oz') };
    result = uspsGroundRetail({ zip: q.get('zip'), ...src, onDate: today, origin: ORIGINS.includes(S.ship_origin_zip3) ? S.ship_origin_zip3 : '381' });
  }
  const answer = !result ? '' : result.refused ? html`<section class="panel" role="alert"><h2>I can\u2019t price that</h2><p>${result.message}</p></section>` : html`<section class="panel" aria-live="polite"><h2>${money(result.cents)} at the post office</h2>
<p>USPS zone ${result.zone}. Billed as ${result.billedLabel}${result.dimApplied ? ' (the box is big and light, so USPS bills it by size)' : ''}${result.oversized ? '. Oversized price (length plus girth over 108 in)' : ''}.</p>
${result.extras.length ? html`<p class="small">Includes ${result.extras.map((e) => `${e.label}: ${money(e.cents)}`).join('; ')}.</p>` : ''}
<p><strong>${result.cents <= flat ? `Your flat ${money(flat)} covers it.` : `Short by ${money(result.cents - flat)} against your flat ${money(flat)}.`}</strong></p>
<p class="small">USPS Ground Advantage retail, prices effective ${prettyYear(result.tableDate)}. Zones effective ${prettyYear(result.zonesDate)}. Tubes and cans add $4.50.</p>
${result.stale ? html`<p class="notice" role="alert">USPS prices may be out of date (last updated ${prettyYear(result.tableDate)}). Check before you rely on this.</p>` : ''}
<p class="small">Pirate Ship labels cost less than these retail prices. <a href="${PIRATE}" rel="noopener" target="_blank">Buy the label cheaper on Pirate Ship</a>. Orders shipped to a Tennessee address, and pickup orders, carry Tennessee sales tax at checkout. This page only compares; it never changes what a customer pays.</p></section>`;
  const boxOpts = boxes.map((b, i) => html`<option value="${i + 1}" ${pick === i + 1 ? 'selected' : ''}>${b.name} (${b.l} x ${b.w} x ${b.h} in, ${b.lb || 0} lb ${b.oz || 0} oz)</option>`);
  const rows = Array.from({ length: MAX_BOXES }, (_, i) => boxes[i] || {});
  const origin = ORIGINS.includes(S.ship_origin_zip3) ? S.ship_origin_zip3 : '381';
  return view(ctx, 'ship', 'Shipping check', html`<h1>Shipping check</h1>${msg ? flash(kind === 'ok' ? 'ok' : 'error', msg) : ''}
<p>Type the ZIP code and pick a box. You see what the post office charges for it and whether your flat shipping fee covers it. Customers still pay the flat fee.</p>
<form method="get" action="/admin/ship" class="panel">
<div class="field"><label for="zip">ZIP code to ship to</label><input type="text" id="zip" name="zip" inputmode="numeric" autocomplete="off" maxlength="5" value="${val(q, 'zip')}"></div>
<div class="field"><label for="box">Box</label><select id="box" name="box"><option value="0">Another size (type it below)</option>${boxOpts}</select></div>
<fieldset><legend>Another size, in inches and pounds</legend>
<div class="field"><label for="l">Length</label><input type="text" id="l" name="l" inputmode="decimal" value="${val(q, 'l')}"></div>
<div class="field"><label for="w">Width</label><input type="text" id="w" name="w" inputmode="decimal" value="${val(q, 'w')}"></div>
<div class="field"><label for="h">Height</label><input type="text" id="h" name="h" inputmode="decimal" value="${val(q, 'h')}"></div>
<div class="field"><label for="lb">Pounds</label><input type="text" id="lb" name="lb" inputmode="decimal" value="${val(q, 'lb')}"></div>
<div class="field"><label for="oz">Ounces</label><input type="text" id="oz" name="oz" inputmode="decimal" value="${val(q, 'oz')}"></div></fieldset>
<div class="actions"><button class="btn" type="submit">Check the postage</button></div></form>
${answer}
<details><summary>My boxes</summary>
<p class="help">Save up to ${MAX_BOXES} boxes you use, with what each weighs packed. Names and sizes only.</p>
<form method="post" action="/admin/ship/boxes">
${rows.map((b, i) => html`<fieldset><legend>Box ${i + 1}</legend>
<div class="field"><label for="b${i}n">Name</label><input type="text" id="b${i}n" name="b${i}n" maxlength="40" value="${b.name || ''}"></div>
<div class="field"><label for="b${i}l">Length (in)</label><input type="text" id="b${i}l" name="b${i}l" inputmode="decimal" value="${b.l || ''}"></div>
<div class="field"><label for="b${i}w">Width (in)</label><input type="text" id="b${i}w" name="b${i}w" inputmode="decimal" value="${b.w || ''}"></div>
<div class="field"><label for="b${i}h">Height (in)</label><input type="text" id="b${i}h" name="b${i}h" inputmode="decimal" value="${b.h || ''}"></div>
<div class="field"><label for="b${i}lb">Packed weight, pounds</label><input type="text" id="b${i}lb" name="b${i}lb" inputmode="decimal" value="${b.lb || ''}"></div>
<div class="field"><label for="b${i}oz">Ounces</label><input type="text" id="b${i}oz" name="b${i}oz" inputmode="decimal" value="${b.oz || ''}"></div></fieldset>`)}
<div class="field"><label for="origin">Where you ship from (first 3 digits of the ZIP)</label><select id="origin" name="origin">${ORIGINS.map((o) => html`<option ${o === origin ? 'selected' : ''}>${o}</option>`)}</select><p class="help">381 is the Bartlett pickup area. Use 380 only if you ship from the other Memphis area ZIPs.</p></div>
<div class="actions"><button class="btn" type="submit">Save my boxes</button></div></form></details>`, status);
}

async function boxesPost(ctx) {
  const fd = await formData(ctx.request);
  const out = [];
  for (let i = 0; i < MAX_BOXES; i++) {
    const g = (k) => String(fd.get(`b${i}${k}`) ?? '').trim();
    const name = field(fd, `b${i}n`, 40);
    if (!name && !g('l') && !g('w') && !g('h') && !g('lb') && !g('oz')) continue;
    const l = Number(g('l')), w = Number(g('w')), h = Number(g('h')), lb = g('lb') === '' ? 0 : Number(g('lb')), oz = g('oz') === '' ? 0 : Number(g('oz'));
    const ok = name && [l, w, h].every((x) => x > 0 && x <= 60) && lb >= 0 && lb <= 70 && oz >= 0 && oz < 16 && lb * 16 + oz > 0;
    if (!ok) return shipGet(ctx, `Box ${i + 1}: give it a name, a length, width and height up to 60 inches, and a weight up to 70 pounds.`, 'err', 400);
    out.push({ name, l, w, h, lb, oz });
  }
  const origin = String(fd.get('origin') || '381');
  if (!ORIGINS.includes(origin)) return shipGet(ctx, 'Pick 380 or 381 for where you ship from.', 'err', 400);
  const stmts = []; const ins = (k, v) => {
    if (String(ctx.S[k] ?? '') !== v) stmts.push(ctx.env.DB.prepare('INSERT INTO settings_log(key,old_value,new_value,changed_at) VALUES(?,?,?,?)').bind(k, String(ctx.S[k] ?? ''), v, nowIso()));
    stmts.push(ctx.env.DB.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').bind(k, v));
  };
  ins('ship_boxes', JSON.stringify(out)); ins('ship_origin_zip3', origin);
  await ctx.env.DB.batch(stmts);
  return redirect('/admin/ship?saved=1');
}

export const shipAdminRoutes = [
  ['GET', /^\/admin\/ship$/, guard((ctx) => shipGet(ctx, ctx.url.searchParams.get('saved') ? 'Your boxes are saved.' : null))],
  ['POST', /^\/admin\/ship\/boxes$/, guard(boxesPost)]
];
