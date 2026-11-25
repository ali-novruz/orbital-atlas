/**
 * Ocean surface currents: the major warm (amber) and cold (cyan) currents as broad ribbons with streaming particle
 * lanes that move in the direction of flow. Animation speed follows each current's typical surface speed
 * (square-root compressed so a 0.2 m/s eastern-boundary current still visibly drifts next to a 2 m/s Gulf Stream).
 * One draw call; picking is CPU-side on the densified samples.
 */
import { DataTexture, DoubleSide, Group, Mesh, ShaderMaterial, Uniform, Vector3 } from 'three';
import { latLonToLocal } from '../../astro/astro';
import { RELIEF_GLSL, relief } from '../../globe/relief';
import { type FrameCtx, type Layer, type Pick, toScreen } from '../types';
import type { Current, PhysioData } from './data';
import { buildRibbons, pickSamples, RIBBON_VERT_GLSL, type RibbonSamples } from './ribbons';

const VERT = /* glsl */ `
  ${RELIEF_GLSL}
  ${RIBBON_VERT_GLSL}
  uniform float uSel;
  uniform float uHover;
  uniform vec2 uKindVis; // warm, cold
  varying float vCross;
  varying float vDist;
  varying float vEnd;
  varying float vWarm;
  varying float vSpeed;
  varying float vId;
  varying float vHi;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  void main() {
    vCross = aCross;
    vDist = aDist;
    vEnd = aEnd;
    vId = aId;
    // aW = 1 + speed/10 (warm) or 2 + speed/10 (cold)
    vWarm = aW < 1.95 ? 1.0 : 0.0;
    vSpeed = fract(aW) * 10.0;
    float sel = abs(aId - uSel) < 0.5 ? 1.0 : 0.0;
    float hov = abs(aId - uHover) < 0.5 ? 1.0 : 0.0;
    vHi = max(sel, hov * 0.6);
    float vis = vWarm > 0.5 ? uKindVis.x : uKindVis.y;
    vec4 wp = ribbonWorld(1.0 + 0.35 * vHi, 0.0);
    vWorldPos = wp.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normalize(position));
    gl_Position = vis > 0.5 ? projectionMatrix * viewMatrix * wp : vec4(2.0, 2.0, 2.0, 1.0);
  }
`;

const FRAG = /* glsl */ `
  uniform float uTime;
  uniform vec3 uSunDir;
  varying float vCross;
  varying float vDist;
  varying float vEnd;
  varying float vWarm;
  varying float vSpeed;
  varying float vId;
  varying float vHi;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  float hash(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
  void main() {
    vec3 N = normalize(vWorldNormal);
    vec3 V = normalize(cameraPosition - vWorldPos);
    float limb = smoothstep(0.03, 0.26, max(dot(N, V), 0.0));
    if (limb < 0.004) discard;
    float c = abs(vCross);
    float band = exp(-c * c * 2.6);

    // Three particle lanes across the stream, each with its own phase; comets travel toward increasing distance.
    float lp = (vCross * 0.5 + 0.5) * 3.0;
    float lane = min(floor(lp), 2.0);
    float lf = fract(lp) - 0.5;
    float laneMask = exp(-lf * lf * 26.0);
    float rate = 0.10 + 0.32 * sqrt(max(vSpeed, 0.05));
    float spacing = 26.0 + 6.0 * hash(lane + vId * 3.1);
    float ph = fract(vDist * spacing - uTime * rate + hash(lane * 7.3 + vId));
    float comet = pow(ph, 6.0) * (1.0 - smoothstep(0.955, 1.0, ph));

    vec3 head = vWarm > 0.5 ? vec3(1.0, 0.78, 0.48) : vec3(0.70, 0.95, 1.0);
    vec3 tail = vWarm > 0.5 ? vec3(1.0, 0.34, 0.16) : vec3(0.16, 0.56, 1.0);
    vec3 bandCol = vWarm > 0.5 ? vec3(0.95, 0.40, 0.18) : vec3(0.14, 0.50, 0.95);
    float day = smoothstep(-0.15, 0.25, dot(N, normalize(uSunDir)));

    float endFade = smoothstep(0.0, 0.25, vEnd);
    float particles = comet * laneMask;
    vec3 col = bandCol * band * 0.75 + mix(tail, head, smoothstep(0.55, 1.0, ph)) * particles * 1.7;
    col *= mix(1.25, 1.0, day) * (1.0 + 0.45 * vHi);
    float a = (band * (0.30 + 0.18 * vHi) + particles * 0.95) * limb * endFade;
    if (a < 0.008) discard;
    gl_FragColor = vec4(col, clamp(a, 0.0, 0.95));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const _w = new Vector3();

export class CurrentsLayer implements Layer {
  id = 'currents';
  visible = false;
  group = new Group();
  currents: Current[] = [];
  showWarm = true;
  showCold = true;
  private mat: ShaderMaterial;
  private mesh: Mesh | null = null;
  private samples: RibbonSamples = { lines: [] };

  constructor() {
    this.group.visible = false;
    this.mat = new ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      uniforms: {
        ...relief.uniforms,
        heightMap: new Uniform<DataTexture | null>(null),
        uWidth: new Uniform(0.006),
        uClearance: new Uniform(0.0008),
        uSel: new Uniform(-1),
        uHover: new Uniform(-1),
        uKindVis: new Uniform({ x: 1, y: 1 }),
        uTime: new Uniform(0),
        uSunDir: new Uniform(new Vector3(1, 0, 0)),
      },
    });
  }

  setHeightMap(tex: DataTexture) {
    this.mat.uniforms.heightMap.value = tex;
  }

  setData(d: PhysioData) {
    this.currents = d.currents;
    const lines = d.currents.map((c, i) => {
      const n = c.path.length;
      const closed = n > 3 && Math.abs(c.path[0][0] - c.path[n - 1][0]) < 1e-6 && Math.abs(c.path[0][1] - c.path[n - 1][1]) < 1e-6;
      // Shader decodes aW: integer part 1 = warm / 2 = cold, fraction × 10 = typical speed (m/s).
      const sp = Math.min(Math.max(c.facts.speedMs ?? 0.3, 0.02), 9.4);
      return { pts: c.path, id: i, smooth: true, closed, w: (c.warm ? 1 : 2) + sp / 10 };
    });
    const r = buildRibbons(lines, 0.25);
    this.samples = r.samples;
    if (this.mesh) {
      this.group.remove(this.mesh);
      this.mesh.geometry.dispose();
    }
    this.mesh = new Mesh(r.geometry, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
    this.group.add(this.mesh);
  }

  setVisible(v: boolean) {
    this.visible = v;
    this.group.visible = v;
  }

  setKinds(warm: boolean, cold: boolean) {
    this.showWarm = warm;
    this.showCold = cold;
    this.mat.uniforms.uKindVis.value = { x: warm ? 1 : 0, y: cold ? 1 : 0 };
  }

  select(id: string | null) {
    this.mat.uniforms.uSel.value = id ? this.currents.findIndex((c) => c.id === id) : -1;
  }

  hover(id: string | null) {
    this.mat.uniforms.uHover.value = id ? this.currents.findIndex((c) => c.id === id) : -1;
  }

  update(ctx: FrameCtx) {
    if (!this.group.visible) return;
    const alt = Math.max(0.02, ctx.camera.position.length() - 1);
    this.mat.uniforms.uTime.value = ctx.t;
    (this.mat.uniforms.uSunDir.value as Vector3).copy(ctx.sunDir);
    this.mat.uniforms.uWidth.value = Math.min(Math.max(alt * 0.0044, 0.0018), 0.015);
    this.mat.uniforms.uClearance.value = 0.0006 + Math.min(alt * 0.0006, 0.002);
  }

  pick(x: number, y: number, ctx: FrameCtx, maxPx: number): { pick: Pick; px: number } | null {
    if (!this.visible) return null;
    const project = (v: Vector3) => toScreen(_w.copy(v).multiplyScalar(1.001).applyMatrix4(ctx.earthMatrix), ctx);
    const r = pickSamples(this.samples, x, y, maxPx + 4, project, (id) => (this.currents[id].warm ? this.showWarm : this.showCold));
    if (!r) return null;
    return { pick: this.currentPick(this.currents[r.id], r.at), px: Math.max(0, r.px - 4) };
  }

  currentPick(c: Current, at?: Vector3): Pick {
    const mid = c.path[Math.floor(c.path.length / 2)];
    const anchor = at ?? latLonToLocal(mid[1], mid[0], 1);
    return { kind: 'physio', id: `current:${c.id}`, data: { kind: 'current', item: c }, world: () => this.worldNow(anchor) };
  }

  /** Set by the app: body-frame → world for the current frame. */
  worldNow: (v: Vector3) => Vector3 = (v) => v.clone();
}
