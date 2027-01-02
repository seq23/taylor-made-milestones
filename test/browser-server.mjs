// Real-browser tests: the real Worker (src/index.js handle) behind a tiny local http server, with public/ served as static
// files, so Chromium (Playwright) opens the real pages. Chromium is installed by the CI step "npx playwright-core install chromium".
import { fileURLToPath } from 'node:url';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { handle } from '../src/index.js';

const PUBLIC = fileURLToPath(new URL('../public/', import.meta.url));
const MIME = { '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webp': 'image/webp' };

export async function serve(env) {
  const server = http.createServer(async (rq, rs) => {
    try {
      const url = new URL(rq.url, 'http://localhost');
      const file = normalize(join(PUBLIC, url.pathname));
      if (file.startsWith(PUBLIC) && extname(file) && !url.pathname.startsWith('/_q/')) {
        try { const b = await readFile(file); rs.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream' }); return rs.end(b); } catch { /* not a static file: fall through to the Worker */ }
      }
      const chunks = []; for await (const c of rq) chunks.push(c);
      const body = ['GET', 'HEAD'].includes(rq.method) ? undefined : Buffer.concat(chunks);
      const origin = `http://${rq.headers.host}`;
      const res = await handle(new Request(origin + rq.url, { method: rq.method, headers: rq.headers, body, redirect: 'manual' }), env, {});
      const h = {}; res.headers.forEach((v, k) => { if (k !== 'set-cookie') h[k] = v; });
      const sc = res.headers.getSetCookie?.() || []; if (sc.length) h['set-cookie'] = sc;
      rs.writeHead(res.status, h); rs.end(Buffer.from(await res.arrayBuffer()));
    } catch (e) { rs.writeHead(500); rs.end(String(e?.stack || e)); }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((r) => { server.closeAllConnections?.(); server.close(r); }) };
}
