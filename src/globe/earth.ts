/**
 * Earth surface + live cloud deck.
 *
 * Surface shader (world space, Earth centred at the origin):
 *  - NASA Blue Marble NG albedo, lit by the real Sun direction with a sunset-reddened, wrapped terminator
 *  - tangent-space relief normals (land only)
 *  - ocean: Fresnel sky reflection + two-lobe sun glint, killed under clouds
 *  - NASA Black Marble city lights on the night side, dimmed by the live cloud deck
 *  - live cloud shadows (cloud map sampled along the projected sun direction)
 */
import {
  DoubleSide,
  Group,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  ShaderMaterial,
  SphereGeometry,
  SRGBColorSpace,
  Texture,
  Uniform,
  Vector3,
  WebGLRenderer,
} from 'three';


// Live cloud map is infrared-derived: cold land at high latitude reads as "cloud" just like real cloud
// tops, so over land poleward of ~35° the deck is drawn as a faint veil instead of an opaque sheet.
const CLOUD_ALPHA = /* glsl */ `
  float cloudCover(sampler2D map, sampler2D landSoft, vec2 uv) {
    float c = texture2D(map, uv).r;
    float a = pow(smoothstep(0.42, 0.88, c), 1.25);
    float land = texture2D(landSoft, uv).r; // pre-blurred: no coastline-shaped cloud edges
    float lat = abs(uv.y - 0.5) * 180.0;
    // Cold land poleward of ~35° is indistinguishable from cloud in IR: show it as a faint veil only.
    return a * mix(1.0, 0.2, smoothstep(28.0, 48.0, lat) * land);
  }
`;

const SURFACE_VERT = /* glsl */ `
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

const SURFACE_FRAG = /* glsl */ `
  uniform sampler2D dayMap;
  uniform sampler2D lightsMap;
  uniform sampler2D normalMap;
  uniform sampler2D oceanMap;
  uniform sampler2D cloudMap;
  uniform sampler2D landSoft;
  uniform float hasClouds;
  uniform vec3 sunDir;
  uniform vec3 earthAxis;      // world-space north pole direction
  uniform float nightGain;
  uniform float reliefStrength;
  uniform float time;
  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;

  ${CLOUD_ALPHA}
  float cloudAlpha(vec2 uv) {
    return cloudCover(cloudMap, landSoft, uv) * hasClouds;
  }

  void main() {
    vec3 N = normalize(vWorldNormal);
    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 L = normalize(sunDir);

    // Tangent frame: east / north on the sphere.
    // East / north. Guard the poles where cross(axis, N) vanishes.
    vec3 axis = abs(dot(earthAxis, N)) > 0.9995 ? vec3(1.0, 0.0, 0.0) : earthAxis;
    vec3 T = normalize(cross(axis, N));
    vec3 B = cross(N, T);

    float ocean = texture2D(oceanMap, vUv).r;
    vec3 nm = texture2D(normalMap, vUv).xyz * 2.0 - 1.0;
    nm.xy *= reliefStrength * (1.0 - ocean);
    vec3 Np = normalize(T * nm.x + B * nm.y + N * nm.z);

    float muGeo = dot(N, L);
    float mu = dot(Np, L);

    // Sun colour after passing through the atmosphere (reddens toward the terminator).
    float sunElev = clamp(muGeo, 0.0, 1.0);
    vec3 sunTint = mix(vec3(1.0, 0.45, 0.2), vec3(1.0, 0.97, 0.92), smoothstep(0.0, 0.22, sunElev));

    // Clouds and their shadows
    float cloud = cloudAlpha(vUv);
    vec2 sunTan = vec2(dot(L, T), dot(L, B));
    float lat = asin(clamp(dot(N, earthAxis), -1.0, 1.0));
    // Horizontal shift = cloud height * tan(zenith) toward the sun (cloud deck ~ 0.0065 R).
    vec2 shadowUv = vUv + vec2(sunTan.x / max(cos(lat), 0.15) / 6.2832, sunTan.y / 3.1416) * (0.0065 / max(muGeo, 0.15));
    float shadow = 1.0 - 0.55 * cloudAlpha(shadowUv) * smoothstep(0.0, 0.25, muGeo);

    // Day albedo (sRGB texture -> linear by the sampler), slight saturation lift for the oceans' depth.
    vec3 albedo = texture2D(dayMap, vUv).rgb;
    albedo = mix(albedo, albedo * vec3(0.82, 0.92, 1.12), ocean * 0.6);

    float wrap = smoothstep(-0.06, 0.6, mu) * 0.92 + 0.08 * smoothstep(-0.1, 0.1, mu);
    vec3 day = albedo * sunTint * wrap * shadow * 1.9;

    // Ocean specular: tight glint + broad sheen, Fresnel sky reflection.
    vec3 H = normalize(L + V);
    float nh = max(dot(N, H), 0.0);
    float fres = 0.02 + 0.98 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
    float glint = pow(nh, 320.0) * 0.55 + pow(nh, 48.0) * 0.05;
    float lit = smoothstep(-0.02, 0.12, muGeo);
    vec3 spec = sunTint * glint * ocean * lit * (1.0 - cloud) * (0.35 + fres);
    vec3 skyRefl = vec3(0.10, 0.22, 0.45) * fres * ocean * lit * 0.6;

    // Night: city lights (warm component of NASA Black Marble), fading in across civil twilight.
    float lights = texture2D(lightsMap, vUv).r;
    float night = smoothstep(0.06, -0.16, muGeo);
    vec3 cityCol = mix(vec3(1.0, 0.55, 0.22), vec3(1.0, 0.86, 0.62), smoothstep(0.35, 0.9, lights));
    vec3 cities = cityCol * pow(lights, 1.6) * nightGain * night * (1.0 - 0.7 * cloud);
    // Faint moonlit terrain so the night side reads as a planet, not a hole.
    vec3 moonlit = albedo * vec3(0.010, 0.013, 0.022) * night;

    vec3 color = day + spec + skyRefl + cities + moonlit;

    // Aerial perspective: blue haze toward the limb on the lit side.
    float rim = pow(1.0 - max(dot(N, V), 0.0), 2.5);
    color = mix(color, vec3(0.32, 0.55, 1.0) * sunTint * smoothstep(-0.15, 0.4, muGeo) * 0.9, rim * 0.55);

    gl_FragColor = vec4(color, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const CLOUD_FRAG = /* glsl */ `
  ${CLOUD_ALPHA}
  uniform sampler2D cloudMap;
  uniform sampler2D landSoft;
  uniform vec3 sunDir;
  uniform float opacity;
  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  void main() {
    vec3 N = normalize(vWorldNormal);
    vec3 L = normalize(sunDir);
    vec3 V = normalize(cameraPosition - vWorldPos);
    float a = cloudCover(cloudMap, landSoft, vUv);
    float mu = dot(N, L);
    vec3 sunTint = mix(vec3(1.0, 0.5, 0.26), vec3(1.0, 0.98, 0.95), smoothstep(-0.02, 0.2, mu));
    float lit = smoothstep(-0.06, 0.3, mu);
    // Thick clouds are brighter on top; silver lining at grazing view toward the sun.
    float forward = pow(max(dot(-V, L), 0.0), 8.0) * (1.0 - a) * 0.8;
    vec3 col = sunTint * lit * (0.92 + forward) * mix(0.72, 1.0, a);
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
  normal: Texture;
  ocean: Texture;
  landSoft: Texture;
}

export class Earth {
  group = new Group(); // rotates with the Earth (body-fixed frame)
  surface: Mesh;
  clouds: Mesh;
  material: ShaderMaterial;
  cloudMaterial: ShaderMaterial;

  constructor(tex: EarthTextures, renderer: WebGLRenderer) {
    const aniso = renderer.capabilities.getMaxAnisotropy();
    tex.day.colorSpace = SRGBColorSpace;
    for (const t of [tex.day, tex.lights, tex.normal, tex.ocean]) {
      t.anisotropy = aniso;
      t.minFilter = LinearMipmapLinearFilter;
      t.magFilter = LinearFilter;
    }
    const geo = new SphereGeometry(1, 384, 192);
    this.material = new ShaderMaterial({
      vertexShader: SURFACE_VERT,
      fragmentShader: SURFACE_FRAG,
      uniforms: {
        dayMap: new Uniform(tex.day),
        lightsMap: new Uniform(tex.lights),
        normalMap: new Uniform(tex.normal),
        oceanMap: new Uniform(tex.ocean),
        cloudMap: new Uniform<Texture | null>(null),
        landSoft: new Uniform(tex.landSoft),
        hasClouds: new Uniform(0),
        sunDir: new Uniform(new Vector3(1, 0, 0)),
        earthAxis: new Uniform(new Vector3(0, 1, 0)),
        nightGain: new Uniform(2.4),
        reliefStrength: new Uniform(1.6),
        time: new Uniform(0),
      },
    });
    this.surface = new Mesh(geo, this.material);
    this.surface.name = 'earth';
    this.group.add(this.surface);

    this.cloudMaterial = new ShaderMaterial({
      vertexShader: SURFACE_VERT,
      fragmentShader: CLOUD_FRAG,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      uniforms: {
        cloudMap: new Uniform<Texture | null>(null),
        landSoft: new Uniform(tex.landSoft),
        sunDir: new Uniform(new Vector3(1, 0, 0)),
        opacity: new Uniform(0.95),
      },
    });
    this.clouds = new Mesh(new SphereGeometry(1.0065, 256, 128), this.cloudMaterial);
    this.clouds.visible = false;
    this.clouds.renderOrder = 2;
    this.group.add(this.clouds);
  }

  setClouds(tex: Texture, renderer: WebGLRenderer) {
    tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    tex.minFilter = LinearMipmapLinearFilter;
    this.material.uniforms.cloudMap.value = tex;
    this.material.uniforms.hasClouds.value = 1;
    this.cloudMaterial.uniforms.cloudMap.value = tex;
    this.clouds.visible = true;
  }

  setCloudsVisible(on: boolean) {
    this.clouds.visible = on && this.cloudMaterial.uniforms.cloudMap.value !== null;
    this.material.uniforms.hasClouds.value = this.clouds.visible ? 1 : 0;
  }

  update(sunDir: Vector3, time: number) {
    this.material.uniforms.sunDir.value.copy(sunDir);
    this.material.uniforms.time.value = time;
    this.cloudMaterial.uniforms.sunDir.value.copy(sunDir);
    // Earth axis in world = group's local +Y (rotation is about Y, so it stays +Y).
    this.material.uniforms.earthAxis.value.set(0, 1, 0);
  }
}

