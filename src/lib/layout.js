import { html, raw, esc } from './util.js';
import { clarityIdFor, clarityMaskPath } from './clarity.js';
import { POLICY_PAGES } from "./policies.js";
import { bannerOccasion, pretty } from './dates.js';
import { isLocalHost } from './payments.js';
import { GROUPS } from './catalog-layout.js';

// Where links go. The card line has its own address (card_line_domain). Off a local host that address is where the card links lead;
// on localhost they stay on /cards so the preview works. When a page is served on the card line's own host, links back to the shop
// use the main domain (MAIN_HOST) so policies and contact live in one place. With no MAIN_HOST set they stay on the current host.
export function hostLinks(ctx) {
  const { S, env = {}, url } = ctx;
  if (!url) return { cards: '/cards', shop: (p) => p };
  const local = isLocalHost(url);
  const onCards = !!env.CARDS_HOST && url.hostname === env.CARDS_HOST;
  const domain = String(S.card_line_domain || '').trim();
  const offsite = !local && !onCards && /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(domain);
  const main = !local && onCards && /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(env.MAIN_HOST || '') ? `https://${env.MAIN_HOST}` : '';
  return { cards: offsite ? `https://${domain}/` : '/cards', shop: (p) => `${main}${p}`, offsite };
}

// The one public address of this site, for canonical links, Open Graph and the sitemap: the card line's host is its own address;
// on any other non-local host the main domain (MAIN_HOST) wins, so a workers.dev copy never competes with the real site.
export function siteOrigin(ctx) {
  const { env = {}, url } = ctx;
  if (!url) return '';
  if (isLocalHost(url) || (env.CARDS_HOST && url.hostname === env.CARDS_HOST)) return url.origin;
  return /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(env.MAIN_HOST || '') ? `https://${env.MAIN_HOST}` : url.origin;
}

// A JSON-LD block is data, not script, so the page's script-src 'self' does not touch it; "<" is escaped so no value can close the tag.
const ldBlock = (obj) => raw(`<script type="application/ld+json">${JSON.stringify(obj).replace(/</g, '\\u003c')}</script>`);

// Everything a page needs that comes from settings. The card line's name lives in settings only (card_line_*).
export function names(S) {
  return { cardName: S.card_line_name, cardShort: S.card_line_short, cardDomain: S.card_line_domain, biz: S.store_name };
}


// theme: 'heavenly' is the card line's own look (light only, own header and footer, heavenly.css). Everything else is the shop.
export function page(ctx, { title, body, theme = '', wide = false, admin = false, side = '', noindex = false, current = '', scripts = [], desc = '', lead = '', canonical = '', image = '', jsonld = null, ogType = 'website', fullTitle = '' }) {
  const docTitle = fullTitle || `${title} \u00b7 ${theme === 'heavenly' ? ctx.S.card_line_name : ctx.S.store_name}`;
  const S = ctx.S;
  const L = hostLinks(ctx);
  const heavenly = theme === 'heavenly' && !admin;
  // The shop menu: the page links plus the active product groups, in shop order. Wide screens show it in a row; phones get a Menu button. The card line's button is always showing.
  const at = (key) => (current === key ? raw(' aria-current="page"') : '');
  const links = admin ? '' : html`<a href="${L.shop('/')}"${at('home')}>Home</a>
      <a href="${L.shop('/shop')}"${at('shop')}>Shop All</a>
      ${GROUPS.filter((g) => g.active).map((g) => html`<a href="${L.shop('/shop#' + g.slug)}">${g.name}</a>`)}
      <a href="${L.shop('/contact')}"${at('contact')}>Contact Us</a>`;
  const nav = admin ? '' : html`<nav class="nav nav-wide" aria-label="Main">${links}</nav>
  <a class="nav-cards" href="${L.cards}"${at('cards')}>${S.card_line_short} ${raw('<span aria-hidden="true">&#8599;</span>')}</a>
  <details class="nav-menu"><summary>Menu</summary><nav class="nav" aria-label="Main menu">${links}</nav></details>`;
  const clarityId = admin ? '' : clarityIdFor(ctx.url);
  const preview = ctx.preview
    ? html`<div class="preview-flag">Local preview. Every order here is a TEST: nothing is charged.</div>` : '';
  const out = html`<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${docTitle}</title>${!admin && !noindex && !heavenly && canonical === '/' && ctx.url?.hostname === 'taylormademilestones.com' && ctx.url.pathname === '/' ? raw('\n<meta name="business-profile-verification" content="J0ZQfjZNSgAzKL6s_FJJmQL5aStopardxbjVdEU2b0Q">') : ''}
${desc ? html`<meta name="description" content="${desc}">` : ''}
<meta name="color-scheme" content="${heavenly ? 'light' : 'light dark'}">
${noindex || admin ? raw('<meta name="robots" content="noindex,nofollow">') : ''}
${canonical && !noindex && !admin ? seoTags(ctx, { title: docTitle, desc, canonical, image, ogType, siteName: heavenly ? S.card_line_name : S.store_name }) : ''}
${jsonld && !noindex && !admin ? (Array.isArray(jsonld) ? jsonld : [jsonld]).map(ldBlock) : ''}
${raw(heavenly ? '<link rel="icon" href="/img/logo/hh-icon.svg" type="image/svg+xml"><link rel="icon" href="/img/logo/hh-icon-32.png" sizes="32x32"><link rel="apple-touch-icon" href="/img/logo/hh-icon-180.png">' : '<link rel="icon" href="/img/logo/tmm-icon.svg" type="image/svg+xml"><link rel="icon" href="/img/logo/tmm-icon-32.png" sizes="32x32"><link rel="apple-touch-icon" href="/img/logo/tmm-icon-180.png">')}
<link rel="stylesheet" href="/css/fonts.css"><link rel="stylesheet" href="/css/tokens.css"><link rel="stylesheet" href="/css/app.css">${heavenly ? raw('<link rel="stylesheet" href="/css/heavenly.css">') : ''}${admin ? raw('<link rel="stylesheet" href="/css/admin.css">') : ''}
</head><body${heavenly ? raw(' class="heavenly"') : admin ? raw(` class="admin side-${side === 'hh' ? 'hh' : side === 'shop' ? 'shop' : 'tmm'}"`) : ''}>
<a class="skip" href="#main">Skip to the page</a>
${preview}
${heavenly ? heavenHeader(S, L) : html`<header class="top"><div class="top-in${admin ? '' : ' top-shop'}">
  <a class="brand" href="${admin ? '/admin' : L.shop('/')}" aria-label="${S.store_name}${admin ? ' admin' : ' home'}">${admin && side === 'hh' ? html`<img class="hh-logo" src="/img/logo/hh-wordmark.svg" alt="" width="143" height="40">` : html`<img class="logo" src="/img/logo/tmm-horizontal-on-dark.svg" alt="" width="146" height="44">`}</a>${nav}
</div></header>`}
${lead}
<main id="main"${wide ? raw(' class="wide"') : ''}${!admin && clarityMaskPath(ctx.url?.pathname) ? raw(' data-clarity-mask="true"') : ''}>${body}</main>
${heavenly ? heavenFooter(S, L) : html`<footer class="band"><div class="in">
  <p><b>${S.store_name}</b>. ${S.business_tagline}</p>
  <p>${raw(POLICY_PAGES.map((p) => `<a href="${esc(L.shop(p.path))}">${esc(p.label)}</a>`).join(' · '))} · <a href="${L.shop('/contact')}">Contact</a> · <a href="/order/find">Find my order</a></p>
  <p><a href="${L.shop('/custom')}">Make Something Custom</a></p>
  <p class="small on-band">${S.card_line_name} is a line of cards by ${S.store_name}.</p>
</div></footer>`}
${raw((admin || scripts.includes('/js/upload.js') ? ['/js/heic.js', ...scripts] : scripts).map((s) => `<script src="${esc(s)}" defer></script>`).join(''))}${!admin && clarityId ? raw(`<script src="/js/clarity.js" data-clarity-id="${esc(clarityId)}" defer></script>`) : ''}
</body></html>`;
  return out.toString();
}

function seoTags(ctx, { title, desc, canonical, image, ogType, siteName }) {
  const url = /^https?:\/\//.test(canonical) ? canonical : `${siteOrigin(ctx)}${canonical}`;
  const img = image ? (/^https?:\/\//.test(image) ? image : `${siteOrigin(ctx)}${image}`) : '';
  return html`<link rel="canonical" href="${url}">
<meta property="og:type" content="${ogType}"><meta property="og:title" content="${title}"><meta property="og:url" content="${url}"><meta property="og:site_name" content="${siteName}">${desc ? html`<meta property="og:description" content="${desc}">` : ''}${img ? html`<meta property="og:image" content="${img}">` : ''}`;
}

// The card line's own header: a wordmark, a small line back to the shop, and three links. No shop menu.
function heavenHeader(S, L) {
  const home = L.cards; // '/cards' here, the card line's own address in production
  const at = (hash) => `${home}${hash}`;
  return html`<header class="hh-top"><div class="hh-top-in">
  <div class="hh-id"><a class="hh-word" href="${home}"><img class="hh-logo" src="/img/logo/hh-wordmark.svg" alt="${S.card_line_name}" width="143" height="40"></a>
  <a class="hh-by" href="${L.shop('/')}">by ${S.store_name}</a></div>
  <nav class="hh-nav" aria-label="Main"><a href="${at('#how')}">How it works</a><a href="${at('#price')}">Price</a><a class="hh-start" href="${at('#occasions')}">Start a card</a></nav>
</div></header>`;
}

function heavenFooter(S, L) {
  return html`<footer class="hh-foot"><div class="in">
  <p class="hh-foot-word">${S.card_line_name}</p>
  <p>${raw(POLICY_PAGES.map((p) => `<a href="${esc(L.shop(p.path))}">${esc(p.label)}</a>`).join(' · '))} · <a href="${L.shop('/shop')}">Shop</a> · <a href="${L.shop('/contact')}">Contact</a> · <a href="/order/find">Find my order</a></p>
  <p class="small">${S.card_line_name} is a line of cards by <a href="${L.shop('/')}">${S.store_name}</a>.</p>
</div></footer>`;
}

export function htmlResponse(str, status = 200, headers = {}) {
  return new Response(str, { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', ...headers } });
}

// The seasonal banner: plain facts about the next holiday and its cutoff. No countdowns, no urgency words.
export function bannerHtml(ctx) {
  const S = ctx.S;
  if (S.banner_enabled !== '1') return '';
  if (S.banner_override) return html`<div class="band-promo">${S.banner_override}</div>`;
  const b = bannerOccasion(ctx.occasions, ctx.today);
  if (!b) return '';
  const { o, s } = b;
  const text = s.pastCutoff
    ? html`${o.name} is ${pretty(s.date)}. Orders placed now may arrive after it. <a href="${hostLinks(ctx).shop('/contact')}">Ask us before you order</a>.`
    : html`${o.name} cards: order by ${pretty(s.orderBy)} so it can be mailed in time for ${pretty(s.date)}. <a href="${hostLinks(ctx).cards}">${S.card_line_short} cards</a>`;
  return html`<div class="band-promo">${text}</div>`;
}

export const flash = (kind, msg) => html`<div class="notice ${kind}" role="${kind === 'error' ? 'alert' : 'status'}"><p>${msg}</p></div>`;
