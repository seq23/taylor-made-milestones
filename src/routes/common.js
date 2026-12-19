import { html, raw, money, sha256Hex, randomToken, safeEqual, publicId, nowIso, json } from '../lib/util.js';
import { sendEmail } from '../lib/email.js';

export const tokenHash = (t) => sha256Hex('draft:' + String(t || ''));

// "$85", or "from $85". Prices are real: there is no sample label.
export const priceTag = (S, cents, { from = false } = {}) => html`<span class="price">${from ? 'from ' : ''}${money(cents)}</span>`;

export async function itemBySlug(env, slug) {
  const it = await env.DB.prepare('SELECT * FROM items WHERE slug=? AND active=1').bind(slug).first();
  if (!it) return null;
  return { ...it, config: JSON.parse(it.config_json || '{}') };
}

// Whoever holds the draft token may add photos and finish the order. The token is stored only as a hash.
export async function draftAuth(env, pub, token) {
  if (!pub || !token) return null;
  const o = await env.DB.prepare('SELECT * FROM orders WHERE public_id=?').bind(String(pub)).first();
  if (!o || (!o.draft_token_hash && !o.lookup_token_hash)) return null;
  const h = await tokenHash(token);
  // The first link, or the one "Find my order" emailed to the order's own address.
  if (!(o.draft_token_hash && safeEqual(o.draft_token_hash, h)) && !(o.lookup_token_hash && safeEqual(o.lookup_token_hash, h))) return null;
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

// "We got your request": the customer's own confirmation, queued in the outbox like every email. It promises only what is true
// (we read it and reply with a price; nothing is charged yet) and never throws: with no email key it simply waits in the outbox.
export async function requestReceived(ctx, order, { name, email, what, token }) {
  try {
    const link = `${ctx.url.origin}/order/${order.public_id}?t=${encodeURIComponent(token)}`;
    await sendEmail(ctx.env, { to: email, kind: 'request-received', orderId: order.id, subject: `We got your request (${order.public_id})`,
      body: `Hi ${name},\n\nWe got your request${what ? ` for ${what}` : ''}. Your reference is ${order.public_id}.\n\nWhat happens next: we read it and email you a price and what we need from you. Nothing has been charged, and nothing is made until you say yes to a price.\n\nYou can see your request here:\n${link}\n\nIf anything is wrong or you want to add something, just reply to this email.\n\n${ctx.S.store_name}` });
  } catch { /* the request is already saved; the owner alert and the status page still work */ }
}

export const stageLabel = {
  draft: 'Not finished', awaiting_payment: 'Waiting for payment', paid: 'Paid',
  proof_sent: 'Proof sent', approved: 'Proof approved', in_production: 'Being made', ready: 'Ready', shipped: 'Shipped',
  completed: 'Done', quote_requested: 'Quote requested', quote_sent: 'Quote sent', cancelled: 'Cancelled'
};
export const STAGES = ['paid', 'proof_sent', 'approved', 'in_production', 'ready', 'shipped', 'completed'];
export const deliveryLabel = { pickup: 'Pickup', ship: 'Shipped' };
export { json };
// The one line printed on the back of every card (admin print sheet and the buyer's preview both use it).
export const backSignoff = (sender, lovedOne, lang = 'en') => lang === 'es'
  ? `Escrito con amor por ${sender || '\u2026'}, imaginando una conversación con ${lovedOne}.`
  : `Written with love by ${sender || '\u2026'}, imagining a conversation with ${lovedOne}.`;
