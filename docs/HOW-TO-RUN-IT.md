# How to run your shop

This is for you, Brittny. It is written in plain English. You do not need to write or read any code to run the shop day to day. Everything you change lives in the admin area at **your-shop-address/admin**.

## First day: set it up (about 20 minutes)

Do these in order, right after the shop is put online.

1. **Create your password straight away.** Open `/admin`. The very first time, it asks you to create a password. Do this the moment the shop is live. Until you do, the page lets whoever opens it first create the password, so do not wait. Use a long password (a few words together is best) and save it in your password manager.
2. **Enter your email.** The setup asks for the email where you want order alerts. It is stored only inside the shop, never in the code. (If you ever need to change it: Settings, "Your shop".)
3. **Turn on pay later in Stripe.** Customers can split bigger orders into four payments with Klarna, Afterpay or Affirm, and you are paid in full up front. In your own Stripe account: Dashboard, then Settings, then Payment methods, and switch on Affirm, Afterpay/Clearpay and Klarna. Try an order in Stripe's TEST mode first. The shop shows the "Pay in 4" line only on orders of $50 or more.
4. **Check the wording in Settings and Policies.** Open Settings and read each box. When the prices are right, tick "My prices are final" under "Prices and rush". The "Before you open the shop" list on the Queue page stays until you do, and until your email and card line name are set. Then open Policies and read each page once. Change anything that is not how you work. Nothing is final until you say so.
5. **Check your card line.** Settings, "Card line name", "Short name" and "Domain". It is set to Heavenly Hello at heavenlyhello.co. The shop menu and the home page link to that address once the site is live. Point that domain at this site in Cloudflare when you are ready, and until then the link only works on the preview.
6. **Place one test order** with Stripe in TEST mode before you tell anyone the shop is open.

## Every day (5 minutes)

- Open `/admin`. The **Queue** tab shows every order and what it needs from you.
- **New paid orders:** open the order, look at the photos and the details, then send the proof (the preview of what you will make).
- **Proof approved:** the customer typed their name to approve it. Start making it, then move it to "Being made", then "Ready".
- **Invoices:** Invoices tab, then New invoice (name, plus a phone or email). On the order, type each line (what, how many, price each), tick shipping (flat fee from Settings) and Tennessee sales tax if it applies, press Check the total, then Send the invoice. The server works out the tax and total; the customer gets an email and/or you text the link. They pay in full, and then you start. Pages: /admin/invoices.
- **Card designs (Heavenly Hello):** Heavenly Hello, then Designs. Add my own design (front picture, optional back, a style, every occasion it fits), then press Keep it to make it live. Retire hides a design and never deletes it; Add back returns it exactly as it was. Your uploads show first, then pinned designs, then the rest. Pictures must be PNG or JPG about 2125 by 2913 px (under 1060 px wide is refused, under 2125 warns it may print soft, 15 MB at most). Nothing here is public yet: the public gallery does not read this list. Page: /admin/designs.
- You also get a short summary email at 7 in the morning.

## Every week

- Look at the Queue for anything older than its turnaround time.
- Look at the **Outbox** tab. If email is not connected yet, messages wait here for you to send by hand. Once email is connected, this is just a record.
- Look at **Settings, Recent changes** if you want to see what has been changed and when.

## Before a holiday (Valentine's Day, Mother's Day, Christmas)

- Open Settings and check the **order-by dates**. Customers are told these before they pay.
- If you are busy, turn rush orders off in Settings ("Prices and rush").
- The shop shows each product's turnaround time to the customer, so keep those honest.

## How to change things

- **Prices, rush fee, shipping:** Settings, "Prices and rush". Change the number and press Save. Every change is logged.
- **Add, edit, hide or reorder a product:** the **Products** tab. Hide a product to take it off the shop without losing it. The short help line on the add-product form explains each box.
- **Categories:** also on the Products tab.
- **Policy pages (Terms, Privacy, Returns and Refunds, Shipping and Pickup, AI disclosure, Photo and Content Rights):** the **Policies** tab. Open a page, change the words, press Preview to see it, then Save. Every save is a new version and you can restore an older one. Blanks like your shop name or turnaround times are filled in from Settings, so you only change them once.
- **Your password:** Settings, "Change password". You need your current password. Forgot it? Use "Forgot your password?" on the sign-in page and a reset link is emailed to you.

## Money

- Customers pay the full price when they order. There is no deposit and no balance to collect later.
- Payments go to your Stripe account. Refunds are done in Stripe, following your Returns and Refunds policy.
- Stripe only shows real money when you switch it from TEST to LIVE. That switch is yours alone.

## If something breaks

- **The shop will not open:** wait five minutes and try again. If it is still down, tell Sequoia. Do not change settings in Cloudflare to try to fix it.
- **An order did not arrive after a customer says they paid:** open the order in Stripe first. If Stripe shows it paid, tell Sequoia the order number.
- **A customer's photo will not upload:** iPhone (HEIC) photos are turned into JPG in the customer's own browser before they are sent, on every upload here and in the admin, so they just work. If one still will not open (a very large 48-megapixel photo, or a blocked page script), ask for a JPG or PNG copy. The converter is `public/js/vendor/libheif-bundle.js` (libheif-js 1.23.7, LGPL-3.0, our own copy, no outside site).
- **An email did not send:** look in the Outbox tab. It will say whether it was sent.
- **You think someone else has your password:** change it in Settings straight away.
- **Anything else:** write down what you clicked and what you saw, and send it to Sequoia.

## Publishing a design change

Design changes go live from your own GitHub copy of the website project. Open it on GitHub and press **Sync fork**, then **Update branch**. Cloudflare publishes it a few minutes later. Changes you make in the admin (products, prices, words, photos) are live straight away and never need this.

## Visitor recordings (Microsoft Clarity)
Both sites send anonymous visit recordings to Microsoft Clarity (free) from public pages only. Sign in at clarity.microsoft.com to watch them. It is never loaded in the admin, on checkout, order, proof or payment pages, or on a card once it has been started. Typed text is always hidden. The privacy page says so. To stop it, remove the site from `CLARITY_PROJECTS` in `src/lib/clarity.js` and deploy.
