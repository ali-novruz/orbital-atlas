/** Production server: static build (dist/) + live-data gateway (/api/*). */
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { handleApi } from './api';

const ROOT = path.resolve(process.cwd(), 'dist');
const PORT = Number(process.env.PORT ?? 5173);
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ico': 'image/x-icon',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.wasm': 'application/wasm',
  '.webp': 'image/webp',
  '.ktx2': 'image/ktx2',
};

createServer(async (req, res) => {
  if (await handleApi(req, res)) return;
  const url = new URL(req.url ?? '/', 'http://local');
  let file: string;
  try {
    file = path.join(ROOT, decodeURIComponent(url.pathname));
  } catch {
    res.statusCode = 400;
    return res.end('bad request');
  }
  const rel = path.relative(ROOT, file);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    res.statusCode = 403;
    return res.end();
  }
  try {
    if ((await stat(file)).isDirectory()) file = path.join(file, 'index.html');
    const body = await readFile(file);
    res.setHeader('Content-Type', TYPES[path.extname(file)] ?? 'application/octet-stream');
    if (url.pathname.startsWith('/assets/')) res.setHeader('Cache-Control', 'public, max-age=86400');
    res.end(body);
  } catch {
    res.statusCode = 404;
    res.end('not found');
  }
}).listen(PORT, () => console.log(`ORBITAL ATLAS → http://localhost:${PORT}`));
