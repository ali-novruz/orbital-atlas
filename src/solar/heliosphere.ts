/**
 * Heliosphere boundary layer:
 *  - Termination Shock (~90 AU upwind nose; Voyager 1 crossed at 94 AU, Voyager 2 at 84 AU)
 *  - Heliopause (~121 AU upwind nose facing the interstellar wind apex, ecliptic lon 255.4°, lat +5.2°;
 *    Voyager 1 crossed at 121.6 AU in Aug 2012, Voyager 2 at 119.0 AU in Nov 2018; elongated heliotail
 *    extending downstream to ~270 AU).
 *
 * Vertex positions store AU coordinates directly; HELIO_VS maps them through helioDistAt() so Voyager 1 (172 AU)
 * and Voyager 2 (144 AU) always sit visibly outside the Heliopause at both Visual and True scales.
 */
import {
  AdditiveBlending,
  Color,
  DoubleSide,
  Group,
  Mesh,
  ShaderMaterial,
  SphereGeometry,
  Uniform,
  Vector3,
} from 'three';
import { eclToScene } from './ephem';
import { HELIO_FS, HELIO_VS } from './shaders';

const DEG = Math.PI / 180;
/** Local Interstellar Medium (LISM) inflow apex direction (ecliptic lon 255.4°, lat +5.2°, IBEX/Ulysses). */
const APEX_LON = 255.4 * DEG;
const APEX_LAT = 5.2 * DEG;
const APEX_SCENE = eclToScene(
  Math.cos(APEX_LAT) * Math.cos(APEX_LON),
  Math.cos(APEX_LAT) * Math.sin(APEX_LON),
  Math.sin(APEX_LAT),
  new Vector3(),
).normalize();

/**
 * Deform a unit sphere into an asymmetric cometary/teardrop heliosphere shell in AU coordinates:
 * upwind nose = `noseAu`, flanks ≈ `flankAu`, elongated downwind tail = `tailAu`.
 */
function buildHelioGeometry(noseAu: number, flankAu: number, tailAu: number): SphereGeometry {
  const geo = new SphereGeometry(1, 64, 40);
  const pos = geo.getAttribute('position');
  const v = new Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.set(pos.getX(i), pos.getY(i), pos.getZ(i)).normalize();
    const cosA = v.dot(APEX_SCENE); // +1 at upwind nose, -1 at heliotail
    let rAu: number;
    if (cosA >= 0) {
      // Slightly blunted bow from nose to flanks
      const t = Math.pow(cosA, 1.35);
      rAu = flankAu + (noseAu - flankAu) * t;
    } else {
      // Smooth elongation into the heliotail
      const t = Math.pow(-cosA, 1.55);
      rAu = flankAu + (tailAu - flankAu) * t;
    }
    pos.setXYZ(i, v.x * rAu, v.y * rAu, v.z * rAu);
  }
  geo.computeVertexNormals();
  return geo;
}

export class HeliosphereLayer {
  readonly group = new Group();
  enabled = true;
  private shockMesh: Mesh;
  private pauseMesh: Mesh;
  private shockMat: ShaderMaterial;
  private pauseMat: ShaderMaterial;
  /** Upwind nose anchor in scene units (for optional 3D label). */
  readonly noseWorld = new Vector3();
  readonly shockWorld = new Vector3();
  /** Current computed visibility alpha (0..1). */
  alpha = 0;

  constructor() {
    this.group.name = 'heliosphere';

    // Termination Shock (~90 AU nose, ~105 AU flank, ~155 AU tail)
    this.shockMat = new ShaderMaterial({
      vertexShader: HELIO_VS,
      fragmentShader: HELIO_FS,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      blending: AdditiveBlending,
      uniforms: {
        uScale: new Uniform(0),
        uColor: new Uniform(new Color(0xf0b264)),
        uApexDir: new Uniform(APEX_SCENE.clone()),
        uOpacity: new Uniform(0),
        uTime: new Uniform(0),
        uGrid: new Uniform(0.35),
      },
    });
    this.shockMesh = new Mesh(buildHelioGeometry(90, 102, 155), this.shockMat);
    this.shockMesh.frustumCulled = false;
    this.shockMesh.renderOrder = 2;

    // Heliopause (~121 AU nose, ~148 AU flank, ~265 AU tail)
    this.pauseMat = new ShaderMaterial({
      vertexShader: HELIO_VS,
      fragmentShader: HELIO_FS,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      blending: AdditiveBlending,
      uniforms: {
        uScale: new Uniform(0),
        uColor: new Uniform(new Color(0x52c4f0)),
        uApexDir: new Uniform(APEX_SCENE.clone()),
        uOpacity: new Uniform(0),
        uTime: new Uniform(0),
        uGrid: new Uniform(1.0),
      },
    });
    this.pauseMesh = new Mesh(buildHelioGeometry(121, 146, 265), this.pauseMat);
    this.pauseMesh.frustumCulled = false;
    this.pauseMesh.renderOrder = 3;

    this.group.add(this.shockMesh, this.pauseMesh);
  }

  /**
   * Update heliosphere shader & visibility.
   * Fades in naturally as camera pulls back past the Kuiper Belt, or whenever Voyager 1 / Voyager 2 is focused.
   */
  update(s: number, timeSec: number, camDistFromSun: number, helioRefDist: number, forceShow: boolean) {
    if (!this.enabled) {
      this.group.visible = false;
      this.alpha = 0;
      return;
    }
    // helioRefDist = helioDistAt(121 AU, s): keep Kuiper Belt view (zoomK ~1.85) clean;
    // unveil Termination Shock & Heliopause smoothly as camera pulls out past ~1.55x of 121 AU (or when forced).
    const ratio = camDistFromSun / Math.max(helioRefDist, 1);
    const zoomFade = Math.max(0, Math.min(1, (ratio - 1.55) / 1.1));
    const a = forceShow ? Math.max(0.75, zoomFade) : zoomFade;
    this.alpha = a;
    this.group.visible = a > 0.006;
    if (!this.group.visible) return;

    this.pauseMat.uniforms.uScale.value = s;
    this.pauseMat.uniforms.uTime.value = timeSec;
    this.pauseMat.uniforms.uOpacity.value = a * 0.48;

    this.shockMat.uniforms.uScale.value = s;
    this.shockMat.uniforms.uTime.value = timeSec;
    this.shockMat.uniforms.uOpacity.value = a * 0.24;

    this.noseWorld.copy(APEX_SCENE).multiplyScalar(helioRefDist);
    // Offset Termination Shock label slightly above the nose axis so the two pills never collide
    this.shockWorld.copy(APEX_SCENE).multiplyScalar(helioRefDist * (90 / 121) ** (0.571 * (1 - s) + s));
    this.shockWorld.y += helioRefDist * 0.22;
  }

  dispose() {
    this.shockMesh.geometry.dispose();
    this.pauseMesh.geometry.dispose();
    this.shockMat.dispose();
    this.pauseMat.dispose();
    this.group.clear();
  }
}
