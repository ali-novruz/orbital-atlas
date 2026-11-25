/**
 * Pure mathematical geography, geodesy & solar astronomy utilities.
 *
 * Covers:
 *  - Great-circle distance (Vincenty spherical formula), bearing, slerp interpolation
 *  - Spherical polygon area via Girard / L'Huilier spherical excess
 *  - Solar declination, subsolar point, Equation of Time, True Solar Time
 *  - Exact equinox/solstice moments & daylight/night duration (with polar day/night detection)
 *  - Antimeridian-safe point-in-polygon time-zone lookup
 */
import * as A from 'astronomy-engine';
import { DEG, EARTH_RADIUS_KM, latLonToLocal, localToLatLon, siderealAngle, sunVector } from '../../astro/astro';
import { Vector3 } from 'three';

export const KM_TO_MI = 0.6213711922;
export const KM2_TO_MI2 = 0.3861021585;
export const OBLIQUITY_DEG = 23.4392911;

export interface GeoPoint {
  lat: number;
  lon: number;
  label?: string;
  /** Named profile vertex (presets): shown on its pin. */
  name?: { en: string; az: string };
  /**
   * Surveyed / conventional height of a named place (m). ETOPO cells (1′ ≈ 1.8 km) average sharp summits, so the grid
   * reads hundreds of metres low there; pins show this value instead, so they agree with lesson text.
   */
  refM?: number;
}

/** Normalize longitude to [-180, 180]. */
export function normLon(lon: number): number {
  let l = ((lon + 180) % 360 + 360) % 360 - 180;
  if (l === -180 && lon > 0) l = 180;
  return l;
}

/** Central angle (radians) between two lat/lon points using the numerically stable Vincenty spherical formula. */
export function centralAngle(a: GeoPoint, b: GeoPoint): number {
  const f1 = a.lat * DEG;
  const f2 = b.lat * DEG;
  const dl = (b.lon - a.lon) * DEG;
  const cf1 = Math.cos(f1);
  const sf1 = Math.sin(f1);
  const cf2 = Math.cos(f2);
  const sf2 = Math.sin(f2);
  const cdl = Math.cos(dl);
  const sdl = Math.sin(dl);
  const y = Math.hypot(cf2 * sdl, cf1 * sf2 - sf1 * cf2 * cdl);
  const x = sf1 * sf2 + cf1 * cf2 * cdl;
  return Math.atan2(y, x);
}

/** Great-circle surface distance in kilometres. */
export function greatCircleKm(a: GeoPoint, b: GeoPoint): number {
  return centralAngle(a, b) * EARTH_RADIUS_KM;
}

/** Initial forward azimuth (bearing in degrees, 0° = North, 90° = East). */
export function initialBearing(a: GeoPoint, b: GeoPoint): number {
  const f1 = a.lat * DEG;
  const f2 = b.lat * DEG;
  const dl = (b.lon - a.lon) * DEG;
  const y = Math.sin(dl) * Math.cos(f2);
  const x = Math.cos(f1) * Math.sin(f2) - Math.sin(f1) * Math.cos(f2) * Math.cos(dl);
  return ((Math.atan2(y, x) / DEG) + 360) % 360;
}

/** Interpolate n+1 points along the great circle from a to b (unit-sphere slerp). */
export function sampleGreatCircle(a: GeoPoint, b: GeoPoint, steps: number): GeoPoint[] {
  const va = latLonToLocal(a.lat, a.lon, 1);
  const vb = latLonToLocal(b.lat, b.lon, 1);
  const dot = Math.max(-1, Math.min(1, va.dot(vb)));
  const omega = Math.acos(dot);
  const sinO = Math.sin(omega);
  const out: GeoPoint[] = [];
  const tmp = new Vector3();
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    if (sinO < 1e-6) {
      tmp.copy(va).lerp(vb, t).normalize();
    } else {
      const k1 = Math.sin((1 - t) * omega) / sinO;
      const k2 = Math.sin(t * omega) / sinO;
      tmp.set(va.x * k1 + vb.x * k2, va.y * k1 + vb.y * k2, va.z * k1 + vb.z * k2).normalize();
    }
    const ll = localToLatLon(tmp);
    out.push({ lat: ll.lat, lon: ll.lon });
  }
  return out;
}

/**
 * Exact spherical polygon area in km² via spherical excess (Chamberlain & Duquette 2007 / JPL).
 * Works cleanly for any simple polygon (small city block to whole continents).
 */
export function sphericalPolygonAreaKm2(pts: GeoPoint[]): number {
  const n = pts.length;
  if (n < 3) return 0;
  // Convert to unit vectors and sum signed spherical triangle excesses around centroid/pole.
  const vecs = pts.map((p) => latLonToLocal(p.lat, p.lon, 1));
  // Reference vertex v0: decompose fan of spherical triangles (v0, vi, v{i+1}) using Eriksson's solid-angle formula:
  // tan(Ω/2) = det(a, b, c) / (1 + a·b + b·c + c·a)
  const v0 = vecs[0];
  let totalExcess = 0;
  const cross = new Vector3();
  for (let i = 1; i < n - 1; i++) {
    const a = v0;
    const b = vecs[i];
    const c = vecs[i + 1];
    cross.crossVectors(b, c);
    const num = a.dot(cross);
    const den = 1 + a.dot(b) + b.dot(c) + c.dot(a);
    totalExcess += 2 * Math.atan2(num, den);
  }
  const area = Math.abs(totalExcess) * EARTH_RADIUS_KM * EARTH_RADIUS_KM;
  // Guard against complementary exterior wrap if > 2πR²
  const maxHalf = 2 * Math.PI * EARTH_RADIUS_KM * EARTH_RADIUS_KM;
  return area > maxHalf ? 4 * Math.PI * EARTH_RADIUS_KM * EARTH_RADIUS_KM - area : area;
}

// ---------------------------------------------------------------------------
// Solar Astronomy & Seasons (23.44° Axial Tilt)
// ---------------------------------------------------------------------------

export type SeasonId = 'vernal' | 'summer' | 'autumnal' | 'winter';

export interface SeasonJump {
  id: SeasonId;
  date: Date;
  subsolarLat: number;
}

/** Exact astronomical equinox/solstice moments for a given year (via astronomy-engine). */
export function getSeasonMoments(year: number): Record<SeasonId, Date> {
  const s = A.Seasons(year);
  return {
    vernal: s.mar_equinox.date,
    summer: s.jun_solstice.date,
    autumnal: s.sep_equinox.date,
    winter: s.dec_solstice.date,
  };
}

/** Solar declination (degrees, +23.44° June solstice .. -23.44° Dec solstice) and subsolar longitude. */
export function solarGeometry(date: Date) {
  const s = sunVector(date).dir;
  const theta = siderealAngle(date);
  const c = Math.cos(-theta);
  const sn = Math.sin(-theta);
  const lx = s.x * c + s.z * sn;
  const lz = -s.x * sn + s.z * c;
  const ll = localToLatLon(new Vector3(lx, s.y, lz));
  return {
    subsolarLat: ll.lat,
    subsolarLon: ll.lon,
    sunBodyDir: new Vector3(lx, s.y, lz).normalize(),
  };
}

/**
 * Equation of Time (minutes, apparent solar time minus mean solar time).
 * Computed directly from the true subsolar longitude vs UTC mean solar longitude!
 * At 12:00 UTC mean sun is at 0° lon; true sun is at subsolarLon.
 * EoT (min) = -4 * wrap180(subsolarLon - meanSunLon).
 */
export function equationOfTimeMin(date: Date): number {
  const { subsolarLon } = solarGeometry(date);
  const utcHours =
    date.getUTCHours() +
    date.getUTCMinutes() / 60 +
    date.getUTCSeconds() / 3600 +
    date.getUTCMilliseconds() / 3_600_000;
  // Mean sun sits at longitude (12 - utcHours) * 15°
  const meanSunLon = normLon((12 - utcHours) * 15);
  // True sun ahead (west, more negative lon) means apparent solar time > mean solar time
  const diffDeg = normLon(meanSunLon - subsolarLon);
  return diffDeg * 4;
}

/** True Solar Time (hours in [0, 24)) at longitude lonDeg for UTC Date. */
export function trueSolarTimeHours(date: Date, lonDeg: number): { hours: number; eotMin: number } {
  const eotMin = equationOfTimeMin(date);
  const utcHours =
    date.getUTCHours() +
    date.getUTCMinutes() / 60 +
    date.getUTCSeconds() / 3600;
  const tst = ((utcHours + lonDeg / 15 + eotMin / 60) % 24 + 24) % 24;
  return { hours: tst, eotMin };
}

/** Format fractional hours [0, 24) as HH:MM:SS. */
export function formatHMS(hours: number): string {
  const totalSec = Math.floor((((hours % 24) + 24) % 24) * 3600);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/** Format duration in hours as "14h 58m" or "14 s 58 d". */
export function formatDurationHM(hours: number, hUnit: string, mUnit: string): string {
  if (hours <= 0.001) return `0${hUnit} 00${mUnit}`;
  if (hours >= 23.999) return `24${hUnit} 00${mUnit}`;
  const totalMin = Math.round(hours * 60);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return `${h}${hUnit} ${String(m).padStart(2, '0')}${mUnit}`;
}

export interface DaylightInfo {
  daylightHours: number;
  nightHours: number;
  polar: 'day' | 'night' | null;
  noonAltitudeDeg: number;
  sunriseLocalSolar: number | null;
  sunsetLocalSolar: number | null;
  subsolarLat: number;
}

/**
 * Daylight & night duration at latitude latDeg for a given UTC date,
 * accounting for standard solar disc radius + atmospheric refraction (-0.833°).
 */
export function computeDaylight(latDeg: number, date: Date): DaylightInfo {
  const { subsolarLat } = solarGeometry(date);
  const phi = Math.max(-89.99, Math.min(89.99, latDeg)) * DEG;
  const dec = subsolarLat * DEG;
  const h0 = -0.833 * DEG; // standard sunrise/sunset altitude
  const cosH = (Math.sin(h0) - Math.sin(phi) * Math.sin(dec)) / (Math.cos(phi) * Math.cos(dec));
  const noonAlt = Math.max(-90, 90 - Math.abs(latDeg - subsolarLat));

  if (cosH <= -1) {
    return {
      daylightHours: 24,
      nightHours: 0,
      polar: 'day',
      noonAltitudeDeg: noonAlt,
      sunriseLocalSolar: null,
      sunsetLocalSolar: null,
      subsolarLat,
    };
  }
  if (cosH >= 1) {
    return {
      daylightHours: 0,
      nightHours: 24,
      polar: 'night',
      noonAltitudeDeg: noonAlt,
      sunriseLocalSolar: null,
      sunsetLocalSolar: null,
      subsolarLat,
    };
  }
  const H = Math.acos(cosH) / DEG; // hour angle in degrees
  const daylightHours = (2 * H) / 15;
  const nightHours = 24 - daylightHours;
  return {
    daylightHours,
    nightHours,
    polar: null,
    noonAltitudeDeg: noonAlt,
    sunriseLocalSolar: 12 - daylightHours / 2,
    sunsetLocalSolar: 12 + daylightHours / 2,
    subsolarLat,
  };
}

// ---------------------------------------------------------------------------
// Time Zone GeoJSON Lookup
// ---------------------------------------------------------------------------

export interface TimeZoneFeature {
  /** UTC offset in hours (e.g. 4, 5.5, -5) */
  z: number;
  /** Formatted offset e.g. "UTC+04:00" */
  n: string;
  /** Region / country list */
  p: string;
  /** [minLon, minLat, maxLon, maxLat] */
  b: [number, number, number, number];
  /** Polygon outer rings [[lon, lat], ...] */
  r: [number, number][][];
}

export interface TimeZoneDataset {
  source: string;
  zones: TimeZoneFeature[];
}

function pointInRing(lon: number, lat: number, ring: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-12) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

export function formatUtcOffset(hours: number): string {
  const sign = hours >= 0 ? '+' : '-';
  const ah = Math.abs(hours);
  const h = Math.floor(ah);
  const m = Math.round((ah - h) * 60);
  return `UTC${sign}${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export interface TimeZoneLookup {
  feature: TimeZoneFeature | null;
  offsetHours: number;
  offsetLabel: string;
  places: string;
  /** Standard theoretical 15°-band solar zone (Math.round(lon / 15)) */
  solarZoneHours: number;
}

export function lookupTimeZone(lat: number, lon: number, dataset: TimeZoneDataset | null): TimeZoneLookup {
  const nlon = normLon(lon);
  const solarZoneHours = Math.max(-12, Math.min(12, Math.round(nlon / 15)));
  if (dataset) {
    // Prefer smallest bounding-box match (handles enclaves / smaller national zones inside ocean bands)
    let best: TimeZoneFeature | null = null;
    let bestArea = Infinity;
    for (const f of dataset.zones) {
      const [minLon, minLat, maxLon, maxLat] = f.b;
      if (nlon < minLon || nlon > maxLon || lat < minLat || lat > maxLat) continue;
      let hit = false;
      for (const ring of f.r) {
        if (pointInRing(nlon, lat, ring)) {
          hit = true;
          break;
        }
      }
      if (hit) {
        const boxArea = (maxLon - minLon) * (maxLat - minLat);
        if (boxArea < bestArea) {
          bestArea = boxArea;
          best = f;
        }
      }
    }
    if (best) {
      return {
        feature: best,
        offsetHours: best.z,
        offsetLabel: best.n,
        places: best.p,
        solarZoneHours,
      };
    }
  }
  return {
    feature: null,
    offsetHours: solarZoneHours,
    offsetLabel: formatUtcOffset(solarZoneHours),
    places: '',
    solarZoneHours,
  };
}

// ---------------------------------------------------------------------------
// Classroom Cities & Elevation Cross-Section Presets
// ---------------------------------------------------------------------------

export interface SeasonCity {
  id: string;
  lat: number;
  lon: number;
  nameEn: string;
  nameAz: string;
}

export const SEASON_CITIES: SeasonCity[] = [
  { id: 'baku', lat: 40.4093, lon: 49.8671, nameEn: 'Baku', nameAz: 'Bakı' },
  { id: 'tromso', lat: 69.6492, lon: 18.9553, nameEn: 'Tromsø (Arctic)', nameAz: 'Tromsyo (Arktika)' },
  { id: 'quito', lat: -0.1807, lon: -78.4678, nameEn: 'Quito (Equator)', nameAz: 'Kito (Ekvator)' },
  { id: 'london', lat: 51.5074, lon: -0.1278, nameEn: 'London (0°)', nameAz: 'London (0°)' },
  { id: 'sydney', lat: -33.8688, lon: 151.2093, nameEn: 'Sydney', nameAz: 'Sidney' },
  { id: 'mcmurdo', lat: -77.8419, lon: 166.6863, nameEn: 'Antarctica (78°S)', nameAz: 'Antarktida (78°C)' },
];

export interface ProfilePreset {
  id: string;
  nameEn: string;
  nameAz: string;
  points: GeoPoint[];
  closed?: boolean;
}

export const PROFILE_PRESETS: ProfilePreset[] = [
  {
    id: 'caucasus',
    nameEn: 'Caspian → Caucasus → Black Sea',
    nameAz: 'Xəzər → Böyük Qafqaz → Qara dəniz',
    points: [
      { lat: 40.35, lon: 50.35, name: { en: 'Caspian Sea surface', az: 'Xəzər səthi' }, refM: -28 },
      { lat: 41.2206, lon: 47.8583, name: { en: 'Bazardüzü', az: 'Bazardüzü' }, refM: 4466 },
      { lat: 43.3499, lon: 42.4453, name: { en: 'Elbrus', az: 'Elbrus' }, refM: 5642 },
      { lat: 43.4, lon: 39.2, name: { en: 'Black Sea floor', az: 'Qara dəniz dibi' } },
    ],
  },
  {
    id: 'himalaya',
    nameEn: 'Ganges → Everest → Tibet',
    nameAz: 'Qanq → Everest → Tibet',
    points: [
      { lat: 26.2, lon: 86.9, name: { en: 'Ganges plain', az: 'Qanq düzənliyi' } },
      { lat: 27.9881, lon: 86.925, name: { en: 'Everest', az: 'Everest' }, refM: 8849 },
      { lat: 31.8, lon: 86.9, name: { en: 'Tibetan Plateau', az: 'Tibet yaylası' } },
    ],
  },
  {
    id: 'andes',
    nameEn: 'Pacific Trench → Andes → Pampas',
    nameAz: 'Sakit okean → And dağları → Pampas',
    points: [
      { lat: -32.65, lon: -72.8, name: { en: 'Peru–Chile Trench', az: 'Peru–Çili novu' } },
      { lat: -32.6532, lon: -70.0109, name: { en: 'Aconcagua', az: 'Akonkaqua' }, refM: 6961 },
      { lat: -32.65, lon: -65.0, name: { en: 'Pampas', az: 'Pampas' } },
    ],
  },
];
