// Heavenly Hello cards -> Cardly (print and mail). One row per card in card_prints; this file is the whole state machine.
// Money rules (each has a test and a mutation row):
//  - prints ONLY cards.approved_turns_json (checked against approved_hash), never the editable draft;
//  - every order says sender.omitAddress (cardly.js refuses otherwise);
//  - a card is ordered at most once: a claim (changes==1), a fixed Idempotency-Key, and a 'placing' row that is never re-sent blindly after 12 h;
//  - 402 (no credit) HOLDS the card (status no_credit) and emails the owner; it is retried by itself when the balance comes back, never dropped;
//  - a Cardly "test mode" answer is never recorded as placed.
import { loadSettings, setSetting } from './db.js';
import { sha256Hex, nowIso } from './util.js';
import { sendEmail } from './email.js';
import { backSignoff, notifyOwner } from '../routes/common.js';
import { CardlyError, retryable, uploadArt, previewOrder, placeOrder, getBalance, getOrder } from './cardly.js';
import { renderCard, CardTooLong, exifOrientation, photoSlot } from './cardrender.js';
import { loadDesignArt } from './designart.js';
import { sniffImage } from './uploads.js';

const MIN = 60000, HOUR = 3600000;
const addMs = (iso, ms) => new Date(new Date(iso).getTime() + ms).toISOString();
export const MAX_ATTEMPTS = 6, PLACE_RETRY_WINDOW_MS = 12 * HOUR, LOW_BALANCE = 3;
export const TOPUP_URL = 'https://taylor-made-milestones.cardly.net/manage/credits/purchase';
export const refOf = (c) => `hh-card-${c.public_id}-${c.position}`;
export const backoff = (attempts) => Math.min(6 * HOUR, 10 * MIN * 2 ** Math.max(0, attempts - 1));

const upd = (env, id, f) => {
  const keys = Object.keys(f);
  return env.DB.prepare(`UPDATE card_prints SET ${keys.map((k) => k + '=?').join(',')}, updated_at=? WHERE id=?`).bind(...keys.map((k) => f[k]), nowIso(), id).run();
};
const siteUrl = (env) => env.SITE_URL || 'https://heavenlyhello.co';
const adminLink = (env) => siteUrl(env) + '/admin/cards';

// Once per day per kind, so a stuck queue is one email a day, not one per ten minutes.
async function dailyAlert(env, S, kind, subject, body) {
  const day = nowIso().slice(0, 10), key = 'cardly_alert_' + kind;
  if (S[key] === day) return false;
  await setSetting(env, key, day); S[key] = day;
  await notifyOwner(env, S, { subject, body, kind: 'cardly-' + kind });
  return true;
}
const fail = async (env, S, row, c, reason, { alert = true } = {}) => {
  await upd(env, row.id, { status: 'failed', reason, locked_until: null });
  if (alert) await notifyOwner(env, S, { subject: `Card ${c.public_id} #${c.position} did not print`, kind: 'cardly-failed', orderId: c.order_id, body: `${reason}\n\nFix it or mail it by hand, then open ${adminLink(env)}.` });
  return 'failed';
};

// Which paid cards go to the queue by themselves: paid, approved words present and not deleted, a paid card payment, and approved after the
// switch was turned on (older cards stay for hand mailing: Brittny can still queue one with "Send to Cardly").
export async function enqueueDue(env, S, now = nowIso()) {
  const from = S.cardly_auto_from;
  if (!from) return 0;
  const { results } = await env.DB.prepare(`SELECT c.id, c.approved_at FROM cards c JOIN orders o ON o.id=c.order_id
    WHERE c.status='paid' AND c.approved_turns_json IS NOT NULL AND c.text_deleted_at IS NULL AND c.approved_at>=?
    AND EXISTS (SELECT 1 FROM payments p WHERE p.order_id=o.id AND p.kind='card' AND p.status='paid')
    AND NOT EXISTS (SELECT 1 FROM card_prints k WHERE k.card_id=c.id)`).bind(from).all();
  const wait = (Number(S.tok_card_cancel_minutes) || 60) * MIN;
  for (const c of results) await env.DB.prepare("INSERT OR IGNORE INTO card_prints(card_id,status,next_at,created_at,updated_at) VALUES(?,'waiting',?,?,?)").bind(c.id, addMs(c.approved_at, wait), now, now).run();
  return results.length;
}
export async function queueNow(env, cardId) { // admin: queue one paid card by hand (still gated by art-OK, snapshot and idempotency)
  const c = await env.DB.prepare("SELECT id FROM cards WHERE id=? AND status='paid' AND approved_turns_json IS NOT NULL AND text_deleted_at IS NULL").bind(cardId).first();
  if (!c) return false;
  const now = nowIso();
  await env.DB.prepare("INSERT OR IGNORE INTO card_prints(card_id,status,next_at,created_at,updated_at) VALUES(?,'waiting',?,?,?)").bind(c.id, now, now, now).run();
  return true;
}

async function claim(env, id, now) {
  const r = await env.DB.prepare("UPDATE card_prints SET locked_until=?, updated_at=? WHERE id=? AND status IN ('waiting') AND next_at<=? AND (locked_until IS NULL OR locked_until<?)")
    .bind(addMs(now, 15 * MIN), now, id, now, now).run();
  return r.meta.changes === 1;
}

async function loadCard(env, cardId) {
  return env.DB.prepare("SELECT c.*, o.public_id, o.email, o.id AS oid FROM cards c JOIN orders o ON o.id=c.order_id WHERE c.id=?").bind(cardId).first();
}
async function readPhoto(env, c) {
  const f = await env.DB.prepare("SELECT r2_key, content_type FROM files WHERE card_id=? AND kind='card_photo' AND deleted_at IS NULL ORDER BY id DESC").bind(c.id).first();
  if (!f) return null;
  const o = await env.R2.get(f.r2_key);
  if (!o) throw new Error('The photo file is missing from storage.');
  const bytes = new Uint8Array(await o.arrayBuffer()), info = sniffImage(bytes);
  if (!info) throw new Error('The photo is not a readable picture.');
  if (info.type === 'image/heic') throw new Error('The photo is a HEIC picture the printer cannot read. Ask the buyer for a JPEG, or mail this card by hand.');
  if (!info.width || !info.height) throw new Error('The photo size could not be read.');
  return { bytes, w: info.width, h: info.height, orient: info.type === 'image/jpeg' ? exifOrientation(bytes) : 1 };
}
export function recipientOf(addr) {
  const a = addr || {}, name = String(a.a_name || '').trim().replace(/\s+/g, ' ');
  const sp = name.indexOf(' ');
  const r = { firstName: sp < 0 ? name : name.slice(0, sp), lastName: sp < 0 ? '' : name.slice(sp + 1), address: String(a.a_line1 || '').trim(), address2: String(a.a_line2 || '').trim(), city: String(a.a_city || '').trim(), region: String(a.a_state || '').trim(), postcode: String(a.a_zip || '').trim() };
  const missing = ['firstName', 'address', 'city', 'region', 'postcode'].filter((k) => !r[k]);
  return { r, missing };
}

// Render the 4 pages from the approved snapshot only.
export async function pagesFor(env, S, c) {
  const turns = JSON.parse(c.approved_turns_json);
  const design = await loadDesignArt(env, c);
  // A design whose front art is printed has its own photo spot; a design with no spot ignores the photo.
  const photo = design?.front && !photoSlot(design.spec) ? null : await readPhoto(env, c);
  return renderCard(env, { card: c, turns, S, photo, design });
}

async function artGate(env, S, row, c) { // the first N cards each need Brittny's tap on the art
  const need = Number(S.cardly_art_check_first ?? 20);
  if (row.art_ok_at || !(need > 0)) return true;
  const { n } = await env.DB.prepare('SELECT COUNT(*) n FROM card_prints WHERE art_ok_at IS NOT NULL').first();
  return n >= need;
}

// One card, one attempt. Never throws for a card problem: the outcome lands on the row.
export async function processOne(env, S, id, now = nowIso()) {
  if (!(await claim(env, id, now))) return 'skipped';
  const row = await env.DB.prepare('SELECT * FROM card_prints WHERE id=?').bind(id).first();
  const c = await loadCard(env, row.card_id);
  try {
    if (!c) return await fail(env, S, row, { public_id: '?', position: '?' }, 'The card is gone.', { alert: false });
    if (c.status === 'mailed') { await upd(env, id, { status: 'hand_mailed', reason: 'Marked mailed by hand.', locked_until: null }); return 'hand_mailed'; }
    if (c.status !== 'paid') { await upd(env, id, { status: 'held', reason: `The card is "${c.status}", not paid.`, locked_until: null }); return 'held'; }
    if (!c.approved_turns_json || c.text_deleted_at) return await fail(env, S, row, c, 'The approved words are gone, so there is nothing to print.');
    if ((await sha256Hex(c.approved_turns_json)) !== c.approved_hash) return await fail(env, S, row, c, 'The approved words do not match what the buyer approved at payment. Nothing was printed.');
    const paid = await env.DB.prepare("SELECT 1 x FROM payments WHERE order_id=? AND kind='card' AND status='paid'").bind(c.order_id).first();
    if (!paid) { await upd(env, id, { status: 'held', reason: 'No paid card payment on this order.', locked_until: null }); return 'held'; }
    const { r: recipient, missing } = recipientOf(JSON.parse(c.address_json || '{}'));
    if (missing.length) return await fail(env, S, row, c, `The mailing address is missing: ${missing.join(', ')}.`);

    let cost = row.credit_cost, artId = row.art_id, prevCard = row.preview_card_url, prevEnv = row.preview_envelope_url;
    if (!artId) {
      let pages;
      try { pages = await pagesFor(env, S, c); }
      catch (e) { return await fail(env, S, row, c, e instanceof CardTooLong ? e.message + ' Shorten it, or mail it by hand.' : 'The card art could not be made: ' + String(e.message || e).slice(0, 200)); }
      artId = await uploadArt(env, { name: refOf(c), pages });
      await upd(env, id, { art_id: artId });
    }
    if (!prevCard) {
      const p = await previewOrder(env, { artId, recipient });
      prevCard = p.cardUrl; prevEnv = p.envelopeUrl; cost = p.credit;
      await upd(env, id, { preview_card_url: prevCard, preview_envelope_url: prevEnv, credit_cost: p.credit, dispatch_date: p.dispatch, arrive_min: p.arriveMin, arrive_max: p.arriveMax });
    }
    if (!(await artGate(env, S, row, c))) {
      await upd(env, id, { status: 'needs_art_ok', reason: 'Look at the preview, then press "Art looks right".', locked_until: null });
      await notifyOwner(env, S, { subject: `Check the art on card ${c.public_id} #${c.position}`, kind: 'cardly-art', orderId: c.order_id, body: `The first ${S.cardly_art_check_first || 20} cards wait for your OK before they print.\n\nOpen ${adminLink(env)}, look at the preview, then press "Art looks right".` });
      return 'needs_art_ok';
    }
    // About to order. A row already 'placing' for hours may have been ordered: never send it again by itself.
    if (row.place_started_at && now > addMs(row.place_started_at, PLACE_RETRY_WINDOW_MS)) {
      await upd(env, id, { status: 'held', reason: `An order may already exist at Cardly (reference ${refOf(c)}). Check Cardly, then press "Mark hand-mailed" or "Retry".`, locked_until: null });
      await notifyOwner(env, S, { subject: `Card ${c.public_id} #${c.position}: check Cardly before it is ordered again`, kind: 'cardly-held', orderId: c.order_id, body: `A send did not finish. Look for ${refOf(c)} in Cardly, then use ${adminLink(env)}.` });
      return 'held';
    }
    await upd(env, id, { place_started_at: row.place_started_at || now });
    let placed;
    try { placed = await placeOrder(env, { artId, recipient, idempotencyKey: refOf(c), reference: refOf(c) }); }
    catch (e) {
      if (!(e instanceof CardlyError)) throw e;
      if (e.kind === 'credit') { // held, never dropped
        await upd(env, id, { status: 'no_credit', reason: 'Cardly has no credit. The card is held and will print by itself once credit is added.', place_started_at: null, locked_until: null, next_at: addMs(now, 30 * MIN) });
        await dailyAlert(env, S, 'credit', 'Add Cardly credit: paid cards are waiting', `Cardly has no credit, so paid cards are held (not lost). Add credit at the Cardly dashboard; they print by themselves within about 10 minutes.\n\nSee ${adminLink(env)}.`);
        return 'no_credit';
      }
      if (retryable(e)) { // might have gone through: the same Idempotency-Key makes the next try safe
        const attempts = row.attempts + 1;
        if (attempts >= MAX_ATTEMPTS) return await fail(env, S, row, c, `Cardly kept failing (${e.message}). It may or may not have been ordered; check Cardly for ${refOf(c)}.`);
        await upd(env, id, { status: 'waiting', attempts, reason: `Cardly is not answering (${e.kind}). Trying again.`, next_at: addMs(now, backoff(attempts)), locked_until: null });
        return 'waiting';
      }
      await upd(env, id, { place_started_at: null });
      return await fail(env, S, row, c, `Cardly said no: ${e.message}`.slice(0, 300));
    }
    await upd(env, id, { status: 'placed', reason: null, cardly_order_id: placed.id, placed_at: now, locked_until: null });
    await env.DB.prepare("UPDATE cards SET status='printed' WHERE id=? AND status='paid'").bind(c.id).run();
    await lowBalanceCheck(env, S, placed.balance, cost);
    return 'placed';
  } catch (e) {
    if (e instanceof CardlyError && e.kind === 'auth') { // a refused key stops everything: hold, one email a day, nothing is lost
      await upd(env, id, { status: 'held', reason: 'Cardly refused our key. Fix the key, then press Retry.', locked_until: null });
      await dailyAlert(env, S, 'auth', 'Cardly refused the key: cards are held', `Paid cards are held, not lost. Check the Cardly key on the site, then press Retry on each at ${adminLink(env)}.`);
      return 'held';
    }
    // an unexpected error (not a Cardly answer): keep the card waiting, count it, never lose it
    const attempts = row.attempts + 1;
    if (attempts >= MAX_ATTEMPTS) return await fail(env, S, row, c || { public_id: '?', position: '?' }, 'Repeated errors: ' + String(e.message || e).slice(0, 200));
    await upd(env, id, { status: 'waiting', attempts, reason: 'Error, trying again: ' + String(e.message || e).slice(0, 160), next_at: addMs(now, backoff(attempts)), locked_until: null });
    return 'waiting';
  }
}

// After every placed order read the balance (the order answer's, else a fresh read). At 3 or fewer: one email a day with the Top Up link.
// An unreadable balance sends nothing and never stops the card (it is already placed).
export async function lowBalanceCheck(env, S, known, cost) {
  let bal = Number(known);
  if (!Number.isFinite(bal)) { try { bal = await getBalance(env); } catch { return false; } }
  if (!Number.isFinite(bal) || bal > LOW_BALANCE) return false;
  const left = cost > 0 ? Math.floor(bal / cost) : Math.floor(bal);
  return dailyAlert(env, S, 'low', `Cardly credit is low: ${left} card${left === 1 ? '' : 's'} left`, `Cardly has ${bal} credit${bal === 1 ? '' : 's'} left, about ${left} more card${left === 1 ? '' : 's'}. Auto top-up is off, so add credit by hand before paid cards start to hold:\n\n${TOPUP_URL}\n\nCards that cannot be ordered are held, never lost: ${adminLink(env)}`);
}

// Ask Cardly where the placed orders are. The webhook only nudges this; nothing it says is believed.
export async function syncPlaced(env, S, limit = 30) {
  const { results } = await env.DB.prepare("SELECT k.*, o.email, o.public_id, c.occasion_name, c.recipient, c.position, c.order_id FROM card_prints k JOIN cards c ON c.id=k.card_id JOIN orders o ON o.id=c.order_id WHERE k.status IN ('placed','printed') AND k.cardly_order_id IS NOT NULL ORDER BY k.updated_at LIMIT ?").bind(limit).all();
  let n = 0;
  for (const k of results) {
    let o; try { o = await getOrder(env, k.cardly_order_id); } catch { continue; }
    if (o.shipped) {
      const up = await env.DB.prepare("UPDATE card_prints SET status='mailed', shipped_at=?, updated_at=? WHERE id=? AND status IN ('placed','printed')").bind(o.shipped, nowIso(), k.id).run();
      if (up.meta.changes === 1) {
        await env.DB.prepare("UPDATE cards SET status='mailed', mailed_at=? WHERE id=? AND status IN ('paid','printed')").bind(nowIso(), k.card_id).run();
        if (k.email) await sendEmail(env, { to: k.email, kind: 'mailed', orderId: k.order_id, subject: `Your card is in the mail (${k.public_id})`, body: `Your ${k.occasion_name} card for ${k.recipient} is on its way.\n\nIt goes by USPS First-Class with no tracking, so it usually takes a few days. If it has not arrived in ${S.tok_card_lost_report_days || '21'} days, write back and we will reprint it and mail it again at no charge.\n\n${S.store_name}` });
        n++;
      }
    } else if (o.lodged && k.status === 'placed') {
      await env.DB.prepare("UPDATE card_prints SET status='printed', printed_at=?, updated_at=? WHERE id=? AND status='placed'").bind(o.lodged, nowIso(), k.id).run();
    }
  }
  return n;
}

// The 10-minute cron. Sync always (when there is a key); only SEND while the switch is on.
export async function runCardPrints(env, now = nowIso()) {
  if (!env.CARDLY_API_KEY) return { skipped: 'no-key' };
  const S = await loadSettings(env);
  await syncPlaced(env, S);
  if (S.cardly_auto_send !== '1') return { sent: 0, auto: false };
  if (!S.cardly_auto_from) { // first run with the switch on: cards still inside their cancel window count, older ones stay for hand mailing
    S.cardly_auto_from = addMs(now, -(Number(S.tok_card_cancel_minutes) || 60) * MIN);
    await setSetting(env, 'cardly_auto_from', S.cardly_auto_from);
  }
  await enqueueDue(env, S, now);
  return { sent: await processDue(env, S, now), auto: true };
}
export async function processDue(env, S, now = nowIso(), max = 5) {
  // Cards held for credit come back to the queue only when the balance is really positive (an unreadable balance leaves them held).
  const held = await env.DB.prepare("SELECT COUNT(*) n FROM card_prints WHERE status='no_credit' AND next_at<=?").bind(now).first();
  if (held.n) {
    let bal = NaN; try { bal = await getBalance(env); } catch { /* unknown: stay held */ }
    if (bal > 0) await env.DB.prepare("UPDATE card_prints SET status='waiting', reason=NULL, next_at=?, updated_at=? WHERE status='no_credit' AND next_at<=?").bind(now, now, now).run();
    else await env.DB.prepare("UPDATE card_prints SET next_at=?, updated_at=? WHERE status='no_credit' AND next_at<=?").bind(addMs(now, 30 * MIN), now, now).run();
  }
  const { results } = await env.DB.prepare("SELECT id FROM card_prints WHERE status='waiting' AND next_at<=? AND (locked_until IS NULL OR locked_until<?) ORDER BY next_at LIMIT ?").bind(now, now, max).all();
  let n = 0;
  for (const r of results) { const out = await processOne(env, S, r.id, now); if (out === 'placed') n++; if (out === 'no_credit') break; }
  return n;
}

// ---- admin actions
export async function adminAct(env, S, id, act) {
  const k = await env.DB.prepare('SELECT * FROM card_prints WHERE id=?').bind(id).first();
  if (!k) return false;
  const now = nowIso();
  if (act === 'hold') { if (['waiting', 'needs_art_ok', 'no_credit', 'failed'].includes(k.status)) await upd(env, id, { status: 'held', reason: 'Held by hand.', locked_until: null }); return true; }
  if (act === 'retry') { if (['held', 'failed', 'needs_art_ok', 'no_credit'].includes(k.status)) await upd(env, id, { status: 'waiting', reason: null, attempts: 0, next_at: now, locked_until: null }); return true; }
  if (act === 'artok') { if (['needs_art_ok', 'waiting', 'held'].includes(k.status)) await upd(env, id, { art_ok_at: now, ...(k.status === 'needs_art_ok' ? { status: 'waiting', reason: null, next_at: now } : {}) }); return true; }
  if (act === 'send') { if (['waiting', 'held', 'failed', 'needs_art_ok', 'no_credit'].includes(k.status)) await upd(env, id, { status: 'waiting', reason: null, next_at: now, locked_until: null }); return true; }
  if (act === 'hand') {
    if (['placed', 'printed', 'mailed'].includes(k.status)) return false; // already at Cardly: do not mark it mailed by hand
    await upd(env, id, { status: 'hand_mailed', reason: 'Mailed by hand.', locked_until: null });
    return true;
  }
  return false;
}
