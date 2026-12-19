// /questions/ (the list) and /questions/<slug>/ (one page) for the pages the search-loop engine writes on each site.
import { html, raw, esc } from '../lib/util.js';
import { page, htmlResponse } from '../lib/layout.js';
import { questionList, questionPage, questionSite, SLUG } from '../lib/questions.js';

const theme = (ctx) => (questionSite(ctx) === 'hh' ? { theme: 'heavenly' } : {});
const notFound = (ctx) => htmlResponse(page(ctx, { title: 'Not found', noindex: true, ...theme(ctx), body: html`<h1>We couldn\u2019t find that page</h1><p><a href="/">${questionSite(ctx) === 'hh' ? 'Start a card' : 'Back to the home page'}</a></p>` }), 404);

async function list(ctx) {
  const pages = await questionList(ctx);
  if (!pages.length) return notFound(ctx);
  const body = html`<div class="lp"><h1>Questions</h1><ul>${raw(pages.map((p) => `<li><a href="/questions/${esc(p.slug)}/">${esc(p.title)}</a></li>`).join(''))}</ul></div>`;
  return htmlResponse(page(ctx, { title: 'Questions', fullTitle: `Questions | ${questionSite(ctx) === 'hh' ? ctx.S.card_line_name : ctx.S.store_name}`, desc: 'Plain answers to questions people ask.', canonical: '/questions/', body, ...theme(ctx) }));
}

async function one(ctx, slug) {
  if (!SLUG.test(slug)) return notFound(ctx);
  const q = await questionPage(ctx, slug);
  if (!q) return notFound(ctx);
  return htmlResponse(page(ctx, { title: q.title, fullTitle: q.title, desc: q.desc, canonical: `/questions/${slug}/`, jsonld: q.ld || undefined, ogType: 'article', body: raw(`<div class="lp">${q.article}</div>`), ...theme(ctx) }));
}

export const questionRoutes = [
  ['GET', /^\/questions\/?$/, (ctx) => list(ctx)],
  ['GET', /^\/questions\/([^/]+)\/?$/, (ctx, slug) => one(ctx, slug)],
];
