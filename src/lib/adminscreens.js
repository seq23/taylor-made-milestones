// ONE list of every admin screen. The two-sided nav, the admin home, "How do I...?" and Allona's how-to guide are all built from it,
// so none of them can drift from the real routes (test/adminnav.test.mjs checks the list against the routers, both ways).
// side: 'tmm' (Taylor-Made Milestones) | 'hh' (Heavenly Hello) | 'shop' (shared Shop settings).
// paths: example URLs of this screen's GET pages; each real GET admin route must match one of them, and each one must match a real route.
export const SIDES = {
  tmm: { label: 'Taylor-Made Milestones', short: 'Taylor-Made', home: '/admin/orders', blurb: 'Orders, products, quotes and shipping' },
  hh: { label: 'Heavenly Hello', short: 'Heavenly Hello', home: '/admin/cards', blurb: 'Greeting cards to print and the designs' },
  shop: { label: 'Shop settings', short: 'Shop settings', home: '/admin/shop', blurb: 'Settings, policies, outbox, Ask Allona' }
};

export const SCREENS = [
  { key: 'home', side: 'home', tab: 'Home', href: '/admin', paths: ['/admin'],
    where: 'Admin home', does: 'The first page after sign-in: two doors, Taylor-Made Milestones and Heavenly Hello, with a count of what is waiting on each side.',
    steps: ['Tap Home at the top of any page.', 'Tap the side you want to work on.'] },
  { key: 'queue', side: 'tmm', tab: 'Orders', href: '/admin/orders', paths: ['/admin/orders', '/admin/orders/1', '/admin/orders/1/zip', '/admin/file/1', '/admin/requests/new', '/admin/calendar'],
    where: 'Taylor-Made Milestones, Orders', does: 'Every open custom order and quote request, soonest need-by first. Open one to move its stage, add notes, send a proof, send an invoice, download its files, mark it shipped with a tracking number, or cancel a paid order with a full refund.',
    steps: ['Open Taylor-Made Milestones, then Orders.', 'Tap the order.', 'Use the stage buttons to move it along, or Send the invoice to price a request.', 'To ship it: buy the label on Pirate Ship, pick the Carrier, paste the Tracking number and tap Mark shipped and email the tracking link.', 'To cancel a paid order: tick the Yes, cancel and refund box and tap Cancel and refund in full. For part of the money, refund it in the Stripe app.', 'A request that came by phone, text, Instagram or in person: tap + New request on Orders, fill it in, and it joins the list. Calendar shows every open order on the day it is needed.', 'To text a customer: open the order, pick a ready-made text under Text, change any word, then tap Open in Messages. It opens on your iPhone with their number filled in; you press Send.', 'Under Remind me, pick a day and your morning email lists the order that day.'] },
  { key: 'invoices', side: 'tmm', tab: 'Invoices', href: '/admin/invoices', paths: ['/admin/invoices', '/admin/invoices/new'],
    where: 'Taylor-Made Milestones, Invoices', does: 'Every invoice you have sent and whether it is paid. Start a new one for someone who asked by phone, text or Facebook, then add the lines. The shop adds Tennessee sales tax and the flat shipping fee only when you tick them, and the customer pays the full total from the link.',
    steps: ['Open Taylor-Made Milestones, then Invoices.', 'Tap New invoice, type the customer\u2019s name and a phone number or email, and tap Start the invoice.', 'Type each line: what it is, how many, and the price each. Tick shipping or Tennessee tax if they apply.', 'Tap Check the total and read it. Then tap Send the invoice and payment link.', 'If they have no email, tap Text it or Copy link and send it yourself. The link is only shown right after you send, so copy it then.'] },
  { key: 'products', side: 'tmm', tab: 'Products', href: '/admin/products', paths: ['/admin/products', '/admin/products/new', '/admin/products/1', '/admin/release'],
    where: 'Taylor-Made Milestones, Products', does: 'The shop shelf: add a product, change its name, price, photo and seasons, retire it or bring it back, or reorder items and categories. Print the photo release form here.',
    steps: ['Open Taylor-Made Milestones, then Products.', 'Tap a product to edit it, or Add a product.', 'Press Save. Retire a product instead of deleting it; Bring back puts it on sale again.'] },
  { key: 'homepage', side: 'tmm', tab: 'Home page', href: '/admin/homepage', paths: ['/admin/homepage'],
    where: 'Taylor-Made Milestones, Home page', does: 'The pictures on the shop home page, in page order: suggest a new photo (it goes live only when you press Apply on Page text), or pick a different product for that spot (also a suggestion: it changes the page only when you press Apply, and Undo puts it back).',
    steps: ['Open Taylor-Made Milestones, then Home page.', 'Under a spot, choose a photo and press Suggest this photo and then Apply on Page text, or pick another product and press Suggest this one, then Apply on Page text.', 'Open the shop home page to see it. A retired product falls back to the standard picture.'] },
  { key: 'ship', side: 'tmm', tab: 'Ship', href: '/admin/ship', paths: ['/admin/ship'],
    where: 'Taylor-Made Milestones, Ship', does: 'Type a ZIP code and pick a box to see what the post office charges for it, and whether your flat shipping fee covers it. It only compares: customers still pay the flat fee, and nothing here changes a price. Save the boxes you use here too.',
    steps: ['Open Taylor-Made Milestones, then Ship.', 'Type the ZIP code and pick a saved box, or type the box size and weight.', 'Tap Check the postage and read the line that says whether your flat fee covers it.', 'To save a box for next time, open My boxes at the bottom and tap Save my boxes.'] },
  { key: 'cards', side: 'hh', tab: 'Cards', href: '/admin/cards', paths: ['/admin/cards', '/admin/cards/1/print', '/admin/cards/1/pages/front.png'],
    where: 'Heavenly Hello, Cards', does: 'Paid Heavenly Hello cards waiting to print and mail. Printing uses the words the buyer approved at payment and the design they picked: the front is that design with their photo in its oval, the back is that design\'s back with a verse or their own line, and the inside pages are the same as always. A card with no design prints the plain drawn front. If a design\'s picture cannot be read, the card still prints with the plain front and the order\'s history notes it.',
    steps: ['Open Heavenly Hello, then Cards.', 'Tap Print on a card and print it.', 'After it is in the mail, press Mark mailed.'] },
  { key: 'designs', side: 'hh', tab: 'Designs', href: '/admin/designs', paths: ['/admin/designs', '/admin/designs/art/1/front', '/admin/designs/1/printing', '/admin/designs/1/preview/back'],
    where: 'Heavenly Hello, Designs', does: 'The card design library: the 100 Heavenly Hello designs are all live to start with, and customers see every live one on the Heavenly Hello "Our card designs" page, tap one to see it larger, and start their card from it: the card flow begins with Pick a design, and the design they pick is the one printed. A card whose design you retire after they picked it still prints that design. Press Retire to hide one (it is never deleted: Add back brings it back), or pin your favourites to show them first. You can also add your own card art with its style and occasions. Your uploads show first, then the ones you pin.',
    steps: ['Open Heavenly Hello, then Designs. The Live tab shows every card customers can see.', 'To hide a card, press Retire on it. To bring it back, open the Retired tab and press Add back.', 'Tap Add my own design, pick the front picture, a style and every occasion it fits, then Save design.', 'Find it under Waiting and press Keep it to make it live, or Retire to hide it.', 'After uploading your own design, press Set up printing on it: drag on the front to mark where the customer\u2019s photo goes (or choose No photo), and on the back drag to mark where the words go, or choose Print my back exactly as uploaded and mark a small spot for the sign-off. Press Save, then look at See it on a real card.'] },
  { key: 'shop', side: 'shop', tab: 'Shop settings', href: '/admin/shop', paths: ['/admin/shop'],
    where: 'Shop settings', does: 'The small shared area: Settings, Policies, Outbox and Ask Allona.',
    steps: ['Tap Shop settings at the top of any page.', 'Pick Settings, Policies, Outbox or Ask Allona.'] },
  { key: 'pagetext', side: 'shop', tab: 'Page text', href: '/admin/text', paths: ['/admin/text', '/admin/text/photo/1/old'],
    where: 'Shop settings, Page text', does: 'A few lines of words on the shop home page (including the Who makes this paragraph and three questions with answers, written for you to keep or change), the footer line under the shop name on every shop page, the Heavenly Hello page line, and every photo suggestion for the home page. A change shows the old and new side by side and goes live only when you press Apply; Undo brings the old one back. Prices and the shop policies are not changed here.',
    steps: ['Open Shop settings, then Page text.', 'Edit a line, or write the Who makes this paragraph or a question and its answer, and press Suggest this change.', 'Under Waiting for your OK, read the old and new, then press Apply (or Discard).', 'To go back, press Undo on the change under Recent changes.'] },
  { key: 'settings', side: 'shop', tab: 'Settings', href: '/admin/settings', paths: ['/admin/settings'],
    where: 'Shop settings, Settings', does: 'Store name, contact details, shipping prices, pickup spot, tax, rush fee and the password.',
    steps: ['Open Shop settings, then Settings.', 'Change a value and press Save.', 'To change the password use the password box at the bottom.'] },
  { key: 'policies', side: 'shop', tab: 'Policies', href: '/admin/policies', paths: ['/admin/policies', '/admin/policies/terms'],
    where: 'Shop settings, Policies', does: 'The shop policies buyers see. Each save is a new version and old versions can be restored.',
    steps: ['Open Shop settings, then Policies.', 'Tap a policy, edit the words and press Save.', 'To go back, restore an older version from its history.'] },
  { key: 'outbox', side: 'shop', tab: 'Outbox', href: '/admin/outbox', paths: ['/admin/outbox'],
    where: 'Shop settings, Outbox', does: 'Every email the shop sent or tried to send, with a Retry button for any that failed.',
    steps: ['Open Shop settings, then Outbox.', 'Find the message and press Retry if it failed.'] },
  { key: 'ask', side: 'shop', tab: 'Ask Allona', href: '/admin/ask', paths: ['/admin/ask'],
    where: 'Shop settings, Ask Allona', does: 'Ask Allona how to do anything in this admin, or to suggest a small change. She only suggests: nothing changes until you press Apply.',
    steps: ['Open Shop settings, then Ask Allona (or tap How do I...? on any page).', 'Type your question.', 'If she suggests a change, press Apply to accept it or Discard.'] },
  { key: 'help', side: 'shop', tab: 'How do I...?', href: '/admin/help', paths: ['/admin/help'],
    where: 'How do I...?', does: 'A plain list of every admin screen with what it is for and the steps to use it. It is a link at the top of every page; it needs no typing and never costs anything.',
    steps: ['Tap How do I...? at the top of any page.', 'Find the screen, read its steps, and tap Open to go there.', 'If your question is not there, tap Ask Allona.'] }
];

export const guideText = () => SCREENS.map((s) => `- ${s.where}: ${s.does} Steps: ${s.steps.map((t, i) => `${i + 1}) ${t}`).join(' ')}`).join('\n');
export const byKey = (k) => SCREENS.find((s) => s.key === k);
export const sideOf = (cur) => { const s = (byKey(cur) || {}).side; return s === 'hh' || s === 'shop' || s === 'home' ? s : 'tmm'; };
export const tabsFor = (side) => SCREENS.filter((s) => s.side === side && s.key !== 'shop' && s.key !== 'help');
export const otherSide = (side) => (side === 'hh' ? 'tmm' : 'hh');
