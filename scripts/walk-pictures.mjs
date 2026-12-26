// For the walk's local copy only (.github/workflows/journeys.yml). A fresh local copy has no card art in R2, so every card picture
// answers 404. This puts one small stand-in under every art key of every design in the catalog (the same keys the real import,
// scripts/import-runware-designs.mjs, writes) and loads the design rows the way production has them. It reads the catalog, so a
// design added there gets its stand-ins with no edit here. LOCAL ONLY: remote bindings are off; it never reaches Cloudflare.
import { getPlatformProxy } from 'wrangler';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { RUNWARE_CATALOG } from '../src/lib/runware-catalog.js';
import { artKeys, loadLibrary } from '../src/lib/library.js';

export const STAND_IN = new URL('../seed/walk-card.png', import.meta.url);

export async function seedWalkPictures(env, catalog = RUNWARE_CATALOG) {
  if (!catalog.length) throw new Error('walk pictures: the catalog is empty, nothing to stand in for');
  const bytes = readFileSync(STAND_IN);
  const keys = RUNWARE_CATALOG.flatMap(([cid]) => Object.values(artKeys(cid)));
  for (const key of keys) await env.R2.put(key, bytes, { httpMetadata: { contentType: 'image/png' } });
  await loadLibrary(env, catalog);
  return keys.length;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const proxy = await getPlatformProxy({ configPath: fileURLToPath(new URL('../wrangler.toml', import.meta.url)), remoteBindings: false });
  try {
    const n = await seedWalkPictures(proxy.env);
    await proxy.env.R2.delete((await import("../src/lib/library.js")).previewKey(RUNWARE_CATALOG[10][0], "front")); console.log("removed on purpose: " + RUNWARE_CATALOG[10][0]);
    console.log(`walk pictures: ${n} local stand-ins for ${RUNWARE_CATALOG.length} designs`);
  } finally { await proxy.dispose(); }
}
