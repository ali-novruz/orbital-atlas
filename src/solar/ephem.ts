/**
 * Solar System ephemeris: where every body is and how it is turned, at a given instant.
 *
 * Frame: ECLIPJ2000 (J2000 ecliptic & equinox), drawn as scene = (x, z, −y) so the ecliptic is the horizontal plane.
 * Planets & Pluto: astronomy-engine HelioVector (VSOP87 / Pluto integration). Moon: GeoMoon. Galileans: JupiterMoons.
 * Dwarf planets and the other moons: two-body propagation of JPL Horizons osculating elements (catalog.ts).
 * Spin: IAU WGCCRE pole + prime meridian (astronomy-engine RotationAxis, or the catalogue's linear model).
 */
import * as A from 'astronomy-engine-solar'; // this chunk's own copy (vite.config.ts alias)
import { Matrix4, Vector3 } from 'three';
import type { BodyDef, BodyId, KeplerElements, RotationModel } from './types';

export const AU_KM = 149_597_870.7;
const DEG = Math.PI / 180;
const OBL = 23.4392911 * DEG; // J2000 mean obliquity (IAU 1976), the ECLIPJ2000 definition
const cosE = Math.cos(OBL);
const sinE = Math.sin(OBL);

const AE_BODY: Partial<Record<BodyId, A.Body>> = {
  sun: A.Body.Sun,
  mercury: A.Body.Mercury,
  venus: A.Body.Venus,
  earth: A.Body.Earth,
  mars: A.Body.Mars,
  jupiter: A.Body.Jupiter,
  saturn: A.Body.Saturn,
  uranus: A.Body.Uranus,
  neptune: A.Body.Neptune,
  pluto: A.Body.Pluto,
  moon: A.Body.Moon,
};

/** EQJ (ICRF equator) → ECLIPJ2000 → scene axes, in place. */
export function eqjToScene(x: number, y: number, z: number, out: Vector3): Vector3 {
  const ex = x;
  const ey = y * cosE + z * sinE;
  const ez = -y * sinE + z * cosE;
  return out.set(ex, ez, -ey);
}
/** ECLIPJ2000 → scene axes. */
export function eclToScene(x: number, y: number, z: number, out: Vector3): Vector3 {
  return out.set(x, z, -y);
}

/** Days since J2000.0 (TT ≈ TDB to < 2 ms). */
export function daysJ2000(date: Date): number {
  return A.MakeTime(date).tt;
}

function solveKepler(M: number, e: number): number {
  let E = e < 0.8 ? M : Math.PI;
  for (let k = 0; k < 30; k++) {
    const d = (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
    E -= d;
    if (Math.abs(d) < 1e-12) break;
  }
  return E;
}

/** Orbital-plane → ECLIPJ2000 rotation for the elements' node / inclination / periapsis at `d` (days since J2000). */
function keplerBasis(o: KeplerElements, d: number) {
  const dt = d + 2451545.0 - o.epochJd;
  const node = (o.node + (o.nodeRate ?? 0) * dt) * DEG;
  const peri = (o.peri + (o.periRate ?? 0) * dt) * DEG;
  const inc = o.i * DEG;
  const cO = Math.cos(node), sO = Math.sin(node), cw = Math.cos(peri), sw = Math.sin(peri), ci = Math.cos(inc), si = Math.sin(inc);
  // P = periapsis direction, Q = 90° ahead in the orbit plane
  return {
    P: [cO * cw - sO * sw * ci, sO * cw + cO * sw * ci, sw * si] as const,
    Q: [-cO * sw - sO * cw * ci, -sO * sw + cO * cw * ci, cw * si] as const,
    M: (o.M0 + o.n * dt) * DEG,
  };
}

/** Kepler position (km, ECLIPJ2000, relative to the elements' centre) → scene axes. */
export function keplerPosition(o: KeplerElements, d: number, out: Vector3): Vector3 {
  const { P, Q, M } = keplerBasis(o, d);
  const E = solveKepler(((M % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI), o.e);
  const xp = o.aKm * (Math.cos(E) - o.e);
  const yp = o.aKm * Math.sqrt(1 - o.e * o.e) * Math.sin(E);
  return eclToScene(P[0] * xp + Q[0] * yp, P[1] * xp + Q[1] * yp, P[2] * xp + Q[2] * yp, out);
}

/** The osculating ellipse at `d`, sampled evenly in eccentric anomaly (dense near periapsis), km, scene axes. */
export function keplerEllipse(o: KeplerElements, d: number, n: number): Vector3[] {
  const { P, Q } = keplerBasis(o, d);
  const b = o.aKm * Math.sqrt(1 - o.e * o.e);
  const pts: Vector3[] = [];
  for (let k = 0; k <= n; k++) {
    const E = (k / n) * 2 * Math.PI;
    const xp = o.aKm * (Math.cos(E) - o.e);
    const yp = b * Math.sin(E);
    pts.push(eclToScene(P[0] * xp + Q[0] * yp, P[1] * xp + Q[1] * yp, P[2] * xp + Q[2] * yp, new Vector3()));
  }
  return pts;
}

/**
 * Position of a body relative to its parent (moons) or the Sun (everything else), km, scene axes.
 * `jm` is JupiterMoons() for the same instant (computed once per frame).
 */
export function relativePosition(def: BodyDef, date: Date, d: number, jm: A.JupiterMoonsInfo | null, out: Vector3): Vector3 {
  if (def.id === 'sun') return out.set(0, 0, 0);
  if (def.ephem === 'kepler') {
    if (!def.orbit) throw new Error(`solar: ${def.id} has ephem 'kepler' but no orbit elements`);
    return keplerPosition(def.orbit, d, out);
  }
  if (def.id === 'moon') {
    const v = A.GeoMoon(date);
    return eqjToScene(v.x * AU_KM, v.y * AU_KM, v.z * AU_KM, out);
  }
  if (def.id === 'io' || def.id === 'europa' || def.id === 'ganymede' || def.id === 'callisto') {
    const s = (jm ?? A.JupiterMoons(date))[def.id];
    return eqjToScene(s.x * AU_KM, s.y * AU_KM, s.z * AU_KM, out);
  }
  const b = AE_BODY[def.id];
  if (b === undefined) throw new Error(`solar: no astronomy-engine body for ${def.id}`);
  const v = A.HelioVector(b, date);
  return eqjToScene(v.x * AU_KM, v.y * AU_KM, v.z * AU_KM, out);
}

/**
 * Orbit path around the parent / Sun, km, scene axes: the real ephemeris sampled over one period centred on `date`
 * for astronomy-engine bodies (so perturbations show), the osculating ellipse for Kepler bodies.
 */
export function orbitPath(def: BodyDef, date: Date, d: number, n: number): Vector3[] {
  if (def.id === 'sun') return [];
  if (def.ephem === 'kepler') return keplerEllipse(def.orbit!, d, n);
  const P = def.phys.orbitalPeriodD;
  if (!P) throw new Error(`solar: ${def.id} needs phys.orbitalPeriodD to draw its orbit`);
  const pts: Vector3[] = [];
  const t0 = date.getTime() - (P * 86400e3) / 2;
  for (let k = 0; k <= n; k++) {
    const t = new Date(t0 + (k / n) * P * 86400e3);
    pts.push(relativePosition(def, t, 0, null, new Vector3()));
  }
  return pts;
}

const tmpP = new Vector3();
const tmpQ = new Vector3();
const tmpZ = new Vector3();

/**
 * Body orientation: `tilt` = the equator frame with the prime meridian at the node Q (local +Y = north pole,
 * +X = Q); `spin` = W (radians) about local +Y. Rings and the equatorial plane hang off `tilt`.
 * Texture convention (see scene.ts): longitude 0 at local +X, east towards −Z.
 */
export function orientation(def: BodyDef, date: Date, d: number, tilt: Matrix4): number {
  let ra: number, dec: number, W: number;
  const r: RotationModel | null = def.rotation;
  if (!r) {
    const b = AE_BODY[def.id];
    if (b === undefined) throw new Error(`solar: ${def.id} has no rotation model`);
    const ax = A.RotationAxis(b, date);
    ra = ax.ra * 15;
    dec = ax.dec;
    W = ax.spin;
  } else {
    const T = d / 36525;
    ra = r.ra0 + (r.raT ?? 0) * T;
    dec = r.dec0 + (r.decT ?? 0) * T;
    W = r.W0 + r.Wd * d;
  }
  const a = ra * DEG;
  const de = dec * DEG;
  // pole (EQJ) and node of the body equator on the ICRF equator, Q = ẑ × pole
  const px = Math.cos(de) * Math.cos(a), py = Math.cos(de) * Math.sin(a), pz = Math.sin(de);
  eqjToScene(px, py, pz, tmpP);
  // Q = ẑ × pole, i.e. the equator's ascending node at RA α0 + 90° (IAU), taken from α0 itself: stays defined
  // for Earth, whose pole is within a fraction of a degree of ẑ.
  eqjToScene(-Math.sin(a), Math.cos(a), 0, tmpQ);
  tmpZ.crossVectors(tmpQ, tmpP); // X × Y
  tilt.makeBasis(tmpQ, tmpP, tmpZ);
  return (((W % 360) + 360) % 360) * DEG;
}
