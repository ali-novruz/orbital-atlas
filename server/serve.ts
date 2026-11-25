/** Production server: static build (dist/) + live-data gateway (/api/*). */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFileSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { handleApi } from './api';
import { endCompressed, isCompressible } from './compress';

const ROOT = path.resolve(process.cwd(), 'dist');
const PORT = Number(process.env.PORT ?? 5173);
/** Loopback only by default (the gateway proxies the internet); HOST=0.0.0.0 serves the local network on purpose. */
const HOST = process.env.HOST || '127.0.0.1';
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

/** Content-hashed files Vite emitted (from its build manifest): safe to cache forever. Everything else revalidates. */
const IMMUTABLE = new Set<string>();
{
  type Entry = { file: string; css?: string[]; assets?: string[] };
  const manifest = JSON.parse(readFileSync(path.join(ROOT, '.vite', 'manifest.json'), 'utf8')) as Record<string, Entry>;
  for (const e of Object.values(manifest)) for (const f of [e.file, ...(e.css ?? []), ...(e.assets ?? [])]) IMMUTABLE.add(path.join(ROOT, f));
}

/** Static files are read once and kept with their validator; compressed variants are memoised per buffer. */
type Cached = { body: Buffer; etag: string; mtime: string };
const files = new Map<string, { key: string; p: Promise<Cached> }>();
async function load(file: string) {
  const st = await stat(file);
  const key = `${st.mtimeMs}|${st.size}`;
  const hit = files.get(file);
  if (hit && hit.key === key) return hit.p;
  // Weak validator: the same entity is served identity, gzip or brotli encoded.
  const p = readFile(file).then((body) => ({ body, etag: `W/"${st.size.toString(36)}-${Math.round(st.mtimeMs).toString(36)}"`, mtime: st.mtime.toUTCString() }));
  p.catch(() => files.delete(file));
  files.set(file, { key, p }); // a rebuilt file replaces its old entry
  return p;
}

/** If-None-Match: '*', or a comma list of (weak or strong) tags, compared weakly. */
function notModified(header: string | undefined, etag: string) {
  if (!header) return false;
  const bare = (t: string) => t.trim().replace(/^W\//, '');
  return header.split(',').some((t) => t.trim() === '*' || bare(t) === bare(etag));
}

async function serveStatic(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url ?? '/', 'http://local');
  let file = path.join(ROOT, decodeURIComponent(url.pathname));
  const rel = path.relative(ROOT, file);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    res.statusCode = 403;
    return res.end();
  }
  let f: Cached;
  try {
    if ((await stat(file)).isDirectory()) file = path.join(file, 'index.html');
    f = await load(file);
  } catch {
    res.statusCode = 404;
    return res.end('not found');
  }
  const type = TYPES[path.extname(file)] ?? 'application/octet-stream';
  res.setHeader('Content-Type', type);
  res.setHeader('ETag', f.etag);
  res.setHeader('Last-Modified', f.mtime);
  res.setHeader('Cache-Control', IMMUTABLE.has(file) ? 'public, max-age=31536000, immutable' : 'no-cache');
  if (isCompressible(type)) res.setHeader('Vary', 'Accept-Encoding'); // on 304s too
  if (notModified(req.headers['if-none-match'], f.etag)) {
    res.statusCode = 304;
    return res.end();
  }
  await endCompressed(req, res, type, f.body, 9);
}

createServer(async (req, res) => {
  try {
    if (await handleApi(req, res)) return;
    await serveStatic(req, res);
  } catch (err) {
    // Malformed URLs ('//a:b/', bad %-escapes) and unexpected failures fail this request, never the process.
    console.error(`[serve] ${req.method} ${req.url}: ${(err as Error).message}`);
    if (res.headersSent) return void res.destroy(err as Error);
    res.statusCode = err instanceof URIError || (err as NodeJS.ErrnoException).code === 'ERR_INVALID_URL' ? 400 : 500;
    res.end();
  }
}).listen(PORT, HOST, () => console.log(`ORBITAL ATLAS → http://${HOST.includes(':') ? `[${HOST}]` : HOST}:${PORT}${HOST === '127.0.0.1' ? ' (this computer only; HOST=0.0.0.0 to share on the network)' : ''}`));
