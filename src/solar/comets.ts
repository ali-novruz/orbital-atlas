/**
 * Real comets propagation (elliptical, near-parabolic & hyperbolic two-body orbits) and physical
 * 3D rendering: dark irregular nucleus + glowing coma + anti-solar blue ion tail + slightly curved
 * golden-white dust tail that dynamically brighten and lengthen as the comet approaches the Sun.
 *
 * Baseline featured comets (1P/Halley, 2P/Encke, 67P/Churyumov-Gerasimenko) carry verified 2026-11-28
 * JPL Horizons osculating elements and are automatically refreshed + joined by live active comets from
 * `/api/solar-comets` (NASA/JPL Horizons + SBDB Query API).
 */
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  Group,
  IcosahedronGeometry,
  Line,
  LineBasicMaterial,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  ShaderMaterial,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  Uniform,
  Vector3,
} from 'three';
import { AU_KM, eclToScene } from './ephem';
import { helioDistAt } from './scale';
import { COMET_TAIL_FS, COMET_TAIL_VS } from './shaders';

const DEG = Math.PI / 180;
const TAU = Math.PI * 2;
/** Gaussian gravitational constant k (rad/day) for Sun mass. */
const K_GAUSS = 0.01720209895;
const MU_SUN_AU3_D2 = K_GAUSS * K_GAUSS;

export interface CometRecord {
  id: string;
  pdes: string;
  name: string;
  featured: boolean;
  orbitClass: string;
  epochJd: number;
  qAu: number;
  aAu: number | null;
  e: number;
  iDeg: number;
  nodeDeg: number;
  periDeg: number;
  tpJd: number;
  M0Deg: number | null;
  nDegDay: number | null;
  periodD: number | null;
  m1: number | null;
  source: string;
}

/**
 * Verified 2026-11-28 00:00 TDB JPL Horizons osculating elements for the 3 iconic comets
 * (used immediately before `/api/solar-comets` returns, and refreshed live by the gateway).
 */
export const BASELINE_COMETS: CometRecord[] = [
  {
    id: 'comet-1p',
    pdes: '1P',
    name: '1P/Halley',
    featured: true,
    orbitClass: 'HTC',
    epochJd: 2461372.5,
    qAu: 0.5707540631,
    aAu: 17.8596697662,
    e: 0.9680422947,
    iDeg: 162.19652418,
    nodeDeg: 59.22388853,
    periDeg: 112.12492638,
    tpJd: 2474038.10528,
    M0Deg: 194.60594817,
    nDegDay: 0.01305851937,
    periodD: 27568.2097,
    m1: 4.0,
    source: 'JPL Horizons osculating elements (2026-11-28 TDB)',
  },
  {
    id: 'comet-2p',
    pdes: '2P',
    name: '2P/Encke',
    featured: true,
    orbitClass: 'Encke',
    epochJd: 2461372.5,
    qAu: 0.3385879163,
    aAu: 2.2177539719,
    e: 0.8473284591,
    iDeg: 11.34782577,
    nodeDeg: 334.01945026,
    periDeg: 187.28852283,
    tpJd: 2461446.72751,
    M0Deg: 337.84871655,
    nDegDay: 0.2984241911,
    periodD: 1206.3365,
    m1: 10.5,
    source: 'JPL Horizons osculating elements (2026-11-28 TDB)',
  },
  {
    id: 'comet-67p',
    pdes: '67P',
    name: '67P/Churyumov-Gerasimenko',
    featured: true,
    orbitClass: 'JFc',
    epochJd: 2461372.5,
    qAu: 1.2125287259,
    aAu: 3.4589724765,
    e: 0.6494540693,
    iDeg: 3.86592794,
    nodeDeg: 36.28436429,
    periDeg: 22.24075943,
    tpJd: 2461871.07143,
    M0Deg: 283.61452154,
    nDegDay: 0.1532086954,
    periodD: 2349.7361,
    m1: 11.4,
    source: 'JPL Horizons osculating elements (2026-11-28 TDB)',
  },
];

function cometBasis(c: CometRecord) {
  const om = c.nodeDeg * DEG;
  const w = c.periDeg * DEG;
  const inc = c.iDeg * DEG;
  const cO = Math.cos(om), sO = Math.sin(om);
  const cw = Math.cos(w), sw = Math.sin(w);
  const ci = Math.cos(inc), si = Math.sin(inc);
  return {
    P: [cO * cw - sO * sw * ci, sO * cw + cO * sw * ci, sw * si] as const,
    Q: [-cO * sw - sO * cw * ci, -sO * sw + cO * cw * ci, cw * si] as const,
  };
}

/**
 * Propagate any comet (elliptical e < 0.9999, near-parabolic |e-1| < 1e-4, or hyperbolic e > 1.0001)
 * to Julian Date `jd` (TDB), returning heliocentric position (km) and velocity (km/s) in scene axes.
 */
export function cometState(c: CometRecord, jd: number, outPosKm: Vector3, outVelKmS: Vector3): void {
  const { P, Q } = cometBasis(c);
  const e = c.e;
  const q = c.qAu;
  let xp = 0, yp = 0, vxp = 0, vyp = 0;

  if (e < 0.9995) {
    // Elliptical
    const a = c.aAu ?? q / (1 - e);
    const nRadDay = c.nDegDay != null ? c.nDegDay * DEG : K_GAUSS / Math.pow(a, 1.5);
    const Mraw =
      c.M0Deg != null && c.nDegDay != null
        ? c.M0Deg * DEG + nRadDay * (jd - c.epochJd)
        : nRadDay * (jd - c.tpJd);
    const M = ((Mraw % TAU) + TAU) % TAU;
    let E = e < 0.8 ? M : M < Math.PI ? Math.PI * 0.85 : Math.PI * 1.15;
    for (let k = 0; k < 40; k++) {
      const f = E - e * Math.sin(E) - M;
      const fp = 1 - e * Math.cos(E);
      const dE = f / Math.max(fp, 1e-8);
      E -= dE;
      if (Math.abs(dE) < 1e-11) break;
    }
    const cE = Math.cos(E), sE = Math.sin(E);
    const sq = Math.sqrt(Math.max(0, 1 - e * e));
    xp = a * (cE - e);
    yp = a * sq * sE;
    const r = Math.max(a * (1 - e * cE), 1e-6);
    const fac = (K_GAUSS * Math.sqrt(a)) / r; // AU/day
    vxp = -fac * sE;
    vyp = fac * sq * cE;
  } else if (e > 1.0005) {
    // Hyperbolic: Mh = e * sinh(H) - H
    const aAbs = q / (e - 1);
    const nH = K_GAUSS / Math.pow(aAbs, 1.5);
    const Mh = nH * (jd - c.tpJd);
    let H = Math.asinh(Mh / e);
    for (let k = 0; k < 40; k++) {
      const f = e * Math.sinh(H) - H - Mh;
      const fp = e * Math.cosh(H) - 1;
      const dH = f / Math.max(fp, 1e-8);
      H -= dH;
      if (Math.abs(dH) < 1e-11) break;
    }
    const ch = Math.cosh(H), sh = Math.sinh(H);
    const sq = Math.sqrt(e * e - 1);
    xp = aAbs * (e - ch);
    yp = aAbs * sq * sh;
    const r = Math.max(aAbs * (e * ch - 1), 1e-6);
    const fac = (K_GAUSS * Math.sqrt(aAbs)) / r;
    vxp = -fac * sh;
    vyp = fac * sq * ch;
  } else {
    // Parabolic (Barker's equation: D^3 + 3D = W, with D = y - 1/y => y^3 - y^-3 = W => y^3 = W/2 + sqrt((W/2)^2 + 1))
    const W = (3 * K_GAUSS * (jd - c.tpJd)) / Math.sqrt(2 * q * q * q);
    const W2 = Math.abs(W) * 0.5;
    const y = Math.cbrt(W2 + Math.sqrt(W2 * W2 + 1));
    const D = (W < 0 ? -1 : 1) * (y - 1 / y);
    xp = q * (1 - D * D);
    yp = 2 * q * D;
    const r = Math.max(q * (1 + D * D), 1e-6);
    const vFac = Math.sqrt(2 * MU_SUN_AU3_D2 * q) / r;
    vxp = -vFac * D;
    vyp = vFac;
  }

  const auToKm = AU_KM;
  const auDayToKmS = AU_KM / 86400;
  eclToScene((P[0] * xp + Q[0] * yp) * auToKm, (P[1] * xp + Q[1] * yp) * auToKm, (P[2] * xp + Q[2] * yp) * auToKm, outPosKm);
  eclToScene((P[0] * vxp + Q[0] * vyp) * auDayToKmS, (P[1] * vxp + Q[1] * vyp) * auDayToKmS, (P[2] * vxp + Q[2] * vyp) * auDayToKmS, outVelKmS);
}

/** Sample comet orbit path in km (scene axes): full ellipse for periodic, perihelion arc for hyperbolic/long-period. */
export function cometOrbitPath(c: CometRecord, n = 260): Vector3[] {
  const { P, Q } = cometBasis(c);
  const pts: Vector3[] = [];
  if (c.e < 0.99 && (c.aAu ?? c.qAu / (1 - c.e)) < 50) {
    const a = c.aAu ?? c.qAu / (1 - c.e);
    const b = a * Math.sqrt(Math.max(0, 1 - c.e * c.e));
    for (let k = 0; k <= n; k++) {
      const E = (k / n) * TAU;
      const xp = a * (Math.cos(E) - c.e) * AU_KM;
      const yp = b * Math.sin(E) * AU_KM;
      pts.push(eclToScene(P[0] * xp + Q[0] * yp, P[1] * xp + Q[1] * yp, P[2] * xp + Q[2] * yp, new Vector3()));
    }
  } else {
    // True-anomaly arc out to ~18 AU around perihelion
    const maxR = 18;
    const p = c.qAu * (1 + c.e);
    const cosMax = Math.max(-0.985, Math.min(0.99, (p / maxR - 1) / Math.max(c.e, 0.001)));
    const nuMax = Math.acos(cosMax);
    for (let k = 0; k <= n; k++) {
      const nu = -nuMax + (2 * nuMax * k) / n;
      const r = p / (1 + c.e * Math.cos(nu));
      const xp = r * Math.cos(nu) * AU_KM;
      const yp = r * Math.sin(nu) * AU_KM;
      pts.push(eclToScene(P[0] * xp + Q[0] * yp, P[1] * xp + Q[1] * yp, P[2] * xp + Q[2] * yp, new Vector3()));
    }
  }
  return pts;
}

/**
 * Create a curved ribbon geometry along local +X (length 1, width 1) with optional curve toward local -Y
 * (dust tail sweeps behind the comet's orbital velocity). `ortho = true` spans width along local Z while
 * sharing the exact same -Y spine so both crossed ribbons follow one physical curved tail!
 */
function makeTailRibbon(curveAmount: number, ortho = false, segs = 28): PlaneGeometry {
  const geo = new PlaneGeometry(1, 1, segs, 1);
  const pos = geo.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) + 0.5;
    const y = pos.getY(i);
    const halfW = 0.08 + 0.48 * Math.pow(x, 0.72);
    const bend = -curveAmount * x * x;
    if (ortho) pos.setXYZ(i, x, bend, y * halfW);
    else pos.setXYZ(i, x, y * halfW + bend, 0);
  }
  pos.needsUpdate = true;
  return geo;
}

/** Two crossed ribbons (XY and XZ planes) sharing the exact same curved spine so the tail looks volumetric from any angle. */
function makeCrossedTail(curveAmount: number, mat: ShaderMaterial): Group {
  const g = new Group();
  const geoA = makeTailRibbon(curveAmount, false);
  const geoB = makeTailRibbon(curveAmount, true);
  const mA = new Mesh(geoA, mat);
  const mB = new Mesh(geoB, mat);
  mA.frustumCulled = false;
  mB.frustumCulled = false;
  mA.renderOrder = 6;
  mB.renderOrder = 6;
  g.add(mA, mB);
  return g;
}

let sharedComaTex: CanvasTexture | null = null;
function getComaTex(): CanvasTexture {
  if (sharedComaTex) return sharedComaTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, 'rgba(235, 252, 255, 1)');
  grd.addColorStop(0.18, 'rgba(145, 224, 255, 0.72)');
  grd.addColorStop(0.5, 'rgba(95, 178, 240, 0.18)');
  grd.addColorStop(1, 'rgba(60, 130, 210, 0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  sharedComaTex = t;
  return t;
}

export function disposeCometSharedAssets() {
  if (sharedComaTex) {
    sharedComaTex.dispose();
    sharedComaTex = null;
  }
}

export interface CometVisual {
  rec: CometRecord;
  group: Group;
  nucleus: Mesh;
  coma: Sprite;
  ionTail: Group;
  dustTail: Group;
  ionMat: ShaderMaterial;
  dustMat: ShaderMaterial;
  orbit: Line;
  orbitMat: LineBasicMaterial;
  orbitKm: Vector3[];
  orbitBuiltS: number;
  posKm: Vector3;
  velKmS: Vector3;
  world: Vector3;
  /** Tail activity factor 0..1 based on heliocentric distance (1 near Sun, 0 far out). */
  activity: number;
  sx: number;
  sy: number;
  depth: number;
  rpx: number;
  onScreen: boolean;
  label: HTMLButtonElement;
}

const _antiSun = new Vector3();
const _vDir = new Vector3();
const _side = new Vector3();
const _up = new Vector3();
const _basis = new Vector3();
const _rotM = { elements: new Float32Array(16) };

export function createCometVisual(rec: CometRecord, label: HTMLButtonElement): CometVisual {
  const group = new Group();
  group.name = rec.id;

  // Irregular dark carbonaceous comet nucleus (e.g. 67P / Halley bilobed silhouette)
  const nucGeo = new IcosahedronGeometry(1, 2);
  const nPos = nucGeo.getAttribute('position');
  for (let i = 0; i < nPos.count; i++) {
    const x = nPos.getX(i), y = nPos.getY(i), z = nPos.getZ(i);
    const pinch = 1 - 0.34 * Math.exp(-x * x * 7.0); // subtle 67P-like waist
    const lump = 1 + 0.16 * Math.sin(x * 6 + y * 5) + 0.11 * Math.cos(z * 7 - y * 4);
    nPos.setXYZ(i, x * 1.45 * lump, y * 0.78 * pinch * lump, z * 0.85 * pinch * lump);
  }
  nucGeo.computeVertexNormals();
  const nucMat = new MeshStandardMaterial({ color: 0x625d58, roughness: 0.92, metalness: 0.05 });
  const nucleus = new Mesh(nucGeo, nucMat);
  nucleus.frustumCulled = false;
  group.add(nucleus);

  // Cyan-white glowing coma halo
  const coma = new Sprite(
    new SpriteMaterial({
      map: getComaTex(),
      blending: AdditiveBlending,
      transparent: true,
      depthWrite: false,
      color: new Color(0xcaf2ff),
    }),
  );
  coma.renderOrder = 7;
  group.add(coma);

  // Ion tail (straight anti-solar cyan-blue plasma)
  const ionMat = new ShaderMaterial({
    vertexShader: COMET_TAIL_VS,
    fragmentShader: COMET_TAIL_FS,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    blending: AdditiveBlending,
    uniforms: {
      uColor: new Uniform(new Color(0x52c8ff)),
      uOpacity: new Uniform(0.85),
      uTime: new Uniform(0),
      uType: new Uniform(0),
    },
  });
  const ionTail = makeCrossedTail(0.0, ionMat);
  group.add(ionTail);

  // Dust tail (broader, warm golden-cream, gently curving behind orbital motion)
  const dustMat = new ShaderMaterial({
    vertexShader: COMET_TAIL_VS,
    fragmentShader: COMET_TAIL_FS,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    blending: AdditiveBlending,
    uniforms: {
      uColor: new Uniform(new Color(0xffe1a8)),
      uOpacity: new Uniform(0.62),
      uTime: new Uniform(0),
      uType: new Uniform(1),
    },
  });
  const dustTail = makeCrossedTail(0.42, dustMat);
  group.add(dustTail);

  // Orbit line
  const orbitKm = cometOrbitPath(rec, 260);
  const oGeo = new BufferGeometry();
  oGeo.setAttribute('position', new BufferAttribute(new Float32Array(orbitKm.length * 3), 3));
  const orbitMat = new LineBasicMaterial({
    color: rec.featured ? 0x68c6e8 : 0x568aa8,
    transparent: true,
    opacity: rec.featured ? 0.34 : 0.2,
    depthWrite: false,
  });
  const orbit = new Line(oGeo, orbitMat);
  orbit.frustumCulled = false;

  return {
    rec,
    group,
    nucleus,
    coma,
    ionTail,
    dustTail,
    ionMat,
    dustMat,
    orbit,
    orbitMat,
    orbitKm,
    orbitBuiltS: -1,
    posKm: new Vector3(),
    velKmS: new Vector3(),
    world: new Vector3(),
    activity: 0,
    sx: 0,
    sy: 0,
    depth: 0,
    rpx: 0,
    onScreen: false,
    label,
  };
}

/** Update comet heliocentric position, anti-solar ion/dust tail alignment, proximity tail growth, and orbit curve. */
export function updateCometVisual(
  cv: CometVisual,
  jd: number,
  s: number,
  timeSec: number,
  selected: boolean,
  camDist: number,
) {
  cometState(cv.rec, jd, cv.posKm, cv.velKmS);
  const km = cv.posKm.length();
  const rAu = km / AU_KM;
  const rScene = helioDistAt(km, s);
  cv.world.copy(cv.posKm).multiplyScalar(km > 0 ? rScene / km : 0);
  cv.group.position.copy(cv.world);

  // Physical solar heating activity: water-ice sublimation kicks in strongly inside ~3.5 AU, peaks inside 1.5 AU
  const prox = Math.max(0, Math.min(1, 1 - (rAu - 0.5) / 4.2));
  const activity = Math.pow(prox, 1.35);
  cv.activity = activity;

  // Nucleus visual scale (tiny real radius ~2–8 km, scaled cleanly so close-up shows the irregular rock)
  const nucR = selected ? Math.max(0.28, camDist * 0.018) : Math.max(0.18, 0.35 * (1 - s * 0.6));
  cv.nucleus.scale.setScalar(nucR);
  cv.nucleus.rotation.set(timeSec * 0.12, timeSec * 0.18, 0);

  // Coma glows brighter as the comet nears the Sun
  const comaScale = (selected ? nucR * 6.5 : Math.max(1.8, rScene * 0.025)) * (0.45 + 1.15 * activity);
  cv.coma.scale.setScalar(comaScale);
  (cv.coma.material as SpriteMaterial).opacity = 0.25 + 0.72 * activity;

  // Anti-solar unit vector: strictly pointing AWAY from the Sun!
  _antiSun.copy(cv.world).normalize();
  if (_antiSun.lengthSq() < 1e-6) _antiSun.set(1, 0, 0);

  // Build orthonormal frame: +X = anti-solar tail axis, +Y = component of orbital velocity perpendicular to anti-solar
  // (dust tail bends toward -Y = lagging behind orbital motion!)
  _vDir.copy(cv.velKmS).normalize();
  const vDot = _vDir.dot(_antiSun);
  _up.copy(_vDir).addScaledVector(_antiSun, -vDot);
  if (_up.lengthSq() < 1e-5) {
    _basis.set(0, 1, 0);
    if (Math.abs(_antiSun.y) > 0.9) _basis.set(1, 0, 0);
    _up.crossVectors(_basis, _antiSun);
  }
  _up.normalize();
  _side.crossVectors(_antiSun, _up).normalize();

  // Apply basis matrix (+X = _antiSun, +Y = _up, +Z = _side) to ionTail & dustTail
  const applyTailBasis = (g: Group, len: number, width: number) => {
    g.matrixAutoUpdate = false;
    const e = g.matrix.elements;
    e[0] = _antiSun.x * len;  e[4] = _up.x * width;  e[8] = _side.x * width;  e[12] = 0;
    e[1] = _antiSun.y * len;  e[5] = _up.y * width;  e[9] = _side.y * width;  e[13] = 0;
    e[2] = _antiSun.z * len;  e[6] = _up.z * width;  e[10] = _side.z * width; e[14] = 0;
    e[3] = 0;                 e[7] = 0;              e[11] = 0;               e[15] = 1;
    g.matrixWorldNeedsUpdate = true;
  };

  // Tail length scales with proximity to the Sun (0.04..0.38 AU equivalent in visual scale; real AU scale when s=1)
  const tailAu = 0.04 + 0.42 * activity;
  const tailLen = Math.max(nucR * 9, helioDistAt((rAu + tailAu) * AU_KM, s) - rScene);
  const showTail = activity > 0.015 || selected;

  cv.ionTail.visible = showTail;
  cv.dustTail.visible = showTail;
  if (showTail) {
    const effAct = selected ? Math.max(0.28, activity) : activity;
    const ionLen = tailLen * (0.95 + 0.55 * effAct);
    const dustLen = tailLen * (0.68 + 0.4 * effAct);
    applyTailBasis(cv.ionTail, ionLen, ionLen * 0.14);
    applyTailBasis(cv.dustTail, dustLen, dustLen * 0.28);

    cv.ionMat.uniforms.uTime.value = timeSec;
    cv.ionMat.uniforms.uOpacity.value = Math.min(1, (0.22 + 0.85 * effAct) * (selected ? 1.15 : 0.92));
    cv.dustMat.uniforms.uTime.value = timeSec;
    cv.dustMat.uniforms.uOpacity.value = Math.min(1, (0.16 + 0.68 * effAct) * (selected ? 1.1 : 0.86));
  }

  // Re-map orbit vertices when scale `s` moves
  if (cv.orbitBuiltS !== s) {
    const attr = cv.orbit.geometry.getAttribute('position') as BufferAttribute;
    const arr = attr.array as Float32Array;
    for (let i = 0; i < cv.orbitKm.length && i < attr.count; i++) {
      const p = cv.orbitKm[i];
      const pkm = p.length();
      const pr = helioDistAt(pkm, s);
      const k = pkm > 0 ? pr / pkm : 0;
      arr[i * 3] = p.x * k;
      arr[i * 3 + 1] = p.y * k;
      arr[i * 3 + 2] = p.z * k;
    }
    attr.needsUpdate = true;
    cv.orbitBuiltS = s;
  }

  cv.orbitMat.opacity = selected ? 0.85 : cv.rec.featured ? 0.3 : 0.18;
  cv.orbitMat.color.setHex(selected ? 0x7ce0ff : cv.rec.featured ? 0x62b4d4 : 0x4b7d9c);
  void _rotM;
}

export function disposeCometVisual(cv: CometVisual) {
  cv.nucleus.geometry.dispose();
  (cv.nucleus.material as MeshStandardMaterial).dispose();
  cv.coma.geometry.dispose();
  (cv.coma.material as SpriteMaterial).dispose();
  for (const g of [cv.ionTail, cv.dustTail]) {
    g.traverse((o) => {
      if ((o as Mesh).isMesh) (o as Mesh).geometry.dispose();
    });
  }
  cv.ionMat.dispose();
  cv.dustMat.dispose();
  cv.orbit.geometry.dispose();
  cv.orbitMat.dispose();
  cv.label.remove();
}
