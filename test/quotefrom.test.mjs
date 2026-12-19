// Quote-only items can show a "from" price and stay a request: the shop tile, the product page, the search data and the admin form.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, req, login, text, disposeAll } from './helper.mjs';
import { handle } from '../src/index.js';

after(disposeAll);
const TMM = 'https://taylormademilestones.com';
const ld = (h) => [...h.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
const mk = () => makeEnv({ MAIN_HOST: 'taylormademilestones.com', CARDS_HOST: 'heavenlyhello.co' });
const edit = async (env, cookie, slug, extra) => {
  const it = await env.DB.prepare('SELECT * FROM items WHERE slug=?').bind(slug).first();
  const fd = new FormData();
  for (const [k, v] of Object.entries({ name: it.name, category: it.category, blurb: it.blurb, mode: 'quote', kind: 'quote', lead_days: '7', active: '1', ...extra })) fd.set(k, v);
  return req(env, 'POST', `/admin/products/${it.id}`, { cookie, form: fd });
};
const cfgOf = async (env, slug) => JSON.parse((await env.DB.prepare('SELECT config_json FROM items WHERE slug=?').bind(slug).first()).config_json);

test('a "from" price on a quote item shows on the tile and the page, becomes search data, and the item is still a request', async () => {
  const env = await mk(); const cookie = await login(env);
  assert.equal((await edit(env, cookie, 'funeral-programs', { from_price: '155', from_note: '50 programs, design included; more quoted' })).status, 303);
  assert.deepEqual((await cfgOf(env, 'funeral-programs')).from, { cents: 15500, note: '50 programs, design included; more quoted' });
  const shop = await text(await req(env, 'GET', '/shop', { origin: TMM }));
  assert.match(shop.slice(shop.indexOf('/shop/funeral-programs')), /from \$155/);
  const pageRes = await req(env, 'GET', '/shop/funeral-programs', { origin: TMM }); const page = await text(pageRes);
  assert.match(page, /from \$155<\/span><\/b> \u00b7 50 programs, design included; more quoted/);
  assert.match(page, /Ask for a quote/); assert.match(page, /Nothing is charged until you agree/);
  const p = ld(page).find((x) => x['@type'] === 'Product');
  assert.equal(p.offers['@type'], 'AggregateOffer'); assert.equal(p.offers.lowPrice, '155.00'); assert.equal(p.offers.priceCurrency, 'USD');
  // still orderable: the request goes through the quote flow and nobody is charged
  const d = await (await handle(new Request('http://localhost/api/draft', { method: 'POST', headers: { origin: 'http://localhost' }, body: JSON.stringify({ item: 'funeral-programs' }) }), env, {})).json();
  const r = await req(env, 'POST', '/shop/funeral-programs', { form: { draft: d.draft, token: d.token, name: 'Jordan Demo', email: 'jordan@example.com', notes: '75 programs', need_by: '' } });
  assert.equal(r.status, 303);
  const row = await env.DB.prepare('SELECT stage, total_cents FROM orders WHERE public_id=?').bind(d.draft).first();
  assert.deepEqual(row, { stage: 'quote_requested', total_cents: 0 });
});

test('a quote item with no "from" price still has no offer (nothing invented); clearing the field removes it', async () => {
  const env = await mk(); const cookie = await login(env);
  const noOffer = async () => ld(await text(await req(env, 'GET', '/shop/party-decor', { origin: TMM }))).find((x) => x['@type'] === 'Product').offers;
  assert.equal(await noOffer(), undefined);
  await edit(env, cookie, 'party-decor', { from_price: '65' });
  assert.equal((await noOffer()).lowPrice, '65.00');
  await edit(env, cookie, 'party-decor', { from_price: '' });
  assert.equal(await noOffer(), undefined); assert.equal((await cfgOf(env, 'party-decor')).from, null);
});

test('a bad "from" price is refused and nothing changes; a priced item never keeps an old "from"', async () => {
  const env = await mk(); const cookie = await login(env);
  await edit(env, cookie, 'custom-outfits', { from_price: '65' });
  for (const bad of ['abc', '0', '-5', '99999999']) assert.equal((await edit(env, cookie, 'custom-outfits', { from_price: bad })).status, 400, bad);
  assert.equal((await cfgOf(env, 'custom-outfits')).from.cents, 6500, 'unchanged after refusals');
  await edit(env, cookie, 'custom-outfits', { mode: 'single', price: '40' });
  assert.equal((await cfgOf(env, 'custom-outfits')).from, null);
});

test('a "from" note is escaped, and a damaged stored value shows no price rather than a wrong one', async () => {
  const env = await mk(); const cookie = await login(env);
  await edit(env, cookie, 'memorial-keepsake-set', { from_price: '25', from_note: '<script>alert(1)</script>' });
  const page = await text(await req(env, 'GET', '/shop/memorial-keepsake-set', { origin: TMM }));
  assert.ok(!page.includes('<script>alert(1)</script>')); assert.match(page, /&lt;script&gt;/);
  for (const bad of [{ cents: '25' }, { cents: -1 }, { cents: 0 }, 'x', null]) {
    await env.DB.prepare("UPDATE items SET config_json=json_set(config_json,'$.from',json(?)) WHERE slug='memorial-keepsake-set'").bind(JSON.stringify(bad)).run();
    const h = await text(await req(env, 'GET', '/shop/memorial-keepsake-set', { origin: TMM }));
    assert.doesNotMatch(h, /class="from-line"/); assert.equal(ld(h).find((x) => x['@type'] === 'Product').offers, undefined);
  }
});

test('the funeral programs page says "from" with the price once Brittny sets it', async () => {
  const env = await mk(); const cookie = await login(env);
  await edit(env, cookie, 'funeral-programs', { from_price: '155' });
  const h = await text(await req(env, 'GET', '/funeral-programs-memphis', { origin: TMM }));
  assert.match(h, /from \$155, exact price quoted for your date and count/);
});

test('live from-price script: sets only quote items with no "from" yet, never overwrites hers, never a priced item, a second run changes nothing', async () => {
  const { plan, FROM, UPDATE_SQL } = await import('../scripts/set-from-prices-prod.mjs');
  const row = (slug, kind, cfg) => ({ slug, kind, config_json: JSON.stringify(cfg) });
  const rows = [row('funeral-programs', 'quote', { lines: [] }), row('memorial-keepsake-set', 'quote', { lines: [], from: { cents: 3000, note: 'hers' } }),
    row('photo-magnets', 'checkout', { lines: [{ unit_cents: 1200 }] }), { slug: 'party-decor', kind: 'quote', config_json: '{not json' }];
  const p = Object.fromEntries(plan(rows).map((x) => [x.slug, x]));
  assert.deepEqual(p['funeral-programs'].set, { cents: 15500, note: '50 programs, design included; more quoted' });
  assert.match(p['memorial-keepsake-set'].skip, /already/); assert.match(p['photo-magnets'].skip, /priced/);
  assert.match(p['party-decor'].skip, /unreadable/); assert.match(p['custom-outfits'].skip, /not in the shop/);
  assert.equal(FROM.length, 5);
  // the same SQL the script runs, against the real test database: it sets, and a second run changes nothing
  const env = await mk(); const sql = UPDATE_SQL;
  await env.DB.prepare(sql).bind(JSON.stringify({ cents: 15500, note: 'x' }), 'funeral-programs').run();
  await env.DB.prepare(sql).bind(JSON.stringify({ cents: 99900, note: 'y' }), 'funeral-programs').run();
  assert.equal((await cfgOf(env, 'funeral-programs')).from.cents, 15500);
  await env.DB.prepare(sql).bind(JSON.stringify({ cents: 1, note: 'z' }), 'photo-magnets').run();
  await env.DB.prepare("UPDATE items SET kind='checkout', config_json='{}' WHERE slug='party-decor'").run();
  await env.DB.prepare(sql).bind(JSON.stringify({ cents: 1, note: 'z' }), 'party-decor').run();
  assert.equal((await cfgOf(env, 'party-decor')).from, undefined, 'a priced item is never touched');
});
