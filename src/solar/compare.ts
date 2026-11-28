/**
 * Side-by-side 3D comparison of two bodies at their true relative size (both radii in the same unit, km / 6371),
 * rendered by the Solar scene's renderer into its own Scene while the comparison is open.
 *
 * Materials reuse the bodies' live uniforms (map, hasMap, SDO, time…) by reference, so a 4K map that arrives in the
 * main view also sharpens here; only the view-dependent uniforms (light, ring plane, cut) are this view's own.
 * Spin: each body turns at SPIN_X × its real sidereal rate (sign = direction), so Jupiter visibly outspins Earth
 * and Venus turns backwards; axial tilt = the real obliquity, pole tipped toward the viewer's right.
 */
import { Group, Matrix4, Mesh, PerspectiveCamera, Scene, ShaderMaterial, Sphere, SphereGeometry, Uniform, Vector3, Vector4, type WebGLRenderer } from 'three';
import { aimCutaway, cutUniforms, makeCutawayFaces, type CutawayFaces } from './interior';
import { LAB } from './lab-data';
import type { BodyLook } from './look';
import { PLANET_FS, PLANET_VS, RING_FS, RING_VS, SUN_FS } from './shaders';
import type { BodyDef, BodyId } from './types';

export const SPIN_X = 2000;
const UNIT_KM = 6371;
const DEG = Math.PI / 180;

export interface CompareSource {
  def: BodyDef;
  look: BodyLook;
  mat: ShaderMaterial;
  clouds?: Mesh;
  ring?: Mesh;
  ringMat?: ShaderMaterial;
}

interface Side {
  id: BodyId;
  def: BodyDef;
  look: BodyLook;
  group: Group;
  tilt: Group;
  mesh: Mesh;
  mat: ShaderMaterial;
  clouds: Mesh | null;
  cloudMat: ShaderMaterial | null;
  ring: Mesh | null;
  ringMat: ShaderMaterial | null;
  faces: CutawayFaces | null;
  /** Mean radius, scene units. */
  R: number;
  /** Half-width incl. rings, scene units. */
  ext: number;
  spin0: number;
  /** Screen centre / radius in CSS px (for labels and texture LOD). */
  sx: number;
  sy: number;
  rpx: number;
  label: HTMLDivElement;
}

const vA = new Vector3();
const vB = new Vector3();
const mA = new Matrix4();

export class CompareView {
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(28, 1, 0.001, 1e8);
  readonly sides: [Side, Side];
  readonly labels: HTMLDivElement;
  cut = false;
  zoomK = 1;
  private sunV = new Vector3(-0.62, 0.38, 0.69).multiplyScalar(1e7);
  private t = 0;
  private disposed = false;

  constructor(
    a: BodyId,
    b: BodyId,
    src: (id: BodyId) => CompareSource,
    private sphere: SphereGeometry,
    sky: Mesh | null,
    labelsHost: HTMLElement,
    private nameOf: (id: BodyId) => string,
    private sizeText: (id: BodyId) => string,
  ) {
    this.labels = document.createElement('div');
    this.labels.className = 'solar-cmp-labels';
    labelsHost.append(this.labels);
    if (sky) {
      const s = new Mesh(sky.geometry, sky.material);
      s.renderOrder = -10;
      s.frustumCulled = false;
      s.name = 'cmp-sky';
      this.scene.add(s);
    }
    this.sides = [this.makeSide(a, src(a)), this.makeSide(b, src(b))];
    this.layout();
  }

  has(id: BodyId) {
    return this.sides[0].id === id || this.sides[1].id === id;
  }

  rpx(id: BodyId) {
    return Math.max(...this.sides.filter((s) => s.id === id).map((s) => s.rpx));
  }

  private makeSide(id: BodyId, s: CompareSource): Side {
    const def = s.def;
    const isSun = id === 'sun';
    const own = {
      sunV: new Uniform(new Vector3()),
      occluder: new Uniform(new Vector4()),
      ringC: new Uniform(new Vector3()),
      ringN: new Uniform(new Vector3()),
      ringIn: new Uniform(0),
      ringOut: new Uniform(0),
      ...cutUniforms(),
    };
    const mat = new ShaderMaterial({
      vertexShader: PLANET_VS,
      fragmentShader: isSun ? SUN_FS : PLANET_FS,
      uniforms: { ...s.mat.uniforms, ...own, ambient: new Uniform(0.05) },
    });
    const group = new Group();
    const tilt = new Group();
    group.add(tilt);
    const mesh = new Mesh(this.sphere, mat);
    tilt.add(mesh);
    this.scene.add(group);
    const R = def.phys.radiusKm / UNIT_KM;
    const ax = def.phys.axesKm;
    if (ax) {
      const k = R / def.phys.radiusKm;
      mesh.scale.set(ax[0] * k, ax[2] * k, ax[1] * k);
    } else {
      const f = s.look.flattening ?? 0;
      const eq = R * Math.pow(1 - f, -1 / 3);
      mesh.scale.set(eq, R * Math.pow(1 - f, 2 / 3), eq);
    }
    // Obliquity: tip the pole toward the right (+x, about −z). Venus 177° / Uranus 98° read correctly.
    tilt.rotation.z = -(def.phys.axialTiltDeg ?? 0) * DEG;

    let clouds: Mesh | null = null;
    let cloudMat: ShaderMaterial | null = null;
    if (s.clouds) {
      const cu = (s.clouds.material as ShaderMaterial).uniforms;
      cloudMat = new ShaderMaterial({
        vertexShader: PLANET_VS,
        fragmentShader: PLANET_FS,
        transparent: true,
        depthWrite: false,
        uniforms: { ...cu, sunV: own.sunV, occluder: own.occluder, cutOn: own.cutOn, cutDir: own.cutDir, cutCos: own.cutCos },
      });
      clouds = new Mesh(this.sphere, cloudMat);
      clouds.scale.setScalar(1.008);
      clouds.visible = s.clouds.visible;
      mesh.add(clouds);
    }
    let ring: Mesh | null = null;
    let ringMat: ShaderMaterial | null = null;
    let ext = mesh.scale.x;
    if (s.ring && s.ringMat && s.look.ring) {
      ringMat = new ShaderMaterial({
        vertexShader: RING_VS,
        fragmentShader: RING_FS,
        transparent: true,
        depthWrite: false,
        side: s.ringMat.side,
        uniforms: { ...s.ringMat.uniforms, sunV: new Uniform(new Vector3()), ringN: new Uniform(new Vector3()), planetC: new Uniform(new Vector3()), planetR: new Uniform(1) },
      });
      ring = new Mesh(s.ring.geometry, ringMat);
      ring.scale.setScalar(R);
      tilt.add(ring);
      ext = (s.look.ring.outerKm / def.phys.radiusKm) * R;
    }
    const label = document.createElement('div');
    label.className = 'solar-cmp-label';
    this.labels.append(label);
    return {
      id,
      def,
      look: s.look,
      group,
      tilt,
      mesh,
      mat,
      clouds,
      cloudMat,
      ring,
      ringMat,
      faces: null,
      R,
      ext,
      spin0: Math.random() * Math.PI * 2,
      sx: 0,
      sy: 0,
      rpx: 0,
      label,
    };
  }

  /** Centres on one horizontal line, a gap of 40 % of the larger radius, the pair centred on the origin. */
  private layout() {
    const [a, b] = this.sides;
    const gap = 0.4 * Math.max(a.ext, b.ext);
    const xa = -(gap / 2 + a.ext);
    const xb = gap / 2 + b.ext;
    const cx = (b.ext - a.ext) / 2;
    a.group.position.set(xa - cx, 0, 0);
    b.group.position.set(xb - cx, 0, 0);
  }

  setCut(on: boolean) {
    this.cut = on;
    for (const s of this.sides) {
      const lab = LAB[s.id];
      if (on && lab.interior && !s.faces) {
        s.faces = makeCutawayFaces(lab.interior.layers, s.def.phys.radiusKm);
        s.mesh.add(s.faces.mesh);
      }
      if (s.faces) s.faces.mesh.visible = on;
      s.mat.uniforms.cutOn.value = on && !!s.faces ? 1 : 0;
    }
  }

  relabel() {
    for (const s of this.sides) s.label.replaceChildren(Object.assign(document.createElement('b'), { textContent: this.nameOf(s.id) }), Object.assign(document.createElement('span'), { textContent: this.sizeText(s.id) }));
  }

  /**
   * `turn`/`lift`: user drag (radians) — turns the bodies about their axes and lifts the camera a little.
   * `view`: CSS-pixel size and the free rectangle (insets) the pair must fit in.
   */
  update(dt: number, turn: number, lift: number, view: { w: number; h: number; top: number; bottom: number; left: number; right: number }) {
    if (this.disposed) return;
    this.t += dt;
    const [a, b] = this.sides;
    const cam = this.camera;
    const W = view.w;
    const H = view.h;
    cam.aspect = W / H;
    const tan = Math.tan((cam.fov * DEG) / 2);
    const visW = Math.max(160, W - view.left - view.right);
    const visH = Math.max(160, H - view.top - view.bottom);
    const halfW = Math.abs(b.group.position.x) + b.ext > Math.abs(a.group.position.x) + a.ext ? Math.abs(b.group.position.x) + b.ext : Math.abs(a.group.position.x) + a.ext;
    const halfH = Math.max(a.ext, b.ext) * 1.25;
    const dW = halfW / (tan * cam.aspect * (visW / W));
    const dH = halfH / (tan * (visH / H));
    const d = Math.max(dW, dH) * 1.12 * this.zoomK;
    const el = Math.max(-0.6, Math.min(0.6, 0.1 + lift));
    cam.position.set(0, d * Math.sin(el), d * Math.cos(el));
    cam.up.set(0, 1, 0);
    cam.lookAt(0, 0, 0);
    cam.near = Math.max(1e-5, (d - halfW * 1.5) * 0.2);
    cam.far = 1e8;
    const shiftX = (view.left - view.right) / 2;
    const shiftY = (view.top - view.bottom) / 2;
    cam.setViewOffset(W, H, -shiftX, -shiftY, W, H);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
    const viewM = cam.matrixWorldInverse;
    const fy = H / 2 / tan;

    for (const s of this.sides) {
      const rot = s.def.phys.rotationH;
      const w = rot ? ((2 * Math.PI) / (Math.abs(rot) * 3600)) * SPIN_X * Math.sign(rot) : 0;
      s.mesh.rotation.y = s.spin0 + this.t * w + turn;
      s.group.updateMatrixWorld(true);
      const u = s.mat.uniforms;
      u.sunV.value.copy(this.sunV);
      const centerV = vA.setFromMatrixPosition(s.group.matrixWorld).applyMatrix4(viewM);
      const poleV = vB.set(0, 1, 0).applyMatrix4(mA.extractRotation(s.tilt.matrixWorld)).transformDirection(viewM);
      if (s.ring && u.hasRing.value) {
        const k = s.R / s.def.phys.radiusKm;
        u.ringC.value.copy(centerV);
        u.ringN.value.copy(poleV);
        u.ringIn.value = s.look.ring!.innerKm * k;
        u.ringOut.value = s.look.ring!.outerKm * k;
      }
      if (s.ringMat) {
        const ru = s.ringMat.uniforms;
        ru.sunV.value.copy(this.sunV);
        ru.ringN.value.copy(poleV);
        ru.planetC.value.copy(centerV);
        ru.planetR.value = s.mesh.scale.x;
      }
      if (s.faces) {
        s.faces.mat.uniforms.sunV.value.copy(this.sunV);
        s.faces.mat.uniforms.time.value = this.t;
        const camLocal = s.mesh.worldToLocal(vA.copy(cam.position));
        aimCutaway(s.faces.mesh, [s.mat.uniforms, ...(s.cloudMat ? [s.cloudMat.uniforms] : [])], camLocal, 0.6);
      }
      // Screen position (CSS px) and apparent radius for labels / texture level.
      const c = vA.setFromMatrixPosition(s.group.matrixWorld).project(cam);
      s.sx = (c.x * 0.5 + 0.5) * W;
      s.sy = (-c.y * 0.5 + 0.5) * H;
      const dist = cam.position.distanceTo(vB.setFromMatrixPosition(s.group.matrixWorld));
      s.rpx = (s.R / dist) * fy;
      const below = Math.max(s.rpx, (s.ext / dist) * fy * Math.abs(Math.sin(s.tilt.rotation.z)));
      s.label.style.transform = `translate(-50%, 0) translate(${s.sx.toFixed(1)}px, ${(s.sy + Math.max(below, s.rpx) + 14).toFixed(1)}px)`;
      s.label.classList.toggle('tiny', s.rpx < 3);
    }
  }

  render(renderer: WebGLRenderer) {
    renderer.render(this.scene, this.camera);
  }

  /** Bounding spheres for QA: both bodies inside the camera frustum. */
  bounds(): Sphere[] {
    return this.sides.map((s) => new Sphere(s.group.position.clone(), s.ext));
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    for (const s of this.sides) {
      s.mat.dispose();
      s.cloudMat?.dispose();
      s.ringMat?.dispose();
      s.faces?.mat.dispose();
    }
    this.scene.clear();
    this.labels.remove();
  }
}
