/**
 * Shared tangent-plane ribbon geometry for polylines draped on the globe (rivers, lake shores, ocean currents).
 * One indexed mesh per layer, one draw call. Vertices carry the unit direction; the vertex shader lifts them onto
 * the ETOPO relief and pushes them sideways by `aSide * width`, so the ribbon stays a constant screen-ish width.
 */
import { BufferAttribute, BufferGeometry, Vector3 } from 'three';
import { DEG, latLonToLocal } from '../../astro/astro';

export interface RibbonLine {
  pts: [number, number][]; // [lon, lat]
  id: number; // item index (highlighting / picking)
  closed?: boolean;
  /** Centripetal Catmull-Rom smoothing of sparse waypoints (ocean currents). */
  smooth?: boolean;
  /** Width multiplier (attribute aW). */
  w?: number;
}

export interface RibbonSamples {
  /** Densified unit vectors per line (body frame), for CPU picking. */
  lines: { id: number; pts: Vector3[] }[];
}

const _a = new Vector3();
const _b = new Vector3();
const _t = new Vector3();
const _s = new Vector3();

function slerpDensify(src: Vector3[], maxStep: number, closed: boolean) {
  const out: Vector3[] = [src[0].clone()];
  const n = closed ? src.length : src.length - 1;
  for (let i = 0; i < n; i++) {
    const p = src[i];
    const q = src[(i + 1) % src.length];
    const ang = Math.acos(Math.max(-1, Math.min(1, p.dot(q))));
    if (ang < 1e-7) continue;
    const steps = Math.max(1, Math.ceil(ang / maxStep));
    for (let s = 1; s <= steps; s++) out.push(p.clone().lerp(q, s / steps).normalize());
  }
  return out;
}

/** Centripetal Catmull-Rom through unit vectors (then renormalized onto the sphere). */
function catmull(src: Vector3[], perSeg: number, closed: boolean) {
  const n = src.length;
  if (n < 3) return src.map((v) => v.clone());
  const get = (i: number) => (closed ? src[(i + n) % n] : src[Math.max(0, Math.min(n - 1, i))]);
  const out: Vector3[] = [];
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const p0 = get(i - 1);
    const p1 = get(i);
    const p2 = get(i + 1);
    const p3 = get(i + 2);
    const t01 = Math.sqrt(Math.max(p0.distanceTo(p1), 1e-6));
    const t12 = Math.sqrt(Math.max(p1.distanceTo(p2), 1e-6));
    const t23 = Math.sqrt(Math.max(p2.distanceTo(p3), 1e-6));
    for (let k = 0; k < perSeg; k++) {
      const u = k / perSeg;
      // Barry–Goldman pyramidal formulation
      const t0 = 0;
      const t1 = t01;
      const t2 = t1 + t12;
      const t3 = t2 + t23;
      const t = t1 + (t2 - t1) * u;
      const A1 = p0.clone().multiplyScalar((t1 - t) / (t1 - t0)).addScaledVector(p1, (t - t0) / (t1 - t0));
      const A2 = p1.clone().multiplyScalar((t2 - t) / (t2 - t1)).addScaledVector(p2, (t - t1) / (t2 - t1));
      const A3 = p2.clone().multiplyScalar((t3 - t) / (t3 - t2)).addScaledVector(p3, (t - t2) / (t3 - t2));
      const B1 = A1.multiplyScalar((t2 - t) / (t2 - t0)).addScaledVector(A2, (t - t0) / (t2 - t0));
      const B2 = A2.clone().multiplyScalar((t3 - t) / (t3 - t1)).addScaledVector(A3, (t - t1) / (t3 - t1));
      out.push(B1.multiplyScalar((t2 - t) / (t2 - t1)).addScaledVector(B2, (t - t1) / (t2 - t1)).normalize());
    }
  }
  if (closed) out.push(out[0].clone());
  else out.push(src[n - 1].clone());
  return out;
}

/**
 * Build the ribbon mesh. Attributes: position (unit dir), aSide (unit tangent-plane normal to the line), aCross (−1/+1),
 * aDist (arc from the line start, radians), aU (0..1 along the line), aId (item index), aEnd (0..1 endpoint taper), aW (width multiplier).
 */
export function buildRibbons(lines: RibbonLine[], maxStepDeg = 0.3): { geometry: BufferGeometry; samples: RibbonSamples } {
  const maxStep = maxStepDeg * DEG;
  const pos: number[] = [];
  const side: number[] = [];
  const cross: number[] = [];
  const dist: number[] = [];
  const uu: number[] = [];
  const ids: number[] = [];
  const ends: number[] = [];
  const ws: number[] = [];
  const idx: number[] = [];
  const samples: RibbonSamples = { lines: [] };
  let base = 0;
  for (const ln of lines) {
    if (ln.pts.length < 2) continue;
    let src = ln.pts.map(([lon, lat]) => latLonToLocal(lat, lon, 1));
    if (ln.closed && src.length > 2 && src[0].distanceTo(src[src.length - 1]) < 1e-6) src = src.slice(0, -1);
    if (ln.smooth) src = catmull(src, 8, !!ln.closed);
    const pts = slerpDensify(src, maxStep, !!ln.closed && !ln.smooth);
    const m = pts.length;
    if (m < 2) continue;
    const arc = [0];
    for (let i = 1; i < m; i++) arc.push(arc[i - 1] + Math.acos(Math.max(-1, Math.min(1, pts[i - 1].dot(pts[i])))));
    const total = arc[m - 1];
    if (total < 1e-6) continue;
    samples.lines.push({ id: ln.id, pts });
    const loop = !!ln.closed;
    for (let i = 0; i < m; i++) {
      const n = pts[i];
      const prev = i > 0 ? pts[i - 1] : loop ? pts[m - 2] : null;
      const next = i < m - 1 ? pts[i + 1] : loop ? pts[1] : null;
      if (prev && next) {
        _a.copy(next).sub(n).normalize();
        _b.copy(n).sub(prev).normalize();
        _t.copy(_a).add(_b);
      } else if (next) _t.copy(next).sub(n);
      else _t.copy(n).sub(prev!);
      _t.addScaledVector(n, -_t.dot(n));
      if (_t.lengthSq() < 1e-12) _t.set(0, 1, 0).cross(n);
      _t.normalize();
      _s.crossVectors(n, _t).normalize();
      const endK = loop ? 1 : Math.min(1, Math.min(arc[i], total - arc[i]) / Math.min(0.01, total * 0.3));
      for (const sg of [-1, 1]) {
        pos.push(n.x, n.y, n.z);
        side.push(_s.x * sg, _s.y * sg, _s.z * sg);
        cross.push(sg);
        dist.push(arc[i]);
        uu.push(arc[i] / total);
        ids.push(ln.id);
        ends.push(endK);
        ws.push(ln.w ?? 1);
      }
      if (i < m - 1) {
        const i0 = base + i * 2;
        idx.push(i0, i0 + 1, i0 + 2, i0 + 1, i0 + 3, i0 + 2);
      }
    }
    base += m * 2;
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('aSide', new BufferAttribute(new Float32Array(side), 3));
  g.setAttribute('aCross', new BufferAttribute(new Float32Array(cross), 1));
  g.setAttribute('aDist', new BufferAttribute(new Float32Array(dist), 1));
  g.setAttribute('aU', new BufferAttribute(new Float32Array(uu), 1));
  g.setAttribute('aId', new BufferAttribute(new Float32Array(ids), 1));
  g.setAttribute('aEnd', new BufferAttribute(new Float32Array(ends), 1));
  g.setAttribute('aW', new BufferAttribute(new Float32Array(ws), 1));
  g.setIndex(base > 65535 ? new BufferAttribute(new Uint32Array(idx), 1) : idx);
  return { geometry: g, samples };
}

/**
 * Nearest sampled line to a screen point (px), testing projected segments. `project` returns null when hidden.
 */
export function pickSamples(
  samples: RibbonSamples,
  x: number,
  y: number,
  maxPx: number,
  project: (v: Vector3) => { x: number; y: number } | null,
  accept: (id: number) => boolean,
): { id: number; px: number; at: Vector3 } | null {
  let best: { id: number; px: number; at: Vector3 } | null = null;
  for (const ln of samples.lines) {
    if (!accept(ln.id)) continue;
    let prev: { x: number; y: number } | null = null;
    // Stride keeps this cheap on long rivers; segments between strided samples are still tested.
    const stride = ln.pts.length > 400 ? 3 : ln.pts.length > 150 ? 2 : 1;
    for (let i = 0; i < ln.pts.length; i += stride) {
      const s = project(ln.pts[i]);
      if (s) {
        const p = { x: s.x, y: s.y };
        let d: number;
        if (prev) {
          const dx = p.x - prev.x;
          const dy = p.y - prev.y;
          const l2 = dx * dx + dy * dy;
          const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - prev.x) * dx + (y - prev.y) * dy) / l2)) : 0;
          d = Math.hypot(prev.x + dx * t - x, prev.y + dy * t - y);
        } else d = Math.hypot(p.x - x, p.y - y);
        if (d < maxPx && (!best || d < best.px)) best = { id: ln.id, px: d, at: ln.pts[i] };
        prev = p;
      } else prev = null;
    }
  }
  return best;
}

/**
 * Vertex-shader body shared by the draped ribbons: lifts the unit direction onto the terrain (exact height blended with
 * a coarser mip so the strip glides over ridges between vertices) plus a clearance, then offsets sideways.
 * Needs RELIEF_GLSL, `heightMap`, `uWidth`, `uClearance`; defines `ribbonWorld(widthScale, oceanOnly)`.
 */
export const RIBBON_VERT_GLSL = /* glsl */ `
  uniform sampler2D heightMap;
  uniform float uWidth;
  uniform float uClearance;
  attribute vec3 aSide;
  attribute float aCross;
  attribute float aDist;
  attribute float aU;
  attribute float aId;
  attribute float aEnd;
  attribute float aW;
  vec4 ribbonWorld(float widthScale, float landBlend) {
    vec3 n = normalize(position);
    vec2 huv = eqUv(n);
    float hExact = max(textureLod(heightMap, huv, 0.5).r, 0.0);
    float hSoft = max(textureLod(heightMap, huv, 2.5).r, 0.0);
    float h = max(hExact, hSoft * 0.85) * uReliefScale * landBlend;
    vec3 p = n * (1.0 + h + uClearance) + aSide * (uWidth * widthScale);
    return modelMatrix * vec4(p, 1.0);
  }
`;
