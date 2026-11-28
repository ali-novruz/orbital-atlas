/**
 * Near-space ephemerides from NASA JPL (key-less):
 *  - flybys:  this week's Earth close approaches (SBDB Close-Approach Data API) + each object's real geocentric
 *             trajectory from JPL Horizons (DE441 + small-body perturbers), hourly, 10-minute samples around the
 *             closest approach for the very close ones.
 *  - deep:    SOHO, DSCOVR and JWST geocentric trajectories from Horizons (their published ephemerides), with
 *             the coverage window each one really has.
 *
 * Vectors are geocentric, ICRF equatorial, km and km/s. Times are JD TDB converted to Unix ms UTC
 * (TDB − UTC = 69.184 s since 2017; the periodic TDB−TT term is < 2 ms).
 */

const UA = 'OrbitalAtlas/1.0 (live dashboard; contact via repo)';
const CAD = 'https://ssd-api.jpl.nasa.gov/cad.api';
const HORIZONS = 'https://ssd.jpl.nasa.gov/api/horizons.api';
const DAY = 86_400_000;
const HOUR = 3_600_000;
const TDB_MINUS_UTC_MS = 69_184;
/** Flyby window: close approaches within ±7 days of now. */
const WINDOW_BACK = 7 * DAY;
const WINDOW_AHEAD = 7 * DAY;
/** The app's timeline reaches 7 days back and 2 days ahead: trajectories must cover it. */
const TIMELINE_BACK = 7 * DAY;
const TIMELINE_AHEAD = 2 * DAY;
/** Trajectory drawn ±4 days around closest approach. */
const ARC = 4 * DAY;
/** Below this CAD distance a 10-minute block is added around closest approach (Earth bends the path). */
const FINE_BELOW_AU = 0.005;
const FINE_HALF = 8 * HOUR;
const FINE_STEP_MIN = 10;

export interface Track {
  /** Sample times, Unix ms UTC (strictly increasing). */
  t: number[];
  /** x, y, z (km), vx, vy, vz (km/s) per sample, geocentric ICRF. */
  pv: number[];
}

export interface Flyby {
  des: string;
  name: string;
  orbitId: string;
  /** Closest approach, Unix ms UTC; ± uncertainty as JPL formats it ("< 00:01", "00:03", "5_03:28"). */
  ca: number;
  caSigma: string;
  distAu: number;
  distMinAu: number;
  distMaxAu: number;
  vRel: number;
  vInf: number;
  h: number | null;
  diameter: number | null;
  diameterSigma: number | null;
  track: Track | null;
  error: string | null;
}

const jdToMs = (jd: number) => Math.round((jd - 2440587.5) * DAY - TDB_MINUS_UTC_MS);
/** Horizons accepts "JD2461368.5" style times; give it TDB. */
const msToJd = (ms: number) => (ms + TDB_MINUS_UTC_MS) / DAY + 2440587.5;
const floorH = (ms: number) => Math.floor(ms / HOUR) * HOUR;
const ceilH = (ms: number) => Math.ceil(ms / HOUR) * HOUR;

/**
 * Horizons answers parallel requests from one client with 503s: every Horizons call goes through this one
 * queue (one at a time), and a 503 is retried after a pause.
 */
let horizonsQueue: Promise<unknown> = Promise.resolve();
export function horizonsText(url: string): Promise<string> {
  const run = async () => {
    for (let attempt = 0; ; attempt++) {
      try {
        return await getText(url);
      } catch (e: any) {
        if (attempt >= 3 || !/^(429|502|503|504) /.test(String(e?.message))) throw e;
        await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)));
      }
    }
  };
  const p = horizonsQueue.then(run, run);
  horizonsQueue = p.catch(() => {});
  return p;
}

async function getText(url: string, timeout = 40_000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA }, signal: ctrl.signal });
    const text = await r.text();
    if (!r.ok) throw new Error(`${r.status} ${r.statusText} from ${new URL(url).host}: ${text.slice(0, 160)}`);
    return text;
  } catch (e: any) {
    throw new Error(e?.name === 'AbortError' ? `timeout from ${new URL(url).host}` : String(e?.message ?? e));
  } finally {
    clearTimeout(timer);
  }
}

class CoverageError extends Error {
  constructor(
    msg: string,
    public before: number | null,
    public after: number | null,
  ) {
    super(msg);
  }
}

const MONTHS: Record<string, number> = { JAN: 0, FEB: 1, MAR: 2, APR: 3, MAY: 4, JUN: 5, JUL: 6, AUG: 7, SEP: 8, OCT: 9, NOV: 10, DEC: 11 };
/** "A.D. 2026-DEC-07 00:01:09.1832 TDB" → Unix ms UTC. */
function parseHorizonsDate(s: string) {
  const m = /(\d{4})-([A-Z]{3})-(\d{2})\s+(\d{2}):(\d{2}):(\d{2}(?:\.\d+)?)/i.exec(s);
  const mon = m ? MONTHS[m[2].toUpperCase()] : undefined;
  if (!m || mon === undefined) return null;
  return Date.UTC(+m[1], mon, +m[3], +m[4], +m[5], 0) + Number(m[6]) * 1000 - TDB_MINUS_UTC_MS;
}

/**
 * One Horizons VECTORS request (geocentric, ICRF, km & km/s). `command` is a Horizons COMMAND value, e.g.
 * "DES=2026 WA;" or "-170". Returns samples, or throws CoverageError when the ephemeris doesn't span the window.
 */
async function horizonsVectors(command: string, startMs: number, stopMs: number, step: string): Promise<Track> {
  const q = new URLSearchParams({
    format: 'json',
    COMMAND: `'${command}'`,
    OBJ_DATA: 'NO',
    MAKE_EPHEM: 'YES',
    EPHEM_TYPE: 'VECTORS',
    CENTER: "'500@399'",
    REF_PLANE: 'FRAME',
    REF_SYSTEM: 'ICRF',
    VEC_TABLE: '2',
    VEC_CORR: 'NONE',
    OUT_UNITS: 'KM-S',
    CSV_FORMAT: 'YES',
    VEC_LABELS: 'NO',
    START_TIME: `'JD${msToJd(startMs).toFixed(8)}'`,
    STOP_TIME: `'JD${msToJd(stopMs).toFixed(8)}'`,
    STEP_SIZE: `'${step}'`,
  });
  const text = await horizonsText(`${HORIZONS}?${q}`);
  let j: any;
  try {
    j = JSON.parse(text);
  } catch {
    throw new Error(`Horizons returned non-JSON: ${text.slice(0, 120)}`);
  }
  const res: string = j.error ? String(j.error) : (j.result ?? '');
  const soe = res.indexOf('$$SOE');
  const eoe = res.indexOf('$$EOE');
  if (soe < 0 || eoe <= soe) {
    const after = /No ephemeris for target .* after (A\.D\. [^\n]+)/i.exec(res);
    const before = /No ephemeris for target .* prior to (A\.D\. [^\n]+)/i.exec(res);
    if (after || before) {
      throw new CoverageError(
        (after ?? before)![0].trim(),
        before ? parseHorizonsDate(before[1]) : null,
        after ? parseHorizonsDate(after[1]) : null,
      );
    }
    const msg = res.split('\n').map((l) => l.trim()).filter(Boolean).slice(-3).join(' ');
    throw new Error(`Horizons: ${msg.slice(0, 200) || 'no ephemeris'}`);
  }
  const t: number[] = [];
  const pv: number[] = [];
  for (const line of res.slice(soe + 5, eoe).split('\n')) {
    const c = line.split(',');
    if (c.length < 8) continue;
    const cells = [c[0], c[2], c[3], c[4], c[5], c[6], c[7]].map((x) => x.trim());
    const [jd, ...vals] = cells.map(Number);
    if (cells.some((x) => x === '') || !isFinite(jd) || vals.some((v) => !isFinite(v))) throw new Error(`Horizons: unreadable row "${line.slice(0, 80)}"`);
    t.push(jdToMs(jd));
    pv.push(...vals.slice(0, 3).map((v) => Math.round(v * 10) / 10), ...vals.slice(3).map((v) => Math.round(v * 1e6) / 1e6));
  }
  if (t.length < 2) throw new Error('Horizons: fewer than 2 samples');
  return { t, pv };
}

/** Merge a coarse and a fine track (same object) into one strictly increasing series. */
function mergeTracks(a: Track, b: Track): Track {
  const rows: { t: number; i: number; src: Track }[] = [];
  a.t.forEach((t, i) => rows.push({ t, i, src: a }));
  b.t.forEach((t, i) => rows.push({ t, i, src: b }));
  // Same instant in both: the fine sample first (it is then kept, the coarse one dropped below).
  const rank = (x: { src: Track }) => (x.src === b ? 0 : 1);
  rows.sort((x, y) => x.t - y.t || rank(x) - rank(y));
  const out: Track = { t: [], pv: [] };
  for (const r of rows) {
    if (out.t.length && r.t - out.t[out.t.length - 1] < 1000) continue; // same instant in both
    out.t.push(r.t);
    out.pv.push(...r.src.pv.slice(r.i * 6, r.i * 6 + 6));
  }
  return out;
}

/** Run tasks with limited concurrency (Horizons is a shared service: be gentle). */
async function pool<T, R>(items: T[], n: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    }),
  );
  return out;
}

const fmtDate = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export async function fetchFlybys(): Promise<{ body: Buffer; contentType: string }> {
  const now = Date.now();
  const url = `${CAD}?dist-max=0.05&date-min=${fmtDate(now - WINDOW_BACK)}&date-max=${fmtDate(now + WINDOW_AHEAD + 2 * DAY)}&sort=date&diameter=true&fullname=true`;
  const cad = JSON.parse(await getText(url));
  const idx: Record<string, number> = Object.fromEntries((cad.fields ?? []).map((f: string, i: number) => [f, i]));
  const rows: string[][] = (cad.data ?? []).filter((r: string[]) => {
    const t = jdToMs(Number(r[idx.jd]));
    return t >= now - WINDOW_BACK && t <= now + WINDOW_AHEAD;
  });
  const num = (v: string | null) => (v == null ? null : Number(v));
  const objects = await pool(rows, 2, async (r): Promise<Flyby> => {
    const des = r[idx.des];
    const ca = jdToMs(Number(r[idx.jd]));
    const f: Flyby = {
      des,
      name: (r[idx.fullname] ?? des).trim().replace(/^\((.*)\)$/, '$1'),
      orbitId: r[idx.orbit_id],
      ca,
      caSigma: r[idx.t_sigma_f],
      distAu: Number(r[idx.dist]),
      distMinAu: Number(r[idx.dist_min]),
      distMaxAu: Number(r[idx.dist_max]),
      vRel: Number(r[idx.v_rel]),
      vInf: Number(r[idx.v_inf]),
      h: num(r[idx.h]),
      diameter: num(r[idx.diameter]),
      diameterSigma: num(r[idx.diameter_sigma]),
      track: null,
      error: null,
    };
    // Numbered asteroids: "433;" (record number); provisional designations: "DES=2026 WA;". Comets ("73P",
    // "C/2026 A1") get CAP;NOFRAG (current apparition, no fragments) so they never return a multi-record list; it
    // must not be added for asteroids, where it makes Horizons find no match at all.
    const comet = /^(\d+[PCDXI](-[A-Z]+)?|[PCDXI]\/)/.test(des);
    const command = /^\d+$/.test(des) ? `${des};` : comet ? `DES=${des};CAP;NOFRAG;` : `DES=${des};`;
    const start = floorH(Math.min(ca - ARC, now - TIMELINE_BACK));
    const stop = ceilH(Math.max(ca + ARC, now + TIMELINE_AHEAD));
    try {
      let track = await horizonsVectors(command, start, stop, '1h');
      if (f.distAu < FINE_BELOW_AU) {
        const fine = await horizonsVectors(command, floorH(ca - FINE_HALF), ceilH(ca + FINE_HALF), `${FINE_STEP_MIN}m`);
        track = mergeTracks(track, fine);
      }
      f.track = track;
    } catch (e: any) {
      f.error = String(e?.message ?? e);
      console.warn(`[deepspace] ${des}: ${f.error}`);
    }
    return f;
  });
  if (objects.length && objects.every((o) => !o.track)) throw new Error(`Horizons: no trajectories (${objects[0].error})`);
  const body = JSON.stringify({ generated: now, window: [now - WINDOW_BACK, now + WINDOW_AHEAD], objects });
  return { body: Buffer.from(body), contentType: 'application/json; charset=utf-8' };
}

/** Spacecraft parked around the Sun–Earth L1 / L2 points (Horizons IDs). */
export const DEEP_CRAFT = [
  { id: 'soho', horizons: '-21', point: 'L1' },
  { id: 'dscovr', horizons: '-78', point: 'L1' },
  { id: 'jwst', horizons: '-170', point: 'L2' },
] as const;

export interface DeepCraftTrack {
  id: string;
  point: 'L1' | 'L2';
  track: Track | null;
  /** Requested window, clipped to the ephemeris JPL actually publishes. */
  coverage: [number, number] | null;
  note: string | null;
  error: string | null;
}

const CRAFT_BACK = 100 * DAY;
const CRAFT_AHEAD = 80 * DAY;

export async function fetchDeepCraft(): Promise<{ body: Buffer; contentType: string }> {
  const now = Date.now();
  const crafts = await pool([...DEEP_CRAFT], 2, async (c): Promise<DeepCraftTrack> => {
    let start = floorH(now - CRAFT_BACK);
    let stop = ceilH(now + CRAFT_AHEAD);
    let note: string | null = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const track = await horizonsVectors(c.horizons, start, stop, '6h');
        return { id: c.id, point: c.point, track, coverage: [track.t[0], track.t[track.t.length - 1]], note, error: null };
      } catch (e: any) {
        if (e instanceof CoverageError) {
          // Clip to what JPL publishes (e.g. DSCOVR predicts end a few weeks ahead) and say so.
          note = note ? `${note}; ${e.message}` : e.message;
          const [s0, s1] = [start, stop];
          if (e.after != null && Number.isFinite(e.after)) stop = Math.floor((e.after - 60_000) / HOUR) * HOUR;
          if (e.before != null && Number.isFinite(e.before)) start = Math.ceil((e.before + 60_000) / HOUR) * HOUR;
          if (start === s0 && stop === s1) return { id: c.id, point: c.point, track: null, coverage: null, note, error: `unreadable coverage limit: ${e.message}` };
          if (!(stop - start >= DAY)) return { id: c.id, point: c.point, track: null, coverage: null, note, error: e.message };
          continue;
        }
        const msg = String(e?.message ?? e);
        console.warn(`[deepspace] ${c.id}: ${msg}`);
        return { id: c.id, point: c.point, track: null, coverage: null, note, error: msg };
      }
    }
    return { id: c.id, point: c.point, track: null, coverage: null, note, error: note ?? 'Horizons coverage could not be resolved' };
  });
  if (crafts.every((c) => !c.track)) throw new Error(`Horizons: no spacecraft ephemerides (${crafts[0].error})`);
  return { body: Buffer.from(JSON.stringify({ generated: now, crafts })), contentType: 'application/json; charset=utf-8' };
}
