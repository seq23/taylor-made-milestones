// Runs the 10 sample orders through the real prompt. Needs ANTHROPIC_API_KEY (Brittany's own key, in your shell). Prints each draft for a human to read.
import { readFileSync } from 'node:fs';
import { generateDraft } from '../src/lib/ai.js';
if (!process.env.ANTHROPIC_API_KEY) { console.log('No ANTHROPIC_API_KEY set: nothing was sent anywhere. Set it for one run to read real drafts.'); process.exit(0); }
const orders = JSON.parse(readFileSync(new URL('../seed/eval-orders.json', import.meta.url)));
for (const o of orders) {
  const card = { ...o, memories: o.memories };
  try {
    const { turns } = await generateDraft(process.env, card, o.occasion, 0);
    console.log(`\n## ${o.name}\n` + turns.map((t) => `  [${t.voice}] ${t.text}`).join('\n'));
  } catch (e) { console.log(`\n## ${o.name}\n  FAILED: ${e.message}`); }
}
