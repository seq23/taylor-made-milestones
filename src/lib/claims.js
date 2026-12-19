// Claim rules for Heavenly Hello wording (her words 18 Dec 2026: no real message from the dead, no channeling, no grief cure).
// These are the SAME patterns the site already pins in test/landing.test.mjs and the AI card prompt (src/lib/ai.js), gathered in one
// place. A hard stop, not a reading of meaning: a line that trips one is refused and Brittny is told which kind of claim it was.
// Returns null when the line is fine, else a plain-words reason.
const RULES = [
  [/!/, 'It has an exclamation mark. Heavenly Hello pages stay quiet.'],
  [/\p{Extended_Pictographic}/u, 'It has an emoji. Heavenly Hello pages stay quiet.'],
  [/real message from (heaven|them|him|her)\b/i, 'It says a card is a real message from the person who died. A card is a gift from the buyer, written from their memories.'],
  [/(speaking to you|medium|spirit contact|channel|psychic|visitation|from beyond|contacting you through|hear from them again|this is really me|they asked me to tell you)/i, 'It suggests the person who died is speaking or in contact. Never say that on these pages.'],
  [/\b(cures?|cured|heals? (your |the )?(grief|pain|loss)|(ends?|erases?|fixes?|takes? away|get over|gets? you over) (your |the )?(grief|pain|loss))/i, 'It promises to cure or end grief. A card is a keepsake, not a cure.']
];
export function claimProblem(text) {
  const t = String(text || '');
  for (const [re, why] of RULES) if (re.test(t)) return why;
  return null;
}
