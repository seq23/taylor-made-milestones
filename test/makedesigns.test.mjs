// "Make 8 designs" on the Designs screen (round 2, 19 Dec 2026). Runware is stubbed here: no test, and no agent, ever spends.
// Her press on HER Runware key is the only thing that spends; a daily ceiling stops a stuck button; no key = the button is off, in words.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, req, login, text, png, disposeAll } from './helper.mjs';
import { loadDesignArt } from '../src/lib/designart.js';
import { publicGallery } from '../src/lib/library.js';
import { hasPhotoSpot } from '../src/lib/pickui.js';

after(disposeAll);
const KEY = 'rw-test-key-123';

function stub({ errors = null, count = null } = {}) {
  const calls = [];
  const f = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    if (init.method === 'POST') {
      const tasks = JSON.parse(init.body);
      if (errors) return new Response(JSON.stringify({ errors }), { status: 400 });
      return Response.json({ data: tasks.slice(0, count ?? tasks.length).map((t, i) => ({ taskUUID: t.taskUUID, imageURL: `https://im.runware.ai/image/${i}.png` })) });
    }
    return new Response(png(2048, 2816), { headers: { 'content-type': 'image/png' } });
  };
  return { f, calls };
}
const make = (env, cookie, o = {}) => { const fd = new FormData(); fd.set('occ', o.occ ?? 'sympathy'); fd.set('style', o.style ?? 'soft'); fd.set('words', o.words ?? 'sunflowers'); return req(env, 'POST', '/admin/designs/make', { form: fd, cookie }); };
const ai = async (env, status = 'draft') => (await env.DB.prepare("SELECT * FROM card_designs WHERE source='ai' AND status=? ORDER BY id").bind(status).all()).results;

test('no Runware key: the button is off, in words, and a forged press spends nothing', async () => {
  const s = stub();
  const env = await makeEnv({ RUNWARE_API_KEY: undefined, RUNWARE_FETCH: s.f }); const cookie = await login(env);
  const page = await text(await req(env, 'GET', '/admin/designs', { cookie }));
  assert.match(page, /Runware is not connected yet/);
  assert.doesNotMatch(page, /action="\/admin\/designs\/make"/);
  const r = await make(env, cookie);
  assert.equal(r.status, 409); assert.match(await text(r), /not connected/);
  assert.equal(s.calls.length, 0); assert.equal((await ai(env)).length, 0);
  assert.equal((await make(env, null)).status, 303, 'signed-out: sent to sign in');
});

test('one press: 8 drafts on the Waiting tab, made with the library model on her key, each with a photo spot; Keep makes one print with it', async () => {
  const s = stub();
  const env = await makeEnv({ RUNWARE_API_KEY: KEY, RUNWARE_FETCH: s.f }); const cookie = await login(env);
  assert.match(await text(await req(env, 'GET', '/admin/designs', { cookie })), /Make 8 designs \u2014 about 64 cents on your Runware account/);
  const r = await make(env, cookie);
  assert.equal(r.status, 200); assert.match(await text(r), /8 new designs are waiting/);
  const post = s.calls.filter((c) => c.init.method === 'POST');
  assert.equal(post.length, 1, 'one Runware call per press');
  const tasks = JSON.parse(post[0].init.body);
  assert.equal(tasks.length, 8); assert.equal(tasks[0].model, 'bytedance:seedream@5.5'); assert.match(tasks[0].positivePrompt, /sunflowers/);
  assert.equal(post[0].init.headers.authorization, `Bearer ${KEY}`);
  const rows = await ai(env);
  assert.equal(rows.length, 8);
  assert.ok(rows.every((d) => JSON.parse(d.print_json).photo), 'each starts with the photo spot the prompt asked for');
  const page = await text(await req(env, 'GET', '/admin/designs?show=waiting', { cookie }));
  assert.match(page, /AI picture/); assert.match(page, /\/redo"/); assert.match(page, /Set up printing|Print setup/);
  assert.equal((await req(env, 'POST', `/admin/designs/${rows[0].id}/keep`, { cookie })).status, 200);
  const g = (await publicGallery(env)).designs.find((d) => d.ref === 'u' + rows[0].id);
  assert.ok(g && hasPhotoSpot(g), 'the card builder offers a photo on it');
  const art = await loadDesignArt(env, { design_ref: 'u' + rows[0].id, order_id: null, id: null });
  assert.ok(art?.front, 'the printer reads its art'); assert.ok(art.spec.slot);
});

test('Redo swaps one draft for a fresh try (old one retired, not deleted); only AI drafts can be redone', async () => {
  const s = stub();
  const env = await makeEnv({ RUNWARE_API_KEY: KEY, RUNWARE_FETCH: s.f }); const cookie = await login(env);
  await make(env, cookie);
  const [first] = await ai(env);
  const r = await req(env, 'POST', `/admin/designs/${first.id}/redo`, { cookie });
  assert.equal(r.status, 200); assert.match(await text(r), /fresh try/);
  assert.equal((await ai(env)).length, 8); assert.equal((await ai(env, 'retired')).length, 1);
  assert.equal(JSON.parse(s.calls.filter((c) => c.init.method === 'POST').at(-1).init.body).length, 1, 'a redo makes one');
  assert.equal((await req(env, 'POST', `/admin/designs/${first.id}/redo`, { cookie })).status, 409, 'a retired one cannot be redone');
  const lib = await env.DB.prepare("SELECT id FROM card_designs WHERE source!='ai' LIMIT 1").first();
  if (lib) assert.equal((await req(env, 'POST', `/admin/designs/${lib.id}/redo`, { cookie })).status, 409);
});

test('the daily ceiling: the sixth press is refused before Runware is called', async () => {
  const s = stub();
  const env = await makeEnv({ RUNWARE_API_KEY: KEY, RUNWARE_FETCH: s.f }); const cookie = await login(env);
  for (let i = 0; i < 5; i++) assert.equal((await make(env, cookie)).status, 200);
  const before = s.calls.length;
  const r = await make(env, cookie);
  assert.equal(r.status, 429); assert.match(await text(r), /40 designs today/);
  assert.equal(s.calls.length, before);
});

test('Runware refuses: plain words, her key never shown, nothing saved; a short batch says how many were left out', async () => {
  const bad = stub({ errors: [{ message: `Invalid key ${KEY}` }] });
  const env = await makeEnv({ RUNWARE_API_KEY: KEY, RUNWARE_FETCH: bad.f }); const cookie = await login(env);
  const r = await make(env, cookie);
  const t = await text(r);
  assert.equal(r.status, 502); assert.match(t, /Runware said/); assert.ok(!t.includes(KEY));
  assert.equal((await ai(env)).length, 0);
  env.RUNWARE_FETCH = stub({ count: 6 }).f;
  assert.match(await text(await make(env, cookie)), /6 new designs.*2 did not come out right/s);
});

test('drag to reorder: the shown designs swap places in the full order; crossing a group or a stale list moves nothing', async () => {
  const env = await makeEnv(); const cookie = await login(env);
  const add = (n) => env.DB.prepare("INSERT INTO card_designs(name,source,style,occasions,status,sort,front_key,front_type,width,height,created_at,updated_at) VALUES(?,'library','soft',',sympathy,','live',?,'k','image/png',1,1,'x','x')").bind('D' + n, n).run();
  for (let n = 1; n <= 3; n++) await add(n);
  const [a, b, c] = (await env.DB.prepare("SELECT id FROM card_designs WHERE status='live' ORDER BY sort").all()).results;
  const page = await text(await req(env, 'GET', '/admin/designs?show=live', { cookie }));
  assert.match(page, /js\/reorder\.js/); assert.match(page, /draggable="true"/); assert.match(page, /Move up/, 'Move up and down stay for keyboards and phones');
  const send = (ids, ck = cookie) => { const f = new FormData(); f.set('ids', ids.join(',')); return req(env, 'POST', '/admin/designs/order', { form: f, cookie: ck }); };
  const sorts = async () => (await env.DB.prepare("SELECT id FROM card_designs WHERE status='live' ORDER BY sort").all()).results.map((r) => r.id);
  assert.equal((await send([b.id, a.id, c.id])).status, 200);
  assert.deepEqual(await sorts(), [b.id, a.id, c.id]);
  await env.DB.prepare('UPDATE card_designs SET pinned=1 WHERE id=?').bind(c.id).run();
  const before = await sorts();
  assert.equal((await send([b.id, c.id])).status, 400, 'a pinned one cannot be dropped among the rest');
  assert.equal((await send([b.id, 999999])).status, 409, 'a list that changed meanwhile');
  assert.deepEqual(await sorts(), before, 'refused moves change nothing');
  assert.equal((await send([a.id, b.id], null)).status, 303, 'signed-out: sent to sign in');
});
