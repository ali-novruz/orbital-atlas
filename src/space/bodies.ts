/** The Sun (directional source + bloom-friendly disc/corona billboard) and the Moon at its true position. */
import {
  AdditiveBlending,
  Group,
  Matrix4,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  SphereGeometry,
  SRGBColorSpace,
  Texture,
  Uniform,
  Vector3,
} from 'three';
import { KM } from '../astro/astro';

export const SUN_DIST = 2000;
const SUN_ANG_R = 0.2666 * (Math.PI / 180);

const BILLBOARD_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv * 2.0 - 1.0;
    vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    vec2 scale = vec2(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz));
    mv.xy += position.xy * scale;
    gl_Position = projectionMatrix * mv;
  }
`;
const SUN_FRAG = /* glsl */ `
  uniform float discFrac;   // disc radius as fraction of quad half-size
  uniform float time;
  varying vec2 vUv;
  void main() {
    float r = length(vUv);
    float d = r / discFrac;
    // Limb-darkened photosphere
    float mu = sqrt(max(0.0, 1.0 - d * d));
    vec3 disc = vec3(1.0, 0.95, 0.86) * (0.35 + 0.65 * pow(mu, 0.55)) * step(d, 1.0) * 60.0;
    // Tight glare, faint corona and thin six-point diffraction spikes (as a camera would see it).
    float dd = max(d - 1.0, 0.0);
    float ang = atan(vUv.y, vUv.x);
    float glare = exp(-dd * 2.6) * 1.4 + exp(-dd * 0.35) * 0.08;
    float spikes = pow(abs(cos(ang * 3.0 + 0.4)), 400.0) * exp(-dd * 0.16) * 0.9;
    float shimmer = 0.85 + 0.15 * sin(ang * 40.0 + time * 0.2);
    float glow = (glare + spikes * shimmer) * smoothstep(1.0, 0.5, r);
    vec3 col = disc + vec3(1.0, 0.86, 0.66) * glow * step(1.0, d);
    gl_FragColor = vec4(col, 1.0);
  }
`;

const MOON_VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vN;
  void main() {
    vUv = uv;
    vN = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const MOON_FRAG = /* glsl */ `
  uniform sampler2D map;
  uniform vec3 sunDir;
  varying vec2 vUv;
  varying vec3 vN;
  void main() {
    vec3 N = normalize(vN);
    float mu = dot(N, normalize(sunDir));
    // Lommel–Seeliger-ish: lunar regolith looks flat-lit with a sharp terminator.
    float lit = max(mu, 0.0);
    float ls = lit / (lit + 0.25) * 1.25;
    vec3 albedo = texture2D(map, vUv).rgb;
    vec3 col = albedo * ls * 1.4 + albedo * 0.004; // faint earthshine
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export class Sun {
  mesh: Mesh;
  material: ShaderMaterial;
  constructor() {
    const half = SUN_DIST * Math.tan(SUN_ANG_R) * 14; // quad half-size: disc + corona
    this.material = new ShaderMaterial({
      vertexShader: BILLBOARD_VERT,
      fragmentShader: SUN_FRAG,
      blending: AdditiveBlending,
      depthWrite: false,
      transparent: true,
      uniforms: { discFrac: new Uniform(1 / 14), time: new Uniform(0) },
    });
    this.mesh = new Mesh(new PlaneGeometry(2, 2), this.material);
    this.mesh.scale.setScalar(half);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -5;
  }
  update(sunDir: Vector3, time: number, cameraPos: Vector3) {
    this.mesh.position.copy(sunDir).multiplyScalar(SUN_DIST).add(cameraPos);
    this.material.uniforms.time.value = time;
  }
}

export class Moon {
  group = new Group();
  mesh: Mesh;
  material: ShaderMaterial;
  static RADIUS = 1737.4 * KM;
  private m = new Matrix4();
  constructor(tex: Texture) {
    tex.colorSpace = SRGBColorSpace;
    this.material = new ShaderMaterial({
      vertexShader: MOON_VERT,
      fragmentShader: MOON_FRAG,
      uniforms: { map: new Uniform(tex), sunDir: new Uniform(new Vector3(1, 0, 0)) },
    });
    this.mesh = new Mesh(new SphereGeometry(Moon.RADIUS, 96, 48), this.material);
    this.mesh.name = 'moon';
    this.group.add(this.mesh);
  }
  update(pos: Vector3, sunDir: Vector3) {
    this.group.position.copy(pos);
    // Tidal lock: lunar longitude 0 (texture centre, local +X) faces the Earth.
    const x = pos.clone().negate().normalize();
    const y = new Vector3(0, 1, 0).sub(x.clone().multiplyScalar(x.y)).normalize();
    const z = new Vector3().crossVectors(x, y);
    this.m.makeBasis(x, y, z);
    this.mesh.quaternion.setFromRotationMatrix(this.m);
    this.material.uniforms.sunDir.value.copy(sunDir);
  }
}
