/**
 * Lazy 3D spacecraft models for Solar System mode:
 *  - Official NASA 3D Resources GLB models for Voyager 1 & 2, Parker Solar Probe, Juno, and JWST
 *    (loaded via code-split GLTFLoader + DRACOLoader + KTX2Loader + MeshoptDecoder only when focused/close-up)
 *  - Bespoke engineering-accurate procedural PBR models for New Horizons, Europa Clipper, Psyche, and ESA Juice
 *    (and instant placeholder while a GLB downloads).
 *  - Full GPU + decoder cleanup on `dispose()` so Earth ↔ Solar round trips leak zero memory.
 */
import {
  BackSide,
  Box3,
  BoxGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  Group,
  LatheGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PMREMGenerator,
  Scene,
  SphereGeometry,
  Vector2,
  Vector3,
  type WebGLRenderer,
  type WebGLRenderTarget,
} from 'three';
import type { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import type { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { PROBE_BY_ID, type ProbeId } from './probes';

function makeDishGeo(radius: number, depth: number, segs = 28): LatheGeometry {
  const pts: Vector2[] = [];
  for (let i = 0; i <= 10; i++) {
    const t = i / 10;
    pts.push(new Vector2(t * radius, t * t * depth));
  }
  return new LatheGeometry(pts, segs);
}

/** Normalize any Object3D to fit cleanly inside a unit sphere (max dimension = 1, centered at origin). */
function normalizeUnit(raw: Object3D, envMap: WebGLRenderTarget['texture']): Group {
  raw.updateMatrixWorld(true);
  const box = new Box3().setFromObject(raw);
  const size = box.getSize(new Vector3());
  const center = box.getCenter(new Vector3());
  const maxDim = Math.max(size.x, size.y, size.z, 1e-6);
  const scale = 1 / maxDim;
  raw.scale.multiplyScalar(scale);
  raw.position.set(-center.x * scale, -center.y * scale, -center.z * scale);
  const pivot = new Group();
  pivot.add(raw);
  pivot.traverse((o) => {
    if ((o as Mesh).isMesh) {
      const m = o as Mesh;
      m.frustumCulled = false;
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      for (const mat of mats) {
        if ((mat as MeshStandardMaterial)?.isMeshStandardMaterial) {
          const std = mat as MeshStandardMaterial;
          std.envMap = envMap;
          std.envMapIntensity = 0.9;
          if (std.transparent && std.side === DoubleSide) std.forceSinglePass = true;
          std.needsUpdate = true;
        }
      }
    }
  });
  return pivot;
}

/** Engineering-accurate procedural PBR spacecraft models for probes without a NASA GLB. */
function buildProceduralProbe(id: ProbeId): Group {
  const g = new Group();
  const goldMli = new MeshStandardMaterial({ color: 0xe6b653, metalness: 0.85, roughness: 0.3 });
  const silverMli = new MeshStandardMaterial({ color: 0xd0d6de, metalness: 0.72, roughness: 0.34 });
  const whiteDish = new MeshStandardMaterial({ color: 0xedf1f6, metalness: 0.12, roughness: 0.45, side: DoubleSide });
  const darkSolar = new MeshStandardMaterial({ color: 0x162b54, metalness: 0.45, roughness: 0.24 });
  const darkCarbon = new MeshStandardMaterial({ color: 0x262930, metalness: 0.35, roughness: 0.65 });

  if (id === 'newhorizons') {
    // Triangular gold-foil piano-shaped bus + 2.1m white high-gain dish + black RTG boom
    const bus = new Mesh(new CylinderGeometry(0.32, 0.36, 0.16, 3), goldMli);
    g.add(bus);
    const dish = new Mesh(makeDishGeo(0.46, 0.12), whiteDish);
    dish.position.y = 0.1;
    g.add(dish);
    const feed = new Mesh(new CylinderGeometry(0.025, 0.04, 0.24, 10), silverMli);
    feed.position.y = 0.22;
    g.add(feed);
    const rtg = new Mesh(new CylinderGeometry(0.055, 0.065, 0.38, 12), darkCarbon);
    rtg.rotation.z = Math.PI / 2.6;
    rtg.position.set(0.36, -0.05, 0);
    g.add(rtg);
  } else if (id === 'europaclipper') {
    // Tall aluminum vault + 3m HGA dish + massive 30.5m 5-panel solar wings + REASON radar dipoles
    const bus = new Mesh(new CylinderGeometry(0.11, 0.12, 0.34, 12), goldMli);
    g.add(bus);
    const dish = new Mesh(makeDishGeo(0.17, 0.05), whiteDish);
    dish.position.y = 0.18;
    g.add(dish);
    for (const dir of [-1, 1]) {
      const wing = new Mesh(new BoxGeometry(0.86, 0.014, 0.22), darkSolar);
      wing.position.set(dir * 0.56, 0, 0);
      g.add(wing);
      // REASON HF radar dipoles extending perpendicular to solar arrays
      const radar = new Mesh(new CylinderGeometry(0.005, 0.005, 0.62, 6), silverMli);
      radar.rotation.x = Math.PI / 2;
      radar.position.set(dir * 0.58, 0.03, 0);
      g.add(radar);
    }
  } else if (id === 'psyche') {
    // Boxy bus + 2m HGA + iconic cross-shaped 5-panel solar arrays + magnetometer boom
    const bus = new Mesh(new BoxGeometry(0.24, 0.22, 0.24), silverMli);
    g.add(bus);
    const foil = new Mesh(new BoxGeometry(0.25, 0.12, 0.25), goldMli);
    foil.position.y = -0.04;
    g.add(foil);
    const dish = new Mesh(makeDishGeo(0.16, 0.045), whiteDish);
    dish.rotation.x = Math.PI / 2;
    dish.position.set(0, 0.02, 0.14);
    g.add(dish);
    for (const dir of [-1, 1]) {
      // Main 3-panel inline arm
      const mainWing = new Mesh(new BoxGeometry(0.74, 0.012, 0.19), darkSolar);
      mainWing.position.set(dir * 0.5, 0, 0);
      g.add(mainWing);
      // 2 cross panels forming Psyche's signature cross-wing silhouette
      const crossWing = new Mesh(new BoxGeometry(0.22, 0.012, 0.44), darkSolar);
      crossWing.position.set(dir * 0.48, 0, 0);
      g.add(crossWing);
    }
    const boom = new Mesh(new CylinderGeometry(0.006, 0.006, 0.36, 6), silverMli);
    boom.position.set(0, 0.28, 0);
    g.add(boom);
  } else if (id === 'juice') {
    // ESA Juice: silver/dark thermal bus + 2.5m white HGA + iconic 85 m² cross-shaped solar wings + 16m RIME radar
    const bus = new Mesh(new BoxGeometry(0.22, 0.26, 0.22), darkCarbon);
    g.add(bus);
    const dish = new Mesh(makeDishGeo(0.16, 0.045), whiteDish);
    dish.position.y = 0.15;
    g.add(dish);
    for (const dir of [-1, 1]) {
      const arm = new Mesh(new BoxGeometry(0.76, 0.012, 0.16), darkSolar);
      arm.position.set(dir * 0.5, 0, 0);
      g.add(arm);
      const cross = new Mesh(new BoxGeometry(0.2, 0.012, 0.5), darkSolar);
      cross.position.set(dir * 0.46, 0, 0);
      g.add(cross);
    }
    const rime = new Mesh(new CylinderGeometry(0.006, 0.006, 0.85, 6), silverMli);
    rime.rotation.x = Math.PI / 2;
    rime.position.set(0, -0.15, 0);
    g.add(rime);
  } else {
    // Generic compact spacecraft placeholder (while GLB streams in)
    const bus = new Mesh(new CylinderGeometry(0.18, 0.2, 0.2, 10), goldMli);
    g.add(bus);
    const dish = new Mesh(makeDishGeo(0.32, 0.08), whiteDish);
    dish.position.y = 0.12;
    g.add(dish);
    const boom = new Mesh(new ConeGeometry(0.04, 0.45, 6), silverMli);
    boom.rotation.z = Math.PI / 2;
    boom.position.set(0.35, -0.04, 0);
    g.add(boom);
  }
  return g;
}

export class SolarModelManager {
  private envRt: WebGLRenderTarget | null = null;
  private gltfLoader: GLTFLoader | null = null;
  private dracoLoader: DRACOLoader | null = null;
  private ktx2Loader: KTX2Loader | null = null;
  private loaderP: Promise<GLTFLoader> | null = null;
  private glbCache = new Map<string, Promise<Group>>();
  private disposed = false;

  constructor(private renderer: WebGLRenderer) {}

  private ensureEnv(): WebGLRenderTarget['texture'] {
    if (this.envRt) return this.envRt.texture;
    const pmrem = new PMREMGenerator(this.renderer);
    pmrem.compileEquirectangularShader();
    const envScene = new Scene();
    envScene.background = new Color(0x060a14);
    const dome = new Mesh(new SphereGeometry(10, 16, 12), new MeshBasicMaterial({ color: 0x0c1424, side: BackSide }));
    const sunLobe = new Mesh(new SphereGeometry(1.6, 12, 10), new MeshBasicMaterial({ color: 0xfff3d8 }));
    sunLobe.position.set(5, 4, 4);
    const fill = new Mesh(new SphereGeometry(1.2, 12, 10), new MeshBasicMaterial({ color: 0x8dbdff }));
    fill.position.set(-5, -3, -4);
    envScene.add(dome, sunLobe, fill);
    this.envRt = pmrem.fromScene(envScene, 0.04);
    for (const m of [dome, sunLobe, fill]) {
      m.geometry.dispose();
      (m.material as MeshBasicMaterial).dispose();
    }
    pmrem.dispose();
    return this.envRt.texture;
  }

  private ensureLoaders(): Promise<GLTFLoader> {
    if (this.gltfLoader) return Promise.resolve(this.gltfLoader);
    if (this.loaderP) return this.loaderP;
    this.loaderP = Promise.all([
      import('three/examples/jsm/loaders/GLTFLoader.js'),
      import('three/examples/jsm/loaders/DRACOLoader.js'),
      import('three/examples/jsm/loaders/KTX2Loader.js'),
      import('three/examples/jsm/libs/meshopt_decoder.module.js'),
    ]).then(([{ GLTFLoader }, { DRACOLoader }, { KTX2Loader }, { MeshoptDecoder }]) => {
      if (this.disposed) throw new Error('disposed');
      this.dracoLoader = new DRACOLoader();
      this.dracoLoader.setDecoderPath('/assets/draco/');
      this.ktx2Loader = new KTX2Loader();
      this.ktx2Loader.setTranscoderPath('/assets/basis/');
      this.ktx2Loader.detectSupport(this.renderer);
      const loader = new GLTFLoader();
      loader.setDRACOLoader(this.dracoLoader);
      loader.setKTX2Loader(this.ktx2Loader);
      loader.setMeshoptDecoder(MeshoptDecoder);
      this.gltfLoader = loader;
      return loader;
    });
    return this.loaderP;
  }

  /** Build immediate procedural model (always normalized to unit scale). */
  buildProcedural(id: ProbeId): Group {
    return normalizeUnit(buildProceduralProbe(id), this.ensureEnv());
  }

  /** Lazily load and clone an official NASA GLB for `id` (returns null if probe uses procedural model). */
  async loadGlb(id: ProbeId): Promise<Group | null> {
    const spec = PROBE_BY_ID.get(id);
    if (!spec?.glbUrl) return null;
    const url = spec.glbUrl;
    let p = this.glbCache.get(url);
    if (!p) {
      p = this.ensureLoaders()
        .then(async (loader) => {
          const gltf = await loader.loadAsync(url);
          if (this.disposed) {
            disposeObject3D(gltf.scene);
            throw new Error('disposed');
          }
          return normalizeUnit(gltf.scene, this.ensureEnv());
        })
        .catch((err) => {
          this.glbCache.delete(url);
          throw err;
        });
      this.glbCache.set(url, p);
    }
    const tpl = await p;
    if (this.disposed) return null;
    return tpl.clone(true);
  }

  dispose() {
    this.disposed = true;
    for (const p of this.glbCache.values()) {
      void p.then((g) => disposeObject3D(g)).catch(() => {});
    }
    this.glbCache.clear();
    this.envRt?.dispose();
    this.envRt = null;
    this.dracoLoader?.dispose();
    this.ktx2Loader?.dispose();
    this.dracoLoader = null;
    this.ktx2Loader = null;
    this.gltfLoader = null;
    this.loaderP = null;
  }
}

export function disposeObject3D(root: Object3D) {
  root.traverse((o) => {
    const m = o as Mesh;
    if (m.geometry) m.geometry.dispose();
    const mats = m.material ? (Array.isArray(m.material) ? m.material : [m.material]) : [];
    for (const mat of mats) {
      const std = mat as MeshStandardMaterial;
      for (const tex of [std.map, std.normalMap, std.roughnessMap, std.metalnessMap, std.emissiveMap, std.aoMap, std.alphaMap]) {
        if (tex) tex.dispose();
      }
      mat.dispose();
    }
  });
}
