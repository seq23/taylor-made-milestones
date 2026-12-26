// The walk's local copy gets stand-in card art (scripts/walk-pictures.mjs). These prove, through the real pages and the real picture
// route, that every picture a page asks for is there, and that a stand-in never hides one that is missing.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, req, text, disposeAll } from './helper.mjs';
import { seedWalkPictures } from '../scripts/walk-pictures.mjs';
import { previewKey, libraryLoaded } from '../src/lib/library.js';
import { RUNWARE_CATALOG } from '../src/lib/runware-catalog.js';

after(disposeAll);
const hh = (env, path) => req(env, 'GET', path, { origin: 'https://heavenlyhello.co' });
const mk = () => makeEnv({ CARDS_HOST: 'heavenlyhello.co', MAIN_HOST: 'taylormademilestones.com' });
const srcs = (html) => [...html.matchAll(/<img src="(\/card-designs\/img\/[^"]+)"/g)].map((m) => m[1].replaceAll('&amp;', '&'));
const picture = async (env, path) => {
  const res = await hh(env, path);
  const bytes = new Uint8Array(await res.arrayBuffer());
  const real = String.fromCharCode(...bytes.slice(1, 4)) === 'PNG' || String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP';
  return res.status === 200 && real;
};

test('every picture the gallery and each design page ask for is served, in English and Spanish, from the loaded library', async () => {
  const env = await mk();
  await seedWalkPictures(env);
  assert.equal(await libraryLoaded(env), true, 'the design rows are loaded, so the pages take the table path, not the outage fallback');
  for (const lang of ['', '?lang=es']) {
    const gallery = await hh(env, '/card-designs' + lang);
    const thumbs = srcs(await text(gallery));
    assert.equal(thumbs.length, RUNWARE_CATALOG.length);
    for (const p of thumbs) assert.ok(await picture(env, p), p);
  }
  for (const [cid] of RUNWARE_CATALOG) {
    for (const lang of ['', '?lang=es']) {
      const big = srcs(await text(await hh(env, `/card-designs/${cid}${lang}`)));
      assert.equal(big.length, 2, `${cid} shows its front and back`);
      for (const p of big) assert.ok(await picture(env, p), p);
    }
  }
});

test('a picture taken away is a 404 again: the stand-ins hide nothing', async () => {
  const env = await mk();
  await seedWalkPictures(env);
  const [cid] = RUNWARE_CATALOG[3];
  await env.R2.delete(previewKey(cid, 'front'));
  assert.equal((await hh(env, `/card-designs/img/${cid}/front?s=thumb`)).status, 404);
  assert.equal((await hh(env, `/card-designs/img/${cid}/front`)).status, 404);
  assert.ok(await picture(env, `/card-designs/img/${cid}/back`), 'only the one taken away is gone');
});

test('a design added to the catalog gets its stand-ins with no edit to the script', async () => {
  const env = await mk();
  const added = ['birthday-added-later-01', 'Added Later', 'birthday', 'floral', 'Happy Birthday', 'Feliz cumpleaños'];
  await seedWalkPictures(env, [...RUNWARE_CATALOG, added]);
  for (const side of ['front', 'back']) for (const q of ['', '?lang=es']) assert.ok(await picture(env, `/card-designs/img/${added[0]}/${side}${q}`), side + q);
});

test('an empty catalog stops the run instead of reporting stand-ins', async () => {
  const env = await mk();
  await assert.rejects(seedWalkPictures(env, []), /catalog is empty/);
});
