/**
 * Earth surface (displaced 3D terrain) + live cloud deck.
 *
 * Terrain (body-fixed, Earth centred at the origin):
 *  - geometry: a log-polar grid centred on the camera nadir, displaced by NOAA ETOPO 2022 elevation × the user's
 *    exaggeration, so real mountain ranges rise out of the sphere and cut silhouettes into the horizon
 *  - NASA Blue Marble NG albedo lit by the real Sun with normals from the same elevation data, terrain
 *    self-shadowing toward a low Sun, summits that keep the Sun below the sea-level horizon (alpenglow)
 *  - ocean: Fresnel sky reflection + two-lobe sun glint, bathymetry-tinted shelves
 *  - NASA Black Marble city lights on the night side, dimmed by the live cloud deck
 *  - live cloud shadows (cloud map sampled along the projected sun direction)
 *  - atmospheric in-scatter integrated from the camera to the displaced point (the sky shell skips these pixels)
 */
import {
  AlwaysStencilFunc,
  BufferAttribute,
  BufferGeometry,
  ClampToEdgeWrapping,
  DataTexture,
  type IUniform,
  DoubleSide,
  Group,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  RepeatWrapping,
  ReplaceStencilOp,
  ShaderMaterial,
  SphereGeometry,
  SRGBColorSpace,
  Texture,
  Uniform,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three';
import { SCATTER_GLSL, TERRAIN_STENCIL } from './atmosphere';
import { CUT_GLSL, cutUniforms } from './interior';
import { LIFT_MAX_M, RELIEF_GLSL, relief, type HeightPatches } from './relief';
import { quality } from '../core/device';

/** Cloud deck radius (the IR cloud map has no heights; ~41 km keeps it clear of everything at 1×). */
export const CLOUD_R = 1.0065;

// Day side: real NASA GIBS VIIRS Cloud Optical Thickness (R = physical cloud opacity, G = polar sunlit validity).
// Night side (and winter polar night): 3-hourly geostationary IR composite, attenuated over cold high-latitude land
// (>30°), high plateaus (Tibet, Altiplano), and the unobservable geostationary polar mirror zone (>58°).
// Both sources blend smoothly across the solar terminator via mu = dot(N, L).
const CLOUD_ALPHA = /* glsl */ `
  #ifndef CLOUD_SAMPLE
  #define CLOUD_SAMPLE(t, uv) texture2D(t, uv)
  #endif
  float cloudCover(
    sampler2D irMap,
    sampler2D dayCloudMap,
    sampler2D landSoft,
    vec2 uv,
    float elevM,
    float mu,
    float hasDay
  ) {
    float c = CLOUD_SAMPLE(irMap, uv).r;
    float aIr = pow(smoothstep(0.42, 0.88, c), 1.25);
    float land = CLOUD_SAMPLE(landSoft, uv).r; // pre-blurred: no coastline-shaped cloud edges
    float lat = abs(uv.y - 0.5) * 180.0;
    float cold = max(smoothstep(28.0, 48.0, lat) * land, smoothstep(2500.0, 4200.0, elevM));
    // Geostationary IR stops near ~60°; the upstream composite mirrors polar bands as bright white.
    float polarMirror = smoothstep(50.0, 60.0, lat);
    float ir = aIr * mix(1.0, 0.20, cold) * mix(1.0, 0.08, polarMirror);
    if (hasDay < 0.001) return ir;
    vec2 dv = CLOUD_SAMPLE(dayCloudMap, uv).rg;
    float vis = pow(smoothstep(0.03, 0.96, dv.r), 0.90);
    // Smooth transition across twilight so night-side IR meets crisp VIIRS day clouds without a seam.
    float dayW = smoothstep(-0.10, 0.08, mu) * dv.g * hasDay;
    return mix(ir, vis, dayW);
  }
`;

// Grid density follows the quality tier (480 × 960 on high: ~0.9 M triangles; 240 × 480 on phones).
const RINGS = quality.earthGrid.rings;
const SEGS = quality.earthGrid.segs;

/**
 * Terrain vertex shader. The mesh is a log-polar grid centred on the camera nadir (body frame): ring u ∈ [0,1]
 * sits at central angle θ(u) = θmax·(e^{K·u} − 1)/(e^K − 1), so spacing grows with distance from the camera and
 * the grid stays roughly uniform on screen from orbit down to a few km. Each vertex is pushed out by the ETOPO
 * elevation, sampled at the mip level that matches the local grid spacing (no aliasing / swimming far away).
 */
const SURFACE_VERT = /* glsl */ `
  ${RELIEF_GLSL}
  uniform sampler2D heightMap;
  uniform vec2 heightSize;
  uniform vec3 uCenter;
  uniform vec3 uE1;
  uniform vec3 uE2;
  uniform float uThetaMax;
  uniform float uK;
  uniform float uExpK1; // exp(uK) - 1
  varying vec3 vBody;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;


  // Cubic B-spline sample (4 bilinear taps): rounded ridges instead of bilinear "tents" between samples.
  vec4 bsplineW(float v) {
    vec4 n = vec4(1.0, 2.0, 3.0, 4.0) - v;
    vec4 s = n * n * n;
    float x = s.x;
    float y = s.y - 4.0 * s.x;
    float z = s.z - 4.0 * s.y + 6.0 * s.x;
    return vec4(x, y, z, 6.0 - x - y - z) * (1.0 / 6.0);
  }
  float bspline(sampler2D tex, vec2 size, vec2 uv) {
    vec2 tc = uv * size - 0.5;
    vec2 f = fract(tc);
    tc -= f;
    vec4 xc = bsplineW(f.x);
    vec4 yc = bsplineW(f.y);
    vec4 c = tc.xxyy + vec2(-0.5, 1.5).xyxy;
    vec4 s = vec4(xc.xz + xc.yw, yc.xz + yc.yw);
    vec4 o = (c + vec4(xc.yw, yc.yw) / s) / size.xxyy;
    float s0 = textureLod(tex, o.xz, 0.0).r;
    float s1 = textureLod(tex, o.yz, 0.0).r;
    float s2 = textureLod(tex, o.xw, 0.0).r;
    float s3 = textureLod(tex, o.yw, 0.0).r;
    float sx = s.x / (s.x + s.y);
    float sy = s.z / (s.z + s.w);
    return mix(mix(s3, s2, sx), mix(s1, s0, sx), sy);
  }
  float heightBicubic(vec2 uv) {
    return bspline(heightMap, heightSize, uv);
  }

  // Full-resolution (1 arc-min) patches over the big ranges; w = 0 outside, fading in over 0.3 deg from each border.
  uniform sampler2D patchMap;
  uniform vec2 patchSize;
  uniform vec4 pRect[4];
  uniform vec4 pGeo[4];
  float patchHeight(vec2 uv, out float w) {
    vec2 ll = vec2(uv.x * 360.0 - 180.0, uv.y * 180.0 - 90.0);
    w = 0.0;
    float h = 0.0;
    for (int i = 0; i < 4; i++) {
      vec4 g = pGeo[i];
      vec2 d0 = ll - g.xy;
      vec2 d1 = g.zw - ll;
      float m = min(min(d0.x, d0.y), min(d1.x, d1.y));
      if (m > 0.0) {
        vec2 auv = mix(pRect[i].xy, pRect[i].zw, d0 / (g.zw - g.xy));
        h = bspline(patchMap, patchSize, auv);
        w = smoothstep(0.0, 0.3, m);
      }
    }
    return h;
  }

  void main() {
    // position = (ring parameter u, azimuth, 0)
    float e = exp(uK * position.x);
    float th = uThetaMax * (e - 1.0) / uExpK1;
    float dth = uThetaMax * uK * e / uExpK1 / ${RINGS}.0;
    vec3 dir = normalize(uCenter * cos(th) + (uE1 * cos(position.y) + uE2 * sin(position.y)) * sin(th));
    float spacing = max(dth, sin(th) * 6.2831853 / ${SEGS}.0);
    float lodRaw = log2(max(spacing * heightSize.y * 0.31830989, 1e-6));
    float lod = max(lodRaw, 0.0);
    vec2 huv = eqUv(dir);
    float hb = textureLod(heightMap, huv, lod).r;
    if (lod < 1.5) hb = mix(heightBicubic(huv), hb, smoothstep(0.5, 1.5, lod));
    // Patch texels are a third of the global ones: blend them in once the grid resolves them.
    if (lodRaw < -0.1) {
      float pw;
      float hp = patchHeight(huv, pw);
      hb = mix(hb, hp, pw * (1.0 - smoothstep(-1.2, -0.1, lodRaw)));
    }
    float hm = max(hb, 0.0);
    vBody = dir;
    vec4 wp = modelMatrix * vec4(dir * (1.0 + hm * uReliefScale), 1.0);
    vWorldPos = wp.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * dir);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const SURFACE_FRAG = /* glsl */ `
  #define ATM_VIEW_STEPS 12
  #define ATM_LIGHT_STEPS 5
  ${RELIEF_GLSL}
  ${SCATTER_GLSL}
  ${CUT_GLSL}
  uniform sampler2D dayMap;
  uniform sampler2D lightsMap;
  uniform sampler2D oceanMap;
  uniform sampler2D cloudMap;
  uniform sampler2D cloudDayMap;
  uniform sampler2D landSoft;
  uniform sampler2D heightMap;
  uniform vec2 heightSize;
  uniform float hasClouds;     // 0..1 (fades out when the camera drops below the cloud deck)
  uniform float hasDayClouds;  // 0..1 (1 once NASA GIBS VIIRS daily cloud mosaic is loaded)
  uniform vec3 sunDir;
  uniform vec3 earthAxis;      // world-space north pole direction
  uniform vec3 sunBody;        // Sun direction in the Earth body frame
  uniform float nightGain;
  uniform float time;
  uniform float atlasLight;    // 0 = live Sun, 1 = "always day" atlas light (even, cartographic, no night side)
  varying vec3 vBody;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;

  // Seam-safe texture gradients (set once in main): the UV is computed per fragment from the direction, so u
  // jumps 1 -> 0 at the antimeridian; derivatives of fract(u + 0.5) are continuous there (Tarini's trick).
  vec2 gx;
  vec2 gy;
  #define CLOUD_SAMPLE(t, uv) textureGrad(t, uv, gx, gy)
  ${CLOUD_ALPHA}
  float cloudAlpha(vec2 uv, float mu) {
    // Coarse mip: plateau-scale elevation, no ridge-shaped holes in the deck.
    return cloudCover(cloudMap, cloudDayMap, landSoft, uv, textureLod(heightMap, uv, 4.0).r, mu, hasDayClouds) * hasClouds;
  }


  // Cubic B-spline sample (4 bilinear taps): rounded ridges instead of bilinear "tents" between samples.
  vec4 bsplineW(float v) {
    vec4 n = vec4(1.0, 2.0, 3.0, 4.0) - v;
    vec4 s = n * n * n;
    float x = s.x;
    float y = s.y - 4.0 * s.x;
    float z = s.z - 4.0 * s.y + 6.0 * s.x;
    return vec4(x, y, z, 6.0 - x - y - z) * (1.0 / 6.0);
  }
  float bspline(sampler2D tex, vec2 size, vec2 uv) {
    vec2 tc = uv * size - 0.5;
    vec2 f = fract(tc);
    tc -= f;
    vec4 xc = bsplineW(f.x);
    vec4 yc = bsplineW(f.y);
    vec4 c = tc.xxyy + vec2(-0.5, 1.5).xyxy;
    vec4 s = vec4(xc.xz + xc.yw, yc.xz + yc.yw);
    vec4 o = (c + vec4(xc.yw, yc.yw) / s) / size.xxyy;
    float s0 = textureLod(tex, o.xz, 0.0).r;
    float s1 = textureLod(tex, o.yz, 0.0).r;
    float s2 = textureLod(tex, o.xw, 0.0).r;
    float s3 = textureLod(tex, o.yw, 0.0).r;
    float sx = s.x / (s.x + s.y);
    float sy = s.z / (s.z + s.w);
    return mix(mix(s3, s2, sx), mix(s1, s0, sx), sy);
  }
  float heightBicubic(vec2 uv) {
    return bspline(heightMap, heightSize, uv);
  }

  // Full-resolution (1 arc-min) patches over the big ranges; w = 0 outside, fading in over 0.3 deg from each border.
  uniform sampler2D patchMap;
  uniform vec2 patchSize;
  uniform vec4 pRect[4];
  uniform vec4 pGeo[4];
  float patchHeight(vec2 uv, out float w) {
    vec2 ll = vec2(uv.x * 360.0 - 180.0, uv.y * 180.0 - 90.0);
    w = 0.0;
    float h = 0.0;
    for (int i = 0; i < 4; i++) {
      vec4 g = pGeo[i];
      vec2 d0 = ll - g.xy;
      vec2 d1 = g.zw - ll;
      float m = min(min(d0.x, d0.y), min(d1.x, d1.y));
      if (m > 0.0) {
        vec2 auv = mix(pRect[i].xy, pRect[i].zw, d0 / (g.zw - g.xy));
        h = bspline(patchMap, patchSize, auv);
        w = smoothstep(0.0, 0.3, m);
      }
    }
    return h;
  }

  float bicubicW; // 1 = close enough that the B-spline surface (as in the vertex shader) is resolved
  float patchW;   // 1 = close enough for the 1 arc-min patches
  float patchMix; // patchW x the patch border fade at this fragment: 1 = the global height isn't needed at all
  float landH(vec2 uv) {
    float h = 0.0;
    if (patchMix < 0.999) {
      h = textureGrad(heightMap, uv, gx, gy).r;
      if (bicubicW > 0.0) h = mix(h, heightBicubic(uv), bicubicW);
    }
    if (patchW > 0.0) {
      float pw;
      float hp = patchHeight(uv, pw);
      h = mix(h, hp, pw * patchW);
    }
    return max(h, 0.0);
  }

  void main() {
    vec3 n = normalize(vBody);
    if (inCut(n)) discard; // interior cutaway wedge
    vec2 vUv = eqUv(n);
    gx = dFdx(vUv);
    gy = dFdy(vUv);
    float uw = fract(vUv.x + 0.5);
    float gxw = dFdx(uw);
    float gyw = dFdy(uw);
    if (abs(gxw) < abs(gx.x)) gx.x = gxw;
    if (abs(gyw) < abs(gy.x)) gy.x = gyw;

    vec3 N = normalize(vWorldNormal);
    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 L = normalize(sunDir);
    // Atlas light: the CPU already swings sunDir to a headlight from the upper left of the view; here the light is
    // pulled toward each point's zenith as well, so the whole visible disc reads evenly lit out to the limb while the
    // relief keeps a soft north-west hillshade.
    if (atlasLight > 0.0) {
      vec3 Lz = normalize(N * 1.5 + L);
      vec3 Lm = mix(L, Lz, atlasLight);
      L = dot(Lm, Lm) > 1e-6 ? normalize(Lm) : Lz;
    }

    // Tangent frame: east / north on the sphere. Guard the poles where cross(axis, N) vanishes.
    vec3 axis = abs(dot(earthAxis, N)) > 0.9995 ? vec3(1.0, 0.0, 0.0) : earthAxis;
    vec3 T = normalize(cross(axis, N));
    vec3 B = cross(N, T);
    float cosLat = max(length(n.xz), 0.02);

    float ocean = textureGrad(oceanMap, vUv, gx, gy).r;
    float sc = uReliefScale;

    // Surface normal from the same elevation data that displaces the mesh (central differences, at least one
    // texel and at least one pixel footprint apart so distant slopes are filtered, not aliased).
    float footTex = max(max(abs(gx.y), abs(gy.y)) * heightSize.y, max(abs(gx.x), abs(gy.x)) * heightSize.x * cosLat);
    bicubicW = 1.0 - smoothstep(0.75, 1.75, footTex);
    patchW = 1.0 - smoothstep(0.35, 0.75, footTex);
    patchMix = 0.0;
    if (patchW > 0.0) {
      float pw0;
      patchHeight(vUv, pw0);
      patchMix = pw0 * patchW;
    }
    float hRaw = textureGrad(heightMap, vUv, gx, gy).r;
    float h0 = landH(vUv) * sc;
    // Finite-difference step: one data texel (a third of a global one inside the patches), at least one pixel.
    vec2 texel = 1.0 / heightSize * (1.0 - 0.66 * patchW);
    float su = max(texel.x, max(abs(gx.x), abs(gy.x)));
    float sv = max(texel.y, max(abs(gx.y), abs(gy.y)));
    float dhdx = (landH(vUv + vec2(su, 0.0)) - landH(vUv - vec2(su, 0.0))) * sc / (2.0 * su * 6.2831853 * cosLat);
    float dhdy = (landH(vUv + vec2(0.0, sv)) - landH(vUv - vec2(0.0, sv))) * sc / (2.0 * sv * 3.1415927);
    vec3 Np = normalize(mix(N - T * dhdx - B * dhdy, N, ocean));

    float muGeo = dot(N, L);
    // A summit at height h still sees the Sun down to a dip of ~sqrt(2h) below the sea-level horizon.
    float dip = sqrt(2.0 * h0);
    float sunVis = smoothstep(-dip - 0.018, -dip + 0.012, muGeo);

    // Terrain self-shadowing toward the Sun (only matters for a low Sun): march the height field along the
    // projected sun direction with growing steps and coarser mips; the ray rises over the curved Earth.
    float tShadow = 1.0;
    if (sc > 0.0 && muGeo > -dip - 0.02 && muGeo < 0.45) {
      // Great circle from this point toward the Sun's azimuth (body frame), so the march stays on course at
      // high latitudes and crosses the poles / antimeridian correctly.
      vec3 Lb = sunBody;
      vec3 Hs = Lb - n * dot(Lb, n);
      float sl = length(Hs);
      if (sl > 1e-4) {
        Hs /= sl;
        float tanA = muGeo / sqrt(max(1.0 - muGeo * muGeo, 1e-6));
        float texAng = 3.1415927 / heightSize.y;
        float d = texAng * 1.5;
        for (int i = 0; i < 11; i++) {
          float lod = max(log2(d / texAng) - 1.0, 0.0);
          float hs = max(textureLod(heightMap, eqUv(n * cos(d) + Hs * sin(d)), lod).r, 0.0) * sc;
          float rayH = h0 + d * tanA + 0.5 * d * d;
          // Soft over ~2x the Sun's angular size (the 3-arc-min data has no sharper edges to cast).
          tShadow = min(tShadow, smoothstep(-0.012, 0.012, (rayH - hs) / d));
          d *= 1.65;
        }
      }
    }

    // Sun colour after passing through the atmosphere (reddens toward the local horizon: alpenglow on peaks).
    float sunElev = clamp(muGeo + dip, 0.0, 1.0);
    vec3 sunTint = mix(vec3(1.0, 0.36, 0.12), vec3(1.0, 0.97, 0.92), smoothstep(0.0, 0.22, sunElev));

    // Clouds and their shadows
    float cloud = cloudAlpha(vUv, muGeo);
    vec2 sunTan = vec2(dot(L, T), dot(L, B));
    // Horizontal shift = cloud height * tan(zenith) toward the sun (cloud deck ~ 0.0065 R).
    vec2 shadowUv = vUv + vec2(sunTan.x / cosLat / 6.2832, sunTan.y / 3.1416) * (0.0065 / max(muGeo, 0.15));
    float shadow = 1.0 - 0.55 * cloudAlpha(shadowUv, muGeo) * smoothstep(0.0, 0.25, muGeo);

    // Day albedo (sRGB texture -> linear by the sampler), slight saturation lift for the oceans' depth.
    vec3 albedo = textureGrad(dayMap, vUv, gx, gy).rgb;
    albedo = mix(albedo, albedo * vec3(0.82, 0.92, 1.12), ocean * 0.6);
    // Bathymetry: shelves and reefs a touch brighter / greener than the abyss.
    float depthM = max(-hRaw, 0.0);
    albedo *= mix(vec3(1.0), mix(vec3(1.22, 1.26, 1.12), vec3(0.9, 0.94, 1.0), smoothstep(40.0, 2500.0, depthM)), ocean);

    float ndl = dot(Np, L);
    float direct = smoothstep(-0.06, 0.6, ndl) * 0.92 * sunVis * tShadow;
    float twilight = 0.08 * smoothstep(-0.1, 0.1, muGeo + dip);
    // Skylight keeps shadowed valleys bluish instead of black.
    vec3 skyFill = vec3(0.10, 0.16, 0.30) * 0.9 * smoothstep(-0.05, 0.35, muGeo) * (0.6 + 0.4 * dot(Np, N));
    vec3 day = albedo * (sunTint * (direct + twilight) * shadow * 1.9 + skyFill);

    // Ocean specular: tight glint + broad sheen, Fresnel sky reflection.
    vec3 H = normalize(L + V);
    float nh = max(dot(N, H), 0.0);
    float fres = 0.02 + 0.98 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
    float glint = (pow(nh, 320.0) * 0.55 + pow(nh, 48.0) * 0.05) * (1.0 - 0.85 * atlasLight);
    float lit = smoothstep(-0.02, 0.12, muGeo);
    vec3 spec = sunTint * glint * ocean * lit * (1.0 - cloud) * (0.35 + fres);
    vec3 skyRefl = vec3(0.10, 0.22, 0.45) * fres * ocean * lit * 0.6;

    // Night: city lights (warm component of NASA Black Marble), fading in across civil twilight.
    float lights = textureGrad(lightsMap, vUv, gx, gy).r;
    float night = smoothstep(0.06, -0.16, muGeo);
    vec3 cityCol = mix(vec3(1.0, 0.55, 0.22), vec3(1.0, 0.86, 0.62), smoothstep(0.35, 0.9, lights));
    vec3 cities = cityCol * pow(lights, 1.6) * nightGain * night * (1.0 - 0.7 * cloud);
    // Faint moonlit terrain so the night side reads as a planet, not a hole.
    vec3 moonlit = albedo * vec3(0.010, 0.013, 0.022) * night * (0.7 + 0.3 * dot(Np, N));

    vec3 color = day + spec + skyRefl + cities + moonlit;

    // Limb haze seen from orbit (artistic; the physical in-scatter below takes over when flying low).
    vec3 toFrag = vWorldPos - cameraPosition;
    float viewDist = length(toFrag);
    float rim = pow(1.0 - max(dot(N, V), 0.0), 2.5) * smoothstep(0.02, 0.25, length(cameraPosition) - 1.0);
    color = mix(color, vec3(0.32, 0.55, 1.0) * sunTint * smoothstep(-0.15, 0.4, muGeo) * 0.9, rim * 0.55);

    // Atmospheric in-scatter between the camera and this exact (displaced) point; the sky shell skips terrain
    // pixels via the stencil, so a peak on the horizon occludes the glow behind it.
    vec3 rd = toFrag / viewDist;
    vec2 ta = raySphere(cameraPosition, rd, Ra);
    float t0 = max(ta.x, 0.0);
    float t1 = min(ta.y, viewDist);
    if (t1 > t0) color += inscatter(cameraPosition, rd, t0, t1, L);

    gl_FragColor = vec4(color, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const CLOUD_VERT = /* glsl */ `
  ${RELIEF_GLSL}
  uniform float cloudBase;
  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  varying vec3 vBodyN;
  void main() {
    vUv = uv;
    vec3 n = normalize(position);
    vBodyN = n;
    // Ride over the (dilated) mountains so the deck never cuts into exaggerated relief.
    vec4 wp = modelMatrix * vec4(n * (cloudBase + terrainLift(n)), 1.0);
    vWorldPos = wp.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * n);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const CLOUD_FRAG = /* glsl */ `
  ${CLOUD_ALPHA}
  uniform sampler2D cloudMap;
  uniform sampler2D cloudDayMap;
  uniform sampler2D landSoft;
  uniform sampler2D heightMap;
  uniform float hasDayClouds;
  uniform vec3 sunDir;
  uniform float opacity;
  ${CUT_GLSL}
  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  varying vec3 vBodyN;
  void main() {
    if (inCut(normalize(vBodyN))) discard;
    vec3 N = normalize(vWorldNormal);
    vec3 L = normalize(sunDir);
    vec3 V = normalize(cameraPosition - vWorldPos);
    float mu = dot(N, L);
    float a = cloudCover(cloudMap, cloudDayMap, landSoft, vUv, textureLod(heightMap, vUv, 4.0).r, mu, hasDayClouds);
    vec3 sunTint = mix(vec3(1.0, 0.5, 0.26), vec3(1.0, 0.98, 0.95), smoothstep(-0.02, 0.2, mu));
    float lit = smoothstep(-0.06, 0.3, mu);
    // Thick clouds are brighter on top; silver lining at grazing view toward the sun.
    float forward = pow(max(dot(-V, L), 0.0), 8.0) * (1.0 - a) * 0.8;
    vec3 col = sunTint * lit * (0.94 + forward) * mix(0.76, 1.02, a);
    col += vec3(0.006, 0.008, 0.014); // moonlight / airglow
    float edge = pow(1.0 - max(dot(N, V), 0.0), 3.0);
    gl_FragColor = vec4(col, a * opacity * (1.0 - edge * 0.6));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export interface EarthTextures {
  day: Texture;
  lights: Texture;
  ocean: Texture;
  landSoft: Texture;
  height: DataTexture;
  patches: HeightPatches;
}

/** Log-polar grid: (RINGS + 1) rings × SEGS azimuths; position = (u, azimuth, 0). */
function buildGrid() {
  const pos = new Float32Array((RINGS + 1) * SEGS * 3);
  for (let r = 0; r <= RINGS; r++) {
    for (let a = 0; a < SEGS; a++) {
      const i = (r * SEGS + a) * 3;
      pos[i] = r / RINGS;
      pos[i + 1] = (a / SEGS) * Math.PI * 2;
    }
  }
  const idx = new Uint32Array(RINGS * SEGS * 6);
  let k = 0;
  // Plain indexed writes: a temporary array per cell (idx.set([...])) was ~0.5 M allocations on the boot path.
  for (let r = 0; r < RINGS; r++) {
    for (let a = 0; a < SEGS; a++) {
      const a1 = a + 1 === SEGS ? 0 : a + 1;
      const i00 = r * SEGS + a;
      const i01 = r * SEGS + a1;
      const i10 = i00 + SEGS;
      const i11 = i01 + SEGS;
      idx[k] = i00;
      idx[k + 1] = i10;
      idx[k + 2] = i11;
      idx[k + 3] = i00;
      idx[k + 4] = i11;
      idx[k + 5] = i01;
      k += 6;
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setIndex(new BufferAttribute(idx, 1));
  return g;
}

const Y = new Vector3(0, 1, 0);
const X = new Vector3(1, 0, 0);
const _c = new Vector3();

export class Earth {
  group = new Group(); // rotates with the Earth (body-fixed frame)
  surface: Mesh;
  clouds: Mesh;
  material: ShaderMaterial;
  cloudMaterial: ShaderMaterial;
  /** User's cloud toggle (the deck may still be hidden while the camera is below it). */
  cloudsOn = false;
  private cloudFade = 1;

  constructor(tex: EarthTextures, renderer: WebGLRenderer, scatter: Record<string, IUniform>) {
    const aniso = renderer.capabilities.getMaxAnisotropy();
    tex.day.colorSpace = SRGBColorSpace;
    for (const t of [tex.day, tex.lights, tex.ocean]) {
      t.anisotropy = aniso;
      t.minFilter = LinearMipmapLinearFilter;
      t.magFilter = LinearFilter;
    }
    tex.height.anisotropy = Math.min(aniso, 8);
    tex.landSoft.minFilter = LinearMipmapLinearFilter;
    this.material = new ShaderMaterial({
      vertexShader: SURFACE_VERT,
      fragmentShader: SURFACE_FRAG,
      // Mark terrain pixels so the sky shell leaves them to the terrain's own in-scatter.
      stencilWrite: true,
      stencilRef: TERRAIN_STENCIL,
      stencilFunc: AlwaysStencilFunc,
      stencilZPass: ReplaceStencilOp,
      uniforms: {
        ...relief.uniforms,
        ...scatter,
        dayMap: new Uniform(tex.day),
        lightsMap: new Uniform(tex.lights),
        oceanMap: new Uniform(tex.ocean),
        cloudMap: new Uniform<Texture | null>(null),
        cloudDayMap: new Uniform<Texture | null>(null),
        landSoft: new Uniform(tex.landSoft),
        heightMap: new Uniform(tex.height),
        heightSize: new Uniform(new Vector2(tex.height.image.width, tex.height.image.height)),
        patchMap: new Uniform(tex.patches.tex),
        patchSize: new Uniform(new Vector2(tex.patches.tex.image.width, tex.patches.tex.image.height)),
        pRect: new Uniform(tex.patches.rects),
        pGeo: new Uniform(tex.patches.geos),
        hasClouds: new Uniform(0),
        hasDayClouds: new Uniform(0),
        sunDir: new Uniform(new Vector3(1, 0, 0)),
        sunBody: new Uniform(new Vector3(1, 0, 0)),
        earthAxis: new Uniform(new Vector3(0, 1, 0)),
        nightGain: new Uniform(2.4),
        time: new Uniform(0),
        atlasLight: new Uniform(0),
        uCenter: new Uniform(new Vector3(0, 0, 1)),
        uE1: new Uniform(new Vector3(1, 0, 0)),
        uE2: new Uniform(new Vector3(0, 1, 0)),
        uThetaMax: new Uniform(1.5),
        uK: new Uniform(1),
        uExpK1: new Uniform(Math.E - 1),
        ...cutUniforms,
      },
    });
    this.surface = new Mesh(buildGrid(), this.material);
    this.surface.name = 'earth';
    this.surface.frustumCulled = false; // vertices are placed in the shader
    this.group.add(this.surface);

    this.cloudMaterial = new ShaderMaterial({
      vertexShader: CLOUD_VERT,
      fragmentShader: CLOUD_FRAG,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      uniforms: {
        ...relief.uniforms,
        cloudBase: new Uniform(CLOUD_R),
        heightMap: new Uniform(tex.height),
        cloudMap: new Uniform<Texture | null>(null),
        cloudDayMap: new Uniform<Texture | null>(null),
        landSoft: new Uniform(tex.landSoft),
        hasDayClouds: new Uniform(0),
        sunDir: new Uniform(new Vector3(1, 0, 0)),
        opacity: new Uniform(0.95),
        ...cutUniforms,
      },
    });
    // ~78 km vertex spacing: below the lift map's ~120 km dilation, so the flat triangles between vertices stay
    // above every summit instead of letting exaggerated peaks poke through the deck.
    this.clouds = new Mesh(new SphereGeometry(1, 512, 256), this.cloudMaterial);
    this.clouds.visible = false;
    this.clouds.renderOrder = 2;
    this.clouds.frustumCulled = false;
    this.group.add(this.clouds);
  }

  /** Swap in sharper surface maps (progressive boot: 4K first, 8K once streamed in). Old textures are freed. */
  setSurfaceMaps(maps: { day?: Texture; lights?: Texture; ocean?: Texture }, renderer: WebGLRenderer) {
    const aniso = renderer.capabilities.getMaxAnisotropy();
    if (maps.day) maps.day.colorSpace = SRGBColorSpace;
    for (const [k, u] of [['day', 'dayMap'], ['lights', 'lightsMap'], ['ocean', 'oceanMap']] as const) {
      const t = maps[k];
      if (!t) continue;
      t.anisotropy = aniso;
      t.minFilter = LinearMipmapLinearFilter;
      t.magFilter = LinearFilter;
      const prev = this.material.uniforms[u].value as Texture;
      this.material.uniforms[u].value = t;
      if (prev !== t) prev.dispose();
    }
  }

  /** Swap the global elevation texture (the caller installs its CPU ground grid). */
  setHeight(tex: DataTexture, renderer: WebGLRenderer) {
    tex.anisotropy = Math.min(renderer.capabilities.getMaxAnisotropy(), 8);
    const prev = this.material.uniforms.heightMap.value as DataTexture;
    this.material.uniforms.heightMap.value = tex;
    this.cloudMaterial.uniforms.heightMap.value = tex;
    (this.material.uniforms.heightSize.value as Vector2).set(tex.image.width, tex.image.height);
    if (prev !== tex) prev.dispose();
  }

  setPatches(p: HeightPatches) {
    const u = this.material.uniforms;
    const prev = u.patchMap.value as DataTexture;
    u.patchMap.value = p.tex;
    (u.patchSize.value as Vector2).set(p.tex.image.width, p.tex.image.height);
    u.pRect.value = p.rects;
    u.pGeo.value = p.geos;
    if (prev !== p.tex) prev.dispose();
  }

  /** Sampler state of a cloud map (applied at upload: call before uploading it). */
  static cloudSampler(tex: Texture, renderer: WebGLRenderer) {
    tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    tex.minFilter = LinearMipmapLinearFilter;
    tex.wrapS = RepeatWrapping;
    tex.wrapT = ClampToEdgeWrapping;
  }

  setClouds(tex: Texture, renderer: WebGLRenderer) {
    Earth.cloudSampler(tex, renderer);
    const prev = this.material.uniforms.cloudMap.value as Texture | null;
    this.material.uniforms.cloudMap.value = tex;
    this.cloudMaterial.uniforms.cloudMap.value = tex;
    if (prev && prev !== tex) prev.dispose();
    this.setCloudsVisible(true);
  }

  setDayClouds(tex: Texture, renderer: WebGLRenderer) {
    Earth.cloudSampler(tex, renderer);
    const prev = this.material.uniforms.cloudDayMap.value as Texture | null;
    this.material.uniforms.cloudDayMap.value = tex;
    this.cloudMaterial.uniforms.cloudDayMap.value = tex;
    this.material.uniforms.hasDayClouds.value = 1;
    this.cloudMaterial.uniforms.hasDayClouds.value = 1;
    if (prev && prev !== tex) prev.dispose();
    if (this.cloudsOn || this.cloudMaterial.uniforms.cloudMap.value === null) {
      this.setCloudsVisible(true);
    }
  }

  setCloudsVisible(on: boolean) {
    const hasAny =
      this.cloudMaterial.uniforms.cloudMap.value !== null ||
      this.cloudMaterial.uniforms.cloudDayMap.value !== null;
    this.cloudsOn = on && hasAny;
    this.applyClouds();
  }

  private applyClouds() {
    const k = this.cloudsOn ? this.cloudFade : 0;
    this.clouds.visible = k > 0.002;
    this.material.uniforms.hasClouds.value = k;
    this.cloudMaterial.uniforms.opacity.value = 0.95 * k;
  }

  /**
   * @param camWorld camera position (world). Re-centres the terrain grid under the camera and sizes it to the
   *                 visible cap (horizon + the farthest exaggerated peak that can still poke above it).
   */
  update(sunDir: Vector3, time: number, camWorld: Vector3) {
    this.material.uniforms.sunDir.value.copy(sunDir);
    this.material.uniforms.time.value = time;
    this.cloudMaterial.uniforms.sunDir.value.copy(sunDir);
    // Earth axis in world = group's local +Y (rotation is about Y, so it stays +Y).
    this.material.uniforms.earthAxis.value.set(0, 1, 0);
    this.material.uniforms.sunBody.value.copy(sunDir).applyAxisAngle(Y, -this.group.rotation.y).normalize();

    const u = this.material.uniforms;
    const body = _c.copy(camWorld).applyAxisAngle(Y, -this.group.rotation.y);
    const d = body.length();
    const c = body.divideScalar(d);
    const hh = Math.max(d - 1 - relief.groundAtLocal(c), 2e-5);
    const maxLift = LIFT_MAX_M * relief.scale;
    const thetaMax = Math.min(Math.PI, Math.acos(Math.min(1, 1 / d)) + Math.acos(1 / (1 + maxLift)) + 0.02);
    const K = Math.max(Math.log(1 + thetaMax / hh), 1e-3);
    u.uCenter.value.copy(c);
    const e1 = u.uE1.value.crossVectors(Math.abs(c.y) < 0.9 ? Y : X, c).normalize();
    u.uE2.value.crossVectors(c, e1);
    u.uThetaMax.value = thetaMax;
    u.uK.value = K;
    u.uExpK1.value = Math.expm1(K);

    // The IR deck sits ~41 km up (plus the terrain lift): fade it (and its shadows) out as the camera descends through it, so a low
    // pass over the mountains isn't flown inside a flat overcast sheet.
    // Height above the (terrain-lifted) deck right under the camera.
    const aboveDeck = d - CLOUD_R - relief.liftAtLocal(c);
    const fade = Math.min(1, Math.max(0, (aboveDeck - 0.0015) / 0.012));
    if (Math.abs(fade - this.cloudFade) > 1e-3) {
      this.cloudFade = fade;
      this.applyClouds();
    }
  }
}
