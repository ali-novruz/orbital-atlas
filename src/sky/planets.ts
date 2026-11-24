/**
 * Naked-eye planets at their real positions (astronomy-engine, geocentric, J2000 — drawn inside the
 * precessed sky group). Size and brightness follow the computed visual magnitude.
 */
import * as A from 'astronomy-engine';
import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, Points, ShaderMaterial, Uniform, Vector3 } from 'three';
import { eqToScene } from '../astro/astro';
import { SKY_R } from '../space/sky';

export const PLANETS: { body: A.Body; key: string; color: string }[] = [
  { body: A.Body.Mercury, key: 'Mercury', color: '#e8dcc8' },
  { body: A.Body.Venus, key: 'Venus', color: '#fff6dc' },
  { body: A.Body.Mars, key: 'Mars', color: '#ffb08a' },
  { body: A.Body.Jupiter, key: 'Jupiter', color: '#ffe9c8' },
  { body: A.Body.Saturn, key: 'Saturn', color: '#f5e2b0' },
];

const VERT = /* glsl */ `
  attribute float aSize;
  attribute vec3 aColor;
  uniform float uPixelRatio;
  varying vec3 vColor;
  void main() {
    vColor = aColor;
    gl_PointSize = aSize * uPixelRatio;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const FRAG = /* glsl */ `
  varying vec3 vColor;
  void main() {
    vec2 q = gl_PointCoord * 2.0 - 1.0;
    float r2 = dot(q, q);
    if (r2 > 1.0) discard;
    float a = exp(-r2 * 6.0) * 1.8 + exp(-r2 * 1.6) * 0.25;
    gl_FragColor = vec4(vColor * a, 1.0);
  }
`;

export class Planets {
  points: Points;
  positions: Vector3[] = PLANETS.map(() => new Vector3());
  mags: number[] = PLANETS.map(() => 0);
  private geo = new BufferGeometry();
  private last = 0;

  constructor(pixelRatio: number) {
    const n = PLANETS.length;
    this.geo.setAttribute('position', new BufferAttribute(new Float32Array(n * 3), 3));
    this.geo.setAttribute('aSize', new BufferAttribute(new Float32Array(n), 1));
    const col = new Float32Array(n * 3);
    PLANETS.forEach((p, i) => {
      const c = new Color(p.color).convertSRGBToLinear();
      col.set([c.r, c.g, c.b], i * 3);
    });
    this.geo.setAttribute('aColor', new BufferAttribute(col, 3));
    this.points = new Points(
      this.geo,
      new ShaderMaterial({
        vertexShader: VERT,
        fragmentShader: FRAG,
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        uniforms: { uPixelRatio: new Uniform(pixelRatio) },
      }),
    );
    this.points.frustumCulled = false;
    this.points.renderOrder = -8;
    this.points.visible = false;
  }

  /** Recompute positions (at most every 2 s of simulated time change). */
  update(date: Date) {
    const t = date.getTime();
    if (Math.abs(t - this.last) < 2000) return;
    this.last = t;
    const pos = this.geo.getAttribute('position') as BufferAttribute;
    const size = this.geo.getAttribute('aSize') as BufferAttribute;
    PLANETS.forEach((p, i) => {
      const v = A.GeoVector(p.body, date, true); // EQJ, AU, light-time corrected
      const d = Math.hypot(v.x, v.y, v.z);
      eqToScene((v.x / d) * SKY_R * 0.96, (v.y / d) * SKY_R * 0.96, (v.z / d) * SKY_R * 0.96, this.positions[i]);
      pos.setXYZ(i, this.positions[i].x, this.positions[i].y, this.positions[i].z);
      const mag = A.Illumination(p.body, date).mag;
      this.mags[i] = mag;
      size.setX(i, Math.max(4, Math.min(16, 9 - mag * 1.6)));
    });
    pos.needsUpdate = true;
    size.needsUpdate = true;
  }
}
