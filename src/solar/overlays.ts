/**
 * 3D educational overlays for SolarScene:
 *  - Habitable Zone annular ring (conservative 0.95–1.67 AU, Kopparapu et al. 2013)
 *  - Axial-tilt spin pole vector + equatorial plane + ecliptic normal reference
 *  - Quiz belt highlight ring (Main Asteroid Belt, Jupiter Trojans L4/L5, Kuiper Belt)
 */
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  Group,
  Line,
  LineBasicMaterial,
  LineLoop,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  ShaderMaterial,
  Uniform,
  Vector3,
} from 'three';
import type { BeltKind } from './belts';
import { helioDistAt } from './scale';

const AU_KM = 149_597_870.7;

const HZ_VS = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_vertex>
  uniform float uExtent;
  varying vec2 vPos;
  void main() {
    vec2 p = position.xy * uExtent;
    vPos = p;
    vec4 wp = vec4(p.x, 0.0, p.y, 1.0);
    gl_Position = projectionMatrix * viewMatrix * wp;
    #include <logdepthbuf_vertex>
  }
`;

const HZ_FS = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_fragment>
  uniform float uInner;
  uniform float uEarth;
  uniform float uOuter;
  uniform float uTime;
  varying vec2 vPos;

  void main() {
    #include <logdepthbuf_fragment>
    float r = length(vPos);
    if (r < uInner * 0.72 || r > uOuter * 1.12) discard;

    // Conservative Habitable Zone band (0.95 – 1.67 AU)
    float span = max(1e-4, uOuter - uInner);
    float inEdge = smoothstep(uInner - span * 0.14, uInner + span * 0.04, r);
    float outEdge = 1.0 - smoothstep(uOuter - span * 0.08, uOuter + span * 0.14, r);
    float band = inEdge * outEdge;

    // Subtle glowing edge hairlines at inner (0.95 AU), Earth (1.00 AU), and outer (1.67 AU)
    float wLine = max(span * 0.012, 0.0005);
    float innerRing = exp(-pow((r - uInner) / wLine, 2.0));
    float earthRing = exp(-pow((r - uEarth) / (wLine * 0.85), 2.0));
    float outerRing = exp(-pow((r - uOuter) / wLine, 2.0));

    // Gentle radial shimmer
    float ang = atan(vPos.y, vPos.x);
    float wave = 0.88 + 0.12 * sin(ang * 6.0 - uTime * 0.45);

    vec3 warmEdge = vec3(0.95, 0.68, 0.32);
    vec3 hzGreen = vec3(0.26, 0.86, 0.64);
    vec3 coolOuter = vec3(0.32, 0.72, 0.96);

    float t = clamp((r - uInner) / span, 0.0, 1.0);
    vec3 col = mix(hzGreen, coolOuter, smoothstep(0.55, 1.0, t));
    col = mix(col, warmEdge, innerRing * 0.65);
    col += vec3(0.55, 0.98, 0.80) * (earthRing * 0.35 + outerRing * 0.25);

    float alpha = band * 0.22 * wave + innerRing * 0.34 + earthRing * 0.18 + outerRing * 0.26;
    if (alpha < 0.004) discard;
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.62));
  }
`;

export class HabitableZoneOverlay {
  readonly mesh: Mesh;
  private mat: ShaderMaterial;
  readonly labelWorld = new Vector3();
  private _visible = false;

  constructor() {
    const geo = new PlaneGeometry(2, 2, 1, 1);
    this.mat = new ShaderMaterial({
      vertexShader: HZ_VS,
      fragmentShader: HZ_FS,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      blending: AdditiveBlending,
      uniforms: {
        uExtent: new Uniform(1),
        uInner: new Uniform(0.95),
        uEarth: new Uniform(1.0),
        uOuter: new Uniform(1.67),
        uTime: new Uniform(0),
      },
    });
    this.mesh = new Mesh(geo, this.mat);
    this.mesh.name = 'solar-habitable-zone';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    this.mesh.visible = false;
  }

  get visible() {
    return this._visible;
  }

  setVisible(on: boolean) {
    this._visible = on;
    this.mesh.visible = on;
  }

  update(scaleS: number, elapsedSec: number) {
    if (!this._visible) return;
    const rIn = helioDistAt(0.95 * AU_KM, scaleS);
    const rEarth = helioDistAt(1.0 * AU_KM, scaleS);
    const rOut = helioDistAt(1.67 * AU_KM, scaleS);
    this.mat.uniforms.uInner.value = rIn;
    this.mat.uniforms.uEarth.value = rEarth;
    this.mat.uniforms.uOuter.value = rOut;
    this.mat.uniforms.uExtent.value = rOut * 1.18;
    this.mat.uniforms.uTime.value = elapsedSec;
    const mid = (rIn + rOut) * 0.5;
    this.labelWorld.set(mid * 0.707, 0, -mid * 0.707);
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mat.dispose();
  }
}

const BELT_HI_VS = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_vertex>
  uniform float uExtent;
  varying vec2 vPos;
  void main() {
    vec2 p = position.xy * uExtent;
    vPos = p;
    gl_Position = projectionMatrix * viewMatrix * vec4(p.x, 0.0, p.y, 1.0);
    #include <logdepthbuf_vertex>
  }
`;

const BELT_HI_FS = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_fragment>
  uniform float uInner;
  uniform float uOuter;
  uniform float uTime;
  uniform vec3 uColor;
  uniform float uTrojanMode;
  uniform float uJupAngle;
  varying vec2 vPos;

  void main() {
    #include <logdepthbuf_fragment>
    float r = length(vPos);
    float span = max(1e-4, uOuter - uInner);
    if (r < uInner - span * 0.2 || r > uOuter + span * 0.2) discard;

    float inEdge = smoothstep(uInner - span * 0.12, uInner + span * 0.05, r);
    float outEdge = 1.0 - smoothstep(uOuter - span * 0.05, uOuter + span * 0.12, r);
    float band = inEdge * outEdge;

    float wLine = max(span * 0.03, 0.001);
    float border = exp(-pow((r - uInner) / wLine, 2.0)) + exp(-pow((r - uOuter) / wLine, 2.0));

    float lobe = 1.0;
    if (uTrojanMode > 0.5) {
      float a = atan(-vPos.y, vPos.x);
      float d1 = abs(atan(sin(a - (uJupAngle + 1.0472)), cos(a - (uJupAngle + 1.0472))));
      float d2 = abs(atan(sin(a - (uJupAngle - 1.0472)), cos(a - (uJupAngle - 1.0472))));
      lobe = max(smoothstep(0.62, 0.12, d1), smoothstep(0.62, 0.12, d2));
    }

    float pulse = 0.78 + 0.22 * sin(uTime * 3.4);
    float alpha = (band * 0.24 + border * 0.48) * lobe * pulse;
    if (alpha < 0.005) discard;
    gl_FragColor = vec4(uColor, clamp(alpha, 0.0, 0.75));
  }
`;

export const BELT_AU_RANGES: Record<BeltKind, [number, number]> = {
  mainBelt: [2.1, 3.3],
  trojans: [4.7, 5.75],
  kuiper: [29.5, 55.0],
};

export class BeltHighlightOverlay {
  readonly mesh: Mesh;
  private mat: ShaderMaterial;
  active: BeltKind | null = null;

  constructor() {
    const geo = new PlaneGeometry(2, 2, 1, 1);
    this.mat = new ShaderMaterial({
      vertexShader: BELT_HI_VS,
      fragmentShader: BELT_HI_FS,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      blending: AdditiveBlending,
      uniforms: {
        uExtent: new Uniform(1),
        uInner: new Uniform(1),
        uOuter: new Uniform(2),
        uTime: new Uniform(0),
        uColor: new Uniform(new Color('#6ff0a8')),
        uTrojanMode: new Uniform(0),
        uJupAngle: new Uniform(0),
      },
    });
    this.mesh = new Mesh(geo, this.mat);
    this.mesh.name = 'solar-belt-highlight';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
    this.mesh.visible = false;
  }

  set(kind: BeltKind | null, color = '#6ff0a8') {
    this.active = kind;
    this.mesh.visible = !!kind;
    if (kind) (this.mat.uniforms.uColor.value as Color).set(color);
  }

  update(scaleS: number, elapsedSec: number, jupiterLonRad: number) {
    if (!this.active) return;
    const [aIn, aOut] = BELT_AU_RANGES[this.active];
    const rIn = helioDistAt(aIn * AU_KM, scaleS);
    const rOut = helioDistAt(aOut * AU_KM, scaleS);
    this.mat.uniforms.uInner.value = rIn;
    this.mat.uniforms.uOuter.value = rOut;
    this.mat.uniforms.uExtent.value = rOut * 1.25;
    this.mat.uniforms.uTime.value = elapsedSec;
    this.mat.uniforms.uTrojanMode.value = this.active === 'trojans' ? 1 : 0;
    this.mat.uniforms.uJupAngle.value = jupiterLonRad;
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mat.dispose();
  }
}

export class AxialAxisOverlay {
  readonly group = new Group();
  private tiltGroup = new Group();
  private rodMat: MeshBasicMaterial;
  private coneMat: MeshBasicMaterial;
  private eqMat: LineBasicMaterial;
  private normalMat: LineBasicMaterial;
  private geometries: BufferGeometry[] = [];

  constructor() {
    this.group.name = 'solar-axial-overlay';
    this.group.visible = false;
    this.tiltGroup.matrixAutoUpdate = false;
    this.group.add(this.tiltGroup);

    // Tilted spin axis rod (-1.9R .. +1.9R) + North pole arrowhead
    const rodGeo = new CylinderGeometry(0.022, 0.022, 3.7, 12);
    this.rodMat = new MeshBasicMaterial({ color: 0x7ce6ff, transparent: true, opacity: 0.92, depthWrite: false });
    const rod = new Mesh(rodGeo, this.rodMat);
    const coneGeo = new ConeGeometry(0.075, 0.24, 16);
    this.coneMat = new MeshBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.98, depthWrite: false });
    const cone = new Mesh(coneGeo, this.coneMat);
    cone.position.y = 1.92;
    this.tiltGroup.add(rod, cone);
    this.geometries.push(rodGeo, coneGeo);

    // Equatorial plane hairline ring at 1.38R
    const eqSegs = 96;
    const eqPos = new Float32Array(eqSegs * 3);
    for (let i = 0; i < eqSegs; i++) {
      const a = (i / eqSegs) * Math.PI * 2;
      eqPos[i * 3] = Math.cos(a) * 1.38;
      eqPos[i * 3 + 1] = 0;
      eqPos[i * 3 + 2] = Math.sin(a) * 1.38;
    }
    const eqGeo = new BufferGeometry();
    eqGeo.setAttribute('position', new BufferAttribute(eqPos, 3));
    this.eqMat = new LineBasicMaterial({ color: 0x7ce6ff, transparent: true, opacity: 0.65, depthWrite: false });
    this.tiltGroup.add(new LineLoop(eqGeo, this.eqMat));
    this.geometries.push(eqGeo);

    // Ecliptic normal reference vertical line (un-tilted world Y)
    const normGeo = new BufferGeometry();
    normGeo.setAttribute('position', new BufferAttribute(new Float32Array([0, -1.75, 0, 0, 1.75, 0]), 3));
    this.normalMat = new LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.34, depthWrite: false });
    this.group.add(new Line(normGeo, this.normalMat));
    this.geometries.push(normGeo);
  }

  update(worldPos: Vector3, radius: number, tiltMatrix: Matrix4) {
    this.group.visible = true;
    this.group.position.copy(worldPos);
    this.group.scale.setScalar(radius);
    this.tiltGroup.matrix.copy(tiltMatrix);
    this.tiltGroup.matrixWorldNeedsUpdate = true;
  }

  hide() {
    this.group.visible = false;
  }

  dispose() {
    for (const g of this.geometries) g.dispose();
    this.rodMat.dispose();
    this.coneMat.dispose();
    this.eqMat.dispose();
    this.normalMat.dispose();
  }
}
