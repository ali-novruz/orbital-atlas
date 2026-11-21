/**
 * NOAA SWPC OVATION aurora nowcast, drawn as glowing volumetric-looking shells on the night side.
 * Input grid: 360 × 181 (geographic lon 0..359, lat −90..90), value = probability of visible aurora (%).
 * Lower shell: green O I 557.7 nm (~110 km); upper shell: red O I 630 nm (~250 km), dimmer.
 */
import {
  AdditiveBlending,
  DataTexture,
  FrontSide,
  Group,
  LinearFilter,
  Mesh,
  RedFormat,
  ShaderMaterial,
  SphereGeometry,
  Uniform,
  UnsignedByteType,
  Vector3,
} from 'three';
import type { AuroraGrid } from '../data/feeds';
import type { FrameCtx, Layer } from './types';

const VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;
const FRAG = /* glsl */ `
  uniform sampler2D grid;
  uniform vec3 sunDir;
  uniform vec3 tint;
  uniform float gain;
  uniform float time;
  uniform float layer; // 0 = green, 1 = red
  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
  }

  void main() {
    float lon = vUv.x * 360.0 - 180.0;
    float lat = vUv.y * 180.0 - 90.0;
    vec2 g = vec2(fract((lon + 360.0) / 360.0 + 0.5 / 360.0), (lat + 90.0 + 0.5) / 181.0);
    float p = texture2D(grid, g).r; // probability 0..1 (byte = % × 2.55)
    // Brightness follows probability; the faint tail (< 4 %) is dropped so the oval reads as a band.
    float v = smoothstep(0.04, 0.6, p) * (0.35 + 0.65 * smoothstep(0.1, 0.5, p));
    if (v < 0.002) discard;
    vec3 N = normalize(vWorldNormal);
    vec3 V = normalize(cameraPosition - vWorldPos);
    float night = smoothstep(0.12, -0.12, dot(N, normalize(sunDir)));
    // Fine curtains drifting along the oval, broken by slow large-scale folds.
    float fine = noise(vec2(lon * 3.0 + time * 0.6, lat * 0.6 + time * 0.1 + layer * 7.0));
    float folds = noise(vec2(lon * 0.18 - time * 0.04, lat * 0.25 + layer * 3.0));
    float rays = 0.55 + 0.45 * fine;
    float limb = 1.0 / max(abs(dot(N, V)), 0.35); // longer path through the shell near the limb
    float a = v * rays * (0.45 + 0.75 * folds) * night * min(limb, 2.6) * gain;
    gl_FragColor = vec4(tint * a, 1.0);
  }
`;

export class AuroraLayer implements Layer {
  id = 'aurora';
  visible = true;
  group = new Group();
  tex: DataTexture;
  private mats: ShaderMaterial[] = [];
  data: AuroraGrid | null = null;
  /** Hemispheric maximum probability (%) for the UI. */
  maxNorth = 0;
  maxSouth = 0;

  constructor() {
    this.tex = new DataTexture(new Uint8Array(360 * 181), 360, 181, RedFormat, UnsignedByteType);
    this.tex.magFilter = LinearFilter;
    this.tex.minFilter = LinearFilter;
    const shells: [number, Vector3, number, number][] = [
      [1.0175, new Vector3(0.25, 1.0, 0.45), 0.42, 0],
      [1.03, new Vector3(0.9, 0.18, 0.4), 0.12, 1],
    ];
    for (const [r, tint, gain, layer] of shells) {
      const mat = new ShaderMaterial({
        vertexShader: VERT,
        fragmentShader: FRAG,
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        side: FrontSide,
        uniforms: {
          grid: new Uniform(this.tex),
          sunDir: new Uniform(new Vector3(1, 0, 0)),
          tint: new Uniform(tint),
          gain: new Uniform(gain),
          time: new Uniform(0),
          layer: new Uniform(layer),
        },
      });
      const m = new Mesh(new SphereGeometry(r, 256, 128), mat);
      m.renderOrder = 6;
      this.mats.push(mat);
      this.group.add(m);
    }
  }

  setData(d: AuroraGrid) {
    this.data = d;
    const buf = this.tex.image.data as Uint8Array;
    let mn = 0;
    let ms = 0;
    for (let i = 0; i < d.grid.length; i++) {
      const v = d.grid[i];
      buf[i] = Math.min(255, Math.round(v * 2.55));
      const lat = Math.floor(i / 360) - 90;
      if (lat > 0) mn = Math.max(mn, v);
      else ms = Math.max(ms, v);
    }
    this.maxNorth = mn;
    this.maxSouth = ms;
    this.tex.needsUpdate = true;
  }

  setVisible(v: boolean) {
    this.visible = v;
    this.group.visible = v;
  }

  update(ctx: FrameCtx) {
    for (const m of this.mats) {
      m.uniforms.sunDir.value.copy(ctx.sunDir);
      m.uniforms.time.value = ctx.t;
    }
  }
}
