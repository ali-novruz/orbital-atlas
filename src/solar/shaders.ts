/**
 * Solar System shaders. All lighting is done in VIEW space: three.js builds modelViewMatrix on the CPU in float64,
 * so view-space positions stay precise even when a planet sits 700 000 units from the origin (real scale) —
 * world-space positions would lose metres-to-kilometres in float32. Logarithmic depth (renderer option) keeps the
 * 10⁻³ … 10⁷ unit range of one frame free of z-fighting.
 */

import { CUT_GLSL } from './interior';

const LOGDEPTH_VS_PARS = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
`;

const NOISE3D_GLSL = /* glsl */ `
float hash31(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}
float vnoise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  float n000 = hash31(i + vec3(0.0, 0.0, 0.0));
  float n100 = hash31(i + vec3(1.0, 0.0, 0.0));
  float n010 = hash31(i + vec3(0.0, 1.0, 0.0));
  float n110 = hash31(i + vec3(1.0, 1.0, 0.0));
  float n001 = hash31(i + vec3(0.0, 0.0, 1.0));
  float n101 = hash31(i + vec3(1.0, 0.0, 1.0));
  float n011 = hash31(i + vec3(0.0, 1.0, 1.0));
  float n111 = hash31(i + vec3(1.0, 1.0, 1.0));
  return mix(
    mix(mix(n000, n100, f.x), mix(n010, n110, f.x), f.y),
    mix(mix(n001, n101, f.x), mix(n011, n111, f.x), f.y),
    f.z
  );
}
float fbm3(vec3 p) {
  float s = 0.0;
  float a = 0.52;
  for (int k = 0; k < 4; k++) {
    s += a * vnoise(p);
    p = p * 2.07 + vec3(13.1, 7.7, 5.3);
    a *= 0.5;
  }
  return s;
}
`;

export const PLANET_VS = /* glsl */ `
${LOGDEPTH_VS_PARS}
varying vec3 vV;
varying vec3 vN;
varying vec2 vUv;
varying vec3 vLocal;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vV = mv.xyz;
  vN = normalize(normalMatrix * normal);
  vUv = uv;
  vLocal = normalize(position);
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}
`;

/**
 * Lambert surface + optional ring shadow (ray to the Sun through the ring plane, ring opacity from the ring strip)
 * + optional eclipse by another sphere (a moon in its planet's shadow) + forward-scattering atmosphere rim.
 */
export const PLANET_FS = /* glsl */ `
#include <logdepthbuf_pars_fragment>
uniform sampler2D map;
uniform float hasMap;
uniform vec3 baseColor;
uniform vec3 sunV;
uniform float ambient;
uniform vec3 atmoColor;
uniform float atmo;
uniform float hasRing;
uniform sampler2D ringMap;
uniform vec3 ringC;
uniform vec3 ringN;
uniform float ringIn;
uniform float ringOut;
uniform vec4 occluder; // xyz view-space centre, w radius (w = 0: none)
uniform float cloudMode; // 1: map.r is cloud cover → alpha
varying vec3 vV;
varying vec3 vN;
varying vec2 vUv;
varying vec3 vLocal;
${CUT_GLSL}
void main() {
  if (inCut(vLocal)) discard;
  #include <logdepthbuf_fragment>
  vec3 N = normalize(vN);
  vec3 L = normalize(sunV - vV);
  vec3 V = normalize(-vV);
  vec4 tex = texture2D(map, vUv);
  vec3 albedo = hasMap > 0.5 ? tex.rgb : baseColor;
  float ndl = dot(N, L);
  float lit = max(ndl, 0.0);
  float sh = 1.0;
  if (hasRing > 0.5) {
    float den = dot(L, ringN);
    if (abs(den) > 1e-5) {
      float t = dot(ringC - vV, ringN) / den;
      if (t > 0.0) {
        float r = length(vV + L * t - ringC);
        if (r > ringIn && r < ringOut) sh *= 1.0 - 0.92 * texture2D(ringMap, vec2((r - ringIn) / (ringOut - ringIn), 0.5)).a;
      }
    }
  }
  if (occluder.w > 0.0) {
    vec3 oc = occluder.xyz - vV;
    float tc = dot(oc, L);
    if (tc > 0.0) {
      float d = length(oc - L * tc);
      sh *= smoothstep(occluder.w * 0.92, occluder.w * 1.04, d);
    }
  }
  vec3 col = albedo * (lit * sh + ambient);
  float rim = pow(max(0.0, 1.0 - max(dot(N, V), 0.0)), 3.0);
  col += atmoColor * atmo * rim * smoothstep(-0.2, 0.45, ndl) * sh;
  float alpha = 1.0;
  if (cloudMode > 0.5) {
    alpha = smoothstep(0.08, 0.85, tex.r);
    col = vec3(1.0) * (lit * sh + ambient * 0.5);
  }
  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/**
 * Live animated solar plasma / photosphere shader with optional live NASA SDO disc projection
 * onto the Earth-facing hemisphere (blended smoothly into animated 3D convection plasma).
 */
export const SUN_FS = /* glsl */ `
#include <logdepthbuf_pars_fragment>
${NOISE3D_GLSL}
uniform sampler2D map;
uniform float hasMap;
uniform sampler2D sdoMap;
uniform float hasSdo;
uniform vec3 sdoRight;
uniform vec3 sdoUp;
uniform vec3 sdoFwd;
uniform vec3 coronaTint;
uniform float time;
varying vec3 vV;
varying vec3 vN;
varying vec2 vUv;
varying vec3 vLocal;
${CUT_GLSL}
void main() {
  if (inCut(vLocal)) discard;
  #include <logdepthbuf_fragment>
  vec3 N = normalize(vN);
  vec3 V = normalize(-vV);
  float mu = max(dot(N, V), 0.0);
  // Eddington-style limb darkening, I(μ)/I(1) ≈ 0.36 + 0.64 μ^0.85
  float limb = 0.36 + 0.64 * pow(mu, 0.85);
  vec3 p = normalize(vLocal);
  float t = time * 0.11;
  // Two-scale turbulent convection granulation + boiling magnetic filaments
  float warp = fbm3(p * 3.8 + vec3(t, -t * 0.7, t * 0.4));
  float gran = fbm3(p * 11.0 + vec3(warp * 1.8 - t * 0.9, warp * 1.4, t * 0.6));
  float fine = vnoise(p * 26.0 + vec3(t * 1.6, -t * 1.2, warp * 2.5));
  float plasma = clamp(gran * 0.72 + fine * 0.28, 0.0, 1.0);
  // Active bright faculae & subtle darker convective lanes
  float faculae = smoothstep(0.62, 0.88, plasma);
  float lane = smoothstep(0.24, 0.48, plasma);

  vec3 photo = hasMap > 0.5 ? texture2D(map, vUv).rgb : vec3(1.0, 0.72, 0.36);
  vec3 deepOrange = vec3(0.95, 0.32, 0.04);
  vec3 goldWhite = vec3(1.0, 0.92, 0.68);
  vec3 plasmaCol = mix(deepOrange, photo * vec3(1.25, 1.02, 0.78), 0.35 + 0.65 * lane);
  plasmaCol = mix(plasmaCol, goldWhite, faculae * 0.58);
  // Fiery chromospheric rim brightening at grazing view angles
  float chromo = pow(max(0.0, 1.0 - mu), 3.2);
  vec3 col = plasmaCol * vec3(2.45, 2.05, 1.55) * limb + coronaTint * chromo * (0.95 + 0.55 * warp);

  // Live NASA SDO full-disc projection onto the Earth-facing hemisphere (SDO orbits Earth at geosynchronous alt)
  if (hasSdo > 0.5) {
    // Seamless far-side plasma matched to the active SDO wavelength palette
    vec3 farCol = coronaTint * (0.55 + 1.55 * plasma) * (0.42 + 0.58 * limb) + coronaTint * chromo * 0.85;
    float z = dot(p, sdoFwd);
    float x = dot(p, sdoRight);
    float y = dot(p, sdoUp);
    // Clamp inside the SDO solar disc (~0.41 radius) and blend smoothly across the hemisphere boundary (zero seam)
    float rDisc = length(vec2(x, y));
    vec2 discXY = rDisc > 0.96 ? vec2(x, y) * (0.96 / rDisc) : vec2(x, y);
    vec2 suv = vec2(0.5 + discXY.x * 0.408, 0.5 + discXY.y * 0.408);
    vec3 sdoCol = texture2D(sdoMap, clamp(suv, 0.02, 0.98)).rgb;
    vec3 sdoLit = sdoCol * (1.75 + 0.25 * plasma) * (0.55 + 0.45 * mu) + coronaTint * chromo * 0.72;
    float wFace = smoothstep(0.02, 0.42, z);
    col = mix(farCol, sdoLit, wFace);
  }

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/** Volumetric animated solar corona & helmet streamers billboard around the Sun. */
export const CORONA_VS = /* glsl */ `
${LOGDEPTH_VS_PARS}
varying vec2 vUv;
void main() {
  vUv = uv;
  // Camera-facing billboard anchored at model origin (the Sun)
  vec4 center = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  float scale = length(vec3(modelMatrix[0][0], modelMatrix[0][1], modelMatrix[0][2]));
  vec4 mv = center + vec4(position.xy * scale, 0.0, 0.0);
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}
`;

export const CORONA_FS = /* glsl */ `
#include <logdepthbuf_pars_fragment>
${NOISE3D_GLSL}
uniform float time;
uniform vec3 tint;
uniform float intensity;
varying vec2 vUv;
void main() {
  #include <logdepthbuf_fragment>
  vec2 q = vUv * 2.0 - 1.0;
  float r = length(q);
  if (r > 1.0) discard;
  float ang = atan(q.y, q.x);
  // Radial helmet streamers + slow swirling plasma plumes
  vec3 dir = vec3(cos(ang), sin(ang), 0.0);
  float n1 = fbm3(dir * 3.6 + vec3(0.0, 0.0, time * 0.14) - dir * r * 1.4);
  float n2 = vnoise(dir * 9.5 + vec3(time * 0.08, -time * 0.06, r * 2.2 - time * 0.25));
  float rays = 0.62 + 0.55 * n1 + 0.28 * n2;
  // Inner chromosphere corona peak just outside the solar disc (~r = 0.14..0.24)
  float inner = exp(-r * 6.8) * 1.25;
  float mid = exp(-r * 2.9) * 0.46 * rays;
  float outer = pow(max(0.0, 1.0 - r), 2.8) * 0.18 * rays;
  float a = clamp((inner + mid + outer) * intensity, 0.0, 1.0);
  vec3 col = mix(tint, vec3(1.0, 0.96, 0.86), clamp(inner * 0.9, 0.0, 1.0));
  gl_FragColor = vec4(col, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export const RING_VS = /* glsl */ `
${LOGDEPTH_VS_PARS}
varying vec3 vV;
varying float vR;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vV = mv.xyz;
  vR = length(position.xz);
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}
`;

/**
 * Ring plane: colour + opacity from the radial strip; lit face vs. the unlit face (light diffusing through),
 * dimmed at grazing Sun angles; the planet's shadow by a ray-sphere test toward the Sun.
 */
export const RING_FS = /* glsl */ `
#include <logdepthbuf_pars_fragment>
uniform sampler2D map;
uniform float rIn;
uniform float rOut;
uniform vec3 sunV;
uniform vec3 ringN;
uniform vec3 planetC;
uniform float planetR;
uniform float gain;
varying vec3 vV;
varying float vR;
void main() {
  #include <logdepthbuf_fragment>
  float u = (vR - rIn) / (rOut - rIn);
  if (u < 0.0 || u > 1.0) discard;
  vec4 t = texture2D(map, vec2(u, 0.5));
  if (t.a < 0.004) discard;
  vec3 L = normalize(sunV - vV);
  float sl = dot(ringN, L);
  float sv = dot(ringN, -vV);
  float sameSide = step(0.0, sl * sv);
  float graze = pow(abs(sl), 0.35);
  float lightF = mix(0.22 * (1.0 - t.a * 0.6), 1.0, sameSide) * graze;
  vec3 oc = planetC - vV;
  float tc = dot(oc, L);
  float shadow = 1.0;
  if (tc > 0.0) {
    float d = length(oc - L * tc);
    shadow = smoothstep(planetR * 0.97, planetR * 1.02, d);
  }
  vec3 col = t.rgb * gain * (lightF * shadow + 0.012);
  gl_FragColor = vec4(col, t.a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/**
 * GPU-instanced small-body belts (Main Asteroid Belt, Jupiter Trojans, Kuiper Belt).
 * Evaluates real JPL SBDB Keplerian orbits and visual↔real scale blend directly in the vertex shader:
 * zero CPU work per frame for 7,500+ rocky / icy instanced meshes.
 */
export const BELT_VS = /* glsl */ `
${LOGDEPTH_VS_PARS}
attribute vec4 aOrb1; // a (AU), e, i (rad), om (rad)
attribute vec4 aOrb2; // w (rad), M0 (rad), n (rad/day), hMag
attribute vec3 aTint;
uniform float uDays;
uniform float uScale;
uniform float uTime;
uniform float uSizeBase;
uniform float uSizeScale;
uniform float uCamDist;
varying vec3 vV;
varying vec3 vN;
varying vec3 vCol;

const float TAU = 6.28318530718;
const float AU_IN_UNITS = 23481.065877; // 149597870.7 / 6371

void main() {
  float a = aOrb1.x;
  float e = aOrb1.y;
  float inc = aOrb1.z;
  float om = aOrb1.w;
  float w = aOrb2.x;
  float M = mod(aOrb2.y + aOrb2.z * uDays, TAU);
  if (M < 0.0) M += TAU;

  // 4-step Newton-Raphson Kepler solver (converges < 1e-6 for e < 0.65)
  float E = M + e * sin(M) * (1.0 + e * cos(M));
  for (int k = 0; k < 4; k++) {
    float f = E - e * sin(E) - M;
    E -= f / max(1.0 - e * cos(E), 1e-4);
  }
  float xp = a * (cos(E) - e);
  float yp = a * sqrt(max(0.0, 1.0 - e * e)) * sin(E);

  float cO = cos(om), sO = sin(om);
  float cw = cos(w), sw = sin(w);
  float ci = cos(inc), si = sin(inc);
  vec3 P = vec3(cO * cw - sO * sw * ci, sO * cw + cO * sw * ci, sw * si);
  vec3 Q = vec3(-cO * sw - sO * cw * ci, -sO * sw + cO * cw * ci, cw * si);
  vec3 ecl = P * xp + Q * yp;
  // ECLIPJ2000 -> scene axes (x, z, -y)
  vec3 dirScene = vec3(ecl.x, ecl.z, -ecl.y);
  float rAu = max(length(dirScene), 1e-4);
  vec3 unitDir = dirScene / rAu;

  // Exact geometric scale blend matching scale.ts helioDistAt()
  float vis = 100.0 * pow(rAu, 0.571);
  float real = rAu * AU_IN_UNITS;
  float rScene = vis * pow(real / vis, uScale);
  vec3 center = unitDir * rScene;

  // Subtle rock tumble + size based on absolute magnitude H (brighter H -> larger rock)
  float hFactor = clamp((15.0 - aOrb2.w) * 0.14, 0.35, 1.9);
  float distBoost = clamp(uCamDist * uSizeScale, 0.45, 5.5);
  float rockR = uSizeBase * hFactor * mix(distBoost, distBoost * 18.0, uScale);

  float ang = uTime * (0.25 + fract(aOrb2.y * 7.3) * 0.65) + aOrb2.x;
  float ca = cos(ang), sa = sin(ang);
  vec3 pLoc = position;
  vec3 rotP = vec3(pLoc.x * ca - pLoc.z * sa, pLoc.y, pLoc.x * sa + pLoc.z * ca);
  vec3 rotN = vec3(normal.x * ca - normal.z * sa, normal.y, normal.x * sa + normal.z * ca);

  vec4 mv = modelViewMatrix * vec4(center + rotP * rockR, 1.0);
  vV = mv.xyz;
  vN = normalize(normalMatrix * rotN);
  vCol = aTint * (0.72 + 0.38 * clamp((14.5 - aOrb2.w) * 0.15, 0.0, 1.0));
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}
`;

export const BELT_FS = /* glsl */ `
#include <logdepthbuf_pars_fragment>
uniform vec3 uSunV;
uniform float uOpacity;
varying vec3 vV;
varying vec3 vN;
varying vec3 vCol;
void main() {
  #include <logdepthbuf_fragment>
  if (uOpacity < 0.01) discard;
  vec3 N = normalize(vN);
  vec3 L = normalize(uSunV - vV);
  float lit = max(dot(N, L), 0.0);
  // Slightly lifted diffuse + crisp sunlit facets so belts stay legible against the starfield
  vec3 col = vCol * (0.34 + 1.15 * lit);
  gl_FragColor = vec4(col, uOpacity);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/**
 * Physical comet tails (ion tail: straight anti-solar blue plasma; dust tail: warm gold slightly curved).
 * UV.x = 0 at nucleus → 1 at tail tip; UV.y = 0..1 across width (0.5 = centreline).
 */
export const COMET_TAIL_VS = /* glsl */ `
${LOGDEPTH_VS_PARS}
varying vec2 vUv;
void main() {
  vUv = uv;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}
`;

export const COMET_TAIL_FS = /* glsl */ `
#include <logdepthbuf_pars_fragment>
${NOISE3D_GLSL}
uniform vec3 uColor;
uniform float uOpacity;
uniform float uTime;
uniform float uType; // 0 = ion (narrow filamented), 1 = dust (wider softer fan)
varying vec2 vUv;
void main() {
  #include <logdepthbuf_fragment>
  if (uOpacity < 0.005) discard;
  float along = vUv.x;
  float across = abs(vUv.y * 2.0 - 1.0);
  // Width narrows near coma and fans slightly downstream
  float widthProfile = mix(0.22, 1.0, pow(along, uType > 0.5 ? 0.65 : 0.85));
  float r = across / max(widthProfile, 0.05);
  float radial = exp(-r * r * (uType > 0.5 ? 2.4 : 4.2));
  // Smooth fade-in right at the nucleus and exponential decay down the tail
  float headIn = smoothstep(0.0, 0.04, along);
  float tailOut = pow(max(0.0, 1.0 - along), uType > 0.5 ? 1.55 : 1.25);
  // Flowing plasma / dust striations moving away from the Sun
  float flow = fbm3(vec3(along * 7.0 - uTime * (uType > 0.5 ? 0.25 : 0.9), vUv.y * 5.0, uType * 3.1));
  float streak = mix(0.72, 1.28, flow);
  float alpha = clamp(radial * headIn * tailOut * streak * uOpacity, 0.0, 1.0);
  if (alpha < 0.003) discard;
  vec3 col = mix(uColor * 1.45, uColor, clamp(along * 1.25, 0.0, 1.0));
  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/**
 * Heliosphere boundary shader (Termination Shock & Heliopause).
 * Input geometry vertices encode direction & raw AU radius in `position` (length = AU);
 * vertex shader applies the exact visual↔real helioDistAt() mapping so Voyager 1/2 sit outside the Heliopause
 * at every scale!
 */
export const HELIO_VS = /* glsl */ `
${LOGDEPTH_VS_PARS}
uniform float uScale;
varying vec3 vV;
varying vec3 vN;
varying vec3 vAuPos;
varying vec2 vUv;

const float AU_IN_UNITS = 23481.065877;

void main() {
  vAuPos = position;
  vUv = uv;
  float rAu = max(length(position), 1e-4);
  vec3 dir = position / rAu;
  float vis = 100.0 * pow(rAu, 0.571);
  float real = rAu * AU_IN_UNITS;
  float rScene = vis * pow(real / vis, uScale);
  vec4 mv = modelViewMatrix * vec4(dir * rScene, 1.0);
  vV = mv.xyz;
  vN = normalize(normalMatrix * normal);
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}
`;

export const HELIO_FS = /* glsl */ `
#include <logdepthbuf_pars_fragment>
${NOISE3D_GLSL}
uniform vec3 uColor;
uniform vec3 uApexDir;
uniform float uOpacity;
uniform float uTime;
uniform float uGrid;
varying vec3 vV;
varying vec3 vN;
varying vec3 vAuPos;
varying vec2 vUv;
void main() {
  #include <logdepthbuf_fragment>
  if (uOpacity < 0.004) discard;
  vec3 N = normalize(vN);
  vec3 V = normalize(-vV);
  float fresnel = pow(max(0.0, 1.0 - abs(dot(N, V))), 2.4);
  vec3 dir = normalize(vAuPos);
  // Upwind nose (facing interstellar wind apex) glows brighter from ram-pressure compression
  float nose = dot(dir, normalize(uApexDir));
  float compression = 0.42 + 0.82 * smoothstep(-0.6, 0.85, nose);
  // Solar-wind streamlines sweeping from nose toward the heliotail
  float flow = fbm3(dir * 5.0 + normalize(uApexDir) * (uTime * 0.22));
  // Delicate hairline latitude/longitude ribs to reveal 3D curvature without obscuring planets/belts
  float latLine = smoothstep(0.992, 0.999, abs(cos(vUv.y * 3.1415927 * 8.0)));
  float lonLine = smoothstep(0.994, 0.999, abs(cos(vUv.x * 3.1415927 * 12.0)));
  float grid = max(latLine, lonLine) * 0.22 * uGrid;
  // Fade gracefully toward open far heliotail
  float tailFade = smoothstep(-0.98, -0.35, nose);
  float a = (fresnel * 0.62 + 0.045 + grid) * compression * (0.72 + 0.45 * flow) * tailFade * uOpacity;
  vec3 col = uColor * (0.88 + 0.5 * fresnel + grid * 1.2);
  gl_FragColor = vec4(col, clamp(a, 0.0, 0.78));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export const MARKER_VS = /* glsl */ `
${LOGDEPTH_VS_PARS}
attribute vec3 color;
attribute float size;
attribute float alpha;
uniform float pixelRatio;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vColor = color;
  vAlpha = alpha;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = size * pixelRatio;
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}
`;

export const MARKER_FS = /* glsl */ `
#include <logdepthbuf_pars_fragment>
varying vec3 vColor;
varying float vAlpha;
void main() {
  #include <logdepthbuf_fragment>
  if (vAlpha < 0.01) discard;
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r = length(p);
  float a = (1.0 - smoothstep(0.55, 1.0, r)) * vAlpha;
  if (a < 0.01) discard;
  gl_FragColor = vec4(vColor * 1.15, a);
  #include <colorspace_fragment>
}
`;

export const SKY_VS = /* glsl */ `
${LOGDEPTH_VS_PARS}
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  #include <logdepthbuf_vertex>
}
`;

/** NASA SVS Deep Star Maps (equatorial plate carrée), sampled from the ecliptic scene frame. */
export const SKY_FS = /* glsl */ `
#include <logdepthbuf_pars_fragment>
uniform sampler2D map;
uniform float gain;
varying vec3 vDir;
void main() {
  #include <logdepthbuf_fragment>
  vec3 d = normalize(vDir);
  // scene (x, y, z) = ecliptic (x, z, -y) → equatorial: rotate +ε about x
  vec3 ecl = vec3(d.x, -d.z, d.y);
  const float ce = 0.917482062, se = 0.397777156;
  vec3 eq = vec3(ecl.x, ecl.y * ce - ecl.z * se, ecl.y * se + ecl.z * ce);
  float ra = atan(eq.y, eq.x);
  float dec = asin(clamp(eq.z, -1.0, 1.0));
  vec2 uv = vec2(fract(0.5 - ra / 6.2831853), 0.5 + dec / 3.1415927);
  gl_FragColor = vec4(texture2D(map, uv).rgb * gain, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;
