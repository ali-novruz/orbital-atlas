/**
 * Hydrology layer: Natural Earth 1:10m river centerlines (main stems, oriented downstream) and great-lake shores,
 * draped on the 3D ETOPO relief. Rivers widen toward the mouth and carry slow downstream light pulses.
 * Two draw calls (rivers, shores); picking is CPU-side on the densified samples.
 */
import { DataTexture, DoubleSide, Group, Mesh, ShaderMaterial, Uniform, Vector3 } from 'three';
import { latLonToLocal } from '../../astro/astro';
import { RELIEF_GLSL, relief } from '../../globe/relief';
import { type FrameCtx, type Layer, type Pick, toScreen } from '../types';
import type { Lake, PhysioData, River } from './data';
import { buildRibbons, pickSamples, RIBBON_VERT_GLSL, type RibbonSamples } from './ribbons';

const VERT = /* glsl */ `
  ${RELIEF_GLSL}
  ${RIBBON_VERT_GLSL}
  uniform float uSel;
  uniform float uHover;
  uniform float uIsLake;
  varying float vCross;
  varying float vDist;
  varying float vU;
  varying float vEnd;
  varying float vHi;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  void main() {
    vCross = aCross;
    vDist = aDist;
    vU = aU;
    vEnd = aEnd;
    float sel = abs(aId - uSel) < 0.5 ? 1.0 : 0.0;
    float hov = abs(aId - uHover) < 0.5 ? 1.0 : 0.0;
    vHi = max(sel, hov * 0.6);
    // Rivers widen downstream (a 1:10m stem is a few km at the source, tens of km near big deltas).
    float w = aW * (uIsLake > 0.5 ? 0.8 : mix(0.5, 1.15, sqrt(aU))) * (1.0 + 0.7 * vHi);
    vec4 wp = ribbonWorld(w, 1.0);
    vWorldPos = wp.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normalize(position));
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const FRAG = /* glsl */ `
  uniform float uTime;
  uniform vec3 uSunDir;
  uniform float uIsLake;
  uniform float uOpacity;
  varying float vCross;
  varying float vDist;
  varying float vU;
  varying float vEnd;
  varying float vHi;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  void main() {
    vec3 N = normalize(vWorldNormal);
    vec3 V = normalize(cameraPosition - vWorldPos);
    float limb = smoothstep(0.02, 0.24, max(dot(N, V), 0.0));
    if (limb < 0.004) discard;
    float c = abs(vCross);
    float core = exp(-c * c * 9.0);
    float halo = exp(-c * c * 2.2) * 0.35;
    float day = smoothstep(-0.15, 0.25, dot(N, normalize(uSunDir)));
    vec3 deep = vec3(0.10, 0.46, 0.95);
    vec3 bright = vec3(0.50, 0.86, 1.0);
    float flow = 1.0;
    if (uIsLake < 0.5) {
      // Downstream pulses: phase advances with distance, so crests travel toward the mouth.
      float ph = fract(vDist * 38.0 - uTime * 0.22);
      flow = 0.72 + 0.55 * pow(smoothstep(0.0, 0.92, ph) * (1.0 - smoothstep(0.92, 1.0, ph)), 3.0);
    } else {
      flow = 0.9 + 0.1 * sin(vDist * 90.0 - uTime * 0.8);
    }
    vec3 col = mix(deep, bright, core) * flow * mix(1.35, 1.0, day);
    col = mix(col, vec3(0.86, 0.97, 1.0) * 1.4, vHi * core * 0.7);
    float a = (core * 0.95 + halo) * limb * smoothstep(0.0, 0.12, vEnd + 0.04) * uOpacity * (0.82 + 0.18 * vHi);
    if (a < 0.01) discard;
    gl_FragColor = vec4(col, clamp(a, 0.0, 0.95));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function makeMaterial(isLake: boolean) {
  return new ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    uniforms: {
      ...relief.uniforms,
      heightMap: new Uniform<DataTexture | null>(null),
      uWidth: new Uniform(0.0016),
      uClearance: new Uniform(0.0006),
      uSel: new Uniform(-1),
      uHover: new Uniform(-1),
      uIsLake: new Uniform(isLake ? 1 : 0),
      uTime: new Uniform(0),
      uOpacity: new Uniform(1),
      uSunDir: new Uniform(new Vector3(1, 0, 0)),
    },
  });
}

const _w = new Vector3();

export class HydroLayer implements Layer {
  id = 'hydro';
  visible = false;
  group = new Group();
  rivers: River[] = [];
  lakes: Lake[] = [];
  showRivers = true;
  showLakes = true;
  private riverMat = makeMaterial(false);
  private lakeMat = makeMaterial(true);
  private riverSamples: RibbonSamples = { lines: [] };
  private lakeSamples: RibbonSamples = { lines: [] };
  private riverMesh: Mesh | null = null;
  private lakeMesh: Mesh | null = null;
  private lakeLabels: Vector3[] = [];
  /** Selected ("river:<id>" / "lake:<id>") for the highlight. */
  private sel: string | null = null;

  constructor() {
    this.group.visible = false;
  }

  setHeightMap(tex: DataTexture) {
    this.riverMat.uniforms.heightMap.value = tex;
    this.lakeMat.uniforms.heightMap.value = tex;
  }

  setData(d: PhysioData) {
    this.rivers = d.rivers;
    this.lakes = d.lakes;
    const rl = buildRibbons(
      d.rivers.flatMap((r, i) => r.lines.map((pts) => ({ pts, id: i, w: r.rank === 1 ? 1.25 : 0.85 }))),
      0.2,
    );
    const ll = buildRibbons(
      d.lakes.flatMap((l, i) => l.rings.map((pts) => ({ pts, id: i, closed: true, w: l.rank === 1 ? 1 : 0.8 }))),
      0.15,
    );
    this.riverSamples = rl.samples;
    this.lakeSamples = ll.samples;
    this.lakeLabels = d.lakes.map((l) => latLonToLocal(l.label[1], l.label[0], 1));
    for (const m of [this.riverMesh, this.lakeMesh]) {
      if (m) {
        this.group.remove(m);
        m.geometry.dispose();
      }
    }
    this.riverMesh = new Mesh(rl.geometry, this.riverMat);
    this.lakeMesh = new Mesh(ll.geometry, this.lakeMat);
    for (const m of [this.riverMesh, this.lakeMesh]) {
      m.frustumCulled = false;
      m.renderOrder = 7;
      this.group.add(m);
    }
    this.applyParts();
  }

  setVisible(v: boolean) {
    this.visible = v;
    this.group.visible = v;
  }

  setParts(rivers: boolean, lakes: boolean) {
    this.showRivers = rivers;
    this.showLakes = lakes;
    this.applyParts();
  }

  private applyParts() {
    if (this.riverMesh) this.riverMesh.visible = this.showRivers;
    if (this.lakeMesh) this.lakeMesh.visible = this.showLakes;
  }

  select(key: string | null) {
    this.sel = key;
    const [k, id] = key ? key.split(':') : ['', ''];
    this.riverMat.uniforms.uSel.value = k === 'river' ? this.rivers.findIndex((r) => r.id === id) : -1;
    this.lakeMat.uniforms.uSel.value = k === 'lake' ? this.lakes.findIndex((l) => l.id === id) : -1;
  }

  hover(key: string | null) {
    const [k, id] = key ? key.split(':') : ['', ''];
    this.riverMat.uniforms.uHover.value = k === 'river' ? this.rivers.findIndex((r) => r.id === id) : -1;
    this.lakeMat.uniforms.uHover.value = k === 'lake' ? this.lakes.findIndex((l) => l.id === id) : -1;
  }

  get selected() {
    return this.sel;
  }

  update(ctx: FrameCtx) {
    if (!this.group.visible) return;
    const alt = Math.max(0.01, ctx.camera.position.length() - 1);
    const width = Math.min(Math.max(alt * 0.0011, 0.00032), 0.0042);
    const clear = 0.0004 + Math.min(alt * 0.0005, 0.0018);
    for (const m of [this.riverMat, this.lakeMat]) {
      m.uniforms.uTime.value = ctx.t;
      (m.uniforms.uSunDir.value as Vector3).copy(ctx.sunDir);
      m.uniforms.uWidth.value = width;
      m.uniforms.uClearance.value = clear;
    }
  }

  /** World position of a body-frame unit vector on the draped terrain. */
  worldOf(v: Vector3, ctx: FrameCtx, out = new Vector3()) {
    return out.copy(v).multiplyScalar(relief.markerRLocal(v, 1.001)).applyMatrix4(ctx.earthMatrix);
  }

  pick(x: number, y: number, ctx: FrameCtx, maxPx: number): { pick: Pick; px: number } | null {
    if (!this.visible) return null;
    const project = (v: Vector3) => toScreen(this.worldOf(v, ctx, _w), ctx);
    let best: { pick: Pick; px: number } | null = null;
    if (this.showRivers) {
      const r = pickSamples(this.riverSamples, x, y, maxPx, project, () => true);
      if (r) best = { pick: this.riverPick(this.rivers[r.id], r.at), px: r.px };
    }
    if (this.showLakes) {
      const r = pickSamples(this.lakeSamples, x, y, maxPx, project, () => true);
      if (r && (!best || r.px < best.px)) best = { pick: this.lakePick(this.lakes[r.id]), px: r.px };
      this.lakeLabels.forEach((v, i) => {
        const s = project(v);
        if (!s) return;
        const d = Math.hypot(s.x - x, s.y - y) - 4;
        if (d < maxPx && (!best || d < best.px)) best = { pick: this.lakePick(this.lakes[i]), px: d };
      });
    }
    return best;
  }

  /** Lake whose shore polygon contains (lat, lon) — for clicks on open water. */
  lakeAt(lat: number, lon: number): Lake | null {
    if (!this.visible || !this.showLakes) return null;
    for (const l of this.lakes) {
      for (const ring of l.rings) if (pointInRing(lon, lat, ring)) return l;
    }
    return null;
  }

  riverPick(r: River, at?: Vector3): Pick {
    const mouth = latLonToLocal(r.mouth[1], r.mouth[0], 1);
    const anchor = at ?? mouth;
    return { kind: 'physio', id: `river:${r.id}`, data: { kind: 'river', item: r }, world: () => this.worldNow(anchor) };
  }

  lakePick(l: Lake): Pick {
    const v = latLonToLocal(l.label[1], l.label[0], 1);
    return { kind: 'physio', id: `lake:${l.id}`, data: { kind: 'lake', item: l }, world: () => this.worldNow(v) };
  }

  /** Set by the app: body-frame → world for the current frame. */
  worldNow: (v: Vector3) => Vector3 = (v) => v.clone();
}

function pointInRing(x: number, y: number, ring: [number, number][]) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
