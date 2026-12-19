// Item 6: the rush fee in quotes and invoices (Settings %/flat, driven by the need-by date). Item 7: the invoice as a PDF from the pay page.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { inflateSync } from 'node:zlib';
import { makeEnv, req, login, text, loc, outbox } from './helper.mjs';
import { buildInvoice, invoiceView } from '../src/lib/invoice.js';
import { quoteRushApplies, rushFee } from '../src/lib/pricing.js';
import { addDays, todayIn } from '../src/lib/dates.js';

const S = { tn_tax_pct: '9.75', ship_small_cents: '1500', rush_open: '1', rush_pct: '25', rush_min_cents: '1000', rush_hot_pct: '50', rush_hot_min_cents: '2500', rush_hot_days: '2', lead_days_heavy: '10' };
const L = (label, qty, each) => ({ label, qty, each });
let env, cookie;
before(async () => { env = await makeEnv({ STRIPE_SECRET_KEY: 'sk_test_unit' }); cookie = await login(env); });
after(() => env.dispose());
const today = () => todayIn('America/Chicago');

test('quoteRushApplies: only a date sooner than the normal turnaround, only while rush is open', () => {
  const t = '2026-12-01';
  assert.equal(quoteRushApplies(S, { needBy: addDays(t, 9), today: t, leadDays: 10 }), true, '9 days is inside 10');
  assert.equal(quoteRushApplies(S, { needBy: addDays(t, 10), today: t, leadDays: 10 }), false, 'exactly the normal turnaround is not a rush');
  assert.equal(quoteRushApplies({ ...S, rush_open: '0' }, { needBy: addDays(t, 3), today: t, leadDays: 10 }), false);
  assert.equal(quoteRushApplies(S, { needBy: null, today: t, leadDays: 10 }), false); assert.equal(quoteRushApplies(S, { needBy: 'soon', today: t, leadDays: 10 }), false);
  assert.equal(quoteRushApplies(S, { needBy: addDays(t, 9), today: t, leadDays: 0 }), true, 'no item turnaround: the Settings default of 10 days');
});

test('the rush fee on an invoice: percent of the lines with a floor, the hot tier inside 2 days, and tax is charged on it', () => {
  const rows = [L('Programs', '10', '10.00')]; // $100.00
  const r = buildInvoice(S, rows, { taxable: true, rush: { needBy: '2026-12-08', today: '2026-12-01' } });
  assert.equal(r.rush_fee_cents, 2500); assert.equal(r.subtotal_cents, 10000); assert.equal(r.tax_cents, Math.round(12500 * 0.0975)); assert.equal(r.total_cents, 12500 + r.tax_cents);
  assert.equal(buildInvoice(S, [L('Pin', '1', '20.00')], { rush: { needBy: '2026-12-08', today: '2026-12-01' } }).rush_fee_cents, 1000, 'the floor');
  assert.equal(buildInvoice(S, rows, { rush: { needBy: '2026-12-02', today: '2026-12-01' } }).rush_fee_cents, 5000, 'under 2 days: the hot tier');
  assert.equal(buildInvoice(S, rows, {}).rush_fee_cents, 0); assert.equal(rushFee(S, 10000, '2026-12-08', '2026-12-01'), 2500);
});

test('invoiceView shows the rush fee as its own row and still adds up', () => {
  const inv = buildInvoice(S, [L('Programs', '10', '10.00')], { shipping: true, taxable: true, rush: { needBy: '2026-12-08', today: '2026-12-01' } });
  const v = invoiceView({ lines_json: JSON.stringify(inv.lines), rush_fee_cents: inv.rush_fee_cents, ship_cents: inv.ship_cents, tax_cents: inv.tax_cents, total_cents: inv.total_cents });
  assert.ok(v.rows.some((r) => /^Rush fee/.test(r.text) && r.cents === 2500)); assert.equal(v.consistent, true);
  assert.equal(invoiceView({ lines_json: JSON.stringify(inv.lines), ship_cents: inv.ship_cents, tax_cents: inv.tax_cents, total_cents: inv.total_cents }).consistent, false, 'a missing rush fee is a mismatch, never a quiet drop');
});

async function quoteOrder(needByDays) {
  const r = await req(env, 'POST', '/admin/invoices/new', { cookie, form: { name: 'Sam Demo', phone: '(901) 555-0100', email: 'sam@example.com', what: 'programs' } });
  const id = Number(loc(r).match(/orders\/(\d+)/)[1]);
  await env.DB.prepare('UPDATE orders SET need_by=? WHERE id=?').bind(needByDays === null ? null : addDays(today(), needByDays), id).run();
  return id;
}
const inv = (extra = {}) => ({ d0: 'Funeral programs', q0: '10', p0: '10.00', tax: '1', ...extra });
const quote = (id, f) => req(env, 'POST', `/admin/orders/${id}/quote`, { cookie, form: inv(f) });
const orderOf = (id) => env.DB.prepare('SELECT * FROM orders WHERE id=?').bind(id).first();
const payPath = async (id) => new URL((await outbox(env)).filter((m) => m.order_id === id && m.kind === 'paylink').at(-1).body.match(/https?:\/\/\S+\/pay\/[\w-]+/)[0]).pathname;

test('a quote needed sooner than usual: offered ticked, Check saves nothing, Send adds the fee to the saved order, email, pay page and Stripe', async () => {
  const id = await quoteOrder(3);
  const form = await text(await req(env, 'GET', `/admin/orders/${id}`, { cookie }));
  assert.match(form, /name="rush" value="1" checked/); assert.match(form, /Untick to waive it/);
  const chk = await text(await quote(id, { act: 'check', rush: '1' }));
  assert.match(chk, /Rush fee/); assert.equal((await orderOf(id)).rush_fee_cents, 0, 'Check the total saves nothing');
  await quote(id, { act: 'send', rush: '1', rush_fee_cents: '1', total_cents: '100' });
  const o = await orderOf(id);
  assert.equal(o.rush, 1); assert.equal(o.rush_fee_cents, 2500, '25% of $100'); assert.equal(o.subtotal_cents, 10000);
  assert.equal(o.tax_cents, Math.round(12500 * 0.0975), 'tax is on the lines plus the rush fee'); assert.equal(o.total_cents, 12500 + o.tax_cents);
  const mail = (await outbox(env)).filter((m) => m.order_id === id && m.kind === 'paylink').at(-1);
  assert.match(mail.body, /Rush fee \(needed sooner than our usual turnaround\): \$25/); assert.match(mail.body, new RegExp('Total: \\$' + (o.total_cents / 100).toFixed(2).replace('.', '\\.')));
  const pay = await env.DB.prepare("SELECT * FROM payments WHERE order_id=? AND status='link'").bind(id).first();
  assert.equal(pay.amount_cents, o.total_cents);
  const path = await payPath(id);
  assert.match(await text(await req(env, 'GET', path)), /Rush fee/);
  const real = globalThis.fetch; let sent;
  globalThis.fetch = async (u, init) => { sent = new URLSearchParams(String(init.body)); return new Response(JSON.stringify({ id: 'cs_test_r', url: 'https://checkout.stripe.example/x' }), { status: 200 }); };
  try { assert.equal((await req(env, 'POST', path)).status, 303); } finally { globalThis.fetch = real; }
  assert.equal(Number(sent.get('line_items[0][price_data][unit_amount]')) + Number(sent.get('line_items[1][price_data][unit_amount]')), o.total_cents, 'Stripe adds up to the invoice including the rush fee');
  assert.match(sent.get('line_items[0][price_data][product_data][description]'), /Rush fee/);
});

test('unticking the box waives the rush fee', async () => {
  const id = await quoteOrder(3);
  await quote(id, { act: 'send' }); // no rush field
  const o = await orderOf(id); assert.equal(o.rush_fee_cents, 0); assert.equal(o.rush, 0); assert.equal(o.total_cents, 10000 + Math.round(10000 * 0.0975));
});

test('a date that fits the normal turnaround never gets the fee, even with a forged rush=1; no date, bad date and rush closed likewise', async () => {
  for (const days of [10, 30]) {
    const id = await quoteOrder(days);
    assert.doesNotMatch(await text(await req(env, 'GET', `/admin/orders/${id}`, { cookie })), /name="rush"/, `${days} days: no rush box`);
    await quote(id, { act: 'send', rush: '1' });
    assert.equal((await orderOf(id)).rush_fee_cents, 0, `${days} days forged rush`);
  }
  const none = await quoteOrder(null); await quote(none, { act: 'send', rush: '1' }); assert.equal((await orderOf(none)).rush_fee_cents, 0, 'no need-by date');
  const bad = await quoteOrder(3); await env.DB.prepare("UPDATE orders SET need_by='soon' WHERE id=?").bind(bad).run(); await quote(bad, { act: 'send', rush: '1' }); assert.equal((await orderOf(bad)).rush_fee_cents, 0, 'a date nobody can read');
  await env.DB.prepare("INSERT INTO settings(key,value) VALUES('rush_open','0') ON CONFLICT(key) DO UPDATE SET value='0'").run();
  try { const closed = await quoteOrder(3); await quote(closed, { act: 'send', rush: '1' }); assert.equal((await orderOf(closed)).rush_fee_cents, 0, 'rush closed in Settings'); }
  finally { await env.DB.prepare("UPDATE settings SET value='1' WHERE key='rush_open'").run(); }
});

test('the quote form on a rush order is the one that is saved: re-sending with the box unticked waives a fee that was added', async () => {
  const id = await quoteOrder(3);
  await quote(id, { act: 'send', rush: '1' }); assert.equal((await orderOf(id)).rush_fee_cents, 2500);
  await quote(id, { act: 'send' }); const o = await orderOf(id); assert.equal(o.rush_fee_cents, 0); assert.equal(o.total_cents, 10000 + Math.round(10000 * 0.0975));
});

// ---- item 7: the invoice as a PDF
// The text a reader sees: inflate each content stream and decode the <hex> Tj strings (Helvetica is one byte per character).
function pdfText(bytes) {
  const b = Buffer.from(bytes), s = b.toString('latin1'); let out = ''; const re = /stream\r?\n/g; let m;
  while ((m = re.exec(s))) {
    const st = m.index + m[0].length, en = s.indexOf('endstream', st);
    let c; try { c = inflateSync(b.subarray(st, en)).toString('latin1'); } catch { continue; }
    for (const h of c.matchAll(/<([0-9A-Fa-f]+)> Tj/g)) out += Buffer.from(h[1], 'hex').toString('latin1') + '\n';
  }
  return out;
}
async function sentQuote() { const id = await quoteOrder(3); await quote(id, { act: 'send', rush: '1', ship: '1' }); return { id, path: await payPath(id) }; }

test('the PDF invoice: the pay page links it, it is a real PDF with the same lines and total, kept out of search and caches', async () => {
  const { id, path } = await sentQuote();
  const page = await text(await req(env, 'GET', path));
  assert.ok(page.includes(`href="${path}/invoice.pdf"`) && /Download this invoice \(PDF\)/.test(page));
  const r = await req(env, 'GET', `${path}/invoice.pdf`);
  assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'application/pdf');
  assert.match(r.headers.get('content-disposition'), /^attachment; filename="invoice-[\w-]+\.pdf"$/); assert.equal(r.headers.get('cache-control'), 'private, no-store'); assert.match(r.headers.get('x-robots-tag'), /noindex/);
  const bytes = new Uint8Array(await r.arrayBuffer());
  assert.equal(new TextDecoder().decode(bytes.slice(0, 5)), '%PDF-'); assert.ok(bytes.length > 800);
  const { PDFDocument } = await import('pdf-lib');
  const doc = await PDFDocument.load(bytes); assert.equal(doc.getPageCount(), 1);
  const t = pdfText(bytes); assert.match(t, /Funeral programs/); assert.match(t, /Rush fee/); assert.match(t, /Shipping/); assert.match(t, /Tennessee sales tax/);
  const o = await orderOf(id); assert.ok(t.includes('$' + (o.total_cents / 100).toFixed(2)), 'the PDF total is the invoice total');
  assert.doesNotMatch(t, /PAID/, 'unpaid: no PAID mark');
});

test('the PDF invoice: a wrong or empty token is a 404, an invoice that does not add up is refused (409), never a wrong total', async () => {
  const { id, path } = await sentQuote();
  assert.equal((await req(env, 'GET', '/pay/not-a-real-token/invoice.pdf')).status, 404);
  assert.equal((await req(env, 'GET', `${path}x/invoice.pdf`)).status, 404);
  assert.equal((await req(env, 'POST', `${path}/invoice.pdf`)).status === 200, false, 'GET only');
  await env.DB.prepare('UPDATE orders SET total_cents=total_cents+500 WHERE id=?').bind(id).run();
  const r = await req(env, 'GET', `${path}/invoice.pdf`); assert.equal(r.status, 409); assert.notEqual(r.headers.get('content-type'), 'application/pdf');
});

test('the PDF invoice: once paid it is marked PAID', async () => {
  const { id, path } = await sentQuote();
  const before = new Uint8Array(await (await req(env, 'GET', `${path}/invoice.pdf`)).arrayBuffer());
  await env.DB.prepare("UPDATE orders SET paid_at=? WHERE id=?").bind(new Date().toISOString(), id).run();
  const r = await req(env, 'GET', `${path}/invoice.pdf`); assert.equal(r.status, 200);
  const after = new Uint8Array(await r.arrayBuffer());
  const { PDFDocument } = await import('pdf-lib'); assert.equal((await PDFDocument.load(after)).getPageCount(), 1);
  assert.doesNotMatch(pdfText(before), /PAID/); assert.match(pdfText(after), /PAID/);
});

test('the PDF invoice: a name with characters the font cannot draw still downloads', async () => {
  const id = await quoteOrder(3);
  await env.DB.prepare("UPDATE orders SET customer_name=? WHERE id=?").bind('Zo\u00eb \u2603 \u738b', id).run();
  await quote(id, { act: 'send', d0: 'Programs \u2603' });
  const r = await req(env, 'GET', `${await payPath(id)}/invoice.pdf`); assert.equal(r.status, 200); assert.match(pdfText(new Uint8Array(await r.arrayBuffer())), /Programs/);
});
