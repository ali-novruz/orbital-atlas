/**
 * Quiz scoring geometry: exact spherical distances from a click to the target's real shape.
 *
 *  - Point-to-segment distance is measured on the sphere (great-circle cross-track distance, clamped to the
 *    segment's end points), so a click beside a long border edge or a straight river reach is measured to
 *    the edge itself, not to its nearest vertex.
 *  - Areas use the even-odd rule over [lon, lat] rings (Natural Earth convention); a click inside scores 0 km.
 *  - Region outlines for ranges, deserts, biomes, climate zones, straits and canals live in
 *    /assets/quiz_regions.json (sources recorded per region).
 */
import { EARTH_R_KM } from '../layers/human/data';

export type LL = [number, number];

export interface QuizRegion {
  kind: 'area' | 'line';
  source: string;
  /** kind = 'area': even-odd rings of [lon, lat]. */
  rings?: LL[][];
  /** kind = 'line': polylines of [lon, lat]. */
  lines?: LL[][];
}

interface QuizRegionsDoc {
  version: number;
  regions: Record<string, QuizRegion>;
}

let regionsP: Promise<Map<string, QuizRegion>> | null = null;

/** Loads quiz_regions.json once; a failed load is not cached so the next quiz start retries. */
export function loadQuizRegions(): Promise<Map<string, QuizRegion>> {
  if (!regionsP) {
    regionsP = fetch('/assets/quiz_regions.json')
      .then(async (r) => {
        if (!r.ok) throw new Error(`/assets/quiz_regions.json: HTTP ${r.status}`);
        const doc = (await r.json()) as QuizRegionsDoc;
        if (doc.version !== 1) throw new Error(`/assets/quiz_regions.json: unsupported version ${doc.version}`);
        return new Map(Object.entries(doc.regions));
      })
      .catch((e: unknown) => {
        regionsP = null;
        throw e;
      });
  }
  return regionsP;
}

/** Even-odd point-in-polygon over every ring (outer rings and holes alike). */
export function insideRings(lat: number, lon: number, rings: readonly (readonly LL[])[]): boolean {
  let inside = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}

type V3 = [number, number, number];
const D2R = Math.PI / 180;

function toV(lat: number, lon: number): V3 {
  const la = lat * D2R;
  const lo = lon * D2R;
  const c = Math.cos(la);
  return [c * Math.cos(lo), c * Math.sin(lo), Math.sin(la)];
}

function fromV(v: V3): { lat: number; lon: number } {
  const n = Math.hypot(v[0], v[1], v[2]);
  return { lat: Math.asin(Math.max(-1, Math.min(1, v[2] / n))) / D2R, lon: Math.atan2(v[1], v[0]) / D2R };
}

const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const angle = (a: V3, b: V3) => Math.atan2(Math.hypot(...cross(a, b)), dot(a, b));

export interface Nearest {
  /** Great-circle distance in km from the click to the nearest point of the geometry. */
  km: number;
  /** That nearest point (where the error arc ends). */
  lat: number;
  lon: number;
}

/**
 * Nearest point on a set of polylines (closed = treat each as a ring and include the closing edge).
 * Each edge is a great-circle arc; the distance is exact on the sphere.
 */
export function nearestOnLines(lat: number, lon: number, lines: readonly (readonly LL[])[], closed: boolean): Nearest {
  const p = toV(lat, lon);
  let best = Infinity;
  let bestV: V3 = p;
  for (const line of lines) {
    const n = line.length;
    if (n === 0) continue;
    let prev = toV(line[0][1], line[0][0]);
    const visit = (a: V3, b: V3) => {
      // Projection of p onto the great circle through a, b; inside the arc iff it lies between a and b.
      const nrm = cross(a, b);
      const nl = Math.hypot(...nrm);
      let d: number;
      let q: V3;
      if (nl > 1e-12) {
        const u: V3 = [nrm[0] / nl, nrm[1] / nl, nrm[2] / nl];
        const s = dot(p, u);
        const proj: V3 = [p[0] - s * u[0], p[1] - s * u[1], p[2] - s * u[2]];
        if (dot(cross(a, proj), u) >= 0 && dot(cross(proj, b), u) >= 0 && Math.hypot(...proj) > 1e-12) {
          d = Math.asin(Math.min(1, Math.abs(s)));
          q = proj;
        } else {
          const da = angle(p, a);
          const db = angle(p, b);
          [d, q] = da <= db ? [da, a] : [db, b];
        }
      } else {
        d = angle(p, a);
        q = a;
      }
      if (d < best) {
        best = d;
        bestV = q;
      }
    };
    if (n === 1) visit(prev, prev);
    for (let i = 1; i < n; i++) {
      const cur = toV(line[i][1], line[i][0]);
      visit(prev, cur);
      prev = cur;
    }
    if (closed && n > 2) {
      const first = line[0];
      const last = line[n - 1];
      if (first[0] !== last[0] || first[1] !== last[1]) visit(prev, toV(first[1], first[0]));
    }
  }
  if (!Number.isFinite(best)) throw new Error('nearestOnLines: empty geometry');
  const ll = fromV(bestV);
  return { km: best * EARTH_R_KM, lat: ll.lat, lon: ll.lon };
}

export type QuizVerdict = 'perfect' | 'great' | 'close' | 'miss';

/** Share of a question's points the hint costs. */
export const HINT_PENALTY = 0.3;

/**
 * Points for a measured click.
 *  - polygon targets ('country' / 'lake' / 'area'): 1000 only when `inside`; any click outside is at best "great".
 *  - 'line' / 'point': 1000 within perfectKm (the feature's real half-width / footprint).
 *  - great: up to goodKm → 900 … 600 · close: up to maxKm → 550 … 100 · miss: 0.
 * With the hint used, the result is multiplied by (1 − HINT_PENALTY) and rounded.
 */
export function scoreGuess(
  q: { geom: 'country' | 'lake' | 'area' | 'line' | 'point'; perfectKm: number; goodKm: number; maxKm: number },
  distKm: number,
  inside: boolean,
  hintUsed: boolean,
): { verdict: QuizVerdict; points: number; rawPoints: number; hintPenalty: number } {
  const polygon = q.geom === 'country' || q.geom === 'lake' || q.geom === 'area';
  const exactEdge = polygon ? 0 : q.perfectKm;
  let verdict: QuizVerdict;
  let raw: number;
  if (polygon ? inside : distKm <= q.perfectKm) {
    verdict = 'perfect';
    raw = 1000;
  } else if (distKm <= q.goodKm) {
    verdict = 'great';
    raw = Math.round(900 - (300 * (distKm - exactEdge)) / Math.max(1, q.goodKm - exactEdge));
  } else if (distKm <= q.maxKm) {
    verdict = 'close';
    raw = Math.round(550 - (450 * (distKm - q.goodKm)) / Math.max(1, q.maxKm - q.goodKm));
  } else {
    verdict = 'miss';
    raw = 0;
  }
  const points = hintUsed ? Math.round(raw * (1 - HINT_PENALTY)) : raw;
  return { verdict, points, rawPoints: raw, hintPenalty: raw - points };
}

/** Distance from a click to an area: 0 inside, otherwise to the nearest edge. */
export function distanceToArea(lat: number, lon: number, rings: readonly (readonly LL[])[]): Nearest & { inside: boolean } {
  if (insideRings(lat, lon, rings)) return { km: 0, lat, lon, inside: true };
  return { ...nearestOnLines(lat, lon, rings, true), inside: false };
}
