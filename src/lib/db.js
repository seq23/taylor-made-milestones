import { TOKEN_DEFAULTS } from './policies.js';
import { DEFAULT_SETTINGS } from './config.js';
import { nowIso } from './util.js';

export async function loadSettings(env) {
  const out = { ...DEFAULT_SETTINGS, ...TOKEN_DEFAULTS };
  try {
    const { results } = await env.DB.prepare('SELECT key, value FROM settings').all();
    for (const r of results) out[r.key] = r.value;
  } catch { /* fresh DB: defaults */ }
  // Her address never lives in the repo: the Settings row wins, else the OWNER_EMAIL secret.
  if (!out.owner_email && env.OWNER_EMAIL) out.owner_email = env.OWNER_EMAIL;
  return out;
}
export async function setSetting(env, key, value) {
  await env.DB.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').bind(key, String(value)).run();
}

// Fixed-window counter. Returns { allowed, retryAfter }.
export async function hit(env, key, limit, windowSec) {
  const now = Math.floor(Date.now() / 1000);
  const row = await env.DB.prepare('SELECT * FROM rate_limits WHERE key=?').bind(key).first();
  if (row && row.locked_until > now) return { allowed: false, retryAfter: row.locked_until - now };
  if (!row || now - row.window_start >= windowSec) {
    await env.DB.prepare('INSERT INTO rate_limits(key,count,window_start,locked_until) VALUES(?,?,?,0) ON CONFLICT(key) DO UPDATE SET count=1, window_start=?, locked_until=0').bind(key, 1, now, now).run();
    return { allowed: true };
  }
  const count = row.count + 1;
  await env.DB.prepare('UPDATE rate_limits SET count=? WHERE key=?').bind(count, key).run();
  return count > limit ? { allowed: false, retryAfter: windowSec - (now - row.window_start) } : { allowed: true };
}
export async function lockout(env, key, seconds) {
  const now = Math.floor(Date.now() / 1000);
  await env.DB.prepare('INSERT INTO rate_limits(key,count,window_start,locked_until) VALUES(?,0,?,?) ON CONFLICT(key) DO UPDATE SET locked_until=excluded.locked_until').bind(key, now, now + seconds).run();
}
export async function logEvent(env, { orderId, proofId = null, cardId = null, event, name = null, detail = null, ip = null, ua = null }) {
  await env.DB.prepare('INSERT INTO approval_log(order_id,proof_id,card_id,event,name,detail_json,ip_hash,ua,at) VALUES(?,?,?,?,?,?,?,?,?)')
    .bind(orderId, proofId, cardId, event, name, detail ? JSON.stringify(detail) : null, ip, ua ? String(ua).slice(0, 200) : null, nowIso()).run();
}
