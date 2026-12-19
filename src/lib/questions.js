// Question pages written by the search-loop engine (seq23/search-loop). The engine commits each page as a file,
// public/_q/<hh|tmm>/questions/<slug>/index.html, and public/_q/<site>/index.json lists them (scripts/search-loop-prep.mjs).
// The Worker serves a page only on the host that owns it, inside this site's own header, footer and theme: it takes the
// engine's title, description, structured data and <article> and drops the rest. Any read that fails is "no page", never a half page.
// The /_q/ folder itself is never served as files (wrangler.toml run_worker_first), so a page has exactly one address per site.
export const SLUG = /^[a-z0-9][a-z0-9-]{0,100}$/;
const cardsHost = (ctx) => !!ctx.env.CARDS_HOST && ctx.url.hostname === ctx.env.CARDS_HOST;
export const questionSite = (ctx) => (cardsHost(ctx) ? 'hh' : 'tmm');

async function asset(ctx, path) {
  try {
    if (!ctx.env.ASSETS?.fetch) return null;
    const r = await ctx.env.ASSETS.fetch(new URL(path, 'https://assets.local'));
    return r.ok ? r : null;
  } catch { return null; }
}

// [{slug, title, lastmod}] for this host's site. An unreadable or malformed list is an empty list.
export async function questionList(ctx) {
  const r = await asset(ctx, `/_q/${questionSite(ctx)}/index.json`);
  if (!r) return [];
  try {
    const j = await r.json();
    return (Array.isArray(j.pages) ? j.pages : [])
      .filter((p) => p && SLUG.test(String(p.slug)) && typeof p.title === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(String(p.lastmod)))
      .map((p) => ({ slug: p.slug, title: p.title, lastmod: p.lastmod }));
  } catch { return []; }
}

const unesc = (s) => s.replace(/&(amp|lt|gt|quot|#39|apos);/g, (m, n) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", apos: "'" }[n]));

// Only a page that has a title, a description and an article is a page. JSON-LD that does not parse is left out, not fatal.
export async function questionPage(ctx, slug) {
  if (!SLUG.test(slug)) return null;
  const r = await asset(ctx, `/_q/${questionSite(ctx)}/questions/${slug}/`);
  if (!r) return null;
  let h;
  try { h = await r.text(); } catch { return null; }
  const title = h.match(/<title>([^<]+)<\/title>/)?.[1];
  const desc = h.match(/<meta content="([^"]*)" name="description"\/?>/)?.[1];
  const article = h.match(/<article class="search-loop-page">([\s\S]*?)<\/article>/)?.[1];
  if (!title || !desc || !article || !article.includes('<h1>')) return null;
  let ld = null;
  try { const m = h.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/); ld = m ? JSON.parse(m[1]) : null; } catch { ld = null; }
  return { title: unesc(title), desc: unesc(desc), article, ld };
}
