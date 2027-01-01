# CLAUDE.md (website repo)

Put this file at the top of the website repo as `CLAUDE.md`. This repo is **public**: anything written here can be read by anyone.

## What this is
The website for Taylor-Made Milestones (taylormademilestones.com) and its card line Heavenly Hello (heavenlyhello.co): one Cloudflare Worker with a D1 database, R2 file storage, Stripe checkout, Resend email, an admin at `/admin` and the Allona helper inside it. The owner is not a programmer: explain in plain words.

## Read first
- `docs/HOW-TO-RUN-IT.md`: how the shop is run day to day (most changes happen in the admin, not in code).
- `docs/HANDOVER-NOTE.md`: how the site was handed over and what is still open.
- If the `tmm-site-ops` skill is installed, follow it for changes, deploys, photos and checks.
- Brand: the live CSS (`public/css/tokens.css` for the main site, `public/css/heavenly.css` for Heavenly Hello) is the truth. `docs/design-system-README.md` and `docs/design-tokens.json` are out of date.

## Rules for this repo
- **Never commit secrets** (Stripe, Resend, Anthropic, Runware or Turnstile keys, the admin setup code, passwords) or customer data (names, photos, addresses, phone numbers, emails, orders). Secrets go in Cloudflare (`npx wrangler secret put`) or the git-ignored `.dev.vars`. Test data uses made-up names.
- No personal emails, home addresses or account ids in code or docs.
- Work on a branch; `npm test` must pass before merging. Never weaken a test to make it pass.
- Database migrations are **additive only** (new tables, columns, indexes). Never change or delete live records with SQL; live data changes go through the admin.
- **How publishing works (since 1 Jan 2027):** Cloudflare builds the live site from `main` in the owner's own copy (fork) of this repo, `btaylormadeco/taylor-made-milestones`. Merging here does not publish by itself: use **Sync fork** on the copy and Cloudflare runs `npx wrangler deploy`. Nobody needs to sign in to Cloudflare for that. Database migrations are not run by it.
- Manual deploys (`npx wrangler deploy`), `--remote` database commands, Stripe changes and secret changes need the owner's yes, and are done from the owner's own Cloudflare login.
- Never set `ALLOW_TEST_CHECKOUT` in production.
- Never hard-code prices; they come from Settings.
- After a deploy, check both sites, a product page and that checkout opens a Stripe page (see the skill or `scripts/launch-check.mjs --remote`).
- The owner's name is spelled **Brittny**. An "a" after "Britt" is a typo; test/home.test.mjs fails the build on it.
