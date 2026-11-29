/**
 * ORBITAL ATLAS live-data gateway.
 *
 * Every feed is a real, key-less upstream. The gateway exists to:
 *  - respect upstream rate limits (CelesTrak 2h rule, LL2 15 req/h, OpenSky credits) with TTL + disk cache,
 *  - trim very large payloads (NOAA real-time solar wind is ~3 MB) to what the UI draws,
 *  - proxy endpoints without CORS (JPL, SDO imagery).
 *
 * Honesty rule: if an upstream fails we serve the last good copy with `stale: true` and its real fetch
 * time; if we have never had data we return 502 with the upstream error. Nothing is ever synthesised.
 */
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { endCompressed } from './compress';
import { handlePlace } from './place';
import { era5QuotaStatus, handleClimate } from './climate';
import { handleHuman } from './human';
import { handleImage } from './media';
import { fetchVisibleDayClouds } from './clouds';
import { fetchDeepCraft, fetchFlybys } from './deepspace';
import { fetchSolarComets, fetchSolarProbes } from './solar';
import { checkRateLimit } from './ratelimit';
import { applySecurityHeaders } from './security';
import sharp from 'sharp';

/**
 * Smaller copies of the cloud maps for lower quality tiers (?w=2048 / 4096): a phone neither needs nor can cheaply
 * decode and hold the 8192 px IR mosaic. Made once per upstream refresh and kept in memory (keyed by fetch time).
 */
const CLOUD_WIDTHS = new Set([2048, 4096]);
const scaled = new Map<string, { fetchedAt: number; body: Promise<Buffer> }>();
function scaledCloud(name: string, entry: Entry, width: number): Promise<Buffer> {
  const key = `${name}@${width}`;
  const hit = scaled.get(key);
  if (hit && hit.fetchedAt === entry.fetchedAt) return hit.body;
  const body = sharp(entry.body).resize({ width, withoutEnlargement: true, kernel: 'lanczos3' }).jpeg({ quality: 88, mozjpeg: true }).toBuffer();
  scaled.set(key, { fetchedAt: entry.fetchedAt, body });
  body.catch(() => scaled.get(key)?.body === body && scaled.delete(key));
  return body;
}

const STARTED_AT = Date.now();
const EXPENSIVE_ROUTES = new Set(['climate', 'geocode', 'reverse', 'sitewx', 'cable', 'flag', 'img']);

// ATLAS_CACHE_DIR lets tests run against a copy without writing to the real cache.
const CACHE_DIR = path.resolve(process.cwd(), process.env.ATLAS_CACHE_DIR ?? '.cache');
const UA = 'OrbitalAtlas/1.0 (live dashboard; contact via repo)';

type Kind = 'json' | 'text' | 'binary';

interface Feed {
  url?: string | (() => string);
  ttl: number; // seconds
  kind: Kind;
  contentType?: string;
  transform?: (body: any) => any;
  timeout?: number;
  /** Custom async upstream handler (returns raw buffer + content-type). */
  fetch?: () => Promise<{ body: Buffer; contentType: string }>;
  /** Optional format version: mismatch against disk cache triggers a clean upstream refresh. */
  version?: number;
  /** Upstream answered with a non-2xx body that still means "your cached copy is current". */
  notModified?: (status: number, text: string) => boolean;
}

interface Entry {
  fetchedAt: number;
  body: Buffer;
  contentType: string;
  version?: number;
}

const MIN = 60;
const decodeEntities = (t: string) =>
  t.replace(/&amp;/g, '&').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
const HOUR = 3600;

const lastHours = (rows: any[], hours: number, key = 'time_tag') => {
  const cutoff = Date.now() - hours * HOUR * 1000;
  return rows.filter((r) => Date.parse(r[key].endsWith('Z') ? r[key] : r[key] + 'Z') >= cutoff);
};

const FEEDS: Record<string, Feed> = {
  // --- Orbits ----------------------------------------------------------
  tle: {
    url: 'https://celestrak.org/NORAD/elements/gp.php?GROUP=active&FORMAT=tle',
    ttl: 2 * HOUR + 5 * MIN,
    kind: 'text',
    timeout: 60_000,
    notModified: (s, t) => s === 403 && /has not updated/i.test(t),
  },
  // --- Earth -----------------------------------------------------------
  quakes: {
    url: 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_week.geojson',
    ttl: MIN,
    kind: 'json',
    transform: (j) => ({
      generated: j.metadata.generated,
      features: j.features.filter((f: any) => f.geometry?.coordinates && f.properties?.mag != null).map((f: any) => ({
        id: f.id,
        mag: f.properties.mag,
        place: f.properties.place,
        time: f.properties.time,
        tsunami: f.properties.tsunami,
        alert: f.properties.alert,
        sig: f.properties.sig,
        felt: f.properties.felt,
        url: f.properties.url,
        lon: f.geometry.coordinates[0],
        lat: f.geometry.coordinates[1],
        depth: f.geometry.coordinates[2],
      })),
    }),
  },
  events: {
    url: 'https://eonet.gsfc.nasa.gov/api/v3/events?status=open',
    ttl: 15 * MIN,
    kind: 'json',
    timeout: 45_000,
    // EONET keeps thousands of wildfires "open" long after their last report. Keep fires reported in the
    // last 21 days; keep every open storm, volcano and ice event (their cadence is slower).
    transform: (j) => ({
      events: j.events
        .filter((e: any) => {
          const last = Date.parse(e.geometry?.at(-1)?.date ?? 0);
          const age = Date.now() - last;
          const cat = e.categories?.[0]?.id;
          // EONET leaves events "open" long after the last report. Keep recent ones only.
          if (cat === 'wildfires') return age < 21 * 24 * HOUR * 1000;
          if (cat === 'volcanoes') return age < 365 * 24 * HOUR * 1000;
          return true;
        })
        .map((e: any) => ({
        id: e.id,
        title: decodeEntities(e.title),
        category: e.categories?.[0]?.id,
        categoryTitle: e.categories?.[0]?.title,
        source: e.sources?.[0]?.url ?? null,
        geometry: (e.geometry ?? [])
          .filter((g: any) => g.type === 'Point')
          .map((g: any) => ({
            date: g.date,
            lon: g.coordinates[0],
            lat: g.coordinates[1],
            magnitude: g.magnitudeValue,
            unit: g.magnitudeUnit,
          })),
      })),
    }),
  },
  clouds: {
    url: 'https://clouds.matteason.co.uk/images/8192x4096/clouds.jpg',
    ttl: HOUR,
    kind: 'binary',
    contentType: 'image/jpeg',
    timeout: 60_000,
  },
  'clouds-day': {
    fetch: fetchVisibleDayClouds,
    ttl: 6 * HOUR,
    kind: 'binary',
    contentType: 'image/jpeg',
    version: 3,
  },
  aircraft: {
    url: 'https://opensky-network.org/api/states/all',
    ttl: 15 * MIN, // anonymous quota: 400 credits/day, 4 per global call
    kind: 'json',
    timeout: 45_000,
    transform: (j) => {
      // Compact columnar payload: [icao24, callsign, country, lon, lat, baroAlt(m), velocity(m/s), track(deg), vrate]
      const rows = (j.states ?? []).filter((s: any[]) => s[5] != null && s[6] != null && !s[8]);
      return {
        time: j.time,
        states: rows.map((s: any[]) => [
          s[0],
          (s[1] ?? '').trim(),
          s[2],
          +s[5].toFixed(4),
          +s[6].toFixed(4),
          Math.round(s[7] ?? s[13] ?? 0),
          Math.round(s[9] ?? 0),
          Math.round(s[10] ?? 0),
          +(s[11] ?? 0).toFixed(1),
        ]),
      };
    },
  },
  // --- Space weather ---------------------------------------------------
  aurora: {
    url: 'https://services.swpc.noaa.gov/json/ovation_aurora_latest.json',
    ttl: 5 * MIN,
    kind: 'json',
    transform: (j) => {
      // 360 x 181 grid, lon 0..359, lat -90..90 -> Uint8 values in row-major (lat, lon)
      const grid = new Array(360 * 181).fill(0);
      for (const [lon, lat, v] of j.coordinates) grid[(lat + 90) * 360 + lon] = v;
      return { observed: j['Observation Time'], forecast: j['Forecast Time'], width: 360, height: 181, grid };
    },
  },
  kp: {
    url: 'https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json',
    ttl: 10 * MIN,
    kind: 'json',
  },
  kpForecast: {
    url: 'https://services.swpc.noaa.gov/products/noaa-planetary-k-index-forecast.json',
    ttl: 30 * MIN,
    kind: 'json',
  },
  wind: {
    url: 'https://services.swpc.noaa.gov/json/rtsw/rtsw_wind_1m.json',
    ttl: MIN,
    kind: 'json',
    transform: (rows: any[]) =>
      lastHours(rows.filter((r) => r.active), 6).map((r) => ({
        t: r.time_tag,
        speed: r.proton_speed,
        density: r.proton_density,
        temp: r.proton_temperature,
      })),
  },
  mag: {
    url: 'https://services.swpc.noaa.gov/json/rtsw/rtsw_mag_1m.json',
    ttl: MIN,
    kind: 'json',
    transform: (rows: any[]) =>
      lastHours(rows.filter((r) => r.active), 6).map((r) => ({ t: r.time_tag, bt: r.bt, bz: r.bz_gsm })),
  },
  xrays: {
    url: 'https://services.swpc.noaa.gov/json/goes/primary/xrays-1-day.json',
    ttl: MIN,
    kind: 'json',
    transform: (rows: any[]) =>
      rows.filter((r) => r.energy === '0.1-0.8nm').map((r) => ({ t: r.time_tag, flux: r.flux })),
  },
  flares: {
    url: 'https://services.swpc.noaa.gov/json/goes/primary/xray-flares-7-day.json',
    ttl: 5 * MIN,
    kind: 'json',
  },
  scales: {
    url: 'https://services.swpc.noaa.gov/products/noaa-scales.json',
    ttl: 5 * MIN,
    kind: 'json',
  },
  // --- Space ------------------------------------------------------------
  news: {
    url: 'https://api.spaceflightnewsapi.net/v4/articles/?limit=30&ordering=-published_at',
    ttl: 5 * MIN,
    kind: 'json',
    transform: (j) =>
      j.results.map((a: any) => ({
        id: a.id,
        title: a.title,
        url: a.url,
        site: a.news_site,
        published: a.published_at,
        image: a.image_url,
        summary: a.summary,
      })),
  },
  launches: {
    url: 'https://ll.thespacedevs.com/2.3.0/launches/upcoming/?limit=25&mode=detailed',
    ttl: 30 * MIN, // LL2 anonymous limit is 15 requests / hour
    kind: 'json',
    timeout: 30_000,
    transform: (j) =>
      j.results.map((l: any) => ({
        id: l.id,
        name: l.name,
        net: l.net,
        windowStart: l.window_start,
        status: l.status?.abbrev,
        statusName: l.status?.name,
        provider: l.launch_service_provider?.name,
        rocket: l.rocket?.configuration?.full_name ?? l.rocket?.configuration?.name,
        mission: l.mission?.name ?? null,
        missionType: l.mission?.type ?? null,
        orbit: l.mission?.orbit?.abbrev ?? null,
        description: l.mission?.description ?? null,
        pad: l.pad?.name,
        location: l.pad?.location?.name,
        lat: l.pad?.latitude != null ? Number(l.pad.latitude) : null,
        lon: l.pad?.longitude != null ? Number(l.pad.longitude) : null,
        image: l.image?.thumbnail_url ?? l.image?.image_url ?? null,
        webcast: l.webcast_live,
        probability: l.probability,
      })),
  },
  crew: {
    url: 'https://ll.thespacedevs.com/2.3.0/astronauts/?in_space=true&limit=40&mode=detailed',
    ttl: 6 * HOUR,
    kind: 'json',
    timeout: 30_000,
    // LL2 lists non-human "astronauts" (Starman, Laika) as in space; keep people only.
    transform: (j) =>
      j.results.filter((a: any) => a.type?.name !== 'Non-Human').map((a: any) => ({
        id: a.id,
        name: a.name,
        agency: a.agency?.abbrev ?? a.agency?.name,
        nationality: a.nationality?.map((n: any) => n.nationality_name ?? n.name).join(', ') ?? null,
        image: a.image?.thumbnail_url ?? null,
        lastFlight: a.last_flight,
        firstFlight: a.first_flight,
        flights: a.flights_count,
        timeInSpace: a.time_in_space,
      })),
  },
  neo: {
    url: 'https://ssd-api.jpl.nasa.gov/cad.api?dist-max=0.05&date-min=now&date-max=%2B60&sort=date&diameter=true&fullname=true',
    ttl: 6 * HOUR,
    kind: 'json',
    transform: (j) => {
      const idx = Object.fromEntries((j.fields ?? []).map((f: string, i: number) => [f, i]));
      return (j.data ?? []).map((r: string[]) => ({
        des: r[idx.des],
        name: r[idx.fullname]?.trim(),
        date: r[idx.cd],
        distAu: Number(r[idx.dist]),
        vRel: Number(r[idx.v_rel]),
        h: r[idx.h] != null ? Number(r[idx.h]) : null,
        diameter: r[idx.diameter] != null ? Number(r[idx.diameter]) : null,
      }));
    },
  },
};

// This week's asteroid flybys (JPL CAD) with real Horizons trajectories, and the L1/L2 spacecraft orbits.
FEEDS.flybys = { ttl: 6 * HOUR, kind: 'json', fetch: fetchFlybys, version: 1 };
FEEDS.deep = { ttl: 12 * HOUR, kind: 'json', fetch: fetchDeepCraft, version: 1 };
// Solar System deep-space spacecraft ephemerides (Horizons) and active comets (Horizons + SBDB).
FEEDS['solar-probes'] = { ttl: 12 * HOUR, kind: 'json', fetch: fetchSolarProbes, version: 1 };
FEEDS['solar-comets'] = { ttl: 12 * HOUR, kind: 'json', fetch: fetchSolarComets, version: 1 };

// Live solar imagery (NASA SDO), one feed per channel.
const SDO_CHANNELS: Record<string, string> = {
  '0171': 'AIA 171 Å · corona / coronal loops',
  '0193': 'AIA 193 Å · corona & hot flare plasma',
  '0304': 'AIA 304 Å · chromosphere / transition region',
  '0131': 'AIA 131 Å · flaring regions',
  HMIIC: 'HMI Intensitygram · visible surface & sunspots',
  HMIB: 'HMI Magnetogram · magnetic field',
};
for (const ch of Object.keys(SDO_CHANNELS)) {
  FEEDS[`sun-${ch}`] = {
    url: `https://sdo.gsfc.nasa.gov/assets/img/latest/latest_1024_${ch}.jpg`,
    ttl: 15 * MIN,
    kind: 'binary',
    contentType: 'image/jpeg',
    timeout: 45_000,
  };
}

const memory = new Map<string, Entry>();
const inflight = new Map<string, Promise<Entry>>();
const lastError = new Map<string, string>();
/** Negative cache: after an upstream failure, don't hit it again until this time (ms). */
const retryAt = new Map<string, number>();
const ERROR_BACKOFF = 2 * MIN * 1000;
const TLE_BACKOFF = 20 * MIN * 1000; // CelesTrak asks clients not to retry inside its 2 h window

async function readDisk(name: string, expectedVersion?: number): Promise<Entry | null> {
  const meta = path.join(CACHE_DIR, `${name}.meta.json`);
  if (!existsSync(meta)) return null;
  try {
    const m = JSON.parse(await readFile(meta, 'utf8'));
    if (expectedVersion !== undefined && m.version !== expectedVersion) return null;
    const body = await readFile(path.join(CACHE_DIR, `${name}.bin`));
    if (typeof m.fetchedAt !== 'number') return null;
    return { fetchedAt: m.fetchedAt, contentType: m.contentType, body, version: m.version };
  } catch (err) {
    console.warn(`[api] ignoring unreadable cache for ${name}: ${(err as Error).message}`);
    return null;
  }
}

async function writeDisk(name: string, e: Entry) {
  await mkdir(CACHE_DIR, { recursive: true });
  // Write-then-rename with unique temp names so concurrent processes never collide or leave torn cache files.
  const bin = path.join(CACHE_DIR, `${name}.bin`);
  const meta = path.join(CACHE_DIR, `${name}.meta.json`);
  const tag = `${process.pid}.${randomUUID()}.tmp`;
  const binTmp = `${bin}.${tag}`;
  const metaTmp = `${meta}.${tag}`;
  try {
    await writeFile(binTmp, e.body);
    await rename(binTmp, bin);
    await writeFile(metaTmp, JSON.stringify({ fetchedAt: e.fetchedAt, contentType: e.contentType, ...(e.version !== undefined ? { version: e.version } : {}) }));
    await rename(metaTmp, meta);
  } catch (err) {
    await unlink(binTmp).catch(() => {});
    await unlink(metaTmp).catch(() => {});
    throw err;
  }
}

async function fetchUpstream(feed: Feed, previous: Entry | null): Promise<Entry> {
  if (feed.fetch) {
    const { body, contentType } = await feed.fetch();
    return { fetchedAt: Date.now(), body, contentType, version: feed.version };
  }
  const url = typeof feed.url === 'function' ? feed.url() : feed.url!;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), feed.timeout ?? 20_000);
  try {
    const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: '*/*' }, signal: ctrl.signal });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      if (previous && feed.notModified?.(res.status, text)) {
        // Upstream says our copy is still the newest one; refresh its TTL window only.
        const e = { ...previous, fetchedAt: Date.now() };
        return e;
      }
      throw new Error(`${res.status} ${res.statusText} from ${new URL(url).host}${text ? `: ${text.slice(0, 160)}` : ''}`);
    }
    let body: Buffer;
    let contentType: string;
    if (feed.kind === 'binary') {
      body = Buffer.from(await res.arrayBuffer());
      contentType = feed.contentType ?? res.headers.get('content-type') ?? 'application/octet-stream';
      if (body.length < 1024) throw new Error(`suspiciously small binary (${body.length} B) from ${url}`);
    } else if (feed.kind === 'text') {
      const text = await res.text();
      body = Buffer.from(text);
      contentType = 'text/plain; charset=utf-8';
    } else {
      const json = await res.json();
      const data = feed.transform ? feed.transform(json) : json;
      body = Buffer.from(JSON.stringify(data));
      contentType = 'application/json; charset=utf-8';
    }
    if (feed.kind === 'text' && feed.transform) body = Buffer.from(feed.transform(body.toString()));
    return { fetchedAt: Date.now(), body, contentType };
  } finally {
    clearTimeout(timer);
  }
}

async function get(name: string): Promise<{ entry: Entry; stale: boolean; error?: string }> {
  const feed = FEEDS[name];
  let entry = memory.get(name) ?? (await readDisk(name, feed.version));
  if (entry) memory.set(name, entry);
  const fresh = entry && Date.now() - entry.fetchedAt < feed.ttl * 1000;
  if (fresh) return { entry: entry!, stale: false };

  const blockedUntil = retryAt.get(name) ?? 0;
  if (Date.now() < blockedUntil) {
    const msg = `${lastError.get(name) ?? 'upstream unavailable'} (next retry in ${Math.ceil((blockedUntil - Date.now()) / 60000)} min)`;
    if (entry) return { entry, stale: true, error: msg };
    throw new Error(msg);
  }
  let p = inflight.get(name);
  if (!p) {
    p = fetchUpstream(feed, entry ?? null)
      .then(async (e) => {
        memory.set(name, e);
        lastError.delete(name);
        retryAt.delete(name);
        writeDisk(name, e).catch((err) => console.warn(`[api] cache write failed for ${name}: ${err.message}`));
        return e;
      })
      .finally(() => inflight.delete(name));
    inflight.set(name, p);
  }
  try {
    return { entry: await p, stale: false };
  } catch (err: any) {
    const msg = err?.name === 'AbortError' ? 'upstream timeout' : String(err?.message ?? err);
    lastError.set(name, msg);
    retryAt.set(name, Date.now() + (name === 'tle' ? TLE_BACKOFF : ERROR_BACKOFF));
    console.warn(`[api] ${name}: ${msg}`);
    if (entry) return { entry, stale: true, error: msg };
    throw new Error(msg);
  }
}

/** Picture URLs in the news / launches / crew payloads we currently hold: the only ones /api/img will fetch. */
const imageSets = new WeakMap<Entry, Set<string>>();
async function feedImages(): Promise<(u: string) => boolean> {
  const sets: Set<string>[] = [];
  for (const n of ['news', 'launches', 'crew']) {
    const e = memory.get(n) ?? (await readDisk(n, FEEDS[n].version));
    if (!e) continue;
    let set = imageSets.get(e);
    if (!set) {
      set = new Set<string>();
      for (const row of JSON.parse(e.body.toString('utf8')) as { image?: string | null }[]) if (row.image) set.add(row.image);
      imageSets.set(e, set);
    }
    sets.push(set);
  }
  return (u) => sets.some((s) => s.has(u));
}

export function feedNames() {
  return Object.keys(FEEDS);
}

export function sdoChannels() {
  return SDO_CHANNELS;
}

/** Node/Connect style handler for /api/*. Returns false when the path is not an API route. */
export async function handleApi(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
  const url = new URL(req.url ?? '/', 'http://local');
  if (!url.pathname.startsWith('/api/')) return false;
  applySecurityHeaders(res, 'api');
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    send(res, 405, 'application/json; charset=utf-8', Buffer.from(JSON.stringify({ error: 'Method not allowed' })));
    return true;
  }
  const name = url.pathname.slice(5);
  if (name === 'health') {
    const payload = {
      ok: true,
      status: 'ok',
      uptimeSec: Math.floor((Date.now() - STARTED_AT) / 1000),
      startedAt: new Date(STARTED_AT).toISOString(),
      era5: era5QuotaStatus(),
    };
    send(res, 200, 'application/json; charset=utf-8', Buffer.from(JSON.stringify(payload)));
    return true;
  }
  const tier = EXPENSIVE_ROUTES.has(name) ? 'expensive' : 'api';
  if (!checkRateLimit(req, res, tier)) return true;
  if (await handlePlace(name, url, res, req)) return true;
  if (await handleClimate(name, url, res, req)) return true;
  if (await handleHuman(name, url, res, req)) return true;

  if (name === 'img') {
    await handleImage(url, res, await feedImages());
    return true;
  }
  if (name === 'status') {
    const status = Object.fromEntries(
      Object.keys(FEEDS).map((k) => [k, { fetchedAt: memory.get(k)?.fetchedAt ?? null, error: lastError.get(k) ?? null }]),
    );
    send(res, 200, 'application/json', Buffer.from(JSON.stringify({ now: Date.now(), feeds: status, sdo: SDO_CHANNELS })));
    return true;
  }
  if (!Object.hasOwn(FEEDS, name)) {
    send(res, 404, 'application/json', Buffer.from(JSON.stringify({ error: `unknown feed "${name}"` })));
    return true;
  }
  try {
    const { entry, stale, error } = await get(name);
    res.setHeader('X-Fetched-At', String(entry.fetchedAt));
    res.setHeader('X-Stale', stale ? '1' : '0');
    if (error) res.setHeader('X-Upstream-Error', encodeURIComponent(error));
    res.setHeader('Access-Control-Expose-Headers', 'X-Fetched-At, X-Stale, X-Upstream-Error');
    const w = Number(url.searchParams.get('w'));
    if ((name === 'clouds' || name === 'clouds-day') && url.searchParams.has('w')) {
      if (!CLOUD_WIDTHS.has(w)) {
        send(res, 400, 'application/json', Buffer.from(JSON.stringify({ error: `w must be one of ${[...CLOUD_WIDTHS].join(', ')}` })));
        return true;
      }
      send(res, 200, entry.contentType, await scaledCloud(name, entry, w));
      return true;
    }
    send(res, 200, entry.contentType, entry.body);
  } catch (err: any) {
    send(res, 502, 'application/json', Buffer.from(JSON.stringify({ error: String(err?.message ?? err) })));
  }
  return true;
}

function send(res: ServerResponse, status: number, type: string, body: Buffer) {
  if (res.destroyed || res.writableEnded) return;
  res.statusCode = status;
  res.setHeader('Content-Type', type);
  res.setHeader('Cache-Control', 'no-store');
  // Feeds like /api/tle (2.6 MB) and /api/flybys shrink ~4x; brotli q5 keeps the one-off cost per refresh small.
  endCompressed(res.req, res, type, body, 5).catch((err) => {
    console.error(`[api] response compression failed: ${(err as Error).message}`);
    res.destroy(err as Error);
  });
}
