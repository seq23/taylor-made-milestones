// Search landing pages (panel: search-landing-panel.md). Each page is DATA in landing-content.js; this file is the one renderer,
// the JSON-LD builder and the helpers the sitemap, llms.txt and IndexNow list read, so a page can never be in one and not the others.
// Prices come from Settings, order-by dates from the same dates code as the home page, item facts from the items table.
import { html, raw, esc, money } from './util.js';
import { page, hostLinks, siteOrigin } from './layout.js';
import { occasionStatus, pretty } from './dates.js';
import { HH_PAGES, TMM_PAGES } from './landing-content.js';

export const AUTHOR = 'Brittny Taylor';
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const longDate = (d) => { const [y, m, dd] = d.split('-').map(Number); return `${dd} ${MONTHS[m - 1]} ${y}`; };

export const pagesFor = (site) => (site === 'tmm' ? TMM_PAGES : HH_PAGES);
export const findPage = (site, slug) => pagesFor(site).find((p) => p.slug === slug);
export const landingPaths = (site) => pagesFor(site).map((p) => `/${p.slug}`);
export const landingMeta = (site) => pagesFor(site).map((p) => ({ path: `/${p.slug}`, title: p.title, updated: p.updated }));

// [text](/path) is a link on this host; [text](tmm:/path) is a link on the shop's host. Everything else is escaped text.
function inline(ctx, s) {
  const L = hostLinks(ctx);
  const cardsOrigin = ctx.env.CARDS_HOST && !/^(localhost|127\.)/.test(ctx.url.hostname) ? `https://${ctx.env.CARDS_HOST}` : '';
  return raw(esc(s).replace(/\[([^\]]+)\]\((?:(https:\/\/[a-z0-9.\-]+\/[a-z0-9\-/]*)|(tmm:|hh:)?(\/[a-z0-9\-/?=&;]*))\)/g, (_, t, ext, pre, path) => {
    if (ext) return `<a href="${ext}" rel="noopener">${t}</a>`;
    if (pre === 'tmm:') return `<a href="${esc(L.shop(path))}">${t}</a>`;
    if (pre === 'hh:') return `<a href="${esc(cardsOrigin + path)}">${t}</a>`;
    return `<a href="${path}">${t}</a>`;
  }));
}
const para = (ctx, s) => html`<p>${inline(ctx, s)}</p>`;

// Where the Start-a-card button goes: the page's own occasion, or "just because" when a holiday's order-by date has passed.
export function ctaSlug(ctx, p) {
  const o = ctx.occasions.find((x) => x.slug === p.occ && x.active);
  if (!o) return 'just-because';
  const st = occasionStatus(o, ctx.today);
  if (st.holiday && st.pastCutoff && p.fallbackOcc !== null) return p.fallbackOcc || 'just-because';
  return o.slug;
}

function orderByTable(ctx, slugs) {
  const rows = slugs.map((slug) => {
    const o = ctx.occasions.find((x) => x.slug === slug && x.active);
    if (!o) return null;
    const st = occasionStatus(o, ctx.today);
    if (!st.holiday) return html`<tr><th scope="row">${o.name}</th><td>Any day of the year</td><td>Any day of the year</td></tr>`;
    return html`<tr><th scope="row">${o.name}</th><td>${pretty(st.date)}</td><td>${st.pastCutoff ? 'Past it: a card ordered now may arrive after the day' : pretty(st.orderBy)}</td></tr>`;
  }).filter(Boolean);
  if (!rows.length) return '';
  return html`<div class="lp-scroll"><table class="lp-table"><thead><tr><th scope="col">Day</th><th scope="col">Next date</th><th scope="col">Order by</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

function table(ctx, t) {
  return html`<div class="lp-scroll"><table class="lp-table"><thead><tr>${t.head.map((h) => html`<th scope="col">${h}</th>`)}</tr></thead><tbody>${t.rows.map((r) => html`<tr>${r.map((c, i) => (i === 0 ? html`<th scope="row">${inline(ctx, c)}</th>` : html`<td>${inline(ctx, c)}</td>`))}</tr>`)}</tbody></table></div>`;
}

function sectionHtml(ctx, s) {
  return html`<section><h2>${s.h}</h2>${s.lead ? html`<p class="lp-one"><b>${inline(ctx, s.lead)}</b></p>` : ''}${(s.p || []).map((x) => para(ctx, x))}${s.list ? html`<ul>${s.list.map((x) => html`<li>${inline(ctx, x)}</li>`)}</ul>` : ''}${s.table ? table(ctx, s.table) : ''}${s.orderBy ? orderByTable(ctx, s.orderBy) : ''}</section>`;
}

function sampleHtml(p) {
  if (!p.sample) return '';
  return html`<section><h2>A sample card</h2><figure class="lp-sample"><figcaption>Sample, for an invented family. It is not a real customer\u2019s card.</figcaption>${p.sample.map(([v, t]) => html`<p class="lp-turn ${v}">${t}</p>`)}<p class="lp-back">Written with love by a friend, imagining a conversation. A keepsake drafted with AI from memories the sender shared.</p></figure></section>`;
}

// Facts for the shop pages, read from the items table so a price or turnaround she edits shows here the same minute.
export async function itemFacts(env, slugs) {
  const out = {};
  for (const slug of slugs) {
    const it = await env.DB.prepare('SELECT slug, name, kind, config_json, lead_days FROM items WHERE slug=? AND active=1').bind(slug).first();
    if (!it) continue;
    let cfg = {}; try { cfg = JSON.parse(it.config_json || '{}'); } catch { cfg = {}; }
    const line = (cfg.lines || [])[0] || {};
    out[slug] = { slug, name: it.name, kind: it.kind, lead: it.lead_days, from: Number.isInteger(cfg.from?.cents) && cfg.from.cents > 0 ? cfg.from.cents : 0, unit: line.unit_cents || 0, tiers: line.tiers || [], deltas: (line.options || []).map((o) => o.delta_cents || 0) };
  }
  return out;
}
const priceWords = (f) => (!f ? '' : f.kind === 'quote' ? (f.from ? `from ${money(f.from)}, exact price quoted for your date and count` : 'quoted for your date and count') : f.tiers.length ? f.tiers.map((t) => `${t.qty} for ${money(t.cents)}`).join(', ') : `${money(f.unit)}${f.deltas.some((d) => d > 0) ? ' and up' : ''}`);

function jsonld(ctx, p, o, url, facts) {
  const S = ctx.S;
  const hh = p.site === 'hh';
  const org = { '@type': 'Organization', name: S.store_name, url: hh ? o : siteOrigin(ctx) };
  const out = [];
  if (p.ld.includes('Article')) out.push({ '@context': 'https://schema.org', '@type': 'Article', headline: p.h1, description: p.meta, datePublished: p.published, dateModified: p.updated, author: { '@type': 'Person', name: AUTHOR, worksFor: { '@type': 'Organization', name: S.store_name } }, publisher: org, mainEntityOfPage: url, inLanguage: 'en-US', speakable: { '@type': 'SpeakableSpecification', cssSelector: ['.lp-answer'] } });
  if (p.ld.includes('FAQPage')) out.push({ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: p.faq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) });
  if (p.howto) out.push({ '@context': 'https://schema.org', '@type': 'HowTo', name: p.howto.name, step: p.howto.steps.map((t, i) => ({ '@type': 'HowToStep', position: i + 1, text: t })) });
  if (p.ld.includes('Product') && hh) out.push({ '@context': 'https://schema.org', '@type': 'Product', name: `${S.card_line_name} keepsake card`, description: 'A keepsake greeting card written from the memories the sender shares, drafted with AI and edited by the sender, printed and mailed in the United States. A gift from the sender, never the real words of the person who died.', brand: { '@type': 'Brand', name: S.card_line_name }, image: `${o}/img/logo/hh-icon-180.png`, offers: { '@type': 'Offer', price: (Number(S.card_price_1) / 100).toFixed(2), priceCurrency: 'USD', availability: 'https://schema.org/InStock', url: `${o}/` } });
  if (!hh) {
    for (const slug of p.items || []) {
      const f = facts[slug]; if (!f) continue;
      if (p.ld.includes('Product') && f.kind === 'checkout' && !f.tiers.length && f.unit) out.push({ '@context': 'https://schema.org', '@type': 'Product', name: f.name, brand: { '@type': 'Brand', name: S.store_name }, offers: { '@type': 'Offer', price: (f.unit / 100).toFixed(2), priceCurrency: 'USD', availability: 'https://schema.org/InStock', url: `${o}/shop/${slug}` } });
    }
    if (p.ld.includes('Service')) out.push({ '@context': 'https://schema.org', '@type': 'Service', name: p.h1, serviceType: p.serviceType, provider: { '@type': 'Organization', name: S.store_name, url: o }, areaServed: 'Greater Memphis Area, TN' });
  }
  const crumbs = [['Home', `${o}/`]];
  if (p.hub) crumbs.push([findPage(p.site, p.hub).h1, `${o}/${p.hub}`]);
  crumbs.push([p.h1, url]);
  out.push({ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: crumbs.map(([name, item], i) => ({ '@type': 'ListItem', position: i + 1, name, item })) });
  return out;
}

export async function renderLanding(ctx, site, slug) {
  const p = findPage(site, slug);
  if (!p) return null;
  const { S } = ctx;
  const hh = site === 'hh';
  const L = hostLinks(ctx);
  const o = hh ? (ctx.env.CARDS_HOST && !/^(localhost|127\.)/.test(ctx.url.hostname) ? `https://${ctx.env.CARDS_HOST}` : siteOrigin(ctx)) : siteOrigin(ctx);
  const url = `${o}/${p.slug}`;
  const facts = hh ? {} : await itemFacts(ctx.env, p.items || []);
  // A retired product must never be where the button goes: use the next one on the page still on sale, else the custom request form.
  const ctaItem = hh ? '' : [p.cta.item, ...(p.items || [])].find((s) => facts[s]);
  const cta = hh ? `/cards/new?o=${ctaSlug(ctx, p)}` : L.shop(ctaItem ? `/shop/${ctaItem}` : '/custom');
  const ctaLabel = hh || ctaItem ? p.ctaLabel : 'Tell us what you need';
  const sections = p.sections.map((s) => s.itemsTable ? factsSection(ctx, s, facts) : sectionHtml(ctx, s));
  const season = p.season ? seasonLine(ctx, p.season) : '';
  const honesty = hh ? html`<p class="small lp-honest">The card is a gift from you, never their real words. The words are drafted with AI from the memories you share, and you edit every line. <a href="${L.shop('/ai')}">How we use AI</a>.</p>` : html`<p class="small lp-honest">You see a proof first. Nothing is printed until you check the names and dates and say yes.</p>`;
  const related = (p.related || []).map((r) => findPage(site, r)).filter(Boolean);
  const body = html`<article class="lp">
<p class="hh-kicker">${p.kicker}</p>
<h1>${p.h1}</h1>
<p class="lp-answer">${inline(ctx, p.answer)}</p>
<p class="lp-cta"><a class="btn" href="${cta}">${ctaLabel}</a></p>
${honesty}
${season ? html`<p class="small">${season}</p>` : ''}
${sections}
${sampleHtml(p)}
<section><h2>Questions people ask</h2>${p.faq.map(([q, a]) => html`<h3>${q}</h3><p>${inline(ctx, a)}</p>`)}</section>
<p class="lp-cta"><a class="btn" href="${cta}">${ctaLabel}</a></p>
${honesty}
${related.length ? html`<nav class="lp-related" aria-label="More to read"><h2>More to read</h2><ul>${related.map((r) => html`<li><a href="/${r.slug}">${r.h1}</a></li>`)}</ul></nav>` : ''}
<p class="small lp-by">Written by ${AUTHOR}, ${S.store_name}. Published ${longDate(p.published)}. Updated ${longDate(p.updated)}.</p>
</article>`;
  return page(ctx, { title: p.h1, fullTitle: p.title, desc: p.meta, canonical: url, jsonld: jsonld(ctx, p, o, url, facts), body, theme: hh ? 'heavenly' : '', ogType: 'article' });
}

function seasonLine(ctx, slug) {
  const o = ctx.occasions.find((x) => x.slug === slug && x.active);
  if (!o) return '';
  const st = occasionStatus(o, ctx.today);
  if (!st.holiday) return '';
  return st.pastCutoff ? `The next ${o.name} is ${pretty(st.date)}. A card ordered now may arrive after it.` : `${o.name} is ${pretty(st.date)}. Order by ${pretty(st.orderBy)} so it can be mailed in time.`;
}

function factsSection(ctx, s, facts) {
  const rows = s.itemsTable.map((slug) => facts[slug]).filter(Boolean);
  if (!rows.length) return '';
  const L = hostLinks(ctx);
  return html`<section><h2>${s.h}</h2>${s.lead ? html`<p class="lp-one"><b>${inline(ctx, s.lead)}</b></p>` : ''}<div class="lp-scroll"><table class="lp-table"><thead><tr><th scope="col">Item</th><th scope="col">Price</th><th scope="col">Days to make</th></tr></thead><tbody>${rows.map((f) => html`<tr><th scope="row"><a href="${L.shop(`/shop/${f.slug}`)}">${f.name}</a></th><td>${priceWords(f)}</td><td>${f.kind === 'quote' ? 'Tell us your date' : `${f.lead} days`}</td></tr>`)}</tbody></table></div>${(s.p || []).map((x) => para(ctx, x))}</section>`;
}
