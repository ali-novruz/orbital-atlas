/**
 * Memory-bounded per-IP fixed-window rate limiter for /api/* routes.
 *
 * - Uses req.socket.remoteAddress by default so clients cannot spoof X-Forwarded-For.
 * - Set TRUST_PROXY=1 (and optional TRUST_PROXY_HOPS=1) when deployed behind trusted reverse proxies;
 *   picks the rightmost untrusted IP so client-prepended X-Forwarded-For values cannot spoof identity.
 * - ATLAS_EDGE_KEY: requests carrying the matching x-atlas-edge-key (added by the Vercel middleware) are keyed by
 *   x-atlas-client-ip; without the key that header is ignored, so direct hits on the origin cannot choose a bucket.
 * - Canonicalizes IPv6 addresses and buckets them by /64 prefix to prevent trivial address rotation.
 * - Capped Map size + periodic expired-bucket sweep prevent memory leaks under IP floods.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';

export type RateTier = 'api' | 'expensive';

interface Bucket {
  count: number;
  resetAt: number;
}

const DEFAULT_WINDOW_MS = 60_000;
const DEFAULT_API_MAX = 300;
const DEFAULT_EXPENSIVE_MAX = 90;
const MAX_CLIENTS = 10_000;

function envInt(name: string, fallback: number, min = 1): number {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  return Number.isFinite(n) && n >= min ? Math.floor(n) : fallback;
}

const WINDOW_MS = envInt('ATLAS_RL_WINDOW_MS', DEFAULT_WINDOW_MS, 1000);
const LIMITS: Record<RateTier, number> = {
  api: envInt('ATLAS_RL_API_MAX', DEFAULT_API_MAX, 1),
  expensive: envInt('ATLAS_RL_EXPENSIVE_MAX', DEFAULT_EXPENSIVE_MAX, 1),
};
const TRUST_PROXY = process.env.TRUST_PROXY === '1' || process.env.TRUST_PROXY === 'true';
const TRUST_PROXY_HOPS = envInt('TRUST_PROXY_HOPS', 1, 1);
/** Shared secret of the trusted edge (Vercel middleware); empty = the edge headers are never trusted. */
const EDGE_KEY = Buffer.from(process.env.ATLAS_EDGE_KEY ?? '');
if (EDGE_KEY.length > 0 && EDGE_KEY.length < 32) throw new Error('ATLAS_EDGE_KEY must be at least 32 characters');

function fromTrustedEdge(req: IncomingMessage): boolean {
  if (EDGE_KEY.length === 0) return false;
  const got = req.headers['x-atlas-edge-key'];
  const b = Buffer.from(typeof got === 'string' ? got : '');
  return b.length === EDGE_KEY.length && timingSafeEqual(b, EDGE_KEY);
}

const buckets: Record<RateTier, Map<string, Bucket>> = {
  api: new Map(),
  expensive: new Map(),
};

function sweep(now = Date.now()) {
  for (const map of Object.values(buckets)) {
    for (const [k, b] of map) {
      if (now >= b.resetAt) map.delete(k);
    }
  }
}

const sweepTimer = setInterval(() => sweep(), Math.max(WINDOW_MS, 60_000));
sweepTimer.unref();

/** Expand an IPv6 string to 8 full 4-hex-digit groups, returning the /64 prefix key (first 4 groups). */
function ipv6Prefix64(addr: string): string {
  const noZone = addr.split('%')[0].toLowerCase();
  const [leftRaw, rightRaw] = noZone.split('::');
  const left = leftRaw ? leftRaw.split(':').filter(Boolean) : [];
  const right = rightRaw ? rightRaw.split(':').filter(Boolean) : [];
  // Handle embedded IPv4 tail if present
  const expandPart = (parts: string[]) => {
    const out: string[] = [];
    for (const p of parts) {
      if (p.includes('.')) {
        const oct = p.split('.').map(Number);
        if (oct.length === 4 && oct.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)) {
          out.push(((oct[0] << 8) | oct[1]).toString(16).padStart(4, '0'));
          out.push(((oct[2] << 8) | oct[3]).toString(16).padStart(4, '0'));
          continue;
        }
      }
      out.push(p.padStart(4, '0'));
    }
    return out;
  };
  const l = expandPart(left);
  const r = expandPart(right);
  const missing = noZone.includes('::') ? Math.max(0, 8 - l.length - r.length) : 0;
  const full = [...l, ...Array<string>(missing).fill('0000'), ...r];
  return full.length === 8 ? `v6:${full.slice(0, 4).join(':')}` : noZone;
}

function normalizeIp(raw: string): string {
  const trimmed = raw.trim().replace(/^\[|\]$/g, '');
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(trimmed);
  if (mapped) return mapped[1];
  const bare = trimmed.split('%')[0];
  if (isIP(bare) === 6) return ipv6Prefix64(trimmed);
  return bare;
}

export function clientIp(req: IncomingMessage): string {
  if (fromTrustedEdge(req)) {
    const raw = req.headers['x-atlas-client-ip'];
    const ip = (typeof raw === 'string' ? raw : '').trim().replace(/^\[|\]$/g, '');
    if (isIP(ip.split('%')[0]) !== 0) return normalizeIp(ip);
  }
  if (TRUST_PROXY) {
    const xff = req.headers['x-forwarded-for'];
    const rawList = (Array.isArray(xff) ? xff.join(',') : xff ?? '')
      .split(',')
      .map((s) => s.trim().replace(/^\[|\]$/g, ''))
      .filter((s) => isIP(s.split('%')[0]) !== 0);
    if (rawList.length > 0) {
      // Standard proxies append client IP to the right; walk back TRUST_PROXY_HOPS from the right.
      const idx = Math.max(0, rawList.length - TRUST_PROXY_HOPS);
      return normalizeIp(rawList[idx]);
    }
  }
  const addr = req.socket?.remoteAddress;
  return addr ? normalizeIp(addr) : 'unknown';
}

/**
 * Checks and increments the rate limit counter for `req`.
 * Returns `true` if allowed, or sends HTTP 429 and returns `false` if exceeded.
 */
export function checkRateLimit(req: IncomingMessage, res: ServerResponse, tier: RateTier): boolean {
  const now = Date.now();
  const limit = LIMITS[tier];
  const map = buckets[tier];
  const ip = clientIp(req);

  let b = map.get(ip);
  if (!b || now >= b.resetAt) {
    b = { count: 0, resetAt: now + WINDOW_MS };
    map.delete(ip);
    map.set(ip, b);
    if (map.size > MAX_CLIENTS) {
      sweep(now);
      while (map.size > MAX_CLIENTS) {
        const oldest = map.keys().next().value;
        if (oldest === undefined) break;
        map.delete(oldest);
      }
    }
  } else {
    // Touch for LRU eviction fairness
    map.delete(ip);
    map.set(ip, b);
  }

  b.count++;
  const remaining = Math.max(0, limit - b.count);
  const resetSec = Math.ceil(b.resetAt / 1000);
  res.setHeader('X-RateLimit-Limit', String(limit));
  res.setHeader('X-RateLimit-Remaining', String(remaining));
  res.setHeader('X-RateLimit-Reset', String(resetSec));

  if (b.count > limit) {
    const retryAfterSec = Math.max(1, Math.ceil((b.resetAt - now) / 1000));
    res.statusCode = 429;
    res.setHeader('Retry-After', String(retryAfterSec));
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify({ error: 'Too many requests', code: 'rate_limit', retryAfterSec }));
    return false;
  }
  return true;
}
