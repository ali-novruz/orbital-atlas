/**
 * Location helpers for the sky-watching feature. All key-less, cached in memory only (never on disk).
 *  - geocode:  Open-Meteo geocoding (city search, with timezone)
 *  - reverse:  BigDataCloud client reverse geocoding (name for a clicked point)
 *  - sitewx:   Open-Meteo forecast: timezone + hourly total cloud cover for the next 3 days
 */
import type { IncomingMessage, ServerResponse } from 'node:http';

const UA = 'OrbitalAtlas/1.0 (live dashboard)';
const MAX_CACHE = 500;
const MAX_INFLIGHT = 24;
const cache = new Map<string, { at: number; body: string }>();
const inflight = new Map<string, Promise<string>>();

class BadRequestError extends Error {}

async function cached(key: string, ttlMs: number, load: () => Promise<unknown>) {
  const now = Date.now();
  const hit = cache.get(key);
  if (hit && now - hit.at < ttlMs) {
    // True LRU touch on read
    cache.delete(key);
    cache.set(key, hit);
    return hit.body;
  }
  if (hit) cache.delete(key);
  let p = inflight.get(key);
  if (!p) {
    if (inflight.size >= MAX_INFLIGHT) throw new Error('too many concurrent location requests');
    p = load()
      .then((data) => {
        const body = JSON.stringify(data);
        cache.delete(key);
        cache.set(key, { at: Date.now(), body });
        while (cache.size > MAX_CACHE) {
          const oldest = cache.keys().next().value;
          if (oldest === undefined) break;
          cache.delete(oldest);
        }
        return body;
      })
      .finally(() => inflight.delete(key));
    inflight.set(key, p);
  }
  return p;
}

async function getJson(url: string) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15_000);
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA }, signal: ctrl.signal });
    if (!r.ok) throw new Error(`${r.status} ${r.statusText} from ${new URL(url).host}`);
    return await r.json();
  } catch (e: any) {
    throw new Error(e?.name === 'AbortError' ? `timeout from ${new URL(url).host}` : String(e?.message ?? e));
  } finally {
    clearTimeout(timer);
  }
}

const lang = (v: string | null) => (v === 'az' ? 'az' : 'en');
const num = (v: string | null, lo: number, hi: number) => {
  if (v === null || v.trim() === '') throw new BadRequestError(`invalid coordinate ${v}`);
  const n = Number(v);
  if (!isFinite(n) || n < lo || n > hi) throw new BadRequestError(`invalid coordinate ${v}`);
  return Math.round(n * 1000) / 1000;
};

export async function handlePlace(name: string, url: URL, res: ServerResponse, _req: IncomingMessage): Promise<boolean> {
  if (name !== 'geocode' && name !== 'reverse' && name !== 'sitewx') return false;
  const send = (status: number, body: string) => {
    if (res.destroyed || res.writableEnded) return;
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(body);
  };
  try {
    if (name === 'geocode') {
      const q = (url.searchParams.get('q') ?? '').trim().slice(0, 80);
      if (q.length < 2) return send(200, JSON.stringify([])), true;
      const l = lang(url.searchParams.get('lang'));
      const body = await cached(`g:${l}:${q.toLowerCase()}`, 24 * 3600_000, async () => {
        const j = await getJson(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=6&language=${l}&format=json`);
        return (j.results ?? []).map((r: any) => ({
          name: r.name,
          admin: r.admin1 ?? null,
          country: r.country ?? null,
          cc: r.country_code ?? null,
          lat: r.latitude,
          lon: r.longitude,
          elevation: r.elevation ?? 0,
          timezone: r.timezone ?? null,
          population: r.population ?? null,
        }));
      });
      return send(200, body), true;
    }
    if (name === 'reverse') {
      const lat = num(url.searchParams.get('lat'), -90, 90);
      const lon = num(url.searchParams.get('lon'), -180, 180);
      const l = lang(url.searchParams.get('lang'));
      const body = await cached(`r:${l}:${lat},${lon}`, 24 * 3600_000, async () => {
        const j = await getJson(`https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=${l}`);
        return {
          name: j.city || j.locality || null,
          admin: j.principalSubdivision || null,
          country: j.countryName || null,
          cc: j.countryCode || null,
        };
      });
      return send(200, body), true;
    }
    // sitewx
    const lat = num(url.searchParams.get('lat'), -90, 90);
    const lon = num(url.searchParams.get('lon'), -180, 180);
    const body = await cached(`w:${lat},${lon}`, 30 * 60_000, async () => {
      const j = await getJson(
        `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&hourly=cloud_cover&timezone=auto&timeformat=unixtime&forecast_days=4&past_days=1`,
      );
      return {
        timezone: j.timezone ?? null,
        utcOffsetSec: j.utc_offset_seconds ?? 0,
        elevation: j.elevation ?? 0,
        hourly: (j.hourly?.time ?? []).map((t: number, i: number) => [t * 1000, j.hourly.cloud_cover[i]]),
      };
    });
    return send(200, body), true;
  } catch (e: any) {
    if (e instanceof BadRequestError) return send(400, JSON.stringify({ error: e.message })), true;
    console.warn(`[api] ${name}: ${e?.message ?? e}`);
    return send(502, JSON.stringify({ error: String(e?.message ?? e) })), true;
  }
}
