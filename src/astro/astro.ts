/**
 * Astronomy + reference frames.
 *
 * Scene frame = true equator & equinox of date (EQD), which is what SGP4's TEME output and the
 * apparent sidereal time are referenced to (they differ by the equation of the equinoxes, < 1.2 s).
 * Mapping from equatorial (X → vernal equinox, Z → north pole) to three.js: scene = (X, Z, −Y).
 * The Earth group is rotated about +Y by the Greenwich apparent sidereal angle; a body-fixed point at
 * (lat, lon) therefore lands at local (cosφ·cosλ, sinφ, −cosφ·sinλ).
 */
import * as A from 'astronomy-engine';
import { Matrix4, Vector3 } from 'three';
import { tr, type MoonPhaseKey } from '../ui/i18n';

export const EARTH_RADIUS_KM = 6371.0;
export const KM = 1 / EARTH_RADIUS_KM; // scene units per km
export const AU_KM = 149_597_870.7;
export const DEG = Math.PI / 180;

/** Equatorial vector (any length) to scene coordinates. */
export function eqToScene(x: number, y: number, z: number, out = new Vector3()) {
  return out.set(x, z, -y);
}

/** Earth-fixed geodetic (spherical) lat/lon in degrees → Earth-group local position at radius r. */
export function latLonToLocal(latDeg: number, lonDeg: number, r = 1, out = new Vector3()) {
  const la = latDeg * DEG;
  const lo = lonDeg * DEG;
  const c = Math.cos(la);
  return out.set(r * c * Math.cos(lo), r * Math.sin(la), -r * c * Math.sin(lo));
}

/** Inverse of latLonToLocal (local Earth-group coordinates). */
export function localToLatLon(v: Vector3) {
  const r = v.length();
  return { lat: Math.asin(v.y / r) / DEG, lon: Math.atan2(-v.z, v.x) / DEG };
}

/** Greenwich apparent sidereal angle in radians. */
export function siderealAngle(date: Date) {
  return (A.SiderealTime(date) / 24) * Math.PI * 2;
}

const rotEqjEqdCache = { t: NaN, rot: null as A.RotationMatrix | null };
function eqjToEqd(date: Date) {
  // Precession/nutation changes slowly; cache per simulated hour.
  const hour = Math.floor(date.getTime() / 3_600_000);
  if (rotEqjEqdCache.t !== hour) {
    rotEqjEqdCache.t = hour;
    rotEqjEqdCache.rot = A.Rotation_EQJ_EQD(date);
  }
  return rotEqjEqdCache.rot!;
}

/** Matrix taking J2000 (EQJ) equatorial scene vectors into the of-date scene frame. */
export function precessionMatrix(date: Date, out = new Matrix4()) {
  const r = eqjToEqd(date).rot; // r[i][j]: column-major style from astronomy-engine (v' = sum_i r[i][j] v[i])
  // Build equatorial 3x3 M with v'_j = Σ_i r[i][j] v_i, then conjugate with the axis map S: (x,y,z)->(x,z,-y).
  const M = [
    [r[0][0], r[1][0], r[2][0]],
    [r[0][1], r[1][1], r[2][1]],
    [r[0][2], r[1][2], r[2][2]],
  ];
  // Scene matrix = S M S^-1. S rows: sx=x, sy=z, sz=-y.
  const S = [
    [1, 0, 0],
    [0, 0, 1],
    [0, -1, 0],
  ];
  const Si = [
    [1, 0, 0],
    [0, 0, -1],
    [0, 1, 0],
  ];
  const mul = (a: number[][], b: number[][]) =>
    a.map((row, i) => b[0].map((_, j) => row.reduce((s, _v, k) => s + a[i][k] * b[k][j], 0)));
  const R = mul(mul(S, M), Si);
  return out.set(R[0][0], R[0][1], R[0][2], 0, R[1][0], R[1][1], R[1][2], 0, R[2][0], R[2][1], R[2][2], 0, 0, 0, 0, 1);
}

function vecEqd(v: A.Vector, date: Date) {
  return A.RotateVector(eqjToEqd(date), v);
}

/** Unit vector from Earth to Sun in the scene frame + distance in AU. */
export function sunVector(date: Date, out = new Vector3()) {
  const v = vecEqd(A.GeoVector(A.Body.Sun, date, true), date);
  const d = Math.hypot(v.x, v.y, v.z);
  eqToScene(v.x / d, v.y / d, v.z / d, out);
  return { dir: out, distanceAu: d };
}

/** Moon geocentric position in scene units (Earth radii) + illuminated fraction & phase angle. */
export function moonState(date: Date, out = new Vector3()) {
  const v = vecEqd(A.GeoMoon(date), date);
  eqToScene(v.x * AU_KM * KM, v.y * AU_KM * KM, v.z * AU_KM * KM, out);
  const illum = A.Illumination(A.Body.Moon, date);
  return { pos: out, distanceKm: Math.hypot(v.x, v.y, v.z) * AU_KM, fraction: illum.phase_fraction, phaseAngle: illum.phase_angle };
}

/** Sub-solar point (lat/lon in degrees). */
export function subSolarPoint(date: Date) {
  const s = sunVector(date).dir;
  const theta = siderealAngle(date);
  // Undo Earth rotation (rotate about +Y by -theta) to get body-fixed direction.
  const c = Math.cos(-theta);
  const sn = Math.sin(-theta);
  const lx = s.x * c + s.z * sn;
  const lz = -s.x * sn + s.z * c;
  return localToLatLon(new Vector3(lx, s.y, lz));
}

export function moonPhaseKey(phaseAngleDeg: number, waxing: boolean): MoonPhaseKey {
  const f = (1 + Math.cos(phaseAngleDeg * DEG)) / 2;
  if (f < 0.03) return 'new';
  if (f > 0.97) return 'full';
  if (Math.abs(f - 0.5) < 0.06) return waxing ? 'firstQuarter' : 'lastQuarter';
  if (f < 0.5) return waxing ? 'waxingCrescent' : 'waningCrescent';
  return waxing ? 'waxingGibbous' : 'waningGibbous';
}

export function moonPhaseName(phaseAngleDeg: number, waxing: boolean) {
  return tr().moonPhases[moonPhaseKey(phaseAngleDeg, waxing)];
}

export function moonWaxing(date: Date) {
  return A.MoonPhase(date) < 180;
}

/** Equatorial RA (hours) / Dec (deg) J2000 to unit scene vector (EQJ scene frame). */
export function raDecToScene(raHours: number, decDeg: number, r = 1, out = new Vector3()) {
  const ra = raHours * 15 * DEG;
  const dec = decDeg * DEG;
  const c = Math.cos(dec);
  return eqToScene(r * c * Math.cos(ra), r * c * Math.sin(ra), r * Math.sin(dec), out);
}

const _Y = new Vector3(0, 1, 0);
/** Geographic point under an inertial-frame position, given the Earth's rotation angle. */
export function nadirLatLonOf(pos: Vector3, earthAngle: number) {
  return localToLatLon(pos.clone().applyAxisAngle(_Y, -earthAngle));
}
