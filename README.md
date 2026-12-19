# Taylor-Made Milestones

A small shop for handmade keepsakes and custom gifts, plus a card line (Heavenly Hello) that is written from a person's own memories. One Cloudflare Worker with D1 (data), R2 (photos) and static assets. Prices are whole cents. The server decides every price, date and status; the browser is never trusted.

## Run it on your computer
```
npm install
cp .dev.vars.example .dev.vars   # then fill it in; this file is never committed
npm run setup                    # local database from the migrations, the seed and demo orders
npm run dev                      # http://localhost:8787
npm test
```
`/admin` asks you to create a password the first time. Orders on localhost are TEST: nothing is charged.

## Where things are
- `src/routes/` pages and admin, `src/lib/` pricing, dates, payments, auth, policies, `src/jobs.js` the cron work
- `migrations/`, `seed/` the schema, the catalog and the policy texts (`scripts/build-seed.mjs` builds `policy-seed.js`)
- `test/` the tests, `scripts/mutation-proof.mjs` breaks one fix at a time and checks a test goes red
- `docs/HOW-TO-RUN-IT.md` for the owner, `docs/HANDOVER-NOTE.md`, `docs/design-system-README.md` for the look

## Docs this was built from
Cloudflare Workers, D1 and R2 docs; Stripe Checkout Sessions, webhooks and payment methods (async events: `checkout.session.async_payment_succeeded` / `async_payment_failed`); the Claude API docs for the Allona helper (the owner's own key only).
