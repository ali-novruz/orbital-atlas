/**
 * Solar System shaders. All lighting is done in VIEW space: three.js builds modelViewMatrix on the CPU in float64,
 * so view-space positions stay precise even when a planet sits 700 000 units from the origin (real scale) —
 * world-space positions would lose metres-to-kilometres in float32. Logarithmic depth (renderer option) keeps the
 * 10⁻³ … 10⁷ unit range of one frame free of z-fighting.
 */

const LOGDEPTH_VS_PARS = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
`;

export const PLANET_VS = /* glsl */ `
${LOGDEPTH_VS_PARS}
varying vec3 vV;
varying vec3 vN;
varying vec2 vUv;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vV = mv.xyz;
  vN = normalize(normalMatrix * normal);
  vUv = uv;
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
void main() {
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
  float rim = pow(1.0 - max(dot(N, V), 0.0), 3.0);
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

export const SUN_FS = /* glsl */ `
#include <logdepthbuf_pars_fragment>
uniform sampler2D map;
uniform float hasMap;
uniform float time;
varying vec3 vV;
varying vec3 vN;
varying vec2 vUv;
void main() {
  #include <logdepthbuf_fragment>
  vec3 N = normalize(vN);
  float mu = max(dot(N, normalize(-vV)), 0.0);
  // Eddington-style limb darkening, I(μ)/I(1) ≈ 0.4 + 0.6 μ
  float limb = 0.4 + 0.6 * mu;
  vec3 photo = hasMap > 0.5 ? texture2D(map, vUv).rgb : vec3(1.0, 0.72, 0.36);
  vec3 col = photo * vec3(2.6, 2.2, 1.7) * limb;
  gl_FragColor = vec4(col, 1.0);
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
