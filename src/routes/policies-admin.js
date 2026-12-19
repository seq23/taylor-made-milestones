// /admin/policies: edit each policy page (markdown with {{tokens}}), preview it, see its history and restore an old version.
import { html, raw, clean, redirect, formData, field } from '../lib/util.js';
import { flash } from '../lib/layout.js';
import { view, guard } from './admin.js';
import { POLICY_PAGES, POLICY_SLUGS, TOKENS, listPolicies, getPolicy, policyVersions, savePolicy, restorePolicy, renderPolicy, tokenValues, unknownTokens } from '../lib/policies.js';

const labelOf = (slug) => POLICY_PAGES.find((p) => p.slug === slug)?.label || (slug === 'checkout-cards' ? 'Checkout summary for cards (the box above the I agree tick)' : 'Checkout summary (the box above the I agree tick)');
const known = (slug) => POLICY_SLUGS.includes(slug);

async function list(ctx, msg = null) {
  const rows = await listPolicies(ctx.env);
  const by = Object.fromEntries(rows.map((r) => [r.slug, r]));
  return view(ctx, 'policies', 'Policies', html`<h1>Policies</h1>${msg ? flash('ok', msg) : ''}
<p>These are the pages customers see in the footer and at checkout. Edit the words, check the preview, save. Every save is kept, and you can bring an old version back. Blanks like <code>{{reply_hours}}</code> fill from <a href="/admin/settings">Settings</a>.</p>
<table class="plist"><tr><th>Page</th><th>Last updated</th><th>Version</th><th></th></tr>
${POLICY_SLUGS.map((s) => by[s] ? html`<tr><td>${labelOf(s)}</td><td>${by[s].effective_date}</td><td>${by[s].version}</td><td><a href="/admin/policies/${s}">Edit</a>${POLICY_PAGES.find((p) => p.slug === s) ? html` · <a href="${POLICY_PAGES.find((p) => p.slug === s).path}" target="_blank">View</a>` : ''}</td></tr>` : '')}</table>`);
}

async function edit(ctx, slug, { msg = null, kind = 'ok', draft = null, preview = null, status = 200 } = {}) {
  if (!known(slug)) return view(ctx, 'policies', 'Not found', html`<h1>Not found</h1>`, 404);
  const row = await getPolicy(ctx.env, slug);
  const versions = await policyVersions(ctx.env, slug);
  const title = draft ? draft.title : row.title, body = draft ? draft.body : row.body_md;
  const vals = tokenValues(ctx.S, '');
  return view(ctx, 'policies', labelOf(slug), html`<p><a href="/admin/policies">All policies</a></p><h1>${labelOf(slug)}</h1>${msg ? flash(kind, msg) : ''}
<p class="small">Last updated ${row.effective_date} (version ${row.version}). The date changes by itself when you save.</p>
<form method="post" action="/admin/policies/${slug}">
<div class="field"><label for="title">Title</label><input id="title" name="title" value="${title}" maxlength="120"></div>
<div class="field"><label for="body">Text (markdown: <code>## Heading</code>, <code>**bold**</code>, <code>- list</code>)</label><textarea id="body" name="body" rows="22" maxlength="40000">${body}</textarea></div>
<div class="field"><label for="note">What did you change? (optional, for your history)</label><input id="note" name="note" maxlength="200"></div>
<div class="actions"><button class="btn" type="submit" name="action" value="save">Save as a new version</button> <button class="btn secondary" type="submit" name="action" value="preview">Preview first</button></div>
</form>
${preview ? html`<section class="panel"><h2>Preview</h2><article class="prose policy"><h1>${preview.title}</h1>${raw(preview.htmlText)}</article></section>` : ''}
<details class="panel"><summary>Blanks you can use</summary><table class="plist"><tr><th>Write</th><th>Shows now</th></tr>${TOKENS.map((t) => html`<tr><td><code>{{${t.key}}}</code></td><td>${vals[t.key]}</td></tr>`)}<tr><td><code>{{effective_date}}</code></td><td>the date of the last save</td></tr></table></details>
<section class="panel"><h2>History</h2><table class="plist"><tr><th>Version</th><th>Date</th><th>Note</th><th></th></tr>
${versions.map((v) => html`<tr><td>${v.version}${v.version === row.version ? ' (live)' : ''}</td><td>${v.effective_date}</td><td>${v.note || ''}</td><td>${v.version === row.version ? '' : html`<form method="post" action="/admin/policies/${slug}/restore" class="inline"><input type="hidden" name="version" value="${v.version}"><button class="linkbtn" type="submit">Bring this one back</button></form>`}</td></tr>`)}</table></section>`, status);
}

async function post(ctx, slug) {
  if (!known(slug)) return edit(ctx, slug);
  const fd = await formData(ctx.request);
  const draft = { title: field(fd, 'title', 120), body: String(fd.get('body') || '').slice(0, 40000).replace(/\r\n/g, '\n'), note: field(fd, 'note', 200) };
  if (draft.title.length < 2 || draft.body.trim().length < 20) return edit(ctx, slug, { msg: 'The title and text can\u2019t be empty.', kind: 'error', draft, status: 400 });
  const vals = tokenValues(ctx.S, '');
  const bad = unknownTokens(draft.title + ' ' + draft.body, { ...vals, effective_date: '' });
  if (bad.length) return edit(ctx, slug, { msg: `These blanks are not recognised: ${bad.map((b) => '{{' + b + '}}').join(', ')}. Check the spelling against \u201cBlanks you can use\u201d.`, kind: 'error', draft, status: 400 });
  if (fd.get('action') === 'preview') {
    const row = await getPolicy(ctx.env, slug);
    return edit(ctx, slug, { draft, preview: renderPolicy(ctx.S, row, draft.body, draft.title), msg: 'This is a preview. Nothing is saved yet.' });
  }
  await savePolicy(ctx.env, ctx.S, slug, { title: draft.title, body: draft.body, note: draft.note });
  return redirect(`/admin/policies/${slug}?saved=1`);
}
async function restore(ctx, slug) {
  if (!known(slug)) return edit(ctx, slug);
  const fd = await formData(ctx.request);
  const r = await restorePolicy(ctx.env, ctx.S, slug, parseInt(fd.get('version'), 10));
  if (!r.ok) return edit(ctx, slug, { msg: 'That version was not found.', kind: 'error', status: 404 });
  return redirect(`/admin/policies/${slug}?restored=1`);
}

export const policyAdminRoutes = [
  ['GET', /^\/admin\/policies$/, guard((ctx) => list(ctx))],
  ['GET', /^\/admin\/policies\/([a-z-]+)$/, guard((ctx, slug) => edit(ctx, slug, { msg: ctx.url.searchParams.get('saved') ? 'Saved as a new version.' : ctx.url.searchParams.get('restored') ? 'Brought back as a new version.' : null }))],
  ['POST', /^\/admin\/policies\/([a-z-]+)$/, guard(post)],
  ['POST', /^\/admin\/policies\/([a-z-]+)\/restore$/, guard(restore)]
];
