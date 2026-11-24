/**
 * Single-scattering atmosphere (Rayleigh + Mie), ray-marched on a shell around the planet.
 *
 * Units: Earth radius = 1. Atmosphere top at 1 + ATM_HEIGHT. The real atmosphere is ~0.016 R thick
 * with an 8 km Rayleigh scale height; both are mildly exaggerated so the limb reads at globe scale,
 * and the scattering coefficients are divided by the same factor so optical depth stays physical.
 * Rendered additively on a back-faced shell (works with the camera inside or outside), with depth
 * test off. Pixels covered by terrain are stencilled out: the terrain integrates the same in-scatter only up to
 * the real (displaced) surface, so mountains on the horizon cut a true silhouette into the limb glow.
 */
import { AdditiveBlending, BackSide, KeepStencilOp, Mesh, NotEqualStencilFunc, ShaderMaterial, SphereGeometry, Uniform, Vector3 } from 'three';

/** Stencil value written by the terrain: the sky shell skips those pixels (the terrain adds its own in-scatter). */
export const TERRAIN_STENCIL = 1;

const EXAG = 1.7;
export const ATM_HEIGHT = (100 / 6371) * EXAG;

const VERT = /* glsl */ `
  varying vec3 vWorldPos;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

/**
 * Single-scattering in-scatter along a view ray segment [t0, t1] (world space, planet at the origin).
 * Shared by the sky shell and by the terrain, which integrates only up to the actual mountain so peaks stand out
 * against the limb glow. Define ATM_VIEW_STEPS / ATM_LIGHT_STEPS before including.
 */
export const SCATTER_GLSL = /* glsl */ `
  uniform float Rp;          // planet radius
  uniform float Ra;          // atmosphere radius
  uniform vec3 betaR;        // Rayleigh scattering (per unit length)
  uniform float betaM;       // Mie scattering
  uniform vec3 betaO;        // ozone absorption (Chappuis band), on the Rayleigh density profile
  uniform float Hr;          // scale heights
  uniform float Hm;
  uniform float g;           // Mie anisotropy
  uniform float sunIntensity;

  vec2 raySphere(vec3 ro, vec3 rd, float r) {
    float b = dot(ro, rd);
    float c = dot(ro, ro) - r * r;
    float h = b * b - c;
    if (h < 0.0) return vec2(1e9, -1e9);
    h = sqrt(h);
    return vec2(-b - h, -b + h);
  }

  vec3 inscatter(vec3 ro, vec3 rd, float t0, float t1, vec3 L) {
    const float PI = 3.14159265;
    float ds = (t1 - t0) / float(ATM_VIEW_STEPS);
    float mu = dot(rd, L);
    float phaseR = 3.0 / (16.0 * PI) * (1.0 + mu * mu);
    float g2 = g * g;
    float phaseM = 3.0 / (8.0 * PI) * ((1.0 - g2) * (1.0 + mu * mu)) / ((2.0 + g2) * pow(1.0 + g2 - 2.0 * g * mu, 1.5));
    vec3 sumR = vec3(0.0);
    vec3 sumM = vec3(0.0);
    float odR = 0.0;
    float odM = 0.0;
    for (int i = 0; i < ATM_VIEW_STEPS; i++) {
      vec3 p = ro + rd * (t0 + (float(i) + 0.5) * ds);
      float h = max(length(p) - Rp, 0.0);
      float dR = exp(-h / Hr) * ds;
      float dM = exp(-h / Hm) * ds;
      odR += dR;
      odM += dM;
      // Planet shadow: the point is in the cylinder behind the planet.
      float pL = dot(p, L);
      if (pL < 0.0 && dot(p, p) - pL * pL < Rp * Rp) continue;
      vec2 tl = raySphere(p, L, Ra);
      float dsl = tl.y / float(ATM_LIGHT_STEPS);
      float odRl = 0.0;
      float odMl = 0.0;
      for (int j = 0; j < ATM_LIGHT_STEPS; j++) {
        vec3 q = p + L * ((float(j) + 0.5) * dsl);
        float hl = max(length(q) - Rp, 0.0);
        odRl += exp(-hl / Hr) * dsl;
        odMl += exp(-hl / Hm) * dsl;
      }
      vec3 tau = (betaR + betaO) * (odR + odRl) + betaM * 1.1 * (odM + odMl);
      vec3 att = exp(-tau);
      sumR += dR * att;
      sumM += dM * att;
    }
    return sunIntensity * (sumR * betaR * phaseR + sumM * betaM * phaseM);
  }
`;

const FRAG = /* glsl */ `
  #define ATM_VIEW_STEPS 16
  #define ATM_LIGHT_STEPS 6
  uniform vec3 sunDir;
  varying vec3 vWorldPos;
  ${SCATTER_GLSL}

  void main() {
    vec3 ro = cameraPosition;
    vec3 rd = normalize(vWorldPos - cameraPosition);
    vec2 ta = raySphere(ro, rd, Ra);
    if (ta.x > ta.y) discard;
    float t0 = max(ta.x, 0.0);
    float t1 = ta.y;
    vec2 tp = raySphere(ro, rd, Rp);
    bool hitsPlanet = tp.x < tp.y && tp.x > 0.0;
    if (hitsPlanet) t1 = min(t1, tp.x);
    if (t1 <= t0) discard;

    vec3 L = normalize(sunDir);
    vec3 col = inscatter(ro, rd, t0, t1, L);
    // Airglow: thin green (557.7 nm O I) band ~95 km up, visible on the night limb.
    vec3 pMid = ro + rd * max(dot(-ro, rd), t0);
    float hMid = length(pMid) - Rp;
    float band = exp(-pow((hMid - Ra * 0.0 - (Ra - Rp) * 0.55) / ((Ra - Rp) * 0.16), 2.0));
    float nightSide = smoothstep(0.1, -0.2, dot(normalize(pMid), L));
    col += vec3(0.06, 0.30, 0.14) * 0.045 * band * nightSide * float(!hitsPlanet);
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export class Atmosphere {
  mesh: Mesh;
  material: ShaderMaterial;

  constructor() {
    const Rp = 1.0;
    const Ra = 1.0 + ATM_HEIGHT;
    const unit = 6.371e6; // metres per scene unit
    this.material = new ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      side: BackSide,
      transparent: true,
      blending: AdditiveBlending,
      depthWrite: false,
      depthTest: false,
      stencilWrite: true, // enables the stencil test (three); the write mask below keeps the buffer untouched
      stencilWriteMask: 0,
      stencilRef: TERRAIN_STENCIL,
      stencilFunc: NotEqualStencilFunc,
      stencilFail: KeepStencilOp,
      stencilZFail: KeepStencilOp,
      stencilZPass: KeepStencilOp,
      uniforms: {
        sunDir: new Uniform(new Vector3(1, 0, 0)),
        Rp: new Uniform(Rp),
        Ra: new Uniform(Ra),
        betaR: new Uniform(new Vector3(5.8e-6, 13.5e-6, 33.1e-6).multiplyScalar(unit / EXAG)),
        betaM: new Uniform((21e-6 * unit) / EXAG),
        // Ozone keeps long grazing paths (twilight, low flights) blue instead of olive-green. Peak-density
        // coefficients (Bruneton) x ~2 for the ozone column relative to the Rayleigh column.
        betaO: new Uniform(new Vector3(1.3e-6, 3.76e-6, 0.17e-6).multiplyScalar(unit / EXAG)),
        Hr: new Uniform((8000 / unit) * EXAG),
        Hm: new Uniform((1200 / unit) * EXAG),
        g: new Uniform(0.76),
        sunIntensity: new Uniform(5),
      },
    });
    this.mesh = new Mesh(new SphereGeometry(Ra, 128, 64), this.material);
    this.mesh.renderOrder = 5;
    this.mesh.frustumCulled = false;
  }

  /** Scattering uniforms (shared objects) for other shaders that include SCATTER_GLSL. */
  get scatterUniforms() {
    const u = this.material.uniforms;
    return { Rp: u.Rp, Ra: u.Ra, betaR: u.betaR, betaM: u.betaM, betaO: u.betaO, Hr: u.Hr, Hm: u.Hm, g: u.g, sunIntensity: u.sunIntensity };
  }

  update(sunDir: Vector3) {
    this.material.uniforms.sunDir.value.copy(sunDir);
  }
}
