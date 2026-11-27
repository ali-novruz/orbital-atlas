/** Production server: safe disk-streamed static build (dist/) + hardened live-data gateway (/api/*). */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { accessSync, constants as fsConstants, createReadStream, mkdirSync, readFileSync, realpathSync } from 'node:fs';
import { readFile, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { constants, createBrotliCompress, createGzip } from 'node:zlib';
import { handleApi } from './api';
import { endCompressed, isCompressible, pickEncoding } from './compress';
import { applySecurityHeaders } from './security';

// The feed cache, ERA5 normals and the ERA5 quota state live here; a read-only cache would silently refetch upstream
// on every restart (and lose the quota state), so refuse to start instead.
{
  const cacheDir = path.resolve(process.cwd(), process.env.ATLAS_CACHE_DIR ?? '.cache');
  try {
    mkdirSync(path.join(cacheDir, 'era5'), { recursive: true });
    accessSync(cacheDir, fsConstants.W_OK);
    accessSync(path.join(cacheDir, 'era5'), fsConstants.W_OK);
  } catch (err) {
    const uid = typeof process.getuid === 'function' ? process.getuid() : '?';
    throw new Error(`cache directory ${cacheDir} is not writable by uid ${uid} (${(err as Error).message}); on the VPS run: chown -R 1000:1000 .cache`);
  }
}

const ROOT = path.resolve(process.cwd(), 'dist');
const REAL_ROOT = realpathSync(ROOT);
const PORT = Number(process.env.PORT || 5173);
/** Loopback only by default (the gateway proxies the internet); HOST=0.0.0.0 serves the local network on purpose. */
const HOST = process.env.HOST || '127.0.0.1';
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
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
  '.bin': 'application/octet-stream',
  '.rle': 'application/octet-stream',
};

/** Content-hashed files Vite emitted (from its build manifest): safe to cache forever. Everything else revalidates. */
const IMMUTABLE = new Set<string>();
{
  type Entry = { file: string; css?: string[]; assets?: string[] };
  const manifest = JSON.parse(readFileSync(path.join(REAL_ROOT, '.vite', 'manifest.json'), 'utf8')) as Record<string, Entry>;
  for (const e of Object.values(manifest)) for (const f of [e.file, ...(e.css ?? []), ...(e.assets ?? [])]) IMMUTABLE.add(path.join(REAL_ROOT, f));
}

/**
 * Small bounded LRU cache ONLY for tiny compressible text assets (<= 256 KB, <= 8 MB total) so index.html / small JS /
 * CSS avoid re-reading and re-compressing on every hit. Large assets (8K maps, GLBs, DEM binaries, big JSONs) are
 * ALWAYS streamed straight from disk and never held in RAM.
 */
const MAX_SMALL_FILE = 256 * 1024;
const MAX_SMALL_CACHE_BYTES = 8 * 1024 * 1024;
interface SmallEntry {
  key: string;
  body: Buffer;
}
const smallCache = new Map<string, SmallEntry>();
const smallInflight = new Map<string, Promise<Buffer>>();
let smallCacheBytes = 0;

async function readSmallCached(file: string, key: string): Promise<Buffer> {
  const hit = smallCache.get(file);
  if (hit && hit.key === key) {
    smallCache.delete(file);
    smallCache.set(file, hit);
    return hit.body;
  }
  const inflightKey = `${file}|${key}`;
  let p = smallInflight.get(inflightKey);
  if (!p) {
    p = readFile(file)
      .then((body) => {
        if (body.length <= MAX_SMALL_FILE) {
          const prev = smallCache.get(file);
          if (prev) {
            smallCache.delete(file);
            smallCacheBytes -= prev.body.length;
          }
          smallCache.set(file, { key, body });
          smallCacheBytes += body.length;
          while (smallCacheBytes > MAX_SMALL_CACHE_BYTES) {
            const oldest = smallCache.entries().next().value;
            if (!oldest) break;
            smallCache.delete(oldest[0]);
            smallCacheBytes -= oldest[1].body.length;
          }
        }
        return body;
      })
      .finally(() => smallInflight.delete(inflightKey));
    smallInflight.set(inflightKey, p);
  }
  return p;
}

/** If-None-Match: '*', or a comma list of (weak or strong) tags, compared weakly. */
function notModified(header: string | undefined, etag: string) {
  if (!header) return false;
  const bare = (t: string) => t.trim().replace(/^W\//, '');
  return header.split(',').some((t) => t.trim() === '*' || bare(t) === bare(etag));
}

function insideRoot(target: string): boolean {
  const rel = path.relative(REAL_ROOT, target);
  return rel === '' || (rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel));
}

function hasHiddenSegment(relPath: string): boolean {
  return relPath.split(/[\\/]+/).some((seg) => seg.startsWith('.'));
}

async function serveStatic(req: IncomingMessage, res: ServerResponse) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    applySecurityHeaders(res, 'static');
    res.setHeader('Allow', 'GET, HEAD');
    res.statusCode = 405;
    return res.end('method not allowed');
  }

  const url = new URL(req.url ?? '/', 'http://local');
  const decoded = decodeURIComponent(url.pathname);
  if (decoded.includes('\0')) {
    applySecurityHeaders(res, 'static');
    res.statusCode = 400;
    return res.end('bad request');
  }

  let candidate = path.join(REAL_ROOT, decoded);
  if (!insideRoot(candidate)) {
    applySecurityHeaders(res, 'static');
    res.statusCode = 403;
    return res.end();
  }

  let file: string;
  let st: Awaited<ReturnType<typeof stat>>;
  try {
    st = await stat(candidate);
    if (st.isDirectory()) {
      candidate = path.join(candidate, 'index.html');
      st = await stat(candidate);
    }
    if (!st.isFile()) {
      applySecurityHeaders(res, 'static');
      res.statusCode = 404;
      return res.end('not found');
    }
    file = await realpath(candidate);
  } catch {
    applySecurityHeaders(res, 'static');
    res.statusCode = 404;
    return res.end('not found');
  }

  if (!insideRoot(file)) {
    applySecurityHeaders(res, 'static');
    res.statusCode = 403;
    return res.end();
  }
  const rel = path.relative(REAL_ROOT, file);
  if (hasHiddenSegment(rel)) {
    applySecurityHeaders(res, 'static');
    res.statusCode = 404;
    return res.end('not found');
  }

  const ext = path.extname(file).toLowerCase();
  const type = TYPES[ext] ?? 'application/octet-stream';
  const etag = `W/"${st.size.toString(36)}-${Math.round(st.mtimeMs).toString(36)}"`;
  const mtime = st.mtime.toUTCString();
  const compressible = isCompressible(type) && st.size >= 1024;

  applySecurityHeaders(res, ext === '.html' ? 'html' : ext === '.svg' ? 'svg' : 'static');
  res.setHeader('Content-Type', type);
  res.setHeader('ETag', etag);
  res.setHeader('Last-Modified', mtime);
  res.setHeader('Cache-Control', IMMUTABLE.has(file) ? 'public, max-age=31536000, immutable' : 'no-cache');
  if (compressible) res.setHeader('Vary', 'Accept-Encoding');

  if (notModified(req.headers['if-none-match'], etag)) {
    res.statusCode = 304;
    return res.end();
  }

  const enc = compressible ? pickEncoding(req) : null;
  if (req.method === 'HEAD') {
    if (!enc) res.setHeader('Content-Length', st.size);
    return res.end();
  }

  // Tiny compressible files use the bounded 8 MB LRU + memoised compression; everything else streams straight from disk.
  if (compressible && st.size <= MAX_SMALL_FILE) {
    const body = await readSmallCached(file, `${st.mtimeMs}|${st.size}`);
    await endCompressed(req, res, type, body, 6);
    return;
  }

  const src = createReadStream(file);
  if (enc) {
    res.setHeader('Content-Encoding', enc);
    const z =
      enc === 'br'
        ? createBrotliCompress({ params: { [constants.BROTLI_PARAM_QUALITY]: 5, [constants.BROTLI_PARAM_SIZE_HINT]: st.size } })
        : createGzip({ level: 6 });
    try {
      await pipeline(src, z, res);
    } catch (err: any) {
      if (err?.code !== 'ERR_STREAM_PREMATURE_CLOSE' && !res.destroyed) throw err;
    }
    return;
  }

  res.setHeader('Content-Length', st.size);
  try {
    await pipeline(src, res);
  } catch (err: any) {
    if (err?.code !== 'ERR_STREAM_PREMATURE_CLOSE' && !res.destroyed) throw err;
  }
}

const server = createServer(async (req, res) => {
  try {
    if (await handleApi(req, res)) return;
    await serveStatic(req, res);
  } catch (err) {
    // Malformed URLs ('//a:b/', bad %-escapes) and unexpected failures fail this request, never the process.
    console.error(`[serve] ${req.method} ${req.url}: ${(err as Error).message}`);
    if (res.headersSent) return void res.destroy(err as Error);
    applySecurityHeaders(res, 'static');
    res.statusCode = err instanceof URIError || (err as NodeJS.ErrnoException).code === 'ERR_INVALID_URL' ? 400 : 500;
    res.end();
  }
});

server.listen(PORT, HOST, () =>
  console.log(`ORBITAL ATLAS → http://${HOST.includes(':') ? `[${HOST}]` : HOST}:${PORT}${HOST === '127.0.0.1' ? ' (this computer only; HOST=0.0.0.0 to share on the network)' : ''}`),
);

function shutdown() {
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
