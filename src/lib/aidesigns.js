// "Make 8 designs" on the Designs screen (card-designer-panel.md, Admin generator): Brittny picks an occasion and a style, adds a few words if she
// likes, and presses the button. Eight card fronts are made by Runware on Sequoia's Runware account (her ruling 19 Dec 2026: "she can keep my key") (the RUNWARE_API_KEY secret, set from her
// Cloudflare login) with the same model that made the 100 library designs, and land on the Waiting tab: Keep it makes one live, Redo swaps one for a
// fresh try. Her press is the only thing that ever spends: nothing here runs on a schedule, nothing retries on its own, and a daily ceiling stops a
// stuck button from spending twice (rate_limits). Tests stub the network; no agent ever presses it.
import { hit } from './db.js';
import { checkArt, fitToCard, addDesign } from './designs.js';

export const AI_MODEL = 'bytedance:seedream@5.5'; // the library's model (Work designs/ai/make.mjs), 2048 x 2816 = the card shape within 0.3%
export const AI_W = 2048, AI_H = 2816, PER_PRESS = 8, PER_DAY = 40;
export const COST_EACH = 0.08; // the studio's measured average, 121 images (designs/ai/costs.jsonl): about 8 cents each
export const pressCost = (n = PER_PRESS) => `about ${Math.round(n * COST_EACH * 100)} cents`;
const ENDPOINT = 'https://api.runware.ai/v1';

const STYLE_WORDS = {
  signature: 'bold, saturated, jewel-toned watercolour florals with gold accents',
  elevated: 'quiet, elegant, cream paper with fine line botanicals and soft gold',
  soft: 'soft pastel watercolour, airy and gentle, lots of light',
  faith: 'peaceful sky and light rays, doves, soft gold, reverent and hopeful',
};

// The prompt: a card front with a soft clear oval for a photo, no words (the words are printed by us, in the customer's language).
export function promptFor({ occasionName, style, words }) {
  const extra = String(words || '').replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, 200);
  return `Portrait greeting card front for ${occasionName}, a keepsake card from a loved one in heaven. ${STYLE_WORDS[style] || STYLE_WORDS.soft}. ` +
    `A soft, clear oval space in the upper middle for a family photo, framed by the artwork. ${extra ? extra + '. ' : ''}` +
    'No text, no letters, no words, no numbers, no logos, no people\u2019s faces. Print quality, full bleed, rich detail at the edges.';
}

// The prompt asks for a clear oval in the upper middle, so a new AI design starts with that photo spot marked; she can move it in Print setup.
export const AI_SETUP = JSON.stringify({ photo: { x: 30, y: 24, w: 75, h: 92 }, shape: 'oval' });
export const REDO_PER_DAY = 16;

export class AiNotConnected extends Error {}
export class AiLimit extends Error {}

// -> { made: [ids], failed: n } ; throws AiNotConnected (no key), AiLimit (daily ceiling), or Error (Runware refused, in plain words).
// n = 1 is a Redo: it has its own small daily ceiling, so redos never use up her presses (and a stuck Redo cannot spend more than REDO_PER_DAY).
export async function makeDesigns(env, { occasion, occasionName, style, words = '', n = PER_PRESS, name = '' }) {
  const key = env.RUNWARE_API_KEY;
  if (!key) throw new AiNotConnected('Runware is not connected yet.');
  const day = new Date().toISOString().slice(0, 10);
  const redo = n === 1;
  const lim = await hit(env, (redo ? 'ai-redo:' : 'ai-designs:') + day, redo ? REDO_PER_DAY : Math.floor(PER_DAY / PER_PRESS), 86400);
  if (!lim.allowed) throw new AiLimit(redo ? `That is ${REDO_PER_DAY} redos today already. Try again tomorrow.` : `That is ${PER_DAY} designs today already. Try again tomorrow.`);
  const prompt = promptFor({ occasionName, style, words });
  const tasks = Array.from({ length: n }, () => ({ taskType: 'imageInference', taskUUID: crypto.randomUUID(), model: AI_MODEL, positivePrompt: prompt, width: AI_W, height: AI_H, outputType: 'URL', outputFormat: 'PNG', numberResults: 1 }));
  let j;
  try {
    const r = await (env.RUNWARE_FETCH || fetch)(ENDPOINT, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` }, body: JSON.stringify(tasks), signal: AbortSignal.timeout(240000) });
    j = await r.json().catch(() => ({}));
    if (j.errors?.length) throw new Error(j.errors.map((e) => e.message || e.code).join('; ').replace(key, '***').slice(0, 200));
    if (!r.ok) throw new Error(`Runware answered ${r.status}.`);
  } catch (e) { throw new Error(/timed? ?out|abort/i.test(String(e?.message)) ? 'Runware took too long. Nothing was saved; press it again in a minute.' : `Runware said: ${e.message}`); }
  const urls = (j.data || []).map((d) => d.imageURL).filter((u) => typeof u === 'string' && /^https:\/\//.test(u));
  const made = []; let failed = 0;
  for (const [i, u] of urls.entries()) {
    try {
      const res = await (env.RUNWARE_FETCH || fetch)(u, { signal: AbortSignal.timeout(60000) });
      const buf = await res.arrayBuffer();
      const fitted = await fitToCard(env, buf, 'image/png');
      const art = fitted || (() => { const c = checkArt(buf, 'The AI picture'); return c.error ? null : { ...c, buf }; })();
      if (!art) { failed++; continue; }
      const { id } = await addDesign(env, { name: `${name || occasionName} AI ${i + 1}`, style, occasions: [occasion], front: art, back: null, source: 'ai', printJson: AI_SETUP });
      made.push(id);
    } catch { failed++; }
  }
  failed += n - urls.length;
  return { made, failed };
}
