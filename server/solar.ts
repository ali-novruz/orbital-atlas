/**
 * Solar System live ephemerides from NASA JPL (key-less):
 *  - solar-probes:  9 active deep-space spacecraft (Voyager 1, Voyager 2, New Horizons, Parker Solar Probe,
 *                   Juno, Europa Clipper, Psyche, ESA Juice, JWST) — real heliocentric ECLIPJ2000 state vectors
 *                   (x, y, z km; vx, vy, vz km/s) from JPL Horizons, combining full mission cruise trajectories
 *                   with high-cadence windows around the present for accurate live Hermite interpolation.
 *  - solar-comets:  1P/Halley, 2P/Encke, 67P/Churyumov-Gerasimenko (current-epoch JPL Horizons osculating
 *                   elements) plus currently active comets from NASA JPL SBDB Query API (perihelion near now).
 *
 * Honesty rule: coverage windows are clipped to what JPL actually publishes and reported per spacecraft.
 * Nothing is ever synthesised; failures are surfaced per object or as 502 when no upstream data exists.
 */
import { horizonsText } from './deepspace';

const UA = 'OrbitalAtlas/1.0 (live dashboard; contact via repo)';
const HORIZONS = 'https://ssd.jpl.nasa.gov/api/horizons.api';
const SBDB_QUERY = 'https://ssd-api.jpl.nasa.gov/sbdb_query.api';
const DAY = 86_400_000;
const HOUR = 3_600_000;
const TDB_MINUS_UTC_MS = 69_184;

const jdToMs = (jd: number) => Math.round((jd - 2440587.5) * DAY - TDB_MINUS_UTC_MS);
const msToJd = (ms: number) => (ms + TDB_MINUS_UTC_MS) / DAY + 2440587.5;

const MONTHS: Record<string, number> = {
  JAN: 0, FEB: 1, MAR: 2, APR: 3, MAY: 4, JUN: 5,
  JUL: 6, AUG: 7, SEP: 8, OCT: 9, NOV: 10, DEC: 11,
};

function parseHorizonsDate(s: string): number | null {
  const m = /(\d{4})-([A-Z]{3})-(\d{2})\s+(\d{2}):(\d{2}):(\d{2}(?:\.\d+)?)/i.exec(s);
  const mon = m ? MONTHS[m[2].toUpperCase()] : undefined;
  if (!m || mon === undefined) return null;
  return Date.UTC(+m[1], mon, +m[3], +m[4], +m[5], 0) + Number(m[6]) * 1000 - TDB_MINUS_UTC_MS;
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

export interface HelioTrack {
  /** Sample times, Unix ms UTC (strictly increasing). */
  t: number[];
  /** Heliocentric ECLIPJ2000: x, y, z (km), vx, vy, vz (km/s) per sample. */
  pv: number[];
}

export type SolarProbeId =
  | 'voyager1'
  | 'voyager2'
  | 'newhorizons'
  | 'parker'
  | 'juno'
  | 'europaclipper'
  | 'psyche'
  | 'juice'
  | 'jwst';

export interface SolarProbePayload {
  id: SolarProbeId;
  horizonsId: string;
  /** High-resolution live interpolation track around now (for accurate Hermite pos/vel). */
  track: HelioTrack | null;
  /** Full mission trajectory (historical + predicted cruise), heliocentric ECLIPJ2000 km [x,y,z,...] and times t[]. */
  traj: { t: number[]; p: number[] } | null;
  /** Published ephemeris coverage spanned by `track` (Unix ms UTC). */
  coverage: [number, number] | null;
  note: string | null;
  error: string | null;
}

interface ProbeSpec {
  id: SolarProbeId;
  horizons: string;
  /** Mission cruise trajectory start (ms UTC), or negative offset in days relative to now. */
  trajStart: number;
  /** Mission cruise trajectory stop (ms UTC), or positive offset in days relative to now (when < 1e9). */
  trajStop: number;
  trajStep: string;
  liveBackDays: number;
  liveAheadDays: number;
  liveStep: string;
}

const PROBE_SPECS: ProbeSpec[] = [
  { id: 'voyager1', horizons: '-31', trajStart: Date.UTC(1977, 8, 6), trajStop: 365, trajStep: '60d', liveBackDays: 60, liveAheadDays: 60, liveStep: '2d' },
  { id: 'voyager2', horizons: '-32', trajStart: Date.UTC(1977, 7, 21), trajStop: 365, trajStep: '60d', liveBackDays: 60, liveAheadDays: 60, liveStep: '2d' },
  { id: 'newhorizons', horizons: '-98', trajStart: Date.UTC(2006, 0, 20), trajStop: 365, trajStep: '30d', liveBackDays: 60, liveAheadDays: 60, liveStep: '2d' },
  { id: 'parker', horizons: '-96', trajStart: -365, trajStop: 180, trajStep: '1d', liveBackDays: 45, liveAheadDays: 45, liveStep: '6h' },
  { id: 'juno', horizons: '-61', trajStart: Date.UTC(2011, 7, 6), trajStop: 120, trajStep: '30d', liveBackDays: 45, liveAheadDays: 45, liveStep: '1d' },
  { id: 'europaclipper', horizons: '-159', trajStart: Date.UTC(2024, 9, 15), trajStop: Date.UTC(2030, 3, 15), trajStep: '10d', liveBackDays: 45, liveAheadDays: 45, liveStep: '1d' },
  { id: 'psyche', horizons: '-255', trajStart: Date.UTC(2023, 9, 14), trajStop: Date.UTC(2029, 7, 15), trajStep: '10d', liveBackDays: 45, liveAheadDays: 45, liveStep: '1d' },
  { id: 'juice', horizons: '-28', trajStart: Date.UTC(2023, 3, 15), trajStop: Date.UTC(2031, 6, 15), trajStep: '15d', liveBackDays: 45, liveAheadDays: 45, liveStep: '1d' },
  { id: 'jwst', horizons: '-170', trajStart: -180, trajStop: 180, trajStep: '3d', liveBackDays: 30, liveAheadDays: 30, liveStep: '12h' },
];

async function horizonsHelioVectors(command: string, startMs: number, stopMs: number, step: string): Promise<HelioTrack> {
  const q = new URLSearchParams({
    format: 'json',
    COMMAND: `'${command}'`,
    OBJ_DATA: 'NO',
    MAKE_EPHEM: 'YES',
    EPHEM_TYPE: 'VECTORS',
    CENTER: "'500@10'",
    REF_PLANE: 'ECLIPTIC',
    REF_SYSTEM: 'ICRF',
    VEC_TABLE: '2',
    VEC_CORR: 'NONE',
    OUT_UNITS: 'KM-S',
    CSV_FORMAT: 'YES',
    VEC_LABELS: 'NO',
    START_TIME: `'JD${msToJd(startMs).toFixed(6)}'`,
    STOP_TIME: `'JD${msToJd(stopMs).toFixed(6)}'`,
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
    if (cells.some((x) => x === '') || !Number.isFinite(jd) || vals.some((v) => !Number.isFinite(v))) continue;
    t.push(jdToMs(jd));
    pv.push(
      Math.round(vals[0]),
      Math.round(vals[1]),
      Math.round(vals[2]),
      Math.round(vals[3] * 1e4) / 1e4,
      Math.round(vals[4] * 1e4) / 1e4,
      Math.round(vals[5] * 1e4) / 1e4,
    );
  }
  if (t.length < 2) throw new Error('Horizons: fewer than 2 samples');
  return { t, pv };
}

async function fetchClippedVectors(command: string, startMs: number, stopMs: number, step: string): Promise<{ track: HelioTrack; note: string | null }> {
  let start = startMs;
  let stop = stopMs;
  let note: string | null = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const track = await horizonsHelioVectors(command, start, stop, step);
      return { track, note };
    } catch (e: any) {
      if (e instanceof CoverageError) {
        note = note ? `${note}; ${e.message}` : e.message;
        const [s0, s1] = [start, stop];
        if (e.after != null && Number.isFinite(e.after)) stop = Math.floor((e.after - 60_000) / HOUR) * HOUR;
        if (e.before != null && Number.isFinite(e.before)) start = Math.ceil((e.before + 60_000) / HOUR) * HOUR;
        if ((start === s0 && stop === s1) || stop - start < DAY) throw e;
        continue;
      }
      throw e;
    }
  }
  throw new Error(note ?? 'Horizons coverage could not be resolved');
}

export async function fetchSolarProbes(): Promise<{ body: Buffer; contentType: string }> {
  const now = Date.now();
  const floorH = (ms: number) => Math.floor(ms / HOUR) * HOUR;
  const ceilH = (ms: number) => Math.ceil(ms / HOUR) * HOUR;
  const probes: SolarProbePayload[] = [];

  for (const spec of PROBE_SPECS) {
    const liveStart = floorH(now - spec.liveBackDays * DAY);
    const liveStop = ceilH(now + spec.liveAheadDays * DAY);
    const trajStart = spec.trajStart < 1e9 ? floorH(now + spec.trajStart * DAY) : spec.trajStart;
    const trajStop = spec.trajStop < 1e9 ? ceilH(now + spec.trajStop * DAY) : spec.trajStop;

    let track: HelioTrack | null = null;
    let traj: { t: number[]; p: number[] } | null = null;
    let note: string | null = null;
    let error: string | null = null;

    try {
      const live = await fetchClippedVectors(spec.horizons, liveStart, liveStop, spec.liveStep);
      track = live.track;
      note = live.note;
    } catch (e: any) {
      error = String(e?.message ?? e);
      console.warn(`[solar-probes] ${spec.id} live: ${error}`);
    }

    try {
      const full = await fetchClippedVectors(spec.horizons, trajStart, trajStop, spec.trajStep);
      const p: number[] = [];
      for (let i = 0; i < full.track.t.length; i++) {
        p.push(
          Math.round(full.track.pv[i * 6] / 100) * 100,
          Math.round(full.track.pv[i * 6 + 1] / 100) * 100,
          Math.round(full.track.pv[i * 6 + 2] / 100) * 100,
        );
      }
      traj = { t: full.track.t, p };
      if (full.note && !note) note = full.note;
    } catch (e: any) {
      const msg = String(e?.message ?? e);
      console.warn(`[solar-probes] ${spec.id} traj: ${msg}`);
      if (!error) error = `trajectory: ${msg}`;
    }

    const covStart = Math.min(track?.t[0] ?? Infinity, traj?.t[0] ?? Infinity);
    const covEnd = Math.max(track?.t[track.t.length - 1] ?? -Infinity, traj?.t[traj.t.length - 1] ?? -Infinity);
    probes.push({
      id: spec.id,
      horizonsId: spec.horizons,
      track,
      traj,
      coverage: Number.isFinite(covStart) && Number.isFinite(covEnd) ? [covStart, covEnd] : null,
      note,
      error,
    });
  }

  if (probes.every((p) => !p.track)) {
    throw new Error(`Horizons: no deep-space probe ephemerides (${probes[0]?.error ?? 'unknown error'})`);
  }

  const body = JSON.stringify({ generated: now, source: 'NASA/JPL Horizons (heliocentric ECLIPJ2000)', probes });
  return { body: Buffer.from(body), contentType: 'application/json; charset=utf-8' };
}

// ───────────────────────────── Live Comets (JPL Horizons + SBDB) ─────────────────────────────

export interface SolarCometRecord {
  id: string;
  pdes: string;
  name: string;
  featured: boolean;
  orbitClass: string;
  epochJd: number;
  qAu: number;
  aAu: number | null;
  e: number;
  iDeg: number;
  nodeDeg: number;
  periDeg: number;
  tpJd: number;
  M0Deg: number | null;
  nDegDay: number | null;
  periodD: number | null;
  m1: number | null;
  source: string;
}

const FEATURED_COMETS: { id: string; pdes: string; name: string; orbitClass: string }[] = [
  { id: 'comet-1p', pdes: '1P', name: '1P/Halley', orbitClass: 'HTC' },
  { id: 'comet-2p', pdes: '2P', name: '2P/Encke', orbitClass: 'Encke' },
  { id: 'comet-67p', pdes: '67P', name: '67P/Churyumov-Gerasimenko', orbitClass: 'JFc' },
];

async function fetchHorizonsCometElements(pdes: string, nowMs: number): Promise<Omit<SolarCometRecord, 'id' | 'pdes' | 'name' | 'featured' | 'orbitClass' | 'm1'> | null> {
  const dateStr = new Date(nowMs).toISOString().slice(0, 10);
  const nextStr = new Date(nowMs + DAY).toISOString().slice(0, 10);
  const q = new URLSearchParams({
    format: 'json',
    COMMAND: `'DES=${pdes};CAP;NOFRAG;'`,
    OBJ_DATA: 'NO',
    MAKE_EPHEM: 'YES',
    EPHEM_TYPE: 'ELEMENTS',
    CENTER: "'500@10'",
    REF_PLANE: 'ECLIPTIC',
    REF_SYSTEM: 'ICRF',
    OUT_UNITS: 'AU-D',
    CSV_FORMAT: 'YES',
    START_TIME: `'${dateStr}'`,
    STOP_TIME: `'${nextStr}'`,
    STEP_SIZE: "'1d'",
  });
  const text = await horizonsText(`${HORIZONS}?${q}`);
  const j = JSON.parse(text);
  const res: string = j.result ?? '';
  const soe = res.indexOf('$$SOE');
  const eoe = res.indexOf('$$EOE');
  if (soe < 0 || eoe <= soe) return null;
  const line = res.slice(soe + 5, eoe).trim().split('\n')[0];
  if (!line) return null;
  // CSV columns: JDTDB, Calendar, EC, QR, IN, OM, W, Tp, N, MA, TA, A, AD, PR
  const c = line.split(',').map((x) => x.trim());
  const epochJd = Number(c[0]);
  const e = Number(c[2]);
  const qAu = Number(c[3]);
  const iDeg = Number(c[4]);
  const nodeDeg = Number(c[5]);
  const periDeg = Number(c[6]);
  const tpJd = Number(c[7]);
  const nDegDay = Number(c[8]);
  const M0Deg = Number(c[9]);
  const aAu = Number(c[11]);
  const periodD = Number(c[13]);
  if (![epochJd, e, qAu, iDeg, nodeDeg, periDeg, tpJd].every(Number.isFinite)) return null;
  return {
    epochJd,
    qAu,
    aAu: Number.isFinite(aAu) && aAu > 0 ? aAu : null,
    e,
    iDeg,
    nodeDeg,
    periDeg,
    tpJd,
    M0Deg: Number.isFinite(M0Deg) ? M0Deg : null,
    nDegDay: Number.isFinite(nDegDay) && nDegDay > 0 ? nDegDay : null,
    periodD: Number.isFinite(periodD) && periodD > 0 ? periodD : null,
    source: `JPL Horizons osculating elements (${dateStr} TDB)`,
  };
}

function slugId(pdes: string): string {
  return `comet-${pdes.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`;
}

export async function fetchSolarComets(): Promise<{ body: Buffer; contentType: string }> {
  const now = Date.now();
  const jdNow = msToJd(now);
  const comets: SolarCometRecord[] = [];
  const seen = new Set<string>();
  const errors: string[] = [];

  // 1. Featured iconic comets from JPL Horizons current-epoch elements
  for (const fc of FEATURED_COMETS) {
    try {
      const el = await fetchHorizonsCometElements(fc.pdes, now);
      if (el) {
        comets.push({
          id: fc.id,
          pdes: fc.pdes,
          name: fc.name,
          featured: true,
          orbitClass: fc.orbitClass,
          m1: fc.pdes === '1P' ? 4.0 : fc.pdes === '2P' ? 10.5 : 11.4,
          ...el,
        });
        seen.add(fc.pdes.toUpperCase());
      } else {
        errors.push(`${fc.pdes}: no elements`);
      }
    } catch (e: any) {
      errors.push(`${fc.pdes}: ${String(e?.message ?? e)}`);
      console.warn(`[solar-comets] ${fc.pdes}: ${e?.message ?? e}`);
    }
  }

  // 2. Currently active comets from JPL SBDB Query API (perihelion within ±270 d of now, q <= 2.5 AU)
  try {
    const tpMin = (jdNow - 270).toFixed(1);
    const tpMax = (jdNow + 270).toFixed(1);
    const cdata = JSON.stringify({ AND: [`tp|GE|${tpMin}`, `tp|LE|${tpMax}`, 'q|LE|2.5'] });
    const url = `${SBDB_QUERY}?fields=pdes,full_name,e,a,q,i,om,w,ma,tp,per,n,epoch,M1,class&sb-kind=c&sb-cdata=${encodeURIComponent(cdata)}&limit=60`;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 30_000);
    let j: any;
    try {
      const r = await fetch(url, { headers: { 'User-Agent': UA }, signal: ctrl.signal });
      if (!r.ok) throw new Error(`SBDB HTTP ${r.status}`);
      j = await r.json();
    } finally {
      clearTimeout(timer);
    }

    const candidates: SolarCometRecord[] = [];
    for (const row of (j.data ?? []) as (string | null)[][]) {
      const pdes = String(row[0] ?? '').trim();
      if (!pdes || seen.has(pdes.toUpperCase())) continue;
      const name = String(row[1] ?? pdes).trim().replace(/\s+/g, ' ');
      const e = Number(row[2]);
      const aRaw = row[3] != null && row[3] !== '' ? Number(row[3]) : null;
      const qAu = Number(row[4]);
      const iDeg = Number(row[5]);
      const nodeDeg = Number(row[6]);
      const periDeg = Number(row[7]);
      const maRaw = row[8] != null && row[8] !== '' ? Number(row[8]) : null;
      const tpJd = Number(row[9]);
      const perRaw = row[10] != null && row[10] !== '' ? Number(row[10]) : null;
      const nRaw = row[11] != null && row[11] !== '' ? Number(row[11]) : null;
      const epochJd = Number(row[12]);
      const m1 = row[13] != null && row[13] !== '' ? Number(row[13]) : null;
      const orbitClass = String(row[14] ?? 'COM');
      if (![e, qAu, iDeg, nodeDeg, periDeg, tpJd, epochJd].every(Number.isFinite)) continue;
      if (qAu < 0.04 || e > 1.2) continue; // skip sungrazers that disintegrate or extreme interstellar anomalies
      candidates.push({
        id: slugId(pdes),
        pdes,
        name,
        featured: false,
        orbitClass,
        epochJd,
        qAu,
        aAu: aRaw != null && Number.isFinite(aRaw) && aRaw > 0 ? aRaw : null,
        e,
        iDeg,
        nodeDeg,
        periDeg,
        tpJd,
        M0Deg: maRaw != null && Number.isFinite(maRaw) ? maRaw : null,
        nDegDay: nRaw != null && Number.isFinite(nRaw) && nRaw > 0 ? nRaw : null,
        periodD: perRaw != null && Number.isFinite(perRaw) && perRaw > 0 ? perRaw : null,
        m1: m1 != null && Number.isFinite(m1) ? m1 : null,
        source: 'NASA/JPL SBDB Query API (active comets)',
      });
    }

    // Prefer comets closest to perihelion right now & brightest (lower M1)
    candidates.sort((a, b) => {
      const score = (c: SolarCometRecord) => Math.abs(c.tpJd - jdNow) / 30 + (c.m1 ?? 16) * 0.45 + c.qAu * 1.2;
      return score(a) - score(b);
    });

    for (const c of candidates.slice(0, 7)) {
      seen.add(c.pdes.toUpperCase());
      comets.push(c);
    }
  } catch (e: any) {
    const msg = String(e?.message ?? e);
    errors.push(`sbdb: ${msg}`);
    console.warn(`[solar-comets] SBDB query failed: ${msg}`);
  }

  if (comets.length === 0) {
    throw new Error(`JPL comets unavailable (${errors.join('; ')})`);
  }

  const body = JSON.stringify({
    generated: now,
    source: 'NASA/JPL Horizons & SBDB',
    comets,
    warnings: errors.length ? errors : undefined,
  });
  return { body: Buffer.from(body), contentType: 'application/json; charset=utf-8' };
}
