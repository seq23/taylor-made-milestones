// Cardly print-and-mail API client (docs: https://api.card.ly/v2/docs, spec https://api.card.ly/openapi/en-AU/2.2.0/json).
// Auth is the API-Key header. POST accepts an Idempotency-Key header: the same key returns the first result and never a second order.
// The stored organisation address at Cardly is a HOME address: every order sends sender.omitAddress=true, and place() refuses a body without it.
export const MEDIA = '8b516f38-ae1c-11ea-8ee1-021187248360'; // "Standard Portrait Card", 4 pages, art 2125 x 2913 px

export class CardlyError extends Error {
  // kind: credit (402) | invalid (422 or other 4xx: fix the card) | busy (429) | down (5xx, network, unreadable) | auth (401/403) | testmode
  constructor(kind, message, extra = {}) { super(message); this.kind = kind; Object.assign(this, extra); }
}
export const retryable = (e) => e instanceof CardlyError && (e.kind === 'busy' || e.kind === 'down');

async function call(env, method, path, { body, idem } = {}) {
  const key = env.CARDLY_API_KEY;
  if (!key) throw new CardlyError('auth', 'No Cardly key is set on the server.');
  const f = env.CARDLY_FETCH || fetch;
  const headers = { 'API-Key': key, accept: 'application/json' };
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (idem) headers['Idempotency-Key'] = idem;
  let res, txt;
  try {
    res = await f((env.CARDLY_BASE || 'https://api.card.ly/v2') + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    txt = await res.text();
  } catch (e) { throw new CardlyError('down', 'Could not reach Cardly: ' + String(e.message || e).slice(0, 120)); }
  let j = null; try { j = JSON.parse(txt); } catch { /* not JSON */ }
  const msg = (j && j.state && Array.isArray(j.state.messages) && j.state.messages.map((m) => m.message || m).join('; ')) || txt.slice(0, 160);
  if (res.status === 402) throw new CardlyError('credit', 'Cardly is out of credit.', { detail: j && j.data });
  if (res.status === 429) throw new CardlyError('busy', 'Cardly asked us to slow down.');
  if (res.status === 401 || res.status === 403) throw new CardlyError('auth', 'Cardly refused the key (' + res.status + ').');
  if (res.status >= 500) throw new CardlyError('down', 'Cardly had a problem (' + res.status + ').');
  if (res.status < 200 || res.status > 299) throw new CardlyError('invalid', 'Cardly said no (' + res.status + '): ' + msg);
  if (!j) throw new CardlyError('down', 'Cardly sent an answer we could not read.');
  if (j.testMode === true) throw new CardlyError('testmode', 'Cardly is in test mode, so nothing was really ordered.');
  return j;
}

const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); };

// pages: { front, inside_left, inside_right, back } as PNG bytes. Returns the artwork id.
export async function uploadArt(env, { name, pages }) {
  const j = await call(env, 'POST', '/art', { body: { media: MEDIA, name, description: 'Heavenly Hello card', artwork: [
    { page: 1, image: b64(pages.front) }, { page: 2, image: b64(pages.inside_left) }, { page: 3, image: b64(pages.inside_right) }, { page: 4, image: b64(pages.back) }] } });
  const id = j.data && (j.data.id || j.data.slug);
  if (!id) throw new CardlyError('invalid', 'Cardly did not return an artwork id.');
  return id;
}

export function orderBody({ artId, recipient }) {
  return { lines: [{ artwork: artId, quantity: 1, recipient: { ...recipient, country: 'US' }, sender: { omitAddress: true } }] };
}
const assertOmit = (body) => { for (const l of body.lines || []) if (!l.sender || l.sender.omitAddress !== true) throw new Error('refused: an order without sender.omitAddress'); };

export async function previewOrder(env, { artId, recipient }) {
  const body = { artwork: artId, recipient: { ...recipient, country: 'US' }, sender: { omitAddress: true } };
  const j = await call(env, 'POST', '/orders/preview', { body });
  const d = j.data || {}, del = (d.order && d.order.delivery && d.order.delivery[0]) || {};
  return { cardUrl: d.preview && d.preview.urls && d.preview.urls.card || null, envelopeUrl: d.preview && d.preview.urls && d.preview.urls.envelope || null,
    credit: d.order && d.order.creditCost, dispatch: del.dispatch || null, arriveMin: del.estimatedMinArrival || null, arriveMax: del.estimatedMaxArrival || null };
}

export async function placeOrder(env, { artId, recipient, idempotencyKey, reference }) {
  if (!idempotencyKey) throw new Error('refused: an order without an Idempotency-Key');
  const body = { ...orderBody({ artId, recipient }), purchaseOrderNumber: reference };
  assertOmit(body);
  const j = await call(env, 'POST', '/orders/place', { body, idem: idempotencyKey });
  const id = j.data && j.data.order && j.data.order.id;
  if (!id) throw new CardlyError('invalid', 'Cardly did not return an order id.');
  return { id, balance: j.data.balance };
}

export async function getBalance(env) {
  const j = await call(env, 'GET', '/account/balance');
  return Number(j.data && j.data.balance);
}

// Where an order is: lodged = sent to print, shipped = in the mail (Cardly: "may not always be immediately available").
export async function getOrder(env, id) {
  const j = await call(env, 'GET', '/orders/' + encodeURIComponent(id));
  const it = (j.data && j.data.items && j.data.items[0]) || {}, t = it.timings || {};
  return { lodged: t.lodged || null, shipped: t.shipped || null, held: t.held || null };
}
