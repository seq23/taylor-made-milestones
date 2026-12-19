import { loadSettings } from './lib/db.js';
import { todayIn } from './lib/dates.js';
import { isLocalHost, testCheckoutAllowed } from './lib/payments.js';
import { htmlResponse, page } from './lib/layout.js';
import { html } from './lib/util.js';
import { storeRoutes } from './routes/store.js';
import { customRoutes } from './routes/custom.js';
import { orderRoutes } from './routes/order.js';
import { proofRoutes } from './routes/proof.js';
import { cardRoutes } from './routes/cards.js';
import { adminRoutes } from './routes/admin.js';
import { cardlyRoutes } from './routes/cardly.js';
import { productRoutes } from './routes/products.js';
import { homepageRoutes } from './routes/homepage.js';
import { pagetextRoutes } from './routes/pagetext.js';
import { legalRoutes } from './routes/legal.js';
import { seoRoutes } from './routes/seo.js';
import { landingRoutes } from './routes/landing.js';
import { questionRoutes } from './routes/questions.js';
import { policyAdminRoutes } from './routes/policies-admin.js';
import { shipAdminRoutes } from './routes/ship.js';
import { invoiceRoutes } from './routes/invoices.js';
import { allonaRoutes } from './routes/allona.js';
import { designRoutes } from './routes/designs.js';
import { frontdeskRoutes } from './routes/frontdesk.js';
import { galleryRoutes } from './routes/gallery.js';
import { runScheduled } from './jobs.js';
import { clarityCsp } from './lib/clarity.js';

const routes = [...storeRoutes, ...customRoutes, ...orderRoutes, ...proofRoutes, ...cardRoutes, ...cardlyRoutes, ...adminRoutes, ...productRoutes, ...homepageRoutes, ...pagetextRoutes, ...policyAdminRoutes, ...shipAdminRoutes, ...invoiceRoutes, ...designRoutes, ...frontdeskRoutes, ...galleryRoutes, ...allonaRoutes, ...legalRoutes, ...seoRoutes, ...landingRoutes, ...questionRoutes];

// Microsoft Clarity (visitor recordings) is allowed only on pages that may load it (clarityCsp): never /admin, checkout, order or proof pages.
export function securityHeaders(env, pathname = '', search = '') {
  const cl = pathname && clarityCsp(pathname, search) ? ' https://*.clarity.ms' : '';
  const ts = env.TURNSTILE_SITE_KEY ? ' https://challenges.cloudflare.com' : '';
  return {
    'content-security-policy': `default-src 'self'; script-src 'self' 'wasm-unsafe-eval'${ts}${cl}; style-src 'self'; img-src 'self' data: blob:${cl}; font-src 'self'; connect-src 'self'${cl}; frame-src ${ts ? 'https://challenges.cloudflare.com' : "'none'"}; form-action 'self' https://checkout.stripe.com; base-uri 'none'; object-src 'none'; frame-ancestors 'none'`,
    'strict-transport-security': 'max-age=31536000',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    'x-frame-options': 'DENY',
    'permissions-policy': 'camera=(), microphone=(), geolocation=()'
  };
}

// A POST from another website is refused. The Stripe webhook is the one exempt path (it has no browser, it has a signature).
// The browser's own Sec-Fetch-Site wins when present. Our Referrer-Policy is no-referrer, so Chrome sends
// "Origin: null" on our own form posts; "null" alone never proves cross-site when Sec-Fetch-Site says same-origin.
export function crossSite(request, url) {
  const site = request.headers.get('sec-fetch-site');
  if (site) return !(site === 'same-origin' || site === 'none');
  const origin = request.headers.get('origin');
  if (origin === 'null') return true;
  return Boolean(origin && origin !== url.origin);
}

export async function handle(request, env, ctx0 = {}) {
  const url = new URL(request.url);
  const method = request.method === 'HEAD' ? 'GET' : request.method;
  let path = url.pathname.replace(/\/+$/, '') || '/';
  // www.<domain> is one address with the bare domain: send it there for good (search engines keep one copy).
  if (url.hostname.startsWith('www.')) return Response.redirect(`https://${url.hostname.slice(4)}${url.pathname}${url.search}`, 301);
  if (env.CARDS_HOST && url.hostname === env.CARDS_HOST && path === '/') path = '/cards';
  // The card line has its own address: the shop's old /cards picker (only that exact page) moves there for good, so search engines keep one copy.
  // Anything under /cards/ (a draft, a checkout, a link in an email already sent) keeps working on the shop's host.
  if (env.CARDS_HOST && env.MAIN_HOST && url.hostname === env.MAIN_HOST && method === 'GET' && path === '/cards') return Response.redirect(`https://${env.CARDS_HOST}/`, 301);
  const hdrs = securityHeaders(env, path, url.search);
  const finish = (res) => { const r = new Response(res.body, res); for (const [k, v] of Object.entries(hdrs)) r.headers.set(k, v); return r; };
  try {
    if (!['GET', 'POST'].includes(method)) return finish(new Response('Method not allowed', { status: 405 }));
    if (method === 'POST' && path !== '/webhooks/stripe' && path !== '/webhooks/cardly' && crossSite(request, url)) return finish(new Response('Cross-site request refused.', { status: 403 }));
    for (const [m, re, fn] of routes) {
      if (m !== method) continue;
      const mt = path.match(re);
      if (!mt) continue;
      const S = await loadSettings(env);
      const { results: occasions } = await env.DB.prepare('SELECT * FROM occasions ORDER BY sort, id').all();
      const ctx = { env, request, url, S, occasions, today: todayIn(S.timezone), preview: isLocalHost(url) || testCheckoutAllowed(env, url), waitUntil: ctx0.waitUntil?.bind(ctx0) };
      return finish(await fn(ctx, ...mt.slice(1)));
    }
    const S = await loadSettings(env);
    const onCards = !!env.CARDS_HOST && url.hostname === env.CARDS_HOST; // the card line's own address keeps its own look on a 404
    return finish(htmlResponse(page({ S, env, url }, { title: 'Not found', noindex: true, ...(onCards ? { theme: 'heavenly' } : {}), body: html`<h1>We couldn\u2019t find that page</h1><p><a href="${onCards ? '/cards' : '/'}">${onCards ? 'Start a card' : 'Back to the home page'}</a></p>` }), 404));
  } catch (e) {
    console.error('request failed', url.pathname, e && e.stack || e);
    return finish(htmlResponse(page({ S: { store_name: 'Taylor-Made Milestones', business_tagline: '', card_line_short: 'Cards', card_line_name: 'Cards' } }, { title: 'Something went wrong', noindex: true, body: html`<h1>Something went wrong on our side</h1><p>Nothing was charged by this page. Please try again in a minute, or contact us.</p>` }), 500));
  }
}

export default {
  fetch: (request, env, ctx) => handle(request, env, ctx),
  scheduled: (event, env, ctx) => ctx.waitUntil(runScheduled(event, env))
};
