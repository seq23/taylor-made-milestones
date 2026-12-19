// Email adapter. Every message is written to the outbox FIRST. With RESEND_API_KEY it is also sent;
// if the send fails (or there is no key) the row stays "unsent" so nothing is lost and nothing claims it went out.
// Docs: https://resend.com/docs/api-reference/emails/send-email
import { nowIso } from './util.js';

export async function sendEmail(env, { to, subject, body, kind, orderId = null }) {
  if (!to) return { ok: false, reason: 'no-recipient' };
  const r = await env.DB.prepare("INSERT INTO outbox(to_addr,subject,body,kind,order_id,status,created_at) VALUES(?,?,?,?,?,'unsent',?)")
    .bind(to, subject, body, kind, orderId, nowIso()).run();
  const id = r.meta.last_row_id;
  return await trySend(env, id);
}
export async function trySend(env, id) {
  const row = await env.DB.prepare('SELECT * FROM outbox WHERE id=?').bind(id).first();
  if (!row || row.status === 'sent') return { ok: row?.status === 'sent', id };
  if (!env.RESEND_API_KEY || !env.EMAIL_FROM) return { ok: false, id, reason: 'no-key' };
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({ from: env.EMAIL_FROM, to: [row.to_addr], subject: row.subject, text: row.body })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.id) throw new Error(`Resend ${res.status}`);
    await env.DB.prepare("UPDATE outbox SET status='sent', sent_at=?, provider_id=?, error=NULL WHERE id=?").bind(nowIso(), data.id, id).run();
    return { ok: true, id };
  } catch (e) {
    await env.DB.prepare("UPDATE outbox SET error=? WHERE id=?").bind(String(e.message || e).slice(0, 200), id).run();
    return { ok: false, id, reason: 'send-failed' };
  }
}
