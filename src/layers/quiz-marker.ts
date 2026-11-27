/**
 * 3D Visual Overlay Layer for the Geography Studio:
 *  - Lesson spotlight beacon (pulsing golden ring + vertical pin on the 3D Earth)
 *  - Quiz feedback: guess pin (coral/amber/emerald), target beacon (emerald), an animated
 *    3D great-circle error arc connecting the user's guess to the true geographic location, and the
 *    outline that was actually scored (range / desert / biome / climate zone polygon, river / canal line).
 */
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  Group,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  Quaternion,
  RingGeometry,
  ShaderMaterial,
  SphereGeometry,
  Uniform,
  Vector3,
} from 'three';
import { latLonToLocal } from '../astro/astro';
import { relief } from '../globe/relief';
import type { GeoLabelItem } from './geo/graticule';
import type { FrameCtx, Layer } from './types';

const ARC_VERT = /* glsl */ `
  attribute float aU;
  attribute float aCross;
  varying float vU;
  varying float vCross;
  void main() {
    vU = aU;
    vCross = aCross;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const ARC_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uGrow;
  uniform vec3 uColorA;
  uniform vec3 uColorB;
  varying float vU;
  varying float vCross;
  void main() {
    if (vU > uGrow) discard;
    float c = abs(vCross);
    float core = exp(-c * c * 10.0);
    float halo = exp(-c * c * 1.6) * 0.48;
    vec3 col = mix(uColorA, uColorB, smoothstep(0.0, 1.0, vU));
    float flow = pow(0.5 + 0.5 * sin((vU * 12.0 - uTime * 1.8) * 6.2831), 8.0);
    float a = (core * (0.8 + 0.2 * flow) + halo) * 0.95;
    gl_FragColor = vec4(col * (1.15 + 0.8 * flow * core), a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export interface StudioPin {
  lat: number;
  lon: number;
  label?: string;
  color: string;
}

const _a = new Vector3();
const _b = new Vector3();
const _p = new Vector3();
const _n = new Vector3();
const _t = new Vector3();
const _s = new Vector3();
const _ortho = new Vector3();
const _zAxis = new Vector3(0, 0, 1);
const _qTmp = new Quaternion();

function makeBeacon(hexColor: number) {
  const g = new Group();
  const dot = new Mesh(
    new SphereGeometry(0.006, 16, 12),
    new MeshBasicMaterial({ color: hexColor, depthTest: true }),
  );
  const ringMat = new MeshBasicMaterial({
    color: hexColor,
    transparent: true,
    opacity: 0.9,
    side: DoubleSide,
    blending: AdditiveBlending,
    depthWrite: false,
  });
  const ring = new Mesh(new RingGeometry(0.01, 0.0155, 32), ringMat);
  const ring2Mat = new MeshBasicMaterial({
    color: hexColor,
    transparent: true,
    opacity: 0.6,
    side: DoubleSide,
    blending: AdditiveBlending,
    depthWrite: false,
  });
  const ring2 = new Mesh(new RingGeometry(0.008, 0.0115, 32), ring2Mat);
  dot.renderOrder = 16;
  ring.renderOrder = 16;
  ring2.renderOrder = 16;
  g.add(dot, ring, ring2);
  g.visible = false;
  return { group: g, dot, ring, ringMat, ring2, ring2Mat };
}

export class StudioOverlayLayer implements Layer {
  id = 'studio-overlay';
  visible = true;
  group = new Group();

  private spotlightPin: StudioPin | null = null;
  private guessPin: StudioPin | null = null;
  private targetPin: StudioPin | null = null;
  private arcLabelText: string | null = null;
  private arcMid: { lat: number; lon: number; h: number } | null = null;

  private spotBeacon = makeBeacon(0xf2b45a);
  private guessBeacon = makeBeacon(0xff7a59);
  private targetBeacon = makeBeacon(0x6ff0a8);

  private arcMat: ShaderMaterial;
  private arcMesh: Mesh | null = null;
  private outlineSrc: { lines: [number, number][][]; closed: boolean } | null = null;
  private outlineMat = new LineBasicMaterial({ color: 0x6ff0a8, transparent: true, opacity: 0.95, depthWrite: false });
  private outlineMesh: LineSegments | null = null;
  private grow = 0;

  constructor() {
    this.arcMat = new ShaderMaterial({
      vertexShader: ARC_VERT,
      fragmentShader: ARC_FRAG,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      uniforms: {
        uTime: new Uniform(0),
        uGrow: new Uniform(0),
        uColorA: new Uniform(new Color('#ff7a59')),
        uColorB: new Uniform(new Color('#6ff0a8')),
      },
    });
    this.group.add(this.spotBeacon.group, this.guessBeacon.group, this.targetBeacon.group);
  }

  setVisible(v: boolean) {
    this.visible = v;
    this.group.visible = v;
  }

  setSpotlight(pin: StudioPin | null) {
    this.spotlightPin = pin;
    this.spotBeacon.group.visible = !!pin;
    if (pin) {
      const col = new Color(pin.color);
      (this.spotBeacon.dot.material as MeshBasicMaterial).color.copy(col);
      this.spotBeacon.ringMat.color.copy(col);
      this.spotBeacon.ring2Mat.color.copy(col);
    }
  }

  setQuizResult(opts: {
    guess: StudioPin | null;
    target: StudioPin | null;
    /** Optional exact measured anchor point on border/river for the arc end (defaults to target). */
    arcEnd?: { lat: number; lon: number } | null;
    arcLabel?: string | null;
    guessColor?: string;
  }) {
    this.disposeArc();
    this.guessPin = opts.guess;
    this.targetPin = opts.target;
    this.arcEndPin = opts.arcEnd ?? opts.target;
    this.arcLabelText = opts.arcLabel ?? null;
    this.arcMid = null;

    this.guessBeacon.group.visible = !!opts.guess;
    if (opts.guess) {
      const c = new Color(opts.guessColor || opts.guess.color);
      (this.guessBeacon.dot.material as MeshBasicMaterial).color.copy(c);
      this.guessBeacon.ringMat.color.copy(c);
      this.guessBeacon.ring2Mat.color.copy(c);
      this.arcMat.uniforms.uColorA.value.copy(c);
    }

    this.targetBeacon.group.visible = !!opts.target;
    if (opts.target) {
      const c = new Color(opts.target.color);
      (this.targetBeacon.dot.material as MeshBasicMaterial).color.copy(c);
      this.targetBeacon.ringMat.color.copy(c);
      this.targetBeacon.ring2Mat.color.copy(c);
      this.arcMat.uniforms.uColorB.value.copy(c);
    }

    if (opts.guess && this.arcEndPin) {
      this.buildArc(opts.guess, this.arcEndPin, true);
    }
  }

  private arcEndPin: { lat: number; lon: number } | null = null;

  /**
   * Draw the scored target geometry on the globe ([lon, lat] lines; closed = rings). Long edges are split into
   * ≤ 0.5° great-circle steps so outlines hug the sphere.
   */
  setQuizOutline(lines: [number, number][][] | null, closed = true, color = '#6ff0a8') {
    this.disposeOutline();
    this.outlineSrc = lines && lines.length ? { lines, closed } : null;
    this.outlineMat.color.set(color);
    this.buildOutline();
  }

  private buildOutline() {
    const src = this.outlineSrc;
    if (!src) return;
    const pos: number[] = [];
    const push = (lon: number, lat: number) => {
      latLonToLocal(lat, lon, relief.markerR(lat, lon, 1.0035), _p);
      pos.push(_p.x, _p.y, _p.z);
    };
    for (const line of src.lines) {
      const n = line.length;
      const edges = src.closed ? n : n - 1;
      for (let i = 0; i < edges; i++) {
        const [lon0, lat0] = line[i];
        const [lon1, lat1] = line[(i + 1) % n];
        latLonToLocal(lat0, lon0, 1, _a);
        latLonToLocal(lat1, lon1, 1, _b);
        const ang = Math.acos(Math.max(-1, Math.min(1, _a.dot(_b))));
        const steps = Math.max(1, Math.ceil(ang / ((0.5 * Math.PI) / 180)));
        const sinA = Math.sin(ang);
        let pLon = lon0;
        let pLat = lat0;
        for (let k = 1; k <= steps; k++) {
          const u = k / steps;
          let lat: number;
          let lon: number;
          if (sinA < 1e-9) {
            lat = lat1;
            lon = lon1;
          } else {
            _s.copy(_a).multiplyScalar(Math.sin((1 - u) * ang) / sinA).addScaledVector(_b, Math.sin(u * ang) / sinA).normalize();
            lat = (Math.asin(Math.max(-1, Math.min(1, _s.y))) * 180) / Math.PI;
            lon = (Math.atan2(-_s.z, _s.x) * 180) / Math.PI;
          }
          push(pLon, pLat);
          push(lon, lat);
          pLon = lon;
          pLat = lat;
        }
      }
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    this.outlineMesh = new LineSegments(g, this.outlineMat);
    this.outlineMesh.frustumCulled = false;
    this.outlineMesh.renderOrder = 14;
    this.group.add(this.outlineMesh);
  }

  private disposeOutline() {
    if (this.outlineMesh) {
      this.group.remove(this.outlineMesh);
      this.outlineMesh.geometry.dispose();
      this.outlineMesh = null;
    }
  }

  clearAll() {
    this.outlineSrc = null;
    this.disposeOutline();
    this.spotlightPin = null;
    this.guessPin = null;
    this.targetPin = null;
    this.arcEndPin = null;
    this.arcLabelText = null;
    this.arcMid = null;
    this.spotBeacon.group.visible = false;
    this.guessBeacon.group.visible = false;
    this.targetBeacon.group.visible = false;
    this.disposeArc();
  }

  rebuild() {
    if (this.outlineSrc) {
      this.disposeOutline();
      this.buildOutline();
    }
    if (this.guessPin && this.arcEndPin) {
      this.disposeArc();
      this.buildArc(this.guessPin, this.arcEndPin, false);
    }
  }

  dispose() {
    this.clearAll();
    this.arcMat.dispose();
    this.outlineMat.dispose();
    for (const b of [this.spotBeacon, this.guessBeacon, this.targetBeacon]) {
      b.dot.geometry.dispose();
      (b.dot.material as MeshBasicMaterial).dispose();
      b.ring.geometry.dispose();
      b.ringMat.dispose();
      b.ring2.geometry.dispose();
      b.ring2Mat.dispose();
    }
  }

  private buildArc(a: { lat: number; lon: number }, b: { lat: number; lon: number }, resetGrow = true) {
    latLonToLocal(a.lat, a.lon, 1, _a);
    latLonToLocal(b.lat, b.lon, 1, _b);
    const dotAB = Math.max(-1, Math.min(1, _a.dot(_b)));
    const ang = Math.acos(dotAB);
    if (ang < 0.002) return; // virtually same spot

    const ra = relief.markerR(a.lat, a.lon, 1.004);
    const rb = relief.markerR(b.lat, b.lon, 1.004);
    const H = 0.015 + 0.16 * (ang / Math.PI);
    const n = Math.max(24, Math.ceil(ang / 0.012));
    const width = 0.0024 + 0.0038 * (ang / Math.PI);
    const pos: number[] = [];
    const us: number[] = [];
    const cross: number[] = [];
    const idx: number[] = [];
    const sinA = Math.sin(ang);
    // Stable orthogonal axis for near-antipodal points (ang ≈ π)
    const antipodal = sinA < 1e-4 && dotAB < 0;
    if (antipodal) {
      const ref = Math.abs(_a.y) < 0.9 ? new Vector3(0, 1, 0) : new Vector3(1, 0, 0);
      _ortho.crossVectors(_a, ref).normalize();
    }

    const pointAt = (u: number, out: Vector3) => {
      if (antipodal) {
        _qTmp.setFromAxisAngle(_ortho, u * Math.PI);
        out.copy(_a).applyQuaternion(_qTmp);
      } else if (sinA < 1e-4) {
        out.copy(_a);
      } else {
        out.copy(_a).multiplyScalar(Math.sin((1 - u) * ang) / sinA).addScaledVector(_b, Math.sin(u * ang) / sinA);
      }
      out.normalize();
      return out.multiplyScalar(ra + (rb - ra) * u + H * Math.sin(Math.PI * u));
    };

    const prev = new Vector3();
    const next = new Vector3();
    for (let i = 0; i <= n; i++) {
      const u = i / n;
      pointAt(u, _p);
      pointAt(Math.max(0, u - 1 / n), prev);
      pointAt(Math.min(1, u + 1 / n), next);
      _t.copy(next).sub(prev).normalize();
      _s.copy(_p).normalize().cross(_t).normalize();
      for (const sg of [-1, 1]) {
        pos.push(_p.x + _s.x * width * sg, _p.y + _s.y * width * sg, _p.z + _s.z * width * sg);
        us.push(u);
        cross.push(sg);
      }
      if (i < n) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }

    const midVec = pointAt(0.5, new Vector3());
    const midR = midVec.length();
    const midNorm = midVec.clone().normalize();
    this.arcMid = {
      lat: (Math.asin(Math.max(-1, Math.min(1, midNorm.y))) * 180) / Math.PI,
      lon: (Math.atan2(-midNorm.z, midNorm.x) * 180) / Math.PI,
      h: midR + 0.01,
    };

    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    g.setAttribute('aU', new BufferAttribute(new Float32Array(us), 1));
    g.setAttribute('aCross', new BufferAttribute(new Float32Array(cross), 1));
    g.setIndex(idx);
    this.arcMesh = new Mesh(g, this.arcMat);
    this.arcMesh.frustumCulled = false;
    this.arcMesh.renderOrder = 15;
    this.group.add(this.arcMesh);
    if (resetGrow) this.grow = 0;
  }

  private disposeArc() {
    if (this.arcMesh) {
      this.group.remove(this.arcMesh);
      this.arcMesh.geometry.dispose();
      this.arcMesh = null;
    }
  }

  private placeBeacon(b: ReturnType<typeof makeBeacon>, pin: StudioPin | null, ctx: FrameCtx, phaseShift: number) {
    if (!pin || !b.group.visible) return;
    const r = relief.markerR(pin.lat, pin.lon, 1.005);
    latLonToLocal(pin.lat, pin.lon, r, _p);
    b.group.position.copy(_p);
    // Align ring +Z axis with the Earth-local outward surface normal so rings stay tangent as Earth rotates
    _n.copy(_p).normalize();
    b.group.quaternion.setFromUnitVectors(_zAxis, _n);
    const alt = Math.max(0.06, ctx.camera.position.length() - 1);
    const sc = Math.min(2.6, Math.max(0.45, alt * 0.62));
    b.dot.scale.setScalar(sc);
    const p1 = (ctx.t * 0.72 + phaseShift) % 1;
    b.ring.scale.setScalar(sc * (0.9 + p1 * 2.4));
    b.ringMat.opacity = (1 - p1) * 0.85;
    const p2 = (ctx.t * 0.72 + phaseShift + 0.5) % 1;
    b.ring2.scale.setScalar(sc * (0.85 + p2 * 2.0));
    b.ring2Mat.opacity = (1 - p2) * 0.55;
  }

  update(ctx: FrameCtx) {
    if (!this.visible) return;
    this.placeBeacon(this.spotBeacon, this.spotlightPin, ctx, 0);
    this.placeBeacon(this.guessBeacon, this.guessPin, ctx, 0.15);
    this.placeBeacon(this.targetBeacon, this.targetPin, ctx, 0.45);
    if (this.arcMesh) {
      this.grow = Math.min(1, this.grow + ctx.dt * 1.4);
      this.arcMat.uniforms.uGrow.value = 1 - Math.pow(1 - this.grow, 3);
      this.arcMat.uniforms.uTime.value = ctx.t;
    }
  }

  getLabels(ctx: FrameCtx): GeoLabelItem[] {
    if (!this.visible || ctx.camera.position.length() > 14) return [];
    const out: GeoLabelItem[] = [];
    const pushPin = (key: string, pin: StudioPin | null, cls: string) => {
      if (!pin || !pin.label) return;
      const r = relief.markerR(pin.lat, pin.lon, 1.012);
      const w = latLonToLocal(pin.lat, pin.lon, r).applyMatrix4(ctx.earthMatrix);
      out.push({ key, cls, world: w, text: pin.label, color: pin.color });
    };
    pushPin('st-spot', this.spotlightPin, '.geo-pin.studio-pin');
    pushPin('st-guess', this.guessPin, '.geo-pin.quiz-guess-pin');
    pushPin('st-target', this.targetPin, '.geo-pin.quiz-target-pin');
    if (this.arcMid && this.arcLabelText) {
      const w = latLonToLocal(this.arcMid.lat, this.arcMid.lon, this.arcMid.h).applyMatrix4(ctx.earthMatrix);
      out.push({ key: 'st-arc', cls: '.geo-spec.quiz-arc-lbl', world: w, text: this.arcLabelText, color: '#ffe5a3' });
    }
    return out;
  }
}
