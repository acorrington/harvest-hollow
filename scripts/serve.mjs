#!/usr/bin/env node
/**
 * serve.mjs — minimal static file server for local development.
 *
 * ES modules cannot be loaded from `file://` (the browser blocks them as a cross-origin
 * request), so a page like `index.html` needs a real HTTP origin. This is a 60-line
 * substitute for `npx vite` that adds nothing to the project: no dependencies, no config.
 *
 *   node scripts/serve.mjs            # http://localhost:8123/
 *   PORT=3000 node scripts/serve.mjs
 */

import { createServer } from 'node:http';
import { createReadStream, promises as fs } from 'node:fs';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const PORT = Number(process.env.PORT ?? process.argv[2] ?? 8123);

/** @type {Record<string, string>} */
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.md': 'text/markdown; charset=utf-8',
};

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
  let pathname = decodeURIComponent(url.pathname);

  // Resolve inside ROOT and reject anything that escapes it (`..` traversal, encoded slashes).
  const target = resolve(join(ROOT, pathname === '/' ? '/index.html' : pathname));
  if (target !== ROOT && !target.startsWith(ROOT + sep)) {
    res.writeHead(403).end('403 forbidden\n');
    return;
  }

  try {
    const info = await fs.stat(target);
    const file = info.isDirectory() ? join(target, 'index.html') : target;
    const data = await fs.stat(file);
    res.writeHead(200, {
      'content-type': TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream',
      'content-length': String(data.size),
      // Never cache: a stale module during development is worse than a reload.
      'cache-control': 'no-store',
    });
    const stream = createReadStream(file);
    stream.on('error', () => res.destroy());
    stream.pipe(res);
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end(`404 not found: ${pathname}\n`);
  }
});

// A dropped connection mid-stream (browser cancel, reload) must not crash the process.
server.on('clientError', (_error, socket) => socket.destroy());

server.listen(PORT, () => {
  console.log(`Harvest Hollow serving ${ROOT}`);
  console.log(`  open  http://localhost:${PORT}/`);
  console.log(`  tests node tests/verify-engine.mjs`);
});
