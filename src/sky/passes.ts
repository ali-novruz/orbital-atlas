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
  const sun = sunPos(jday(ms)).rsun; // AU, ECI (true of date)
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

/** Bisection for the time where predicate flips between a (pred=pa) and b. */
function refine(a: number, b: number, pred: (ms: number) => boolean, pa: boolean) {
  for (let i = 0; i < 12 && b - a > 500; i++) {
    const m = (a + b) / 2;
    if (pred(m) === pa) a = m;
    else b = m;
  }
  return (a + b) / 2;
}

export function findPasses(
  sats: { id: number; name: string; rec: SatRec }[],
  obs: Observer,
  startMs: number,
  hours: number,
): Pass[] {
  const obsGd = { latitude: obs.lat * DEG, longitude: obs.lon * DEG, height: obs.heightKm };
  const endMs = startMs + hours * 3600_000;
  const out: Pass[] = [];
  for (const sat of sats) {
    const at = (ms: number) => stateAt(sat.rec, obsGd, ms);
    let prev = at(startMs);
    let t = startMs;
    // If we start in the middle of a pass, back up to its rise.
    if (prev && prev.el > 0) {
      let back = startMs;
      while (back > startMs - 30 * 60_000) {
        const s = at(back - STEP_S * 1000);
        if (!s || s.el <= 0) break;
        back -= STEP_S * 1000;
      }
      t = back - STEP_S * 1000;
      prev = at(t);
    }
    while (t < endMs && prev) {
      const t2 = t + STEP_S * 1000;
      const cur = at(t2);
      if (!cur) break;
      if (prev.el <= 0 && cur.el > 0) {
        // Rise: refine, then walk to set.
        const riseT = refine(t, t2, (ms) => (at(ms)?.el ?? -90) > 0, false);
        let u = t2;
        let s = cur;
        while (s.el > 0 && u < endMs + 30 * 60_000) {
          const n = at(u + STEP_S * 1000);
          if (!n) break;
          u += STEP_S * 1000;
          s = n;
        }
        const setT = refine(u - STEP_S * 1000, u, (ms) => (at(ms)?.el ?? -90) > 0, true);
        const pass = buildPass(sat, at, riseT, setT);
        // Ignore sub-20-second slivers (a satellite grazing 10° or clipping the shadow edge).
        if (pass && pass.end.t > startMs && pass.end.t - pass.start.t >= MIN_VISIBLE_S * 1000) out.push(pass);
        t = u;
        prev = s;
        continue;
      }
      t = t2;
      prev = cur;
    }
  }
  return out.sort((a, b) => a.start.t - b.start.t);
}

function buildPass(
  sat: { id: number; name: string },
  at: (ms: number) => State | null,
  riseT: number,
  setT: number,
): Pass | null {
  const track: PassPoint[] = [];
  for (let ms = riseT; ms <= setT; ms += SAMPLE_S * 1000) {
    const s = at(ms);
    if (s) track.push(point(ms, s));
  }
  const last = at(setT);
  if (last) track.push(point(setT, last));
  // Find the first and last visible samples (coarse), then refine each edge.
  const vis = (ms: number) => {
    const s = at(ms);
    return !!s && visible(s);
  };
  let firstIdx = -1;
  let lastIdx = -1;
  for (let i = 0; i < track.length; i++) {
    const p = track[i];
    const ok = p.el >= MIN_EL_DEG && p.sunlit && (at(p.t)?.sunAlt ?? 0) <= SUN_MAX_ALT_DEG;
    if (ok) {
      if (firstIdx < 0) firstIdx = i;
      lastIdx = i;
    }
  }
  if (firstIdx < 0) return null;
  const startT = firstIdx === 0 ? track[0].t : refine(track[firstIdx - 1].t, track[firstIdx].t, vis, false);
  const endT = lastIdx === track.length - 1 ? track[lastIdx].t : refine(track[lastIdx].t, track[lastIdx + 1].t, vis, true);
  const sStart = at(startT)!;
  const sEnd = at(endT)!;
  // Highest point inside the visible window (golden-section on elevation).
  let a = startT;
  let b = endT;
  for (let i = 0; i < 40 && b - a > 500; i++) {
    const m1 = a + (b - a) * 0.382;
    const m2 = a + (b - a) * 0.618;
    if ((at(m1)?.el ?? -90) < (at(m2)?.el ?? -90)) a = m1;
    else b = m2;
  }
  const maxT = (a + b) / 2;
  const sMax = at(maxT)!;
  // Which condition fails just outside the visible window decides why it starts/ends there.
  const reason = (ms: number): Pass['startReason'] => {
    const s = at(ms);
    if (!s || s.el < MIN_EL_DEG) return 'horizon';
    if (!s.sunlit) return 'shadow';
    if (s.sunAlt > SUN_MAX_ALT_DEG) return 'twilight';
    return 'horizon';
  };
  return {
    satId: sat.id,
    name: sat.name,
    riseT,
    setT,
    start: point(startT, sStart),
    max: point(maxT, sMax),
    end: point(endT, sEnd),
    startReason: reason(startT - 2000),
    endReason: reason(endT + 2000),
    track,
  };
}

/** Sun altitude (degrees) at an observer, same ephemeris as the pass search. */
export function sunAltitude(obs: Observer, ms: number) {
  const obsGd = { latitude: obs.lat * DEG, longitude: obs.lon * DEG, height: obs.heightKm };
  const sun = sunPos(jday(ms)).rsun;
  const AU = 149597870.7;
  const sunEcf = eciToEcf({ x: sun.x * AU, y: sun.y * AU, z: sun.z * AU }, gstime(new Date(ms)));
  return ecfToLookAngles(obsGd, sunEcf).elevation / DEG;
}
