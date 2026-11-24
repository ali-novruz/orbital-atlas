/** Upcoming launches (The Space Devs LL2): one beacon per pad, pulsing faster as T-0 approaches. */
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
import type { Launch } from '../data/feeds';
import { TANGENT_FRAME } from './glsl';
import { toScreen, type FrameCtx, type Layer, type Pick } from './types';
import { RELIEF_GLSL, relief } from '../globe/relief';

const R_PAD = 1.0079;

const VERT = /* glsl */ `
  ${TANGENT_FRAME}
  ${RELIEF_GLSL}
  attribute vec3 aCenter;
  attribute float aHours; // hours until the pad's next launch (at data load)
  uniform float uScale;
  uniform float uSel;
  varying vec2 vUv;
  varying float vHours;
  varying float vSel;
  void main() {
    vUv = position.xy;
    vHours = aHours;
    vSel = float(abs(float(gl_InstanceID) - uSel) < 0.5);
    vec3 e, n;
    tangentFrame(aCenter, e, n);
    float s = 0.012 * uScale * (1.0 + vSel * 0.5);
    vec3 p = aCenter * markerR(aCenter, ${R_PAD}) + (e * position.x + n * position.y) * s;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;
const FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uElapsedH;
  uniform float uGlow;
  varying vec2 vUv;
  varying float vHours;
  varying float vSel;
  void main() {
    vec2 p = vUv;
    float r = length(p);
    float h = vHours - uElapsedH;
    // Chevron pointing "up" (north) – a launch glyph.
    vec2 q = vec2(abs(p.x), p.y);
    float chev = abs(q.y - (0.25 - q.x * 0.9)) ;
    float glyph = smoothstep(0.09, 0.0, chev) * step(q.x, 0.45) + exp(-r * r * 30.0) * 1.2;
    float soon = 1.0 - smoothstep(0.0, 48.0, h);
    float speed = mix(0.25, 1.2, soon);
    float ph = fract(uTime * speed);
    float pulse = smoothstep(0.06, 0.0, abs(r - ph)) * (1.0 - ph) * (0.4 + soon);
    float sel = vSel * smoothstep(0.05, 0.0, abs(r - 0.95)) * 1.5;
    vec3 col = vec3(1.0, 0.78, 0.35);
    float a = glyph * (0.7 + 0.6 * soon) + pulse + sel;
    if (a < 0.003) discard;
    gl_FragColor = vec4(col * a * uGlow, 1.0);
  }
`;

export interface PadGroup {
  key: string;
  lat: number;
  lon: number;
  launches: Launch[];
}

export class LaunchLayer implements Layer {
  id = 'launches';
  visible = true;
  group = new Group();
  pads: PadGroup[] = [];
  private mesh: Mesh | null = null;
  private mat: ShaderMaterial;
  private loadedAt = 0;
  private tmp = new Vector3();

  constructor() {
    this.mat = new ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: { ...relief.uniforms, uTime: new Uniform(0), uScale: new Uniform(1), uSel: new Uniform(-1), uElapsedH: new Uniform(0), uGlow: new Uniform(1) },
    });
  }

  setData(list: Launch[], now: number) {
    const map = new Map<string, PadGroup>();
    for (const l of list) {
      if (l.lat == null || l.lon == null) continue;
      if (Date.parse(l.net) < now - 3 * 3600_000) continue; // launched / slipped long ago
      const key = `${l.lat.toFixed(3)},${l.lon.toFixed(3)}`;
      if (!map.has(key)) map.set(key, { key, lat: l.lat, lon: l.lon, launches: [] });
      map.get(key)!.launches.push(l);
    }
    this.pads = [...map.values()];
    this.loadedAt = now;
    const n = this.pads.length;
    const center = new Float32Array(n * 3);
    const hours = new Float32Array(n);
    this.pads.forEach((p, i) => {
      latLonToLocal(p.lat, p.lon, 1).toArray(center, i * 3);
      hours[i] = (Date.parse(p.launches[0].net) - now) / 3600_000;
    });
    const plane = new PlaneGeometry(2, 2);
    const g = new InstancedBufferGeometry();
    g.index = plane.index;
    g.setAttribute('position', plane.getAttribute('position'));
    g.setAttribute('aCenter', new InstancedBufferAttribute(center, 3));
    g.setAttribute('aHours', new InstancedBufferAttribute(hours, 1));
    g.instanceCount = n;
    if (this.mesh) {
      this.group.remove(this.mesh);
      this.mesh.geometry.dispose();
    }
    this.mesh = new Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 12;
    this.group.add(this.mesh);
  }

  setVisible(v: boolean) {
    this.visible = v;
    this.group.visible = v;
  }

  select(key: string | null) {
    this.mat.uniforms.uSel.value = key ? this.pads.findIndex((p) => p.key === key) : -1;
  }

  update(ctx: FrameCtx) {
    this.mat.uniforms.uTime.value = ctx.t;
    this.mat.uniforms.uElapsedH.value = (ctx.now - this.loadedAt) / 3600_000;
    const dist = ctx.camera.position.length();
    this.mat.uniforms.uScale.value = Math.min(Math.max(dist / 3.2, 0.25), 2.2);
    // Soften the additive pad beacon when zoomed right into the 3D rocket on the pad.
    const alt = dist - 1;
    this.mat.uniforms.uGlow.value = Math.min(1, Math.max(0.28, (alt - 0.03) / 0.18));
  }

  pick(x: number, y: number, ctx: FrameCtx, maxPx: number) {
    if (!this.visible) return null;
    let best: { pick: Pick; px: number } | null = null;
    this.pads.forEach((p) => {
      const local = latLonToLocal(p.lat, p.lon, 1);
      const w = this.tmp.copy(local).multiplyScalar(relief.markerR(p.lat, p.lon, R_PAD)).applyMatrix4(ctx.earthMatrix);
      const s = toScreen(w, ctx);
      if (!s) return;
      const d = Math.hypot(s.x - x, s.y - y) - 6;
      if (d < maxPx && (!best || d < best.px)) {
        best = {
          px: d,
          pick: { kind: 'launch', id: p.key, data: p, world: () => local.clone().multiplyScalar(relief.markerR(p.lat, p.lon, R_PAD)).applyMatrix4(ctx.earthMatrix) },
        };
      }
    });
    return best;
  }
}
