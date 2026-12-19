#!/usr/bin/env node
// Load product photos into the shop through the real admin form (the same path Brittany uses at
// /admin/products): for each <photos dir>/<slug>.jpg|png|webp it opens that product's edit form, keeps every
// other field exactly as it is, and re-saves it with the new photo. Re-running replaces the photo.
//
//   node scripts/load-photos.mjs                       # local dev server, http://localhost:8799
//   node scripts/load-photos.mjs --only custom-outfits --dry-run
//   node scripts/load-photos.mjs --base https://<shop host> --prod   # production: needs --prod AND TMM_OWNER_PASSWORD
//
// Owner password: local runs read OWNER_PASSWORD from .dev.vars.local-owner (gitignored, never printed);
// production runs read ONLY the TMM_OWNER_PASSWORD environment variable. Photos live outside the repo on purpose
// (default ../photos next to this site folder); photos/needs-brittany-ok/ is never read.
import { readFile, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : d; };

const base = opt('--base', 'http://localhost:8799').replace(/\/+$/, '');
const dir = path.resolve(opt('--dir', path.join(here, '..', '..', 'photos')));
const only = opt('--only', null);
const dry = flag('--dry-run');
const host = new URL(base).hostname;
const local = ['localhost', '127.0.0.1', '[::1]'].includes(host) || host.endsWith('.localhost');
const MIME = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };

const die = (m) => { console.error('load-photos: ' + m); process.exit(1); };
if (!local && !flag('--prod')) die(`${host} is not a local host. Production needs the explicit --prod flag.`);
if (local && flag('--prod')) die('--prod is for a non-local --base.');

async function ownerPassword() {
  if (!local) return process.env.TMM_OWNER_PASSWORD || die('production needs TMM_OWNER_PASSWORD in the environment.');
  const f = path.join(here, '..', '.dev.vars.local-owner');
  if (!existsSync(f)) die('no .dev.vars.local-owner: set a local owner password on /admin/setup first and save it there as OWNER_PASSWORD=...');
  const m = (await readFile(f, 'utf8')).match(/^OWNER_PASSWORD=(.+)$/m);
  return m ? m[1].trim() : die('.dev.vars.local-owner has no OWNER_PASSWORD= line.');
}

const decode = (s) => s.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const attr = (tag, name) => { const m = tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i')); return m ? decode(m[1] ?? m[2]) : null; };
const hasFlag = (tag, name) => new RegExp(`\\s${name}(?=[\\s>=/])`, 'i').test(tag);

let cookie = '';
async function req(p, init = {}) {
  const res = await fetch(base + p, { redirect: 'manual', ...init, headers: { ...(init.headers || {}), ...(cookie ? { cookie } : {}) } });
  const sc = res.headers.get('set-cookie');
  if (sc) cookie = sc.split(/,(?=\s*[^;,]+=)/).map((c) => c.split(';')[0].trim()).join('; ');
  return res;
}

async function login(pass) {
  const res = await req('/admin/login', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ pass }) });
  if (res.status !== 303 || !cookie) die(`sign-in refused (HTTP ${res.status}); nothing was changed.`);
}

// The admin form's fields, exactly as the browser would send them (file inputs left out).
function formFields(page, action) {
  const fm = page.match(new RegExp(`<form[^>]*action="${action.replace(/[/.]/g, '\\$&')}"[^>]*>([\\s\\S]*?)</form>`));
  if (!fm) return null;
  const body = fm[1], out = [];
  for (const tag of body.match(/<input\b[^>]*>/gi) || []) {
    const name = attr(tag, 'name'), type = (attr(tag, 'type') || 'text').toLowerCase();
    if (!name || ['file', 'submit', 'button', 'image'].includes(type)) continue;
    if (type === 'checkbox' || type === 'radio') { if (hasFlag(tag, 'checked')) out.push([name, attr(tag, 'value') ?? 'on']); continue; }
    out.push([name, attr(tag, 'value') ?? '']);
  }
  for (const m of body.matchAll(/<textarea\b([^>]*)>([\s\S]*?)<\/textarea>/gi)) { const n = attr(m[1], 'name'); if (n) out.push([n, decode(m[2])]); }
  for (const m of body.matchAll(/<select\b([^>]*)>([\s\S]*?)<\/select>/gi)) {
    const n = attr(m[1], 'name'); if (!n) continue;
    const opts = [...m[2].matchAll(/<option\b([^>]*)>([\s\S]*?)<\/option>/gi)];
    const pick = opts.find((o) => hasFlag(o[1], 'selected')) || opts[0];
    if (pick) out.push([n, attr(pick[1], 'value') ?? decode(pick[2].trim())]);
  }
  return out.sort((a, b) => (a[0] + '\0' + a[1]).localeCompare(b[0] + '\0' + b[1]));
}

async function main() {
  if (!existsSync(dir)) die(`photos folder not found: ${dir}`);
  const files = (await readdir(dir)).filter((f) => MIME[path.extname(f).toLowerCase()]).sort();
  const jobs = files.map((f) => ({ file: f, slug: path.basename(f, path.extname(f)) })).filter((j) => !only || j.slug === only);
  if (!jobs.length) die('no photos to load (none matched).');
  await login(await ownerPassword());

  // product name -> admin id (the admin list shows names and ids, the public page shows slug and name)
  const list = await (await req('/admin/products')).text();
  const byName = new Map();
  for (const m of list.matchAll(/<b>([^<]+)<\/b>(?:(?!<b>)[\s\S])*?href="\/admin\/products\/(\d+)"/g)) if (!byName.has(decode(m[1]))) byName.set(decode(m[1]), m[2]);

  let done = 0, failed = 0;
  for (const { file, slug } of jobs) {
    try {
      const pub = await fetch(`${base}/shop/${slug}`);
      if (pub.status !== 200) throw new Error(`no public product page /shop/${slug} (HTTP ${pub.status})`);
      const name = decode(((await pub.text()).match(/<h1[^>]*>([^<]+)<\/h1>/) || [])[1] || '');
      const id = byName.get(name);
      if (!id) throw new Error(`product "${name}" not found in the admin list`);
      const action = `/admin/products/${id}`;
      const before = formFields(await (await req(action)).text(), action);
      if (!before || !before.length) throw new Error('could not read the edit form');
      const buf = await readFile(path.join(dir, file));
      if (buf.length > 5 * 1024 * 1024) throw new Error('over the 5 MB the form accepts');
      if (dry) { console.log(`DRY  ${slug} -> product ${id} (${before.length} fields kept, ${(buf.length / 1024) | 0} KB photo)`); continue; }
      const fd = new FormData();
      for (const [k, v] of before) fd.append(k, v);
      fd.append('photo', new Blob([buf], { type: MIME[path.extname(file).toLowerCase()] }), file);
      const res = await req(action, { method: 'POST', body: fd });
      const loc = res.headers.get('location') || '';
      if (res.status !== 303 || !loc.includes('saved=1')) throw new Error(`save refused (HTTP ${res.status} ${loc})`);
      const after = formFields(await (await req(action)).text(), action);
      if (JSON.stringify(after) !== JSON.stringify(before)) throw new Error('other fields changed after the save; check this product in /admin/products');
      const img = await fetch(`${base}/img/product/${slug}`);
      if (img.status !== 200 || !(img.headers.get('content-type') || '').startsWith('image/')) throw new Error(`photo not served (HTTP ${img.status})`);
      console.log(`OK   ${slug} -> product ${id}`);
      done++;
    } catch (e) { console.error(`FAIL ${slug}: ${e.message}`); failed++; }
  }
  console.log(`${dry ? 'dry run: ' : ''}${done} loaded, ${failed} failed, ${jobs.length} photos found in ${dir}`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => die(e.message));
