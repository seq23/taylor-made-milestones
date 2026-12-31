// Question pages from the search-loop engine (seq23/search-loop): served per host, fail closed, listed in the sitemap and llms.txt,
// and the two configs and callers are set up the way her ruling says (friend tier, slow, own cron minute).
import { fileURLToPath } from 'node:url';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { makeEnv, req, text, disposeAll } from './helper.mjs';
import { buildIndex, reservedFor } from '../scripts/search-loop-prep.mjs';

after(disposeAll);
const HH = 'https://heavenlyhello.co';
const TMM = 'https://taylormademilestones.com';
const ROOT = fileURLToPath(new URL('../', import.meta.url));

const pageHtml = (title, { ld = true } = {}) => `<!doctype html><html lang="en"><head><title>${title}</title><meta content="A plain answer." name="description"/>` +
  (ld ? `<script type="application/ld+json">{"@context":"https://schema.org","@type":"Article","headline":"${title}"}</script>` : '<script type="application/ld+json">{not json</script>') +
  `</head><body><nav>engine menu</nav><article class="search-loop-page"><h1>${title}</h1><p class="direct-answer">Yes.</p></article></body></html>`;

// A fake static-assets binding: path -> body (string) or an Error to throw or a status.
const assets = (files) => ({ fetch: async (url) => {
  const f = files[new URL(url).pathname];
  if (f instanceof Error) throw f;
  if (f === undefined) return new Response('nope', { status: 404 });
  if (typeof f === 'number') return new Response('x', { status: f });
  return new Response(f, { status: 200 });
} });
const idx = (site, pages) => ({ [`/_q/${site}/index.json`]: JSON.stringify({ pages }) });
const hhEnv = (files) => makeEnv({ CARDS_HOST: 'heavenlyhello.co', MAIN_HOST: 'taylormademilestones.com', ASSETS: assets(files) });
const get = async (env, p, o) => { const r = await req(env, 'GET', p, { origin: o }); return [r, await text(r)]; };

const FILES = {
  ...idx('hh', [{ slug: 'what-to-write', title: 'What do I write?', lastmod: '2026-12-20' }]),
  '/_q/hh/questions/what-to-write/': pageHtml('What do I write?'),
  ...{ '/_q/tmm/index.json': JSON.stringify({ pages: [{ slug: 'tray-size', title: 'What size tray?', lastmod: '2026-12-21' }] }) },
  '/_q/tmm/questions/tray-size/': pageHtml('What size tray?'),
};

test('a question page is served on its own host in the site chrome, with title, meta, canonical and JSON-LD', async () => {
  const env = await hhEnv(FILES);
  const [r, t] = await get(env, '/questions/what-to-write/', HH);
  assert.equal(r.status, 200);
  assert.ok(t.includes('<title>What do I write?</title>'));
  assert.ok(t.includes('name="description"') && t.includes('A plain answer.'));
  assert.ok(t.includes('rel="canonical" href="https://heavenlyhello.co/questions/what-to-write/"'));
  assert.ok(t.includes('"@type":"Article"'));
  assert.ok(t.includes('<div class="lp"><h1>What do I write?</h1>'));
  assert.ok(!t.includes('engine menu'), 'the engine menu is dropped');
  const [r2, t2] = await get(env, '/questions/tray-size/', TMM);
  assert.equal(r2.status, 200);
  assert.ok(t2.includes('What size tray?'));
});

test('a page never shows on the other host, and the raw /_q/ folder is never a public address', async () => {
  const env = await hhEnv(FILES);
  assert.equal((await get(env, '/questions/tray-size/', HH))[0].status, 404, 'a TMM page is not on HH');
  assert.equal((await get(env, '/questions/what-to-write/', TMM))[0].status, 404, 'an HH page is not on TMM');
  for (const p of ['/_q/hh/index.json', '/_q/hh/questions/what-to-write/', '/_q/tmm/index.json']) {
    const r = (await get(env, p, HH))[0];
    assert.notEqual(r.status, 200, p);
  }
  const wr = fs.readFileSync(ROOT + 'wrangler.toml', 'utf8');
  assert.match(wr, /run_worker_first\s*=\s*\[[^\]]*"\/_q\/\*"/);
});

test('a bad slug, a missing page or a broken read is a 404 or an empty list, never a 500 or a half page', async () => {
  const env = await hhEnv({ ...FILES, '/_q/hh/questions/no-article/': '<title>T</title><meta content="d" name="description"/>', '/_q/hh/questions/bad-ld/': pageHtml('Bad ld', { ld: false }), '/_q/hh/questions/boom/': new Error('r2 down'), '/_q/hh/questions/server-err/': 500 });
  for (const s of ['..%2Fx', 'UPPER', 'a.b', 'missing', 'no-article', 'boom', 'server-err', 'x'.repeat(200)]) {
    const [r] = await get(env, `/questions/${s}/`, HH);
    assert.equal(r.status, 404, s);
  }
  const [r, t] = await get(env, '/questions/bad-ld/', HH);
  assert.equal(r.status, 200, 'JSON-LD that does not parse is left out, the page still stands');
  assert.ok(!t.includes('not json'));
  const noBinding = await makeEnv({ CARDS_HOST: 'heavenlyhello.co', ASSETS: undefined });
  assert.equal((await get(noBinding, '/questions/what-to-write/', HH))[0].status, 404);
  assert.equal((await get(noBinding, '/questions/', HH))[0].status, 404);
  assert.equal((await get(noBinding, '/sitemap.xml', HH))[0].status, 200);
});

test('/questions/ lists this host\u2019s pages only and is a 404 when there are none or the list is malformed', async () => {
  const env = await hhEnv(FILES);
  const [r, t] = await get(env, '/questions/', HH);
  assert.equal(r.status, 200);
  assert.ok(t.includes('/questions/what-to-write/') && !t.includes('tray-size'));
  for (const bad of ['not json', '{"pages":"x"}', JSON.stringify({ pages: [{ slug: '../x', title: 't', lastmod: '2026-01-01' }, { slug: 'ok', title: 5, lastmod: '2026-01-01' }, { slug: 'ok2', title: 't', lastmod: 'yesterday' }] })]) {
    const e = await hhEnv({ '/_q/hh/index.json': bad });
    assert.equal((await get(e, '/questions/', HH))[0].status, 404, bad.slice(0, 20));
  }
  assert.equal((await get(await hhEnv({}), '/questions/', HH))[0].status, 404);
});

test('the sitemap and llms.txt list the pages with their dates, and are unchanged when there are none', async () => {
  const env = await hhEnv(FILES);
  const [, sm] = await get(env, '/sitemap.xml', HH);
  assert.ok(sm.includes('<loc>https://heavenlyhello.co/questions/</loc>'));
  assert.ok(sm.includes('<loc>https://heavenlyhello.co/questions/what-to-write/</loc><lastmod>2026-12-20</lastmod>'));
  assert.ok(!sm.includes('tray-size'));
  const [, sm2] = await get(env, '/sitemap.xml', TMM);
  assert.ok(sm2.includes('<loc>https://taylormademilestones.com/questions/tray-size/</loc><lastmod>2026-12-21</lastmod>'));
  const [, ll] = await get(env, '/llms.txt', HH);
  assert.ok(ll.includes('## Questions') && ll.includes('(https://heavenlyhello.co/questions/what-to-write/)'));
  const empty = await hhEnv({});
  const [, none] = await get(empty, '/sitemap.xml', HH);
  assert.ok(!none.includes('/questions/'));
  assert.ok(!(await get(empty, '/llms.txt', HH))[1].includes('## Questions'));
});

test('buildIndex lists only folders with a title and a date, and reserved titles match the landing pages', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'q-'));
  const d = (s) => { fs.mkdirSync(path.join(root, 'public/_q/hh/questions', s), { recursive: true }); return path.join(root, 'public/_q/hh/questions', s, 'index.html'); };
  fs.writeFileSync(d('good'), '<title>Good &amp; fine</title><script type="application/ld+json">{"dateModified":"2026-12-22T01:00:00Z"}</script>');
  fs.writeFileSync(d('dated-by-time'), '<title>T</title><time datetime="2026-12-23">x</time>');
  fs.writeFileSync(d('no-date'), '<title>T</title>');
  fs.writeFileSync(d('no-title'), '<time datetime="2026-12-23">x</time>');
  fs.mkdirSync(path.join(root, 'public/_q/hh/questions/empty-folder'));
  fs.writeFileSync(d('Bad_Slug'), '<title>T</title><time datetime="2026-12-23">x</time>');
  assert.deepEqual(buildIndex('hh', root), [{ slug: 'dated-by-time', title: 'T', lastmod: '2026-12-23' }, { slug: 'good', title: 'Good & fine', lastmod: '2026-12-22' }]);
  assert.deepEqual(buildIndex('tmm', root), []);
  for (const site of ['hh', 'tmm']) assert.equal(fs.readFileSync(`${ROOT}data/search-loop-${site}/reserved-titles.json`, 'utf8'), reservedFor(site), `${site} reserved titles are current (run: node scripts/search-loop-prep.mjs reserved)`);
  assert.ok(reservedFor('hh').includes('/first-christmas-without-a-loved-one'));
});

// Owner, 28 Dec 2026: Heavenly Hello's writer is off until Google lists its pages; Taylor Made stays slow.
test('both sites use the friend tier, Taylor Made slow and Heavenly Hello off, each caller has its own config and its own cron minute', () => {
  const cron = [];
  for (const [cfgFile, wf, mode] of [['search-loop.config.json', 'search-loop.yml', 'slow'], ['search-loop.hh.config.json', 'search-loop-hh.yml', 'off']]) {
    const cfg = JSON.parse(fs.readFileSync(ROOT + cfgFile, 'utf8'));
    assert.equal(cfg.tier, 'friend', cfgFile);
    assert.equal(cfg.mode, mode, cfgFile);
    assert.ok(cfg.output.dir.startsWith('public/_q/'), cfgFile);
    const y = fs.readFileSync(ROOT + '.github/workflows/' + wf, 'utf8');
    assert.ok(y.includes(`config: ${cfgFile}`), wf);
    assert.match(y, /search-loop\.yml@v1\b/);
    assert.ok(!/GEMINI_API_KEY/i.test(y), 'friend tier has no Gemini lane');
    cron.push(y.match(/cron: "(\d+) /)[1]);
  }
  assert.equal(new Set(cron).size, 2);
  const gi = fs.readFileSync(ROOT + '.gitignore', 'utf8');
  assert.ok(gi.includes('.search-loop-engine/') && gi.includes('.search-loop-run.log'));
});

function checkVoiceForFriendTier(configs) {
  assert.ok(Array.isArray(configs) && configs.length > 0, 'Rule 0: must examine at least one search-loop config');
  const problems = [];
  for (const { name, cfg } of configs) {
    const v = String(cfg?.voice || '');
    if (/\bnever advice about grief\b/i.test(v)) {
      problems.push(`${name}: blanket "never advice about grief" suppresses condolence answers on friend-tier models`);
    }
    if (/\bmessage(?:s)? from (?:beyond|heaven|the other side)\b/i.test(v)) {
      problems.push(`${name}: voice quotes a banned after-death phrase that models echo into drafts`);
    }
  }
  return problems;
}

test('the grief-safe voice: nobody who died is speaking, no medium claims, no price, grief-risk topics excluded, and no wording that blocks condolence answers', () => {
  const cfg = JSON.parse(fs.readFileSync(ROOT + 'search-loop.hh.config.json', 'utf8'));
  const tmmCfg = JSON.parse(fs.readFileSync(ROOT + 'search-loop.config.json', 'utf8'));
  const v = cfg.voice.toLowerCase();
  assert.ok(v.includes('never claim or imply that anyone who died is really speaking'));
  assert.ok(v.includes('medium, psychic or spirit') && v.includes('never state a price'));
  assert.ok(v.includes('exclamation') && v.includes('no urgency'));
  const ex = JSON.stringify(cfg.find).toLowerCase();
  for (const w of ['suicide', 'overdose', 'psychic', 'medium']) assert.ok(ex.includes(w), w);
  assert.deepEqual(checkVoiceForFriendTier([
    { name: 'search-loop.hh.config.json', cfg },
    { name: 'search-loop.config.json', cfg: tmmCfg },
  ]), []);
  assert.throws(() => checkVoiceForFriendTier([]), /Rule 0/);
  assert.equal(
    checkVoiceForFriendTier([{
      name: 'search-loop.hh.config.json',
      cfg: { voice: 'short sentences; never advice about grief; never say a card is a message from beyond' },
    }]).length,
    2,
  );
});
