#!/usr/bin/env node
// Generate one clean product photo per catalog item on Brittany's own Cloudflare Workers AI (free tier, FLUX.1 schnell).
// Each prompt = one house style + a plain description of the product that matches the catalog name and blurb.
//
//   node scripts/gen-photos.mjs                  # every item; skips files that already exist
//   node scripts/gen-photos.mjs --only senior-banner --force   # redo one
//   node scripts/gen-photos.mjs --dry-run        # print the prompts, call nothing
//
// Images go OUTSIDE the repo (default ../photos/ai next to this site folder), as <slug>.jpg. A failed item is logged and
// left without a file (the shop then shows its plain tile), never a placeholder or a broken image.
// Auth: reads Brittany's wrangler OAuth token from ../.cf-brittany in-process (never printed, never sent anywhere but
// api.cloudflare.com). If it is about to expire, `wrangler whoami` (via $CFB, the Brittany-only wrapper) refreshes it.
import { writeFile, mkdir } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { items } from '../seed/catalog.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : d; };
const OUT = path.resolve(opt('--dir', path.join(here, '..', '..', 'photos', 'ai')));
const ACCOUNT = '70738faabb184506f59abd3213d2f691';
const MODEL = '@cf/black-forest-labs/flux-1-schnell'; // the only text-to-image model on the account without a per-image price
const CONF = path.join(here, '..', '..', '.cf-brittany', 'Library', 'Preferences', '.wrangler', 'config', 'default.toml');
const only = opt('--only', null), force = flag('--force'), dry = flag('--dry-run');
const die = (m) => { console.error('gen-photos: ' + m); process.exit(1); };

// The house look, the same for all fifty.
const STYLE = 'Professional e-commerce product photograph, square composition, soft natural window light, plain warm cream seamless backdrop on a light oak wood surface, the product centered and filling about 70 percent of the frame, sharp focus, gentle shadow, clean and minimal, realistic, high resolution catalog photo. No people, no faces, no hands, no logos, no brand names, no watermark, no extra props.';

// What each product looks like, written from its catalog name and blurb. Count words matter: a single item stays single.
// Printed art is always generic (flowers, doves, a blank photo oval) and any words are generic placeholders only.
const SUBJECT = {
  'memorial-folding-table': 'a white folding table standing with a printed memorial tablecloth cover that hangs down the front, the cover shows a dove and soft white lilies and the words "In Loving Memory"',
  'memory-table-bundle': 'a close view of a small set of exactly three items together: a small folding table with a plain printed floral cover with no words, a 20 oz stainless steel tumbler with a plain floral print standing on the floor beside it, and a square resin coaster on a small stand',
  'memorial-bundle': 'a keepsake gift set of exactly four items arranged together: a folded soft flannel throw blanket with a floral print, a 20 oz tumbler, a small folding table with a printed cover, and a resin coaster on a stand, all in matching soft blue and white floral design',
  'memorial-blanket': 'a soft flannel throw blanket, folded neatly in a stack, printed with soft white lilies and doves and the words "In Loving Memory"',
  'memorial-garden-flag': 'a garden flag hanging on a small wooden stand, printed with a dove, white lilies and a blank oval photo frame in the middle',
  'gravesite-slate': 'a flat rectangular natural black slate keepsake plaque lying flat, with a simple engraved floral border and the words "Forever Loved"',
  'rock-slate': 'a rough-edged natural gray slate rock keepsake, upright on a small wooden stand, with an oval photo area and the words "In Loving Memory"',
  'calendar-slate': 'a rectangular black slate keepsake styled like a calendar page, standing upright, with the word "December" in large letters at the top and a simple grid of small date numbers below',
  'memorial-calendar-magnet': 'a thin flexible rectangular magnetic calendar for 2027, stuck on a white refrigerator door, with a blank oval area at the top and a simple grid of dates below, filling the frame',
  'memorial-buttons': 'a small group of five round pinback photo buttons lying together, each printed with a soft floral design and a blank oval in the middle',
  'photo-button': 'exactly one single round pinback button, about 2 inches wide, printed with a soft floral design and a blank oval photo area in the middle',
  'butterfly-pin': 'exactly two small butterfly-shaped pins lying side by side, each with a tiny round photo area in the center of the wings',
  'memorial-bench': 'a miniature wooden park bench keepsake with a slatted seat and slatted backrest, a small plain blank brass plaque with no writing on the backrest, sitting on a tabletop, with a tiny vase of white flowers beside it',
  'memorial-purse': 'a clear acrylic purse with a chain strap, printed with a soft floral design and a blank oval photo area',
  'heavenly-times-vase': 'a tall tapered glass vase about 8 by 10 inches, printed on the front with a blank oval photo frame and the words "In Loving Memory", holding a few white flowers',
  'memorial-tumbler': 'a single 20 ounce stainless steel tumbler with a lid and straw, printed with a blank oval photo area and the words "In Loving Memory" with soft flowers',
  'memorial-ribbons': 'a small bundle of satin memorial ribbons and one sash laid out together, white and soft blue, printed with the words "In Loving Memory"',
  'memorial-license-plate': 'a single decorative keepsake license plate with a blank oval photo area and the words "In Loving Memory" and a small dove, standing upright',
  'memorial-pillow': 'a single square throw pillow printed with a blank oval photo area surrounded by soft flowers, on a cream surface',
  'memorial-easel-print': 'a framed photo print standing on a small tabletop wooden easel, showing a soft watercolor landscape of a sunrise sky and flowers, with the words "Forever in Our Hearts"',
  'memorial-keepsake-set': 'a gift set of memorial keepsakes laid out together: a small picture frame holding a soft watercolor flower print, a round button printed with flowers, a heart-shaped ornament and a small plain candle, all in soft white and blue, with no photographs of people',
  'funeral-programs': 'a neat stack of folded printed funeral programs, the top one shows a white dove and lilies and only the words "In Loving Memory" and no other text',
  'couples-christmas-shirts': 'exactly two identical red Christmas t-shirts, both bright red, folded neatly side by side with one slightly overlapping the other, each printed with a small simple white snowflake',
  'faith-tees': 'a folded white t-shirt on top of a folded gray hooded sweatshirt, the shirt printed with a simple cross and the words "Faith Over Fear"',
  'thanksgiving-family-shirts': 'a neat stack of four matching orange and cream t-shirts, folded, the top one printed with a simple autumn leaf and the word "Grateful"',
  'tribute-tee-hoodie': 'a single black t-shirt folded on top of a black hooded sweatshirt, the shirt printed with a blank oval photo area and the words "Forever Loved"',
  'funeral-bulk-tees': 'a tall neat stack of eight matching white t-shirts folded, the top one printed with a dove and the words "In Loving Memory"',
  'kids-tees-sweatshirts': 'a small youth-size t-shirt folded on top of a small youth sweatshirt, bright colors, printed with a simple star design',
  'custom-outfits': 'a coordinated custom outfit laid flat: a matching jacket and trousers set in solid soft pink, neatly arranged, plain fabric, no logos',
  'party-wristbands': 'a small colorful stack of plain party wristbands in assorted bright colors with no printing or letters, loosely coiled together',
  'armbands': 'three plain stretchy fabric armbands in solid royal blue and gold lying together, no writing and no other objects',
  'senior-banner': 'a vinyl graduation banner hanging on a plain light wall, with the words "Class of 2027" and "Senior Bucket List" as the only words, below them two columns of small empty checkbox squares each with a blank line beside it, in navy and gold',
  'senior-posters': 'four unframed graduation posters in four different sizes, small to large, standing in a row leaning against a wall like steps, each printed with a navy and gold graduation cap and only the words "Class of 2027"',
  'party-decor': 'a party decor set laid out together: a pennant string banner of plain blush pink and gold triangles with no letters, a small standing sign reading "Celebrate", and a table runner, in gold and blush pink',
  'wedding-vase': 'a single elegant clear glass wedding vase, printed on the front with the words "Mr and Mrs" and a date "06.12.27" in gold script, holding white roses',
  'custom-tv-tray': 'a single folding TV tray table on metal legs with a printed tabletop of colorful abstract pattern in teal and orange',
  'christmas-wrapping-paper': 'a roll of Christmas wrapping paper partly unrolled, printed with a repeating red and green pattern of snowflakes and holly, with one small wrapped gift beside it',
  'team-colors-doormat': 'a single rectangular coir doormat printed in forest green and gold stripes with the word "Welcome" in the middle, lying flat on the floor',
  'team-colors-bundle': 'a set of exactly three items together in matching forest green and gold stripes: a doormat lying on the floor, a flat rectangular fridge magnet leaning against it, and a garden flag on a pole stand behind, each with the word "Welcome"',
  'fridge-schedule-magnet': 'one single rectangular refrigerator magnet printed like a weekly schedule with seven day columns and empty lines, stuck on a white refrigerator door, filling the frame',
  'team-colors-table-bundle': 'a set of exactly two items: a small folding table with a printed cover and a 20 oz tumbler, both in matching forest green and gold stripes',
  'church-savings-bucket': 'a single plastic fundraiser savings bucket with a slot lid and a handle, in plain white and royal blue, with a small simple cross and the two words "Building Fund" only, centered in the frame',
  'photo-calendar-2027': 'a close-up of a wall calendar for 2027 hanging by a spiral binding on a plain wall, with a large blank photo area at the top and a simple month grid below, filling the frame',
  'custom-tumbler-20oz': 'a single 20 ounce stainless steel tumbler with a lid and straw, in teal with a simple swirly floral design',
  'photo-handbags': 'a single tote-style handbag standing upright with two handles, printed with a blank oval photo area and soft flowers',
  'photo-jewelry': 'a single silver necklace with a small oval pendant that holds a tiny photo area, lying on a cream surface',
  'photo-lighters': 'a single plain pocket lighter, closed, no flame, with a small oval photo area printed on the side',
  'photo-keychains': 'a single rectangular acrylic keychain with a metal ring and a small oval photo area in the center',
  'photo-magnets': 'a group of six small square photo magnets arranged in a loose cluster, each printed with a simple pastel flower photo, only flowers, no people',
  'congrats-baby-card': 'a single folded greeting card standing up, with a soft pastel yellow and mint design and the word "Congratulations", a small cloud and stars, beside a baby blue envelope'
};

const missing = items.filter((i) => !SUBJECT[i.slug]).map((i) => i.slug);
if (missing.length) die(`no description for: ${missing.join(', ')}`);
const promptFor = (it) => `${SUBJECT[it.slug]}. ${STYLE}`;
const jobs = items.filter((i) => !only || i.slug === only);
if (!jobs.length) die('no item matched --only.');
if (dry) { for (const it of jobs) console.log(`${it.slug}: ${promptFor(it)}\n`); process.exit(0); }

function readToken() {
  if (!existsSync(CONF)) die(`no wrangler config at ${CONF}`);
  const t = readFileSync(CONF, 'utf8');
  const tok = (t.match(/^oauth_token\s*=\s*"([^"]+)"/m) || [])[1];
  const exp = Date.parse((t.match(/^expiration_time\s*=\s*"([^"]+)"/m) || [])[1] || '');
  return { tok, exp };
}
function token() {
  let { tok, exp } = readToken();
  if (!tok) die('no OAuth token in the wrangler config (sign in as Brittany first).');
  if (!(exp > Date.now() + 120000)) {
    const cfb = process.env.CFB || die('the token is expired or about to expire; set CFB to the Brittany-only wrangler wrapper so it can refresh.');
    execFileSync(cfb, ['whoami'], { stdio: 'ignore' });
    ({ tok, exp } = readToken());
    if (!(exp > Date.now() + 60000)) die('the token could not be refreshed; stopping.');
  }
  return tok;
}

class Stop extends Error {}
async function generate(prompt) {
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/ai/run/${MODEL}`, {
    method: 'POST', headers: { authorization: `Bearer ${token()}`, 'content-type': 'application/json' }, body: JSON.stringify({ prompt, steps: 8 })
  });
  const j = await res.json().catch(() => ({}));
  const code = (j.errors || []).map((e) => `${e.code}: ${e.message}`).join('; ');
  if (res.status === 429 || /4006|neurons|daily|allowance|limit/i.test(code)) throw new Stop(`the free daily allowance looks used up (${res.status} ${code})`);
  if (res.status === 401 || res.status === 403) throw new Stop(`not allowed (${res.status} ${code})`);
  const b64 = j.result && j.result.image;
  if (!res.ok || !b64) throw new Error(`HTTP ${res.status} ${code}`);
  const buf = Buffer.from(b64, 'base64');
  const isJpg = buf[0] === 0xff && buf[1] === 0xd8, isPng = buf[0] === 0x89 && buf[1] === 0x50;
  if (buf.length < 20000 || !(isJpg || isPng)) throw new Error('the model returned something that is not a real image');
  return { buf, ext: isPng ? 'png' : 'jpg' };
}

await mkdir(OUT, { recursive: true });
let done = 0, skipped = 0; const failed = [];
for (const it of jobs) {
  const file = path.join(OUT, `${it.slug}.jpg`);
  if (existsSync(file) && !force) { skipped++; continue; }
  let ok = false, lastErr = '';
  for (let attempt = 1; attempt <= 2 && !ok; attempt++) {
    try {
      const { buf, ext } = await generate(promptFor(it));
      if (ext !== 'jpg') throw new Error('not a JPEG');
      await writeFile(file, buf); ok = true; done++; console.log(`OK   ${it.slug} (${(buf.length / 1024) | 0} KB)`);
    } catch (e) {
      if (e instanceof Stop) { console.error(`STOP ${it.slug}: ${e.message}. ${done} made this run, ${jobs.length - done - skipped} not yet made.`); process.exit(2); }
      lastErr = e.message; if (attempt === 1) console.error(`retry ${it.slug}: ${lastErr}`);
    }
  }
  if (!ok) { failed.push(it.slug); console.error(`FAIL ${it.slug}: ${lastErr}`); }
}
console.log(`${done} made, ${skipped} already there, ${failed.length} failed${failed.length ? ': ' + failed.join(', ') : ''}. Folder: ${OUT}`);
process.exit(failed.length ? 1 : 0);
