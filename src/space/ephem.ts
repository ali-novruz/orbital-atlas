/**
 * Near-space geometry, kept free of DOM/UI imports so scripts can audit it in Node.
 *
 * Frame: everything here is J2000/ICRF equatorial mapped to scene axes (X, Z, −Y), in Earth radii. The
 * cislunar layer applies the J2000 → of-date precession matrix on its group, exactly like the star sky.
 */
import * as A from 'astronomy-engine';
import { Vector3 } from 'three';

export const EARTH_R_KM = 6371.0;
export const AU = 149_597_870.7;
/** Lunar distance as JPL CAD uses it (1 LD = 384,400 km). */
export const LD_KM = 384_400;
const KM = 1 / EARTH_R_KM;

// IAU / DE440 gravitational parameters (km³/s²)
const GM_SUN = 132_712_440_041.279;
const GM_EARTH = 398_600.435_507;
const GM_MOON = 4_902.800_118;

export interface Track {
  t: number[];
  pv: number[];
}

/** ICRF equatorial km → scene (EQJ) Earth radii. */
export function icrfKmToScene(x: number, y: number, z: number, out = new Vector3()) {
  return out.set(x * KM, z * KM, -y * KM);
}

/** Index of the sample segment [i, i+1] that contains t (binary search), or −1 outside the track. */
export function segmentIndex(tr: Track, t: number) {
  const ts = tr.t;
  const n = ts.length;
  if (n < 2 || !(t >= ts[0] && t <= ts[n - 1])) return -1; // also rejects NaN
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (ts[mid] <= t) lo = mid;
    else hi = mid;
  }
  return lo;
}

/**
 * Cubic Hermite interpolation on position + velocity samples (km, km/s). Exact to O(h⁴) — at 1 h steps the
 * error for a flyby 50,000 km out is well below a kilometre. Returns km in ICRF, or null outside the track.
 */
export function hermiteKm(tr: Track, t: number, out: { x: number; y: number; z: number; vx: number; vy: number; vz: number }) {
  const i = segmentIndex(tr, t);
  if (i < 0) return null;
  const t0 = tr.t[i];
  const h = (tr.t[i + 1] - t0) / 1000; // s
  const s = (t - t0) / 1000 / h;
  const s2 = s * s;
  const s3 = s2 * s;
  const h00 = 2 * s3 - 3 * s2 + 1;
  const h10 = s3 - 2 * s2 + s;
  const h01 = -2 * s3 + 3 * s2;
  const h11 = s3 - s2;
  // Derivatives (per s, divided by h for physical velocity)
  const d00 = (6 * s2 - 6 * s) / h;
  const d10 = 3 * s2 - 4 * s + 1;
  const d01 = (-6 * s2 + 6 * s) / h;
  const d11 = 3 * s2 - 2 * s;
  const a = i * 6;
  const b = a + 6;
  const pv = tr.pv;
  out.x = h00 * pv[a] + h10 * h * pv[a + 3] + h01 * pv[b] + h11 * h * pv[b + 3];
  out.y = h00 * pv[a + 1] + h10 * h * pv[a + 4] + h01 * pv[b + 1] + h11 * h * pv[b + 4];
  out.z = h00 * pv[a + 2] + h10 * h * pv[a + 5] + h01 * pv[b + 2] + h11 * h * pv[b + 5];
  out.vx = d00 * pv[a] + d10 * pv[a + 3] + d01 * pv[b] + d11 * pv[b + 3];
  out.vy = d00 * pv[a + 1] + d10 * pv[a + 4] + d01 * pv[b + 1] + d11 * pv[b + 4];
  out.vz = d00 * pv[a + 2] + d10 * pv[a + 5] + d01 * pv[b + 2] + d11 * pv[b + 5];
  return out;
}

/** Scene (EQJ) position at time t, or null outside the track. */
export function trackScene(tr: Track, t: number, out = new Vector3()) {
  const k = hermiteKm(tr, t, _pv);
  return k ? icrfKmToScene(k.x, k.y, k.z, out) : null;
}
const _pv = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };

/**
 * Densified polyline of a track between t0 and t1 (ms), `perSeg` points per sample interval, scene units.
 * Also returns each vertex's time so shaders can fade by time from closest approach.
 */
export function trackPolyline(tr: Track, t0: number, t1: number, perSeg: number) {
  const pos: number[] = [];
  const times: number[] = [];
  const v = new Vector3();
  if (tr.t.length < 2) return { pos, times };
  const a = Math.max(t0, tr.t[0]);
  const b = Math.min(t1, tr.t[tr.t.length - 1]);
  if (!(a < b)) return { pos, times }; // window outside the track
  const push = (t: number) => {
    trackScene(tr, t, v);
    pos.push(v.x, v.y, v.z);
    times.push(t);
  };
  push(a);
  for (let i = 0; i < tr.t.length - 1; i++) {
    const s0 = tr.t[i];
    const s1 = tr.t[i + 1];
    if (s1 < a || s0 > b) continue;
    for (let k = 0; k < perSeg; k++) {
      const t = s0 + ((s1 - s0) * k) / perSeg;
      if (t > a && t < b) push(t);
    }
  }
  push(b);
  return { pos, times };
}

/** Closest approach on a track by golden-section refinement around the nearest sample. */
export function closestApproach(tr: Track) {
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < tr.t.length; i++) {
    const a = i * 6;
    const d = Math.hypot(tr.pv[a], tr.pv[a + 1], tr.pv[a + 2]);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  let lo = tr.t[Math.max(0, best - 1)];
  let hi = tr.t[Math.min(tr.t.length - 1, best + 1)];
  const dist = (t: number) => {
    const k = hermiteKm(tr, t, _pv)!;
    return Math.hypot(k.x, k.y, k.z);
  };
  const g = (Math.sqrt(5) - 1) / 2;
  let c = hi - g * (hi - lo);
  let d = lo + g * (hi - lo);
  for (let it = 0; it < 80 && hi - lo > 50; it++) {
    if (dist(c) < dist(d)) hi = d;
    else lo = c;
    c = hi - g * (hi - lo);
    d = lo + g * (hi - lo);
  }
  const t = (lo + hi) / 2;
  const k = hermiteKm(tr, t, _pv)!;
  return { t, km: Math.hypot(k.x, k.y, k.z), speed: Math.hypot(k.vx, k.vy, k.vz) };
}

/**
 * Sun–Earth collinear Lagrange points (L1 sunward, L2 anti-sunward), in the circular restricted three-body
 * problem of the Sun and the Earth–Moon barycentre (EMB), at the instantaneous Sun–EMB distance.
 * Returns geocentric scene (EQJ) positions, Earth radii, plus the geocentric distances in km.
 */
export function sunEarthLagrange(date: Date, l1 = new Vector3(), l2 = new Vector3()) {
  const mu = (GM_EARTH + GM_MOON) / (GM_SUN + GM_EARTH + GM_MOON);
  // Geocentric J2000 vectors (geometric, no aberration), AU
  const sun = A.GeoVector(A.Body.Sun, date, false);
  const moon = A.GeoMoon(date);
  const f = GM_MOON / (GM_EARTH + GM_MOON);
  const emb = { x: moon.x * f, y: moon.y * f, z: moon.z * f };
  const sx = sun.x - emb.x;
  const sy = sun.y - emb.y;
  const sz = sun.z - emb.z;
  const R = Math.hypot(sx, sy, sz); // Sun–EMB distance, AU
  const ux = sx / R;
  const uy = sy / R;
  const uz = sz / R;
  // Distance γ (units of R) of L1 / L2 from the EMB: roots of the collinear-point quintics (Newton).
  const solve = (sign: 1 | -1) => {
    let g = Math.cbrt(mu / 3);
    for (let i = 0; i < 50; i++) {
      // L1: γ⁵ − (3−μ)γ⁴ + (3−2μ)γ³ − μγ² + 2μγ − μ = 0 ; L2: γ⁵ + (3−μ)γ⁴ + (3−2μ)γ³ − μγ² − 2μγ − μ = 0
      const F = g ** 5 - sign * (3 - mu) * g ** 4 + (3 - 2 * mu) * g ** 3 - mu * g * g + sign * 2 * mu * g - mu;
      const dF = 5 * g ** 4 - sign * 4 * (3 - mu) * g ** 3 + 3 * (3 - 2 * mu) * g * g - 2 * mu * g + sign * 2 * mu;
      const step = F / dF;
      g -= step;
      if (Math.abs(step) < 1e-15) break;
    }
    return g;
  };
  const g1 = solve(1);
  const g2 = solve(-1);
  const p1 = { x: emb.x + ux * g1 * R, y: emb.y + uy * g1 * R, z: emb.z + uz * g1 * R };
  const p2 = { x: emb.x - ux * g2 * R, y: emb.y - uy * g2 * R, z: emb.z - uz * g2 * R };
  icrfKmToScene(p1.x * AU, p1.y * AU, p1.z * AU, l1);
  icrfKmToScene(p2.x * AU, p2.y * AU, p2.z * AU, l2);
  return {
    l1,
    l2,
    l1Km: Math.hypot(p1.x, p1.y, p1.z) * AU,
    l2Km: Math.hypot(p2.x, p2.y, p2.z) * AU,
    l1IcrfKm: [p1.x * AU, p1.y * AU, p1.z * AU] as const,
    l2IcrfKm: [p2.x * AU, p2.y * AU, p2.z * AU] as const,
  };
}

/** The Moon's real geocentric path (astronomy-engine ephemeris) from t0 to t1, scene EQJ units. */
export function moonPath(t0: number, t1: number, stepMs: number) {
  const pos: number[] = [];
  const times: number[] = [];
  for (let t = t0; t <= t1 + 1; t += stepMs) {
    const m = A.GeoMoon(new Date(t));
    pos.push(m.x * AU * KM, m.z * AU * KM, -m.y * AU * KM);
    times.push(t);
  }
  return { pos, times };
}

/** Ecliptic pole (J2000 obliquity 23.4392911°) as a scene EQJ unit vector. */
export function eclipticPole(out = new Vector3()) {
  const e = (23.4392911 * Math.PI) / 180;
  // Equatorial (0, −sin ε, cos ε) → scene (x, z, −y)
  return out.set(0, Math.cos(e), Math.sin(e));
}

/** Rough diameter range (m) from absolute magnitude H for geometric albedo 0.25 … 0.05. */
export function diameterRangeM(H: number) {
  const d = (p: number) => (1329 / Math.sqrt(p)) * Math.pow(10, -0.2 * H) * 1000;
  return [d(0.25), d(0.05)] as const;
}

/**
 * Sun–Earth rotating frame at `date` (scene EQJ unit vectors): x toward the Sun, z the ecliptic pole, y = z × x.
 * Halo / Lissajous orbits around L1 and L2 are drawn in this frame, as mission plots show them; in the inertial
 * frame they smear into a 1°/day arc around the Earth.
 */
export function sunEarthFrame(date: Date, x = new Vector3(), y = new Vector3(), z = new Vector3()) {
  const s = A.GeoVector(A.Body.Sun, date, false);
  x.set(s.x, s.z, -s.y);
  eclipticPole(z);
  x.addScaledVector(z, -x.dot(z)).normalize();
  y.crossVectors(z, x);
  return { x, y, z };
}
