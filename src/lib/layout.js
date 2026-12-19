import { html, raw, esc } from './util.js';
import { POLICY_PAGES } from "./policies.js";
import { bannerOccasion, pretty } from './dates.js';

// Everything a page needs that comes from settings. The card line's name lives in settings only (card_line_*).
export function names(S) {
  return { cardName: S.card_line_name, cardShort: S.card_line_short, cardDomain: S.card_line_domain, biz: S.store_name };
}

const monogram = (S) => (S.store_name || 'T').trim().charAt(0).toUpperCase();

export function page(ctx, { title, body, heaven = false, wide = false, admin = false, noindex = false, current = '', scripts = [], desc = '', lead = '' }) {
  const S = ctx.S;
  const nav = admin ? '' : html`<nav class="nav" aria-label="Main">
      <a href="/shop"${current === 'shop' ? raw(' aria-current="page"') : ''}>Shop</a>
      <a href="/cards"${current === 'cards' ? raw(' aria-current="page"') : ''}>${S.card_line_short}</a>
      <a href="/contact"${current === 'contact' ? raw(' aria-current="page"') : ''}>Contact</a>
      <a class="btn nav-cta" href="/custom"${current === 'custom' ? raw(' aria-current="page"') : ''}>Make Something Custom</a></nav>`;
  const preview = ctx.preview
    ? html`<div class="preview-flag">Local preview. Prices are samples and every order here is a TEST: nothing is charged.</div>` : '';
  const out = html`<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} · ${S.store_name}</title>
${desc ? html`<meta name="description" content="${desc}">` : ''}
<meta name="color-scheme" content="light dark">
${noindex || admin ? raw('<meta name="robots" content="noindex,nofollow">') : ''}
<link rel="stylesheet" href="/css/fonts.css"><link rel="stylesheet" href="/css/tokens.css"><link rel="stylesheet" href="/css/app.css">
</head><body${heaven ? raw(' class="heaven"') : ''}>
<a class="skip" href="#main">Skip to the page</a>
${preview}
<header class="top"><div class="top-in">
  <a class="brand" href="${admin ? '/admin' : '/'}" aria-label="${S.store_name}${admin ? ' admin' : ' home'}"><span class="mono" aria-hidden="true">${monogram(S)}</span>
  <span class="mark"><b>Taylor-Made</b><span>Milestones</span></span></a>${nav}
</div></header>
${lead}
<main id="main"${wide ? raw(' class="wide"') : ''}>${body}</main>
<footer class="band"><div class="in">
  <p><b>${S.store_name}</b>. ${S.business_tagline}</p>
  <p>${raw(POLICY_PAGES.map((p) => `<a href="${p.path}">${esc(p.label)}</a>`).join(' · '))} · <a href="/contact">Contact</a></p>
  <p class="small on-band">${S.card_line_name} is a line of cards by ${S.store_name}.</p>
</div></footer>
${raw(scripts.map((s) => `<script src="${esc(s)}" defer></script>`).join(''))}
</body></html>`;
  return out.toString();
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
    ? html`${o.name} is ${pretty(s.date)}. Orders placed now may arrive after it. <a href="/cards">Choose a different occasion</a> or order anyway.`
    : html`${o.name} cards: order by ${pretty(s.orderBy)} so it can be mailed in time for ${pretty(s.date)}. <a href="/cards">${S.card_line_short} cards</a>`;
  return html`<div class="band-promo">${text}</div>`;
}

export const flash = (kind, msg) => html`<div class="notice ${kind}" role="${kind === 'error' ? 'alert' : 'status'}"><p>${msg}</p></div>`;
