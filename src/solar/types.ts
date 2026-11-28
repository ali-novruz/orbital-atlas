/**
 * Solar System mode: shared catalogue types. Everything in src/solar/ is one lazy chunk, imported only when the
 * Solar System workspace opens (app.ts → import('./solar/mode')).
 */

export type BodyId =
  | 'sun'
  | 'mercury'
  | 'venus'
  | 'earth'
  | 'mars'
  | 'jupiter'
  | 'saturn'
  | 'uranus'
  | 'neptune'
  | 'pluto'
  | 'ceres'
  | 'eris'
  | 'haumea'
  | 'makemake'
  | 'moon'
  | 'io'
  | 'europa'
  | 'ganymede'
  | 'callisto'
  | 'titan'
  | 'enceladus'
  | 'phobos'
  | 'deimos'
  | 'triton'
  | 'charon';

export type BodyKind = 'star' | 'planet' | 'dwarf' | 'moon';

/**
 * Two-body (Keplerian) elements, ECLIPJ2000 frame (J2000 ecliptic & equinox), centred on `center`
 * (the Sun for dwarf planets, the parent planet for moons). Propagated as an ellipse with optional linear
 * precession of node / periapsis. Angles in degrees.
 */
export interface KeplerElements {
  /** Julian Date (TDB) of the elements. */
  epochJd: number;
  /** Semi-major axis, km. */
  aKm: number;
  e: number;
  /** Inclination to the J2000 ecliptic. */
  i: number;
  /** Longitude of ascending node (on the J2000 ecliptic, from the J2000 equinox). */
  node: number;
  /** Argument of periapsis. */
  peri: number;
  /** Mean anomaly at epoch. */
  M0: number;
  /** Mean motion, deg/day. */
  n: number;
  /** Nodal precession, deg/day (0 if negligible / unknown). */
  nodeRate?: number;
  /** Apsidal precession, deg/day. */
  periRate?: number;
  /** Where these numbers come from (e.g. "JPL Horizons osculating, 2026-11-28 TDB"). */
  source: string;
}

/**
 * Rotation model in the IAU WGCCRE form: pole right ascension / declination (ICRF, J2000) and prime-meridian
 * angle W = W0 + Wd·d, where d = days since J2000.0 TDB and T = Julian centuries since J2000.0.
 * Linear terms only (periodic terms dropped) unless the body is handled by astronomy-engine RotationAxis().
 */
export interface RotationModel {
  ra0: number;
  raT?: number;
  dec0: number;
  decT?: number;
  W0: number;
  /** deg/day; negative = retrograde. */
  Wd: number;
  /** "IAU WGCCRE 2015 (Archinal et al. 2018)" etc.; say so if the pole is not measured. */
  source: string;
  /** True when the pole direction is not measured (drawn on the orbit normal) — the dossier says so. */
  poleUnknown?: boolean;
}

export interface PhysicalFacts {
  /** Mean (volumetric) radius, km. */
  radiusKm: number;
  /** For triaxial bodies (Haumea), the three semi-axes in km; drawn as an ellipsoid. */
  axesKm?: [number, number, number];
  /** kg; null = not measured. */
  massKg: number | null;
  /** g/cm³ */
  density: number | null;
  /** Mean surface gravity, m/s² (NSSDC "Surface gravity (mean)"; 1-bar level for the giant planets). */
  gravity: number | null;
  /** km/s */
  escapeKmS: number | null;
  /** Sidereal rotation period, hours; negative = retrograde. */
  rotationH: number | null;
  /** Obliquity to its orbit, degrees. */
  axialTiltDeg: number | null;
  /** Sidereal orbital period, days (around the Sun, or the parent for moons). */
  orbitalPeriodD: number | null;
  /** Semi-major axis, km (around the Sun or the parent). */
  semiMajorKm: number | null;
  eccentricity: number | null;
  /** Orbital inclination, degrees (to the ecliptic for Sun-orbiting bodies; to the parent's equator for moons). */
  inclinationDeg: number | null;
  /** Mean surface / 1-bar temperature, °C (null = not well defined). */
  meanTempC: number | null;
  /** Known moons as of the data date (planets & dwarf planets only). */
  moons?: number;
  /** Geometric albedo. */
  albedo?: number | null;
  /** Year of discovery, or null for bodies known since antiquity. */
  discovered?: number | null;
}

export interface BodyDef {
  id: BodyId;
  kind: BodyKind;
  parent: BodyId | null;
  name: { en: string; az: string };
  phys: PhysicalFacts;
  /**
   * Position source: 'astronomy-engine' uses its VSOP87/TOP2013 (planets, Pluto), GeoMoon and JupiterMoons (Galileans);
   * 'kepler' propagates `orbit`.
   */
  ephem: 'astronomy-engine' | 'kepler';
  orbit?: KeplerElements;
  /** null = use astronomy-engine RotationAxis() (Sun, Moon, planets, Pluto). */
  rotation: RotationModel | null;
  /** Data sources for the facts block (shown in the dossier). */
  factsSource: string;
}
