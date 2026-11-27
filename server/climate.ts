/**
 * Live weather + 12-month ERA5 climatogram gateway backed by Open-Meteo (key-less, real scientific data).
 *
 * Route: /api/climate?lat=<deg>&lon=<deg>
 *  - Live current conditions: Open-Meteo Forecast API (15 min in-memory TTL cache)
 *  - 12-month normals (2015–2024 ERA5 reanalysis): Open-Meteo Archive API. A finished historical period never
 *    changes, so normals are kept on disk without expiry (`.cache/era5/<cell>.json`, override with ATLAS_ERA5_DIR)
 *    and survive restarts: each 0.05° cell costs one archive request, ever. The archive has a per-IP daily quota.
 *
 * Live weather is cached in memory only (LRU).
 * Honesty rule: if an upstream fails, returns the last cached copy with `stale: true`; if never cached, the field
 * is null and `codes` says why ('quota' | 'unreachable' | 'upstream') so the UI can explain it in the user's
 * language. Nothing is ever synthesised.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { endCompressed } from './compress';

const UA = 'OrbitalAtlas/1.0 (climatology gateway; contact via repo)';
const CURRENT_TTL_MS = 15 * 60_000;
const MAX_CACHE = 400;
const ARCHIVE_START = '2015-01-01';
const ARCHIVE_END = '2024-12-31';
const PERIOD = `${ARCHIVE_START.slice(0, 4)}–${ARCHIVE_END.slice(0, 4)}`;
const NORMALS_FORMAT = 1;
/** ERA5 normals on disk. Default: <cache dir>/era5 (ATLAS_CACHE_DIR or .cache). QA probes point it at the real one. */
const CACHE_DIR = path.resolve(process.cwd(), process.env.ATLAS_CACHE_DIR ?? '.cache');
const ERA5_DIR = path.resolve(process.cwd(), process.env.ATLAS_ERA5_DIR ?? path.join(process.env.ATLAS_CACHE_DIR ?? '.cache', 'era5'));
/** Proactive daily outgoing ERA5 archive call cap (persisted outside ERA5_DIR so cell listings stay clean). */
const ERA5_DAILY_LIMIT = (() => {
  const raw = process.env.ATLAS_ERA5_DAILY_LIMIT;
  if (raw === undefined || raw === '') return 400;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 400;
})();
const QUOTA_STATE_FILE = path.join(CACHE_DIR, 'era5-quota.state');
/** API origins (overridable so scripts/verify_server.mjs can stand in a local upstream that answers 429). */
const ARCHIVE_ORIGIN = process.env.ATLAS_OPEN_METEO_ARCHIVE ?? 'https://archive-api.open-meteo.com';
const FORECAST_ORIGIN = process.env.ATLAS_OPEN_METEO_FORECAST ?? 'https://api.open-meteo.com';

/** Why an upstream gave no data: quota exhausted (HTTP 429), not reachable (network, timeout, 5xx), or other. */
export type UpstreamCode = 'quota' | 'unreachable' | 'upstream';
class UpstreamError extends Error {
  constructor(
    message: string,
    readonly code: UpstreamCode,
    /** Epoch ms after which a retry can succeed (quota windows), else null. */
    readonly retryAt: number | null = null,
  ) {
    super(message);
  }
}
const codeOf = (e: unknown): UpstreamCode => (e instanceof UpstreamError ? e.code : 'upstream');

/** Open-Meteo names the exhausted window in its 429 reason ("Daily / Hourly / Minutely API request limit exceeded"). */
function quotaRetryAt(reason: string, now = Date.now()): number {
  if (/daily/i.test(reason)) {
    const d = new Date(now);
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
  }
  if (/hourly/i.test(reason)) return (Math.floor(now / 3600_000) + 1) * 3600_000;
  if (/minutely/i.test(reason)) return now + 60_000;
  return now + 10 * 60_000;
}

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
const inflightNormals = new Map<string, Promise<{ data: ClimateNormals; hit: boolean }>>();
/** Set by an archive 429 or daily budget cap: every cell waits for the quota window instead of re-asking per click. */
let normalsBlocked: UpstreamError | null = null;
let currentBlocked: UpstreamError | null = null;
/** Keep the longest open quota window (a later, shorter 429 must not shorten a daily block). */
const widerBlock = (cur: UpstreamError | null, e: UpstreamError) => (cur && Date.now() < cur.retryAt! && cur.retryAt! >= e.retryAt! ? cur : e);
const blocked = (b: UpstreamError | null) => !!b && Date.now() < b.retryAt!;

interface Era5DailyState {
  day: string;
  count: number;
  blockedUntil: number | null;
}

const utcDay = (now = Date.now()) => new Date(now).toISOString().slice(0, 10);
const nextUtcMidnight = (now = Date.now()) => {
  const d = new Date(now);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
};

let quotaState: Era5DailyState | null = null;
let quotaLoadP: Promise<Era5DailyState> | null = null;
let quotaSaveChain: Promise<void> = Promise.resolve();
const MAX_INFLIGHT = 24;

async function loadQuotaState(): Promise<Era5DailyState> {
  const today = utcDay();
  if (quotaState) {
    if (quotaState.day !== today) quotaState = { day: today, count: 0, blockedUntil: null };
    return quotaState;
  }
  quotaLoadP ??= (async () => {
    try {
      const txt = await readFile(QUOTA_STATE_FILE, 'utf8');
      const j = JSON.parse(txt);
      if (j && j.day === today && typeof j.count === 'number' && Number.isFinite(j.count) && j.count >= 0) {
        const bu = typeof j.blockedUntil === 'number' && Number.isFinite(j.blockedUntil) && j.blockedUntil > Date.now() ? j.blockedUntil : null;
        quotaState = { day: today, count: Math.floor(j.count), blockedUntil: bu };
        return quotaState;
      }
    } catch {
      /* missing or unreadable state: start clean for today */
    }
    quotaState = { day: today, count: 0, blockedUntil: null };
    return quotaState;
  })().finally(() => {
    quotaLoadP = null;
  });
  return quotaLoadP;
}

/** Hydrate persisted ERA5 daily quota at module load so /api/health is accurate immediately after restart. */
void loadQuotaState();

function saveQuotaState(): Promise<void> {
  // Serialize disk writes and always persist the latest in-memory snapshot to prevent out-of-order renames.
  const run = quotaSaveChain.then(async () => {
    if (!quotaState) return;
    const snap = JSON.stringify(quotaState);
    await mkdir(CACHE_DIR, { recursive: true });
    const tmp = `${QUOTA_STATE_FILE}.${process.pid}.${randomUUID()}.tmp`;
    try {
      await writeFile(tmp, snap);
      await rename(tmp, QUOTA_STATE_FILE);
    } catch (e) {
      await unlink(tmp).catch(() => {});
      throw e;
    }
  });
  quotaSaveChain = run.catch(() => {});
  return run;
}

export function era5QuotaStatus() {
  const today = utcDay();
  const st = quotaState && quotaState.day === today ? quotaState : null;
  const blockedUntil = Math.max(
    normalsBlocked && Date.now() < (normalsBlocked.retryAt ?? 0) ? normalsBlocked.retryAt! : 0,
    st?.blockedUntil && Date.now() < st.blockedUntil ? st.blockedUntil : 0,
  );
  return {
    day: today,
    dailyUsed: st?.count ?? 0,
    dailyLimit: ERA5_DAILY_LIMIT,
    blockedUntil: blockedUntil || null,
  };
}

function setLRU<T>(map: Map<string, CacheBox<T>>, key: string, data: T) {
  if (map.has(key)) map.delete(key);
  map.set(key, { at: Date.now(), data });
  if (map.size > MAX_CACHE) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
}

async function getJson(url: string, timeoutMs = 18_000): Promise<any> {
  const host = new URL(url).host;
  let lastErr: UpstreamError | null = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      let r: Response;
      try {
        r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: ctrl.signal });
      } catch (e: any) {
        throw new UpstreamError(e?.name === 'AbortError' ? `timeout from ${host}` : `${host} unreachable: ${e?.message ?? e}`, 'unreachable');
      }
      if (!r.ok) {
        const txt = await r.text().catch(() => '');
        let reason = txt.slice(0, 140);
        try {
          reason = String(JSON.parse(txt).reason ?? reason);
        } catch {
          /* not JSON: keep the raw text */
        }
        const msg = `${r.status} ${r.statusText} from ${host}${reason ? `: ${reason}` : ''}`;
        // A quota answer will not change on retry.
        if (r.status === 429) throw new UpstreamError(msg, 'quota', quotaRetryAt(reason));
        throw new UpstreamError(msg, r.status >= 500 ? 'unreachable' : 'upstream');
      }
      // The body streams after the headers: a timeout or reset while reading it is still "unreachable".
      let body: string;
      try {
        body = await r.text();
      } catch (e: any) {
        throw new UpstreamError(e?.name === 'AbortError' ? `timeout reading ${host}` : `${host} connection lost: ${e?.message ?? e}`, 'unreachable');
      }
      try {
        return JSON.parse(body);
      } catch {
        throw new UpstreamError(`invalid JSON from ${host}`, 'upstream');
      }
    } catch (e) {
      const err = e instanceof UpstreamError ? e : new UpstreamError(String((e as Error)?.message ?? e), 'upstream');
      if (err.code !== 'unreachable' || attempt === 1) throw err;
      lastErr = err;
      await new Promise((res) => setTimeout(res, 450));
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr!;
}

const numOrNull = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

async function fetchCurrent(lat: number, lon: number): Promise<CurrentWeather> {
  const url =
    `${FORECAST_ORIGIN}/v1/forecast?latitude=${lat}&longitude=${lon}` +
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
    `${ARCHIVE_ORIGIN}/v1/archive?latitude=${lat}&longitude=${lon}` +
    `&start_date=${ARCHIVE_START}&end_date=${ARCHIVE_END}` +
    `&daily=temperature_2m_mean,temperature_2m_max,temperature_2m_min,precipitation_sum&timezone=GMT`;
  const j = await getJson(url, 22_000);
  const d = j.daily;
  const times: string[] = d?.time ?? [];
  const tMeans: (number | null)[] = d?.temperature_2m_mean ?? [];
  const tMaxs: (number | null)[] = d?.temperature_2m_max ?? [];
  const tMins: (number | null)[] = d?.temperature_2m_min ?? [];
  const precs: (number | null)[] = d?.precipitation_sum ?? [];
  if (!times.length) throw new UpstreamError('empty ERA5 archive series from open-meteo', 'upstream');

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
    period: PERIOD,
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
): Promise<{ data: T; hit: boolean; stale: boolean; fetchedAt: number; error?: string; code?: UpstreamCode; retryAt?: number | null }> {
  const existing = map.get(key);
  if (existing && Date.now() - existing.at < ttlMs) {
    map.delete(key); // true LRU touch
    map.set(key, existing);
    return { data: existing.data, hit: true, stale: false, fetchedAt: existing.at };
  }
  let p = inflight.get(key);
  if (!p) {
    if (inflight.size >= MAX_INFLIGHT) {
      throw new UpstreamError('Too many concurrent climate requests', 'upstream');
    }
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
    if (existing) return { data: existing.data, hit: true, stale: true, fetchedAt: existing.at, error: msg, code: codeOf(err), retryAt: err instanceof UpstreamError ? err.retryAt : null };
    throw err;
  }
}

const era5File = (key: string) => path.join(ERA5_DIR, `${key.replace(',', '_')}.json`);
/** Normals of a cell from disk, or null if never fetched. A damaged file is reported and fetched again. */
async function readNormals(key: string): Promise<ClimateNormals | null> {
  const file = era5File(key);
  let txt: string;
  try {
    txt = await readFile(file, 'utf8');
  } catch (e: any) {
    // Missing → never fetched. Locked / unreadable → reported here and fetched again (the live answer is valid).
    if (e?.code !== 'ENOENT') console.error(`[api] cannot read ERA5 cache ${file}: ${e?.message ?? e}`);
    return null;
  }
  try {
    const j = JSON.parse(txt);
    const d = j?.data;
    const fin = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
    const monthsOk =
      Array.isArray(d?.months) && d.months.length === 12 && d.months.every((m: any, i: number) => m?.month === i + 1 && fin(m.tMean) && fin(m.tMax) && fin(m.tMin) && fin(m.precipMm));
    if (j?.format !== NORMALS_FORMAT || d?.period !== PERIOD || !monthsOk || ![d.annualTempC, d.annualPrecipMm, d.tempRangeC, d.wettestMonth, d.driestMonth].every(fin))
      throw new Error('unexpected format');
    return j.data as ClimateNormals;
  } catch (e: any) {
    console.error(`[api] ERA5 cache ${file} is damaged (${e?.message ?? e}); fetching it again`);
    return null;
  }
}

async function writeNormals(key: string, data: ClimateNormals) {
  const file = era5File(key);
  await mkdir(ERA5_DIR, { recursive: true });
  // Write-then-rename so a crash mid-write never leaves a torn file.
  // Unique temp name: several servers may share this directory (QA probes do).
  const tmp = `${file}.${process.pid}.${randomUUID()}.tmp`;
  try {
    await writeFile(tmp, JSON.stringify({ format: NORMALS_FORMAT, savedAt: new Date().toISOString(), data }));
    await rename(tmp, file);
  } catch (e) {
    await unlink(tmp).catch(() => {});
    throw e;
  }
}

/** ERA5 normals of a 0.05° cell: memory → disk (no expiry: the period is closed) → Open-Meteo archive. */
function getNormals(key: string, lat: number, lon: number): Promise<{ data: ClimateNormals; hit: boolean }> {
  const mem = normalsCache.get(key);
  if (mem) {
    setLRU(normalsCache, key, mem.data);
    return Promise.resolve({ data: mem.data, hit: true });
  }
  let p = inflightNormals.get(key);
  if (!p) {
    if (inflightNormals.size >= MAX_INFLIGHT) {
      return Promise.reject(new UpstreamError('Too many concurrent climate archive requests', 'upstream'));
    }
    p = (async () => {
      const disk = await readNormals(key);
      if (disk) return { data: disk, hit: true };
      if (blocked(normalsBlocked)) throw normalsBlocked;
      const qs = await loadQuotaState();
      if (qs.blockedUntil && Date.now() < qs.blockedUntil) {
        const e = new UpstreamError('ERA5 archive quota exhausted until 00:00 UTC', 'quota', qs.blockedUntil);
        normalsBlocked = widerBlock(normalsBlocked, e);
        throw normalsBlocked;
      }
      if (qs.count >= ERA5_DAILY_LIMIT) {
        const midnight = nextUtcMidnight();
        qs.blockedUntil = midnight;
        void saveQuotaState().catch((err) => console.warn(`[api] could not save ERA5 quota state: ${(err as Error)?.message ?? err}`));
        const e = new UpstreamError(`ERA5 daily quota protection limit reached (${ERA5_DAILY_LIMIT}/day)`, 'quota', midnight);
        normalsBlocked = widerBlock(normalsBlocked, e);
        throw normalsBlocked;
      }
      qs.count++;
      void saveQuotaState().catch((err) => console.warn(`[api] could not save ERA5 quota state: ${(err as Error)?.message ?? err}`));
      try {
        const data = await fetchNormals(lat, lon);
        await writeNormals(key, data).catch((e) => console.error(`[api] could not save ERA5 normals ${era5File(key)}: ${e?.message ?? e}`));
        return { data, hit: false };
      } catch (e) {
        if (e instanceof UpstreamError && e.code === 'quota') {
          normalsBlocked = widerBlock(normalsBlocked, e);
          if (e.retryAt) {
            const cur = await loadQuotaState();
            cur.blockedUntil = Math.max(cur.blockedUntil ?? 0, e.retryAt);
            void saveQuotaState().catch(() => {});
          }
        }
        throw e;
      }
    })()
      .then((r) => {
        setLRU(normalsCache, key, r.data);
        return r;
      })
      .finally(() => inflightNormals.delete(key));
    inflightNormals.set(key, p);
  }
  return p;
}

function parseCoord(v: string | null, lo: number, hi: number): number {
  if (v === null || v.trim() === '') throw new Error(`invalid coordinate ${v}`);
  const n = Number(v);
  if (!Number.isFinite(n) || n < lo || n > hi) throw new Error(`invalid coordinate ${v}`);
  return n;
}

/** Quantize to 0.05° (~5.5 km) for high cache hit rate without sacrificing microclimate accuracy. */
const snapKey = (lat: number, lon: number) => `${(Math.round(lat * 20) / 20).toFixed(2)},${(Math.round(lon * 20) / 20).toFixed(2)}`;

export async function handleClimate(name: string, url: URL, res: ServerResponse, req: IncomingMessage): Promise<boolean> {
  if (name !== 'climate') return false;
  const sendJson = (status: number, obj: unknown, extraHeaders?: Record<string, string>) => {
    if (res.destroyed || res.writableEnded) return;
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
    getCached(currentCache, inflightCurrent, `c:${key}`, CURRENT_TTL_MS, async () => {
      if (blocked(currentBlocked)) throw currentBlocked;
      try {
        return await fetchCurrent(latR, lonR);
      } catch (e) {
        if (e instanceof UpstreamError && e.code === 'quota') currentBlocked = widerBlock(currentBlocked, e);
        throw e;
      }
    }),
    getNormals(key, latR, lonR),
  ]);

  const current = curRes.status === 'fulfilled' ? curRes.value : null;
  const normals = normRes.status === 'fulfilled' ? normRes.value : null;
  const curErr = curRes.status === 'rejected' ? String(curRes.reason?.message ?? curRes.reason) : current?.error;
  const normErr = normRes.status === 'rejected' ? String(normRes.reason?.message ?? normRes.reason) : null;
  const codes = {
    current: curRes.status === 'rejected' ? codeOf(curRes.reason) : current?.code ?? null,
    normals: normRes.status === 'rejected' ? codeOf(normRes.reason) : null,
  };
  const retryAt = {
    current: curRes.status === 'rejected' ? (curRes.reason instanceof UpstreamError ? curRes.reason.retryAt : null) : current?.retryAt ?? null,
    normals: normRes.status === 'rejected' && normRes.reason instanceof UpstreamError ? normRes.reason.retryAt : null,
  };

  if (!current && !normals) {
    console.warn(`[api] climate (${latR},${lonR}): ${curErr || normErr}`);
    sendJson(502, { error: curErr || normErr || 'Open-Meteo unavailable', codes, retryAt });
    return true;
  }
  if (normErr) console.warn(`[api] ERA5 normals (${latR},${lonR}): ${normErr}`);

  const stale = Boolean(current?.stale);
  const fetchedAt = current?.fetchedAt ?? Date.now();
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
      codes,
      retryAt,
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
