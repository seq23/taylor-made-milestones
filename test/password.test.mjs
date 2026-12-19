// Owner password: first-run creation, change, forgot/reset link, lockout. Real routes against in-memory D1.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, req, login, text, loc, outbox, disposeAll, PASS } from './helper.mjs';
after(disposeAll);

const MAIL = 'owner@example.com';
const NEW = 'second-long-password';
const tokenFrom = async (env) => { const m = (await outbox(env)).filter((o) => o.kind === 'password-reset').at(-1); return { m, token: m && (m.body.match(/\/admin\/reset\/([\w-]+)/) || [])[1] }; };

test('first run: /admin sends her to "Create your password"; no env passcode can open it', async () => {
  const env = await makeEnv({ ADMIN_PASSCODE: 'from-env-should-be-ignored' });
  const r = await req(env, 'GET', '/admin/login');
  assert.equal(r.status, 303); assert.equal(loc(r), '/admin/setup');
  const page = await text(await req(env, 'GET', '/admin/setup'));
  assert.match(page, /Create your password/); assert.match(page, /Type it again/);
  const env_login = await req(env, 'POST', '/admin/login', { form: { pass: 'from-env-should-be-ignored' } });
  assert.equal(env_login.headers.get('set-cookie'), null); assert.equal(loc(env_login), '/admin/setup');
});

test('first run: short or mismatched passwords are refused; a good one signs her in and stores only a slow hash', async () => {
  const env = await makeEnv();
  assert.equal((await req(env, 'POST', '/admin/setup', { form: { np: 'short', np2: 'short', email: MAIL } })).status, 400);
  assert.equal((await req(env, 'POST', '/admin/setup', { form: { np: PASS, np2: PASS + 'x', email: MAIL } })).status, 400);
  assert.equal((await req(env, 'POST', '/admin/setup', { form: { np: PASS, np2: PASS, email: 'not-an-email' } })).status, 400, 'her email is asked for');
  assert.equal((await env.DB.prepare('SELECT COUNT(*) n FROM owner_auth').first()).n, 0, 'nothing saved by refused attempts');
  const ok = await req(env, 'POST', '/admin/setup', { form: { np: PASS, np2: PASS, email: MAIL } });
  assert.equal(ok.status, 303); assert.equal(loc(ok), '/admin');
  assert.equal((await env.DB.prepare("SELECT value FROM settings WHERE key='owner_email'").first()).value, MAIL);
  const ck = ok.headers.get('set-cookie'); assert.match(ck, /HttpOnly/); assert.match(ck, /SameSite=Lax/); assert.match(ck, /Max-Age=2592000/);
  const row = await env.DB.prepare('SELECT hash FROM owner_auth').first();
  assert.match(row.hash, /^pbkdf2\$100000\$/); assert.ok(!row.hash.includes(PASS));
  const dump = JSON.stringify((await env.DB.prepare('SELECT * FROM settings').all()).results);
  assert.ok(!dump.includes(PASS) && !dump.includes('pbkdf2'), 'not in settings');
  assert.equal((await req(env, 'GET', '/admin', { cookie: ck.split(';')[0] })).status, 200);
});

test('first run screen cannot overwrite an existing password (page, POST and a double submit)', async () => {
  const env = await makeEnv();
  await login(env);
  const g = await req(env, 'GET', '/admin/setup'); assert.equal(g.status, 303); assert.equal(loc(g), '/admin/login');
  const p = await req(env, 'POST', '/admin/setup', { form: { np: 'attacker-chosen-password', np2: 'attacker-chosen-password' } });
  assert.equal(p.status, 303); assert.equal(p.headers.get('set-cookie'), null); assert.equal(loc(p), '/admin/login');
  assert.equal((await req(env, 'POST', '/admin/login', { form: { pass: 'attacker-chosen-password' } })).status, 401);
  assert.equal((await req(env, 'POST', '/admin/login', { form: { pass: PASS } })).status, 303, 'the real password still works');
  // two submits at once on a fresh DB: exactly one wins, the other does not replace it
  const env2 = await makeEnv();
  const [a, b] = await Promise.all(['one-long-password-a', 'two-long-password-b'].map((x) => req(env2, 'POST', '/admin/setup', { form: { np: x, np2: x, email: MAIL } })));
  assert.equal([a, b].filter((r) => r.headers.get('set-cookie')).length, 1);
  assert.equal((await env2.DB.prepare('SELECT COUNT(*) n FROM owner_auth').first()).n, 1);
});

test('change password: needs the current one, 10+ characters, signs OTHER devices out and keeps this one in', async () => {
  const env = await makeEnv();
  const a = await login(env);
  const b = (await req(env, 'POST', '/admin/login', { form: { pass: PASS } })).headers.get('set-cookie').split(';')[0];
  const wrong = await req(env, 'POST', '/admin/settings/password', { cookie: a, form: { cur: 'not-it-at-all-x', np: NEW, np2: NEW } });
  assert.equal(wrong.status, 400);
  const short = await req(env, 'POST', '/admin/settings/password', { cookie: a, form: { cur: PASS, np: 'short', np2: 'short' } });
  assert.equal(short.status, 400);
  const miss = await req(env, 'POST', '/admin/settings/password', { cookie: a, form: { cur: PASS, np: NEW, np2: NEW + 'z' } });
  assert.equal(miss.status, 400);
  assert.equal((await req(env, 'GET', '/admin', { cookie: b })).status, 200, 'refused changes sign nobody out');
  const ok = await req(env, 'POST', '/admin/settings/password', { cookie: a, form: { cur: PASS, np: NEW, np2: NEW } });
  assert.equal(ok.status, 303);
  const fresh = ok.headers.get('set-cookie').split(';')[0];
  assert.equal((await req(env, 'GET', '/admin', { cookie: b })).status, 303, 'the other device is signed out');
  assert.equal((await req(env, 'GET', '/admin', { cookie: a })).status, 303, 'the old cookie is dead');
  assert.equal((await req(env, 'GET', '/admin', { cookie: fresh })).status, 200, 'this device stays signed in');
  assert.equal((await req(env, 'POST', '/admin/login', { form: { pass: PASS } })).status, 401, 'old password is dead');
  assert.equal((await req(env, 'POST', '/admin/login', { form: { pass: NEW } })).status, 303);
  assert.equal((await req(env, 'POST', '/admin/settings/password', { form: { cur: NEW, np: 'x'.repeat(12), np2: 'x'.repeat(12) } })).status, 303, 'signed-out callers are bounced to login');
  assert.equal((await req(env, 'POST', '/admin/login', { form: { pass: 'x'.repeat(12) } })).status, 401, '...and nothing changed');
});

test('forgot password: link goes to the owner email, works once, expires in 30 minutes, never says whether an address exists', async () => {
  const env = await makeEnv();
  await login(env);
  await env.DB.prepare("INSERT OR REPLACE INTO settings(key,value) VALUES('owner_email','owner@example.com')").run();
  const r = await req(env, 'POST', '/admin/forgot', {});
  assert.equal(r.status, 200); assert.match(await text(r), /reset link is on its way/);
  const { m, token } = await tokenFrom(env);
  assert.equal(m.to_addr, 'owner@example.com'); assert.ok(token && token.length > 30);
  assert.match(m.body, /30 minutes/);
  const stored = JSON.stringify((await env.DB.prepare('SELECT * FROM reset_tokens').all()).results);
  assert.ok(!stored.includes(token), 'only a hash of the token is stored');
  assert.equal((await req(env, 'GET', '/admin/reset/' + token)).status, 200);
  assert.equal((await req(env, 'POST', '/admin/reset/' + token, { form: { np: 'short', np2: 'short' } })).status, 400);
  const done = await req(env, 'POST', '/admin/reset/' + token, { form: { np: NEW, np2: NEW } });
  assert.equal(done.status, 303); assert.equal(loc(done), '/admin/login');
  assert.equal((await req(env, 'POST', '/admin/login', { form: { pass: NEW } })).status, 303);
  assert.equal((await req(env, 'GET', '/admin/reset/' + token)).status, 410, 'single use');
  assert.equal((await req(env, 'POST', '/admin/reset/' + token, { form: { np: 'third-long-password', np2: 'third-long-password' } })).status, 410);
  assert.equal((await req(env, 'POST', '/admin/login', { form: { pass: NEW } })).status, 303, 'the reused link changed nothing');
});

test('reset link: expires after 30 minutes; a forged token fails; a password change kills open links', async () => {
  const env = await makeEnv();
  await login(env);
  await env.DB.prepare("INSERT OR REPLACE INTO settings(key,value) VALUES('owner_email','owner@example.com')").run();
  await req(env, 'POST', '/admin/forgot', {});
  const { token } = await tokenFrom(env);
  const exp = (await env.DB.prepare('SELECT expires_at FROM reset_tokens').first()).expires_at;
  const mins = (Date.parse(exp) - Date.now()) / 60000; assert.ok(mins > 29 && mins <= 30, 'expires in 30 min, got ' + mins);
  assert.equal((await req(env, 'GET', '/admin/reset/' + 'A'.repeat(43))).status, 410);
  await env.DB.prepare('UPDATE reset_tokens SET expires_at=?').bind(new Date(Date.now() - 1000).toISOString()).run();
  assert.equal((await req(env, 'GET', '/admin/reset/' + token)).status, 410);
  assert.equal((await req(env, 'POST', '/admin/reset/' + token, { form: { np: NEW, np2: NEW } })).status, 410);
  assert.equal((await req(env, 'POST', '/admin/login', { form: { pass: PASS } })).status, 303, 'password unchanged');
  // a fresh link, then she changes her password while signed in: the open link is dead
  await req(env, 'POST', '/admin/forgot', {}); // may be rate-limited later; this is the 2nd
  const t2 = (await tokenFrom(env)).token;
  const cookie = (await req(env, 'POST', '/admin/login', { form: { pass: PASS } })).headers.get('set-cookie').split(';')[0];
  await req(env, 'POST', '/admin/settings/password', { cookie, form: { cur: PASS, np: NEW, np2: NEW } });
  assert.equal((await req(env, 'GET', '/admin/reset/' + t2)).status, 410);
});

test('forgot password is rate-limited and sends nothing when no owner email is set', async () => {
  const env = await makeEnv();
  await login(env);
  await env.DB.prepare("DELETE FROM settings WHERE key='owner_email'").run();
  for (let i = 0; i < 3; i++) assert.equal((await req(env, 'POST', '/admin/forgot', {})).status, 200);
  assert.equal((await outbox(env)).filter((o) => o.kind === 'password-reset').length, 0, 'no owner email: no mail');
  await env.DB.prepare("INSERT OR REPLACE INTO settings(key,value) VALUES('owner_email','owner@example.com')").run();
  assert.equal((await req(env, 'POST', '/admin/forgot', {})).status, 429, 'fourth request in an hour is refused');
  assert.equal((await outbox(env)).filter((o) => o.kind === 'password-reset').length, 0);
});

test('lockout: five wrong passwords lock the door even for the right one', async () => {
  const env = await makeEnv();
  await login(env);
  for (let i = 0; i < 5; i++) assert.equal((await req(env, 'POST', '/admin/login', { form: { pass: 'wrong-pass-' + i } })).status, 401);
  const r = await req(env, 'POST', '/admin/login', { form: { pass: PASS } });
  assert.equal(r.status, 429); assert.equal(r.headers.get('set-cookie'), null);
});

test('owner email: the OWNER_EMAIL secret is used when Settings has none, and then first run does not ask for it', async () => {
  const env = await makeEnv({ OWNER_EMAIL: 'secret-owner@example.com' });
  assert.ok(!/name="email"/.test(await text(await req(env, 'GET', '/admin/setup'))));
  await login(env);
  await req(env, 'POST', '/admin/forgot', {});
  assert.equal((await outbox(env)).find((o) => o.kind === 'password-reset').to_addr, 'secret-owner@example.com');
  const env2 = await makeEnv();
  assert.match(await text(await req(env2, 'GET', '/admin/setup')), /name="email"/);
});

test('a live shop cannot be claimed without the set-up code', async () => {
  const live = 'https://shop.example';
  const noSecret = await makeEnv();
  assert.equal((await req(noSecret, 'GET', '/admin/setup', { origin: live })).status, 403, 'no ADMIN_SETUP_CODE on a live host: locked');
  assert.equal((await req(noSecret, 'POST', '/admin/setup', { origin: live, form: { np: PASS, np2: PASS, email: MAIL } })).status, 403);
  const env = await makeEnv({ ADMIN_SETUP_CODE: 'the-right-code-123' });
  assert.equal((await req(env, 'GET', '/admin/setup', { origin: live })).status, 403, 'no code in the link');
  assert.equal((await req(env, 'POST', '/admin/setup', { origin: live, form: { code: 'wrong', np: PASS, np2: PASS, email: MAIL } })).status, 403, 'wrong code');
  const page = await text(await req(env, 'GET', '/admin/setup?code=the-right-code-123', { origin: live }));
  assert.match(page, /name="code" value="the-right-code-123"/);
  const ok = await req(env, 'POST', '/admin/setup', { origin: live, form: { code: 'the-right-code-123', np: PASS, np2: PASS, email: MAIL } });
  assert.equal(ok.status, 303); assert.equal(loc(ok), '/admin');
});
