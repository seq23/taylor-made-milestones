// Test harness: runs the real Worker (src/index.js handle) against an in-memory D1 and R2 from wrangler's platform proxy.
import { fileURLToPath } from 'node:url';
import { getPlatformProxy } from 'wrangler';
import { readFileSync, readdirSync } from 'node:fs';
import { handle } from '../src/index.js';

export const ORIGIN = 'http://localhost';
export const PASS = 'a-long-test-password';

const ALL = [];
export async function disposeAll() { for (const e of ALL.splice(0)) await e.dispose(); }

export async function makeEnv(extra = {}, { seed = true } = {}) {
  const proxy = await getPlatformProxy({ configPath: fileURLToPath(new URL('../wrangler.toml', import.meta.url)), persist: false });
  const clean = { STRIPE_SECRET_KEY: undefined, STRIPE_WEBHOOK_SECRET: undefined, ANTHROPIC_API_KEY: undefined, RESEND_API_KEY: undefined, EMAIL_FROM: undefined, TURNSTILE_SECRET_KEY: undefined, TURNSTILE_SITE_KEY: undefined, ALLOW_TEST_CHECKOUT: undefined };
  const env = { ...proxy.env, ...clean, ADMIN_SESSION_KEY: 'test-session-key-test-session-key', ...extra };
  const files = readdirSync(new URL('../migrations/', import.meta.url)).filter((f) => f.endsWith('.sql')).sort();
  const sqls = files.map((f) => readFileSync(new URL('../migrations/' + f, import.meta.url), 'utf8'));
  if (seed) sqls.push(readFileSync(new URL('../seed/seed.sql', import.meta.url), 'utf8'));
  for (const sql of sqls) {
    for (const stmt of sql.split(/;\s*(?:\n|$)/).map((s) => s.replace(/^\s*--.*$/gm, '').trim()).filter(Boolean)) await env.DB.prepare(stmt).run();
  }
  env.dispose = () => proxy.dispose();
  ALL.push(env);
  return env;
}

export function req(env, method, path, { form, headers = {}, cookie, origin = ORIGIN } = {}) {
  const h = { ...headers };
  if (cookie) h.cookie = cookie;
  let body;
  if (form) {
    if (form instanceof FormData) body = form;
    else { body = new URLSearchParams(Object.entries(form).flatMap(([k, v]) => (Array.isArray(v) ? v.map((x) => [k, x]) : [[k, v]]))).toString(); h['content-type'] = 'application/x-www-form-urlencoded'; }
  }
  if (method === 'POST') h.origin = h.origin ?? origin;
  return handle(new Request(origin + path, { method, headers: h, body, redirect: 'manual' }), env, {});
}
export const text = async (res) => res.text();
export const loc = (res) => res.headers.get('location');

// First call on a fresh env creates the owner password through the real first-run screen; later calls sign in.
export async function login(env, pass = PASS) {
  const first = await req(env, 'POST', '/admin/setup', { form: { np: pass, np2: pass, email: 'owner@example.com' } });
  let c = first.headers.get('set-cookie');
  if (!c) c = (await req(env, 'POST', '/admin/login', { form: { pass } })).headers.get('set-cookie') || '';
  return c.split(';')[0];
}

// Tiny valid images (the server reads the real bytes).
export function png(w = 2000, h = 2000) {
  const b = new Uint8Array(33);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  const dv = new DataView(b.buffer); dv.setUint32(16, w); dv.setUint32(20, h);
  return b;
}
export const fileOf = (bytes, name = 'p.png', type = 'image/png') => new File([bytes], name, { type });
export const pdf = () => new Uint8Array([...'%PDF-1.4\n1 0 obj<<>>endobj\n'].map((c) => c.charCodeAt(0)));

const tokenIn = (s, re) => (s.match(re) || [])[1];
export async function outbox(env) { return (await env.DB.prepare('SELECT * FROM outbox ORDER BY id').all()).results; }

// Build a custom order up to "payment pending" through the real routes. Returns { pub, t, cookieless }.
export async function buildOrder(env, { slug = 'memorial-blanket', needInDays = 14, delivery = 'pickup', extra = {} } = {}) {
  const draftRes = await handle(new Request(ORIGIN + '/api/draft', { method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/json' }, body: JSON.stringify({ item: slug }) }), env, {});
  const { draft, token } = await draftRes.json();
  const fd = new FormData(); fd.set('draft', draft); fd.set('token', token); fd.set('kind', 'photo'); fd.set('file', fileOf(png()));
  const up = await handle(new Request(ORIGIN + '/api/upload', { method: 'POST', headers: { origin: ORIGIN }, body: fd }), env, {});
  const need = new Date(Date.now() + needInDays * 86400000 + 86400000).toISOString().slice(0, 10);
  const r = await req(env, 'POST', `/shop/${slug}`, { form: { draft, token, name: 'Pat Example', email: 'pat@example.com', need_by: need, words: 'In loving memory of Sam Example', qty_blanket: '1', qty_frame: '1', qty_magnets: '1', ...extra } });
  return { pub: draft, t: token, need, upload: await up.json(), res: r };
}
export async function payNow(env, { pub, t }, delivery = 'pickup') {
  const r = await req(env, 'POST', `/checkout/${pub}`, { form: { t, delivery, agree: '1' } });
  const sess = loc(r);
  if (!sess || !sess.startsWith('/test-checkout/')) return { r, paid: false };
  const sid = sess.split('?')[0].split('/').pop();
  const p = await req(env, 'POST', `/test-checkout/${sid}`, { form: { t, result: 'pay' } });
  return { r, p, paid: true, sid };
}

export async function hmacHex(secret, msg) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return [...new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(msg)))].map((b) => b.toString(16).padStart(2, '0')).join('');
}
export async function signedWebhook(env, secret, event, { t = Math.floor(Date.now() / 1000), badSig = false } = {}) {
  const raw = JSON.stringify(event);
  const sig = badSig ? 'deadbeef' : await hmacHex(secret, `${t}.${raw}`);
  return handle(new Request(ORIGIN + '/webhooks/stripe', { method: 'POST', headers: { 'stripe-signature': `t=${t},v1=${sig}`, 'content-type': 'application/json' }, body: raw }), env, {});
}
