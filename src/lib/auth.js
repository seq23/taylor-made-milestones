// Owner password. Pattern from p-n-p functions/_lib/auth.mjs @ 61aefd9 (signed cookie that carries a fingerprint of the
// password so changing it signs every device out), upgraded to PBKDF2 with a per-password salt.
// There is NO password in any env var or file: the first time /admin is opened the owner creates one (setupPassword),
// and only its slow hash is stored, in the owner_auth table (never in settings, never logged, never emailed).
import { b64url, safeEqual, sha256Hex, nowIso, randomToken, isEmail } from './util.js';
import { hit, lockout, setSetting } from './db.js';

export const COOKIE = 'tmm_admin';
const MAX_AGE = 30 * 86400;
const ITER = 100000; // Workers' PBKDF2 maximum
export const LOGIN_ATTEMPTS = 5, LOGIN_WINDOW = 900;
export const MIN_PASSWORD = 10;
export const RESET_MINUTES = 30;

async function pbkdf2(pass, saltHex, iter) {
  const salt = Uint8Array.from(saltHex.match(/../g).map((h) => parseInt(h, 16)));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, key, 256);
  return [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
export async function hashPassword(pass) {
  const salt = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `pbkdf2$${ITER}$${salt}$${await pbkdf2(pass, salt, ITER)}`;
}
async function storedHash(env) {
  try { const r = await env.DB.prepare('SELECT hash FROM owner_auth WHERE id=1').first(); return r?.hash || null; } catch { return null; }
}
export async function hasPassword(env) { return Boolean(await storedHash(env)); }
async function fingerprint(env) {
  const h = await storedHash(env);
  return h ? (await sha256Hex('db:' + h)).slice(0, 16) : null; // no password yet: no cookie can match
}
async function hmac(secret, msg) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64url(new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(msg))));
}
export const loginConfigured = (env) => Boolean(env.ADMIN_SESSION_KEY) && Boolean(env.DB);

// A few words in a row is the advice; the only hard rule is length (no composition rules).
export function strengthHint(pass) {
  const p = String(pass || '');
  if (p.length < MIN_PASSWORD) return `${MIN_PASSWORD - p.length} more characters needed`;
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(p)).length;
  return p.length >= 16 || (p.length >= 12 && kinds >= 2) ? 'Strong' : 'OK. A few words in a row is stronger.';
}
function checkNew(pass, confirm) {
  if (!pass || String(pass).length < MIN_PASSWORD) return `Use at least ${MIN_PASSWORD} characters. A few words in a row is best.`;
  if (confirm !== undefined && pass !== confirm) return 'The two passwords do not match.';
  return null;
}
export async function checkPassword(env, pass) {
  const h = await storedHash(env);
  if (!h) return false; // nothing set: nobody gets in
  const [, iter, salt, hex] = h.split('$');
  return safeEqual(await pbkdf2(pass, salt, Number(iter)), hex);
}

// First run only. INSERT OR IGNORE on the single row id=1 means a second caller (or a race) can never overwrite.
export async function setupPassword(env, ip, pass, confirm, email = null) {
  if (await hasPassword(env)) return { ok: false, exists: true };
  const gate = await hit(env, 'setup:' + ip, 10, 3600);
  if (!gate.allowed) return { ok: false, error: 'Too many tries. Please wait a while and try again.' };
  const bad = checkNew(pass, confirm); if (bad) return { ok: false, error: bad };
  if (email !== null && !isEmail(email)) return { ok: false, error: 'Please type your email address. Order alerts and password resets go there.' };
  const r = await env.DB.prepare('INSERT OR IGNORE INTO owner_auth(id,hash,updated_at) VALUES(1,?,?)').bind(await hashPassword(pass), nowIso()).run();
  if (!r.meta.changes) return { ok: false, exists: true };
  if (email) await setSetting(env, 'owner_email', email);
  return { ok: true };
}
// Needs the CURRENT password. The stored hash changes, so every other signed-in device is signed out; the caller gets a fresh cookie.
export async function changePassword(env, ip, current, pass, confirm) {
  const key = 'chpw:' + ip;
  const gate = await hit(env, key, LOGIN_ATTEMPTS, LOGIN_WINDOW);
  if (!gate.allowed) return { ok: false, error: 'Too many tries. Please wait a few minutes.' };
  if (!(await checkPassword(env, current || ''))) return { ok: false, error: 'Your current password did not match.' };
  const bad = checkNew(pass, confirm); if (bad) return { ok: false, error: bad };
  await env.DB.prepare('UPDATE owner_auth SET hash=?, updated_at=? WHERE id=1').bind(await hashPassword(pass), nowIso()).run();
  await env.DB.prepare('UPDATE reset_tokens SET used_at=? WHERE used_at IS NULL').bind(nowIso()).run();
  return { ok: true };
}

// Forgot password: one reset link to the owner email in Settings, valid 30 minutes, usable once. Only the token's hash is stored.
export async function startReset(env, ip, to, sendEmail, origin) {
  const g1 = await hit(env, 'reset:' + ip, 3, 3600), g2 = await hit(env, 'reset:all', 6, 3600);
  if (!g1.allowed || !g2.allowed) return { ok: false, limited: true };
  if (!to) return { ok: true, sent: false }; // same answer on screen either way: nothing is revealed
  const token = randomToken(32);
  await env.DB.prepare('INSERT INTO reset_tokens(token_hash,expires_at) VALUES(?,?)').bind(await sha256Hex('reset:' + token), new Date(Date.now() + RESET_MINUTES * 60000).toISOString()).run();
  await sendEmail(env, { to, subject: 'Reset your shop password', kind: 'password-reset', body: `Someone asked to reset the password for your shop's admin. If it was you, open this link within ${RESET_MINUTES} minutes (it works once):\n\n${origin}/admin/reset/${token}\n\nIf it was not you, ignore this email and nothing changes.` });
  return { ok: true, sent: true };
}
async function liveReset(env, token) {
  const h = await sha256Hex('reset:' + token);
  const row = await env.DB.prepare('SELECT token_hash, expires_at, used_at FROM reset_tokens WHERE token_hash=?').bind(h).first();
  return row && !row.used_at && row.expires_at > nowIso() ? h : null;
}
export async function resetTokenValid(env, token) { return Boolean(await liveReset(env, String(token || ''))); }
export async function finishReset(env, ip, token, pass, confirm) {
  const gate = await hit(env, 'resetuse:' + ip, 10, 3600);
  if (!gate.allowed) return { ok: false, error: 'Too many tries. Please wait a while.' };
  const h = await liveReset(env, String(token || ''));
  if (!h) return { ok: false, expired: true };
  const bad = checkNew(pass, confirm); if (bad) return { ok: false, error: bad };
  const used = await env.DB.prepare('UPDATE reset_tokens SET used_at=? WHERE token_hash=? AND used_at IS NULL').bind(nowIso(), h).run();
  if (!used.meta.changes) return { ok: false, expired: true }; // lost a race: single use
  await env.DB.prepare('UPDATE owner_auth SET hash=?, updated_at=? WHERE id=1').bind(await hashPassword(pass), nowIso()).run();
  await env.DB.prepare('UPDATE reset_tokens SET used_at=? WHERE used_at IS NULL').bind(nowIso()).run();
  return { ok: true };
}

// Returns { ok, cookie? , error?, locked? }
export async function attemptLogin(env, ip, pass, secure) {
  if (!env.ADMIN_SESSION_KEY) return { ok: false, error: 'Admin is not set up: ADMIN_SESSION_KEY is missing.' };
  const key = 'login:' + ip;
  const gate = await hit(env, key, LOGIN_ATTEMPTS, LOGIN_WINDOW);
  if (!gate.allowed) { await lockout(env, key, LOGIN_WINDOW); return { ok: false, locked: true, error: `Too many tries. Please wait ${Math.ceil((gate.retryAfter || LOGIN_WINDOW) / 60)} minutes and try again.` }; }
  if (!pass || !(await checkPassword(env, pass))) return { ok: false, error: 'That password did not work.' };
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
