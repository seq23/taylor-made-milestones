// Search landing pages: one route per slug in landing-content.js, served only on the site that owns the page
// (the card line's pages on its own host, the shop's pages on the shop's host); anywhere else they are a 404.
import { html } from '../lib/util.js';
import { page, htmlResponse } from '../lib/layout.js';
import { isLocalHost } from '../lib/payments.js';
import { HH_PAGES, TMM_PAGES } from '../lib/landing-content.js';
import { renderLanding } from '../lib/landing.js';

const onCardsHost = (ctx) => !!ctx.env.CARDS_HOST && ctx.url.hostname === ctx.env.CARDS_HOST;
export const siteOf = (ctx) => (onCardsHost(ctx) ? 'hh' : 'tmm');

async function show(ctx, slug) {
  const site = HH_PAGES.some((p) => p.slug === slug) ? 'hh' : 'tmm';
  const here = siteOf(ctx);
  if (site !== here && !isLocalHost(ctx.url)) {
    return htmlResponse(page(ctx, { title: 'Not found', noindex: true, ...(here === 'hh' ? { theme: 'heavenly' } : {}), body: html`<h1>We couldn\u2019t find that page</h1><p><a href="${here === 'hh' ? '/cards' : '/'}">Back to the start</a></p>` }), 404);
  }
  const res = await renderLanding(ctx, site, slug);
  return htmlResponse(res);
}

const slugs = [...HH_PAGES, ...TMM_PAGES].map((p) => p.slug);
export const landingRoutes = [['GET', new RegExp(`^\\/(${slugs.join('|')})$`), show]];
