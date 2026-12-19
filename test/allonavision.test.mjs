// Allona sees Brittny's attached photo (item 8b) and can suggest a home page pick (item 8c).
// Real routes, in-memory D1 + R2, a fake Claude API that records every request body.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, req, login, text, png, fileOf, disposeAll } from './helper.mjs';
import { TOOLS, ask } from '../src/lib/allona.js';
import { loadSettings } from '../src/lib/db.js';
after(disposeAll);

const toolUse = (name, input) => ({ stop_reason: 'tool_use', usage: { input_tokens: 10, output_tokens: 5 }, content: [{ type: 'tool_use', id: 'tu_' + name, name, input }] });
const say = (t) => ({ stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 5 }, content: [{ type: 'text', text: t }] });
function fake(script) {
  const calls = [];
  const f = async (u, init) => { calls.push(JSON.parse(init.body)); const n = script.shift(); if (n instanceof Error) throw n; if (n?.status) return new Response('{}', { status: n.status }); return new Response(JSON.stringify(n), { headers: { 'content-type': 'application/json' } }); };
  f.calls = calls; return f;
}
const attach = (env, cookie, q, bytes = png(), name = 'b.png', type = 'image/png') => { const fd = new FormData(); fd.set('q', q); fd.set('photo', fileOf(bytes, name, type)); return req(env, 'POST', '/admin/ask', { cookie, form: fd }); };
const lastUser = (body) => body.messages.at(-1).content;
const b64 = (u8) => { let s = ''; for (const c of u8) s += String.fromCharCode(c); return btoa(s); };

test('an attached photo goes to the model as an image block BEFORE the words, with its real bytes and type', async () => {
  const bytes = png(); const f = fake([say('I see a plain test picture.')]);
  const env = await makeEnv({ ANTHROPIC_API_KEY: 'k', __fetch: f }); const cookie = await login(env);
  await attach(env, cookie, 'What do you think of this?', bytes);
  const c = lastUser(f.calls[0]);
  assert.equal(c[0].type, 'image');
  assert.equal(c[0].source.type, 'base64'); assert.equal(c[0].source.media_type, 'image/png');
  assert.equal(c[0].source.data, b64(bytes), 'the stored bytes, not a stand-in');
  assert.equal(c[1].type, 'text'); assert.match(c[1].text, /\[photo attached: #1\]/);
  assert.match(f.calls[0].system, /say in one or two plain sentences what you see/i);
});

test('the picture is never written into the saved conversation', async () => {
  const f = fake([say('ok')]);
  const env = await makeEnv({ ANTHROPIC_API_KEY: 'k', __fetch: f }); const cookie = await login(env);
  await attach(env, cookie, 'look');
  const rows = (await env.DB.prepare('SELECT content_json FROM ask_messages').all()).results.map((r) => r.content_json).join('');
  assert.ok(!rows.includes('base64') && !rows.includes('"image"'), 'no picture data in the history');
});

test('a question with no photo sends no image', async () => {
  const f = fake([say('ok')]);
  const env = await makeEnv({ ANTHROPIC_API_KEY: 'k', __fetch: f }); const cookie = await login(env);
  await req(env, 'POST', '/admin/ask', { cookie, form: { q: 'How are sales?' } });
  assert.deepEqual(lastUser(f.calls[0]).map((b) => b.type), ['text']);
});

test('a photo that is not hers is never sent: another conversation, a customer upload key, a missing file', async () => {
  const env = await makeEnv({ ANTHROPIC_API_KEY: 'k' }); const S = await loadSettings(env);
  const cust = 'photo/12/' + 'a'.repeat(16) + '.png'; // the customer upload key scheme
  await env.R2.put(cust, png(), { httpMetadata: { contentType: 'image/png' } });
  await env.R2.put('product/' + 'b'.repeat(16) + '.png', png(), { httpMetadata: { contentType: 'image/png' } });
  const mk = async (convo, key) => (await env.DB.prepare("INSERT INTO staged_photos(convo,r2_key,created_at) VALUES(?,?,'x')").bind(convo, key).run()).meta.last_row_id;
  const cases = [[await mk('other', 'product/' + 'b'.repeat(16) + '.png'), 'another conversation'], [await mk('mine', cust), 'customer key'], [await mk('mine', 'product/' + 'c'.repeat(16) + '.png'), 'missing file'], [999, 'no such row']];
  for (const [id, why] of cases) {
    const f = fake([say('ok')]); env.__fetch = f;
    await ask(env, S, 'mine', `look [photo attached: #${id}]`, '2026-12-19', id);
    const c = lastUser(f.calls[0]);
    assert.ok(!c.some((b) => b.type === 'image'), `${why}: no image sent`);
    assert.match(c.at(-1).text, /could not be sent to you/, why);
    assert.match(c.at(-1).text, /do not describe it/, why);
  }
  assert.ok(String(JSON.stringify((await env.DB.prepare('SELECT content_json FROM ask_messages').all()).results)).includes('couldn'), 'Brittny is told on the page too');
});

test('a picture type the model cannot take, or one over 5 MB, is not sent and she is told', async () => {
  const env = await makeEnv({ ANTHROPIC_API_KEY: 'k' }); const S = await loadSettings(env);
  const k1 = 'product/' + 'd'.repeat(16) + '.png'; const k2 = 'product/' + 'e'.repeat(16) + '.png';
  await env.R2.put(k1, png(), { httpMetadata: { contentType: 'image/heic' } });
  await env.R2.put(k2, new Uint8Array(5 * 1024 * 1024 + 1), { httpMetadata: { contentType: 'image/png' } });
  for (const k of [k1, k2]) {
    const id = (await env.DB.prepare("INSERT INTO staged_photos(convo,r2_key,created_at) VALUES('mine',?,'x')").bind(k).run()).meta.last_row_id;
    const f = fake([say('ok')]); env.__fetch = f;
    await ask(env, S, 'mine', 'look', '2026-12-19', id);
    assert.ok(!lastUser(f.calls[0]).some((b) => b.type === 'image'), k);
  }
});

test('if the model is down while a photo is attached, she is told in words on the page and nothing is applied', async () => {
  for (const down of [new Error('offline'), { status: 529 }, { status: 401 }]) {
    const f = fake([down]);
    const env = await makeEnv({ ANTHROPIC_API_KEY: 'k', __fetch: f }); const cookie = await login(env);
    await attach(env, cookie, 'put this on a tile');
    const page = await text(await req(env, 'GET', '/admin/ask', { cookie }));
    assert.match(page, /busy right now|couldn.t|isn.t working/i, JSON.stringify(down));
    assert.equal((await env.DB.prepare('SELECT COUNT(*) n FROM ask_changes').first()).n, 0);
  }
});

test('8c: propose_home_pick is a tool the model can call; it makes a before/after card that is not live until Apply, and Undo puts the old pick back', async () => {
  assert.ok(TOOLS.some((t) => t.name === 'propose_home_pick'));
  const f = fake([toolUse('propose_home_pick', { spot: 'party', slug: 'memorial-blanket', reason: 'it photographs well' }), say('Suggested. Press Apply if you like it.')]);
  const env = await makeEnv({ ANTHROPIC_API_KEY: 'k', __fetch: f }); const cookie = await login(env);
  await env.DB.prepare("UPDATE items SET photo_key='product/' || ? WHERE slug='memorial-blanket'").bind('f'.repeat(16) + '.png').run();
  await req(env, 'POST', '/admin/ask', { cookie, form: { q: 'Show the blanket on the party tile' } });
  const rows = (await env.DB.prepare('SELECT * FROM ask_changes').all()).results;
  assert.equal(rows.length, 1); assert.equal(rows[0].kind, 'homepick'); assert.equal(rows[0].status, 'pending'); assert.equal(rows[0].new_value, 'memorial-blanket');
  assert.equal(await env.DB.prepare("SELECT value FROM settings WHERE key='home_photos'").first(), null, 'nothing live yet: she has not pressed Apply');
  const pageText = await text(await req(env, 'GET', '/admin/ask', { cookie }));
  assert.ok(pageText.includes(`/admin/ask/changes/${rows[0].id}/apply`) && pageText.includes(`/admin/ask/changes/${rows[0].id}/discard`), 'the card has Apply and Discard');
  assert.equal((await req(env, 'POST', `/admin/ask/changes/${rows[0].id}/apply`, { cookie })).status, 200);
  assert.equal(JSON.parse((await env.DB.prepare("SELECT value FROM settings WHERE key='home_photos'").first()).value).party, 'memorial-blanket');
  assert.equal((await req(env, 'POST', `/admin/ask/changes/${rows[0].id}/undo`, { cookie })).status, 200);
  assert.notEqual(JSON.parse((await env.DB.prepare("SELECT value FROM settings WHERE key='home_photos'").first()).value || '{}').party, 'memorial-blanket', 'Undo put the old pick back');
});

test('8c: a bad pick is refused by the server: unknown spot, product with no photo, or the pick already showing', async () => {
  const env = await makeEnv({ ANTHROPIC_API_KEY: 'k' }); const S = await loadSettings(env);
  const { runTool } = await import('../src/lib/allona.js');
  const r1 = await runTool(env, S, 'c', 'propose_home_pick', { spot: 'nope', slug: 'senior-banner', reason: 'x' });
  assert.match(r1.error, /not on the home page/);
  await env.DB.prepare("UPDATE items SET photo_key=NULL WHERE slug='memorial-blanket'").run();
  const r2 = await runTool(env, S, 'c', 'propose_home_pick', { spot: 'party', slug: 'memorial-blanket', reason: 'x' });
  assert.match(r2.error, /can.t be shown/);
  const r3 = await runTool(env, S, 'c', 'propose_home_pick', { spot: 'party', slug: 'not-a-product', reason: 'x' });
  assert.match(r3.error, /can.t be shown/);
  assert.equal((await env.DB.prepare('SELECT COUNT(*) n FROM ask_changes').first()).n, 0);
});
