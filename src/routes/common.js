import { html, raw, money, sha256Hex, randomToken, safeEqual, publicId, nowIso, json } from '../lib/util.js';
import { sendEmail } from '../lib/email.js';

export const tokenHash = (t) => sha256Hex('draft:' + String(t || ''));

// "$85" plus the sample tag until Brittany confirms her prices in Settings.
export const priceTag = (S, cents, { from = false } = {}) => html`<span class="price">${from ? 'from ' : ''}${money(cents)}</span>${S.prices_confirmed === '1' ? '' : html` <span class="sample">sample price \u2014 Brittany confirms</span>`}`;

export async function itemBySlug(env, slug) {
  const it = await env.DB.prepare('SELECT * FROM items WHERE slug=? AND active=1').bind(slug).first();
  if (!it) return null;
  return { ...it, config: JSON.parse(it.config_json || '{}') };
}

// Whoever holds the draft token may add photos and finish the order. The token is stored only as a hash.
export async function draftAuth(env, pub, token) {
  if (!pub || !token) return null;
  const o = await env.DB.prepare('SELECT * FROM orders WHERE public_id=?').bind(String(pub)).first();
  if (!o || !o.draft_token_hash) return null;
  if (!safeEqual(o.draft_token_hash, await tokenHash(token))) return null;
  return o;
}

export async function newDraft(env, { kind, itemId = null, itemName = null }) {
  const token = randomToken(18);
  let pub;
  for (let i = 0; i < 5; i++) {
    pub = publicId();
    try {
      const now = nowIso();
      const r = await env.DB.prepare("INSERT INTO orders(public_id,kind,stage,draft_token_hash,item_id,item_name,created_at,updated_at) VALUES(?,?,'draft',?,?,?,?,?)")
        .bind(pub, kind, await tokenHash(token), itemId, itemName, now, now).run();
      return { id: r.meta.last_row_id, pub, token };
    } catch (e) { if (i === 4) throw e; }
  }
}

export async function notifyOwner(env, S, { subject, body, kind, orderId }) {
  if (!S.owner_email) return;
  await sendEmail(env, { to: S.owner_email, subject, body, kind, orderId });
}

export const stageLabel = {
  draft: 'Not finished', awaiting_deposit: 'Waiting for the deposit', deposit_paid: 'Deposit paid',
  proof_sent: 'Proof sent', approved: 'Proof approved', in_production: 'Being made', ready: 'Ready',
  paid_in_full: 'Paid in full', quote_requested: 'Quote requested', quote_sent: 'Quote sent', cancelled: 'Cancelled'
};
export const STAGES = ['deposit_paid', 'proof_sent', 'approved', 'in_production', 'ready', 'paid_in_full'];
export const deliveryLabel = { pickup: 'Pickup', ship: 'Shipped', funeral_home: 'Delivered to the funeral home' };
export { json };
