// Scheduled work. Three crons in wrangler.toml: 12:00 and 13:00 UTC (the 7 AM summary; whichever one lands on the shop's
// 7 o'clock in its timezone sends it, and last_brief_date makes it once a day through the clock change) and 08:15 UTC (retention, then the orphan-photo cleanup: src/lib/photoclean.js).
import { loadSettings, setSetting } from './lib/db.js';
import { todayIn, hourIn, addDays, diffDays, pretty } from './lib/dates.js';
import { notifyOwner, stageLabel } from './routes/common.js';
import { nowIso, money } from './lib/util.js';
import { runCardPrints } from './lib/cardprint.js';
import { dueReminders, markReminded } from './lib/frontdesk.js';
import { retirePhotos } from './lib/photoclean.js';

const DAY = 86400000;
const isoDaysAgo = (now, n) => new Date(now.getTime() - n * DAY).toISOString();

// Deletes ONLY the R2 objects named in the files table (and marks those rows). Never lists the bucket and never deletes an order row. The approval_log is cleared only by step 4, after keep_approval_years.
// If R2 refuses, the row is left unmarked so the next night retries it. A failure is counted, never reported as deleted.
async function deleteFileRows(env, rows) {
  let deleted = 0, failed = 0;
  for (const f of rows) {
    try {
      await env.R2.delete(f.r2_key);
      await env.DB.prepare('UPDATE files SET deleted_at=? WHERE id=?').bind(nowIso(), f.id).run();
      deleted++;
    } catch { failed++; }
  }
  return { deleted, failed };
}

export async function retention(env, S, now = new Date()) {
  const keepCard = Number(S.keep_card_days) || 90, keepMem = Number(S.keep_memorial_days) || 365, unpaid = Number(S.abandoned_unpaid_days) || 30;
  const out = { approval_log: 0, card_files: 0, card_text: 0, order_files: 0, drafts: 0, unpaid: 0, failed: 0 };

  // 1. Cards: 90 days after mailed -> the card photo is deleted and the words, memories and address are cleared.
  const cardCut = isoDaysAgo(now, keepCard);
  const { results: oldCards } = await env.DB.prepare("SELECT id FROM cards WHERE status='mailed' AND mailed_at IS NOT NULL AND mailed_at < ? AND text_deleted_at IS NULL").bind(cardCut).all();
  for (const c of oldCards) {
    const { results: fs } = await env.DB.prepare('SELECT id,r2_key FROM files WHERE card_id=? AND deleted_at IS NULL').bind(c.id).all();
    const r = await deleteFileRows(env, fs); out.card_files += r.deleted; out.failed += r.failed;
    if (r.failed) continue; // keep the text too until the files are really gone, so the next run finishes the job
    await env.DB.prepare("UPDATE cards SET turns_json=NULL, drafts_json='[]', memories_json=NULL, approved_turns_json=NULL, address_json=NULL, how_they_talked=NULL, text_deleted_at=? WHERE id=?").bind(nowIso(), c.id).run();
    out.card_text++;
  }

  // 2. Memorial / custom orders: 1 year after completed -> their files (photos, proofs) are deleted. The order row and approval_log stay.
  const memCut = isoDaysAgo(now, keepMem);
  const { results: oldOrders } = await env.DB.prepare("SELECT id FROM orders WHERE completed_at IS NOT NULL AND completed_at < ? AND kind IN ('custom','quote')").bind(memCut).all();
  for (const o of oldOrders) {
    const { results: fs } = await env.DB.prepare('SELECT id,r2_key FROM files WHERE order_id=? AND card_id IS NULL AND deleted_at IS NULL').bind(o.id).all();
    const r = await deleteFileRows(env, fs); out.order_files += r.deleted; out.failed += r.failed;
  }

  // 3. Abandoned: a draft nobody paid for after 7 days, an unpaid order after 30. Only orders with no money and no proof ever.
  const draftCut = isoDaysAgo(now, 7), unpaidCut = isoDaysAgo(now, unpaid);
  const { results: stale } = await env.DB.prepare(`SELECT o.id, o.stage FROM orders o WHERE o.paid_at IS NULL
    AND ((o.stage='draft' AND o.created_at < ?) OR (o.stage IN ('awaiting_payment','quote_requested','quote_sent') AND o.created_at < ?))
    AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.order_id=o.id AND p.status='paid')
    AND NOT EXISTS (SELECT 1 FROM proofs pr WHERE pr.order_id=o.id)`).bind(draftCut, unpaidCut).all();
  for (const o of stale) {
    const { results: fs } = await env.DB.prepare('SELECT id,r2_key FROM files WHERE order_id=? AND deleted_at IS NULL').bind(o.id).all();
    const r = await deleteFileRows(env, fs); out.failed += r.failed;
    if (r.failed) continue;
    await env.DB.batch([
      env.DB.prepare('DELETE FROM files WHERE order_id=?').bind(o.id),
      env.DB.prepare('DELETE FROM cards WHERE order_id=?').bind(o.id),
      env.DB.prepare('DELETE FROM payments WHERE order_id=? AND status<>?').bind(o.id, 'paid'),
      env.DB.prepare('DELETE FROM orders WHERE id=?').bind(o.id)
    ]);
    if (o.stage === 'draft') out.drafts++; else out.unpaid++;
  }
  // 4. The typed-name approval log is kept keep_approval_years (default 2) and then deleted: only log rows older than that, never an order.
  const years = Math.max(1, Math.min(10, Number(S.keep_approval_years) || 2));
  const logCut = new Date(now.getTime() - years * 365 * DAY).toISOString();
  const pruned = await env.DB.prepare('DELETE FROM approval_log WHERE at < ?').bind(logCut).run();
  out.approval_log = pruned.meta?.changes || 0;
  await env.DB.prepare('INSERT INTO job_runs(job,ran_at,summary) VALUES(?,?,?)').bind('retention', nowIso(), JSON.stringify(out)).run();
  return out;
}

export async function dailyBrief(env, S, now = new Date(), { force = false } = {}) {
  const tz = S.timezone;
  const today = todayIn(tz, now);
  if (!force) {
    if (hourIn(tz, now) !== (Number(S.brief_hour_local) || 7)) return { skipped: 'not-the-hour' };
    if (S.last_brief_date === today) return { skipped: 'already-sent' };
  }
  if (!S.owner_email) {
    await env.DB.prepare('INSERT INTO job_runs(job,ran_at,summary) VALUES(?,?,?)').bind('brief', nowIso(), 'NOT SENT: no owner email set in Settings').run();
    return { skipped: 'no-owner-email' };
  }
  const q = async (sql, ...b) => (await env.DB.prepare(sql).bind(...b).all()).results;
  const open = await q("SELECT public_id,item_name,customer_name,need_by,stage,rush,paid_at FROM orders WHERE kind IN ('custom','quote') AND stage IN ('paid','proof_sent','approved','in_production','ready','quote_requested','quote_sent') ORDER BY COALESCE(need_by,'9999-12-31'), id");
  const newPaid = await q("SELECT COUNT(*) n FROM payments WHERE status='paid' AND paid_at >= ?", isoDaysAgo(now, 1));
  const waiting = await q("SELECT o.public_id FROM orders o JOIN proofs p ON p.order_id=o.id WHERE p.status='sent' AND p.sent_at < ?", isoDaysAgo(now, 2));
  const toMail = await q("SELECT COUNT(*) n FROM cards WHERE status IN ('paid','printed')");
  const lines = open.map((o) => {
    const left = o.need_by ? diffDays(o.need_by, today) : null;
    const when = o.need_by ? `${pretty(o.need_by)}${left < 0 ? ' (PAST)' : left <= 3 ? ` (${left} day${left === 1 ? '' : 's'})` : ''}` : 'no date';
    return `- ${when}: ${o.public_id} ${o.item_name || ''}${o.customer_name ? ' for ' + o.customer_name : ''}, ${stageLabel[o.stage] || o.stage}${o.rush ? ', RUSH' : ''}`;
  });
  const remind = await dueReminders(env, today);
  const remindText = remind.length ? `Reminders for today:\n${remind.map((o) => `- ${o.public_id} ${o.item_name || ''}${o.customer_name ? ' for ' + o.customer_name : ''}${o.need_by ? ', needed ' + pretty(o.need_by) : ''}`).join('\n')}\n\n` : '';
  const body = `Good morning. Here is ${pretty(today)}.\n\n${remindText}Payments received in the last day: ${newPaid[0].n}\nCards waiting to print or mail: ${toMail[0].n}\n${waiting.length ? `Proofs waiting on a customer for 2+ days: ${waiting.map((w) => w.public_id).join(', ')}\n` : ''}\nOpen orders, soonest need-by first:\n${lines.join('\n') || '(none)'}\n\nOpen the shop: /admin`;
  await notifyOwner(env, S, { subject: `${S.store_name}: ${open.length} open order${open.length === 1 ? '' : 's'}, ${pretty(today)}`, body, kind: 'brief', orderId: null });
  await markReminded(env, remind.map((o) => o.id));
  await setSetting(env, 'last_brief_date', today);
  await env.DB.prepare('INSERT INTO job_runs(job,ran_at,summary) VALUES(?,?,?)').bind('brief', nowIso(), `sent: ${open.length} open`).run();
  return { sent: true, open: open.length };
}

export async function runScheduled(event, env) {
  const S = await loadSettings(env);
  try {
    if (event.cron === '15 8 * * *') {
      const r = await retention(env, S);
      // Own try/catch: a photo-cleanup failure is logged and must never stop (or hide) the retention run above.
      try { await retirePhotos(env); } catch (e) { console.error('photo cleanup failed', e && e.stack || e); try { await env.DB.prepare('INSERT INTO job_runs(job,ran_at,summary) VALUES(?,?,?)').bind('FAILED photo-clean', nowIso(), String(e.message || e).slice(0, 300)).run(); } catch { /* nothing else to do */ } }
      return r;
    }
    if (event.cron === '*/10 * * * *') return await runCardPrints(env);
    return await dailyBrief(env, S);
  } catch (e) {
    console.error('scheduled job failed', event.cron, e && e.stack || e);
    try { await env.DB.prepare('INSERT INTO job_runs(job,ran_at,summary) VALUES(?,?,?)').bind('FAILED ' + event.cron, nowIso(), String(e.message || e).slice(0, 300)).run(); } catch { /* nothing else to do */ }
    throw e;
  }
}
