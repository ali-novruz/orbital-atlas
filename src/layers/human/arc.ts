/**
 * Compare arc: the great circle between two places, lifted into a luminous bridge whose height grows with distance,
 * with light flowing A → B and beacons at both ends (A cyan, B amber — the same accents as the outlines).
 */
import { BufferAttribute, BufferGeometry, DoubleSide, Group, Mesh, Points, ShaderMaterial, Uniform, Vector3 } from 'three';
import { latLonToLocal } from '../../astro/astro';
import { relief } from '../../globe/relief';
import type { FrameCtx } from '../types';

const VERT = /* glsl */ `
  attribute float aU;
  attribute float aCross;
  varying float vU;
  varying float vCross;
  varying vec3 vWorldPos;
  void main() {
    vU = aU;
    vCross = aCross;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;
const FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uGrow;
  varying float vU;
  varying float vCross;
  varying vec3 vWorldPos;
  void main() {
    if (vU > uGrow) discard;
    float c = abs(vCross);
    float core = exp(-c * c * 9.0);
    float halo = exp(-c * c * 1.4) * 0.5;
    vec3 ca = vec3(0.42, 0.95, 1.0);
    vec3 cb = vec3(1.0, 0.72, 0.32);
    vec3 col = mix(ca, cb, smoothstep(0.0, 1.0, vU));
    float flow = pow(0.5 + 0.5 * sin((vU * 14.0 - uTime * 1.4) * 6.2831), 10.0);
    // Earth occludes the far half of a long arc only through the depth buffer; keep it a touch transparent.
    float a = (core * (0.75 + 0.25 * flow) + halo) * 0.95;
    gl_FragColor = vec4(col * (1.1 + 0.9 * flow * core), a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;
const PT_VERT = /* glsl */ `
  uniform float uPx;
  attribute vec3 aColor;
  varying vec3 vColor;
  void main() {
    vColor = aColor;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    gl_PointSize = 30.0 * uPx;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;
const PT_FRAG = /* glsl */ `
  uniform float uTime;
  varying vec3 vColor;
  void main() {
    float r = length(gl_PointCoord - 0.5) * 2.0;
    float k = fract(uTime * 0.6);
    float ring = (1.0 - smoothstep(0.0, 0.08, abs(r - k))) * (1.0 - k);
    float dot_ = 1.0 - smoothstep(0.18, 0.26, r);
    float a = max(dot_, ring * 0.9);
    if (a < 0.01) discard;
    gl_FragColor = vec4(vColor * 1.4, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const _a = new Vector3();
const _b = new Vector3();
const _p = new Vector3();
const _t = new Vector3();
const _s = new Vector3();

export class CompareArc {
  group = new Group();
  private mat: ShaderMaterial;
  private ptMat: ShaderMaterial;
  private mesh: Mesh | null = null;
  private pts: Points | null = null;
  private grow = 0;
  private ends: { lat: number; lon: number }[] = [];

  constructor(pixelRatio: number) {
    this.group.visible = false;
    this.mat = new ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      uniforms: { uTime: new Uniform(0), uGrow: new Uniform(0) },
    });
    this.ptMat = new ShaderMaterial({
      vertexShader: PT_VERT,
      fragmentShader: PT_FRAG,
      transparent: true,
      depthWrite: false,
      uniforms: { uTime: new Uniform(0), uPx: new Uniform(pixelRatio) },
    });
  }

  /** Show the arc between two lat/lons (null clears it). */
  set(a: { lat: number; lon: number } | null, b: { lat: number; lon: number } | null) {
    this.clear();
    if (!a || !b) return;
    this.ends = [a, b];
    this.rebuild();
    this.grow = 0;
    this.group.visible = true;
  }

  /**
   * Points along the drawn bridge (Earth-local frame, incl. its lift and the two beacons), for camera framing.
   * Same curve as rebuild(); empty when no arc is set.
   */
  framePoints(n = 32): Vector3[] {
    if (this.ends.length !== 2) return [];
    const [a, b] = this.ends;
    const pa = latLonToLocal(a.lat, a.lon, 1, new Vector3());
    const pb = latLonToLocal(b.lat, b.lon, 1, new Vector3());
    const ang = Math.acos(Math.max(-1, Math.min(1, pa.dot(pb))));
    const ra = relief.markerR(a.lat, a.lon, 1.002);
    const rb = relief.markerR(b.lat, b.lon, 1.002);
    const H = 0.012 + 0.16 * (ang / Math.PI);
    const sinA = Math.sin(ang);
    const out: Vector3[] = [];
    for (let i = 0; i <= n; i++) {
      const u = i / n;
      const p = sinA < 1e-6 ? pa.clone() : pa.clone().multiplyScalar(Math.sin((1 - u) * ang) / sinA).addScaledVector(pb, Math.sin(u * ang) / sinA);
      out.push(p.normalize().multiplyScalar(ra + (rb - ra) * u + H * Math.sin(Math.PI * u)));
    }
    return out;
  }

  /** Re-lift onto the current relief exaggeration. */
  rebuild() {
    if (this.ends.length !== 2) return;
    this.disposeMeshes();
    const [a, b] = this.ends;
    latLonToLocal(a.lat, a.lon, 1, _a);
    latLonToLocal(b.lat, b.lon, 1, _b);
    const ang = Math.acos(Math.max(-1, Math.min(1, _a.dot(_b))));
    const ra = relief.markerR(a.lat, a.lon, 1.002);
    const rb = relief.markerR(b.lat, b.lon, 1.002);
    const H = 0.012 + 0.16 * (ang / Math.PI);
    const n = Math.max(24, Math.ceil(ang / 0.01));
    const width = 0.0022 + 0.004 * (ang / Math.PI);
    const pos: number[] = [];
    const us: number[] = [];
    const cross: number[] = [];
    const idx: number[] = [];
    const sinA = Math.sin(ang);
    const pointAt = (u: number, out: Vector3) => {
      if (sinA < 1e-6) out.copy(_a);
      else out.copy(_a).multiplyScalar(Math.sin((1 - u) * ang) / sinA).addScaledVector(_b, Math.sin(u * ang) / sinA);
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
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    g.setAttribute('aU', new BufferAttribute(new Float32Array(us), 1));
    g.setAttribute('aCross', new BufferAttribute(new Float32Array(cross), 1));
    g.setIndex(idx);
    this.mesh = new Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 14;
    const pg = new BufferGeometry();
    const e0 = _a.clone().multiplyScalar(ra);
    const e1 = _b.clone().multiplyScalar(rb);
    pg.setAttribute('position', new BufferAttribute(new Float32Array([e0.x, e0.y, e0.z, e1.x, e1.y, e1.z]), 3));
    pg.setAttribute('aColor', new BufferAttribute(new Float32Array([0.13, 0.88, 1, 1, 0.47, 0.08]), 3));
    this.pts = new Points(pg, this.ptMat);
    this.pts.frustumCulled = false;
    this.pts.renderOrder = 15;
    this.group.add(this.mesh, this.pts);
  }

  private disposeMeshes() {
    for (const m of [this.mesh, this.pts]) {
      if (m) {
        this.group.remove(m);
        m.geometry.dispose();
      }
    }
    this.mesh = null;
    this.pts = null;
  }

  clear() {
    this.disposeMeshes();
    this.ends = [];
    this.group.visible = false;
  }

  get active() {
    return this.ends.length === 2;
  }

  update(ctx: FrameCtx) {
    if (!this.group.visible) return;
    this.grow = Math.min(1, this.grow + ctx.dt * 0.8);
    this.mat.uniforms.uGrow.value = 1 - Math.pow(1 - this.grow, 3);
    this.mat.uniforms.uTime.value = ctx.t;
    this.ptMat.uniforms.uTime.value = ctx.t;
  }
}
