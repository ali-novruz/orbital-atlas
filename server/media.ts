/**
 * /api/img?u=<url> — same-origin proxy for the third-party pictures inside the news, launch and crew feeds.
 *
 * Publishers hot-link-protect their CDNs (Cloudflare answers the browser with an HTML challenge → Chrome's ORB blocks
 * it) and some feed entries point at files that are gone (404). Loaded directly, each one is a failed request and a
 * console error. Through here the browser only ever talks to this origin:
 *  - only URLs that appear in the current news / launches / crew payloads are fetched (no open proxy);
 *  - every hop (≤ 3 redirects, each re-checked) must resolve to a public address, and the socket connects to the
 *    address that was checked (validated `lookup`), so neither a redirect nor DNS rebinding reaches internal hosts;
 *  - the body must really be an image (JPEG / PNG / GIF / WebP / AVIF magic bytes, ≤ 32 MB) and arrive within 15 s;
 *    pictures over 8 MB (e.g. NASA's full-resolution originals) are re-encoded to a ≤ 1600 px WebP before caching;
 *  - ≤ 6 downloads at a time; good images stay in memory (LRU, ≤ 64 MB, 12 h) and go out with their remaining life;
 *  - a failure answers 204 No Content + X-Upstream-Error (a short code), so the page shows its "no picture" tile
 *    without a failed request. Gone / not-an-image is remembered for 30 min, transient errors for 5 min.
 * Nothing is ever written to `.cache/`.
 */
import { lookup as dnsLookup, type LookupAddress } from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import { BlockList, isIP, type LookupFunction } from 'node:net';
import type { ServerResponse } from 'node:http';
import sharp from 'sharp';

const UA = 'OrbitalAtlas/1.0 (news thumbnails)';
const TTL = 12 * 3600_000;
const GONE_TTL = 30 * 60_000;
const TRANSIENT_TTL = 5 * 60_000;
/** Largest picture sent as-is; anything bigger (up to MAX_DOWNLOAD) is downscaled with sharp first. */
const MAX_BYTES = 8 * 1024 * 1024;
const MAX_DOWNLOAD = 32 * 1024 * 1024;
const MAX_EDGE = 1600;
/**
 * Decoder guards for the downscale: ≤ 10 s, one re-encode at a time, no libvips cache, and a pixel cap per format.
 * JPEG decodes with shrink-on-load (a 45 MP NASA original peaks at ~35 MB), so it may be larger; other formats decode
 * at full size (40 MP ≈ 160 MB RGBA).
 */
const MAX_INPUT_PIXELS = { jpeg: 100_000_000, other: 40_000_000 };
sharp.cache(false);
let shrinking: Promise<unknown> = Promise.resolve();
function shrink(body: Buffer, type: string): Promise<Buffer> {
  const run = shrinking.then(() =>
    sharp(body, { limitInputPixels: type === 'image/jpeg' ? MAX_INPUT_PIXELS.jpeg : MAX_INPUT_PIXELS.other })
      .rotate()
      .resize({ width: MAX_EDGE, height: MAX_EDGE, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 80 })
      .timeout({ seconds: 10 })
      .toBuffer(),
  );
  shrinking = run.catch(() => {});
  return run;
}
/** Extra addresses the proxy must never fetch, e.g. the host's own public IPs (ATLAS_IMG_BLOCK=ip,ip). */
const EXTRA_BLOCK = (process.env.ATLAS_IMG_BLOCK ?? '').split(',').map((s) => s.trim()).filter(Boolean);
for (const ip of EXTRA_BLOCK) if (isIP(ip) === 0) throw new Error(`ATLAS_IMG_BLOCK: not an IP address: ${ip}`);
const MAX_TOTAL = 64 * 1024 * 1024;
const MAX_FAILED = 500;
const MAX_PARALLEL = 6;
const MAX_QUEUE = 64;
const MAX_HOPS = 3;
const DEADLINE = 15_000;

/** Short, fixed failure codes (never upstream text) for X-Upstream-Error and the log. */
type Code = 'gone' | 'http-error' | 'not-image' | 'too-large' | 'timeout' | 'network' | 'blocked-host' | 'redirects';
class Fail extends Error {
  constructor(
    public code: Code,
    public detail: string,
  ) {
    super(code);
  }
}
const transient = (c: Code) => c === 'timeout' || c === 'network' || c === 'http-error';

const memo = new Map<string, { at: number; body: Buffer; type: string }>();
const failed = new Map<string, { until: number; code: Code }>();
const inflight = new Map<string, Promise<void>>();
let total = 0;
let running = 0;
const queue: (() => void)[] = [];

// ------------------------------------------------------------------ public-address guard
const PRIVATE = new BlockList();
for (const [net, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4],
] as const) PRIVATE.addSubnet(net, bits, 'ipv4');
// (No ::ffff:0:0/96 rule: BlockList applies it to every plain IPv4 address. Mapped addresses are unwrapped below.)
for (const [net, bits] of [['::', 128], ['::1', 128], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]] as const) PRIVATE.addSubnet(net, bits, 'ipv6');
for (const ip of EXTRA_BLOCK) PRIVATE.addAddress(ip, isIP(ip) === 6 ? 'ipv6' : 'ipv4');
const isPublic = (ip: string): boolean => {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (mapped) return isPublic(mapped[1]);
  return !PRIVATE.check(ip, isIP(ip) === 6 ? 'ipv6' : 'ipv4');
};

/** DNS lookup that refuses non-public answers: the socket connects only to an address that passed the check. */
const safeLookup: LookupFunction = (hostname, options, cb) => {
  dnsLookup(hostname, { ...options, all: true }, (err, addrs) => {
    if (err) return (cb as (e: Error | null, a?: unknown, f?: number) => void)(err);
    const list = (addrs as unknown as LookupAddress[]).filter((a) => isPublic(a.address));
    if (!list.length) return (cb as (e: Error) => void)(new Fail('blocked-host', hostname));
    if (options.all) (cb as unknown as (e: null, a: LookupAddress[]) => void)(null, list);
    else cb(null, list[0].address, list[0].family);
  });
};

// ------------------------------------------------------------------ download
function sniff(b: Buffer): string | null {
  if (b.length < 16) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  const sig6 = b.subarray(0, 6).toString('latin1');
  if (sig6 === 'GIF87a' || sig6 === 'GIF89a') return 'image/gif';
  if (b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  if (b.subarray(4, 8).toString('latin1') === 'ftyp') {
    // ISO-BMFF: major brand at 8, compatible brands from 16 to the end of the ftyp box.
    const end = Math.min(b.readUInt32BE(0), b.length);
    for (let o = 8; o + 4 <= end; o += o === 8 ? 8 : 4) if (/^avi[fs]$/.test(b.subarray(o, o + 4).toString('latin1'))) return 'image/avif';
  }
  return null;
}

function fetchOnce(u: URL, deadline: number): Promise<{ redirect: string } | { body: Buffer }> {
  return new Promise((resolve, reject) => {
    const mod = u.protocol === 'https:' ? https : http;
    const req = mod.get(u, { headers: { 'User-Agent': UA, Accept: 'image/avif,image/webp,image/*;q=0.8' }, lookup: safeLookup }, (res) => {
      const s = res.statusCode ?? 0;
      if (s >= 300 && s < 400 && res.headers.location) {
        res.resume();
        return resolve({ redirect: res.headers.location });
      }
      if (s === 404 || s === 410) return res.resume(), reject(new Fail('gone', String(s)));
      if (s < 200 || s >= 300) return res.resume(), reject(new Fail('http-error', String(s)));
      if (Number(res.headers['content-length'] ?? 0) > MAX_DOWNLOAD) return res.destroy(), reject(new Fail('too-large', String(res.headers['content-length'])));
      const chunks: Buffer[] = [];
      let n = 0;
      res.on('data', (c: Buffer) => {
        n += c.length;
        if (n > MAX_DOWNLOAD) {
          res.destroy();
          reject(new Fail('too-large', `> ${MAX_DOWNLOAD}`));
        } else chunks.push(c);
      });
      res.on('end', () => resolve({ body: Buffer.concat(chunks, n) }));
      res.on('error', (e) => reject(new Fail('network', e.message)));
    });
    // One deadline for connect + headers + the whole body (a slow drip cannot hold the socket).
    const timer = setTimeout(() => req.destroy(new Fail('timeout', `${DEADLINE} ms`)), Math.max(0, deadline - Date.now()));
    req.on('close', () => clearTimeout(timer));
    req.on('error', (e) => reject(e instanceof Fail ? e : new Fail('network', e.message)));
  });
}

async function download(start: string): Promise<{ body: Buffer; type: string }> {
  const deadline = Date.now() + DEADLINE;
  let u = new URL(start);
  for (let hop = 0; hop <= MAX_HOPS; hop++) {
    if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Fail('blocked-host', u.protocol);
    if (isIP(u.hostname.replace(/^\[|\]$/g, '')) && !isPublic(u.hostname.replace(/^\[|\]$/g, ''))) throw new Fail('blocked-host', u.hostname);
    const r = await fetchOnce(u, deadline);
    if ('redirect' in r) {
      u = new URL(r.redirect, u);
      continue;
    }
    const type = sniff(r.body);
    if (!type) throw new Fail('not-image', `${r.body.length} bytes`);
    if (r.body.length <= MAX_BYTES) return { body: r.body, type };
    try {
      return { body: await shrink(r.body, type), type: 'image/webp' };
    } catch (e) {
      throw new Fail('not-image', `downscale failed: ${(e as Error).message}`);
    }
  }
  throw new Fail('redirects', `> ${MAX_HOPS}`);
}

class QueueFullError extends Error {}

async function slot<T>(fn: () => Promise<T>): Promise<T> {
  if (running >= MAX_PARALLEL) {
    if (queue.length >= MAX_QUEUE) throw new QueueFullError('image queue full');
    // Slot ownership transfers directly from the finishing caller without releasing `running`.
    await new Promise<void>((r) => queue.push(r));
  } else {
    running++;
  }
  try {
    return await fn();
  } finally {
    const next = queue.shift();
    if (next) next();
    else running--;
  }
}

// ------------------------------------------------------------------ cache
function remember(u: string, v: { body: Buffer; type: string }) {
  forget(u);
  memo.set(u, { at: Date.now(), ...v });
  total += v.body.length;
  for (const [k, e] of memo) {
    if (total <= MAX_TOTAL) break;
    memo.delete(k);
    total -= e.body.length;
  }
}
function forget(u: string) {
  const old = memo.get(u);
  if (!old) return;
  memo.delete(u);
  total -= old.body.length;
}

/** The single writer for one URL: downloads once, then records the image or the failure before anyone reads. */
function load(u: string): Promise<void> {
  let p = inflight.get(u);
  if (!p) {
    p = slot(() => download(u))
      .then(
        (v) => {
          remember(u, v);
          failed.delete(u);
        },
        (e) => {
          if (e instanceof QueueFullError) {
            // Do not negative-cache valid URLs just because local download concurrency was briefly saturated.
            console.warn('[img] download queue full');
            return;
          }
          const f = e instanceof Fail ? e : new Fail('network', String((e as Error)?.message ?? e));
          failed.delete(u); // re-insert: Map order = age, so a fresh failure is evicted last
          failed.set(u, { until: Date.now() + (transient(f.code) ? TRANSIENT_TTL : GONE_TTL), code: f.code });
          if (failed.size > MAX_FAILED) failed.delete(failed.keys().next().value!);
          const host = (() => {
            try {
              return new URL(u).host;
            } catch {
              return '?';
            }
          })();
          console.warn(`[img] ${host}: ${f.code} (${f.detail})`);
        },
      )
      .finally(() => inflight.delete(u));
    inflight.set(u, p);
  }
  return p;
}

function noImage(res: ServerResponse, code: Code) {
  if (res.destroyed || res.writableEnded) return;
  res.statusCode = 204;
  res.setHeader('X-Upstream-Error', code);
  res.setHeader('Access-Control-Expose-Headers', 'X-Upstream-Error');
  res.setHeader('Cache-Control', 'no-store');
  res.end();
}

function sendImage(res: ServerResponse, e: { at: number; body: Buffer; type: string }) {
  if (res.destroyed || res.writableEnded) return;
  res.statusCode = 200;
  res.setHeader('Content-Type', e.type);
  res.setHeader('Content-Length', String(e.body.length));
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox; frame-ancestors 'none'");
  res.setHeader('Cache-Control', `public, max-age=${Math.max(0, Math.floor((e.at + TTL - Date.now()) / 1000))}`);
  res.end(e.body);
}

/** `allowed(u)`: is this URL one of the pictures in the feeds the gateway currently serves? */
export async function handleImage(url: URL, res: ServerResponse, allowed: (u: string) => boolean): Promise<void> {
  const u = url.searchParams.get('u') ?? '';
  let parsed: URL;
  try {
    parsed = new URL(u);
  } catch {
    res.statusCode = 400;
    return void res.end('bad url');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    res.statusCode = 400;
    return void res.end('bad url');
  }
  if (!allowed(u)) {
    res.statusCode = 403;
    return void res.end('not a feed image');
  }
  const hit = memo.get(u);
  if (hit && Date.now() - hit.at < TTL) {
    memo.delete(u); // LRU: a hit becomes the newest entry
    memo.set(u, hit);
    return sendImage(res, hit);
  }
  if (hit) forget(u); // expired: its bytes no longer count against the cap
  const f = failed.get(u);
  if (f && Date.now() < f.until) return noImage(res, f.code);
  await load(u);
  const now = memo.get(u);
  if (now) return sendImage(res, now);
  noImage(res, failed.get(u)?.code ?? 'network');
}
