// Registers the Cardly webhook that nudges the site to re-check order status (the body is never trusted).
// Usage: CARDLY_API_KEY=... node scripts/cardly-webhook-register.mjs [--yes]   (dry run without --yes)
const key = process.env.CARDLY_API_KEY;
if (!key) { console.error('CARDLY_API_KEY is not set'); process.exit(2); }
const body = { targetUrl: 'https://heavenlyhello.co/webhooks/cardly', events: ['contact.order.sent'] };
if (!process.argv.includes('--yes')) { console.log('dry run, would POST https://api.card.ly/v2/webhooks', JSON.stringify(body)); process.exit(0); }
const res = await fetch('https://api.card.ly/v2/webhooks', { method: 'POST', headers: { 'API-Key': key, 'content-type': 'application/json' }, body: JSON.stringify(body) });
console.log(res.status, (await res.text()).slice(0, 300));
process.exit(res.ok ? 0 : 1);
