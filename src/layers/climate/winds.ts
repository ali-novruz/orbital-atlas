/**
 * Global Wind & Pressure Systems + Seasonal Monsoons + 3D Hadley / Ferrel / Polar Atmospheric Cells.
 *
 * Sub-systems (all individually toggleable, sharing a smooth opacity slider and month 1..12 season cycle):
 *  1. Surface Wind Belts: NE & SE Trade Winds (0–30°), NH/SH Westerlies (30–60°), Polar Easterlies (60–90°)
 *  2. Upper-Troposphere Jet Streams: Polar Front & Subtropical Rossby-wave jets elevated above clouds (r = 1.028)
 *  3. Seasonal Monsoon Flows: South/SE Asia, East Asia, West Africa, and Northern Australia — smoothly reversing
 *     direction and shifting color between moist summer onshore (teal) and dry winter offshore (amber) by month!
 *  4. Pressure Belts & Seasonal ITCZ: migrating equatorial trough + ±30° Subtropical High & ±60° Subpolar Low rings
 *     + decluttered H/L pressure badges
 *  5. 3D Atmospheric Circulation Cells: meridional vertical loops (Hadley 0–30°, Ferrel 30–60°, Polar 60–90°)
 *     rising from surface to tropopause with animated flow particles along 3 evenly spaced meridians
 */
import {
  BufferAttribute,
  BufferGeometry,
  DataTexture,
  DoubleSide,
  Group,
  Line,
  LineBasicMaterial,
  Mesh,
  ShaderMaterial,
  Uniform,
  Vector3,
} from 'three';
import { DEG, latLonToLocal } from '../../astro/astro';
import { CUT_GLSL, cutUniforms } from '../../globe/interior';
import { RELIEF_GLSL, relief } from '../../globe/relief';
import { buildRibbons, RIBBON_VERT_GLSL, type RibbonLine } from '../physio/ribbons';
import type { FrameCtx, Layer } from '../types';

// ------------------------------------------------------------------ Surface Winds & Jet Streams Shader ----
const WIND_VERT = /* glsl */ `
  ${RELIEF_GLSL}
  ${RIBBON_VERT_GLSL}
  uniform float uAltBase;      // extra altitude above sphere (0 for surface, 0.025 for jets)
  uniform float uLandBlend;    // 1.0 for surface terrain drape, 0.0 for upper-troposphere jets
  varying float vCross;
  varying float vDist;
  varying float vEnd;
  varying float vBand;         // 1=trade, 2=westerly, 3=polar, 4=jet
  varying float vId;
  varying vec3 vBody;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  void main() {
    vCross = aCross;
    vDist = aDist;
    vEnd = aEnd;
    vId = aId;
    vBand = floor(aW + 0.01);
    vec3 n = normalize(position);
    vBody = n;
    vec2 huv = eqUv(n);
    float h = max(textureLod(heightMap, huv, 2.0).r, 0.0) * uReliefScale * uLandBlend;
    vec3 p = n * (1.0 + h + uClearance + uAltBase) + aSide * uWidth;
    vec4 wp = modelMatrix * vec4(p, 1.0);
    vWorldPos = wp.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * n);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const WIND_FRAG = /* glsl */ `
  ${CUT_GLSL}
  uniform float uTime;
  uniform float uOpacity;
  uniform vec3 uSunDir;
  varying float vCross;
  varying float vDist;
  varying float vEnd;
  varying float vBand;
  varying float vId;
  varying vec3 vBody;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;

  float hash(float n) { return fract(sin(n * 12.9898) * 43758.5453); }

  void main() {
    if (inCut(vBody)) discard;
    vec3 N = normalize(vWorldNormal);
    vec3 V = normalize(cameraPosition - vWorldPos);
    float limb = smoothstep(0.02, 0.24, max(dot(N, V), 0.0));
    if (limb < 0.005) discard;

    float c = abs(vCross);
    float band = exp(-c * c * 3.0);

    // 2 clean streaming lanes with comet heads moving strictly in flow direction
    float lp = (vCross * 0.5 + 0.5) * 2.0;
    float lane = min(floor(lp), 1.0);
    float lf = fract(lp) - 0.5;
    float laneMask = exp(-lf * lf * 20.0);

    float isJet = step(3.5, vBand);
    float rate = isJet > 0.5 ? 0.52 : (vBand > 1.5 && vBand < 2.5 ? 0.34 : 0.24);
    float spacing = isJet > 0.5 ? 12.0 : 18.0 + 4.0 * hash(lane + vId * 2.7);
    float ph = fract(vDist * spacing - uTime * rate + hash(lane * 5.1 + vId * 1.9));
    float comet = pow(ph, 5.2) * (1.0 - smoothstep(0.94, 1.0, ph));

    vec3 baseCol;
    vec3 headCol;
    if (vBand < 1.5) {
      // Trade winds — warm golden amber
      baseCol = vec3(0.95, 0.64, 0.24);
      headCol = vec3(1.0, 0.88, 0.58);
    } else if (vBand < 2.5) {
      // Westerlies — crisp sky cyan
      baseCol = vec3(0.24, 0.78, 0.98);
      headCol = vec3(0.76, 0.96, 1.0);
    } else if (vBand < 3.5) {
      // Polar easterlies — cool periwinkle ice
      baseCol = vec3(0.56, 0.68, 0.98);
      headCol = vec3(0.86, 0.92, 1.0);
    } else {
      // Jet streams — vivid violet-magenta
      baseCol = vec3(0.72, 0.42, 1.0);
      headCol = vec3(0.96, 0.80, 1.0);
    }

    float day = smoothstep(-0.18, 0.25, dot(N, normalize(uSunDir)));
    float endFade = smoothstep(0.0, 0.25, vEnd);
    float particles = comet * laneMask;

    vec3 col = baseCol * band * (isJet > 0.5 ? 0.55 : 0.38) + mix(baseCol, headCol, smoothstep(0.55, 1.0, ph)) * particles * 1.55;
    col *= mix(0.82, 1.05, day);
    float a = (band * (isJet > 0.5 ? 0.28 : 0.19) + particles * 0.88) * limb * endFade * uOpacity;
    if (a < 0.008) discard;

    gl_FragColor = vec4(col, clamp(a, 0.0, 0.92));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

// ------------------------------------------------------------------ Seasonal Monsoon Shader ----
// aW encodes hemisphere sign: +1 = NH monsoon (South/SE Asia, W. Africa — wet in Jul, dry in Jan),
//                             -1 = SH monsoon (N. Australia — wet in Jan, dry in Jul).
const MONSOON_FRAG = /* glsl */ `
  ${CUT_GLSL}
  uniform float uTime;
  uniform float uOpacity;
  uniform float uSeason;       // -1 (Jan) .. +1 (Jul)
  uniform vec3 uSunDir;
  varying float vCross;
  varying float vDist;
  varying float vEnd;
  varying float vBand;         // 1 = NH monsoon, 2 = SH monsoon
  varying float vId;
  varying vec3 vBody;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;

  float hash(float n) { return fract(sin(n * 12.9898) * 43758.5453); }

  void main() {
    if (inCut(vBody)) discard;
    vec3 N = normalize(vWorldNormal);
    vec3 V = normalize(cameraPosition - vWorldPos);
    float limb = smoothstep(0.02, 0.24, max(dot(N, V), 0.0));
    if (limb < 0.005) discard;

    // Effective seasonal driver: positive = wet onshore summer monsoon, negative = dry offshore winter monsoon
    float hemi = vBand < 1.5 ? 1.0 : -1.0;
    float s = uSeason * hemi;
    float strength = smoothstep(0.06, 0.45, abs(s));
    float dirSign = s >= 0.0 ? 1.0 : -1.0;

    float c = abs(vCross);
    float band = exp(-c * c * 2.5);
    float lp = (vCross * 0.5 + 0.5) * 3.0;
    float lane = min(floor(lp), 2.0);
    float lf = fract(lp) - 0.5;
    float laneMask = exp(-lf * lf * 24.0);

    float spacing = 16.0 + 4.0 * hash(lane + vId * 3.3);
    float rate = 0.22 + 0.26 * strength;
    // Flow reverses cleanly when dirSign flips from +1 (summer onshore) to -1 (winter offshore)!
    float ph = fract(vDist * spacing * dirSign - uTime * rate + hash(lane * 6.7 + vId));
    float comet = pow(ph, 5.5) * (1.0 - smoothstep(0.95, 1.0, ph));

    vec3 wetBase = vec3(0.10, 0.82, 0.72);
    vec3 wetHead = vec3(0.68, 1.0, 0.94);
    vec3 dryBase = vec3(0.94, 0.56, 0.24);
    vec3 dryHead = vec3(1.0, 0.86, 0.58);
    float wetMix = smoothstep(-0.2, 0.2, s);
    vec3 baseCol = mix(dryBase, wetBase, wetMix);
    vec3 headCol = mix(dryHead, wetHead, wetMix);

    float day = smoothstep(-0.18, 0.25, dot(N, normalize(uSunDir)));
    float endFade = smoothstep(0.0, 0.25, vEnd);
    float particles = comet * laneMask;

    vec3 col = baseCol * band * 0.52 + mix(baseCol, headCol, smoothstep(0.55, 1.0, ph)) * particles * 1.65;
    col *= mix(0.84, 1.06, day);
    float a = (band * 0.24 + particles * 0.92) * (0.28 + 0.72 * strength) * limb * endFade * uOpacity;
    if (a < 0.008) discard;

    gl_FragColor = vec4(col, clamp(a, 0.0, 0.94));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

// ------------------------------------------------------------------ 3D Atmospheric Cells Shader ----
const CELL_VERT = /* glsl */ `
  attribute vec3 aSide;
  attribute float aCross;
  attribute float aDist;
  attribute float aKind; // 0 = Hadley, 1 = Ferrel, 2 = Polar
  uniform float uWidth;
  varying float vCross;
  varying float vDist;
  varying float vKind;
  varying vec3 vBody;
  varying vec3 vWorldPos;
  void main() {
    vCross = aCross;
    vDist = aDist;
    vKind = aKind;
    vBody = normalize(position);
    vec3 p = position + aSide * uWidth;
    vec4 wp = modelMatrix * vec4(p, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const CELL_FRAG = /* glsl */ `
  ${CUT_GLSL}
  uniform float uTime;
  uniform float uOpacity;
  uniform float uHighlightCell; // -1 all, 0 hadley, 1 ferrel, 2 polar
  varying float vCross;
  varying float vDist;
  varying float vKind;
  varying vec3 vBody;
  varying vec3 vWorldPos;

  void main() {
    if (inCut(vBody)) discard;
    float c = abs(vCross);
    float core = exp(-c * c * 3.6);
    // Streaming pulse traveling strictly around the vertical loop in physical circulation direction
    float ph = fract(vDist * 4.2 - uTime * 0.38);
    float pulse = pow(ph, 4.5) * (1.0 - smoothstep(0.92, 1.0, ph));

    vec3 col;
    if (vKind < 0.5) col = vec3(1.0, 0.58, 0.28);       // Hadley — warm amber-coral
    else if (vKind < 1.5) col = vec3(0.36, 0.78, 1.0);  // Ferrel — sky cyan
    else col = vec3(0.64, 0.72, 1.0);                   // Polar — cool periwinkle

    float focus = uHighlightCell < -0.5 ? 1.0 : (abs(vKind - uHighlightCell) < 0.4 ? 1.25 : 0.22);
    vec3 outCol = col * (0.55 + 1.15 * pulse);
    float a = (core * 0.26 + core * pulse * 0.78) * uOpacity * focus;
    if (a < 0.008) discard;

    gl_FragColor = vec4(outCol, clamp(a, 0.0, 0.92));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

// ------------------------------------------------------------------ Geometry Generators ----
function buildSurfaceWindLines(): RibbonLine[] {
  const lines: RibbonLine[] = [];
  let id = 0;

  // 1. NE Trade Winds (5°N..28°N, flowing NE -> SW)
  for (let lon0 = -170; lon0 < 180; lon0 += 30) {
    for (const latTop of [27, 19]) {
      const pts: [number, number][] = [];
      for (let k = 0; k <= 8; k++) {
        const t = k / 8;
        pts.push([lon0 - t * 24, latTop - t * 13]);
      }
      lines.push({ pts, id: id++, smooth: true, w: 1 });
    }
  }
  // 2. SE Trade Winds (5°S..28°S, flowing SE -> NW)
  for (let lon0 = -160; lon0 < 180; lon0 += 30) {
    for (const latBot of [-27, -19]) {
      const pts: [number, number][] = [];
      for (let k = 0; k <= 8; k++) {
        const t = k / 8;
        pts.push([lon0 - t * 24, latBot + t * 13]);
      }
      lines.push({ pts, id: id++, smooth: true, w: 1 });
    }
  }
  // 3. NH Prevailing Westerlies (34°N..58°N, flowing SW -> NE)
  for (let lon0 = -175; lon0 < 180; lon0 += 36) {
    for (const lat0 of [36, 46]) {
      const pts: [number, number][] = [];
      for (let k = 0; k <= 8; k++) {
        const t = k / 8;
        pts.push([lon0 + t * 32, lat0 + t * 12]);
      }
      lines.push({ pts, id: id++, smooth: true, w: 2 });
    }
  }
  // 4. SH Prevailing Westerlies — Roaring Forties / Furious Fifties (35°S..58°S, flowing NW -> SE)
  for (let lon0 = -170; lon0 < 180; lon0 += 30) {
    for (const lat0 of [-37, -48]) {
      const pts: [number, number][] = [];
      for (let k = 0; k <= 8; k++) {
        const t = k / 8;
        pts.push([lon0 + t * 30, lat0 - t * 9]);
      }
      lines.push({ pts, id: id++, smooth: true, w: 2 });
    }
  }
  // 5. NH & SH Polar Easterlies (65°..80°, flowing E -> W curving equatorward)
  for (let lon0 = -160; lon0 < 180; lon0 += 45) {
    const nh: [number, number][] = [];
    const sh: [number, number][] = [];
    for (let k = 0; k <= 7; k++) {
      const t = k / 7;
      nh.push([lon0 - t * 34, 79 - t * 13]);
      sh.push([lon0 - t * 34, -79 + t * 13]);
    }
    lines.push({ pts: nh, id: id++, smooth: true, w: 3 });
    lines.push({ pts: sh, id: id++, smooth: true, w: 3 });
  }
  return lines;
}

function buildJetStreamLines(): RibbonLine[] {
  const lines: RibbonLine[] = [];
  let id = 0;
  const specs: { lat: number; amp: number; waves: number; phase: number }[] = [
    { lat: 53, amp: 7.5, waves: 5, phase: 0.4 },   // NH Polar Front Jet
    { lat: 31, amp: 3.5, waves: 4, phase: 1.2 },   // NH Subtropical Jet
    { lat: -52, amp: 6.5, waves: 5, phase: 2.1 },  // SH Polar Front Jet
    { lat: -30, amp: 3.2, waves: 4, phase: 0.8 },  // SH Subtropical Jet
  ];
  for (const sp of specs) {
    const pts: [number, number][] = [];
    const n = 72;
    for (let i = 0; i <= n; i++) {
      const lon = -180 + (i / n) * 360;
      const th = (lon * DEG) * sp.waves + sp.phase;
      const lat = sp.lat + Math.sin(th) * sp.amp + Math.cos(th * 0.6) * (sp.amp * 0.25);
      pts.push([lon, lat]);
    }
    lines.push({ pts, id: id++, closed: true, smooth: false, w: 4 });
  }
  return lines;
}

function buildMonsoonLines(): RibbonLine[] {
  // Defined in their WET SUMMER ONSHORE direction; shader reverses flow & shifts to dry amber in winter!
  // w = 1 => NH Summer wet (Jul), NH Winter dry (Jan)
  // w = 2 => SH Summer wet (Jan), SH Winter dry (Jul)
  const paths: { w: number; pts: [number, number][] }[] = [
    // South Asian Monsoon — Somali Jet & Arabian Sea branch -> Western Ghats -> Central India
    { w: 1, pts: [[48, -6], [53, 4], [60, 12], [70, 17], [78, 22], [85, 25]] },
    { w: 1, pts: [[56, -2], [64, 7], [73, 13], [79, 18], [86, 22]] },
    // Bay of Bengal branch -> Bangladesh -> Gangetic Plain
    { w: 1, pts: [[82, 3], [88, 11], [91, 20], [87, 25], [78, 28]] },
    // SE & East Asian Monsoon — South China Sea -> Indochina -> Southern/Eastern China
    { w: 1, pts: [[103, 2], [108, 12], [113, 21], [118, 29], [123, 36]] },
    { w: 1, pts: [[114, 5], [119, 15], [124, 25], [130, 34]] },
    // West African Monsoon — Gulf of Guinea -> Nigeria / Sahel (winter = dry NE Harmattan)
    { w: 1, pts: [[-8, 0], [-4, 6], [2, 12], [10, 16]] },
    { w: 1, pts: [[4, -2], [8, 5], [13, 11], [19, 15]] },
    // Northern Australian Monsoon — Timor/Arafura Sea -> Arnhem Land & Queensland (SH summer = Jan!)
    { w: 2, pts: [[118, -5], [124, -10], [130, -14], [136, -18]] },
    { w: 2, pts: [[130, -5], [137, -10], [143, -15], [147, -20]] },
  ];
  return paths.map((p, i) => ({ pts: p.pts, id: i, smooth: true, w: p.w }));
}

/** Build closed 3D meridional vertical circulation loop ribbons for Hadley, Ferrel & Polar cells. */
function buildAtmoCellsGeometry(): BufferGeometry {
  const meridians = [30, 150, -90]; // 3 clean slices 120° apart so a profile is always visible on the limb
  const pos: number[] = [];
  const side: number[] = [];
  const cross: number[] = [];
  const dist: number[] = [];
  const kind: number[] = [];
  const idx: number[] = [];
  let base = 0;

  const cellSpecs: { id: number; latA: number; latB: number; topR: number; dir: 1 | -1 }[] = [
    // dir = +1 means rise at latA, go to latB aloft, sink at latB, return to latA at surface
    { id: 0, latA: 1.5, latB: 29, topR: 1.072, dir: 1 },     // NH Hadley: rises 0°, sinks 30°
    { id: 1, latA: 31, latB: 59, topR: 1.058, dir: -1 },     // NH Ferrel: sinks 30°, rises 60° (surface poleward)
    { id: 2, latA: 61, latB: 86, topR: 1.046, dir: 1 },      // NH Polar: rises 60°, sinks 90°
    { id: 0, latA: -1.5, latB: -29, topR: 1.072, dir: 1 },   // SH Hadley
    { id: 1, latA: -31, latB: -59, topR: 1.058, dir: -1 },   // SH Ferrel
    { id: 2, latA: -61, latB: -86, topR: 1.046, dir: 1 },    // SH Polar
  ];

  const rBot = 1.012;
  const _t = new Vector3();

  for (const lonDeg of meridians) {
    const lonRad = lonDeg * DEG;
    // Eastward tangent vector perpendicular to the meridional plane — ribbon widens slightly perpendicular to plane
    const east = new Vector3(-Math.sin(lonRad), 0, -Math.cos(lonRad)).normalize();

    for (const c of cellSpecs) {
      // Build rounded stadium loop in (lat, radius) space, ordered in physical airflow direction!
      const raw: [number, number][] = [];
      const nLat = 16;
      const nVert = 6;
      const rMid = (rBot + c.topR) * 0.5;
      const rHalf = (c.topR - rBot) * 0.5;
      const latSpan = c.latB - c.latA;
      const inset = latSpan * 0.14;

      // 4 segments forming a smooth closed loop:
      // 1) Rise at latA (rBot -> topR)
      for (let i = 0; i < nVert; i++) {
        const u = i / nVert;
        const ang = -Math.PI * 0.5 + u * Math.PI;
        raw.push([c.latA + inset * (1 - Math.cos(ang)), rMid + rHalf * Math.sin(ang)]);
      }
      // 2) Aloft from latA -> latB
      for (let i = 0; i <= nLat; i++) {
        const u = i / nLat;
        const lat = c.latA + inset + (latSpan - 2 * inset) * u;
        const arch = Math.sin(u * Math.PI) * 0.004;
        raw.push([lat, c.topR + arch]);
      }
      // 3) Sink at latB (topR -> rBot)
      for (let i = 1; i <= nVert; i++) {
        const u = i / nVert;
        const ang = Math.PI * 0.5 - u * Math.PI;
        raw.push([c.latB - inset * (1 - Math.cos(ang)), rMid + rHalf * Math.sin(ang)]);
      }
      // 4) Surface from latB -> latA
      for (let i = 1; i <= nLat; i++) {
        const u = i / nLat;
        const lat = c.latB - inset - (latSpan - 2 * inset) * u;
        raw.push([lat, rBot]);
      }

      if (c.dir === -1) raw.reverse();
      // Close loop cleanly
      raw.push(raw[0]);

      const pts = raw.map(([la, rr]) => latLonToLocal(la, lonDeg, rr));
      const m = pts.length;
      const arc = [0];
      for (let i = 1; i < m; i++) arc.push(arc[i - 1] + pts[i].distanceTo(pts[i - 1]));

      for (let i = 0; i < m; i++) {
        const p = pts[i];
        const prev = i > 0 ? pts[i - 1] : pts[m - 2];
        const next = i < m - 1 ? pts[i + 1] : pts[1];
        _t.copy(next).sub(prev).normalize();
        // Side vector in the meridional plane + slight east twist so it's readable from both side and top views
        const inPlane = new Vector3().crossVectors(east, _t).normalize();
        const sVec = inPlane.multiplyScalar(0.75).addScaledVector(east, 0.65).normalize();

        for (const sg of [-1, 1]) {
          pos.push(p.x, p.y, p.z);
          side.push(sVec.x * sg, sVec.y * sg, sVec.z * sg);
          cross.push(sg);
          dist.push(arc[i]);
          kind.push(c.id);
        }
        if (i < m - 1) {
          const i0 = base + i * 2;
          idx.push(i0, i0 + 1, i0 + 2, i0 + 1, i0 + 3, i0 + 2);
        }
      }
      base += m * 2;
    }
  }

  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('aSide', new BufferAttribute(new Float32Array(side), 3));
  g.setAttribute('aCross', new BufferAttribute(new Float32Array(cross), 1));
  g.setAttribute('aDist', new BufferAttribute(new Float32Array(dist), 1));
  g.setAttribute('aKind', new BufferAttribute(new Float32Array(kind), 1));
  g.setIndex(idx);
  return g;
}

/** Real seasonal ITCZ latitude curve as a function of longitude (deg) and season s ∈ [-1 Jan .. +1 Jul]. */
export function itczLatAt(lon: number, season: number): number {
  const s = Math.max(-1, Math.min(1, season));
  // Mean ITCZ sits slightly north (~3°N); swings farthest over Asia/India (+22°N in Jul) and Africa/S.America
  const asia = Math.exp(-Math.pow((lon - 82) / 34, 2));
  const africa = Math.exp(-Math.pow((lon - 18) / 28, 2));
  const amer = Math.exp(-Math.pow((lon + 60) / 26, 2));
  const aus = Math.exp(-Math.pow((lon - 130) / 25, 2));
  const base = 3.0 + s * 5.0;
  const landSwing =
    s >= 0
      ? s * (18.5 * asia + 12.0 * africa + 6.5 * amer)
      : s * (12.0 * africa + 14.0 * amer + 14.5 * aus + 6.0 * asia);
  return base + landSwing;
}

export interface PressureBadge {
  key: string;
  kind: 'itcz' | 'subtropH' | 'subpolarL' | 'polarH' | 'siberianH' | 'asianL';
  lat: number;
  lon: number;
  isLow: boolean;
}

export class GlobalWindsLayer implements Layer {
  id = 'winds';
  visible = false;
  group = new Group();
  opacity = 0.84;

  // Month 1..12 (can animate continuously as fractional month)
  month: number = new Date().getUTCMonth() + 1;
  playing = false;

  showSurface = true;
  showJets = true;
  showMonsoon = true;
  showPressure = true;
  showCells = true;
  highlightCell: -1 | 0 | 1 | 2 = -1;

  private surfaceMat: ShaderMaterial;
  private jetMat: ShaderMaterial;
  private monsoonMat: ShaderMaterial;
  private cellMat: ShaderMaterial;
  private surfaceMesh: Mesh;
  private jetMesh: Mesh;
  private monsoonMesh: Mesh;
  private cellMesh: Mesh;
  private pressureGroup = new Group();
  private itczLine: Line;
  private itczPosAttr: BufferAttribute;
  private pressureMats: LineBasicMaterial[] = [];

  constructor() {
    this.group.visible = false;

    const mkWindMat = (frag: string, altBase: number, landBlend: number) =>
      new ShaderMaterial({
        vertexShader: WIND_VERT,
        fragmentShader: frag,
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
        uniforms: {
          ...relief.uniforms,
          ...cutUniforms,
          heightMap: new Uniform<DataTexture | null>(null),
          uWidth: new Uniform(0.008),
          uClearance: new Uniform(0.0038),
          uAltBase: new Uniform(altBase),
          uLandBlend: new Uniform(landBlend),
          uTime: new Uniform(0),
          uOpacity: new Uniform(this.opacity),
          uSeason: new Uniform(this.seasonValue),
          uSunDir: new Uniform(new Vector3(1, 0, 0)),
        },
      });

    this.surfaceMat = mkWindMat(WIND_FRAG, 0.003, 1.0);
    this.jetMat = mkWindMat(WIND_FRAG, 0.026, 0.0);
    this.monsoonMat = mkWindMat(MONSOON_FRAG, 0.0055, 1.0);

    const sRib = buildRibbons(buildSurfaceWindLines(), 0.8);
    this.surfaceMesh = new Mesh(sRib.geometry, this.surfaceMat);
    this.surfaceMesh.renderOrder = 7;
    this.surfaceMesh.frustumCulled = false;

    const jRib = buildRibbons(buildJetStreamLines(), 0.8);
    this.jetMesh = new Mesh(jRib.geometry, this.jetMat);
    this.jetMesh.renderOrder = 8;
    this.jetMesh.frustumCulled = false;

    const mRib = buildRibbons(buildMonsoonLines(), 0.6);
    this.monsoonMesh = new Mesh(mRib.geometry, this.monsoonMat);
    this.monsoonMesh.renderOrder = 8;
    this.monsoonMesh.frustumCulled = false;

    this.cellMat = new ShaderMaterial({
      vertexShader: CELL_VERT,
      fragmentShader: CELL_FRAG,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      uniforms: {
        ...cutUniforms,
        uWidth: new Uniform(0.0055),
        uTime: new Uniform(0),
        uOpacity: new Uniform(this.opacity),
        uHighlightCell: new Uniform(-1),
      },
    });
    this.cellMesh = new Mesh(buildAtmoCellsGeometry(), this.cellMat);
    this.cellMesh.renderOrder = 9;
    this.cellMesh.frustumCulled = false;

    // Pressure belts (±30° Subtropical Highs, ±60° Subpolar Lows) + Dynamic ITCZ line
    const itczSegs = 180;
    const itczBuf = new Float32Array((itczSegs + 1) * 3);
    this.itczPosAttr = new BufferAttribute(itczBuf, 3);
    const itczGeo = new BufferGeometry();
    itczGeo.setAttribute('position', this.itczPosAttr);
    const itczMat = new LineBasicMaterial({ color: 0xff6b5a, transparent: true, opacity: 0.72, depthWrite: false });
    this.pressureMats.push(itczMat);
    this.itczLine = new Line(itczGeo, itczMat);
    this.itczLine.renderOrder = 7;
    this.pressureGroup.add(this.itczLine);

    for (const [lat, col] of [
      [30, 0xf2b45a],
      [-30, 0xf2b45a],
      [60, 0x66c2ff],
      [-60, 0x66c2ff],
    ] as [number, number][]) {
      const pts: number[] = [];
      for (let i = 0; i <= 144; i++) {
        const lon = -180 + (i / 144) * 360;
        const v = latLonToLocal(lat, lon, 1.008);
        pts.push(v.x, v.y, v.z);
      }
      const g = new BufferGeometry();
      g.setAttribute('position', new BufferAttribute(new Float32Array(pts), 3));
      const m = new LineBasicMaterial({ color: col, transparent: true, opacity: 0.34, depthWrite: false });
      this.pressureMats.push(m);
      const ln = new Line(g, m);
      ln.renderOrder = 6;
      this.pressureGroup.add(ln);
    }

    this.group.add(this.surfaceMesh, this.jetMesh, this.monsoonMesh, this.cellMesh, this.pressureGroup);
    this.updateItczGeometry();
    this.syncVisibility();
  }

  /** Season parameter s ∈ [-1 (Jan), +1 (Jul)]. */
  get seasonValue(): number {
    return -Math.cos(((this.month - 1) / 12) * Math.PI * 2);
  }

  setHeightMap(tex: DataTexture) {
    this.surfaceMat.uniforms.heightMap.value = tex;
    this.jetMat.uniforms.heightMap.value = tex;
    this.monsoonMat.uniforms.heightMap.value = tex;
  }

  setVisible(v: boolean) {
    this.visible = v;
    this.group.visible = v;
  }

  setOpacity(v: number) {
    this.opacity = Math.max(0.15, Math.min(1.0, v));
    this.surfaceMat.uniforms.uOpacity.value = this.opacity;
    this.jetMat.uniforms.uOpacity.value = this.opacity;
    this.monsoonMat.uniforms.uOpacity.value = this.opacity;
    this.cellMat.uniforms.uOpacity.value = this.opacity;
    this.pressureMats[0].opacity = 0.72 * this.opacity;
    for (let i = 1; i < this.pressureMats.length; i++) this.pressureMats[i].opacity = 0.34 * this.opacity;
  }

  setMonth(m: number) {
    this.month = ((m - 1) % 12 + 12) % 12 + 1;
    const s = this.seasonValue;
    this.monsoonMat.uniforms.uSeason.value = s;
    this.updateItczGeometry();
  }

  setHighlightCell(cell: -1 | 0 | 1 | 2) {
    this.highlightCell = cell;
    this.cellMat.uniforms.uHighlightCell.value = cell;
  }

  syncVisibility() {
    this.surfaceMesh.visible = this.showSurface;
    this.jetMesh.visible = this.showJets;
    this.monsoonMesh.visible = this.showMonsoon;
    this.pressureGroup.visible = this.showPressure;
    this.cellMesh.visible = this.showCells;
  }

  private updateItczGeometry() {
    const s = this.seasonValue;
    const arr = this.itczPosAttr.array as Float32Array;
    const segs = 180;
    const v = new Vector3();
    for (let i = 0; i <= segs; i++) {
      const lon = -180 + (i / segs) * 360;
      const lat = itczLatAt(lon, s);
      latLonToLocal(lat, lon, 1.009, v);
      arr[i * 3] = v.x;
      arr[i * 3 + 1] = v.y;
      arr[i * 3 + 2] = v.z;
    }
    this.itczPosAttr.needsUpdate = true;
  }

  /** Semi-permanent + seasonal pressure centers for crisp DOM H/L badges. */
  pressureBadges(): PressureBadge[] {
    if (!this.visible || !this.showPressure) return [];
    const s = this.seasonValue;
    const out: PressureBadge[] = [
      { key: 'itcz-af', kind: 'itcz', lat: itczLatAt(20, s), lon: 20, isLow: true },
      { key: 'itcz-pac', kind: 'itcz', lat: itczLatAt(-140, s), lon: -140, isLow: true },
      { key: 'itcz-am', kind: 'itcz', lat: itczLatAt(-60, s), lon: -60, isLow: true },
      { key: 'sth-az', kind: 'subtropH', lat: 31 + s * 3, lon: -32, isLow: false },
      { key: 'sth-np', kind: 'subtropH', lat: 31 + s * 3, lon: -145, isLow: false },
      { key: 'sth-sa', kind: 'subtropH', lat: -29 + s * 2, lon: -15, isLow: false },
      { key: 'sth-io', kind: 'subtropH', lat: -30 + s * 2, lon: 75, isLow: false },
      { key: 'spl-ic', kind: 'subpolarL', lat: 61, lon: -24, isLow: true },
      { key: 'spl-al', kind: 'subpolarL', lat: 57, lon: -172, isLow: true },
      { key: 'spl-so', kind: 'subpolarL', lat: -62, lon: 40, isLow: true },
      { key: 'pol-n', kind: 'polarH', lat: 86, lon: 30, isLow: false },
      { key: 'pol-s', kind: 'polarH', lat: -86, lon: 30, isLow: false },
    ];
    // Seasonal continent-scale thermal pressure center over Asia
    if (s < -0.2) {
      out.push({ key: 'sib-h', kind: 'siberianH', lat: 52, lon: 96, isLow: false });
    } else if (s > 0.2) {
      out.push({ key: 'asia-l', kind: 'asianL', lat: 28, lon: 72, isLow: true });
    }
    return out;
  }

  update(ctx: FrameCtx) {
    if (!this.group.visible) return;
    if (this.playing) {
      // Complete 12-month seasonal cycle in 18 seconds
      this.setMonth(this.month + ctx.dt * (12 / 18));
    }
    const alt = Math.max(0.02, ctx.camera.position.length() - 1);
    const wSurf = Math.min(Math.max(alt * 0.0052, 0.0024), 0.018);
    const wJet = Math.min(Math.max(alt * 0.0048, 0.0022), 0.016);
    const wMon = Math.min(Math.max(alt * 0.0062, 0.003), 0.02);
    const wCell = Math.min(Math.max(alt * 0.0032, 0.002), 0.011);

    this.surfaceMat.uniforms.uTime.value = ctx.t;
    (this.surfaceMat.uniforms.uSunDir.value as Vector3).copy(ctx.sunDir);
    this.surfaceMat.uniforms.uWidth.value = wSurf;

    this.jetMat.uniforms.uTime.value = ctx.t;
    (this.jetMat.uniforms.uSunDir.value as Vector3).copy(ctx.sunDir);
    this.jetMat.uniforms.uWidth.value = wJet;

    this.monsoonMat.uniforms.uTime.value = ctx.t;
    (this.monsoonMat.uniforms.uSunDir.value as Vector3).copy(ctx.sunDir);
    this.monsoonMat.uniforms.uWidth.value = wMon;

    this.cellMat.uniforms.uTime.value = ctx.t;
    this.cellMat.uniforms.uWidth.value = wCell;
  }
}
