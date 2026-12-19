// Self-serve "Cancel this card" for Heavenly Hello. The promise on the order page: cancel within N minutes of paying (policy card_cancel_minutes,
// default 60), before it is printed, for a full refund. Rules, in order of importance:
//   1. NEVER after the card has gone to Cardly. A card is "held" first (its print row becomes 'cancelled', which no queue, retry or admin
//      button touches), and only then is the money returned. If the card is already claimed, sent, held for a possible Cardly order or
//      anything we cannot be sure of, the cancel is refused and the hold is undone.
//   2. If the refund fails, the card stays held (it will not print) and the owner is told; the customer may press the button again.
//   3. The window is strict: paid_at + N minutes is already too late (the print queue starts then).
import { nowIso } from './util.js';

const MIN = 60000;
export const cancelMinutes = (S) => Number(S.tok_card_cancel_minutes) || 60;

// open = may still be cancelled. An unreadable paid_at is closed, never open.
export function windowOpen(paidAt, S, now = Date.now()) {
  const t = Date.parse(paidAt || '');
  if (!Number.isFinite(t)) return false;
  return now - t < cancelMinutes(S) * MIN;
}

const FREE = "('waiting','needs_art_ok','no_credit','failed')";
// Cards the printer has stopped on (art waiting for the owner's OK, no Cardly credit, or failed): nothing is on its way, so the customer may
// still cancel after the window. 'held' and 'waiting' are NOT here: a held card may already exist at Cardly, a waiting one may be about to go.
// holdCard's SQL guard (no Cardly order id, no placing mark, not locked) is the last word either way.
export const STOPPED = ['needs_art_ok', 'no_credit', 'failed'];
export const stoppedForever = (cards) => cards.length > 0 && cards.every((c) => (c.status === 'paid' && STOPPED.includes(c.print_status)) || c.status === 'cancelled');

// Hold one paid card so nothing can print it. Returns an undo function, or null when the card cannot be held (so it may already be on its way).
export async function holdCard(env, card) {
  const now = nowIso();
  const why = 'Cancelled by the customer. Do not print.';
  let prev = null, inserted = false;
  for (let tries = 0; tries < 3 && !inserted; tries++) {
    const row = await env.DB.prepare('SELECT status, reason FROM card_prints WHERE card_id=?').bind(card.id).first();
    if (!row) {
      const r = await env.DB.prepare("INSERT OR IGNORE INTO card_prints(card_id,status,reason,next_at,created_at,updated_at) VALUES(?,'cancelled',?,?,?,?)").bind(card.id, why, now, now, now).run();
      if (r.meta.changes) inserted = true;
      continue; // lost a race with the queue: read the row it made
    }
    if (!['waiting', 'needs_art_ok', 'no_credit', 'failed'].includes(row.status)) return null;
    const u = await env.DB.prepare(`UPDATE card_prints SET status='cancelled', reason=?, updated_at=? WHERE card_id=? AND status=? AND status IN ${FREE} AND locked_until IS NULL AND cardly_order_id IS NULL AND place_started_at IS NULL`).bind(why, now, card.id, row.status).run();
    if (!u.meta.changes) return null;
    prev = row; break;
  }
  if (!inserted && !prev) return null;
  const undo = async () => {
    if (inserted) await env.DB.prepare("DELETE FROM card_prints WHERE card_id=? AND status='cancelled'").bind(card.id).run();
    else await env.DB.prepare("UPDATE card_prints SET status=?, reason=?, updated_at=? WHERE card_id=? AND status='cancelled'").bind(prev.status, prev.reason, nowIso(), card.id).run();
  };
  const flip = await env.DB.prepare("UPDATE cards SET status='cancelled' WHERE id=? AND status='paid'").bind(card.id).run();
  if (!flip.meta.changes) { await undo(); return null; }
  return async () => { await undo(); await env.DB.prepare("UPDATE cards SET status='paid' WHERE id=? AND status='cancelled'").bind(card.id).run(); };
}

// Hold every paid card of the order, all or none.
export async function holdOrder(env, cards) {
  const undos = [];
  for (const c of cards) {
    if (c.status === 'cancelled') continue; // held by an earlier press whose refund did not go through
    const u = await holdCard(env, c);
    if (!u) { for (const f of undos.reverse()) await f(); return false; }
    undos.push(u);
  }
  return true;
}
