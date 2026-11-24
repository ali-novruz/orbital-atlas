/**
 * USGS earthquakes (M2.5+, last 7 days).
 * Surface discs + ripples (instanced quads in the tangent plane) and light pillars for M4.5+.
 * Visibility follows simulated time: scrub back and quakes that "haven't happened yet" disappear.
 */
import {
  AdditiveBlending,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  Uniform,
  Vector3,
} from 'three';
import { latLonToLocal } from '../astro/astro';
import type { Quake } from '../data/feeds';
import { AGE_COLOR, TANGENT_FRAME } from './glsl';
import { toScreen, type FrameCtx, type Layer, type Pick } from './types';
import { RELIEF_GLSL, relief } from '../globe/relief';

const R_DISC = 1.0072; // just above the cloud deck (plus the terrain lift) so markers stay readable
const EPOCH0 = Date.UTC(2026, 0, 1); // float precision anchor for times (hours)

export function quakeSize(mag: number) {
  return 0.0045 + 0.0042 * Math.pow(Math.max(mag - 2.5, 0), 1.35);
}

const DISC_VERT = /* glsl */ `
  ${TANGENT_FRAME}
  ${RELIEF_GLSL}
  attribute vec3 aCenter;
  attribute float aMag;
  attribute float aTime;
  attribute float aSeed;
  uniform float uNow;
  uniform float uSel;
  uniform float uSize;
  varying vec2 vUv;
  varying float vAge;
  varying float vMag;
  varying float vSeed;
  varying float vSel;
  float qsize(float m) { return 0.0045 + 0.0042 * pow(max(m - 2.5, 0.0), 1.35); }
  void main() {
    vAge = uNow - aTime;
    vMag = aMag;
    vSeed = aSeed;
    vSel = float(abs(float(gl_InstanceID) - uSel) < 0.5);
    vUv = position.xy;
    vec3 e, n;
    tangentFrame(aCenter, e, n);
    float s = qsize(aMag) * uSize * (vAge < 24.0 ? 2.4 : 1.4) * (1.0 + vSel * 0.6);
    vec3 p = aCenter * markerR(aCenter, ${R_DISC.toFixed(5)}) + (e * position.x + n * position.y) * s;
    if (vAge < 0.0) p = vec3(0.0); // future relative to sim time: collapse
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;
const DISC_FRAG = /* glsl */ `
  ${AGE_COLOR}
  uniform float uTime;
  varying vec2 vUv;
  varying float vAge;
  varying float vMag;
  varying float vSeed;
  varying float vSel;
  void main() {
    if (vAge < 0.0) discard;
    float recent = vAge < 24.0 ? 1.0 : 0.0;
    float r = length(vUv) * (recent > 0.5 ? 2.4 : 1.4); // r = 1 at the disc edge
    vec3 col = ageColor(vAge);
    float fade = mix(1.0, 0.45, smoothstep(24.0, 168.0, vAge));
    float core = exp(-r * r * 6.0) * 0.9 + smoothstep(1.05, 0.9, r) * 0.14;
    float rim = smoothstep(0.1, 0.0, abs(r - 0.95)) * 0.5;
    float ripple = 0.0;
    if (recent > 0.5) {
      float speed = vAge < 1.0 ? 0.55 : 0.28;
      for (int i = 0; i < 2; i++) {
        float ph = fract(uTime * speed + vSeed + float(i) * 0.5);
        float rr = 1.0 + ph * 2.0;
        ripple += smoothstep(0.07, 0.0, abs(r - rr)) * (1.0 - ph) * (vAge < 1.0 ? 1.0 : 0.45);
      }
    }
    float sel = vSel * smoothstep(0.08, 0.0, abs(r - 1.7 - 0.12 * sin(uTime * 4.0)));
    float a = (core + rim) * fade + ripple + sel * 1.5;
    if (a < 0.003) discard;
    vec3 outc = col * a * (0.8 + smoothstep(5.0, 7.5, vMag) * 1.0);
    gl_FragColor = vec4(outc, 1.0);
  }
`;

const BEAM_VERT = /* glsl */ `
  ${RELIEF_GLSL}
  attribute vec3 aCenter;
  attribute float aMag;
  attribute float aTime;
  uniform float uNow;
  varying float vH;
  varying float vAge;
  varying float vX;
  void main() {
    vAge = uNow - aTime;
    vH = position.y;
    vX = position.x;
    // Pillar and its width shrink with the marker hover height when the camera is low over the ground.
    float h = 0.012 * pow(max(aMag - 4.0, 0.2), 1.6) * uMarkerK;
    vec3 base = aCenter * markerR(aCenter, ${R_DISC.toFixed(5)});
    vec3 wp = (modelMatrix * vec4(base, 1.0)).xyz;
    vec3 up = normalize(mat3(modelMatrix) * aCenter);
    vec3 view = normalize(cameraPosition - wp);
    vec3 side = normalize(cross(up, view));
    float w = (0.0011 + 0.0004 * aMag) * max(uMarkerK, 0.15);
    vec3 p = wp + up * (position.y * h) + side * (position.x * w);
    if (vAge < 0.0 || aMag < 4.5) p = vec3(0.0);
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
  }
`;
const BEAM_FRAG = /* glsl */ `
  ${AGE_COLOR}
  varying float vH;
  varying float vAge;
  varying float vX;
  void main() {
    if (vAge < 0.0) discard;
    float a = pow(1.0 - vH, 2.2) * (1.0 - abs(vX)) * mix(1.0, 0.35, smoothstep(24.0, 168.0, vAge));
    gl_FragColor = vec4(ageColor(vAge) * a * 1.4, 1.0);
  }
`;

export class QuakeLayer implements Layer {
  id = 'quakes';
  visible = true;
  group = new Group();
  quakes: Quake[] = [];
  private discs: Mesh | null = null;
  private beams: Mesh | null = null;
  private discMat: ShaderMaterial;
  private beamMat: ShaderMaterial;
  private local: Vector3[] = [];
  private tmp = new Vector3();

  constructor() {
    this.discMat = new ShaderMaterial({
      vertexShader: DISC_VERT,
      fragmentShader: DISC_FRAG,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: { ...relief.uniforms, uNow: new Uniform(0), uTime: new Uniform(0), uSel: new Uniform(-1), uSize: new Uniform(1) },
    });
    this.beamMat = new ShaderMaterial({
      vertexShader: BEAM_VERT,
      fragmentShader: BEAM_FRAG,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: { ...relief.uniforms, uNow: new Uniform(0) },
    });
  }

  setData(list: Quake[]) {
    // Oldest first so the newest draw on top.
    this.quakes = [...list].sort((a, b) => a.time - b.time);
    const n = this.quakes.length;
    const center = new Float32Array(n * 3);
    const mag = new Float32Array(n);
    const time = new Float32Array(n);
    const seed = new Float32Array(n);
    this.local = this.quakes.map((q, i) => {
      const v = latLonToLocal(q.lat, q.lon, 1);
      v.toArray(center, i * 3);
      mag[i] = q.mag;
      time[i] = (q.time - EPOCH0) / 3.6e6;
      seed[i] = (Math.sin(i * 12.9898) * 43758.5453) % 1;
      return v;
    });
    const build = (geo: PlaneGeometry) => {
      const g = new InstancedBufferGeometry();
      g.index = geo.index;
      g.setAttribute('position', geo.getAttribute('position'));
      g.setAttribute('aCenter', new InstancedBufferAttribute(center, 3));
      g.setAttribute('aMag', new InstancedBufferAttribute(mag, 1));
      g.setAttribute('aTime', new InstancedBufferAttribute(time, 1));
      g.setAttribute('aSeed', new InstancedBufferAttribute(seed, 1));
      g.instanceCount = n;
      return g;
    };
    if (this.discs) {
      this.group.remove(this.discs, this.beams!);
      this.discs.geometry.dispose();
      this.beams!.geometry.dispose();
    }
    this.discs = new Mesh(build(new PlaneGeometry(2, 2)), this.discMat);
    const beamGeo = new PlaneGeometry(2, 1, 1, 8);
    beamGeo.translate(0, 0.5, 0);
    this.beams = new Mesh(build(beamGeo), this.beamMat);
    for (const m of [this.discs, this.beams]) {
      m.frustumCulled = false;
      m.renderOrder = 10;
      this.group.add(m);
    }
  }

  setVisible(v: boolean) {
    this.visible = v;
    this.group.visible = v;
  }

  select(id: string | null) {
    this.discMat.uniforms.uSel.value = id ? this.quakes.findIndex((q) => q.id === id) : -1;
  }

  update(ctx: FrameCtx) {
    const nowH = (ctx.now - EPOCH0) / 3.6e6;
    this.discMat.uniforms.uNow.value = nowH;
    this.discMat.uniforms.uTime.value = ctx.t;
    this.beamMat.uniforms.uNow.value = nowH;
    // Keep markers a readable size when zoomed far out.
    const dist = ctx.camera.position.length();
    this.discMat.uniforms.uSize.value = Math.min(Math.max(dist / 3.2, 0.45), 2.2);
  }

  worldOf(i: number, out = new Vector3()) {
    return out.copy(this.local[i]).multiplyScalar(relief.markerRLocal(this.local[i], R_DISC));
  }

  pick(x: number, y: number, ctx: FrameCtx, maxPx: number) {
    if (!this.visible) return null;
    let best: { pick: Pick; px: number } | null = null;
    for (let i = this.quakes.length - 1; i >= 0; i--) {
      const q = this.quakes[i];
      if (q.time > ctx.now) continue;
      const w = this.worldOf(i, this.tmp).applyMatrix4(ctx.earthMatrix);
      const s = toScreen(w, ctx);
      if (!s) continue;
      const d = Math.hypot(s.x - x, s.y - y) - Math.min(q.mag * 1.5, 10);
      if (d < maxPx && (!best || d < best.px)) {
        const idx = i;
        best = {
          px: d,
          pick: {
            kind: 'quake',
            id: q.id,
            data: q,
            world: () => this.worldOf(idx).applyMatrix4(ctx.earthMatrix),
          },
        };
      }
    }
    return best;
  }
}
