/**
 * Submarine internet cables: TeleGeography Submarine Cable Map routes (schematic) as glowing tangent-plane ribbons
 * in each system's map colour, with data pulses racing along them, plus the ~1,900 landing stations.
 * Two draw calls; picking is CPU-side on the densified samples.
 */
import {
  BufferAttribute,
  BufferGeometry,
  DataTexture,
  DoubleSide,
  Group,
  Matrix4,
  Mesh,
  NearestFilter,
  Points,
  RGBAFormat,
  SRGBColorSpace,
  ShaderMaterial,
  Uniform,
  UnsignedByteType,
  Vector3,
} from 'three';
import { latLonToLocal } from '../../astro/astro';
import { RELIEF_GLSL, relief } from '../../globe/relief';
import { type FrameCtx, type Layer, type Pick, toScreen } from '../types';
import { buildRibbons, pickSamples, RIBBON_VERT_GLSL, type RibbonSamples } from '../physio/ribbons';
import type { Cable, Landing } from './data';

const PAL_W = 1024;
const GREY_SUBS = [0x5fd4ff, 0x7aa8ff, 0x9d8cff, 0x4fe3c1, 0x6cc8ff, 0xb08cff];
function hashId(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

const VERT = /* glsl */ `
  ${RELIEF_GLSL}
  ${RIBBON_VERT_GLSL}
  uniform sampler2D uPal;
  uniform float uSel;
  uniform float uHover;
  varying float vCross;
  varying float vDist;
  varying float vHi;
  varying float vDim;
  varying float vSeed;
  varying vec3 vColor;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  void main() {
    vCross = aCross;
    vDist = aDist;
    vSeed = fract(aId * 0.6180339);
    float sel = abs(aId - uSel) < 0.5 ? 1.0 : 0.0;
    float hov = abs(aId - uHover) < 0.5 ? 1.0 : 0.0;
    vHi = max(sel, hov * 0.65);
    vDim = (uSel > -0.5 && sel < 0.5) ? 1.0 : 0.0;
    vColor = texture2D(uPal, vec2((aId + 0.5) / ${PAL_W}.0, 0.5)).rgb;
    // Cables run on the sea floor; draw them on the sea surface (landBlend 0) so they never dive under the relief.
    vec4 wp = ribbonWorld(1.0 + 1.6 * vHi, 0.0);
    vWorldPos = wp.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normalize(position));
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uOpacity;
  varying float vCross;
  varying float vDist;
  varying float vHi;
  varying float vDim;
  varying float vSeed;
  varying vec3 vColor;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  void main() {
    vec3 N = normalize(vWorldNormal);
    vec3 V = normalize(cameraPosition - vWorldPos);
    float limb = smoothstep(0.02, 0.2, max(dot(N, V), 0.0));
    if (limb < 0.004) discard;
    float c = abs(vCross);
    float core = exp(-c * c * 8.0);
    float halo = exp(-c * c * 1.8) * 0.45;
    // Light packets: phase advances with arc length; each system gets its own offset and pace.
    float ph = fract(vDist * 9.0 - uTime * (0.25 + 0.2 * vSeed) + vSeed * 7.0);
    float packet = pow(smoothstep(0.0, 0.94, ph) * (1.0 - smoothstep(0.94, 1.0, ph)), 5.0);
    vec3 col = vColor * (0.95 + 0.6 * vHi) + vec3(1.0) * packet * core * (0.45 + 0.6 * vHi);
    float a = (core * 0.9 + halo * (0.6 + 0.8 * vHi)) * limb * uOpacity * mix(1.0, 0.16, vDim);
    if (a < 0.008) discard;
    gl_FragColor = vec4(col * (1.0 + 0.5 * packet), clamp(a, 0.0, 0.95));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const LP_VERT = /* glsl */ `
  uniform float uPx;
  varying float vFade;
  void main() {
    vec3 n = normalize(position);
    vec4 wp = modelMatrix * vec4(n * 1.0012, 1.0);
    vec3 N = normalize(mat3(modelMatrix) * n);
    vFade = smoothstep(0.02, 0.2, dot(N, normalize(cameraPosition - wp.xyz)));
    gl_PointSize = 4.0 * uPx;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;
const LP_FRAG = /* glsl */ `
  varying float vFade;
  void main() {
    float r = length(gl_PointCoord - 0.5) * 2.0;
    float a = (1.0 - smoothstep(0.35, 1.0, r)) * vFade * 0.85;
    if (a < 0.01) discard;
    gl_FragColor = vec4(vec3(0.85, 0.97, 1.0) * 1.2, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const _w = new Vector3();
const _c = new Vector3();
const _d = new Vector3();
const _inv = new Matrix4();
const _scr = { x: 0, y: 0 };

function sphereCap(pts: Vector3[]) {
  const c = new Vector3();
  for (const p of pts) c.add(p);
  if (c.lengthSq() < 1e-12) return { c: pts[0].clone(), cos: -1 };
  c.normalize();
  let cos = 1;
  for (const p of pts) cos = Math.min(cos, c.dot(p));
  return { c, cos };
}

/** Body-frame unit vector of the ground point under a screen pixel, or null when the ray misses the globe. */
function cursorLocal(x: number, y: number, ctx: FrameCtx) {
  const cam = ctx.camera;
  const d = _d.set((x / ctx.width) * 2 - 1, -(y / ctx.height) * 2 + 1, 0.5).unproject(cam).sub(cam.position).normalize();
  const o = cam.position;
  const b = o.dot(d);
  const disc = b * b - (o.lengthSq() - 1);
  if (disc < 0) return null;
  const t = -b - Math.sqrt(disc);
  if (t < 0) return null;
  return _c.copy(o).addScaledVector(d, t).applyMatrix4(_inv.copy(ctx.earthMatrix).invert()).normalize().clone();
}

export class CableLayer implements Layer {
  id = 'cables';
  visible = false;
  group = new Group();
  cables: Cable[] = [];
  landings: Landing[] = [];
  private mat: ShaderMaterial;
  private lpMat: ShaderMaterial;
  private mesh: Mesh | null = null;
  private samples: RibbonSamples = { lines: [] };
  /** Bounding cap (centre, cos of radius) per sampled line, for cheap hover culling. */
  private caps: { c: Vector3; cos: number }[] = [];
  private pal: DataTexture;
  selIndex = -1;

  constructor(pixelRatio: number) {
    this.group.visible = false;
    this.pal = new DataTexture(new Uint8Array(PAL_W * 4), PAL_W, 1, RGBAFormat, UnsignedByteType);
    this.pal.magFilter = this.pal.minFilter = NearestFilter;
    this.pal.colorSpace = SRGBColorSpace; // TeleGeography hex colours are sRGB
    this.mat = new ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      uniforms: {
        ...relief.uniforms,
        heightMap: new Uniform<DataTexture | null>(null),
        uPal: new Uniform(this.pal),
        uWidth: new Uniform(0.001),
        uClearance: new Uniform(0.0008),
        uSel: new Uniform(-1),
        uHover: new Uniform(-1),
        uTime: new Uniform(0),
        uOpacity: new Uniform(0.9),
      },
    });
    this.lpMat = new ShaderMaterial({
      vertexShader: LP_VERT,
      fragmentShader: LP_FRAG,
      transparent: true,
      depthWrite: false,
      uniforms: { uPx: new Uniform(pixelRatio) },
    });
  }

  setHeightMap(tex: DataTexture) {
    this.mat.uniforms.heightMap.value = tex;
  }

  setData(cables: Cable[], landings: Landing[]) {
    if (cables.length > PAL_W) throw new Error(`${cables.length} cables exceed the ${PAL_W}-entry palette`);
    for (const ch of [...this.group.children]) {
      this.group.remove(ch);
      (ch as Mesh).geometry.dispose();
    }
    this.cables = cables;
    this.landings = landings;
    const buf = this.pal.image.data as Uint8Array;
    cables.forEach((c, i) => {
      // TeleGeography paints ~120 systems its neutral grey; give those a stable hue of their own so neighbours separate.
      const hex = c.color.toLowerCase() === '#939597' ? GREY_SUBS[hashId(c.id) % GREY_SUBS.length] : parseInt(c.color.slice(1), 16);
      buf.set([(hex >> 16) & 255, (hex >> 8) & 255, hex & 255, 255], i * 4);
    });
    this.pal.needsUpdate = true;
    const { geometry, samples } = buildRibbons(
      cables.flatMap((c, i) => c.lines.map((pts) => ({ pts, id: i }))),
      2.0,
    );
    this.samples = samples;
    this.caps = samples.lines.map((ln) => sphereCap(ln.pts));
    this.mesh = new Mesh(geometry, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 9;
    const pos = new Float32Array(landings.length * 3);
    landings.forEach((l, i) => {
      const v = latLonToLocal(l.lat, l.lon, 1);
      pos.set([v.x, v.y, v.z], i * 3);
    });
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(pos, 3));
    const pts = new Points(g, this.lpMat);
    pts.frustumCulled = false;
    pts.renderOrder = 10;
    this.group.add(this.mesh, pts);
  }

  setVisible(v: boolean) {
    this.visible = v;
    this.group.visible = v;
  }

  select(id: string | null) {
    this.selIndex = id ? this.cables.findIndex((c) => c.id === id) : -1;
    this.mat.uniforms.uSel.value = this.selIndex;
  }

  hover(id: string | null) {
    this.mat.uniforms.uHover.value = id ? this.cables.findIndex((c) => c.id === id) : -1;
  }

  update(ctx: FrameCtx) {
    if (!this.group.visible) return;
    const alt = Math.max(0.01, ctx.camera.position.length() - 1);
    this.mat.uniforms.uTime.value = ctx.t;
    this.mat.uniforms.uWidth.value = Math.min(Math.max(alt * 0.0008, 0.00025), 0.0032);
    this.mat.uniforms.uClearance.value = 0.0006 + Math.min(alt * 0.0004, 0.0015);
  }

  private worldOf(v: Vector3, ctx: FrameCtx, out = new Vector3()) {
    return out.copy(v).multiplyScalar(1.0012).applyMatrix4(ctx.earthMatrix);
  }

  pick(x: number, y: number, ctx: FrameCtx, maxPx: number): { pick: Pick; px: number } | null {
    if (!this.visible) return null;
    // Cull lines whose bounding cap is far from the cursor's ground point (or, off the globe, behind the horizon).
    const cur = cursorLocal(x, y, ctx);
    const camL = _c.copy(ctx.camera.position).applyMatrix4(_inv.copy(ctx.earthMatrix).invert());
    const camD = camL.length();
    camL.divideScalar(camD);
    const horizon = Math.acos(Math.min(1, 1 / camD));
    const pickAng = Math.max(0.004, (Math.min(maxPx, 9) / ctx.height) * 1.2 * (camD - 1)); // ≈ px → radians on the ground
    const keep = this.caps.map((cap) => {
      const r = Math.acos(Math.min(1, cap.cos));
      if (cur) return cap.c.dot(cur) > Math.cos(Math.min(Math.PI, r + pickAng));
      return cap.c.dot(camL) > Math.cos(Math.min(Math.PI, horizon + r));
    });
    const r = pickSamples(
      { lines: this.samples.lines.filter((_, i) => keep[i]) },
      x,
      y,
      Math.min(maxPx, 9),
      (v) => toScreen(this.worldOf(v, ctx, _w), ctx, _scr),
      () => true,
    );
    if (!r) return null;
    return { pick: this.cablePick(this.cables[r.id], r.at), px: r.px + 2 };
  }

  cablePick(c: Cable, at?: Vector3): Pick {
    let anchor = at;
    if (!anchor) {
      const line = c.lines.reduce((a, b) => (b.length > a.length ? b : a), c.lines[0]);
      const [lon, lat] = line[Math.floor(line.length / 2)];
      anchor = latLonToLocal(lat, lon, 1);
    }
    const a = anchor.clone();
    return { kind: 'cable', id: `cable:${c.id}`, data: c, world: () => this.worldOf(a, this.ctxNow()) };
  }

  ctxNow: () => FrameCtx = () => {
    throw new Error('CableLayer.ctxNow not wired');
  };
}
