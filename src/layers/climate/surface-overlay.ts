/**
 * Relief-draped thematic surface overlay for indexed scientific rasters (Köppen-Geiger & Biomes).
 *
 * Renders an 8-bit indexed equirectangular PNG (0 = ocean/transparent, 1..N = class ID) via a 256×1 RGBA
 * lookup palette with NearestFilter (zero color bleeding across class boundaries), subtle cartographic
 * border lines between adjacent classes, relief displacement matching ETOPO 2022, day/night shading balance,
 * user opacity control, and per-class/group highlight filtering.
 *
 * Keeps the decoded Uint8Array pixel grid in CPU memory for O(1) coordinate sampling on globe clicks.
 */
import {
  ClampToEdgeWrapping,
  DataTexture,
  FrontSide,
  Group,
  Mesh,
  NearestFilter,
  RedFormat,
  RepeatWrapping,
  RGBAFormat,
  ShaderMaterial,
  SphereGeometry,
  Uniform,
  UnsignedByteType,
  Vector2,
  Vector3,
} from 'three';
import { CUT_GLSL, cutUniforms } from '../../globe/interior';
import { RELIEF_GLSL, relief } from '../../globe/relief';
import type { FrameCtx, Layer } from '../types';
import { hexToRgb } from './catalog';

const VERT = /* glsl */ `
  ${RELIEF_GLSL}
  uniform sampler2D heightMap;
  uniform float uClearance;
  varying vec3 vBody;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  void main() {
    vec3 n = normalize(position);
    vec2 huv = eqUv(n);
    float hExact = max(textureLod(heightMap, huv, 1.0).r, 0.0);
    float hSoft = max(textureLod(heightMap, huv, 3.0).r, 0.0);
    float h = max(hExact, hSoft * 0.92) * uReliefScale;
    vBody = n;
    vec4 wp = modelMatrix * vec4(n * (1.0 + h + uClearance), 1.0);
    vWorldPos = wp.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * n);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const FRAG = /* glsl */ `
  ${RELIEF_GLSL}
  ${CUT_GLSL}
  uniform sampler2D uIndexMap;
  uniform sampler2D uPalette;
  uniform vec2 uTexel;
  uniform float uOpacity;
  uniform vec3 uSunDir;
  varying vec3 vBody;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;

  float readCls(vec2 ruv) {
    return floor(texture2D(uIndexMap, vec2(fract(ruv.x), clamp(ruv.y, 0.0005, 0.9995))).r * 255.0 + 0.5);
  }

  void main() {
    if (inCut(vBody)) discard;
    vec3 n = normalize(vBody);
    vec2 uv = eqUv(n);
    vec2 ruv = vec2(uv.x, 1.0 - uv.y);

    float cls = readCls(ruv);
    if (cls < 0.5) discard;

    vec4 pal = texture2D(uPalette, vec2((cls + 0.5) / 256.0, 0.5));
    if (pal.a < 0.01) discard;

    // Subtle crisp cartographic edge between neighboring classes
    float cL = readCls(ruv + vec2(-uTexel.x, 0.0));
    float cR = readCls(ruv + vec2( uTexel.x, 0.0));
    float cU = readCls(ruv + vec2(0.0, -uTexel.y));
    float cD = readCls(ruv + vec2(0.0,  uTexel.y));
    float diff = (abs(cls - cL) > 0.5 || abs(cls - cR) > 0.5 || abs(cls - cU) > 0.5 || abs(cls - cD) > 0.5) ? 1.0 : 0.0;

    vec3 N = normalize(vWorldNormal);
    vec3 V = normalize(cameraPosition - vWorldPos);
    float ndv = max(dot(N, V), 0.0);
    float limb = smoothstep(0.01, 0.16, ndv);
    if (limb < 0.005) discard;

    float mu = dot(N, normalize(uSunDir));
    float day = smoothstep(-0.22, 0.25, mu);

    // Gentle cartographic tone: softens neon saturation on the night side, keeps boundaries crisp
    vec3 col = pal.rgb * mix(1.0, 0.78, diff * 0.65);
    col *= mix(0.42, 1.02, day);

    // Highlighted items (pal.a == 1) stay clear; dimmed items (pal.a < 0.4) drop gently back
    float alpha = uOpacity * pal.a * limb * mix(0.75, 1.0, day);
    if (diff > 0.5 && pal.a > 0.5) alpha = min(0.92, alpha + 0.08 * uOpacity);
    if (alpha < 0.008) discard;

    gl_FragColor = vec4(col, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export interface PaletteEntry {
  id: number;
  color: string;
}

export class ThematicOverlayLayer implements Layer {
  visible = false;
  group = new Group();
  status: 'idle' | 'loading' | 'ready' | 'error' = 'idle';
  error: string | null = null;
  opacity: number;

  private grid: Uint8Array | null = null;
  private gridW = 0;
  private gridH = 0;
  private indexTex: DataTexture | null = null;
  private paletteTex: DataTexture;
  private paletteBuf: Uint8Array;
  private baseColors = new Map<number, [number, number, number]>();
  private mat: ShaderMaterial;
  private mesh: Mesh;
  private loadP: Promise<void> | null = null;

  constructor(
    public id: string,
    private assetUrl: string,
    entries: PaletteEntry[],
    defaultOpacity = 0.56,
    renderOrder = 3,
  ) {
    this.opacity = defaultOpacity;
    this.group.visible = false;
    this.paletteBuf = new Uint8Array(256 * 4);
    for (const e of entries) {
      this.baseColors.set(e.id, hexToRgb(e.color));
    }
    this.paletteTex = new DataTexture(this.paletteBuf, 256, 1, RGBAFormat, UnsignedByteType);
    this.paletteTex.magFilter = NearestFilter;
    this.paletteTex.minFilter = NearestFilter;
    this.paletteTex.wrapS = ClampToEdgeWrapping;
    this.paletteTex.wrapT = ClampToEdgeWrapping;
    this.applyFilter(null, null);

    // 1x1 empty placeholder until raster loads
    const empty = new DataTexture(new Uint8Array(1), 1, 1, RedFormat, UnsignedByteType);
    empty.magFilter = NearestFilter;
    empty.minFilter = NearestFilter;
    empty.needsUpdate = true;

    this.mat = new ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -2,
      side: FrontSide,
      uniforms: {
        ...relief.uniforms,
        ...cutUniforms,
        heightMap: new Uniform<DataTexture | null>(null),
        uIndexMap: new Uniform<DataTexture>(empty),
        uPalette: new Uniform<DataTexture>(this.paletteTex),
        uTexel: new Uniform(new Vector2(1 / 1800, 1 / 900)),
        uClearance: new Uniform(0.0014),
        uOpacity: new Uniform(defaultOpacity),
        uSunDir: new Uniform(new Vector3(1, 0, 0)),
      },
    });

    this.mesh = new Mesh(new SphereGeometry(1, 256, 128), this.mat);
    this.mesh.renderOrder = renderOrder;
    this.mesh.frustumCulled = false;
    this.group.add(this.mesh);
  }

  setHeightMap(tex: DataTexture) {
    this.mat.uniforms.heightMap.value = tex;
  }

  setVisible(v: boolean) {
    this.visible = v;
    this.group.visible = v;
  }

  setOpacity(v: number) {
    this.opacity = Math.max(0.1, Math.min(0.95, v));
    this.mat.uniforms.uOpacity.value = this.opacity;
  }

  /**
   * Filter or highlight specific class IDs.
   * - allowed == null: all classes shown at full weight (unless hoverId focuses one)
   * - allowed == Set: classes in set at full weight, others dimmed softly so geography context remains
   */
  applyFilter(allowed: Set<number> | null, focusId: number | null) {
    const b = this.paletteBuf;
    b.fill(0);
    for (const [id, [r, g, bl]] of this.baseColors) {
      if (id <= 0 || id > 255) continue;
      let a = 255;
      if (focusId !== null) {
        a = id === focusId ? 255 : 42;
      } else if (allowed !== null) {
        a = allowed.has(id) ? 255 : 36;
      }
      const o = id * 4;
      b[o] = r;
      b[o + 1] = g;
      b[o + 2] = bl;
      b[o + 3] = a;
    }
    this.paletteTex.needsUpdate = true;
  }

  ensure(): Promise<void> {
    if (this.status === 'ready') return Promise.resolve();
    if (this.loadP) return this.loadP;
    this.status = 'loading';
    this.error = null;
    this.loadP = fetch(this.assetUrl)
      .then((r) => {
        if (!r.ok) throw new Error(`${r.status} loading ${this.assetUrl}`);
        return r.blob();
      })
      .then((blob) => createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }))
      .then((bmp) => {
        const w = bmp.width;
        const h = bmp.height;
        const cv = document.createElement('canvas');
        cv.width = w;
        cv.height = h;
        const ctx = cv.getContext('2d', { willReadFrequently: true })!;
        ctx.drawImage(bmp, 0, 0);
        bmp.close();
        const rgba = ctx.getImageData(0, 0, w, h).data;
        const idx = new Uint8Array(w * h);
        for (let i = 0; i < idx.length; i++) idx[i] = rgba[i * 4];
        this.grid = idx;
        this.gridW = w;
        this.gridH = h;
        const tex = new DataTexture(idx, w, h, RedFormat, UnsignedByteType);
        tex.magFilter = NearestFilter;
        tex.minFilter = NearestFilter;
        tex.wrapS = RepeatWrapping;
        tex.wrapT = ClampToEdgeWrapping;
        tex.flipY = false;
        tex.generateMipmaps = false;
        tex.needsUpdate = true;
        if (this.indexTex) this.indexTex.dispose();
        this.indexTex = tex;
        this.mat.uniforms.uIndexMap.value = tex;
        (this.mat.uniforms.uTexel.value as Vector2).set(1 / w, 1 / h);
        this.status = 'ready';
      })
      .catch((e: Error) => {
        this.status = 'error';
        this.error = e.message;
        this.loadP = null;
        throw e;
      });
    return this.loadP;
  }

  /** Instant O(1) lookup of class ID (0 = ocean/nodata) at geographic (lat, lon) in degrees. */
  sampleAt(lat: number, lon: number): number {
    if (!this.grid || !this.gridW || !this.gridH) return 0;
    const x = Math.max(0, Math.min(this.gridW - 1, Math.floor((((lon + 180) % 360 + 360) % 360) / 360 * this.gridW)));
    const y = Math.max(0, Math.min(this.gridH - 1, Math.floor(((90 - lat) / 180) * this.gridH)));
    return this.grid[y * this.gridW + x];
  }

  update(ctx: FrameCtx) {
    if (!this.group.visible) return;
    const alt = Math.max(0.02, ctx.camera.position.length() - 1);
    (this.mat.uniforms.uSunDir.value as Vector3).copy(ctx.sunDir);
    // Keep overlay crisp above ETOPO terrain without colliding with clouds (r = 1.0065)
    this.mat.uniforms.uClearance.value = Math.min(0.0028, 0.001 + alt * 0.00055);
  }
}
