// Admin passcode. Pattern from p-n-p functions/_lib/auth.mjs @ 61aefd9 (signed cookie that carries a fingerprint of the
// passcode so changing it signs every device out), upgraded to PBKDF2 with a per-passcode salt.
// The first passcode is the ADMIN_PASSCODE secret; once she sets one in Settings, a PBKDF2 hash in D1 replaces it.
import { b64url, safeEqual, sha256Hex, nowIso } from './util.js';
import { hit, lockout, setSetting } from './db.js';

export const COOKIE = 'tmm_admin';
const MAX_AGE = 30 * 86400;
const ITER = 100000; // Workers' PBKDF2 maximum
export const LOGIN_ATTEMPTS = 5, LOGIN_WINDOW = 900;
export const MIN_PASSCODE = 10;

async function pbkdf2(pass, saltHex, iter) {
  const salt = Uint8Array.from(saltHex.match(/../g).map((h) => parseInt(h, 16)));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, key, 256);
  return [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
export async function hashPasscode(pass) {
  const salt = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `pbkdf2$${ITER}$${salt}$${await pbkdf2(pass, salt, ITER)}`;
}
async function storedHash(env) { const r = await env.DB.prepare("SELECT value FROM settings WHERE key='passcode_hash'").first(); return r?.value || null; }
async function fingerprint(env) {
  const h = await storedHash(env);
  if (h) return (await sha256Hex('db:' + h)).slice(0, 16);
  if (env.ADMIN_PASSCODE) return (await sha256Hex('env:' + env.ADMIN_PASSCODE)).slice(0, 16);
  return null;
}
async function hmac(secret, msg) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64url(new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(msg))));
}
export const loginConfigured = (env) => Boolean(env.ADMIN_SESSION_KEY) && Boolean(env.DB);

export async function checkPasscode(env, pass) {
  const h = await storedHash(env);
  if (h) { const [, iter, salt, hex] = h.split('$'); return safeEqual(await pbkdf2(pass, salt, Number(iter)), hex); }
  if (!env.ADMIN_PASSCODE) return false; // nothing configured: nobody gets in
  return safeEqual(await sha256Hex('x:' + pass), await sha256Hex('x:' + env.ADMIN_PASSCODE));
}
export async function changePasscode(env, newPass) {
  if (!newPass || newPass.length < MIN_PASSCODE) return { ok: false, error: `Use at least ${MIN_PASSCODE} characters. A few words in a row is best.` };
  await setSetting(env, 'passcode_hash', await hashPasscode(newPass));
  return { ok: true };
}

// Returns { ok, cookie? , error?, locked? }
export async function attemptLogin(env, ip, pass, secure) {
  if (!env.ADMIN_SESSION_KEY) return { ok: false, error: 'Admin is not set up: ADMIN_SESSION_KEY is missing.' };
  const key = 'login:' + ip;
  const gate = await hit(env, key, LOGIN_ATTEMPTS, LOGIN_WINDOW);
  if (!gate.allowed) { await lockout(env, key, LOGIN_WINDOW); return { ok: false, locked: true, error: `Too many tries. Please wait ${Math.ceil((gate.retryAfter || LOGIN_WINDOW) / 60)} minutes and try again.` }; }
  if (!pass || !(await checkPasscode(env, pass))) return { ok: false, error: 'That passcode did not work.' };
  await env.DB.prepare('DELETE FROM rate_limits WHERE key=?').bind(key).run();
  return { ok: true, cookie: await issueCookie(env, secure) };
}
export async function issueCookie(env, secure) {
  const exp = Math.floor(Date.now() / 1000) + MAX_AGE;
  const fp = await fingerprint(env);
  const payload = `${exp}.${fp}`;
  return `${COOKIE}=${payload}.${await hmac(env.ADMIN_SESSION_KEY, payload)}; Path=/; Max-Age=${MAX_AGE}; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`;
}
export const clearCookie = () => `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`;
export async function isAuthed(request, env) {
  if (!env.ADMIN_SESSION_KEY) return false;
  const m = (request.headers.get('cookie') || '').split(';').map((s) => s.trim()).find((s) => s.startsWith(COOKIE + '='));
  if (!m) return false;
  const parts = m.slice(COOKIE.length + 1).split('.');
  if (parts.length !== 3) return false;
  const [exp, fp, sig] = parts;
  if (!(Number(exp) > Date.now() / 1000)) return false;
  const cur = await fingerprint(env);
  if (!cur || !safeEqual(fp, cur)) return false;
  return safeEqual(sig, await hmac(env.ADMIN_SESSION_KEY, `${exp}.${fp}`));
}
