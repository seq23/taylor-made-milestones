import { html } from '../lib/util.js';
import { page, htmlResponse } from '../lib/layout.js';
import { TERMS_VERSION, MAX_DRAFTS_PER_CARD } from '../lib/config.js';

const draftNote = html`<div class="notice"><p><b>Draft.</b> This page is a working draft and has not been reviewed by a lawyer. The shop owner reviews it before the site opens.</p></div>`;

function terms(ctx) {
  const { S } = ctx;
  return htmlResponse(page(ctx, { title: 'Terms of sale', current: 'terms', desc: 'Terms of sale', body: html`<h1>Terms of sale</h1>${draftNote}
<p class="small">Version ${TERMS_VERSION}. ${S.business_name}, ${S.business_state}.</p>
<h2>Custom orders</h2>
<p>Each custom item is made for you. You give us a need-by date, photos and wording. We send a proof. Nothing is printed until you approve the proof by typing your name. Your approval, with its date and time, is kept as our record.</p>
<p>You pay the full price at checkout, before we start. For a quoted custom order, we email you the quote and you pay it in full before work starts. Prices on this site marked \u201csample price\u201d are not final until the shop owner confirms them.</p>
<h2>Need-by dates and rush</h2>
<p>We check your need-by date before you pay. If a rush option is open you see its fee before you pay. If a date cannot be met we say so before you pay.</p>
<h2>Photos you send</h2>
<p>You confirm you have the right to use every photo you upload. We may refuse a photo that looks like a studio or school portrait that carries a photographer\u2019s mark. We never post your photos publicly without your written permission.</p>
<h2>Refunds</h2>
<p>Our <a href="/refunds">refund policy</a> is part of these terms and is shown, with a box to tick, before you pay.</p>
<h2>${S.card_line_name} cards</h2>
<ul>
<li>The words on a card are <b>drafted with AI</b> from the memories you type in. You can edit every line, and you approve the final words before you pay. You can make up to ${MAX_DRAFTS_PER_CARD} drafts for each card.</li>
<li>A card is a keepsake you give. It is an imagined conversation. It is not a real message from the person you miss, and it never says it is.</li>
<li>Your name is shown on the back of the card as the sender.</li>
<li>You confirm you are family or close to the person you miss, that the memories are your own, and that the person getting the card would welcome it.</li>
<li>We do not print words that name a cause of death, give medical, legal or money advice, or tell the reader what to do. We may hold or refuse a card that breaks this, and refund you in full.</li>
<li>For holidays, the site shows an order-by date. If you order after it, you tick a box that the card may arrive late.</li>
</ul>
<h2>Funeral orders</h2>
<p>If you choose delivery to a funeral home, you are responsible for the funeral home\u2019s name and the date it needs the items. We may contact the funeral home to arrange delivery.</p>
<h2>Contact</h2><p>See <a href="/contact">Contact</a>.</p>` }));
}

function privacy(ctx) {
  const { S } = ctx;
  const keepCard = S.keep_card_days, keepMem = S.keep_memorial_days;
  return htmlResponse(page(ctx, { title: 'Privacy', desc: 'Privacy notice', body: html`<h1>Privacy</h1>${draftNote}
<h2>What we collect</h2>
<p>Your name, email, phone (if you give one), the photos and words you upload, the delivery or funeral home details, and for cards the memories and the mailing address you type in. We also keep a short record of when you approved a proof (time, a scrambled form of your network address, and your browser type) to answer a payment dispute.</p>
<h2>Who sees it</h2>
<ul>
<li><b>${S.business_name}</b>, who makes your order.</li>
<li><b>Stripe</b> takes your payment. We never see or store your card number.</li>
<li><b>Resend</b> sends our emails.</li>
<li><b>Anthropic</b> (the Claude AI service) receives the memories you type for a ${S.card_line_name} card so it can draft the words. It is used only to write that draft.</li>
<li><b>Cloudflare</b> hosts the site and stores files.</li>
<li><b>Cloudflare Turnstile</b> may check that you are a person on the card form.</li>
</ul>
<p>We do not sell your information. Photos are never shown in a public gallery or on social media without your written permission.</p>
<h2>How long we keep it</h2>
<ul>
<li><b>Card memories, words and card photos:</b> ${keepCard} days after the card is mailed, then the words and photos are deleted.</li>
<li><b>Photos and files for custom orders:</b> ${keepMem} days after the order is completed, so we can reprint on an anniversary, then deleted.</li>
<li><b>Unfinished drafts:</b> deleted after 7 days. Unpaid orders: after ${S.abandoned_unpaid_days} days.</li>
<li><b>Order records and proof approvals</b> (no photos) are kept so we can answer a payment dispute. They are not deleted automatically.</li>
</ul>
<h2>Asking us to delete</h2>
<p>Email us from <a href="/contact">Contact</a> with your order number and we will delete your photos and words by hand.</p>
<h2>Children</h2>
<p>This site is for adults. If the person who will get a card is under 18, there is a box on the form so we can handle it with extra care.</p>` }));
}

function refunds(ctx) {
  return htmlResponse(page(ctx, { title: 'Refund policy', current: 'refunds', desc: 'Refund policy', body: html`<h1>Refund policy</h1>
<h2>Custom orders (blankets, frames, magnets and the funeral package)</h2>
<ul>
<li>Your payment is <b>refunded in full until we send you the proof</b>. After we send the proof it is non-refundable, because the design work is done.</li>
<li>If we miss the need-by date we confirmed with you, <b>we refund you in full</b>.</li>
<li>If the mistake is ours, <b>we reprint it for free</b>.</li>
<li>If the mistake is in wording you approved, we reprint it at cost.</li>
</ul>
<h2>${ctx.S.card_line_name} cards</h2>
<ul>
<li>A <b>full refund before we print</b> your card.</li>
<li>After it is mailed: a <b>free reprint</b> if the printing is wrong or the mistake is ours, and <b>one free resend</b> if it is lost in the mail.</li>
</ul>
<h2>How to ask</h2><p>Use <a href="/contact">Contact</a> and give your order number.</p>` }));
}

function contact(ctx) {
  const { S } = ctx;
  return htmlResponse(page(ctx, { title: 'Contact', current: 'contact', desc: 'Contact', body: html`<h1>Contact</h1>
<p>${S.business_name}, ${S.business_state}.</p>
<div class="kv">
${S.contact_email ? html`<p>Email: <a href="mailto:${S.contact_email}">${S.contact_email}</a></p>` : ''}
${S.contact_phone ? html`<p>Text: ${S.contact_phone}</p>` : ''}
${!S.contact_email && !S.contact_phone ? html`<p>Contact details appear here once the shop owner adds them in Settings.</p>` : ''}
<p>Pickup: ${S.pickup_address}</p></div>
<p class="small">For an order, please include your order number.</p>` }));
}

export const legalRoutes = [
  ['GET', /^\/terms$/, terms],
  ['GET', /^\/privacy$/, privacy],
  ['GET', /^\/refunds$/, refunds],
  ['GET', /^\/contact$/, contact]
];
