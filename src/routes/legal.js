import { html, raw, redirect } from '../lib/util.js';
import { page, htmlResponse } from '../lib/layout.js';

import { POLICY_PAGES, getPolicy, renderPolicy } from '../lib/policies.js';

// The six policy pages come from D1 (edited in /admin/policies); tokens fill from Settings at render.
const policyPage = (slug, current) => async (ctx) => {
  const row = await getPolicy(ctx.env, slug);
  if (!row) return htmlResponse(page(ctx, { title: 'Not found', noindex: true, body: html`<h1>Page not found</h1>` }), 404);
  const r = renderPolicy(ctx.S, row);
  return htmlResponse(page(ctx, { title: r.title, current, desc: r.title, body: html`<article class="prose policy"><h1>${r.title}</h1>${raw(r.htmlText)}</article>` }));
};

function contact(ctx) {
  const { S } = ctx;
  return htmlResponse(page(ctx, { title: 'Contact', current: 'contact', desc: 'Contact', body: html`<h1>Contact</h1>
<p>${S.store_name}, ${S.business_state}.</p>
<div class="kv">
${S.contact_email ? html`<p>Email: <a href="mailto:${S.contact_email}">${S.contact_email}</a></p>` : ''}
${S.contact_phone ? html`<p>Text: ${S.contact_phone}</p>` : ''}
${!S.contact_email && !S.contact_phone ? html`<p>Contact details appear here once the shop owner adds them in Settings.</p>` : ''}
<p>Pickup: ${S.pickup_address}</p></div>
<p class="small">For an order, please include your order number.</p>` }));
}

export const legalRoutes = [
  ...POLICY_PAGES.map((p) => ['GET', new RegExp(`^${p.path}$`), policyPage(p.slug, p.slug)]),
  ['GET', /^\/refunds$/, () => redirect('/returns', 301)],
  ['GET', /^\/contact$/, contact]
];
