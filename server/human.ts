/**
 * Political, human & economic geography gateway (key-less upstreams, memory cache only — never writes to `.cache/`).
 *
 *  /api/worldbank          Latest non-empty World Bank WDI value per economy for population, GDP, GDP per capita,
 *                          density, urban share, life expectancy, surface area and real GDP growth (12 h TTL).
 *  /api/cable?id=<slug>    TeleGeography Submarine Cable Map system details (length, RFS, owners, landings; 24 h TTL).
 *  /api/flag?cc=<a2>       Country flag PNG from flagcdn.com (7 d TTL, binary).
 *
 * Honesty rule (same as the other routes): an upstream failure serves the last good copy with `stale: true`;
 * with nothing cached it is a 502 carrying the upstream error (404 when the upstream says the thing does not exist).
 * Failures back off for 2 minutes per key so a dead upstream is not hammered. Nothing is synthesised.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { endCompressed } from './compress';

const UA = 'OrbitalAtlas/1.0 (human geography gateway)';
const WB_TTL = 12 * 3600_000;
const CABLE_TTL = 24 * 3600_000;
const FLAG_TTL = 7 * 24 * 3600_000;
const FAIL_BACKOFF = 2 * 60_000;
const MAX_ENTRIES = 1200; // ~250 flags + ~700 cables + wb; flags are ~1 KB, cable records ~5 KB
const MAX_FAILED = 500;
const MAX_INFLIGHT = 24;

export const WB_INDICATORS = {
  pop: 'SP.POP.TOTL',
  gdp: 'NY.GDP.MKTP.CD',
  gdpPc: 'NY.GDP.PCAP.CD',
  growth: 'NY.GDP.MKTP.KD.ZG',
  dens: 'EN.POP.DNST',
  urban: 'SP.URB.TOTL.IN.ZS',
  life: 'SP.DYN.LE00.IN',
  area: 'AG.SRF.TOTL.K2',
} as const;
type WbKey = keyof typeof WB_INDICATORS;
export type WbRow = Partial<Record<WbKey, [number, number]>>; // [value, year]

class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

interface Box {
  at: number;
  /** Serialized body (JSON or PNG): reused as-is so endCompressed can memoise its compressed copy. */
  body: Buffer;
}
const memo = new Map<string, Box>();
const inflight = new Map<string, Promise<Buffer>>();
const failed = new Map<string, { until: number; error: string; status: number }>();

function remember(key: string, body: Buffer) {
  memo.delete(key);
  memo.set(key, { at: Date.now(), body });
  while (memo.size > MAX_ENTRIES) {
    // LRU: oldest first, but the World Bank feed (8 upstream calls) is never evicted
    const victim = [...memo.keys()].find((k) => k !== 'wb');
    if (victim === undefined) break;
    memo.delete(victim);
  }
}

function recordFailure(key: string, status: number, error: string) {
  const now = Date.now();
  failed.delete(key);
  failed.set(key, { until: now + FAIL_BACKOFF, error, status });
  if (failed.size > MAX_FAILED) {
    for (const [k, v] of failed) {
      if (now >= v.until) failed.delete(k);
    }
    while (failed.size > MAX_FAILED) {
      const oldest = failed.keys().next().value;
      if (oldest === undefined) break;
      failed.delete(oldest);
    }
  }
}

async function getCached(key: string, ttl: number, load: () => Promise<Buffer>) {
  const hit = memo.get(key);
  if (hit) {
    memo.delete(key); // touch (LRU)
    memo.set(key, hit);
    if (Date.now() - hit.at < ttl) return { body: hit.body, at: hit.at, stale: false, error: null as string | null };
  }
  const f = failed.get(key);
  if (f) {
    if (Date.now() < f.until) {
      if (hit) return { body: hit.body, at: hit.at, stale: true, error: f.error };
      throw new HttpError(f.status, f.error);
    }
    failed.delete(key);
  }
  let p = inflight.get(key);
  if (!p) {
    if (inflight.size >= MAX_INFLIGHT) {
      if (hit) return { body: hit.body, at: hit.at, stale: true, error: 'gateway busy' };
      throw new HttpError(503, 'gateway busy, retry shortly');
    }
    p = load()
      .then((body) => {
        remember(key, body);
        failed.delete(key);
        return body;
      })
      .catch((e) => {
        const status = e instanceof HttpError && e.status === 404 ? 404 : 502;
        recordFailure(key, status, String((e as Error)?.message ?? e));
        throw e;
      })
      .finally(() => inflight.delete(key));
    inflight.set(key, p);
  }
  try {
    const body = await p;
    return { body, at: memo.get(key)?.at ?? Date.now(), stale: false, error: null };
  } catch (e) {
    const msg = String((e as Error)?.message ?? e);
    if (hit) return { body: hit.body, at: hit.at, stale: true, error: msg };
    throw e instanceof HttpError ? e : new HttpError(502, msg);
  }
}

/**
 * GET with a timeout that also covers reading the body, a byte cap, no redirects (no SSRF hop), and one retry
 * for 5xx / 429 / network errors only.
 */
async function fetchBytes(url: string, maxBytes: number, accept: (type: string) => boolean, timeoutMs = 25_000): Promise<Buffer> {
  const host = new URL(url).host;
  let last: Error = new Error(`no response from ${host}`);
  for (let attempt = 0; attempt < 2; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const r = await fetch(url, { headers: { 'User-Agent': UA }, signal: ctrl.signal, redirect: 'error' });
      if (!r.ok) {
        await r.body?.cancel().catch(() => {});
        const err = new HttpError(r.status === 404 ? 404 : 502, `${r.status} ${r.statusText} from ${host}`);
        if ((r.status >= 500 || r.status === 429) && attempt === 0) {
          last = err;
          await new Promise((s) => setTimeout(s, 700));
          continue;
        }
        throw err;
      }
      const type = (r.headers.get('content-type') ?? '').toLowerCase();
      if (!accept(type)) {
        await r.body?.cancel().catch(() => {});
        throw new HttpError(502, `${host} returned ${type || 'no content type'}`);
      }
      const len = Number(r.headers.get('content-length') ?? 0);
      if (len > maxBytes) {
        await r.body?.cancel().catch(() => {});
        throw new HttpError(502, `${host} response too large (${len} B)`);
      }
      const chunks: Uint8Array[] = [];
      let total = 0;
      for await (const chunk of r.body as unknown as AsyncIterable<Uint8Array>) {
        total += chunk.length;
        if (total > maxBytes) {
          ctrl.abort();
          throw new HttpError(502, `${host} response exceeded ${maxBytes} B`);
        }
        chunks.push(chunk);
      }
      return Buffer.concat(chunks);
    } catch (e: any) {
      if (e instanceof HttpError) throw e;
      last = e?.name === 'AbortError' ? new Error(`timeout from ${host}`) : new Error(String(e?.message ?? e));
      if (attempt === 0) {
        await new Promise((s) => setTimeout(s, 700));
        continue;
      }
    } finally {
      clearTimeout(timer);
    }
  }
  throw new HttpError(502, last.message);
}

const isJson = (t: string) => t.includes('json');
const fetchJson = async (url: string, maxBytes: number) => JSON.parse((await fetchBytes(url, maxBytes, isJson)).toString('utf8'));

const A3 = /^[A-Z]{3}$/;

async function loadWorldBank(): Promise<Buffer> {
  const keys = Object.keys(WB_INDICATORS) as WbKey[];
  const data: Record<string, WbRow> = Object.create(null);
  let updated = '';
  // Two waves of four: kinder to the World Bank API than eight simultaneous calls.
  for (let i = 0; i < keys.length; i += 4) {
    const wave = await Promise.all(
      keys.slice(i, i + 4).map(async (k) => {
        const j = await fetchJson(`https://api.worldbank.org/v2/country/all/indicator/${WB_INDICATORS[k]}?format=json&mrnev=1&per_page=500`, 2_000_000);
        if (!Array.isArray(j) || !Array.isArray(j[1])) throw new Error(`World Bank ${WB_INDICATORS[k]}: ${JSON.stringify(j?.[0]?.message ?? j).slice(0, 160)}`);
        if (Number(j[0]?.pages) > 1) throw new Error(`World Bank ${WB_INDICATORS[k]}: ${j[0].total} rows exceed one page`);
        if (j[1].length < 150) throw new Error(`World Bank ${WB_INDICATORS[k]}: only ${j[1].length} rows`);
        return { k, rows: j[1] as any[], updated: String(j[0]?.lastupdated ?? '') };
      }),
    );
    for (const { k, rows, updated: u } of wave) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(u) && u > updated) updated = u;
      for (const row of rows) {
        const a3 = row?.countryiso3code;
        const year = Number(row?.date);
        if (typeof a3 !== 'string' || !A3.test(a3) || typeof row.value !== 'number' || !Number.isFinite(row.value) || !Number.isFinite(year)) continue;
        (data[a3] ??= {})[k] = [row.value, year];
      }
    }
  }
  return Buffer.from(JSON.stringify({ indicators: WB_INDICATORS, updated, data }));
}

const CABLE_ID = /^[a-z0-9][a-z0-9-]{0,99}$/;
const A2 = /^[a-z]{2}$/;
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const httpUrl = (v: unknown) => (typeof v === 'string' && /^https?:\/\//i.test(v) ? v : null);
const str = (v: unknown) => (typeof v === 'string' ? v : null);

async function loadCable(id: string): Promise<Buffer> {
  const j = await fetchJson(`https://www.submarinecablemap.com/api/v3/cable/${id}.json`, 512_000);
  if (!j || typeof j !== 'object' || typeof j.name !== 'string') throw new HttpError(502, 'unexpected cable record');
  return Buffer.from(
    JSON.stringify({
      id: str(j.id) ?? id,
      name: j.name,
      length: str(j.length),
      rfs: str(j.rfs),
      rfsYear: typeof j.rfs_year === 'number' ? j.rfs_year : null,
      planned: typeof j.is_planned === 'boolean' ? j.is_planned : null,
      owners: str(j.owners),
      suppliers: str(j.suppliers),
      url: httpUrl(j.url),
      notes: str(j.notes),
      landings: (Array.isArray(j.landing_points) ? j.landing_points : [])
        .filter((l: any) => l && typeof l.name === 'string')
        .map((l: any) => ({ id: str(l.id), name: l.name, country: str(l.country) })),
    }),
  );
}

async function loadFlag(cc: string): Promise<Buffer> {
  const b = await fetchBytes(`https://flagcdn.com/w160/${cc}.png`, 128_000, (t) => t.startsWith('image/png'));
  if (b.length < 64 || !b.subarray(0, 8).equals(PNG_MAGIC)) throw new HttpError(502, 'flagcdn returned a non-PNG body');
  return b;
}

export async function handleHuman(name: string, url: URL, res: ServerResponse, req: IncomingMessage): Promise<boolean> {
  if (name !== 'worldbank' && name !== 'cable' && name !== 'flag') return false;
  const send = (status: number, type: string, body: Buffer, headers: Record<string, string> = {}) => {
    if (res.destroyed || res.writableEnded) return;
    res.statusCode = status;
    res.setHeader('Content-Type', type);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
    endCompressed(req, res, type, body, 4).catch((err) => res.destroy(err as Error));
  };
  const json = (status: number, obj: unknown) => send(status, 'application/json; charset=utf-8', Buffer.from(JSON.stringify(obj)), { 'Cache-Control': 'no-store' });
  const meta = (r: { at: number; stale: boolean; error: string | null }, ttl: number) => ({
    'X-Fetched-At': String(r.at),
    'X-Stale': r.stale ? '1' : '0',
    ...(r.error ? { 'X-Upstream-Error': r.error.replace(/[^\x20-\x7e]/g, '?').slice(0, 200) } : {}),
    'Access-Control-Expose-Headers': 'X-Fetched-At, X-Stale, X-Upstream-Error',
    'Cache-Control': r.stale ? 'no-store' : `public, max-age=${Math.max(0, Math.floor((ttl - (Date.now() - r.at)) / 1000))}`,
  });

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    json(405, { error: 'method not allowed' });
    return true;
  }
  try {
    if (name === 'worldbank') {
      const r = await getCached('wb', WB_TTL, loadWorldBank);
      // The cached body is the payload; freshness goes in headers (the client reads them too).
      send(200, 'application/json; charset=utf-8', r.body, meta(r, WB_TTL));
      return true;
    }
    if (name === 'cable') {
      const id = (url.searchParams.get('id') ?? '').toLowerCase();
      if (!CABLE_ID.test(id)) return json(400, { error: 'invalid cable id' }), true;
      const r = await getCached(`cable:${id}`, CABLE_TTL, () => loadCable(id));
      send(200, 'application/json; charset=utf-8', r.body, meta(r, CABLE_TTL));
      return true;
    }
    const cc = (url.searchParams.get('cc') ?? '').toLowerCase();
    if (!A2.test(cc)) return json(400, { error: 'invalid country code' }), true;
    const r = await getCached(`flag:${cc}`, FLAG_TTL, () => loadFlag(cc));
    send(200, 'image/png', r.body, meta(r, FLAG_TTL));
    return true;
  } catch (e) {
    const status = e instanceof HttpError ? e.status : 502;
    const msg = String((e as Error)?.message ?? e);
    if (status !== 404) console.warn(`[api] ${name}: ${msg}`);
    json(status, { error: msg });
    return true;
  }
}
