/**
 * Tectonic plate boundaries layer — real PB2002 scientific dataset (Peter Bird, 2003).
 *
 * Renders all 52 plate boundaries (convergent/subduction, divergent/ridge-rift, transform)
 * in a single draw call as tangent-plane luminous ribbon strips that conform tightly to the
 * 3D ETOPO 2022 displaced Earth relief (including live 1×–12× exaggeration).
 *
 * Colour language is tuned to harmonize with the magma/amber earthquake layer so seismic belts
 * (Ring of Fire, Alpine–Himalayan–Caucasus belt, Mid-Atlantic Ridge, East African Rift) read
 * immediately as one coherent geophysical system.
 */
import {
  BufferAttribute,
  BufferGeometry,
  DataTexture,
  DoubleSide,
  Group,
  Mesh,
  ShaderMaterial,
  Uniform,
  Vector3,
} from 'three';
import { DEG, latLonToLocal } from '../astro/astro';
import { RELIEF_GLSL, relief } from '../globe/relief';
import type { FrameCtx, Layer } from './types';

export interface TectonicPolyline {
  /** 0 = convergent/subduction, 1 = divergent/ridge-rift, 2 = transform */
  t: number;
  /** PB2002 plate pair code, e.g. "PA-NA", "EU-IN" */
  b: string;
  /** [lonDeg, latDeg] vertices */
  c: [number, number][];
}

export interface TectonicData {
  source: string;
  plateCount: number;
  types: string[];
  polylines: TectonicPolyline[];
}

export const TECTONIC_TYPES = [
  { id: 'convergent', color: '#ff6842' },
  { id: 'divergent', color: '#f4ab4e' },
  { id: 'transform', color: '#e8876d' },
] as const;

const MAX_STEP_RAD = 0.34 * DEG; // ~38 km max chord so ribbons hug sphere + 3D relief smoothly

const VERT = /* glsl */ `
  ${RELIEF_GLSL}
  uniform sampler2D heightMap;
  uniform float uWidth;
  uniform float uClearance;
  uniform vec3 uTypeVis;
  attribute vec3 aSideVec;
  attribute float aCross;
  attribute float aType;
  attribute float aDist;
  attribute float aEnd;
  varying float vCross;
  varying float vType;
  varying float vDist;
  varying float vEnd;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;

  void main() {
    vCross = aCross;
    vType = aType;
    vDist = aDist;
    vEnd = aEnd;

    float vis = aType < 0.5 ? uTypeVis.x : (aType < 1.5 ? uTypeVis.y : uTypeVis.z);
    vec3 n = normalize(position);
    vec2 huv = eqUv(n);
    // Conform closely to the real 3D displaced ETOPO terrain while blending the dilated lift so ribbons
    // glide smoothly over steep Himalayan/Andean ridges without sinking behind peaks even at 12x relief.
    float hExact = max(textureLod(heightMap, huv, 0.5).r, 0.0) * uReliefScale;
    float hLift = terrainLift(n);
    float h = mix(hExact, max(hExact, hLift), 0.72);
    float r = 1.0 + h + uClearance;

    // Convergent/subduction belts are slightly bolder; ridges & transforms finer and more delicate.
    float typeW = aType < 0.5 ? 1.25 : (aType < 1.5 ? 0.94 : 0.85);
    vec3 p = n * r + aSideVec * (uWidth * typeW);
    if (vis < 0.5) p = vec3(0.0);

    vec4 wp = modelMatrix * vec4(p, 1.0);
    vWorldPos = wp.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * n);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const FRAG = /* glsl */ `
  uniform float uTime;
  uniform vec3 uSunDir;
  varying float vCross;
  varying float vType;
  varying float vDist;
  varying float vEnd;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;

  void main() {
    vec3 N = normalize(vWorldNormal);
    vec3 V = normalize(cameraPosition - vWorldPos);
    float ndv = max(dot(N, V), 0.0);
    // Fade gracefully toward the horizon limb so fault lines never pile up into harsh edges.
    float limb = smoothstep(0.03, 0.28, ndv);
    if (limb < 0.004) discard;

    float c = abs(vCross);
    float core = exp(-c * c * 28.0);
    float halo = exp(-c * c * 3.4) * 0.45;

    // Real PB2002 fault-mechanics palette harmonizing with the magma/sodium earthquake layer:
    //  0 convergent / subduction : warm ember-coral core + deep volcanic halo
    //  1 divergent  / ridge-rift : luminous molten gold-amber
    //  2 transform  / strike-slip: refined copper-rose with a delicate segmented cadence
    vec3 coreCol;
    vec3 haloCol;
    float pattern = 1.0;
    float intensity = 1.0;

    if (vType < 0.5) {
      coreCol = vec3(1.0, 0.58, 0.36);
      haloCol = vec3(0.96, 0.24, 0.12);
      intensity = 1.12;
    } else if (vType < 1.5) {
      coreCol = vec3(1.0, 0.80, 0.44);
      haloCol = vec3(0.86, 0.44, 0.14);
      intensity = 0.96;
    } else {
      coreCol = vec3(0.98, 0.64, 0.50);
      haloCol = vec3(0.76, 0.30, 0.24);
      // Subtle strike-slip cadence so transform faults remain distinct without looking dashed/noisy.
      pattern = 0.58 + 0.42 * smoothstep(-0.25, 0.25, sin(vDist * 175.0));
      intensity = 0.88;
    }

    // Subtle slow organic pulse along the crustal seam.
    float pulse = 0.90 + 0.10 * sin(vDist * 14.0 - uTime * 0.65);

    // Day/night adaptive contrast: crisp over bright clouds/deserts in daylight, warm ember glow at night.
    float mu = dot(N, normalize(uSunDir));
    float dayness = smoothstep(-0.15, 0.25, mu);
    float endFade = smoothstep(0.0, 0.08, vEnd);

    float alpha = clamp((core * 0.92 + halo * 0.58) * pattern * limb * endFade * mix(0.84, 0.92, dayness), 0.0, 0.96);
    if (alpha < 0.008) discard;

    // Slightly warmer HDR core on night side (gently catches bloom), crisp rich seam on day side
    // so it remains clearly legible over snow peaks, deserts and bright clouds.
    float hdr = mix(1.42, 1.18, dayness) * intensity * pulse;
    vec3 col = mix(haloCol, coreCol, smoothstep(0.08, 0.70, core)) * hdr;
    // Whisper-thin dark volcanic contrast under the bright core on sunlit surfaces so snow/clouds don't wash it out.
    float rimDark = smoothstep(0.16, 0.48, c) * (1.0 - smoothstep(0.48, 0.92, c)) * dayness * 0.44;
    col *= (1.0 - rimDark);

    gl_FragColor = vec4(col, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export class TectonicLayer implements Layer {
  id = 'tectonics';
  visible = false;
  group = new Group();
  plateCount = 0;
  typeVisible = [true, true, true];
  private mesh: Mesh | null = null;
  private mat: ShaderMaterial;

  constructor() {
    this.group.visible = false;
    this.mat = new ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      side: DoubleSide,
      uniforms: {
        ...relief.uniforms,
        heightMap: new Uniform<DataTexture | null>(null),
        uTime: new Uniform(0),
        uSunDir: new Uniform(new Vector3(1, 0, 0)),
        uWidth: new Uniform(0.0045),
        uClearance: new Uniform(0.0018),
        uTypeVis: new Uniform(new Vector3(1, 1, 1)),
      },
    });
  }

  setHeightMap(tex: DataTexture) {
    this.mat.uniforms.heightMap.value = tex;
  }

  setData(data: TectonicData) {
    this.plateCount = data.plateCount;
    const positions: number[] = [];
    const sideVecs: number[] = [];
    const crosses: number[] = [];
    const types: number[] = [];
    const dists: number[] = [];
    const ends: number[] = [];
    const indices: number[] = [];

    const a = new Vector3();
    const b = new Vector3();
    const tmp = new Vector3();
    const tan = new Vector3();
    const side = new Vector3();
    const axisFallback = new Vector3(1, 0, 0);

    let vBase = 0;

    for (const pl of data.polylines) {
      if (pl.c.length < 2) continue;

      // Densify polyline along great-circle arcs so segments track Earth curvature and terrain relief cleanly.
      const pts: Vector3[] = [];
      const arc: number[] = [];
      let totalLen = 0;

      for (let i = 0; i < pl.c.length; i++) {
        const [lon, lat] = pl.c[i];
        const cur = latLonToLocal(lat, lon, 1);
        if (i === 0) {
          pts.push(cur);
          arc.push(0);
          continue;
        }
        const prev = pts[pts.length - 1];
        const dot = Math.max(-1, Math.min(1, prev.dot(cur)));
        const ang = Math.acos(dot);
        if (ang < 1e-6) continue;
        const steps = Math.max(1, Math.ceil(ang / MAX_STEP_RAD));
        for (let s = 1; s <= steps; s++) {
          const f = s / steps;
          const p = prev.clone().lerp(cur, f).normalize();
          totalLen += ang / steps;
          pts.push(p);
          arc.push(totalLen);
        }
      }

      const m = pts.length;
      if (m < 2 || totalLen < 1e-5) continue;

      for (let i = 0; i < m; i++) {
        const n = pts[i];
        if (i === 0) tan.copy(pts[1]).sub(n);
        else if (i === m - 1) tan.copy(n).sub(pts[m - 2]);
        else {
          a.copy(pts[i + 1]).sub(n);
          b.copy(n).sub(pts[i - 1]);
          tan.copy(a.normalize()).add(b.normalize());
        }
        // Project tangent onto the local tangent plane
        tan.addScaledVector(n, -tan.dot(n));
        if (tan.lengthSq() < 1e-10) {
          tan.crossVectors(Math.abs(n.y) > 0.95 ? axisFallback : tmp.set(0, 1, 0), n);
        }
        tan.normalize();
        side.crossVectors(n, tan).normalize();

        // Smooth endpoint taper for clean joins
        const endDist = Math.min(arc[i], totalLen - arc[i]);
        const endK = Math.min(1, endDist / Math.min(0.012, totalLen * 0.35));

        for (const sgn of [-1, 1]) {
          positions.push(n.x, n.y, n.z);
          sideVecs.push(side.x * sgn, side.y * sgn, side.z * sgn);
          crosses.push(sgn);
          types.push(pl.t);
          dists.push(arc[i]);
          ends.push(endK);
        }

        if (i < m - 1) {
          const i0 = vBase + i * 2;
          indices.push(i0, i0 + 1, i0 + 2, i0 + 1, i0 + 3, i0 + 2);
        }
      }
      vBase += m * 2;
    }

    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
    geo.setAttribute('aSideVec', new BufferAttribute(new Float32Array(sideVecs), 3));
    geo.setAttribute('aCross', new BufferAttribute(new Float32Array(crosses), 1));
    geo.setAttribute('aType', new BufferAttribute(new Float32Array(types), 1));
    geo.setAttribute('aDist', new BufferAttribute(new Float32Array(dists), 1));
    geo.setAttribute('aEnd', new BufferAttribute(new Float32Array(ends), 1));
    geo.setIndex(indices);

    if (this.mesh) {
      this.group.remove(this.mesh);
      this.mesh.geometry.dispose();
    }
    this.mesh = new Mesh(geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 8; // above terrain & clouds, right beneath earthquake discs (renderOrder 10)
    this.group.add(this.mesh);
  }

  setVisible(v: boolean) {
    this.visible = v;
    this.group.visible = v;
  }

  setTypeVisible(index: number, v: boolean) {
    this.typeVisible[index] = v;
    const tv = this.mat.uniforms.uTypeVis.value as Vector3;
    tv.set(this.typeVisible[0] ? 1 : 0, this.typeVisible[1] ? 1 : 0, this.typeVisible[2] ? 1 : 0);
  }

  update(ctx: FrameCtx) {
    if (!this.group.visible) return;
    this.mat.uniforms.uTime.value = ctx.t;
    (this.mat.uniforms.uSunDir.value as Vector3).copy(ctx.sunDir);
    // Keep ribbon crisp from full-globe orbit down to close-up mountain flyovers.
    const alt = Math.max(0.02, ctx.camera.position.length() - 1);
    this.mat.uniforms.uWidth.value = Math.min(Math.max(alt * 0.0025, 0.00105), 0.0078);
    this.mat.uniforms.uClearance.value = 0.00095 + Math.min(alt * 0.0008, 0.0028);
  }
}
