/**
 * Visible satellite pass prediction (naked eye).
 *
 * A moment counts as "visible" when all three hold:
 *  1. the satellite is at least MIN_EL above the observer's horizon,
 *  2. the satellite is in sunlight (less than half the Sun's disc hidden by the Earth, conical shadow model),
 *  3. the observer is in darkness: Sun at least SUN_MAX_ALT below the horizon (civil twilight over).
 *
 * Propagation: SGP4 (satellite.js) in TEME. Observer: WGS-84 geodetic. Sun: Vallado low-precision ephemeris
 * (0.01°), the same frame as SGP4 output. Look angles: topocentric SEZ → azimuth from north, clockwise.
 * Search: 20 s coarse scan over the horizon crossings, then each visibility boundary refined by bisection
 * to < 1 s.
 */
import { ecfToLookAngles, eciToEcf, gstime, sgp4, shadowFraction, sunPos, type SatRec } from 'satellite.js';

export const MIN_EL_DEG = 10;
export const SUN_MAX_ALT_DEG = -6;
const DEG = Math.PI / 180;
const STEP_S = 20;
const SAMPLE_S = 10;
const MIN_VISIBLE_S = 20;

export interface Observer {
  lat: number; // geodetic degrees
  lon: number; // degrees east
  heightKm: number;
}

export interface PassPoint {
  t: number; // epoch ms
  az: number; // degrees, from north clockwise
  el: number; // degrees
  rangeKm: number;
  sunlit: boolean;
  /** Earth-fixed (ECF) position in km, for drawing the arc on the globe. */
  x: number;
  y: number;
  z: number;
}

export interface Pass {
  satId: number;
  name: string;
  /** Whole pass above the geometric horizon. */
  riseT: number;
  setT: number;
  /** Visible window (all three conditions). */
  start: PassPoint;
  max: PassPoint;
  end: PassPoint;
  /** Why the visible window starts/ends: 'horizon' (below MIN_EL), 'shadow' (enters/leaves Earth's shadow), 'twilight'. */
  startReason: 'horizon' | 'shadow' | 'twilight';
  endReason: 'horizon' | 'shadow' | 'twilight';
  /** Samples across the whole above-horizon pass (every SAMPLE_S seconds). */
  track: PassPoint[];
}

const jday = (ms: number) => ms / 86400000 + 2440587.5;

interface State {
  az: number;
  el: number;
  rangeKm: number;
  sunlit: boolean;
  sunAlt: number;
  ecf: { x: number; y: number; z: number };
}

function stateAt(rec: SatRec, obsGd: { latitude: number; longitude: number; height: number }, ms: number): State | null {
  const tsince = (jday(ms) - rec.jdsatepoch) * 1440;
  const pv = sgp4(rec, tsince) as any;
  const p = pv && pv.position;
  if (!p || !isFinite(p.x + p.y + p.z)) return null;
  const gmst = gstime(new Date(ms));
  const ecf = eciToEcf(p, gmst);
  const look = ecfToLookAngles(obsGd, ecf);
  const sun = sunPos(jday(ms)).rsun; // AU, mean of date (differs from TEME by nutation only, < 0.005°)
  const shadow = shadowFraction(sun, p);
  const AU = 149597870.7;
  const sunEcf = eciToEcf({ x: sun.x * AU, y: sun.y * AU, z: sun.z * AU }, gmst);
  const sunLook = ecfToLookAngles(obsGd, sunEcf);
  return {
    az: look.azimuth / DEG,
    el: look.elevation / DEG,
    rangeKm: look.rangeSat,
    sunlit: shadow < 0.5,
    sunAlt: sunLook.elevation / DEG,
    ecf,
  };
}

const visible = (s: State) => s.el >= MIN_EL_DEG && s.sunlit && s.sunAlt <= SUN_MAX_ALT_DEG;

function point(ms: number, s: State): PassPoint {
  return { t: ms, az: s.az, el: s.el, rangeKm: s.rangeKm, sunlit: s.sunlit, x: s.ecf.x, y: s.ecf.y, z: s.ecf.z };
}

/**
 * Bisection on [a, b] where pred(a) === pa and pred(b) !== pa. Returns the bracket shrunk to < 0.5 s:
 * `a` still on the pa side, `b` on the other.
 */
function refine(a: number, b: number, pred: (ms: number) => boolean, pa: boolean): [number, number] {
  for (let i = 0; i < 16 && b - a > 500; i++) {
    const m = (a + b) / 2;
    if (pred(m) === pa) a = m;
    else b = m;
  }
  return [a, b];
}

type At = (ms: number) => State | null;

export function findPasses(
  sats: { id: number; name: string; rec: SatRec }[],
  obs: Observer,
  startMs: number,
  hours: number,
): Pass[] {
  const obsGd = { latitude: obs.lat * DEG, longitude: obs.lon * DEG, height: obs.heightKm };
  const endMs = startMs + hours * 3600_000;
  const STEP = STEP_S * 1000;
  const out: Pass[] = [];
  for (const sat of sats) {
    const at: At = (ms) => stateAt(sat.rec, obsGd, ms);
    const up = (ms: number) => (at(ms)?.el ?? -90) > 0;
    const emit = (riseT: number, setT: number) => {
      for (const p of buildPasses(sat, at, riseT, setT))
        if (p.end.t > startMs && p.start.t < endMs && p.end.t - p.start.t >= MIN_VISIBLE_S * 1000) out.push(p);
    };
    // Rise time of the pass in progress (null while below the horizon).
    let riseT: number | null = null;
    let prev = at(startMs);
    if (prev && prev.el > 0) {
      // Started mid-pass: back up to its rise (or to the 30-min cap; LEO passes last ~10 min).
      let back = startMs;
      while (back > startMs - 30 * 60_000) {
        const s = at(back - STEP);
        if (s && s.el <= 0) {
          riseT = refine(back - STEP, back, up, false)[1];
          break;
        }
        if (!s) break;
        back -= STEP;
      }
      riseT ??= back;
    }
    let t = startMs;
    let lastUpT = startMs;
    // Keep walking past the window end to finish a pass that is still up.
    while (t < endMs || (riseT !== null && t < endMs + 30 * 60_000)) {
      const t2 = t + STEP;
      const cur = at(t2);
      if (!cur) {
        // Decayed (SGP4 error 6) is permanent: close any open pass at its last good sample and stop.
        if ((sat.rec as any).error === 6) {
          if (riseT !== null && lastUpT > riseT) emit(riseT, lastUpT);
          riseT = null;
          break;
        }
        // Transient propagation failure: skip the sample rather than abandoning the satellite.
        t = t2;
        prev = null;
        continue;
      }
      if (riseT === null && cur.el > 0 && prev && prev.el <= 0) riseT = refine(t, t2, up, false)[1];
      else if (riseT === null && cur.el > 0 && !prev) riseT = t2;
      if (cur.el > 0) lastUpT = t2;
      if (riseT !== null && cur.el <= 0) {
        const setT = prev && prev.el > 0 ? refine(t, t2, up, true)[0] : lastUpT;
        if (setT > riseT) emit(riseT, setT);
        riseT = null;
      }
      t = t2;
      prev = cur;
    }
    if (riseT !== null && t > riseT) emit(riseT, t); // still up at the 30-min cap
  }
  return out.sort((a, b) => a.start.t - b.start.t);
}

/** Which visibility condition fails at this moment ('horizon' if none does). */
function failing(s: State | null): Pass['startReason'] {
  if (!s || s.el < MIN_EL_DEG) return 'horizon';
  if (!s.sunlit) return 'shadow';
  if (s.sunAlt > SUN_MAX_ALT_DEG) return 'twilight';
  return 'horizon';
}

/** One Pass per contiguous visible window inside the above-horizon interval [riseT, setT]. */
function buildPasses(sat: { id: number; name: string }, at: At, riseT: number, setT: number): Pass[] {
  const track: PassPoint[] = [];
  const ok: boolean[] = [];
  const add = (ms: number) => {
    const s = at(ms);
    if (!s) return;
    track.push(point(ms, s));
    ok.push(visible(s));
  };
  for (let ms = riseT; ms < setT; ms += SAMPLE_S * 1000) add(ms);
  add(setT);
  const vis = (ms: number) => {
    const s = at(ms);
    return !!s && visible(s);
  };
  const passes: Pass[] = [];
  for (let i = 0; i < track.length; i++) {
    if (!ok[i]) continue;
    let j = i;
    while (j + 1 < track.length && ok[j + 1]) j++;
    // Edges: bisect between the last invisible and first visible sample (and vice versa).
    let startT = track[i].t;
    let startReason: Pass['startReason'] = 'horizon';
    if (i > 0) {
      const [outT, inT] = refine(track[i - 1].t, track[i].t, vis, false);
      startT = inT;
      startReason = failing(at(outT));
    }
    let endT = track[j].t;
    let endReason: Pass['endReason'] = 'horizon';
    if (j < track.length - 1) {
      const [inT, outT] = refine(track[j].t, track[j + 1].t, vis, true);
      endT = inT;
      endReason = failing(at(outT));
    }
    const sStart = at(startT);
    const sEnd = at(endT);
    if (!sStart || !sEnd) {
      i = j;
      continue;
    }
    // Highest point: golden-section around the best sample of this window, then compare with the edges
    // (elevation can still be climbing when the satellite enters the shadow).
    let k = i;
    for (let q = i; q <= j; q++) if (track[q].el > track[k].el) k = q;
    let a = Math.max(startT, track[k].t - SAMPLE_S * 1000);
    let b = Math.min(endT, track[k].t + SAMPLE_S * 1000);
    for (let n = 0; n < 40 && b - a > 200; n++) {
      const m1 = a + (b - a) * 0.382;
      const m2 = a + (b - a) * 0.618;
      if ((at(m1)?.el ?? -90) < (at(m2)?.el ?? -90)) a = m1;
      else b = m2;
    }
    let max = point(startT, sStart);
    const sMid = at((a + b) / 2);
    if (sMid && sMid.el > max.el) max = point((a + b) / 2, sMid);
    if (sEnd.el > max.el) max = point(endT, sEnd);
    passes.push({
      satId: sat.id,
      name: sat.name,
      riseT,
      setT,
      start: point(startT, sStart),
      max,
      end: point(endT, sEnd),
      startReason,
      endReason,
      track,
    });
    i = j;
  }
  return passes;
}

/** Sun altitude (degrees) at an observer, same ephemeris as the pass search. */
export function sunAltitude(obs: Observer, ms: number) {
  const obsGd = { latitude: obs.lat * DEG, longitude: obs.lon * DEG, height: obs.heightKm };
  const sun = sunPos(jday(ms)).rsun;
  const AU = 149597870.7;
  const sunEcf = eciToEcf({ x: sun.x * AU, y: sun.y * AU, z: sun.z * AU }, gstime(new Date(ms)));
  return ecfToLookAngles(obsGd, sunEcf).elevation / DEG;
}
