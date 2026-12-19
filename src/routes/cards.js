import { loadSiteText } from '../lib/sitetext.js';
import { html, raw, money, clean, isEmail, toInt, redirect, formData, field, nowIso, clientIp } from '../lib/util.js';
import { page, htmlResponse, bannerHtml, flash, hostLinks, siteOrigin } from '../lib/layout.js';
import { HH_PAGES } from '../lib/landing-content.js';
import { occasionStatus, pretty } from '../lib/dates.js';
import { cardPrice } from '../lib/pricing.js';
import { generateDraft, AiUnavailable, TONES, TONE_LABELS } from '../lib/ai.js';
import { startCheckout, isLocalHost, testCheckoutAllowed } from '../lib/payments.js';
import { hit, logEvent } from '../lib/db.js';
import { MAX_DRAFTS_PER_CARD, MAX_CARDS_PER_ORDER } from '../lib/config.js';
import { checkoutBox, policyVersionString } from '../lib/policies.js';
import { isTnAddress, taxFor, taxPct } from '../lib/delivery.js';
import { draftAuth, newDraft, priceTag, backSignoff, notifyOwner } from './common.js';
import { refundInFull } from '../lib/fulfil.js';
import { sendEmail } from '../lib/email.js';
import { publicGallery } from '../lib/library.js';
import { resolveDesign, designsFor, isRef } from '../lib/pick.js';
import { designGrid, designStrip, frontPreview, hasPhotoSpot, verseOf } from '../lib/pickui.js';
import { windowOpen, cancelMinutes, holdOrder, stoppedForever } from '../lib/cardcancel.js';

const HEAVEN = { theme: 'heavenly', current: 'cards' };
const notFound = (ctx) => htmlResponse(page(ctx, { title: 'Not found', noindex: true, ...HEAVEN, body: html`<h1>We couldn\u2019t find that card</h1><p><a href="/cards">Start a card</a></p>` }), 404);
const sampleOk = (ctx) => isLocalHost(ctx.url) || ctx.env.ALLOW_TEST_CHECKOUT === '1';

async function turnstileOk(ctx, fd) {
  if (!ctx.env.TURNSTILE_SECRET_KEY) return true;
  try {
    const p = new URLSearchParams({ secret: ctx.env.TURNSTILE_SECRET_KEY, response: String(fd.get('cf-turnstile-response') || ''), remoteip: clientIp(ctx.request) });
    const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: p });
    return (await r.json()).success === true;
  } catch { return false; } // cannot check = refused
}
const tsWidget = (ctx) => ctx.env.TURNSTILE_SITE_KEY ? html`<div class="cf-turnstile" data-sitekey="${ctx.env.TURNSTILE_SITE_KEY}"></div>` : '';
const tsScripts = (ctx) => ctx.env.TURNSTILE_SITE_KEY ? ['https://challenges.cloudflare.com/turnstile/v0/api.js'] : [];

const STEPS = 5; // design, memories, words, finish, checkout
const steps = (n, strip = '') => html`<ol class="progress" aria-label="Step ${n} of ${STEPS}">${Array.from({ length: STEPS }, (_, i) => html`<li class="${i + 1 <= n ? 'on' : ''}"></li>`)}</ol><p class="stepname">Step ${n} of ${STEPS}</p>${strip}`;
const q = (t) => encodeURIComponent(t);

async function ownedCard(ctx, pub, cid) {
  const t = ctx.url.searchParams.get('t') || '';
  const o = await draftAuth(ctx.env, pub, t);
  if (!o || o.kind !== 'card') return {};
  const c = cid ? await ctx.env.DB.prepare('SELECT * FROM cards WHERE id=? AND order_id=?').bind(toInt(cid), o.id).first() : null;
  return { o, c, t };
}

// The sample on the Heavenly Hello home page: a made-up card, so a visitor sees front and inside before she shares anything.
// Names and words are invented and the page says so; the front is a Runware painting kept in public/img.
export const SAMPLE_CARD = {
  loved_one: 'Dorothy', sender: 'Nora',
  turns: [
    { voice: 'loved_one', text: 'Nora, I know the kitchen is too quiet today. Put the kettle on anyway.' },
    { voice: 'living', text: 'I did, Grandma. I used your blue cup, and I thought of you with every sip.' }
  ]
};
const sampleCard = () => html`<section id="sample" class="hh-sample"><h2>A sample card</h2>
<p class="small">Made up, so you can see how it looks. The names and words are invented. Your card is written from your own memories.</p>
<div class="hh-sample-pair">
  <figure class="hh-sample-front"><img src="/img/hh-sample-front.webp" width="525" height="720" alt="Front of a sample card: a soft watercolor of a calm lake at sunset, framed by blossoms, with a pale glow at the top where a photo would go" loading="lazy"><figcaption>Front, with your photo in the glow</figcaption></figure>
  <div class="hh-sample-inside"><p class="cap">Inside</p>${bubbles(SAMPLE_CARD.turns, false)}<p class="small">An imagined conversation. It is not ${SAMPLE_CARD.loved_one}\u2019s real words, and the card never says it is.</p></div>
</div></section>`;

async function picker(ctx) {
  const { S, occasions, today } = ctx;
  const T = await loadSiteText(ctx.env);
  const list = occasions.filter((o) => o.active);
  const tile = (o) => {
    const st = occasionStatus(o, today);
    const sub = !st.holiday ? 'Any day of the year' : st.pastCutoff ? `${pretty(st.date)} \u00b7 may arrive after` : `${pretty(st.date)} \u00b7 order by ${pretty(st.orderBy)}`;
    return html`<a class="tile" href="/cards/design?o=${o.slug}">${o.name}<small>${sub}</small></a>`;
  };
  const price = (n, label, cents) => html`<li><span class="hh-n">${label}</span>${priceTag(S, Number(cents))}</li>`;
  const lead = html`${bannerHtml(ctx)}<section class="hh-hero"><div class="hh-hero-in">
  <p class="hh-kicker">Keepsake cards</p>
  <h1>${S.card_line_name}</h1>
  <p class="hh-lede">${T('hh_lede')}</p>
  <p><a class="btn" href="#occasions">Start a card</a></p>
  <p class="small">The card is a gift from you. It is not their real words, and the card never says it is.</p>
</div></section>`;
  const body = html`<section id="how" class="hh-how"><h2>How it works</h2>
<ol class="hh-steps">
<li><b>Pick a design.</b> Choose the card you want, for the occasion, and see it larger first. Your photo goes in the oval.</li>
<li><b>Share your memories.</b> Tell us a few things you remember: a story, a saying, a quiet Sunday.</li>
<li><b>Edit every line.</b> We draft the words with AI, using only what you gave us, or you write them yourself. You change anything until it sounds like you.</li>
<li><b>We print and mail it.</b> Thick card stock, mailed in the United States to the person you choose.</li>
</ol></section>
${sampleCard()}
<section id="occasions"><h2>Choose the occasion</h2>
<div class="tiles">${list.map(tile)}</div>
<p class="small"><a href="/card-designs">Browse our card designs</a></p></section>
<section id="price"><h2>Price</h2>
<ul class="hh-prices">${price(1, 'One card', S.card_price_1)}${price(2, 'Two cards', S.card_price_2)}${price(3, 'Three cards', S.card_price_3)}</ul>
<p class="small">Printed on thick card stock and mailed in the United States by USPS First-Class within ${S.card_mail_days} business days, with no tracking. If it hasn\u2019t arrived in ${S.tok_card_lost_report_days || '21'} days, we reprint it free. Sales tax is added for Tennessee addresses. The words are drafted with AI from the memories you share, or you can write them yourself. You can edit every line. The AI is told to use only what you give it.</p></section>`;
  const o = siteOrigin(ctx);
  const ld = [
    { '@context': 'https://schema.org', '@type': 'Organization', name: S.card_line_name, url: `${o}/`, parentOrganization: { '@type': 'Organization', name: S.store_name }, description: 'Sympathy and remembrance cards written from the sender\u2019s memories, drafted with AI, edited by the sender, printed and mailed in the United States.' },
    { '@context': 'https://schema.org', '@type': 'WebSite', name: S.card_line_name, url: `${o}/` }
  ];
  const onHost = !!ctx.env.CARDS_HOST && ctx.url.hostname === ctx.env.CARDS_HOST || isLocalHost(ctx.url);
  const guides = !onHost ? '' : html`<section id="guides"><h2>Reading for a hard time</h2><ul class="lp-guides">${HH_PAGES.map((g) => html`<li><a href="/${g.slug}">${g.h1}</a></li>`)}</ul></section>`;
  return htmlResponse(page(ctx, { title: S.card_line_name, fullTitle: `Sympathy and remembrance cards mailed for you | ${S.card_line_name}`, lead, body: html`${body}${guides}`, ...HEAVEN, jsonld: ld, desc: 'A card for someone who is grieving, written from real memories. You edit every word, we print and mail it in the US. A gift from you, never their words.', canonical: hostLinks(ctx).offsite ? hostLinks(ctx).cards : (ctx.env.CARDS_HOST && ctx.url.hostname === ctx.env.CARDS_HOST ? '/' : '/cards') }));
}

function memoryForm(ctx, occ, v = {}, err = null, action, first = true, design = null) {
  const st = occasionStatus(occ, ctx.today);
  // The "Someone who is grieving" start is for a friend, neighbor or coworker who may not have known them well (panel D0).
  const sym = occ.slug === 'sympathy';
  return html`${err ? flash('error', err) : ''}
<form method="post" action="${action}" novalidate>
  <input type="hidden" name="o" value="${occ.slug}">${design ? html`<input type="hidden" name="d" value="${design.ref}">` : ''}
  <fieldset><legend>Who is it from, and for?</legend>
    <div class="field"><label for="loved_one">${sym ? 'The person who died' : 'The person you miss'}</label><input id="loved_one" name="loved_one" type="text" value="${v.loved_one || ''}" required><p class="help">Their first name, as you want it on the card.</p></div>
    <div class="field"><label for="recipient_calls_them">What the card\u2019s reader called them</label><input id="recipient_calls_them" name="recipient_calls_them" type="text" value="${v.recipient_calls_them || ''}"><p class="help">For example Mom, Papa, Aunt Jo.</p></div>
    <div class="field"><label for="recipient">Who will get the card</label><input id="recipient" name="recipient" type="text" value="${v.recipient || ''}" required></div>
    <div class="field"><label for="they_call_recipient">What your loved one called them</label><input id="they_call_recipient" name="they_call_recipient" type="text" value="${v.they_call_recipient || ''}"><p class="help">A nickname, if there was one.</p></div>
    <div class="field"><label for="relationship">How are they related?</label><input id="relationship" name="relationship" type="text" value="${v.relationship || ''}" placeholder="Their granddaughter"></div>
    <label class="check"><input type="checkbox" name="minor" value="1" ${v.minor ? raw('checked') : ''}><span>The person who will get this card is under 18.</span></label>
  </fieldset>
  <fieldset><legend>Your memories</legend>
    <p class="help">${sym ? 'You do not need to have known them well. Write only what is true, and what you know. Nothing is invented about them.' : 'Only what you write here is used. Nothing is invented about them.'}</p>
    <div class="field"><label for="m1">${sym ? 'A memory of them, or of what they meant to the person who is grieving' : 'A memory you shared'}</label><textarea id="m1" name="m1" maxlength="700">${v.m1 || ''}</textarea></div>
    <div class="field"><label for="m2">Something they always said or did</label><textarea id="m2" name="m2" maxlength="700">${v.m2 || ''}</textarea></div>
    <div class="field"><label for="m3">${sym ? 'What you want the person who is grieving to know' : 'What you wish you could tell them'}</label><textarea id="m3" name="m3" maxlength="700">${v.m3 || ''}</textarea></div>
    <div class="field"><label for="how_they_talked">How they talked (optional)</label><input id="how_they_talked" name="how_they_talked" type="text" maxlength="200" value="${v.how_they_talked || ''}" placeholder="Short sentences, teased a lot, called everyone honey"></div>
    <div class="field"><label for="tone">Tone</label><select id="tone" name="tone">${Object.entries(TONE_LABELS).map(([k, l]) => html`<option value="${k}"${(v.tone || 'warm') === k ? raw(' selected') : ''}>${l}</option>`)}</select></div>
    <div class="field"><label for="lang">Card language</label><select id="lang" name="lang"><option value="en"${v.lang === 'es' ? '' : raw(' selected')}>English</option><option value="es"${v.lang === 'es' ? raw(' selected') : ''}>Español (Spanish)</option></select><p class="help">The letter, the back and the design's words are all printed in this language.</p></div>
  </fieldset>
  ${first ? html`<div class="field"><label for="email">Your email</label><input id="email" name="email" type="email" autocomplete="email" value="${v.email || ''}" required><p class="help">We send your receipt here.</p></div>` : ''}
  ${st.pastCutoff ? html`<label class="check"><input type="checkbox" name="late" value="1" required><span>I understand ${occ.name} is ${pretty(st.date)} and this card may arrive after it.</span></label>` : ''}
  ${tsWidget(ctx)}
  <div class="actions"><button class="btn" type="submit">Write my first draft</button></div>
  <p class="small">Rather write the words yourself? Fill in the names above, then <button class="linkbtn" type="submit" name="write_myself" value="1" formnovalidate>write it myself</button>. You do not need to share memories, and no AI is used.</p>
</form>`;
}

const shopOcc = (ctx, slug) => ctx.occasions.find((o) => o.slug === slug && o.active);

// Step 1: pick a design. The grid is the occasion's own designs; "All designs" shows the whole shelf. pick(ref) is where a tile leads.
async function designPage(ctx, occ, { pick, more, back }) {
  const { designs } = await publicGallery(ctx.env);
  const all = ctx.url.searchParams.get('all') === '1';
  const own = designs.some((d) => d.occasions.includes(occ.slug));
  const shown = designsFor(designs, occ.slug, all);
  const larger = (ref) => `/card-designs/${ref}?occ=${occ.slug}`;
  const body = html`${steps(1)}<h1>Pick a design</h1>
<p>For ${occ.name}. Tap a design to use it. You add your photo and your words next.</p>
${own ? html`<p>${all ? html`<a href="${more(false)}">Only ${occ.name} designs</a>` : html`<a href="${more(true)}">All designs</a>`}</p>` : ''}
${designGrid(shown, { pick, larger })}
<p class="small"><a href="${back}">Choose a different occasion</a></p>`;
  return htmlResponse(page(ctx, { title: 'Pick a design', ...HEAVEN, body }));
}

async function designGet(ctx) {
  const occ = shopOcc(ctx, ctx.url.searchParams.get('o'));
  if (!occ) return redirect('/cards');
  const { designs } = await publicGallery(ctx.env);
  if (!designs.length) return redirect(`/cards/new?o=${occ.slug}&d=`); // nothing live to pick: the card is made without a chosen design
  return designPage(ctx, occ, { pick: (ref) => `/cards/new?o=${occ.slug}&d=${ref}`, more: (all) => `/cards/design?o=${occ.slug}${all ? '&all=1' : ''}`, back: '/cards#occasions' });
}

// A design whose occasion the shop does not sell (Kwanzaa, say) comes here: the visitor picks an occasion and the design is kept.
async function occasionGet(ctx) {
  const ref = ctx.url.searchParams.get('d') || '';
  const d = isRef(ref) ? (await publicGallery(ctx.env)).designs.find((x) => x.ref === ref) : null;
  if (!d) return redirect('/cards');
  const list = ctx.occasions.filter((o) => o.active);
  const body = html`<h1>Which occasion is this card for?</h1>${designStrip(d, '')}
<p>${d.name} is not made for one of our occasions, so please choose the one that fits. Your design stays chosen.</p>
<div class="tiles">${list.map((o) => html`<a class="tile" href="/cards/new?o=${o.slug}&d=${d.ref}">${o.name}</a>`)}</div>
<p class="small"><a href="/card-designs">Choose a different design</a></p>`;
  return htmlResponse(page(ctx, { title: 'Choose the occasion', ...HEAVEN, body }));
}

// Step 2: the memories. A missing d goes to the design step; a d that is unknown, retired or made up quietly becomes the default design.
async function newGet(ctx) {
  const occ = shopOcc(ctx, ctx.url.searchParams.get('o'));
  if (!occ) return redirect('/cards');
  const asked = ctx.url.searchParams.get('d');
  if (asked === null) return redirect(`/cards/design?o=${occ.slug}`);
  const design = await resolveDesign(ctx.env, asked, occ.slug);
  const chg = `/cards/design?o=${occ.slug}`;
  return htmlResponse(page(ctx, { title: `${occ.name} card`, ...HEAVEN, scripts: tsScripts(ctx), body: html`${steps(2, designStrip(design, chg))}<h1>${occ.name}</h1>${memoryForm(ctx, occ, {}, null, '/cards/new', true, design)}` }));
}

async function readMemoryForm(fd) {
  const v = Object.fromEntries([...fd.entries()].filter(([, x]) => typeof x === 'string').map(([k, x]) => [k, clean(x, 700)]));
  const memories = ['m1', 'm2', 'm3'].map((k) => v[k]).filter(Boolean);
  return { v, memories };
}

async function createCard(ctx, order, occ, v, memories, design = null) {
  const n = await ctx.env.DB.prepare('SELECT COUNT(*) n FROM cards WHERE order_id=?').bind(order.id).first();
  const r = await ctx.env.DB.prepare("INSERT INTO cards(order_id,position,occasion_id,occasion_name,loved_one,recipient_calls_them,recipient,they_call_recipient,relationship,memories_json,tone,how_they_talked,recipient_minor,created_at,design_ref,design_rev,lang) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
    .bind(order.id, n.n + 1, occ.id, occ.name, v.loved_one, v.recipient_calls_them || null, v.recipient, v.they_call_recipient || null, v.relationship || null, JSON.stringify(memories), Object.hasOwn(TONES, v.tone) ? v.tone : 'warm', v.how_they_talked || null, v.minor === '1' ? 1 : 0, nowIso(), design?.ref ?? null, design?.rev ?? null, v.lang === 'es' ? 'es' : 'en').run();
  return r.meta.last_row_id;
}

// own = "Write it myself": the sender writes every line, so the memories check does not apply (names and the late tick still do).
function validateMemories(ctx, occ, v, memories, own = false) {
  if (v.loved_one.length < 2) return 'Please tell us the name of the person you miss.';
  if (v.recipient.length < 2) return 'Please tell us who will get the card.';
  if (!own && memories.join(' ').length < 25) return 'Please share a little more. Even two sentences about a memory help the card sound like them.';
  if (occasionStatus(occ, ctx.today).pastCutoff && v.late !== '1') return 'Please tick the box to say you understand it may arrive after the date.';
  return null;
}

async function newPost(ctx) {
  const { env } = ctx;
  const fd = await formData(ctx.request);
  const { v, memories } = await readMemoryForm(fd);
  const occ = ctx.occasions.find((o) => o.slug === v.o && o.active);
  if (!occ) return redirect('/cards');
  const design = await resolveDesign(env, v.d, occ.slug); // checked here every time, whatever the form says
  const again = (m) => htmlResponse(page(ctx, { title: `${occ.name} card`, ...HEAVEN, scripts: tsScripts(ctx), body: html`${steps(2, designStrip(design, `/cards/design?o=${occ.slug}`))}<h1>${occ.name}</h1>${memoryForm(ctx, occ, v, m, '/cards/new', true, design)}` }), 400);
  const rl = await hit(env, 'cardnew:' + clientIp(ctx.request), 15, 3600);
  if (!rl.allowed) return again('That is a lot of cards in a short time. Please wait a few minutes.');
  if (!(await turnstileOk(ctx, fd))) return again('We couldn\u2019t confirm you are a person. Please try again.');
  if (!isEmail(v.email || '')) return again('Please check your email address.');
  const own = v.write_myself === '1';
  const bad = validateMemories(ctx, occ, v, own ? [] : memories, own); if (bad) return again(bad);
  const d = await newDraft(env, { kind: 'card', itemName: `${ctx.S.card_line_name} card` });
  await env.DB.prepare('UPDATE orders SET email=? WHERE id=?').bind(v.email, d.id).run();
  const cid = await createCard(ctx, { id: d.id }, occ, v, own ? [] : memories, design);
  return redirect(`/cards/${d.pub}/${cid}/draft?t=${q(d.token)}${own ? '&write=1' : ''}`);
}

async function addGet(ctx, pub) {
  const { o, t } = await ownedCard(ctx, pub, null);
  if (!o || settled(o)) return notFound(ctx);
  const last = await ctx.env.DB.prepare('SELECT occasion_id FROM cards WHERE order_id=? ORDER BY position DESC LIMIT 1').bind(o.id).first();
  const occ = shopOcc(ctx, ctx.url.searchParams.get('o')) || ctx.occasions.find((x) => x.id === last?.occasion_id && x.active) || ctx.occasions.find((x) => x.active);
  const n = await ctx.env.DB.prepare('SELECT COUNT(*) n FROM cards WHERE order_id=?').bind(o.id).first();
  if (n.n >= MAX_CARDS_PER_ORDER) return htmlResponse(page(ctx, { title: 'Card limit', ...HEAVEN, body: html`<h1>Three cards is the most in one order</h1><p><a href="/cards/${pub}/checkout?t=${q(t)}">Back to checkout</a>. You can start a second order for more.</p>` }), 400);
  const base = `/cards/${pub}/add?t=${q(t)}&o=${occ.slug}`;
  const asked = ctx.url.searchParams.get('d');
  if (asked === null && (await publicGallery(ctx.env)).designs.length) return designPage(ctx, occ, { pick: (ref) => `${base}&d=${ref}`, more: (all) => `${base}${all ? '&all=1' : ''}`, back: `/cards/${pub}/checkout?t=${q(t)}` });
  const design = await resolveDesign(ctx.env, asked || '', occ.slug);
  return htmlResponse(page(ctx, { title: 'Add a card', ...HEAVEN, body: html`${steps(2, designStrip(design, base))}<h1>Another card</h1><p class="small">Each card is written separately, for one person.</p>${memoryForm(ctx, occ, {}, null, `/cards/${pub}/add?t=${q(t)}`, false, design)}` }));
}
async function addPost(ctx, pub) {
  const { env } = ctx;
  const { o, t } = await ownedCard(ctx, pub, null);
  if (!o || settled(o)) return notFound(ctx);
  const fd = await formData(ctx.request);
  const { v, memories } = await readMemoryForm(fd);
  const occ = ctx.occasions.find((x) => x.slug === v.o && x.active);
  if (!occ) return redirect(`/cards/${pub}/checkout?t=${q(t)}`);
  const n = await env.DB.prepare('SELECT COUNT(*) n FROM cards WHERE order_id=?').bind(o.id).first();
  const design = await resolveDesign(env, v.d, occ.slug);
  const again = (m) => htmlResponse(page(ctx, { title: 'Add a card', ...HEAVEN, body: html`${steps(2, designStrip(design, `/cards/${pub}/add?t=${q(t)}&o=${occ.slug}`))}<h1>Another card</h1>${memoryForm(ctx, occ, v, m, `/cards/${pub}/add?t=${q(t)}`, false, design)}` }), 400);
  if (n.n >= MAX_CARDS_PER_ORDER) return again('Three cards is the most in one order.');
  if (!(await turnstileOk(ctx, fd))) return again('We couldn\u2019t confirm you are a person. Please try again.');
  const own = v.write_myself === '1';
  const bad = validateMemories(ctx, occ, v, own ? [] : memories, own); if (bad) return again(bad);
  await env.DB.prepare("UPDATE payments SET status='superseded' WHERE order_id=? AND status='pending'").bind(o.id).run();
  const cid = await createCard(ctx, o, occ, v, own ? [] : memories, design);
  return redirect(`/cards/${pub}/${cid}/draft?t=${q(t)}${own ? '&write=1' : ''}`);
}

// Change design, from the draft, finish or checkout step. Only a card still in draft on an unpaid order; whatever d says, a design that is not
// live keeps the card's current live design, else the default.
const BACKS = { draft: (p, c, t) => `/cards/${p}/${c}/draft?t=${q(t)}`, finish: (p, c, t) => `/cards/${p}/${c}/finish?t=${q(t)}`, checkout: (p, c, t) => `/cards/${p}/checkout?t=${q(t)}` };
const backKey = (ctx) => (Object.hasOwn(BACKS, ctx.url.searchParams.get('back')) ? ctx.url.searchParams.get('back') : 'draft');
async function changeDesignGet(ctx, pub, cid) {
  const { o, c, t } = await ownedCard(ctx, pub, cid);
  if (!c || c.status !== 'draft' || settled(o)) return notFound(ctx);
  const slug = ctx.occasions.find((x) => x.id === c.occasion_id)?.slug || '';
  const { designs } = await publicGallery(ctx.env);
  const all = ctx.url.searchParams.get('all') === '1';
  const bk = backKey(ctx), self = `/cards/${pub}/${c.id}/design?t=${q(t)}&back=${bk}`;
  const own = designs.some((d) => d.occasions.includes(slug));
  const body = html`<h1>Change design</h1>
<p>Tap a design to use it. Your words and photo stay as they are.</p>
${own ? html`<p>${all ? html`<a href="${self}">Only ${c.occasion_name} designs</a>` : html`<a href="${self}&all=1">All designs</a>`}</p>` : ''}
${designGrid(designsFor(designs, slug, all), { post: `/cards/${pub}/${c.id}/design?t=${q(t)}&back=${bk}`, larger: (ref) => `/card-designs/${ref}${slug ? '?occ=' + slug : ''}` })}
<p><a href="${BACKS[bk](pub, c.id, t)}">Keep my current design</a></p>`;
  return htmlResponse(page(ctx, { title: 'Change design', ...HEAVEN, noindex: true, body }));
}
async function changeDesignPost(ctx, pub, cid) {
  const { o, c, t } = await ownedCard(ctx, pub, cid);
  if (!c || c.status !== 'draft' || settled(o)) return notFound(ctx);
  const fd = await formData(ctx.request);
  const slug = ctx.occasions.find((x) => x.id === c.occasion_id)?.slug || '';
  const design = await resolveDesign(ctx.env, field(fd, 'd', 90), slug, c.design_ref || '');
  await ctx.env.DB.prepare("UPDATE cards SET design_ref=?, design_rev=? WHERE id=? AND status='draft'").bind(design?.ref ?? null, design?.rev ?? null, c.id).run();
  return redirect(BACKS[backKey(ctx)](pub, c.id, t));
}

// The card's chosen design if it is still on the shelf; gone = it was chosen once and has since left (it still prints).
async function cardDesign(ctx, c) {
  if (!c.design_ref) return { d: null, gone: false };
  const d = (await publicGallery(ctx.env)).designs.find((x) => x.ref === c.design_ref) || null;
  return { d, gone: !d };
}
const changeLink = (pub, c, t, back) => `/cards/${pub}/${c.id}/design?t=${q(t)}&back=${back}`;

const bubbles = (turns, editable) => html`<div class="bubbles">${turns.map((t, i) => html`<div class="bubble ${t.voice}"><span class="who">${t.voice === 'loved_one' ? 'In their voice' : 'In your voice'}</span>${editable
  ? html`<input type="hidden" name="voice_${i}" value="${t.voice}"><label class="sr" for="turn_${i}">Line ${i + 1}</label><textarea id="turn_${i}" name="turn_${i}" maxlength="500">${t.text}</textarea>` : t.text}</div>`)}</div>`;

async function draftGet(ctx, pub, cid, msg = null) {
  const { o, c, t } = await ownedCard(ctx, pub, cid);
  if (!c || c.status !== 'draft' || settled(o)) return notFound(ctx);
  const left = MAX_DRAFTS_PER_CARD - c.draft_count;
  const aiDrafted = JSON.parse(c.drafts_json || '[]').length > 0;
  const hasMemories = JSON.parse(c.memories_json || '[]').join(' ').length >= 25;
  const mine = !c.turns_json && ctx.url.searchParams.get('write') === '1';
  const cd = await cardDesign(ctx, c), strip = designStrip(cd.d, changeLink(pub, c, t, 'draft'), cd.gone);
  const turns = c.turns_json ? JSON.parse(c.turns_json) : mine ? [0, 1, 2, 3].map((i) => ({ voice: i % 2 ? 'living' : 'loved_one', text: '' })) : null;
  const body = mine ? html`${steps(3, strip)}<h1>Write it yourself</h1>${msg ? flash('error', msg) : ''}
<p>Write a short back-and-forth between ${c.loved_one} and ${c.recipient}, in your own words. No AI is used. Fill in at least two lines.</p>
<form method="post" action="/cards/${pub}/${c.id}/save?t=${q(t)}">${bubbles(turns, true)}
<div class="actions"><button class="btn" type="submit">Save and continue</button></div></form>
${hasMemories ? html`<p class="small"><a href="/cards/${pub}/${c.id}/draft?t=${q(t)}">Or have us draft it from your memories</a></p>` : ''}`
  : !turns
    ? html`${steps(3, strip)}<h1>Your first draft</h1>${msg ? flash('error', msg) : ''}
<p>We write a short back-and-forth between ${c.loved_one} and ${c.recipient}, using only your memories. You can edit every line next.</p>
<form method="post" action="/cards/${pub}/${c.id}/generate?t=${q(t)}">${tsWidget(ctx)}<div class="actions"><button class="btn" type="submit">Write the draft</button><p class="small">You can make up to ${MAX_DRAFTS_PER_CARD} drafts for each card.</p></div></form>
<p class="small">Prefer your own words, or drafting isn\u2019t working? <a href="/cards/${pub}/${c.id}/draft?t=${q(t)}&write=1">Write it yourself</a>. It needs no AI.</p>`
    : html`${steps(3, strip)}<h1>Make it yours</h1>${msg ? flash('error', msg) : ''}
<p>${aiDrafted ? 'These words were drafted with AI from your memories. ' : ''}Change anything that doesn\u2019t sound right. You are the author of the card.</p>
<form method="post" action="/cards/${pub}/${c.id}/save?t=${q(t)}">${bubbles(turns, true)}
<div class="actions"><button class="btn" type="submit">Save and continue</button></div></form>
${!hasMemories ? '' : left > 0 ? html`<form method="post" action="/cards/${pub}/${c.id}/generate?t=${q(t)}">${tsWidget(ctx)}<div class="actions"><button class="linkbtn" type="submit">Try another version (${left} of ${MAX_DRAFTS_PER_CARD} left)</button></div></form>` : html`<p class="small">You have used all ${MAX_DRAFTS_PER_CARD} drafts for this card. You can still edit every line above.</p>`}`;
  return htmlResponse(page(ctx, { title: 'Your draft', ...HEAVEN, scripts: tsScripts(ctx), body }), msg ? 400 : 200);
}

async function generate(ctx, pub, cid) {
  const { env } = ctx;
  const { o, c, t } = await ownedCard(ctx, pub, cid);
  if (!c || c.status !== 'draft' || settled(o)) return notFound(ctx);
  const fd = await formData(ctx.request);
  const back = (m) => draftGet({ ...ctx, url: new URL(`${ctx.url.origin}/cards/${pub}/${cid}/draft?t=${q(t)}`) }, pub, cid, m);
  // A card started with "Write it myself" has no memories: the AI is never called with nothing to go on.
  if (JSON.parse(c.memories_json || '[]').join(' ').length < 25) return back('There are no memories on this card for us to write from. Please write it yourself.');
  const rl = await hit(env, 'ai:' + clientIp(ctx.request), 20, 3600);
  if (!rl.allowed) return back('That is a lot of drafts in a short time. Please wait a few minutes.');
  if (!(await turnstileOk(ctx, fd))) return back('We couldn\u2019t confirm you are a person. Please try again.');
  // Atomic: the cap holds even if two requests arrive together. Rolled back below if the AI fails.
  const take = await env.DB.prepare('UPDATE cards SET draft_count=draft_count+1 WHERE id=? AND draft_count<?').bind(c.id, MAX_DRAFTS_PER_CARD).run();
  if (!take.meta.changes) return back(`You have used all ${MAX_DRAFTS_PER_CARD} drafts for this card. You can still edit it.`);
  try {
    const card = { ...c, memories: JSON.parse(c.memories_json || '[]').join('\n') };
    const r = await generateDraft(env, card, c.occasion_name, c.draft_count, sampleOk(ctx));
    // appended inside SQL so two drafts finishing together both stay on the record
    await env.DB.prepare("UPDATE cards SET drafts_json=json_insert(COALESCE(drafts_json,'[]'),'$[#]',json(?)), turns_json=? WHERE id=?").bind(JSON.stringify(r.turns), JSON.stringify(r.turns), c.id).run();
  } catch (e) {
    await env.DB.prepare('UPDATE cards SET draft_count=draft_count-1 WHERE id=? AND draft_count>0').bind(c.id).run();
    const m = e instanceof AiUnavailable ? 'Drafting isn\u2019t available right now. That didn\u2019t use one of your drafts. Please try again in a few minutes.' : 'Something went wrong while writing. That didn\u2019t use one of your drafts.';
    return back(m);
  }
  return redirect(`/cards/${pub}/${c.id}/draft?t=${q(t)}`);
}

async function save(ctx, pub, cid) {
  const { o, c, t } = await ownedCard(ctx, pub, cid);
  if (!c || c.status !== 'draft' || settled(o)) return notFound(ctx);
  const fd = await formData(ctx.request);
  const turns = [];
  for (let i = 0; i < 6; i++) {
    const text = field(fd, 'turn_' + i, 500); const voice = field(fd, 'voice_' + i, 12);
    if (!fd.has('turn_' + i)) break;
    if (!['living', 'loved_one'].includes(voice)) continue;
    if (text) turns.push({ voice, text });
  }
  if (turns.length < 2) return draftGet({ ...ctx, url: new URL(`${ctx.url.origin}/cards/${pub}/${cid}/draft?t=${q(t)}${c.turns_json ? '' : '&write=1'}`) }, pub, cid, 'A card needs at least two lines. Please fill in the empty ones.');
  await ctx.env.DB.prepare('UPDATE cards SET turns_json=? WHERE id=?').bind(JSON.stringify(turns), c.id).run();
  return redirect(`/cards/${pub}/${c.id}/finish?t=${q(t)}`);
}

async function finishGet(ctx, pub, cid, msg = null, v = null) {
  const { o, c, t } = await ownedCard(ctx, pub, cid);
  if (!c || c.status !== 'draft' || !c.turns_json || settled(o)) return c && !c.turns_json ? redirect(`/cards/${pub}/${cid}/draft?t=${q(t)}`) : notFound(ctx);
  const turns = JSON.parse(c.turns_json);
  const a = v || { ...JSON.parse(c.address_json || '{}'), sender_name: c.sender_name || '', back_line: c.back_line || '', attest_family: c.attest_family, attest_welcome: c.attest_welcome, attest_read: c.attest_read };
  const photo = await ctx.env.DB.prepare("SELECT id,filename FROM files WHERE card_id=? AND kind='card_photo' AND deleted_at IS NULL").bind(c.id).first();
  const cd = await cardDesign(ctx, c), strip = designStrip(cd.d, changeLink(pub, c, t, 'finish'), cd.gone);
  const flat = cd.d && !hasPhotoSpot(cd.d); // a design with no photo spot (an upload Brittny marked none for) is a finished picture: no photo goes on it
  const photoSrc = photo ? `/api/photo/${pub}/${photo.id}?t=${q(t)}` : '';
  const verse = cd.d ? verseOf(cd.d, c.lang) : '';
  const body = html`${steps(4, strip)}<h1>Finish your card</h1>${msg ? flash('error', msg) : ''}
<div class="mock">
  <div class="panel"><p class="cap">Front</p>${cd.d ? frontPreview(cd.d, photoSrc) : html`${photo ? html`<img alt="Your photo" src="${photoSrc}">` : ''}<p class="front-title">${c.occasion_name}</p>`}</div>
  <div class="panel"><p class="cap">Inside</p>${bubbles(turns, false)}</div>
  <div class="panel"><p class="cap">Back, as it will be printed</p>${a.back_line || verse ? html`<p class="backline">${a.back_line || verse}</p>` : ''}<p class="signoff">${backSignoff(a.sender_name, c.loved_one, c.lang)}</p><p class="small">${ctx.S.card_line_name} \u00b7 ${ctx.S.card_line_domain}</p></div>
</div>
<form method="post" action="/cards/${pub}/${c.id}/finish?t=${q(t)}" novalidate>
  <input type="hidden" name="draft" value="${pub}"><input type="hidden" name="token" value="${t}">
  ${flat ? html`<p class="help">${cd.d.name} is a finished picture, so there is no photo to add.</p>` : html`<div class="field" data-upload data-kind="card_photo" data-card="${c.id}"><span class="label">A photo for the front (optional)</span>
    <label class="drop" for="photos">Choose a photo<input id="photos" type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif"></label>
    <p class="help">One photo, up to 10 MB. Use the clearest copy you have.</p>
    <div class="photos">${photo ? html`<div class="ph" data-id="${photo.id}"><img alt="Your photo" src="/api/photo/${pub}/${photo.id}?t=${q(t)}"><button type="button" aria-label="Remove photo">\u00d7</button></div>` : ''}</div><p data-status class="help" role="status"></p></div>`}
  <div class="field"><label for="sender_name">Your name</label><input id="sender_name" name="sender_name" type="text" maxlength="60" value="${a.sender_name || ''}" required><p class="help">The back of the card will read \u201cWritten with love by Your name, imagining a conversation with ${c.loved_one}.\u201d</p></div>
  <div class="field"><label for="back_line">A line for the back of the card</label><input id="back_line" name="back_line" type="text" maxlength="120" value="${a.back_line || ''}"></div>
  <fieldset><legend>Where should we mail it?</legend>
    <div class="field"><label for="a_name">Name</label><input id="a_name" name="a_name" type="text" autocomplete="name" value="${a.a_name || c.recipient || ''}" required></div>
    <div class="field"><label for="a_line1">Street address</label><input id="a_line1" name="a_line1" type="text" autocomplete="address-line1" value="${a.a_line1 || ''}" required></div>
    <div class="field"><label for="a_line2">Apt or unit (optional)</label><input id="a_line2" name="a_line2" type="text" autocomplete="address-line2" value="${a.a_line2 || ''}"></div>
    <div class="field"><label for="a_city">City</label><input id="a_city" name="a_city" type="text" autocomplete="address-level2" value="${a.a_city || ''}" required></div>
    <div class="field"><label for="a_state">State</label><input id="a_state" name="a_state" type="text" autocomplete="address-level1" maxlength="2" value="${a.a_state || ''}" required></div>
    <div class="field"><label for="a_zip">ZIP code</label><input id="a_zip" name="a_zip" type="text" inputmode="numeric" autocomplete="postal-code" value="${a.a_zip || ''}" required></div>
  </fieldset>
  <fieldset><legend>Please confirm</legend>
    <label class="check"><input type="checkbox" name="attest_family" value="1" ${a.attest_family ? raw('checked') : ''}><span>I am family or close to ${c.loved_one}, and these are my own memories.</span></label>
    <label class="check"><input type="checkbox" name="attest_welcome" value="1" ${a.attest_welcome ? raw('checked') : ''}><span>${c.recipient} would welcome getting this card.</span></label>
    <label class="check"><input type="checkbox" name="attest_read" value="1" ${a.attest_read ? raw('checked') : ''}><span>I have read every word, and I am happy to send it as my own.</span></label>
  </fieldset>
  <div class="actions"><button class="btn" type="submit">Continue to checkout</button></div>
</form>`;
  return htmlResponse(page(ctx, { title: 'Finish your card', ...HEAVEN, scripts: ['/js/upload.js'], body }), msg ? 400 : 200);
}

async function finishPost(ctx, pub, cid) {
  const { o, c, t } = await ownedCard(ctx, pub, cid);
  if (!c || c.status !== 'draft' || settled(o)) return notFound(ctx);
  const fd = await formData(ctx.request);
  const v = { sender_name: field(fd, 'sender_name', 60), back_line: field(fd, 'back_line', 120), a_name: field(fd, 'a_name', 80), a_line1: field(fd, 'a_line1', 100), a_line2: field(fd, 'a_line2', 100), a_city: field(fd, 'a_city', 60), a_state: field(fd, 'a_state', 2).toUpperCase(), a_zip: field(fd, 'a_zip', 10),
    attest_family: fd.get('attest_family') === '1' ? 1 : 0, attest_welcome: fd.get('attest_welcome') === '1' ? 1 : 0, attest_read: fd.get('attest_read') === '1' ? 1 : 0 };
  const again = (m) => finishGet({ ...ctx, url: new URL(`${ctx.url.origin}/cards/${pub}/${cid}/finish?t=${q(t)}`) }, pub, cid, m, v);
  if (v.sender_name.length < 2) return again('Please sign the card.');
  if (!v.a_name || !v.a_line1 || !v.a_city || !/^[A-Z]{2}$/.test(v.a_state) || !/^\d{5}(-\d{4})?$/.test(v.a_zip)) return again('Please check the mailing address: street, city, 2-letter state and a 5-digit ZIP.');
  if (!v.attest_family || !v.attest_welcome || !v.attest_read) return again('Please tick all three boxes. They keep these cards kind.');
  const { sender_name, back_line, attest_family, attest_welcome, attest_read, ...addr } = v;
  await ctx.env.DB.prepare('UPDATE cards SET sender_name=?, back_line=?, address_json=?, attest_family=1, attest_welcome=1, attest_read=1 WHERE id=?').bind(sender_name, back_line || null, JSON.stringify(addr), c.id).run();
  return redirect(`/cards/${pub}/checkout?t=${q(t)}`);
}

// Tennessee sales tax on cards: by each card's mailing address (a Tennessee state OR ZIP counts). With several cards, only the
// Tennessee ones are taxed, so a mixed order is taxed on its Tennessee share of the price.
export function cardTax(S, cards, price) {
  const tn = cards.filter((c) => { const a = JSON.parse(c.address_json || '{}'); return isTnAddress({ state: a.a_state, zip: a.a_zip }); }).length;
  return cards.length ? taxFor(S, Math.round(price * tn / cards.length), true) : 0;
}
// A card order is paid when paid_at is set (its stage is then 'paid', never 'completed'); once paid nothing about it is editable or payable again.
const settled = (o) => Boolean(o.paid_at) || o.stage === 'completed';
const cardReady = (c) => c.turns_json && c.sender_name && c.address_json && c.attest_family && c.attest_welcome && c.attest_read;

async function checkoutGet(ctx, pub, msg = null) {
  const { o, t } = await ownedCard(ctx, pub, null);
  if (!o || settled(o)) return o ? redirect(`/cards/${pub}/done?t=${q(t)}`) : notFound(ctx);
  const { results: cards } = await ctx.env.DB.prepare("SELECT * FROM cards WHERE order_id=? AND status='draft' ORDER BY position").bind(o.id).all();
  if (!cards.length) return redirect('/cards');
  const price = cardPrice(cards.length, ctx.S);
  const allReady = cards.every(cardReady);
  const tax = allReady ? cardTax(ctx.S, cards, price) : 0;
  const { designs } = await publicGallery(ctx.env);
  const strips = cards.map((c) => { const d = c.design_ref ? designs.find((x) => x.ref === c.design_ref) || null : null; return designStrip(d, changeLink(pub, c, t, 'checkout'), Boolean(c.design_ref) && !d); });
  const anyAi = cards.some((c) => JSON.parse(c.drafts_json || '[]').length > 0);
  const body = html`${steps(5)}<h1>Checkout</h1>${msg ? flash('error', msg) : ''}
<div class="totalbox">${cards.map((c, i) => html`${strips[i]}<div class="row"><span>Card ${c.position}: ${c.occasion_name} for ${c.recipient}</span>${cardReady(c) ? html`<span class="chip ok">Ready</span>` : html`<a href="/cards/${pub}/${c.id}/${c.turns_json ? 'finish' : 'draft'}?t=${q(t)}">Finish this card</a>`}</div>`)}
  <div class="row"><span>${cards.length} card${cards.length > 1 ? 's' : ''}, mailed by USPS First-Class</span><span>${money(price)}</span></div>
  <div class="row"><span>Tennessee sales tax (${taxPct(ctx.S)}%, on cards mailed to Tennessee)</span><span>${allReady ? money(tax) : 'added once every card has its address'}</span></div>
  <div class="row total"><span>Total</span><span>${allReady ? money(price + tax) : money(price)}</span></div></div>
${cards.length < MAX_CARDS_PER_ORDER ? html`<p><a href="/cards/${pub}/add?t=${q(t)}">Add another card</a> (up to ${MAX_CARDS_PER_ORDER} in one order)</p>` : ''}
<form method="post" action="/cards/${pub}/checkout">
  <input type="hidden" name="t" value="${t}">
  <fieldset><legend>Before you pay</legend>
    <label class="check"><input type="checkbox" name="ai" value="1" required><span>I understand the back of my card says it was written by me, imagining a conversation with ${cards[0].loved_one}, and that the words are mine and not ${cards[0].loved_one}\u2019s real words.${anyAi ? ' I know the words were drafted with AI from the memories I shared, and that I edited and approved them.' : ''}</span></label>
    ${await checkoutBox(ctx.env, ctx.S, 'checkout-cards')}
  </fieldset>
  <div class="actions"><button class="btn" type="submit" ${allReady ? '' : raw('disabled')}>Pay ${money(price + tax)}</button>${allReady ? '' : html`<p class="err">Finish every card above first.</p>`}</div>
</form>`;
  return htmlResponse(page(ctx, { title: 'Checkout', ...HEAVEN, noindex: true, body }), msg ? 400 : 200);
}

async function checkoutPost(ctx, pub) {
  const { env, S } = ctx;
  const fd = await formData(ctx.request);
  const t = field(fd, 't', 80);
  const o = await draftAuth(env, pub, t);
  if (!o || o.kind !== 'card' || settled(o)) return notFound(ctx);
  const again = (m) => checkoutGet({ ...ctx, url: new URL(`${ctx.url.origin}/cards/${pub}/checkout?t=${q(t)}`) }, pub, m);
  const { results: cards } = await env.DB.prepare("SELECT * FROM cards WHERE order_id=? AND status='draft' ORDER BY position").bind(o.id).all();
  if (!cards.length || !cards.every(cardReady)) return again('Please finish every card first.');
  if (fd.get('ai') !== '1' || fd.get('agree') !== '1') return again('Please tick both boxes.');
  const termsVersion = await policyVersionString(env);
  const price = cardPrice(cards.length, S);
  if (!price || price < 50) return again('This price is not set up yet. Please contact us.');
  const now = nowIso();
  // Rebuilt here from the saved mailing addresses; nothing about money comes from the browser.
  const tax = cardTax(S, cards, price);
  await env.DB.prepare("UPDATE orders SET stage='awaiting_payment', total_cents=?, subtotal_cents=?, tax_cents=?, terms_accepted_at=?, terms_version=?, ai_disclosure_at=?, updated_at=? WHERE id=?").bind(price + tax, price, tax, now, termsVersion, now, now, o.id).run();
  const r = await startCheckout(env, ctx.url, { order: { ...o, email: o.email }, kind: 'card', amountCents: price + tax, taxCents: tax, label: `${S.card_line_name}: ${cards.length} card${cards.length > 1 ? 's' : ''}`, successPath: `/cards/${pub}/done?t=${q(t)}`, cancelPath: `/cards/${pub}/checkout?t=${q(t)}` });
  if (r.error) return again(r.error);
  return redirect(r.redirectUrl.startsWith('/test-checkout/') ? `${r.redirectUrl}?t=${q(t)}` : r.redirectUrl);
}

async function cardsOf(env, o) { return (await env.DB.prepare('SELECT c.id, c.status, (SELECT p.status FROM card_prints p WHERE p.card_id=c.id AND p.cardly_order_id IS NULL AND p.place_started_at IS NULL AND (p.locked_until IS NULL OR p.locked_until<?)) print_status FROM cards c WHERE c.order_id=? ORDER BY c.position').bind(nowIso(), o.id).all()).results; }

// What the order link says about cancelling: the button while the window is open, the plain facts after.
function cancelBox(ctx, pub, t, o, cards) {
  const S = ctx.S, mins = cancelMinutes(S), n = cards.length;
  if (o.refunded_at) return html`<div class="notice ok"><p><b>This order is cancelled.</b> We refunded ${money(o.refunded_cents || 0)} in full to the card you paid with. Banks usually show it within 5 to 10 business days.</p></div>`;
  const held = cards.length > 0 && cards.every((c) => c.status === 'cancelled');
  if (held) return html`<div class="notice"><p><b>Your card is cancelled and will not be printed.</b> The refund has not gone through yet. Press the button to try it again, or email us and we will refund it by hand.</p></div>
<form method="post" action="/cards/${pub}/cancel?t=${q(t)}"><div class="actions"><button class="btn" type="submit">Try the refund again</button></div></form>`;
  const late = stoppedForever(cards);
  if (late && !windowOpen(o.paid_at, S)) return html`<p>${n > 1 ? 'Your cards have' : 'Your card has'} not gone to print: ${n > 1 ? 'they are' : 'it is'} on hold with us. You can still cancel for a full refund.</p>
<form method="post" action="/cards/${pub}/cancel?t=${q(t)}"><div class="actions"><button class="btn secondary" type="submit">${n > 1 ? `Cancel these ${n} cards` : 'Cancel this card'}</button></div></form>`;
  if (cards.some((c) => c.status !== 'paid') || !windowOpen(o.paid_at, S)) return html`<p>Cancelling yourself is open for ${mins} minutes after paying, before the card is printed. That time is over. Email us and we will see what we can still do.</p>`;
  return html`<p>Changed your mind? You can cancel ${n > 1 ? 'these cards' : 'this card'} here for a full refund within ${mins} minutes of paying, as long as ${n > 1 ? 'they have' : 'it has'} not gone to print.</p>
<form method="post" action="/cards/${pub}/cancel?t=${q(t)}"><div class="actions"><button class="btn secondary" type="submit">${n > 1 ? `Cancel these ${n} cards` : 'Cancel this card'}</button></div></form>`;
}

async function done(ctx, pub, msg = null, status = 200) {
  const { o, t } = await ownedCard(ctx, pub, null);
  if (!o) return notFound(ctx);
  const paid = settled(o);
  const cards = paid ? await cardsOf(ctx.env, o) : [];
  const live = !o.refunded_at && !cards.every((c) => c.status === 'cancelled');
  const body = paid
    ? html`<h1>${live ? 'Thank you' : 'Your order'}</h1>${msg ? flash(status === 200 ? 'ok' : 'error', msg) : ''}${live ? html`<div class="notice ok"><p>We received your payment. We print your card and mail it by USPS First-Class within ${ctx.S.card_mail_days} business days, with no tracking, and we email you when it goes out.</p></div>` : ''}${cancelBox(ctx, pub, t, o, cards)}<p class="small">Order ${o.public_id}. Questions? <a href="/contact">Contact us</a>.</p>`
    : html`<h1>We are confirming your payment</h1><div class="notice"><p>Nothing is final until the payment is confirmed. Refresh this page in a minute. If you were not charged, <a href="/cards/${pub}/checkout?t=${q(ctx.url.searchParams.get('t') || '')}">go back to checkout</a>.</p></div>`;
  return htmlResponse(page(ctx, { title: 'Your card order', ...HEAVEN, noindex: true, body }), status);
}

// POST: cancel the whole order (one payment covers every card in it). The card is held first, then the money goes back; never after Cardly.
async function cancelPost(ctx, pub) {
  const { env, S } = ctx;
  const { o } = await ownedCard(ctx, pub, null);
  if (!o || !settled(o)) return notFound(ctx);
  const rl = await hit(env, 'cardcancel:' + clientIp(ctx.request), 12, 3600);
  if (!rl.allowed) return done(ctx, pub, 'That is a lot of tries in a short time. Please wait a few minutes.', 429);
  if (o.refunded_at) return done(ctx, pub, 'This order is already cancelled and refunded.');
  const cards = await cardsOf(env, o);
  const held = cards.length > 0 && cards.every((c) => c.status === 'cancelled');
  if (!cards.length) return done(ctx, pub, 'We could not find a card on this order. Please email us.', 400);
  if (!held) {
    if (!windowOpen(o.paid_at, S) && !stoppedForever(cards)) return done(ctx, pub, `Cancelling yourself is open for ${cancelMinutes(S)} minutes after paying. That time is over. Please email us.`, 400);
    if (cards.some((c) => c.status !== 'paid' && c.status !== 'cancelled')) return done(ctx, pub, 'This card is already on its way, so it can no longer be cancelled here. Please email us.', 400);
    if (!(await holdOrder(env, cards))) return done(ctx, pub, 'This card is already being printed or sent, so it can no longer be cancelled here. Nothing was changed and you have not been refunded. Please email us.', 400);
  }
  const r = await refundInFull(env, o);
  if (!r.ok) {
    await logEvent(env, { orderId: o.id, event: 'customer cancel: card held, refund failed' }).catch(() => {});
    await notifyOwner(env, S, { subject: `NEEDS YOU: refund for a cancelled card (${o.public_id})`, kind: 'cardcancel', orderId: o.id,
      body: `A customer cancelled card order ${o.public_id} within the window. The card is held and will not print, but the refund did not go through (${r.error}). Please refund it in the Stripe app.` }).catch(() => {});
    return done(ctx, pub, 'Your card is cancelled and will not be printed, but the refund did not go through yet. Press the button to try again, or email us and we will refund it by hand.', 502);
  }
  const now = nowIso();
  await env.DB.prepare("UPDATE orders SET stage='cancelled', updated_at=? WHERE id=?").bind(now, o.id).run();
  await logEvent(env, { orderId: o.id, event: `customer cancelled and refunded ${money(r.cents)}` }).catch(() => {});
  if (o.email) await sendEmail(env, { to: o.email, kind: 'refund', orderId: o.id, subject: `Your card is cancelled (${o.public_id})`,
    body: `Hello,\n\nYour card order ${o.public_id} is cancelled and will not be printed. We refunded ${money(r.cents)} in full to the card you paid with. Banks usually show it within 5 to 10 business days.\n\nIf you have any questions, just reply to this email.\n\n${S.card_line_name}` }).catch(() => {});
  await notifyOwner(env, S, { subject: `Card order cancelled by the customer (${o.public_id})`, kind: 'cardcancel', orderId: o.id, body: `The customer cancelled ${o.public_id} within the window and ${money(r.cents)} was refunded. Nothing needs doing.` }).catch(() => {});
  return done(ctx, pub, `Your card is cancelled and ${money(r.cents)} is refunded.`);
}

export const cardRoutes = [
  ['GET', /^\/cards$/, picker],
  ['GET', /^\/cards\/design$/, designGet],
  ['GET', /^\/cards\/occasion$/, occasionGet],
  ['GET', /^\/cards\/new$/, newGet],
  ['POST', /^\/cards\/new$/, newPost],
  ['GET', /^\/cards\/([A-Z0-9-]+)\/add$/, addGet],
  ['POST', /^\/cards\/([A-Z0-9-]+)\/add$/, addPost],
  ['GET', /^\/cards\/([A-Z0-9-]+)\/(\d+)\/design$/, changeDesignGet],
  ['POST', /^\/cards\/([A-Z0-9-]+)\/(\d+)\/design$/, changeDesignPost],
  ['GET', /^\/cards\/([A-Z0-9-]+)\/(\d+)\/draft$/, (ctx, p, c) => draftGet(ctx, p, c)],
  ['POST', /^\/cards\/([A-Z0-9-]+)\/(\d+)\/generate$/, generate],
  ['POST', /^\/cards\/([A-Z0-9-]+)\/(\d+)\/save$/, save],
  ['GET', /^\/cards\/([A-Z0-9-]+)\/(\d+)\/finish$/, (ctx, p, c) => finishGet(ctx, p, c)],
  ['POST', /^\/cards\/([A-Z0-9-]+)\/(\d+)\/finish$/, finishPost],
  ['GET', /^\/cards\/([A-Z0-9-]+)\/checkout$/, (ctx, p) => checkoutGet(ctx, p)],
  ['POST', /^\/cards\/([A-Z0-9-]+)\/checkout$/, checkoutPost],
  ['GET', /^\/cards\/([A-Z0-9-]+)\/done$/, (ctx, p) => done(ctx, p)],
  ['POST', /^\/cards\/([A-Z0-9-]+)\/cancel$/, cancelPost]
];
