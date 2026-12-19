// Quick texts behind the "Text" button on every order with a phone number (her words 19 Dec 2026: "this should be like pnp repo where the customer
// number is preloaded and she can text them and it connects to her phone"). Brittny picks a ready-made text, it is filled in from the order, she can
// change any word, and "Open in Messages" opens it on her own iPhone (or her Mac linked to it) with the number already in. She presses Send herself:
// the site never sends a text and there is no paid text service. A value that is not on file is written "__" so she fills it in first.
// Copied from: seq23/p-n-p functions/_lib/quick-texts.mjs @ 12470178 (QUICK_TEXTS shape, fullText, smsHref rule), worded for Taylor-Made Milestones.
import { smsDigits } from './invoice.js';

export const BLANK = '__';
const or = (v, fb = BLANK) => (v ? v : fb);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const dayWords = (iso) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || '')); return m ? `${MONTHS[+m[2] - 1]} ${+m[3]}` : ''; };
const money = (c) => (c ? `$${(c / 100).toFixed(2).replace(/\.00$/, '')}` : '');

export const QUICK_TEXTS = [
  { id: 'got', t: 'Got your request', b: (c) => `Hi ${c.first}! Got your request for ${or(c.item, 'your order')}. I'll get back to you shortly.` },
  { id: 'date', t: 'Check the need-by date', b: (c) => `Hi ${c.first}! Just checking: you need ${or(c.item, 'it')} by ${or(c.needBy)}. Does that still work?` },
  { id: 'photos', t: 'Send me your photos', b: (c) => `Hi ${c.first}! Could you text me the photos you'd like used? The clearest copies you have work best.` },
  { id: 'invoice', t: 'Your invoice is ready', b: (c) => `Hi ${c.first}! Your invoice for ${or(c.item, 'your order')} is in your email${c.amount ? ` (${c.amount})` : ''}. Pay from the link there and I'll get started.` },
  { id: 'proof', t: 'Your proof is ready', b: (c) => `Hi ${c.first}! Your proof for ${or(c.item, 'your order')} is ready. Check your email to approve it, or text me any changes.` },
  { id: 'pay', t: 'Payment reminder', b: (c) => `Hi ${c.first}! Friendly reminder: ${or(c.amount, '$__')} is still due for order ${c.ref}. You can pay from the link in your email.` },
  { id: 'ready', t: 'Ready for pickup', b: (c) => `Hi ${c.first}! Your ${or(c.item, 'order')} is ready for pickup. What time works for you?` },
  { id: 'shipped', t: 'It shipped', b: (c) => `Hi ${c.first}! Your ${or(c.item, 'order')} is on its way${c.tracking ? `. Tracking: ${c.tracking}` : ''}.` },
  { id: 'late', t: 'Running late', b: (c) => `Hi ${c.first}! I'm running about __ minutes behind. So sorry, see you soon!` },
  { id: 'callme', t: 'Call me back', b: (c) => `Hi ${c.first}! I just tried to call you. Call me back when you can.` },
  { id: 'thanks', t: 'Thank you', b: (c) => `Hi ${c.first}! Thank you for choosing Taylor-Made Milestones. It was a pleasure!` },
];
export const QUICK_BY_ID = Object.fromEntries(QUICK_TEXTS.map((q) => [q.id, q]));

// The three that fit the order's stage best come first in the menu.
const BEST = {
  quote_requested: ['got', 'date', 'photos'], quote_sent: ['invoice', 'pay', 'callme'], awaiting_payment: ['pay', 'invoice', 'callme'],
  paid: ['photos', 'date', 'got'], proof_sent: ['proof', 'callme', 'got'], approved: ['date', 'got', 'callme'], in_production: ['date', 'got', 'callme'],
  ready: ['ready', 'shipped', 'late'], completed: ['thanks', 'got', 'callme'], cancelled: ['got', 'callme', 'late'],
};
export const bestFor = (stage) => BEST[stage] || BEST.quote_requested;
export const menuOrder = (stage) => { const b = bestFor(stage); return [...b.map((id) => QUICK_BY_ID[id]), ...QUICK_TEXTS.filter((q) => !b.includes(q.id))]; };

export const signOff = (S) => `\u2014 Brittny at ${S?.store_name || 'Taylor-Made Milestones'}`;
export function factsOf(o) {
  return {
    first: String(o.customer_name || '').trim().split(/\s+/)[0] || 'there', item: o.item_name || '', needBy: dayWords(o.need_by), ref: o.public_id,
    amount: o.total_cents && !o.paid_at ? money(o.total_cents) : '', tracking: o.tracking_number || '',
  };
}
export const fullText = (q, c, S) => `${q.b(c)}\n${signOff(S)}`;
export function smsHref(phone, body) { const d = smsDigits(phone); return d ? `sms:${d}?&body=${encodeURIComponent(body)}` : ''; }
