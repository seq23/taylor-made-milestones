// Page text and home photos: nothing is live until Brittny presses Apply, Undo restores the exact old value, text is escaped, photos are
// checked on real bytes, admin routes need sign-in, and a broken text store never blanks a page. Real routes, in-memory D1 + R2.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, req, login, text, loc, png, fileOf, disposeAll } from './helper.mjs';
import { SITE_TEXT, TEXT_BY_KEY, checkText } from '../src/lib/sitetext.js';
import { claimProblem } from '../src/lib/claims.js';
import { decide } from '../src/lib/allona.js';
import { loadSettings } from '../src/lib/db.js';
after(disposeAll);

const HH = 'https://heavenlyhello.co';
const hhEnv = (extra = {}) => makeEnv({ CARDS_HOST: 'heavenlyhello.co', MAIN_HOST: 'taylormademilestones.com', ...extra });
const page = async (env, path = '/', origin) => { const r = await req(env, 'GET', path, { origin }); return [r, await text(r)]; };
const pending = async (env) => (await env.DB.prepare("SELECT * FROM ask_changes WHERE status='pending' ORDER BY id").all()).results;
const propose = (env, cookie, key, new_text) => req(env, 'POST', '/admin/text/propose', { cookie, form: { key, new_text } });
const act = (env, cookie, id, a) => req(env, 'POST', `/admin/text/changes/${id}/${a}`, { cookie });
const rowOf = (env, key) => env.DB.prepare('SELECT value FROM site_text WHERE key=?').bind(key).first();
const photoForm = (spot, bytes, name = 'a.png', type = 'image/png') => { const fd = new FormData(); fd.set('spot', spot); fd.set('photo', fileOf(bytes, name, type)); return fd; };
const r2count = async (env) => (await env.R2.list({ prefix: 'product/' })).objects.length;
const K = (c) => `product/${String(c).repeat(16)}.jpg`;

test('every admin route for Page text needs the owner sign-in (signed out goes to the login page)', async () => {
  const env = await makeEnv();
  for (const [m, p] of [['GET', '/admin/text'], ['POST', '/admin/text/propose'], ['POST', '/admin/text/changes/1/apply'], ['POST', '/admin/text/changes/1/undo'], ['GET', '/admin/text/photo/1/new'], ['POST', '/admin/homepage/photo']]) {
    const r = await req(env, m, p, m === 'POST' ? { form: { key: 'home_hero', new_text: 'x' } } : {});
    assert.equal(r.status, 303, `${m} ${p}`); assert.equal(loc(r), '/admin/login', `${m} ${p}`);
  }
  assert.equal((await pending(env)).length, 0);
});

test('with no rows the pages show today\u2019s text exactly, and the Heavenly Hello honesty line stays', async () => {
  const env = await hhEnv();
  const [, t] = await page(env);
  for (const k of ['home_kicker', 'home_hero', 'home_custom']) assert.ok(t.includes(TEXT_BY_KEY[k].def), k);
  const [, h] = await page(env, '/cards', HH);
  assert.ok(h.includes(TEXT_BY_KEY.hh_lede.def));
  assert.match(h, /It is not their real words/);
  for (const t of SITE_TEXT) assert.equal(claimProblem(t.def), null, `${t.key} default passes the claim rules`);
});

test('a suggestion is NOT live until Apply; Apply puts it on the page; Undo with no earlier row restores today\u2019s text', async () => {
  const env = await makeEnv(); const cookie = await login(env);
  const r = await propose(env, cookie, 'home_hero', 'Handmade keepsakes for the days you want to remember.');
  assert.equal(r.status, 303);
  const [ch] = await pending(env);
  assert.equal(ch.kind, 'text'); assert.equal(ch.old_value, '');
  assert.ok(!(await page(env))[1].includes('days you want to remember'), 'not live before Apply');
  assert.equal(await rowOf(env, 'home_hero'), null);
  const screen = await text(await req(env, 'GET', '/admin/text', { cookie }));
  assert.match(screen, /Waiting for your OK/); assert.ok(screen.includes('days you want to remember')); assert.ok(screen.includes(TEXT_BY_KEY.home_hero.def));
  assert.equal((await act(env, cookie, ch.id, 'apply')).status, 200);
  assert.ok((await page(env))[1].includes('Handmade keepsakes for the days you want to remember.'));
  assert.equal((await act(env, cookie, ch.id, 'undo')).status, 200);
  const [, t] = await page(env);
  assert.ok(t.includes(TEXT_BY_KEY.home_hero.def) && !t.includes('days you want to remember'));
  assert.equal(await rowOf(env, 'home_hero'), null, 'the row is gone: back to no override');
});

test('Undo restores the exact previous override, and an old card cannot overwrite a newer edit', async () => {
  const env = await makeEnv(); const cookie = await login(env);
  await propose(env, cookie, 'home_kicker', 'Made by hand in Bartlett');
  const a = (await pending(env))[0]; await act(env, cookie, a.id, 'apply');
  await propose(env, cookie, 'home_kicker', 'Made by hand in Tennessee');
  const b = (await pending(env))[0]; await act(env, cookie, b.id, 'apply');
  const old = await text(await act(env, cookie, a.id, 'undo'));
  assert.match(old, /changed again since|overwrite/i);
  assert.equal((await rowOf(env, 'home_kicker')).value, 'Made by hand in Tennessee', 'the newer text survives');
  await act(env, cookie, b.id, 'undo');
  assert.equal((await rowOf(env, 'home_kicker')).value, 'Made by hand in Bartlett', 'back to exactly the earlier one');
  assert.ok((await page(env))[1].includes('Made by hand in Bartlett'));
});

test('page text is escaped on output: markup and script in a line never run', async () => {
  const env = await makeEnv(); const cookie = await login(env);
  await propose(env, cookie, 'home_custom', '<script>alert(1)</script><img src=x onerror=alert(2)> "quoted" & more');
  const ch = (await pending(env))[0];
  const review = await text(await req(env, 'GET', '/admin/text', { cookie }));
  assert.ok(!review.includes('<script>alert(1)'), 'escaped on the review screen too');
  await act(env, cookie, ch.id, 'apply');
  const [, t] = await page(env);
  assert.ok(!t.includes('<script>alert(1)') && !t.includes('<img src=x onerror'));
  assert.ok(t.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
});

test('refused: a price, too long, empty, an unknown line; nothing is stored', async () => {
  const env = await makeEnv(); const cookie = await login(env);
  for (const [k, v, re] of [['home_hero', 'Trays from $45 each', /Prices are not changed/], ['home_hero', 'Only 20 dollars today', /Prices are not changed/], ['home_kicker', 'x'.repeat(91), /at most 90/], ['home_hero', '   ', /empty|required/i], ['page_title', 'Hacked', /can.t be changed/]]) {
    const r = await propose(env, cookie, k, v);
    assert.equal(r.status, 200, v); assert.match(await text(r), re);
  }
  assert.equal((await pending(env)).length, 0);
});

test('Heavenly Hello lines refuse claims of a real message, channeling and grief cures, by hand and through Allona', async () => {
  const env = await hhEnv(); const cookie = await login(env);
  for (const bad of ['A real message from heaven for you!', 'Your mom is speaking to you through this card', 'This card will heal your grief', 'A card that ends your pain', 'Be gentle \u{1F54A}']) {
    const r = await propose(env, cookie, 'hh_lede', bad);
    assert.match(await text(r), /Not allowed on a Heavenly Hello page/, bad);
  }
  assert.equal((await pending(env)).length, 0);
  assert.equal(checkText('hh_lede', 'A gentle card, written from your memories.').value, 'A gentle card, written from your memories.');
  // the same wording on the shop home page is not a Heavenly Hello claim
  assert.ok(!checkText('home_hero', 'Our channel of handmade keepsakes').error);
  const { runTool } = await import('../src/lib/allona.js');
  const S = await loadSettings(env);
  const r = await runTool(env, S, 'c1', 'propose_text_change', { key: 'hh_lede', new_text: 'Hear from them again with this card.', reason: 'x' });
  assert.match(r.error, /Heavenly Hello/); assert.equal((await pending(env)).length, 0);
});

test('a forged pending row is re-checked on Apply: a bad HH line, an unknown line and a bad photo key all refuse and change nothing', async () => {
  const env = await hhEnv(); const cookie = await login(env);
  const ins = async (kind, target, field, old, val) => (await env.DB.prepare("INSERT INTO ask_changes(convo,kind,target,field,label,old_value,new_value,reason,created_at) VALUES('forged',?,?,?,?,?,?,'x','2026-12-19')").bind(kind, target, field, 'forged', old, val).run()).meta.last_row_id;
  const a = await ins('text', 'hh_lede', 'value', '', 'A real message from heaven');
  const b = await ins('text', 'settings_admin', 'value', '', 'x');
  const item = await env.DB.prepare("SELECT id, photo_key FROM items WHERE slug='senior-banner'").first();
  const c = await ins('photo', String(item.id), 'photo', JSON.stringify({ photo_key: null, real_photo_key: null }), JSON.stringify({ photo_key: '../secret/key', real_photo_key: '../secret/key' }));
  await env.R2.put('product/seed-hand-made.png', png());
  const d = await ins('photo', String(item.id), 'photo', JSON.stringify({ photo_key: item.photo_key, real_photo_key: null }), JSON.stringify({ photo_key: 'product/seed-hand-made.png', real_photo_key: 'product/seed-hand-made.png' }));
  for (const id of [a, b, c, d]) { const t = await text(await act(env, cookie, id, 'apply')); assert.match(t, /Not allowed|can.t be changed|damaged|not a photo this site stored/i, 'forged ' + id); }
  assert.equal(await rowOf(env, 'hh_lede'), null);
  assert.equal((await env.DB.prepare("SELECT photo_key FROM items WHERE id=?").bind(item.id).first()).photo_key, item.photo_key);
  assert.equal((await env.DB.prepare("SELECT COUNT(*) n FROM ask_changes WHERE status='applied'").first()).n, 0);
});

test('Apply twice at once changes the site once (the second press is refused)', async () => {
  const env = await makeEnv(); const cookie = await login(env);
  await propose(env, cookie, 'home_hero', 'One calm sentence.');
  const [ch] = await pending(env); const S = await loadSettings(env);
  const [x, y] = await Promise.all([decide(env, S, ch.id, 'apply'), decide(env, S, ch.id, 'apply')]);
  assert.equal([x, y].filter((r) => r.ok).length, 1);
  assert.equal([x, y].filter((r) => r.error).length, 1);
  assert.equal((await rowOf(env, 'home_hero')).value, 'One calm sentence.');
});

test('a failed card status write rolls back Apply and Undo so both can be retried', async () => {
  const env = await makeEnv();
  const cookie = await login(env);
  const S = await loadSettings(env);
  const line = 'A TEST line for the home page.';
  await propose(env, cookie, 'home_hero', line);
  const [ch] = await pending(env);
  const status = async () => (await env.DB.prepare('SELECT status FROM ask_changes WHERE id=?').bind(ch.id).first()).status;

  for (const [action, from, done, before, after] of [
    ['apply', 'pending', 'applied', null, line],
    ['undo', 'applied', 'undone', line, null]
  ]) {
    await env.DB.prepare(`CREATE TRIGGER fail_decision BEFORE UPDATE OF status ON ask_changes
      WHEN NEW.status = '${done}' BEGIN SELECT RAISE(ABORT, 'TEST status write failure'); END`).run();
    // Read the resulting state even when the older implementation throws.
    const result = await decide(env, S, ch.id, action).catch((error) => ({ error: error.message }));
    assert.equal((await rowOf(env, 'home_hero'))?.value ?? null, before);
    assert.equal(await status(), from);
    assert.match(result.error, /TEST status write failure/);

    await env.DB.prepare('DROP TRIGGER fail_decision').run();
    const event = action === 'apply' ? 'INSERT' : 'DELETE';
    await env.DB.prepare(`CREATE TRIGGER fail_page_write BEFORE ${event} ON site_text
      BEGIN SELECT RAISE(ABORT, 'TEST page write failure'); END`).run();
    const pageFailure = await decide(env, S, ch.id, action);
    assert.match(pageFailure.error, /TEST page write failure/);
    assert.equal((await rowOf(env, 'home_hero'))?.value ?? null, before);
    assert.equal(await status(), from);
    await env.DB.prepare('DROP TRIGGER fail_page_write').run();

    assert.ok((await decide(env, S, ch.id, action)).ok);
    assert.equal((await rowOf(env, 'home_hero'))?.value ?? null, after);
    assert.equal(await status(), done);
  }
});

test('the text store down: both home pages still answer 200 with today\u2019s text, never blank', async () => {
  const env = await hhEnv();
  await env.DB.prepare('DROP TABLE site_text').run();
  const [r, t] = await page(env); assert.equal(r.status, 200); assert.ok(t.includes(TEXT_BY_KEY.home_hero.def) && t.includes(TEXT_BY_KEY.home_kicker.def));
  const [r2, h] = await page(env, '/cards', HH); assert.equal(r2.status, 200); assert.ok(h.includes(TEXT_BY_KEY.hh_lede.def));
});

test('a blank or oversized stored row never blanks or floods the page', async () => {
  const env = await makeEnv();
  await env.DB.prepare("INSERT INTO site_text(key,value,updated_at) VALUES('home_hero','   ','x'),('home_kicker',?,'x')").bind('y'.repeat(500)).run();
  const [, t] = await page(env);
  assert.ok(t.includes(TEXT_BY_KEY.home_hero.def)); assert.ok(!t.includes('y'.repeat(91)));
});

test('photo: upload on Home page is a suggestion; Apply sets both keys; Undo restores exactly the old pair and keeps both files', async () => {
  const env = await makeEnv(); const cookie = await login(env);
  const oldKey = K('A'); await env.R2.put(oldKey, png(), { httpMetadata: { contentType: 'image/png' } });
  await env.DB.prepare("UPDATE items SET photo_key=?, real_photo_key=NULL WHERE slug='senior-banner'").bind(oldKey).run();
  const put = await req(env, 'POST', '/admin/homepage/photo', { cookie, form: photoForm('party', png()) });
  assert.equal(loc(put), '/admin/text#waiting');
  const [ch] = await pending(env);
  assert.equal(ch.kind, 'photo');
  const it = () => env.DB.prepare("SELECT photo_key, real_photo_key FROM items WHERE slug='senior-banner'").first();
  assert.deepEqual(await it(), { photo_key: oldKey, real_photo_key: null }, 'site unchanged before Apply');
  const old = await req(env, 'GET', `/admin/text/photo/${ch.id}/old`, { cookie }); assert.equal(old.status, 200); assert.equal(old.headers.get('content-type'), 'image/png');
  const nw = await req(env, 'GET', `/admin/text/photo/${ch.id}/new`, { cookie }); assert.equal(nw.status, 200);
  const screen = await text(await req(env, 'GET', '/admin/text', { cookie }));
  assert.ok(screen.includes(`/admin/text/photo/${ch.id}/old`) && screen.includes(`/admin/text/photo/${ch.id}/new`), 'old and new side by side');
  await act(env, cookie, ch.id, 'apply');
  const now = await it(); assert.ok(/^product\/[A-Za-z0-9_-]{16}\.png$/.test(now.photo_key)); assert.equal(now.real_photo_key, now.photo_key);
  assert.ok(await env.R2.get(oldKey), 'the old file is kept after Apply');
  await act(env, cookie, ch.id, 'undo');
  assert.deepEqual(await it(), { photo_key: oldKey, real_photo_key: null }, 'exact previous pair, real key still null');
  assert.ok(await env.R2.get(now.photo_key) && await env.R2.get(oldKey), 'no file deleted by Undo');
});

test('photo Undo is refused (and the site left alone) when the old file is gone; a changed product makes the card stale', async () => {
  const env = await makeEnv(); const cookie = await login(env);
  const oldKey = K('B'); await env.R2.put(oldKey, png());
  await env.DB.prepare("UPDATE items SET photo_key=? WHERE slug='senior-banner'").bind(oldKey).run();
  await req(env, 'POST', '/admin/homepage/photo', { cookie, form: photoForm('party', png()) });
  const [ch] = await pending(env); await act(env, cookie, ch.id, 'apply');
  const applied = await env.DB.prepare("SELECT photo_key FROM items WHERE slug='senior-banner'").first();
  await env.R2.delete(oldKey);
  const t = await text(await act(env, cookie, ch.id, 'undo'));
  assert.match(t, /no longer stored|can.t be undone|missing/i);
  assert.equal((await env.DB.prepare("SELECT photo_key FROM items WHERE slug='senior-banner'").first()).photo_key, applied.photo_key);
  assert.equal((await env.DB.prepare('SELECT status FROM ask_changes WHERE id=?').bind(ch.id).first()).status, 'applied');
  // a second suggestion goes stale if the product's photo changes meanwhile
  await req(env, 'POST', '/admin/homepage/photo', { cookie, form: photoForm('party', png()) });
  const [c2] = await pending(env);
  await env.DB.prepare("UPDATE items SET photo_key=? WHERE slug='senior-banner'").bind(K('C')).run();
  assert.match(await text(await act(env, cookie, c2.id, 'apply')), /changed since|Not applied/i);
});

test('photo uploads are checked on real bytes: not an image, HEIC and over 5 MB are refused and nothing is stored', async () => {
  const env = await makeEnv({ ANTHROPIC_API_KEY: 'k', __fetch: async () => { throw new Error('the model must not be called for a refused photo'); } }); const cookie = await login(env);
  const heic = new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63, 0, 0, 0, 0, 0, 0, 0, 0]);
  const big = new Uint8Array(5 * 1024 * 1024 + 10); big.set(png());
  for (const [bytes, re] of [[new TextEncoder().encode('<script>alert(1)</script>'), /JPG, PNG or WebP/], [heic, /JPG, PNG or WebP/], [big, /over 5 MB/]]) {
    assert.match(await text(await req(env, 'POST', '/admin/homepage/photo', { cookie, form: photoForm('party', bytes) })), re);
    const fd = new FormData(); fd.set('q', 'hello'); fd.set('photo', fileOf(bytes, 'a.png', 'image/png'));
    const ask = await req(env, 'POST', '/admin/ask', { cookie, form: fd });
    assert.equal(ask.status, 200, 'the Ask screen refuses it too'); assert.match(await text(ask), re);
  }
  assert.equal(await r2count(env), 0); assert.equal((await env.DB.prepare('SELECT COUNT(*) n FROM staged_photos').first()).n, 0);
  assert.equal((await pending(env)).length, 0);
});

test('discarding a photo suggestion deletes its own new file, but never a file a product still uses', async () => {
  const env = await makeEnv(); const cookie = await login(env);
  await req(env, 'POST', '/admin/homepage/photo', { cookie, form: photoForm('party', png()) });
  const [a] = await pending(env); const aKey = JSON.parse(a.new_value).photo_key;
  assert.ok(await env.R2.get(aKey));
  await act(env, cookie, a.id, 'discard');
  assert.equal(await env.R2.get(aKey), null, 'its own staged file is removed'); assert.equal(await r2count(env), 0);
  // forged: a suggestion whose "new" file is a product's live photo; discarding must not delete it
  const live = K('D'); await env.R2.put(live, png());
  await env.DB.prepare("UPDATE items SET photo_key=? WHERE slug='faith-tees'").bind(live).run();
  const item = await env.DB.prepare("SELECT id FROM items WHERE slug='senior-banner'").first();
  const id = (await env.DB.prepare("INSERT INTO ask_changes(convo,kind,target,field,label,old_value,new_value,reason,created_at) VALUES('x','photo',?, 'photo','l',?,?,'x','2026-12-19')").bind(String(item.id), JSON.stringify({ photo_key: null, real_photo_key: null }), JSON.stringify({ photo_key: live, real_photo_key: live })).run()).meta.last_row_id;
  await act(env, cookie, id, 'discard');
  assert.ok(await env.R2.get(live), 'a live product photo survives a discard');
});

test('Allona: a text suggestion and an attached photo become cards with before and after; neither is live until Apply', async () => {
  const toolUse = (name, input) => ({ stop_reason: 'tool_use', usage: { input_tokens: 10, output_tokens: 5 }, content: [{ type: 'tool_use', id: 'tu_' + name, name, input }] });
  const say = (t) => ({ stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 5 }, content: [{ type: 'text', text: t }] });
  const script = [toolUse('propose_text_change', { key: 'home_kicker', new_text: 'Made by hand, one order at a time', reason: 'shorter' }), say('I suggested it. Press Apply if you like it.'), toolUse('propose_photo_change', { spot: 'party', staged_id: 1, reason: 'her new banner' }), say('Suggested.')];
  const calls = []; const f = async (u, init) => { calls.push(JSON.parse(init.body)); const n = script.shift(); return new Response(JSON.stringify(n), { headers: { 'content-type': 'application/json' } }); };
  const env = await makeEnv({ ANTHROPIC_API_KEY: 'k', __fetch: f }); const cookie = await login(env);
  await req(env, 'POST', '/admin/ask', { cookie, form: { q: 'Shorten the home page top line' } });
  const fd = new FormData(); fd.set('q', 'Put this on the banner tile'); fd.set('photo', fileOf(png(), 'b.png', 'image/png'));
  await req(env, 'POST', '/admin/ask', { cookie, form: fd });
  const lastUser = calls[2].messages.at(-1).content.find((b) => b.type === 'text').text; assert.match(lastUser, /\[photo attached: #1\]/);
  assert.ok(calls[0].tools.some((t) => t.name === 'propose_text_change') && calls[0].tools.some((t) => t.name === 'propose_photo_change'));
  assert.match(calls[0].system, /nothing is on the site until she presses Apply/i);
  const rows = await pending(env); assert.deepEqual(rows.map((r) => r.kind), ['text', 'photo']);
  assert.ok((await page(env))[1].includes(TEXT_BY_KEY.home_kicker.def), 'still today\u2019s text');
  const ask = await text(await req(env, 'GET', '/admin/ask', { cookie }));
  assert.ok(ask.includes('Made by hand, one order at a time') && ask.includes(`/admin/text/photo/${rows[1].id}/new`) && ask.includes(`/admin/ask/changes/${rows[0].id}/apply`));
  const ok = await req(env, 'POST', `/admin/ask/changes/${rows[0].id}/apply`, { cookie }); assert.equal(ok.status, 200);
  assert.ok((await page(env))[1].includes('Made by hand, one order at a time'));
  // Allona cannot use a staged photo from another conversation
  await env.DB.prepare("INSERT INTO staged_photos(convo,r2_key,created_at) VALUES('someone-else',?,'x')").bind(K('E')).run();
  const { runTool } = await import('../src/lib/allona.js');
  const r = await runTool(env, await loadSettings(env), 'mine', 'propose_photo_change', { spot: 'party', staged_id: 2, reason: 'x' });
  assert.match(r.error, /No attached photo/);
});

test('a photo image URL serves only product files; a forged key is a 404, not a read of anything else', async () => {
  const env = await makeEnv(); const cookie = await login(env);
  await env.R2.put('orders/secret.png', png());
  const id = (await env.DB.prepare("INSERT INTO ask_changes(convo,kind,target,field,label,old_value,new_value,reason,created_at) VALUES('x','photo','1','photo','l',?,?,'x','2026-12-19')").bind(JSON.stringify({ photo_key: 'orders/secret.png' }), JSON.stringify({ photo_key: 'product/../orders/secret.png' })).run()).meta.last_row_id;
  assert.equal((await req(env, 'GET', `/admin/text/photo/${id}/old`, { cookie })).status, 404);
  assert.equal((await req(env, 'GET', `/admin/text/photo/${id}/new`, { cookie })).status, 404);
});

test('Page text is a listed screen with how-to steps, and Allona\u2019s guide names it', async () => {
  const env = await makeEnv(); const cookie = await login(env);
  const t = await text(await req(env, 'GET', '/admin/text', { cookie }));
  assert.match(t, /Page text/); assert.match(t, /Nothing changes on the site until you press Apply/);
  const help = await text(await req(env, 'GET', '/admin/help', { cookie }));
  assert.match(help, /Page text/);
});

// ---- About, Questions and the footer line (item 1 of the "Not built" list, 19 Dec 2026)
test('About and Questions show the standard words; her own words replace them escaped; Undo brings the standard words back', async () => {
  const env = await makeEnv(); const cookie = await login(env);
  let [, t] = await page(env);
  assert.ok(t.includes('Who makes this') && t.includes('Brittny makes every order by hand'), 'standard About shown with nothing written');
  assert.ok(t.includes('Questions people ask') && t.includes('Will I see it before you make it?'), 'standard questions shown');
  await propose(env, cookie, 'home_about', 'I am Brittny. I make every order <script>alert(1)</script> by hand.');
  const [ab] = await pending(env);
  assert.ok(!(await page(env))[1].includes('I am Brittny.'), 'a suggestion alone changes nothing');
  await act(env, cookie, ab.id, 'apply');
  [, t] = await page(env);
  assert.ok(t.includes('I am Brittny.') && !t.includes('<script>alert(1)') && !t.includes('one at a time, from the photos'), 'her words replace the standard ones, escaped');
  await propose(env, cookie, 'home_faq_1_q', 'Who makes the programs?');
  await act(env, cookie, (await pending(env))[0].id, 'apply');
  assert.ok((await page(env))[1].includes('Who makes the programs?'), 'her question shows with the standard answer');
  await act(env, cookie, ab.id, 'undo');
  assert.ok((await page(env))[1].includes('Brittny makes every order by hand'), 'Undo brings the standard About back');
});

test('the footer line is a suggestion: not live until Apply, a settings_log row on Apply and on Undo, no prices', async () => {
  const env = await makeEnv(); const cookie = await login(env);
  const before = (await loadSettings(env)).business_tagline;
  assert.match(await text(await propose(env, cookie, 'business_tagline', 'Pay $5 less today')), /Prices are not changed here/);
  assert.equal((await pending(env)).length, 0);
  const r = await propose(env, cookie, 'business_tagline', 'Made by hand in Bartlett, Tennessee.');
  assert.equal(r.status, 303);
  const [ch] = await pending(env);
  assert.equal(ch.kind, 'setting'); assert.equal(ch.old_value, before);
  assert.ok(!(await page(env))[1].includes('Made by hand in Bartlett, Tennessee.'), 'not live before Apply');
  const scr = await text(await req(env, 'GET', '/admin/text', { cookie }));
  assert.ok(scr.includes('Footer line') && scr.includes('Made by hand in Bartlett, Tennessee.'));
  assert.equal((await act(env, cookie, ch.id, 'apply')).status, 200);
  assert.ok((await page(env))[1].includes('Made by hand in Bartlett, Tennessee.'));
  assert.equal((await env.DB.prepare("SELECT COUNT(*) n FROM settings_log WHERE key='business_tagline'").first()).n, 1);
  await act(env, cookie, ch.id, 'undo');
  assert.equal((await loadSettings(env)).business_tagline, before);
  assert.equal((await env.DB.prepare("SELECT COUNT(*) n FROM settings_log WHERE key='business_tagline'").first()).n, 2);
});
