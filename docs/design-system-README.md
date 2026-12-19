# Taylor-Made Milestones

Custom keepsakes for life's biggest moments, made by hand by Brittany Taylor. The umbrella shop (taylormademilestones.com) sells memorial items (programs, buttons, tees, face blankets, framed pictures), photo gifts and graduation gear. Its sister line, **Conversations from Heaven** (conversationsfromheaven.com), sells printed and mailed two-voice cards for any occasion.

Approved: 18 Dec 2026 (decided by Claude per the brand method, for Sequoia's go).

## Idea
"Made by hand for the moments you'll keep." It goes on the home page hero line and the order-insert card, and nowhere else.

## Personality and voice
Warm, plain, church-friendly, like a cousin who's good at this. Never salesy about grief, no urgency tricks. Short sentences. The customer's loved one is always named, never "the deceased".
- "Send us their favorite photos. We'll take it from here."
- "Your proof is ready. Check every name and date, then tap Approve."
- "Need it by Saturday? Choose Rush and we'll make it happen."

## Look
- **Plum leads** (`plum`, `plum-deep`). Purple is the church's color of mourning and Advent, and no memorial shop near her uses it. The hero and footer are full-bleed `plum-deep` bands.
- **Gold is jewellery** (`gold`): the monogram ring, prices and fine ornaments. It's never a button and never body text.
- **The one button:** `plum` fill with white text, `radius-md`, 48px tall. On a plum band it flips to an `on-plum` fill with plum text. There is no second button colour; a secondary action is a text link.
- **Ground is white** (`ground`), and cards are `surface`. It's not cream: cream with a serif is the look every Etsy memorial shop uses.
- **Conversations from Heaven** uses the same tokens plus `heaven` as its tint, and the two voices are set as two bubbles: the loved one in `display/quote`, the living one in `sans/body`.
- Both light and dark themes. The `alert` red means only an error or an admin red flag.

## Type
Cormorant Garamond 600 for headings (it echoes a printed funeral program) and Plus Jakarta Sans for everything else. Both are free on Google Fonts:
`https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@500;600;700&family=Plus+Jakarta+Sans:wght@400;600;700&display=swap`
Cormorant is never set below 22px, because it is thin.

## Logo
Wordmark: "Taylor-Made" in Cormorant 600 above "Milestones" in Plus Jakarta 600, spaced, in `ink` (on plum: `on-plum`). The mark is a "TM" monogram in Cormorant inside a thin `gold` ring, and it doubles as the favicon. Conversations from Heaven uses its name in Cormorant italic, with two overlapping quote marks as its mark (two voices). There is no drawn logo file yet: type-built only.

## Do not
- No doves, clouds, sun rays or glitter stock art. Real customer photos are the pictures. (Source: every competitor; it reads cheap.)
- No countdown timers, "only 2 left" or urgency language on memorial items. (Source: grieving buyers; the panel's buyer review.)
- Never say the card is the loved one's real words. It's "written from your memories". The buyer approves every word, and the sender's name is printed on the back. (Source: the Blueprint guardrails, 9 Dec 2026.)
- No price hidden behind "DM for price": every item shows a price or a starting price. (Source: Blueprint, "clear prices shown upfront".)
