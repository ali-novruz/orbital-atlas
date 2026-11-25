/**
 * Celestial sphere in J2000 (EQJ), rotated into the of-date frame by the precession matrix.
 *  - NASA SVS Deep Star Maps 2020 (Milky Way + faint stars) as a background sphere
 *  - HYG v4.1 naked-eye stars (mag ≤ 6.5) as crisp point sprites, coloured by B−V temperature
 *  - IAU constellation figures (d3-celestial) as an optional overlay
 */
import {
  AdditiveBlending,
  BackSide,
  BufferAttribute,
  BufferGeometry,
  Group,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  Points,
  ShaderMaterial,
  SphereGeometry,
  SRGBColorSpace,
  Texture,
  Uniform,
  Vector3,
} from 'three';
import { raDecToScene } from '../astro/astro';

export const SKY_R = 2400;

const SKY_VERT = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const SKY_FRAG = /* glsl */ `
  uniform sampler2D map;
  uniform float gain;
  varying vec3 vDir;
  void main() {
    vec3 d = normalize(vDir);
    // scene (x, y, z) = equatorial (X, Z, -Y)
    float ra = atan(-d.z, d.x);
    float dec = asin(clamp(d.y, -1.0, 1.0));
    vec2 uv = vec2(fract(0.5 - ra / 6.2831853), 0.5 + dec / 3.1415927);
    vec3 c = texture2D(map, uv).rgb;
    gl_FragColor = vec4(c * gain, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const STAR_VERT = /* glsl */ `
  attribute float mag;
  attribute vec3 color;
  uniform float pixelRatio;
  uniform float time;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vColor = color;
    // Flux relative to mag 0, mapped to sprite size + brightness.
    float flux = pow(10.0, -0.4 * mag);
    float tw = 1.0 + 0.06 * sin(time * (1.3 + fract(position.x * 13.1) * 2.0) + position.y);
    vAlpha = clamp(0.25 + flux * 1.6, 0.0, 3.0) * tw;
    gl_PointSize = clamp(1.4 + 3.2 * pow(flux, 0.35), 1.2, 9.0) * pixelRatio;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const STAR_FRAG = /* glsl */ `
  uniform float uGain;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    float r2 = dot(p, p);
    if (r2 > 1.0) discard;
    float core = exp(-r2 * 7.0);
    gl_FragColor = vec4(vColor * core * vAlpha * uGain, 1.0);
  }
`;

/** Approximate star colour from B−V (Ballesteros 2012 → temperature → blackbody-ish RGB). */
function bvToRgb(bv: number): [number, number, number] {
  const t = 4600 * (1 / (0.92 * bv + 1.7) + 1 / (0.92 * bv + 0.62));
  const k = t / 100;
  let r: number, g: number, b: number;
  if (k <= 66) {
    r = 255;
    g = 99.47 * Math.log(k) - 161.12;
    b = k <= 19 ? 0 : 138.52 * Math.log(k - 10) - 305.04;
  } else {
    r = 329.7 * Math.pow(k - 60, -0.1332);
    g = 288.12 * Math.pow(k - 60, -0.0755);
    b = 255;
  }
  const c = (x: number) => Math.min(255, Math.max(0, x)) / 255;
  // Desaturate a little: the eye sees star colours faintly.
  const [R, G, B] = [c(r), c(g), c(b)];
  const m = (R + G + B) / 3;
  return [m + (R - m) * 0.75, m + (G - m) * 0.75, m + (B - m) * 0.75];
}

export interface StarCatalog {
  stars: [number, number, number, number, string][];
}
export interface Constellation {
  id: string;
  name: string;
  label: [number, number] | null;
  lines: [number, number][][];
}

export class Sky {
  group = new Group();
  starMaterial: ShaderMaterial;
  constellations: LineSegments;
  named: { name: string; pos: Vector3; mag: number }[] = [];
  constellationLabels: { name: string; pos: Vector3 }[] = [];
  skyMaterial: ShaderMaterial;

  constructor(skyTex: Texture, catalog: StarCatalog, consts: Constellation[], pixelRatio: number) {
    skyTex.colorSpace = SRGBColorSpace;
    this.group.matrixAutoUpdate = false;

    this.skyMaterial = new ShaderMaterial({
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      side: BackSide,
      depthWrite: false,
      uniforms: { map: new Uniform(skyTex), gain: new Uniform(0.55) },
    });
    const sphere = new Mesh(new SphereGeometry(SKY_R, 96, 48), this.skyMaterial);
    sphere.renderOrder = -10;
    sphere.frustumCulled = false;
    this.group.add(sphere);

    const n = catalog.stars.length;
    const pos = new Float32Array(n * 3);
    const col = new Float32Array(n * 3);
    const mag = new Float32Array(n);
    const v = new Vector3();
    catalog.stars.forEach(([ra, dec, m, bv, name], i) => {
      raDecToScene(ra, dec, SKY_R * 0.98, v);
      v.toArray(pos, i * 3);
      const [r, g, b] = bvToRgb(bv);
      col.set([r, g, b], i * 3);
      mag[i] = m;
      if (name && m < 2.2) this.named.push({ name, pos: v.clone(), mag: m });
    });
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(pos, 3));
    geo.setAttribute('color', new BufferAttribute(col, 3));
    geo.setAttribute('mag', new BufferAttribute(mag, 1));
    this.starMaterial = new ShaderMaterial({
      vertexShader: STAR_VERT,
      fragmentShader: STAR_FRAG,
      blending: AdditiveBlending,
      depthWrite: false,
      transparent: true,
      uniforms: { pixelRatio: new Uniform(pixelRatio), time: new Uniform(0), uGain: new Uniform(1) },
    });
    const points = new Points(geo, this.starMaterial);
    points.frustumCulled = false;
    points.renderOrder = -9;
    this.group.add(points);

    // Constellation figures
    const segs: number[] = [];
    const a = new Vector3();
    const b = new Vector3();
    for (const c of consts) {
      for (const line of c.lines) {
        for (let i = 0; i < line.length - 1; i++) {
          const [ra1, d1] = line[i];
          const [ra2, d2] = line[i + 1];
          raDecToScene((((ra1 + 360) % 360) / 15), d1, SKY_R * 0.97, a);
          raDecToScene((((ra2 + 360) % 360) / 15), d2, SKY_R * 0.97, b);
          segs.push(...a.toArray(), ...b.toArray());
        }
      }
      if (c.label) {
        this.constellationLabels.push({
          name: c.name,
          pos: raDecToScene((((c.label[0] + 360) % 360) / 15), c.label[1], SKY_R * 0.97),
        });
      }
    }
    const lg = new BufferGeometry();
    lg.setAttribute('position', new BufferAttribute(new Float32Array(segs), 3));
    this.constellations = new LineSegments(
      lg,
      new LineBasicMaterial({ color: 0x6f8fc0, transparent: true, opacity: 0.22, depthWrite: false, blending: AdditiveBlending }),
    );
    this.constellations.frustumCulled = false;
    this.constellations.visible = false;
    this.group.add(this.constellations);
  }

  /** Swap the deep-sky map (progressive boot: 4K first, 8K once streamed in); the old one is freed. */
  setMap(tex: Texture) {
    tex.colorSpace = SRGBColorSpace;
    const prev = this.skyMaterial.uniforms.map.value as Texture;
    this.skyMaterial.uniforms.map.value = tex;
    if (prev !== tex) prev.dispose();
  }

  update(time: number) {
    this.starMaterial.uniforms.time.value = time;
  }
}
