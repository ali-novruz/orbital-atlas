/**
 * Earth's interior — cinematic cutaway. A north-hemisphere wedge (two meridional quarter-discs + an equatorial
 * sector) is removed from the globe and its faces show the layered interior at true scale (PREM radii).
 *
 * The cut is shared with the surface and cloud shaders through `cutUniforms` / CUT_GLSL (they discard fragments in
 * the wedge). The faces are an opaque mesh in the Earth body frame; their vertices are placed in the shader from
 * the wedge half-angle, so opening/closing is a uniform animation, not a geometry rebuild.
 *
 * Numbers: PREM (Dziewonski & Anderson 1981) for radii, density, pressure and seismic velocities; temperatures are
 * the usual published ranges (marked ≈, they are model estimates, not measurements).
 */
import { BufferAttribute, BufferGeometry, DoubleSide, Group, Mesh, ShaderMaterial, Uniform, Vector2, Vector3, Matrix4, Ray, AlwaysStencilFunc, ReplaceStencilOp } from 'three';
import { EARTH_RADIUS_KM } from '../astro/astro';
import { prefersReducedMotion } from '../core/motion';
import { TERRAIN_STENCIL } from './atmosphere';
import type { L } from '../layers/physio/data';

export type LayerId = 'crust' | 'upperMantle' | 'transition' | 'lowerMantle' | 'outerCore' | 'innerCore';

export interface InteriorLayer {
  id: LayerId;
  /** Depth range, km (top, bottom). */
  top: number;
  bottom: number;
  color: string;
  name: L;
  state: L;
  composition: L;
  /** g/cm³ (PREM, top → bottom of the layer). */
  density: [number, number];
  /** GPa (PREM, top → bottom). */
  pressure: [number, number];
  /** °C, approximate published range (top → bottom). */
  temp: [number, number];
  /** P- and S-wave speed, km/s (PREM, top → bottom); S = 0 in the liquid outer core. */
  vp: [number, number];
  vs: [number, number];
  desc: L;
  boundary?: { name: L; depth: number; by: L };
}

export const INTERIOR: InteriorLayer[] = [
  {
    id: 'crust',
    top: 0,
    bottom: 35,
    color: '#9b8a76',
    name: { en: 'Crust', az: 'Yer qabığı' },
    state: { en: 'Solid, brittle', az: 'Bərk, kövrək' },
    composition: {
      en: 'Continental: granitic (O, Si, Al); oceanic: basaltic (Si, Mg, Fe)',
      az: 'Materik: qranitli (O, Si, Al); okean: bazaltlı (Si, Mg, Fe)',
    },
    density: [2.6, 2.9],
    pressure: [0, 1],
    temp: [15, 600],
    vp: [5.8, 6.8],
    vs: [3.2, 3.9],
    desc: {
      en: 'The thin rigid skin: 5–10 km under the oceans, 30–70 km under the continents (thickest beneath Tibet). Together with the uppermost mantle it forms the lithospheric plates.',
      az: 'Nazik bərk örtük: okeanlar altında 5–10 km, materiklər altında 30–70 km (ən qalın Tibet altında). Mantiyanın ən üst hissəsi ilə birlikdə litosfer lövhələrini əmələ gətirir.',
    },
    boundary: { name: { en: 'Mohorovičić discontinuity (Moho)', az: 'Mohoroviçiç səthi (Moxo)' }, depth: 35, by: { en: 'Andrija Mohorovičić, 1909', az: 'Andriya Mohoroviçiç, 1909' } },
  },
  {
    id: 'upperMantle',
    top: 35,
    bottom: 410,
    color: '#b5532a',
    name: { en: 'Upper mantle', az: 'Üst mantiya' },
    state: { en: 'Solid, but plastic in the asthenosphere (≈100–200 km, partly molten)', az: 'Bərk, astenosferdə (≈100–200 km) plastik, qismən ərimiş' },
    composition: { en: 'Peridotite: olivine, pyroxene, garnet', az: 'Peridotit: olivin, piroksen, qranat' },
    density: [3.38, 3.54],
    pressure: [1, 13.7],
    temp: [600, 1500],
    vp: [8.1, 8.9],
    vs: [4.5, 4.8],
    desc: {
      en: 'Its slow creep (cm per year) carries the plates. The weak, partly molten asthenosphere under the lithosphere is the low-velocity zone where seismic waves slow down.',
      az: 'Onun yavaş axını (ildə bir neçə sm) lövhələri hərəkətə gətirir. Litosfer altındakı zəif, qismən ərimiş astenosfer seysmik dalğaların yavaşladığı aşağı sürət zonasıdır.',
    },
  },
  {
    id: 'transition',
    top: 410,
    bottom: 660,
    color: '#c7642c',
    name: { en: 'Transition zone', az: 'Keçid zonası' },
    state: { en: 'Solid', az: 'Bərk' },
    composition: { en: 'High-pressure olivine forms: wadsleyite, ringwoodite; garnet', az: 'Olivinin yüksək təzyiq formaları: vadsleyit, rinqvudit; qranat' },
    density: [3.72, 3.99],
    pressure: [13.7, 23.4],
    temp: [1500, 1700],
    vp: [9.1, 10.3],
    vs: [4.9, 5.6],
    desc: {
      en: 'Bounded by the 410 km and 660 km seismic discontinuities, where olivine changes crystal structure. Its minerals can store water in their lattice; subducting slabs often stall here.',
      az: '410 km və 660 km seysmik sərhədləri arasında yerləşir; burada olivinin kristal quruluşu dəyişir. Mineralları kristal qəfəsində su saxlaya bilir; batan lövhələr çox vaxt burada ilişib qalır.',
    },
  },
  {
    id: 'lowerMantle',
    top: 660,
    bottom: 2891,
    color: '#d2542a',
    name: { en: 'Lower mantle', az: 'Alt mantiya' },
    state: { en: 'Solid, slowly convecting', az: 'Bərk, yavaş konveksiya edən' },
    composition: { en: 'Bridgmanite (Earth’s most abundant mineral), ferropericlase', az: 'Bricmanit (Yerdə ən çox yayılmış mineral), ferroperiklaz' },
    density: [4.38, 5.57],
    pressure: [23.4, 135.8],
    temp: [1700, 3700],
    vp: [10.75, 13.72],
    vs: [5.95, 7.26],
    desc: {
      en: 'The largest layer by volume. Its base, the D″ layer, holds two continent-sized low-velocity provinces under Africa and the Pacific, thought to root mantle plumes.',
      az: 'Həcmcə ən böyük qat. Onun dibində, D″ qatında Afrika və Sakit okean altında materik ölçülü iki aşağı sürətli zona var; mantiya plyumlarının kökü sayılır.',
    },
  },
  {
    id: 'outerCore',
    top: 2891,
    bottom: 5150,
    color: '#ff9a2e',
    name: { en: 'Outer core', az: 'Xarici nüvə' },
    state: { en: 'Liquid', az: 'Maye' },
    composition: { en: 'Molten iron–nickel with ~10% light elements (S, O, Si…)', az: 'Ərimiş dəmir–nikel, ~10% yüngül elementlərlə (S, O, Si…)' },
    density: [9.9, 12.17],
    pressure: [135.8, 328.9],
    temp: [3700, 5400],
    vp: [8.06, 10.36],
    vs: [0, 0],
    desc: {
      en: 'Convection of this liquid metal drives the geodynamo that generates Earth’s magnetic field. S-waves cannot cross it, which leaves a seismic shadow zone on the far side of an earthquake.',
      az: 'Bu maye metalın konveksiyası Yerin maqnit sahəsini yaradan geodinamonu işlədir. S-dalğaları ondan keçə bilmir; buna görə zəlzələnin əks tərəfində seysmik kölgə zonası yaranır.',
    },
    boundary: { name: { en: 'Core–mantle (Gutenberg) boundary', az: 'Nüvə–mantiya (Qutenberq) sərhədi' }, depth: 2891, by: { en: 'Beno Gutenberg, 1914', az: 'Beno Qutenberq, 1914' } },
  },
  {
    id: 'innerCore',
    top: 5150,
    bottom: 6371,
    color: '#fff0b8',
    name: { en: 'Inner core', az: 'Daxili nüvə' },
    state: { en: 'Solid (pressure keeps it frozen)', az: 'Bərk (təzyiq onu bərk saxlayır)' },
    composition: { en: 'Iron–nickel alloy', az: 'Dəmir–nikel ərintisi' },
    density: [12.76, 13.09],
    pressure: [328.9, 363.9],
    temp: [5000, 6000],
    vp: [11.03, 11.26],
    vs: [3.5, 3.67],
    desc: {
      en: 'A solid iron ball about 70% the size of the Moon, as hot as the Sun’s surface. It grows slowly as the outer core freezes onto it.',
      az: 'Ayın ölçüsünün təxminən 70%-i qədər bərk dəmir kürə; temperaturu Günəşin səthi qədərdir. Xarici nüvə onun üzərində donduqca yavaş-yavaş böyüyür.',
    },
    boundary: { name: { en: 'Inner-core boundary (ICB)', az: 'Daxili nüvə sərhədi (ICB)' }, depth: 5150, by: { en: 'Inge Lehmann, 1936', az: 'İnge Leman, 1936' } },
  },
];

/** Radius fraction (0 = centre, 1 = surface) of a depth in km. */
export const rOf = (depthKm: number) => 1 - depthKm / EARTH_RADIUS_KM;

/** Shared with the surface and cloud shaders. */
export const cutUniforms = {
  uCutOn: new Uniform(0),
  uCutDir: new Uniform(new Vector2(1, 0)), // body-frame (x, z) of the wedge centre
  uCutCos: new Uniform(1), // cos(half-angle)
};

export const CUT_GLSL = /* glsl */ `
  uniform float uCutOn;
  uniform vec2 uCutDir;
  uniform float uCutCos;
  bool inCut(vec3 n) {
    return uCutOn > 0.5 && n.y > 0.0 && dot(n.xz, uCutDir) > uCutCos * length(n.xz);
  }
`;

const RS = 72; // radial steps
const TS = 56; // angular steps

const R_ICB = rOf(5150);
const R_CMB = rOf(2891);
const R_660 = rOf(660);
const R_410 = rOf(410);
const R_LAB = rOf(100);
const R_MOHO = rOf(35);

const VERT = /* glsl */ `
  uniform vec2 uCutDir;
  uniform float uAlpha;
  attribute vec3 aFRT; // face (0 = west quarter-disc, 1 = east quarter-disc, 2 = equatorial sector), radius, t
  varying vec3 vP;
  varying float vFace;
  vec3 dirAt(float a) {
    // Rotate the wedge centre direction (body x, z) by angle a about +Y (longitude increases toward -z in this frame).
    vec2 d = uCutDir;
    float c = cos(a), s = sin(a);
    vec2 r = vec2(d.x * c + d.y * s, -d.x * s + d.y * c);
    return vec3(r.x, 0.0, r.y);
  }
  void main() {
    float face = aFRT.x;
    float r = aFRT.y;
    float t = aFRT.z;
    vec3 p;
    if (face < 1.5) {
      vec3 d = dirAt(face < 0.5 ? -uAlpha : uAlpha);
      float phi = t * 1.5707963;
      p = r * (cos(phi) * d + sin(phi) * vec3(0.0, 1.0, 0.0));
    } else {
      p = r * dirAt(mix(-uAlpha, uAlpha, t));
    }
    vP = p;
    vFace = face;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;

const FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uOpen;   // 0..1 opening progress
  uniform float uSel;    // selected layer index, -1 none
  uniform float uHover;
  varying vec3 vP;
  varying float vFace;
  float hash3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float noise(vec3 x) {
    vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash3(i), hash3(i + vec3(1,0,0)), f.x), mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x), mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x), f.y), f.z);
  }
  float fbm(vec3 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++) { s += a * noise(p); p *= 2.03; a *= 0.5; } return s; }
  float line(float r, float b, float w) { return 1.0 - smoothstep(0.0, w, abs(r - b)); }
  void main() {
    float r = length(vP);
    float fw = max(fwidth(r) * 1.4, 1e-4);
    int li;
    vec3 col;
    float glow = 0.0;
    if (r < ${R_ICB.toFixed(6)}) {
      li = 5;
      float k = r / ${R_ICB.toFixed(6)};
      col = mix(vec3(1.0, 0.93, 0.70), vec3(1.0, 0.72, 0.26), k * k);
      col *= 0.9 + 0.1 * fbm(vP * 40.0);
      glow = 1.5 - 0.5 * k;
    } else if (r < ${R_CMB.toFixed(6)}) {
      li = 4;
      float k = (r - ${R_ICB.toFixed(6)}) / ${(R_CMB - R_ICB).toFixed(6)};
      // Liquid iron: slow swirling convection (domain-warped noise drifting in time).
      vec3 q = vP * 7.0 + vec3(0.0, uTime * 0.05, uTime * 0.03);
      float w = fbm(q + 1.7 * fbm(q * 1.3 - uTime * 0.04));
      col = mix(vec3(1.0, 0.50, 0.10), vec3(0.86, 0.24, 0.05), k);
      col *= 0.62 + 0.62 * w;
      glow = 0.75 - 0.3 * k;
    } else if (r < ${R_660.toFixed(6)}) {
      li = 3;
      float k = (r - ${R_CMB.toFixed(6)}) / ${(R_660 - R_CMB).toFixed(6)};
      // Rising plume streaks from the hot D'' base, cooler toward the top.
      // 3D noise drifting radially outward: rising plumes, continuous across the three faces.
      float plume = fbm(vP * 5.5 - normalize(vP) * uTime * 0.03);
      col = mix(vec3(0.62, 0.15, 0.05), vec3(0.36, 0.08, 0.04), k);
      col *= 0.72 + 0.56 * plume;
      col = mix(col, vec3(0.75, 0.18, 0.05), (1.0 - smoothstep(0.0, 0.035, r - ${R_CMB.toFixed(6)})) * 0.5); // hot D'' layer
      glow = 0.25 - 0.2 * k;
    } else if (r < ${R_410.toFixed(6)}) {
      li = 2;
      col = vec3(0.40, 0.11, 0.05) * (0.9 + 0.1 * fbm(vP * 60.0));
      glow = 0.0;
    } else if (r < ${R_MOHO.toFixed(6)}) {
      li = 1;
      float k = (r - ${R_410.toFixed(6)}) / ${(R_MOHO - R_410).toFixed(6)};
      col = mix(vec3(0.34, 0.12, 0.06), vec3(0.24, 0.11, 0.07), k);
      // Asthenosphere (≈100–200 km): a touch brighter, partly molten.
      col += vec3(0.16, 0.05, 0.0) * smoothstep(${rOf(220).toFixed(6)}, ${rOf(150).toFixed(6)}, r) * (1.0 - smoothstep(${rOf(130).toFixed(6)}, ${R_LAB.toFixed(6)}, r));
      glow = 0.0;
    } else {
      li = 0;
      col = vec3(0.30, 0.27, 0.24);
      glow = 0.0;
    }
    float fl = float(li);
    float sel = abs(fl - uSel) < 0.5 ? 1.0 : 0.0;
    float hov = abs(fl - uHover) < 0.5 ? 1.0 : 0.0;
    float anySel = uSel > -0.5 ? 1.0 : 0.0;
    // Faces lit as if from the upper left: the top (equatorial) face brightest.
    float shade = vFace < 0.5 ? 0.86 : (vFace < 1.5 ? 0.74 : 1.0);
    vec3 c = col * shade * (1.0 + glow);
    c *= mix(1.0, mix(0.42, 1.25, sel), anySel);
    c *= 1.0 + 0.25 * hov;
    // Discontinuities as fine bright lines.
    float lines = line(r, ${R_ICB.toFixed(6)}, fw) + line(r, ${R_CMB.toFixed(6)}, fw) + line(r, ${R_660.toFixed(6)}, fw) * 0.8 + line(r, ${R_410.toFixed(6)}, fw) * 0.7 + line(r, ${R_MOHO.toFixed(6)}, fw) * 0.6;
    c += vec3(1.0, 0.80, 0.55) * min(lines, 1.0) * 0.35;
    // The opening "heats up" from the centre outward.
    float reveal = smoothstep(uOpen * 1.25 - 0.25, uOpen * 1.25, r);
    c *= 1.0 - 0.85 * reveal;
    gl_FragColor = vec4(c, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function buildFaces() {
  const verts: number[] = [];
  const idx: number[] = [];
  let base = 0;
  for (let face = 0; face < 3; face++) {
    for (let i = 0; i <= RS; i++) {
      // Denser near the surface so the thin crust/upper-mantle bands stay crisp.
      const u = i / RS;
      const r = 1 - Math.pow(1 - u, 1.6);
      for (let j = 0; j <= TS; j++) verts.push(face, r, j / TS);
    }
    for (let i = 0; i < RS; i++) {
      for (let j = 0; j < TS; j++) {
        const a = base + i * (TS + 1) + j;
        const b = a + TS + 1;
        idx.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
    base += (RS + 1) * (TS + 1);
  }
  const g = new BufferGeometry();
  g.setAttribute('aFRT', new BufferAttribute(new Float32Array(verts), 3));
  // three needs a position attribute for bounds; the shader ignores it.
  g.setAttribute('position', new BufferAttribute(new Float32Array(verts.length), 3));
  g.setIndex(idx);
  return g;
}

const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const HALF = Math.PI / 4;

export class InteriorView {
  group = new Group();
  active = false;
  /** 0..1 eased opening. */
  open = 0;
  selected: LayerId | null = null;
  hovered: LayerId | null = null;
  /** Wedge centre longitude (deg). */
  lon0 = 0;
  private target = 0;
  private raw = 0;
  private mat: ShaderMaterial;
  private mesh: Mesh;
  onClosed: (() => void) | null = null;

  constructor() {
    this.mat = new ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      side: DoubleSide,
      stencilWrite: true,
      stencilRef: TERRAIN_STENCIL,
      stencilFunc: AlwaysStencilFunc,
      stencilZPass: ReplaceStencilOp,
      uniforms: {
        uCutDir: cutUniforms.uCutDir,
        uAlpha: new Uniform(0),
        uTime: new Uniform(0),
        uOpen: new Uniform(0),
        uSel: new Uniform(-1),
        uHover: new Uniform(-1),
      },
    });
    this.mesh = new Mesh(buildFaces(), this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.group.add(this.mesh);
    this.group.visible = false;
  }

  /** Open the wedge centred on longitude lon0 (deg). */
  start(lon0: number) {
    this.lon0 = lon0;
    const l = (lon0 * Math.PI) / 180;
    // latLonToLocal: x = cos(lat)cos(lon), z = -cos(lat)sin(lon)
    cutUniforms.uCutDir.value.set(Math.cos(l), -Math.sin(l));
    this.active = true;
    this.target = 1;
    this.group.visible = true;
    cutUniforms.uCutOn.value = 1;
  }

  close() {
    this.target = 0;
  }

  get closing() {
    return this.active && this.target === 0;
  }

  select(id: LayerId | null) {
    this.selected = id;
    this.mat.uniforms.uSel.value = id ? INTERIOR.findIndex((l) => l.id === id) : -1;
  }

  hover(id: LayerId | null) {
    this.hovered = id;
    this.mat.uniforms.uHover.value = id ? INTERIOR.findIndex((l) => l.id === id) : -1;
  }

  update(dt: number, t: number) {
    if (!this.active) return;
    if (prefersReducedMotion()) {
      this.raw = this.target;
    } else {
      const speed = 1 / 2.2;
      this.raw = Math.min(1, Math.max(0, this.raw + Math.sign(this.target - this.raw) * dt * speed));
    }
    this.open = ease(this.raw);
    const alpha = Math.max(this.open * HALF, 1e-4);
    this.mat.uniforms.uAlpha.value = alpha;
    this.mat.uniforms.uOpen.value = Math.min(1, this.open * 1.15);
    this.mat.uniforms.uTime.value = t;
    cutUniforms.uCutCos.value = Math.cos(alpha);
    if (this.target === 0 && this.raw <= 0) {
      this.active = false;
      this.group.visible = false;
      cutUniforms.uCutOn.value = 0;
      cutUniforms.uCutCos.value = 1;
      this.select(null);
      this.hover(null);
      this.onClosed?.();
    }
  }

  /** Body-frame unit direction of the wedge centre rotated by a (rad). */
  dirAt(a: number, out = new Vector3()) {
    const d = cutUniforms.uCutDir.value;
    const c = Math.cos(a);
    const s = Math.sin(a);
    return out.set(d.x * c + d.y * s, 0, -d.x * s + d.y * c);
  }

  /** World-space point on a face (face 0/1 quarter-discs at latitude phi, face 2 sector at angle frac), radius r. */
  facePoint(face: 0 | 1 | 2, r: number, param: number, earthMatrix: Matrix4, out = new Vector3()) {
    const alpha = this.mat.uniforms.uAlpha.value as number;
    if (face < 2) {
      const d = this.dirAt(face === 0 ? -alpha : alpha);
      out.copy(d).multiplyScalar(Math.cos(param) * r);
      out.y = Math.sin(param) * r;
    } else {
      this.dirAt((param * 2 - 1) * alpha, out).multiplyScalar(r);
    }
    return out.applyMatrix4(earthMatrix);
  }

  /** Layer under a world-space ray (null if the ray misses the faces). */
  pick(rayWorld: Ray, earthMatrix: Matrix4): { layer: LayerId; r: number; dist: number } | null {
    if (!this.active || this.open < 0.3) return null;
    const inv = _inv.copy(earthMatrix).invert();
    const ray = _ray.copy(rayWorld).applyMatrix4(inv);
    const alpha = this.mat.uniforms.uAlpha.value as number;
    let best: { r: number; dist: number } | null = null;
    // Meridional quarter-discs: plane through the axis containing dirAt(±alpha); keep y ≥ 0 and the outward half.
    for (const sgn of [-1, 1]) {
      const d = this.dirAt(sgn * alpha, _d);
      const n = _n.set(0, 1, 0).cross(d).normalize();
      const hit = intersectPlane(ray, n, 0);
      if (hit && hit.p.y >= 0 && hit.p.dot(d) >= 0 && hit.p.length() <= 1 && (!best || hit.t < best.dist)) best = { r: hit.p.length(), dist: hit.t };
    }
    // Equatorial sector
    const hit = intersectPlane(ray, _n.set(0, 1, 0), 0);
    if (hit && hit.p.length() <= 1) {
      const c = this.dirAt(0, _d);
      const len = Math.hypot(hit.p.x, hit.p.z);
      if (len > 0 && (hit.p.x * c.x + hit.p.z * c.z) / len >= Math.cos(alpha) - 1e-4 && (!best || hit.t < best.dist)) best = { r: hit.p.length(), dist: hit.t };
    }
    if (!best) return null;
    // Occlusion: if the ray enters the unit sphere outside the wedge, the opaque surface is in front of the faces.
    const b = ray.origin.dot(ray.direction);
    const disc = b * b - (ray.origin.lengthSq() - 1);
    if (disc > 0) {
      const t0 = -b - Math.sqrt(disc);
      if (t0 > 0 && t0 < best.dist) {
        const e = _p.copy(ray.direction).multiplyScalar(t0).add(ray.origin);
        const c = this.dirAt(0, _d);
        const len = Math.hypot(e.x, e.z);
        const inWedge = e.y >= -1e-3 && len > 0 && (e.x * c.x + e.z * c.z) / len >= Math.cos(alpha) - 1e-3;
        if (!inWedge) return null;
      }
    }
    const depth = (1 - best.r) * EARTH_RADIUS_KM;
    const layer = INTERIOR.find((l) => depth >= l.top && depth < l.bottom) ?? INTERIOR[INTERIOR.length - 1];
    return { layer: layer.id, r: best.r, dist: best.dist };
  }
}

const _inv = new Matrix4();
const _ray = new Ray();
const _d = new Vector3();
const _n = new Vector3();
const _p = new Vector3();

function intersectPlane(ray: Ray, n: Vector3, c: number) {
  const den = n.dot(ray.direction);
  if (Math.abs(den) < 1e-9) return null;
  const t = -(n.dot(ray.origin) - c) / den;
  if (t <= 0) return null;
  return { t, p: _p.copy(ray.direction).multiplyScalar(t).add(ray.origin).clone() };
}

/** Volume share of a layer (exact, from the radii). */
export function volumeShare(l: InteriorLayer) {
  const r1 = rOf(l.top);
  const r0 = rOf(l.bottom);
  return r1 ** 3 - Math.max(r0, 0) ** 3;
}
