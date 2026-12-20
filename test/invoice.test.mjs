// Invoices with Tennessee sales tax: the numbers (cents, half-cent boundary), the admin flow, the customer's pay page and the Stripe checkout all agree.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, req, login, text, loc, outbox } from './helper.mjs';
import { buildInvoice, parseCents, invoiceView, smsDigits } from '../src/lib/invoice.js';

const S = { tn_tax_pct: '9.75', ship_small_cents: '1500' };
const L = (label, qty, each) => ({ label, qty, each });
const sample = [L('Funeral programs', '150', '2.50'), L('Memory table', '1', '60.00')];

let env, cookie;
before(async () => { env = await makeEnv({ STRIPE_SECRET_KEY: 'sk_test_unit' }); cookie = await login(env); });
after(() => env.dispose());

test('the math: lines, flat shipping, tax in whole cents', () => {
  const r = buildInvoice(S, sample, { shipping: true, taxable: true });
  assert.equal(r.ok, true);
  assert.equal(r.subtotal_cents, 43500); assert.equal(r.ship_cents, 1500);
  assert.equal(r.tax_cents, 4388, '45000 x 9.75% = 4387.50, which rounds up to 4388');
  assert.equal(r.total_cents, 43500 + 1500 + 4388);
  const none = buildInvoice(S, sample, { shipping: false, taxable: false });
  assert.equal(none.tax_cents, 0); assert.equal(none.total_cents, 43500);
  assert.equal(buildInvoice(S, sample, { shipping: false, taxable: true }).tax_cents, Math.round(43500 * 0.0975), 'tax is on the lines alone when shipping is not added');
});

test('the half-cent boundary: every base worth exactly x.5 cents of tax rounds up', () => {
  for (let k = 0; k < 400; k++) {
    const base = 200 + 400 * k; // 9.75% of these is exactly n + 0.5
    const r = buildInvoice(S, [L('x', '1', (base / 100).toFixed(2))], { taxable: true });
    assert.equal(r.tax_cents, (975 * base + 5000) / 10000, `base ${base}`);
    assert.equal(r.total_cents, base + r.tax_cents);
  }
  assert.equal(buildInvoice(S, [L('x', '1', '1.99')], { taxable: true }).tax_cents, 19, '19.4025 rounds down');
});

test('bad input is refused, never guessed', () => {
  const bad = (rows, o = {}, s = S) => buildInvoice(s, rows, o);
  assert.equal(bad([]).ok, false);
  assert.equal(bad([L('', '', '')]).ok, false, 'an empty form');
  assert.equal(bad([L('a', '', '5')]).ok, false, 'half-filled line');
  assert.equal(bad([L('', '2', '5')]).ok, false);
  assert.equal(bad([L('a', '0', '5')]).ok, false);
  assert.equal(bad([L('a', '1.5', '5')]).ok, false);
  assert.equal(bad([L('a', '1', '-3')]).ok, false);
  assert.equal(bad([L('a', '1', '2.505')]).ok, false);
  assert.equal(bad([L('a', '1', '1e3')]).ok, false);
  assert.equal(bad([L('a', '1', '0')]).ok, false, 'a free line');
  assert.equal(bad([L('a', '1', '0.50')]).ok, false, 'under $1 in all');
  assert.equal(bad([L('a', '10000', '9999')]).ok, false, 'over the typo guard');
  assert.equal(bad([L('a', '1', '5')], { shipping: true }, { ...S, ship_small_cents: 'abc' }).ok, false, 'a broken shipping setting is refused, never free');
  assert.equal(parseCents('$1,200.5'), 120050); assert.equal(parseCents('12'), 1200);
  assert.equal(smsDigits('(901) 555-0100'), '9015550100'); assert.equal(smsDigits('+1 901 555 0100'), '9015550100'); assert.equal(smsDigits('555'), null);
});

test('anonymous callers are sent to sign in', async () => {
  for (const [m, p] of [['GET', '/admin/invoices'], ['GET', '/admin/invoices/new'], ['POST', '/admin/invoices/new'], ['POST', '/admin/orders/1/quote']]) {
    const r = await req(env, m, p, m === 'POST' ? { form: { name: 'A' } } : {});
    assert.equal(r.status, 303, p); assert.match(loc(r), /\/admin\/login/, p);
  }
});

async function newInvoice(vals) {
  const r = await req(env, 'POST', '/admin/invoices/new', { cookie, form: vals });
  return r;
}
const orderOf = async (id) => env.DB.prepare('SELECT * FROM orders WHERE id=?').bind(id).first();

test('new invoice: a name and a way to reach them are needed', async () => {
  const before = (await env.DB.prepare('SELECT COUNT(*) n FROM orders').first()).n;
  assert.equal((await newInvoice({ name: 'Pat Demo' })).status, 400, 'no phone and no email');
  assert.equal((await newInvoice({ name: '', phone: '9015550100' })).status, 400);
  assert.equal((await newInvoice({ name: 'Pat Demo', email: 'not-an-email' })).status, 400);
  assert.equal((await newInvoice({ name: 'Pat Demo', phone: '12' })).status, 400);
  assert.equal((await env.DB.prepare('SELECT COUNT(*) n FROM orders').first()).n, before, 'nothing was saved');
  const ok = await newInvoice({ name: 'Pat Demo', phone: '(901) 555-0100', what: '150 programs' });
  assert.equal(ok.status, 303); assert.match(loc(ok), /^\/admin\/orders\/\d+#invoice$/);
  const o = await orderOf(Number(loc(ok).match(/orders\/(\d+)/)[1]));
  assert.equal(o.kind, 'quote'); assert.equal(o.stage, 'quote_requested'); assert.equal(o.email, null); assert.equal(o.total_cents, 0);
});

const inv = (extra = {}) => ({ d0: 'Funeral programs', q0: '150', p0: '2.50', d1: 'Memory table', q1: '1', p1: '60.00', ship: '1', tax: '1', ...extra });
async function startOrder(vals = { name: 'Sam Demo', phone: '(901) 555-0100', email: 'sam@example.com', what: 'programs' }) {
  const r = await newInvoice(vals); return Number(loc(r).match(/orders\/(\d+)/)[1]);
}

test('Check the total shows the numbers and saves and sends nothing', async () => {
  const id = await startOrder(); const mails = (await outbox(env)).length;
  const r = await req(env, 'POST', `/admin/orders/${id}/quote`, { cookie, form: inv({ act: 'check' }) });
  const t = await text(r);
  assert.equal(r.status, 200);
  assert.match(t, /Tennessee sales tax/); assert.match(t, /\$493\.88/); assert.match(t, /Nothing is sent yet/);
  const o = await orderOf(id);
  assert.equal(o.total_cents, 0); assert.equal(o.stage, 'quote_requested'); assert.equal(o.lines_json, '[]');
  assert.equal((await outbox(env)).length, mails, 'no email');
  assert.equal((await env.DB.prepare('SELECT COUNT(*) n FROM payments WHERE order_id=?').bind(id).first()).n, 0, 'no payment link');
});

test('send: one total everywhere (saved order, email, payment link, pay page, Stripe)', async () => {
  const id = await startOrder();
  // forged fields in the form are ignored: the server works the total out from the lines
  const r = await req(env, 'POST', `/admin/orders/${id}/quote`, { cookie, form: inv({ act: 'send', total: '1.00', tax_cents: '0', total_cents: '100', note: 'With sympathy.' }) });
  const page = await text(r);
  assert.equal(r.status, 200);
  const o = await orderOf(id);
  assert.equal(o.stage, 'quote_sent'); assert.equal(o.subtotal_cents, 43500); assert.equal(o.ship_cents, 1500); assert.equal(o.tax_cents, 4388); assert.equal(o.total_cents, 49388);
  const pay = await env.DB.prepare("SELECT * FROM payments WHERE order_id=? AND status='link'").bind(id).first();
  assert.equal(pay.amount_cents, 49388);
  const mail = (await outbox(env)).filter((m) => m.order_id === id && m.kind === 'paylink').at(-1);
  assert.match(mail.body, /Funeral programs \u00d7 150 at \$2\.50 each: \$375/); assert.match(mail.body, /Shipping \(flat fee\): \$15/); assert.match(mail.body, /Tennessee sales tax: \$43\.88/); assert.match(mail.body, /Total: \$493\.88/);
  assert.doesNotMatch(mail.body, /deposit|balance/i, 'full payment only');
  const url = mail.body.match(/https?:\/\/\S+\/pay\/[\w-]+/)[0]; const path = new URL(url).pathname;
  assert.ok(page.includes(url), 'the link is shown to her once');
  assert.match(page, /href="sms:9015550100\?&body=[^"]*%2Fpay%2F/, 'Text it carries the link'); assert.match(page, /data-copy="plink"/);
  const pp = await text(await req(env, 'GET', path));
  assert.match(pp, /Funeral programs/); assert.match(pp, /Tennessee sales tax/); assert.match(pp, /\$43\.88/); assert.match(pp, /\$493\.88/); assert.match(pp, /Pay \$493\.88/);
  const real = globalThis.fetch; let sent;
  globalThis.fetch = async (u, init) => { sent = new URLSearchParams(String(init.body)); return new Response(JSON.stringify({ id: 'cs_test_1', url: 'https://checkout.stripe.example/x' }), { status: 200 }); };
  try {
    const go = await req(env, 'POST', path);
    assert.equal(go.status, 303); assert.match(loc(go), /checkout\.stripe\.example/);
  } finally { globalThis.fetch = real; }
  assert.equal(Number(sent.get('line_items[0][price_data][unit_amount]')) + Number(sent.get('line_items[1][price_data][unit_amount]')), 49388, 'Stripe lines add up to the invoice total');
  assert.equal(sent.get('line_items[1][price_data][unit_amount]'), '4388'); assert.equal(sent.get('line_items[1][price_data][product_data][name]'), 'Tennessee sales tax');
  assert.match(sent.get('line_items[0][price_data][product_data][description]'), /Memory table: \$60/);
});

test('no email on file: nothing is emailed and the page says so; the text link is there', async () => {
  const id = await startOrder({ name: 'Dee Demo', phone: '901-555-0111', what: 'table' }); const mails = (await outbox(env)).length;
  const r = await req(env, 'POST', `/admin/orders/${id}/quote`, { cookie, form: { d0: 'Memory table', q0: '1', p0: '60', act: 'send' } });
  const t = await text(r);
  assert.match(t, /no email, so nothing was emailed/); assert.doesNotMatch(t, /Invoice emailed/);
  assert.equal((await outbox(env)).length, mails);
  assert.match(t, /sms:9015550111/);
  assert.equal((await orderOf(id)).tax_cents, 0, 'tax is only added when ticked');
});

test('with email on file but email switched off, she is told it is in the Outbox, not "emailed"', async () => {
  const id = await startOrder(); // makeEnv has no RESEND_API_KEY
  const t = await text(await req(env, 'POST', `/admin/orders/${id}/quote`, { cookie, form: inv({ act: 'send' }) }));
  assert.match(t, /waiting in the Outbox/); assert.doesNotMatch(t, /Invoice emailed/);
});

test('a refused invoice saves nothing and shows why', async () => {
  const id = await startOrder();
  const r = await req(env, 'POST', `/admin/orders/${id}/quote`, { cookie, form: { d0: 'Programs', q0: '', p0: '2.50', act: 'send' } });
  assert.equal(r.status, 400); assert.match(await text(r), /Line 1: how many/);
  const o = await orderOf(id); assert.equal(o.total_cents, 0); assert.equal(o.stage, 'quote_requested');
  assert.equal((await env.DB.prepare('SELECT COUNT(*) n FROM payments WHERE order_id=?').bind(id).first()).n, 0);
});

test('a failed payment link insert preserves the invoice and its previous link', async () => {
  const id = await startOrder();
  const path = `/admin/orders/${id}/quote`;
  const send = (form) => req(env, 'POST', path, { cookie, form });
  const payments = async () => (await env.DB.prepare('SELECT * FROM payments WHERE order_id=? ORDER BY id').bind(id).all()).results;
  const failInsert = () => env.DB.prepare(`CREATE TRIGGER test_reject_payment_link BEFORE INSERT ON payments
    WHEN NEW.order_id = ${id} AND NEW.status = 'link'
    BEGIN SELECT RAISE(ABORT, 'TEST payment link insert failed'); END`).run();
  const sendWithFailedInsert = async (form) => {
    const order = await orderOf(id);
    const links = await payments();
    const mails = (await outbox(env)).length;
    await failInsert();
    try {
      assert.equal((await send(form)).status, 500);
    } finally {
      await env.DB.prepare('DROP TRIGGER test_reject_payment_link').run();
    }
    assert.deepEqual(await orderOf(id), order, 'the saved invoice is unchanged');
    assert.deepEqual(await payments(), links, 'the previous link keeps its status');
    assert.equal((await outbox(env)).length, mails, 'no email was queued');
  };

  await sendWithFailedInsert(inv({ act: 'send' }));
  assert.equal((await send(inv({ act: 'send' }))).status, 200, 'a retry succeeds');
  const mail = (await outbox(env)).filter((m) => m.order_id === id && m.kind === 'paylink').at(-1);
  const payPath = new URL(mail.body.match(/https?:\/\/\S+\/pay\/[\w-]+/)[0]).pathname;
  await sendWithFailedInsert({ d0: 'Programs', q0: '10', p0: '3', act: 'send' });
  const payPage = await req(env, 'GET', payPath);
  assert.equal(payPage.status, 200);
  assert.match(await text(payPage), /Pay \$493\.88/);
});

test('sending again replaces the old link; a paid invoice cannot be changed', async () => {
  const id = await startOrder();
  const send = async (f) => req(env, 'POST', `/admin/orders/${id}/quote`, { cookie, form: f });
  await send(inv({ act: 'send' }));
  const first = (await outbox(env)).filter((m) => m.order_id === id).at(-1).body.match(/\/pay\/([\w-]+)/)[1];
  await send({ d0: 'Programs', q0: '10', p0: '3', act: 'send' });
  assert.equal((await req(env, 'GET', `/pay/${first}`)).status, 404, 'the old link is dead');
  assert.equal((await orderOf(id)).total_cents, 3000); assert.equal((await orderOf(id)).ship_cents, 0, 'a re-send replaces shipping and tax too');
  await env.DB.prepare("UPDATE orders SET paid_at='2026-12-19T00:00:00Z' WHERE id=?").bind(id).run();
  const r = await send({ d0: 'Programs', q0: '1', p0: '1', act: 'send' });
  assert.equal(r.status, 400); assert.equal((await orderOf(id)).total_cents, 3000, 'unchanged');
});

test('a saved invoice that no longer adds up cannot be paid, and Stripe is never called', async () => {
  const id = await startOrder();
  await req(env, 'POST', `/admin/orders/${id}/quote`, { cookie, form: inv({ act: 'send' }) });
  const path = new URL((await outbox(env)).filter((m) => m.order_id === id).at(-1).body.match(/https?:\/\/\S+\/pay\/[\w-]+/)[0]).pathname;
  await env.DB.prepare('UPDATE orders SET tax_cents=1 WHERE id=?').bind(id).run(); // the saved parts drift from the link's amount
  const real = globalThis.fetch; let called = false; globalThis.fetch = async () => { called = true; return new Response('{}'); };
  try {
    const g = await req(env, 'GET', path); const p = await req(env, 'POST', path);
    assert.equal(g.status, 409); assert.doesNotMatch(await text(g), /Pay \$/); assert.equal(p.status, 409);
  } finally { globalThis.fetch = real; }
  assert.equal(called, false);
  assert.equal((await env.DB.prepare("SELECT COUNT(*) n FROM payments WHERE order_id=? AND status='pending'").bind(id).first()).n, 0);
});

test('an old quote with one lump total still shows and pays as one line', async () => {
  const id = await startOrder();
  await env.DB.prepare("UPDATE orders SET total_cents=12000, subtotal_cents=12000, stage='quote_sent', item_name='Totes' WHERE id=?").bind(id).run();
  const v = invoiceView(await orderOf(id));
  assert.equal(v.consistent, true); assert.deepEqual(v.rows.map((r) => r.cents), [12000]);
});

test('the invoice list and form render for her', async () => {
  const t = await text(await req(env, 'GET', '/admin/invoices', { cookie }));
  assert.match(t, /New invoice/); assert.match(t, /Waiting to be paid/); assert.match(t, /\$493\.88 incl\. \$43\.88 tax/);
  assert.match(await text(await req(env, 'GET', '/admin/invoices/new', { cookie })), /Start the invoice/);
});
