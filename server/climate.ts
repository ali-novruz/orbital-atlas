/**
 * Live weather + 12-month ERA5 climatogram gateway backed by Open-Meteo (key-less, real scientific data).
 *
 * Route: /api/climate?lat=<deg>&lon=<deg>
 *  - Live current conditions: Open-Meteo Forecast API (15 min in-memory TTL cache)
 *  - 12-month normals (2015–2024 ERA5 reanalysis): Open-Meteo Archive API (24 h in-memory TTL cache)
 *
 * Cached strictly in memory (LRU) — never writes to `.cache/` on disk.
 * Honesty rule: if an upstream fails, returns the last cached copy with `stale: true`; if never cached,
 * returns 502 with the upstream error. Nothing is ever synthesised.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { endCompressed } from './compress';

const UA = 'OrbitalAtlas/1.0 (climatology gateway; contact via repo)';
const CURRENT_TTL_MS = 15 * 60_000;
const NORMALS_TTL_MS = 24 * 3600_000;
const MAX_CACHE = 400;
const ARCHIVE_START = '2015-01-01';
const ARCHIVE_END = '2024-12-31';

export interface CurrentWeather {
  time: string;
  timezone: string | null;
  timezoneAbbrev: string | null;
  utcOffsetSec: number;
  elevation: number | null;
  temperatureC: number | null;
  apparentTempC: number | null;
  humidityPct: number | null;
  precipitationMm: number | null;
  rainMm: number | null;
  snowfallCm: number | null;
  weatherCode: number | null;
  isDay: boolean | null;
  cloudCoverPct: number | null;
  pressureMslHpa: number | null;
  surfacePressureHpa: number | null;
  windSpeedKmh: number | null;
  windDirDeg: number | null;
  windGustsKmh: number | null;
}

export interface MonthlyNormal {
  month: number; // 1..12
  tMean: number; // °C
  tMax: number; // °C
  tMin: number; // °C
  precipMm: number; // mean monthly total (mm)
}

export interface ClimateNormals {
  period: string;
  years: number;
  elevation: number | null;
  months: MonthlyNormal[];
  annualTempC: number;
  annualPrecipMm: number;
  tempRangeC: number;
  wettestMonth: number;
  driestMonth: number;
}

interface CacheBox<T> {
  at: number;
  data: T;
}

const currentCache = new Map<string, CacheBox<CurrentWeather>>();
const normalsCache = new Map<string, CacheBox<ClimateNormals>>();
const inflightCurrent = new Map<string, Promise<CurrentWeather>>();
const inflightNormals = new Map<string, Promise<ClimateNormals>>();

function setLRU<T>(map: Map<string, CacheBox<T>>, key: string, data: T) {
  if (map.has(key)) map.delete(key);
  map.set(key, { at: Date.now(), data });
  if (map.size > MAX_CACHE) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
}

async function getJson(url: string, timeoutMs = 18_000): Promise<any> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: ctrl.signal });
      if (!r.ok) {
        const txt = await r.text().catch(() => '');
        const err = new Error(`${r.status} ${r.statusText} from ${new URL(url).host}${txt ? `: ${txt.slice(0, 140)}` : ''}`);
        if (r.status >= 500 && attempt === 0) {
          lastErr = err;
          await new Promise((res) => setTimeout(res, 450));
          continue;
        }
        throw err;
      }
      return await r.json();
    } catch (e: any) {
      lastErr = e?.name === 'AbortError' ? new Error(`timeout from ${new URL(url).host}`) : e;
      if (attempt === 0) {
        await new Promise((res) => setTimeout(res, 450));
        continue;
      }
      throw new Error(String((lastErr as any)?.message ?? lastErr));
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error(String((lastErr as any)?.message ?? lastErr));
}

const numOrNull = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

async function fetchCurrent(lat: number, lon: number): Promise<CurrentWeather> {
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
    `&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,rain,snowfall,weather_code,cloud_cover,pressure_msl,surface_pressure,wind_speed_10m,wind_direction_10m,wind_gusts_10m` +
    `&timezone=auto`;
  const j = await getJson(url, 15_000);
  const c = j.current ?? {};
  return {
    time: String(c.time ?? ''),
    timezone: typeof j.timezone === 'string' ? j.timezone : null,
    timezoneAbbrev: typeof j.timezone_abbreviation === 'string' ? j.timezone_abbreviation : null,
    utcOffsetSec: typeof j.utc_offset_seconds === 'number' ? j.utc_offset_seconds : 0,
    elevation: numOrNull(j.elevation),
    temperatureC: numOrNull(c.temperature_2m),
    apparentTempC: numOrNull(c.apparent_temperature),
    humidityPct: numOrNull(c.relative_humidity_2m),
    precipitationMm: numOrNull(c.precipitation),
    rainMm: numOrNull(c.rain),
    snowfallCm: numOrNull(c.snowfall),
    weatherCode: numOrNull(c.weather_code),
    isDay: typeof c.is_day === 'number' ? c.is_day === 1 : null,
    cloudCoverPct: numOrNull(c.cloud_cover),
    pressureMslHpa: numOrNull(c.pressure_msl),
    surfacePressureHpa: numOrNull(c.surface_pressure),
    windSpeedKmh: numOrNull(c.wind_speed_10m),
    windDirDeg: numOrNull(c.wind_direction_10m),
    windGustsKmh: numOrNull(c.wind_gusts_10m),
  };
}

async function fetchNormals(lat: number, lon: number): Promise<ClimateNormals> {
  const url =
    `https://archive-api.open-meteo.com/v1/archive?latitude=${lat}&longitude=${lon}` +
    `&start_date=${ARCHIVE_START}&end_date=${ARCHIVE_END}` +
    `&daily=temperature_2m_mean,temperature_2m_max,temperature_2m_min,precipitation_sum&timezone=GMT`;
  const j = await getJson(url, 22_000);
  const d = j.daily;
  const times: string[] = d?.time ?? [];
  const tMeans: (number | null)[] = d?.temperature_2m_mean ?? [];
  const tMaxs: (number | null)[] = d?.temperature_2m_max ?? [];
  const tMins: (number | null)[] = d?.temperature_2m_min ?? [];
  const precs: (number | null)[] = d?.precipitation_sum ?? [];
  if (!times.length) throw new Error('empty ERA5 archive series from open-meteo');

  // Aggregate daily observations by calendar month (0..11) across all available years in the 10-year window.
  const sumMean = new Float64Array(12);
  const cntMean = new Uint32Array(12);
  const sumMax = new Float64Array(12);
  const cntMax = new Uint32Array(12);
  const sumMin = new Float64Array(12);
  const cntMin = new Uint32Array(12);
  // Monthly precipitation sum per (year, month) so leap years / partial months stay exact.
  const monthPrecipByYM = Array.from({ length: 12 }, () => new Map<number, { sum: number; days: number }>());
  const yearsSeen = new Set<number>();

  for (let i = 0; i < times.length; i++) {
    const ts = times[i];
    const yr = Number(ts.slice(0, 4));
    const m = Number(ts.slice(5, 7)) - 1;
    if (m < 0 || m > 11 || !Number.isFinite(yr)) continue;
    yearsSeen.add(yr);
    const tm = tMeans[i];
    const tx = tMaxs[i];
    const tn = tMins[i];
    const pr = precs[i];
    if (typeof tm === 'number' && Number.isFinite(tm)) {
      sumMean[m] += tm;
      cntMean[m]++;
    }
    if (typeof tx === 'number' && Number.isFinite(tx)) {
      sumMax[m] += tx;
      cntMax[m]++;
    }
    if (typeof tn === 'number' && Number.isFinite(tn)) {
      sumMin[m] += tn;
      cntMin[m]++;
    }
    if (typeof pr === 'number' && Number.isFinite(pr)) {
      let cell = monthPrecipByYM[m].get(yr);
      if (!cell) {
        cell = { sum: 0, days: 0 };
        monthPrecipByYM[m].set(yr, cell);
      }
      cell.sum += pr;
      cell.days++;
    }
  }

  const r1 = (v: number) => Math.round(v * 10) / 10;
  const months: MonthlyNormal[] = [];
  for (let m = 0; m < 12; m++) {
    const tMean = cntMean[m] ? sumMean[m] / cntMean[m] : 0;
    const tMax = cntMax[m] ? sumMax[m] / cntMax[m] : tMean;
    const tMin = cntMin[m] ? sumMin[m] / cntMin[m] : tMean;
    const ymVals = [...monthPrecipByYM[m].values()].filter((v) => v.days >= 20);
    const precipMm = ymVals.length ? ymVals.reduce((a, b) => a + b.sum, 0) / ymVals.length : 0;
    months.push({
      month: m + 1,
      tMean: r1(tMean),
      tMax: r1(tMax),
      tMin: r1(tMin),
      precipMm: r1(precipMm),
    });
  }

  const annualTempC = r1(months.reduce((a, x) => a + x.tMean, 0) / 12);
  const annualPrecipMm = Math.round(months.reduce((a, x) => a + x.precipMm, 0));
  const temps = months.map((x) => x.tMean);
  const tempRangeC = r1(Math.max(...temps) - Math.min(...temps));
  let wettestMonth = 1;
  let driestMonth = 1;
  for (const x of months) {
    if (x.precipMm > months[wettestMonth - 1].precipMm) wettestMonth = x.month;
    if (x.precipMm < months[driestMonth - 1].precipMm) driestMonth = x.month;
  }

  return {
    period: `${ARCHIVE_START.slice(0, 4)}–${ARCHIVE_END.slice(0, 4)}`,
    years: yearsSeen.size || 10,
    elevation: numOrNull(j.elevation),
    months,
    annualTempC,
    annualPrecipMm,
    tempRangeC,
    wettestMonth,
    driestMonth,
  };
}

async function getCached<T>(
  map: Map<string, CacheBox<T>>,
  inflight: Map<string, Promise<T>>,
  key: string,
  ttlMs: number,
  loader: () => Promise<T>,
): Promise<{ data: T; hit: boolean; stale: boolean; fetchedAt: number; error?: string }> {
  const existing = map.get(key);
  if (existing && Date.now() - existing.at < ttlMs) {
    return { data: existing.data, hit: true, stale: false, fetchedAt: existing.at };
  }
  let p = inflight.get(key);
  if (!p) {
    p = loader()
      .then((data) => {
        setLRU(map, key, data);
        return data;
      })
      .finally(() => inflight.delete(key));
    inflight.set(key, p);
  }
  try {
    const data = await p;
    return { data, hit: false, stale: false, fetchedAt: Date.now() };
  } catch (err: any) {
    const msg = String(err?.message ?? err);
    if (existing) return { data: existing.data, hit: true, stale: true, fetchedAt: existing.at, error: msg };
    throw err;
  }
}

function parseCoord(v: string | null, lo: number, hi: number): number {
  const n = Number(v);
  if (v === null || !Number.isFinite(n) || n < lo || n > hi) throw new Error(`invalid coordinate ${v}`);
  return n;
}

/** Quantize to 0.05° (~5.5 km) for high cache hit rate without sacrificing microclimate accuracy. */
const snapKey = (lat: number, lon: number) => `${(Math.round(lat * 20) / 20).toFixed(2)},${(Math.round(lon * 20) / 20).toFixed(2)}`;

export async function handleClimate(name: string, url: URL, res: ServerResponse, req: IncomingMessage): Promise<boolean> {
  if (name !== 'climate') return false;
  const sendJson = (status: number, obj: unknown, extraHeaders?: Record<string, string>) => {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    if (extraHeaders) {
      for (const [k, v] of Object.entries(extraHeaders)) res.setHeader(k, v);
    }
    const body = Buffer.from(JSON.stringify(obj));
    endCompressed(req, res, 'application/json; charset=utf-8', body, 4).catch((err) => {
      console.error(`[api] climate compression failed: ${(err as Error).message}`);
      res.destroy(err as Error);
    });
  };

  let lat: number;
  let lon: number;
  try {
    lat = parseCoord(url.searchParams.get('lat'), -89.9, 89.9);
    lon = parseCoord(url.searchParams.get('lon'), -180, 180);
  } catch (e: any) {
    sendJson(400, { error: String(e?.message ?? e) });
    return true;
  }

  const latR = Math.round(lat * 1000) / 1000;
  const lonR = Math.round(lon * 1000) / 1000;
  const key = snapKey(latR, lonR);

  const [curRes, normRes] = await Promise.allSettled([
    getCached(currentCache, inflightCurrent, `c:${key}`, CURRENT_TTL_MS, () => fetchCurrent(latR, lonR)),
    getCached(normalsCache, inflightNormals, `n:${key}`, NORMALS_TTL_MS, () => fetchNormals(latR, lonR)),
  ]);

  const current = curRes.status === 'fulfilled' ? curRes.value : null;
  const normals = normRes.status === 'fulfilled' ? normRes.value : null;
  const curErr = curRes.status === 'rejected' ? String(curRes.reason?.message ?? curRes.reason) : current?.error;
  const normErr = normRes.status === 'rejected' ? String(normRes.reason?.message ?? normRes.reason) : normals?.error;

  if (!current && !normals) {
    console.warn(`[api] climate (${latR},${lonR}): ${curErr || normErr}`);
    sendJson(502, { error: curErr || normErr || 'Open-Meteo unavailable' });
    return true;
  }

  const stale = Boolean(current?.stale || normals?.stale);
  const fetchedAt = current?.fetchedAt ?? normals?.fetchedAt ?? Date.now();
  sendJson(
    200,
    {
      lat: latR,
      lon: lonR,
      fetchedAt,
      stale,
      cache: {
        current: current ? (current.hit ? 'HIT' : 'MISS') : 'ERR',
        normals: normals ? (normals.hit ? 'HIT' : 'MISS') : 'ERR',
      },
      current: current?.data ?? null,
      normals: normals?.data ?? null,
      errors: curErr || normErr ? { current: curErr ?? null, normals: normErr ?? null } : null,
    },
    {
      'X-Fetched-At': String(fetchedAt),
      'X-Stale': stale ? '1' : '0',
      'X-Cache': current?.hit && normals?.hit ? 'HIT' : 'MISS',
      'Access-Control-Expose-Headers': 'X-Fetched-At, X-Stale, X-Cache',
    },
  );
  return true;
}
