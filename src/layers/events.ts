/**
 * NASA EONET natural events: wildfires, volcanoes, severe storms (with their observed track), sea/lake ice.
 * Each category gets its own procedural glyph (SDF in the fragment shader) drawn in the tangent plane.
 */
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Line,
  LineBasicMaterial,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  Uniform,
  Vector3,
} from 'three';
import { latLonToLocal } from '../astro/astro';
import type { EonetEvent } from '../data/feeds';
import { TANGENT_FRAME } from './glsl';
import { toScreen, type FrameCtx, type Layer, type Pick } from './types';
import { RELIEF_GLSL, relief } from '../globe/relief';

const R_EV = 1.0078;

export const EVENT_STYLE: Record<string, { color: string; glyph: number; label: string }> = {
  wildfires: { color: '#ff8a3d', glyph: 0, label: 'Wildfire' },
  volcanoes: { color: '#ff4f6d', glyph: 1, label: 'Volcano' },
  severeStorms: { color: '#9cc4ff', glyph: 2, label: 'Severe storm' },
  seaLakeIce: { color: '#bfefff', glyph: 3, label: 'Sea & lake ice' },
  floods: { color: '#5fb3ff', glyph: 4, label: 'Flood' },
  dustHaze: { color: '#e0b979', glyph: 4, label: 'Dust & haze' },
  drought: { color: '#e0b979', glyph: 4, label: 'Drought' },
  earthquakes: { color: '#ff6a3d', glyph: 4, label: 'Earthquake' },
  landslides: { color: '#c9a27a', glyph: 4, label: 'Landslide' },
  manmade: { color: '#d0d0d0', glyph: 4, label: 'Manmade' },
  snow: { color: '#ffffff', glyph: 3, label: 'Snow' },
  tempExtremes: { color: '#ffb36b', glyph: 4, label: 'Temperature extreme' },
  waterColor: { color: '#6fe0c9', glyph: 4, label: 'Water colour' },
};

const VERT = /* glsl */ `
  ${TANGENT_FRAME}
  ${RELIEF_GLSL}
  attribute vec3 aCenter;
  attribute vec3 aColor;
  attribute float aGlyph;
  attribute float aSize;
  attribute float aSeed;
  uniform float uScale;
  uniform float uSel;
  varying vec2 vUv;
  varying vec3 vColor;
  varying float vGlyph;
  varying float vSeed;
  varying float vSel;
  void main() {
    vUv = position.xy;
    vColor = aColor;
    vGlyph = aGlyph;
    vSeed = aSeed;
    vSel = float(abs(float(gl_InstanceID) - uSel) < 0.5);
    vec3 e, n;
    tangentFrame(aCenter, e, n);
    float s = aSize * uScale * (1.0 + vSel * 0.5);
    vec3 p = aCenter * markerR(aCenter, ${R_EV}) + (e * position.x + n * position.y) * s;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;
const FRAG = /* glsl */ `
  uniform float uTime;
  varying vec2 vUv;
  varying vec3 vColor;
  varying float vGlyph;
  varying float vSeed;
  varying float vSel;
  float ring(float d, float r, float w) { return smoothstep(w, 0.0, abs(d - r)); }
  void main() {
    vec2 p = vUv;
    float r = length(p);
    float a = 0.0;
    int g = int(vGlyph + 0.5);
    if (g == 0) {
      // Wildfire: flickering ember with a soft heat halo
      float fl = 0.75 + 0.25 * sin(uTime * 9.0 + vSeed * 40.0) * sin(uTime * 5.3 + vSeed * 13.0);
      a = exp(-r * r * 10.0) * 1.8 * fl + exp(-r * r * 2.5) * 0.35;
    } else if (g == 1) {
      // Volcano: triangle outline + hot core
      vec2 q = vec2(abs(p.x), p.y + 0.15);
      float tri = max(q.x * 0.866 + q.y * 0.5, -q.y) - 0.42;
      a = smoothstep(0.07, 0.0, abs(tri)) * 1.2 + exp(-r * r * 18.0) * 1.5;
      a += ring(r, 0.7 + 0.25 * fract(uTime * 0.4 + vSeed), 0.05) * (1.0 - fract(uTime * 0.4 + vSeed)) * 0.6;
    } else if (g == 2) {
      // Severe storm: rotating spiral arms around an eye
      float ang = atan(p.y, p.x);
      float spiral = sin(ang * 2.0 - log(max(r, 0.02)) * 5.0 + uTime * 2.2);
      a = smoothstep(0.2, 1.0, spiral) * smoothstep(1.0, 0.25, r) * smoothstep(0.08, 0.2, r) * 1.2;
      a += ring(r, 0.1, 0.04) * 1.5;
    } else if (g == 3) {
      // Ice: diamond outline
      float dm = abs(p.x) + abs(p.y);
      a = smoothstep(0.07, 0.0, abs(dm - 0.55)) * 1.0 + exp(-r * r * 20.0) * 0.8;
    } else {
      a = ring(r, 0.5, 0.08) + exp(-r * r * 16.0);
    }
    a += vSel * ring(r, 0.95, 0.05) * 1.5;
    if (a < 0.003) discard;
    gl_FragColor = vec4(vColor * a, 1.0);
  }
`;

export class EventLayer implements Layer {
  id = 'events';
  visible = true;
  group = new Group();
  events: EonetEvent[] = [];
  private mesh: Mesh | null = null;
  private tracks = new Group();
  private mat: ShaderMaterial;
  private local: Vector3[] = [];
  private tmp = new Vector3();
  hidden = new Set<string>();

  constructor() {
    this.mat = new ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: { ...relief.uniforms, uTime: new Uniform(0), uScale: new Uniform(1), uSel: new Uniform(-1) },
    });
    this.group.add(this.tracks);
  }

  setData(list: EonetEvent[]) {
    this.events = list.filter((e) => e.geometry.length > 0 && !this.hidden.has(e.category));
    const n = this.events.length;
    const center = new Float32Array(n * 3);
    const color = new Float32Array(n * 3);
    const glyph = new Float32Array(n);
    const size = new Float32Array(n);
    const seed = new Float32Array(n);
    const c = new Color();
    this.local = this.events.map((e, i) => {
      const last = e.geometry[e.geometry.length - 1];
      const v = latLonToLocal(last.lat, last.lon, 1);
      v.toArray(center, i * 3);
      const st = EVENT_STYLE[e.category] ?? EVENT_STYLE.manmade;
      c.set(st.color).convertSRGBToLinear();
      color.set([c.r, c.g, c.b], i * 3);
      glyph[i] = st.glyph;
      size[i] = st.glyph === 2 ? 0.03 : st.glyph === 1 ? 0.011 : 0.009;
      seed[i] = (i * 0.618) % 1;
      return v;
    });
    const plane = new PlaneGeometry(2, 2);
    const g = new InstancedBufferGeometry();
    g.index = plane.index;
    g.setAttribute('position', plane.getAttribute('position'));
    g.setAttribute('aCenter', new InstancedBufferAttribute(center, 3));
    g.setAttribute('aColor', new InstancedBufferAttribute(color, 3));
    g.setAttribute('aGlyph', new InstancedBufferAttribute(glyph, 1));
    g.setAttribute('aSize', new InstancedBufferAttribute(size, 1));
    g.setAttribute('aSeed', new InstancedBufferAttribute(seed, 1));
    g.instanceCount = n;
    if (this.mesh) {
      this.group.remove(this.mesh);
      this.mesh.geometry.dispose();
    }
    this.mesh = new Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 11;
    this.group.add(this.mesh);

    // Storm tracks: observed positions, brightening toward the present.
    for (const child of [...this.tracks.children]) {
      this.tracks.remove(child);
      (child as Line).geometry.dispose();
    }
    for (const e of this.events) {
      if (e.category !== 'severeStorms' || e.geometry.length < 2) continue;
      const pts: number[] = [];
      const cols: number[] = [];
      const m = e.geometry.length;
      // Densify along great circles so long tracks hug the sphere.
      for (let i = 0; i < m - 1; i++) {
        const a = latLonToLocal(e.geometry[i].lat, e.geometry[i].lon, 1);
        const b = latLonToLocal(e.geometry[i + 1].lat, e.geometry[i + 1].lon, 1);
        const steps = 6;
        for (let s = 0; s < steps; s++) {
          const t = s / steps;
          const v = a.clone().lerp(b, t).normalize().multiplyScalar(R_EV);
          pts.push(v.x, v.y, v.z);
          const k = (i + t) / (m - 1);
          cols.push(0.35 + 0.65 * k, 0.55 + 0.45 * k, 1.0);
        }
      }
      const lastV = latLonToLocal(e.geometry[m - 1].lat, e.geometry[m - 1].lon, R_EV);
      pts.push(lastV.x, lastV.y, lastV.z);
      cols.push(1, 1, 1);
      const geo = new BufferGeometry();
      geo.setAttribute('position', new BufferAttribute(new Float32Array(pts), 3));
      geo.setAttribute('color', new BufferAttribute(new Float32Array(cols), 3));
      const line = new Line(
        geo,
        relief.liftMaterial(new LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.85, blending: AdditiveBlending, depthWrite: false })),
      );
      line.renderOrder = 11;
      this.tracks.add(line);
    }
  }

  setVisible(v: boolean) {
    this.visible = v;
    this.group.visible = v;
  }

  select(id: string | null) {
    this.mat.uniforms.uSel.value = id ? this.events.findIndex((e) => e.id === id) : -1;
  }

  update(ctx: FrameCtx) {
    this.mat.uniforms.uTime.value = ctx.t;
    const dist = ctx.camera.position.length();
    this.mat.uniforms.uScale.value = Math.min(Math.max(dist / 3.2, 0.5), 2.2);
  }

  pick(x: number, y: number, ctx: FrameCtx, maxPx: number) {
    if (!this.visible) return null;
    let best: { pick: Pick; px: number } | null = null;
    this.events.forEach((e, i) => {
      const w = this.tmp.copy(this.local[i]).multiplyScalar(relief.markerRLocal(this.local[i], R_EV)).applyMatrix4(ctx.earthMatrix);
      const s = toScreen(w, ctx);
      if (!s) return;
      const d = Math.hypot(s.x - x, s.y - y) - (e.category === 'severeStorms' ? 12 : 4);
      if (d < maxPx && (!best || d < best.px)) {
        const local = this.local[i];
        best = {
          px: d,
          pick: {
            kind: 'event',
            id: e.id,
            data: e,
            world: () => local.clone().multiplyScalar(relief.markerRLocal(local, R_EV)).applyMatrix4(ctx.earthMatrix),
          },
        };
      }
    });
    return best;
  }
}
