/**
 * 3D objects for a sky-watch point.
 *
 * globe:  in the Earth-fixed group — pin at the observer, the ring inside which the ISS is ≥10° up,
 *         and each pass drawn along the satellite's real path (ECF positions at its true altitude).
 * local:  an East-Up-South frame anchored at the observer (also Earth-fixed, so it turns with the Earth):
 *         opaque ground below the horizon, horizon ring with ticks, 30°/60° altitude circles, and each pass
 *         drawn on the sky in altitude/azimuth. Only shown in the ground "look up" view.
 *
 * Directions in the local frame: dir(az, el) = (sin az · cos el, sin el, −cos az · cos el); az from north,
 * clockwise. The frame axes are geodetic East / Up / South at the observer.
 */
import {
  AdditiveBlending,
  BackSide,
  BufferAttribute,
  BufferGeometry,
  Color,
  Group,
  Line,
  LineBasicMaterial,
  LineLoop,
  LineSegments,
  Matrix4,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  SphereGeometry,
  Uniform,
  Vector3,
} from 'three';
import { DEG, KM, latLonToLocal } from '../astro/astro';
import type { Pass } from './passes';
import { relief } from '../globe/relief';

export const DOME_R = 4;

export const PASS_COLORS: Record<number, string> = { 25544: '#ffd27a', 48274: '#ff9d6b', 20580: '#9fd0ff' };

/** Local (East, Up, South) unit vector for azimuth/elevation in degrees. */
export function azElDir(azDeg: number, elDeg: number, out = new Vector3()) {
  const az = azDeg * DEG;
  const el = elDeg * DEG;
  return out.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
}

/** Earth-local geodetic frame at (lat, lon): east, north, up. */
export function enuBasis(latDeg: number, lonDeg: number) {
  const la = latDeg * DEG;
  const lo = lonDeg * DEG;
  const up = latLonToLocal(latDeg, lonDeg, 1, new Vector3());
  const east = new Vector3(-Math.sin(lo), 0, -Math.cos(lo));
  const north = new Vector3(-Math.sin(la) * Math.cos(lo), Math.cos(la), Math.sin(la) * Math.sin(lo));
  return { east, north, up };
}

/** WGS-84 geodetic → Earth-local scene position (km → scene units), same axes as latLonToLocal. */
export function geodeticToLocal(latDeg: number, lonDeg: number, heightKm: number, out = new Vector3()) {
  const a = 6378.137;
  const f = 1 / 298.257223563;
  const e2 = f * (2 - f);
  const la = latDeg * DEG;
  const lo = lonDeg * DEG;
  const N = a / Math.sqrt(1 - e2 * Math.sin(la) ** 2);
  const x = (N + heightKm) * Math.cos(la) * Math.cos(lo);
  const y = (N + heightKm) * Math.cos(la) * Math.sin(lo);
  const z = (N * (1 - e2) + heightKm) * Math.sin(la);
  return out.set(x * KM, z * KM, -y * KM);
}

const PIN_VERT = /* glsl */ `
  varying vec2 vUv;
  uniform float uScale;
  void main() {
    vUv = position.xy;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position.xy * uScale, 0.0, 1.0);
  }
`;
const PIN_FRAG = /* glsl */ `
  varying vec2 vUv;
  uniform float uTime;
  void main() {
    float r = length(vUv);
    float core = exp(-r * r * 60.0) * 2.2;
    float ring = smoothstep(0.05, 0.0, abs(r - 0.32)) * 0.9;
    float ph = fract(uTime * 0.45);
    float pulse = smoothstep(0.05, 0.0, abs(r - (0.3 + ph * 0.65))) * (1.0 - ph) * 0.9;
    float a = core + ring + pulse;
    if (a < 0.004) discard;
    gl_FragColor = vec4(vec3(0.55, 0.95, 1.0) * a, 1.0);
  }
`;

const GROUND_VERT = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const GROUND_FRAG = /* glsl */ `
  varying vec3 vDir;
  uniform float uSunAlt; // degrees
  uniform vec3 uSunDir;  // local frame
  void main() {
    vec3 d = normalize(vDir);
    if (d.y > 0.0) discard;
    float day = smoothstep(-12.0, 6.0, uSunAlt);
    vec3 night = vec3(0.006, 0.008, 0.012);
    vec3 lit = vec3(0.028, 0.032, 0.03);
    vec3 col = mix(night, lit, day);
    // A thin band of brighter haze right at the horizon, warmer toward the Sun at twilight.
    float band = exp(d.y * 40.0);
    float towardSun = pow(max(dot(normalize(vec3(d.x, 0.0, d.z)), normalize(vec3(uSunDir.x, 0.0, uSunDir.z))), 0.0), 3.0);
    float twi = smoothstep(-18.0, -2.0, uSunAlt) * (1.0 - smoothstep(4.0, 15.0, uSunAlt));
    col += band * (mix(vec3(0.02, 0.03, 0.05), vec3(0.05, 0.07, 0.11), day) + vec3(0.25, 0.12, 0.05) * towardSun * twi);
    gl_FragColor = vec4(col, 1.0);
  }
`;

export interface SkyArc {
  pass: Pass;
  /** Label anchor points in the local frame (unit dirs). */
  start: Vector3;
  max: Vector3;
  end: Vector3;
}

export class ObserverScene {
  globe = new Group();
  local = new Group();
  pinMat: ShaderMaterial;
  groundMat: ShaderMaterial;
  private arcsGlobe = new Group();
  private arcsSky = new Group();
  arcs: SkyArc[] = [];
  private pin: Mesh;
  private pinDir = new Vector3(0, 1, 0);
  private ring: LineLoop | null = null;
  lat = 0;
  lon = 0;
  /** Observer position in Earth-local scene units (true WGS-84 position). */
  pos = new Vector3();
  basis = enuBasis(0, 0);
  localToEarth = new Matrix4();

  constructor() {
    this.globe.visible = false;
    this.local.visible = false;
    this.local.matrixAutoUpdate = false;

    this.pinMat = new ShaderMaterial({
      vertexShader: PIN_VERT,
      fragmentShader: PIN_FRAG,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: { uTime: new Uniform(0), uScale: new Uniform(0.05) },
    });
    this.pin = new Mesh(new PlaneGeometry(2, 2), this.pinMat);
    this.pin.renderOrder = 14;
    this.pin.frustumCulled = false;
    this.globe.add(this.pin, this.arcsGlobe);

    // Ground: opaque below the horizon, drawn over everything else in the ground view.
    this.groundMat = new ShaderMaterial({
      vertexShader: GROUND_VERT,
      fragmentShader: GROUND_FRAG,
      side: BackSide,
      depthTest: false,
      depthWrite: false,
      // In the transparent queue so it is drawn after the stars, satellites and sky (renderOrder 40).
      transparent: true,
      uniforms: { uSunAlt: new Uniform(-30), uSunDir: new Uniform(new Vector3(0, -1, 0)) },
    });
    const ground = new Mesh(new SphereGeometry(DOME_R, 96, 48), this.groundMat);
    ground.renderOrder = 40;
    ground.frustumCulled = false;
    this.local.add(ground);

    // Horizon ring, ticks every 10°, altitude circles.
    const ringPts: number[] = [];
    const tickPts: number[] = [];
    const v = new Vector3();
    for (let az = 0; az <= 360; az += 1) {
      azElDir(az, 0, v).multiplyScalar(DOME_R * 0.99);
      ringPts.push(v.x, v.y, v.z);
    }
    for (let az = 0; az < 360; az += 10) {
      const len = az % 45 === 0 ? 2.2 : 0.9;
      azElDir(az, 0, v).multiplyScalar(DOME_R * 0.99);
      tickPts.push(v.x, v.y, v.z);
      azElDir(az, len, v).multiplyScalar(DOME_R * 0.99);
      tickPts.push(v.x, v.y, v.z);
    }
    const line = (pts: number[], color: string, opacity: number, segments = false) => {
      const g = new BufferGeometry();
      g.setAttribute('position', new BufferAttribute(new Float32Array(pts), 3));
      const m = new LineBasicMaterial({ color: new Color(color), transparent: true, opacity, depthTest: false, depthWrite: false });
      const l = segments ? new LineSegments(g, m) : new Line(g, m);
      l.renderOrder = 41;
      l.frustumCulled = false;
      return l;
    };
    this.local.add(line(ringPts, '#9fb6d8', 0.55), line(tickPts, '#9fb6d8', 0.55, true));
    for (const alt of [30, 60]) {
      const pts: number[] = [];
      for (let az = 0; az <= 360; az += 2) {
        azElDir(az, alt, v).multiplyScalar(DOME_R * 0.985);
        pts.push(v.x, v.y, v.z);
      }
      const l = line(pts, '#6f86a8', 0.16);
      l.renderOrder = 8;
      (l.material as LineBasicMaterial).depthTest = true;
      this.local.add(l);
    }
    this.local.add(this.arcsSky);
  }

  setObserver(latDeg: number, lonDeg: number, heightKm: number) {
    this.lat = latDeg;
    this.lon = lonDeg;
    geodeticToLocal(latDeg, lonDeg, heightKm, this.pos);
    this.basis = enuBasis(latDeg, lonDeg);
    const { east, up, north } = this.basis;
    const south = north.clone().negate();
    this.localToEarth.makeBasis(east, up, south).setPosition(this.pos);
    this.local.matrix.copy(this.localToEarth);
    this.local.matrixWorldNeedsUpdate = true;

    // Pin sits on the drawn (spherical, radius 1) globe, oriented in the tangent plane.
    this.pinDir.copy(latLonToLocal(latDeg, lonDeg, 1));
    this.pin.position.copy(this.pinDir).multiplyScalar(relief.markerRLocal(this.pinDir, 1.0012));
    this.pin.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(east, north, up));

    // Ring where a 420 km satellite is ≥10° up: central angle λ = acos(Re·cos e / (Re + h)) − e.
    if (this.ring) {
      this.globe.remove(this.ring);
      this.ring.geometry.dispose();
    }
    const e = 10 * DEG;
    const lam = Math.acos((6371 * Math.cos(e)) / (6371 + 420)) - e;
    const pts: number[] = [];
    const c = latLonToLocal(latDeg, lonDeg, 1);
    for (let i = 0; i <= 180; i++) {
      const b = (i / 180) * Math.PI * 2;
      const dir = east.clone().multiplyScalar(Math.sin(b)).add(north.clone().multiplyScalar(Math.cos(b)));
      const p = c.clone().multiplyScalar(Math.cos(lam)).add(dir.multiplyScalar(Math.sin(lam))).normalize().multiplyScalar(1.0016);
      pts.push(p.x, p.y, p.z);
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(pts), 3));
    this.ring = new LineLoop(g, relief.liftMaterial(new LineBasicMaterial({ color: 0x8fe6ff, transparent: true, opacity: 0.35, depthWrite: false })));
    this.ring.renderOrder = 13;
    this.globe.add(this.ring);
    this.globe.visible = true;
  }

  clear() {
    this.globe.visible = false;
    this.local.visible = false;
    this.setPasses([], null);
  }

  /** Draw passes. `focus` highlights one pass (by start time); others are drawn faint. */
  setPasses(passes: Pass[], focus: Pass | null) {
    for (const grp of [this.arcsGlobe, this.arcsSky]) {
      for (const c of [...grp.children]) {
        grp.remove(c);
        (c as Line).geometry.dispose();
        ((c as Line).material as LineBasicMaterial).dispose();
      }
    }
    this.arcs = [];
    // Next pass per satellite, plus the focused one.
    const shown: Pass[] = [];
    const seen = new Set<number>();
    for (const p of passes) {
      if (seen.has(p.satId)) continue;
      seen.add(p.satId);
      shown.push(p);
    }
    if (focus && !shown.includes(focus)) shown.push(focus);
    const v = new Vector3();
    for (const p of shown) {
      const strong = !focus || p === focus;
      const col = new Color(PASS_COLORS[p.satId] ?? '#ffffff');
      // Globe: the satellite's real path (Earth-fixed) across the whole pass; visible part bright.
      const gp: number[] = [];
      const gc: number[] = [];
      const sp: number[] = [];
      const sc: number[] = [];
      for (const q of p.track) {
        const inVis = q.t >= p.start.t && q.t <= p.end.t;
        const k = inVis ? (strong ? 1.0 : 0.45) : strong ? 0.22 : 0.1;
        gp.push(q.x * KM, q.z * KM, -q.y * KM);
        gc.push(col.r * k, col.g * k, col.b * k);
        if (q.el > -1) {
          azElDir(q.az, Math.max(q.el, 0), v).multiplyScalar(DOME_R * 0.97);
          sp.push(v.x, v.y, v.z);
          sc.push(col.r * k, col.g * k, col.b * k);
        }
      }
      const mk = (pts: number[], cols: number[], order: number) => {
        const g = new BufferGeometry();
        g.setAttribute('position', new BufferAttribute(new Float32Array(pts), 3));
        g.setAttribute('color', new BufferAttribute(new Float32Array(cols), 3));
        const l = new Line(g, new LineBasicMaterial({ vertexColors: true, transparent: true, blending: AdditiveBlending, depthWrite: false }));
        l.renderOrder = order;
        l.frustumCulled = false;
        return l;
      };
      this.arcsGlobe.add(mk(gp, gc, 19));
      if (sp.length > 3) this.arcsSky.add(mk(sp, sc, 9));
      this.arcs.push({
        pass: p,
        start: azElDir(p.start.az, p.start.el),
        max: azElDir(p.max.az, p.max.el),
        end: azElDir(p.end.az, p.end.el),
      });
    }
  }

  update(time: number, cameraDist: number, sunLocal: Vector3, sunAltDeg: number) {
    // The pin rides on the (exaggerated) terrain and its camera-dependent hover height.
    this.pin.position.copy(this.pinDir).multiplyScalar(relief.markerRLocal(this.pinDir, 1.0012));
    this.pinMat.uniforms.uTime.value = time;
    this.pinMat.uniforms.uScale.value = Math.min(Math.max((cameraDist - 1) * 0.045, 0.004), 0.09);
    this.groundMat.uniforms.uSunAlt.value = sunAltDeg;
    this.groundMat.uniforms.uSunDir.value.copy(sunLocal);
  }

  /** Earth-local → world requires the Earth group's matrix; local dir → world point on the dome. */
  domePointWorld(dirLocal: Vector3, earthMatrix: Matrix4, r = DOME_R * 0.97) {
    return dirLocal.clone().multiplyScalar(r).applyMatrix4(this.localToEarth).applyMatrix4(earthMatrix);
  }
}
