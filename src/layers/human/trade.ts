/**
 * Global sea-trade corridors (routed on the Eurostat SeaRoute maritime network) with convoys of light streaming
 * along them, the Middle Corridor's rail legs as dashed tracks, and the strategic chokepoints as pulsing beacons.
 */
import { BufferAttribute, BufferGeometry, DataTexture, DoubleSide, Group, Mesh, Points, ShaderMaterial, Uniform, Vector3 } from 'three';
import { latLonToLocal } from '../../astro/astro';
import { RELIEF_GLSL, relief } from '../../globe/relief';
import { getLang } from '../../ui/i18n';
import { type FrameCtx, type Layer, type Pick, toScreen } from '../types';
import { buildRibbons, pickSamples, RIBBON_VERT_GLSL, type RibbonSamples } from '../physio/ribbons';
import type { Chokepoint, Corridor } from './data';
import { type HumanLabel, labelHorizon } from './political';

export const KIND_COLORS: Record<Corridor['kind'], string> = {
  container: '#4fd1ff',
  oil: '#ffb347',
  bulk: '#b8e986',
  multimodal: '#ff6fae',
};
export const CHOKE_COLOR = '#ff5d5d';

const VERT = /* glsl */ `
  ${RELIEF_GLSL}
  ${RIBBON_VERT_GLSL}
  uniform vec3 uColors[16];
  uniform float uSel;
  uniform float uHover;
  uniform float uRail;
  varying float vCross;
  varying float vDist;
  varying float vHi;
  varying float vDim;
  varying vec3 vColor;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  void main() {
    vCross = aCross;
    vDist = aDist;
    float sel = abs(aId - uSel) < 0.5 ? 1.0 : 0.0;
    float hov = abs(aId - uHover) < 0.5 ? 1.0 : 0.0;
    vHi = max(sel, hov * 0.65);
    vDim = (uSel > -0.5 && sel < 0.5) ? 1.0 : 0.0;
    vColor = uColors[int(clamp(aId, 0.0, 15.0) + 0.5)];
    vec4 wp = ribbonWorld(1.0 + 1.3 * vHi, uRail);
    vWorldPos = wp.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normalize(position));
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uRail;
  varying float vCross;
  varying float vDist;
  varying float vHi;
  varying float vDim;
  varying vec3 vColor;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  void main() {
    vec3 N = normalize(vWorldNormal);
    vec3 V = normalize(cameraPosition - vWorldPos);
    float limb = smoothstep(0.02, 0.2, max(dot(N, V), 0.0));
    if (limb < 0.004) discard;
    float c = abs(vCross);
    float core = exp(-c * c * 7.0);
    float halo = exp(-c * c * 1.5) * 0.4;
    float a;
    vec3 col;
    if (uRail > 0.5) {
      // Rail legs: crisp dashes ("sleepers") with a slow travelling glint
      float dash = step(0.45, fract(vDist * 160.0));
      float glint = pow(0.5 + 0.5 * sin(vDist * 25.0 - uTime * 2.0), 8.0);
      col = vColor * (0.9 + 0.4 * vHi) + vec3(1.0) * glint * 0.5;
      a = (core * (0.35 + 0.65 * dash) + halo * 0.6) * limb;
    } else {
      // Convoys: bright packets moving along the lane
      float ph = fract(vDist * 22.0 - uTime * 0.35);
      float ship = pow(smoothstep(0.0, 0.85, ph) * (1.0 - smoothstep(0.85, 1.0, ph)), 4.0);
      col = vColor * (0.85 + 0.4 * vHi) + vec3(1.0) * ship * core * 0.9;
      a = (core * (0.55 + 0.45 * ship) + halo) * limb;
    }
    a *= mix(1.0, 0.25, vDim) * (0.8 + 0.2 * vHi);
    if (a < 0.01) discard;
    gl_FragColor = vec4(col, clamp(a, 0.0, 0.95));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const CP_VERT = /* glsl */ `
  uniform float uPx;
  uniform float uSel;
  uniform float uHover;
  attribute float aId;
  varying float vHi;
  varying float vFade;
  void main() {
    vec3 n = normalize(position);
    vec4 wp = modelMatrix * vec4(n * 1.0025, 1.0);
    vec3 N = normalize(mat3(modelMatrix) * n);
    vFade = smoothstep(0.02, 0.2, dot(N, normalize(cameraPosition - wp.xyz)));
    vHi = max(abs(aId - uSel) < 0.5 ? 1.0 : 0.0, abs(aId - uHover) < 0.5 ? 0.7 : 0.0);
    gl_PointSize = (26.0 + 10.0 * vHi) * uPx;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;
const CP_FRAG = /* glsl */ `
  uniform float uTime;
  uniform vec3 uColor;
  varying float vHi;
  varying float vFade;
  void main() {
    if (vFade < 0.01) discard;
    vec2 p = (gl_PointCoord - 0.5) * 2.0;
    float r = length(p);
    // Diamond core + two expanding sonar rings
    float d = (abs(p.x) + abs(p.y)) * 0.7071 - 0.2;
    float core = 1.0 - smoothstep(-0.05, 0.05, d);
    float k1 = fract(uTime * 0.55);
    float k2 = fract(uTime * 0.55 + 0.5);
    float ring = (1.0 - smoothstep(0.0, 0.07, abs(r - k1 * 0.95))) * (1.0 - k1) + (1.0 - smoothstep(0.0, 0.07, abs(r - k2 * 0.95))) * (1.0 - k2);
    vec3 col = uColor * (1.1 + 0.6 * vHi);
    float key = (1.0 - smoothstep(-0.05, 0.12, d - 0.1)) * (1.0 - core);
    float a = max(max(core, ring * 0.8), key * 0.6) * vFade;
    if (a < 0.01) discard;
    gl_FragColor = vec4(mix(vec3(0.03, 0.02, 0.02), col, max(core, ring)), a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const _w = new Vector3();
const _n = new Vector3();

function linColor(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  return new Vector3(...[(n >> 16) & 255, (n >> 8) & 255, n & 255].map((x) => Math.pow(x / 255, 2.2)));
}

export class TradeLayer implements Layer {
  id = 'trade';
  visible = false;
  group = new Group();
  corridors: Corridor[] = [];
  chokepoints: Chokepoint[] = [];
  private seaMat: ShaderMaterial;
  private railMat: ShaderMaterial;
  private cpMat: ShaderMaterial;
  private samples: RibbonSamples = { lines: [] };
  private dirs: Vector3[] = [];
  selCorridor = -1;
  selChoke = -1;
  private hoverCorr = -1;
  private hoverChoke = -1;

  constructor(pixelRatio: number) {
    this.group.visible = false;
    const mk = (rail: boolean) =>
      new ShaderMaterial({
        vertexShader: VERT,
        fragmentShader: FRAG,
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
        uniforms: {
          ...relief.uniforms,
          heightMap: new Uniform<DataTexture | null>(null),
          uColors: new Uniform(Array.from({ length: 16 }, () => new Vector3(1, 1, 1))),
          uWidth: new Uniform(0.0016),
          uClearance: new Uniform(0.001),
          uSel: new Uniform(-1),
          uHover: new Uniform(-1),
          uRail: new Uniform(rail ? 1 : 0),
          uTime: new Uniform(0),
        },
      });
    this.seaMat = mk(false);
    this.railMat = mk(true);
    this.cpMat = new ShaderMaterial({
      vertexShader: CP_VERT,
      fragmentShader: CP_FRAG,
      transparent: true,
      depthWrite: false,
      uniforms: { uPx: new Uniform(pixelRatio), uSel: new Uniform(-1), uHover: new Uniform(-1), uTime: new Uniform(0), uColor: new Uniform(linColor(CHOKE_COLOR)) },
    });
  }

  setHeightMap(tex: DataTexture) {
    this.seaMat.uniforms.heightMap.value = tex;
    this.railMat.uniforms.heightMap.value = tex;
  }

  setData(corridors: Corridor[], chokepoints: Chokepoint[]) {
    if (corridors.length > 16) throw new Error('trade layer supports at most 16 corridors');
    this.corridors = corridors;
    this.chokepoints = chokepoints;
    const cols = corridors.map((c) => linColor(KIND_COLORS[c.kind]));
    for (const m of [this.seaMat, this.railMat]) (m.uniforms.uColors.value as Vector3[]).splice(0, cols.length, ...cols);
    const sea = buildRibbons(
      corridors.flatMap((c, i) => c.legs.filter((l) => l.mode === 'sea').map((l) => ({ pts: l.pts, id: i }))),
      0.4,
    );
    const rail = buildRibbons(
      corridors.flatMap((c, i) => c.legs.filter((l) => l.mode === 'rail').map((l) => ({ pts: l.pts, id: i }))),
      0.4,
    );
    this.samples = { lines: [...sea.samples.lines, ...rail.samples.lines] };
    const seaMesh = new Mesh(sea.geometry, this.seaMat);
    const railMesh = new Mesh(rail.geometry, this.railMat);
    for (const m of [seaMesh, railMesh]) {
      m.frustumCulled = false;
      m.renderOrder = 9;
    }
    const pos = new Float32Array(chokepoints.length * 3);
    const ids = new Float32Array(chokepoints.length);
    this.dirs = chokepoints.map((c, i) => {
      const v = latLonToLocal(c.lat, c.lon, 1);
      pos.set([v.x, v.y, v.z], i * 3);
      ids[i] = i;
      return v;
    });
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(pos, 3));
    g.setAttribute('aId', new BufferAttribute(ids, 1));
    const pts = new Points(g, this.cpMat);
    pts.frustumCulled = false;
    pts.renderOrder = 13;
    this.group.add(seaMesh, railMesh, pts);
  }

  setVisible(v: boolean) {
    this.visible = v;
    this.group.visible = v;
  }

  select(kind: 'corridor' | 'choke' | null, id: string | null) {
    this.selCorridor = kind === 'corridor' ? this.corridors.findIndex((c) => c.id === id) : -1;
    this.selChoke = kind === 'choke' ? this.chokepoints.findIndex((c) => c.id === id) : -1;
    for (const m of [this.seaMat, this.railMat]) m.uniforms.uSel.value = this.selCorridor;
    this.cpMat.uniforms.uSel.value = this.selChoke;
  }

  hover(kind: 'corridor' | 'choke' | null, id: string | null) {
    this.hoverCorr = kind === 'corridor' ? this.corridors.findIndex((c) => c.id === id) : -1;
    this.hoverChoke = kind === 'choke' ? this.chokepoints.findIndex((c) => c.id === id) : -1;
    for (const m of [this.seaMat, this.railMat]) m.uniforms.uHover.value = this.hoverCorr;
    this.cpMat.uniforms.uHover.value = this.hoverChoke;
  }

  update(ctx: FrameCtx) {
    if (!this.group.visible) return;
    const alt = Math.max(0.01, ctx.camera.position.length() - 1);
    for (const m of [this.seaMat, this.railMat]) {
      m.uniforms.uTime.value = ctx.t;
      m.uniforms.uWidth.value = Math.min(Math.max(alt * 0.0016, 0.0005), 0.0055);
      m.uniforms.uClearance.value = 0.0009 + Math.min(alt * 0.0006, 0.002);
    }
    this.cpMat.uniforms.uTime.value = ctx.t;
  }

  private chokeWorld(i: number, ctx: FrameCtx, out = new Vector3()) {
    return out.copy(this.dirs[i]).multiplyScalar(1.0025).applyMatrix4(ctx.earthMatrix);
  }

  private facing(i: number, ctx: FrameCtx, min = 0.05) {
    _n.copy(this.dirs[i]).transformDirection(ctx.earthMatrix);
    _w.copy(ctx.camera.position).normalize();
    return _n.dot(_w) > min;
  }

  pick(x: number, y: number, ctx: FrameCtx, maxPx: number): { pick: Pick; px: number } | null {
    if (!this.visible) return null;
    let best: { pick: Pick; px: number } | null = null;
    for (let i = 0; i < this.chokepoints.length; i++) {
      if (!this.facing(i, ctx)) continue;
      const s = toScreen(this.chokeWorld(i, ctx, _w), ctx);
      if (!s) continue;
      const d = Math.max(0, Math.hypot(s.x - x, s.y - y) - 8);
      if (d < maxPx && (!best || d < best.px)) best = { pick: this.chokePick(this.chokepoints[i]), px: d };
    }
    if (best) return best;
    const r = pickSamples(
      this.samples,
      x,
      y,
      maxPx,
      (v) => toScreen(_w.copy(v).multiplyScalar(relief.markerRLocal(v, 1.001)).applyMatrix4(ctx.earthMatrix), ctx),
      () => true,
    );
    return r ? { pick: this.corridorPick(this.corridors[r.id], r.at), px: r.px + 1 } : null;
  }

  chokePick(c: Chokepoint): Pick {
    const i = this.chokepoints.indexOf(c);
    return { kind: 'trade', id: `choke:${c.id}`, data: { kind: 'choke', item: c }, world: () => this.chokeWorld(i, this.ctxNow()) };
  }

  corridorPick(c: Corridor, at?: Vector3): Pick {
    let anchor = at;
    if (!anchor) {
      const leg = c.legs.reduce((a, b) => (b.pts.length > a.pts.length ? b : a), c.legs[0]);
      const [lon, lat] = leg.pts[Math.floor(leg.pts.length / 2)];
      anchor = latLonToLocal(lat, lon, 1);
    }
    const a = anchor.clone();
    return {
      kind: 'trade',
      id: `corridor:${c.id}`,
      data: { kind: 'corridor', item: c },
      world: () => a.clone().multiplyScalar(relief.markerRLocal(a, 1.001)).applyMatrix4(this.ctxNow().earthMatrix),
    };
  }

  ctxNow: () => FrameCtx = () => {
    throw new Error('TradeLayer.ctxNow not wired');
  };

  getLabels(ctx: FrameCtx): HumanLabel[] {
    if (!this.visible || ctx.camera.position.length() > 9) return [];
    const lang = getLang();
    const out: HumanLabel[] = [];
    const horizon = labelHorizon(ctx.camera.position.length());
    this.chokepoints.forEach((c, i) => {
      if (!this.facing(i, ctx, i === this.selChoke ? 0.05 : horizon)) return;
      out.push({ key: `choke-${c.id}`, cls: `.choke-lbl${i === this.selChoke ? '.sel' : ''}`, world: this.chokeWorld(i, ctx), text: c.name[lang] });
    });
    return out;
  }
}
