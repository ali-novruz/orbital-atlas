/**
 * Engineering-accurate procedural PBR 3D models for major real-world satellite families
 * and active launch vehicles not hosted in NASA's 3D Resources catalog:
 *
 * Spacecraft:
 *  - starlink  : SpaceX Starlink flat-panel "shark-fin" chassis + nadir phased arrays + laser links + tall solar wing
 *  - broadband : OneWeb / Amazon Kuiper compact dual-wing broadband LEO bus
 *  - gnss      : GPS III / Galileo / GLONASS / BeiDou gold-MLI bus + nadir L-band helical antenna deck + twin wings
 *
 * Launch vehicles (anchored at y = 0, vertical along +Y, matched to live Launch Library 2 rocket names):
 *  - falcon9   : SpaceX Falcon 9 Block 5 (white core, flight soot patina, black interstage, grid fins, 4 landing legs, 9 Merlins)
 *  - soyuz     : Soyuz 2.1b (R-7 tapered green-gray core, 4 conical strap-on boosters, orange LOX band, lattice interstage)
 *  - longmarch : Long March 2F/G / 2D / 6A / 12 (white core, 4 side boosters, CASC red/blue markings, fairing / escape tower)
 *  - ariane    : Ariane 6 / Vega-C / LVM3 (cryogenic core, side solid rocket boosters, white ogive fairing)
 *  - electron  : Rocket Lab Electron (matte-black carbon-composite fuselage, white stage markings, Rutherford cluster)
 */
import {
  BoxGeometry,
  CanvasTexture,
  ConeGeometry,
  CylinderGeometry,
  Group,
  LatheGeometry,
  Mesh,
  MeshStandardMaterial,
  RepeatWrapping,
  SphereGeometry,
  SRGBColorSpace,
  Texture,
  Vector2,
} from 'three';

export type ProceduralId =
  | 'starlink'
  | 'broadband'
  | 'gnss'
  | 'falcon9'
  | 'soyuz'
  | 'longmarch'
  | 'ariane'
  | 'electron';

// Cached procedural canvas textures (built lazily once on first procedural model request).
let solarTexCache: Texture | null = null;
let goldFoilTexCache: Texture | null = null;
let falconBodyTexCache: Texture | null = null;

function solarCellTexture(): Texture {
  if (solarTexCache) return solarTexCache;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const g = c.getContext('2d')!;
  // Deep photovoltaic monocrystalline silicon blue-black base
  g.fillStyle = '#0d1c38';
  g.fillRect(0, 0, 512, 512);
  // Subtle cell-to-cell iridescent sheen variation
  const cols = 8;
  const rows = 16;
  const cw = 512 / cols;
  const ch = 512 / rows;
  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      const v = ((r * 7 + col * 13) % 5) * 3;
      g.fillStyle = `rgb(${12 + v}, ${28 + v * 1.4}, ${58 + v * 2.2})`;
      g.fillRect(col * cw + 2, r * ch + 2, cw - 4, ch - 4);
    }
  }
  // Fine silver busbars across each cell
  g.strokeStyle = 'rgba(175, 200, 235, 0.32)';
  g.lineWidth = 1;
  for (let col = 0; col < cols; col++) {
    const x1 = col * cw + cw * 0.33;
    const x2 = col * cw + cw * 0.67;
    g.beginPath();
    g.moveTo(x1, 0);
    g.lineTo(x1, 512);
    g.moveTo(x2, 0);
    g.lineTo(x2, 512);
    g.stroke();
  }
  // Panel frame dividers
  g.strokeStyle = 'rgba(190, 205, 225, 0.65)';
  g.lineWidth = 2;
  for (let col = 0; col <= cols; col++) {
    g.beginPath();
    g.moveTo(col * cw, 0);
    g.lineTo(col * cw, 512);
    g.stroke();
  }
  for (let r = 0; r <= rows; r += 4) {
    g.beginPath();
    g.moveTo(0, r * ch);
    g.lineTo(512, r * ch);
    g.stroke();
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.wrapS = RepeatWrapping;
  t.wrapT = RepeatWrapping;
  t.anisotropy = 8;
  solarTexCache = t;
  return t;
}

function goldFoilTexture(): Texture {
  if (goldFoilTexCache) return goldFoilTexCache;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#c89422';
  g.fillRect(0, 0, 256, 256);
  // Deterministic crinkled Kapton MLI facets
  let seed = 42;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 420; i++) {
    const x = rand() * 256;
    const y = rand() * 256;
    const w = 8 + rand() * 28;
    const h = 8 + rand() * 28;
    const b = 0.72 + rand() * 0.56;
    g.fillStyle = `rgba(${Math.min(255, Math.round(212 * b))}, ${Math.min(255, Math.round(158 * b))}, ${Math.min(255, Math.round(36 * b))}, 0.45)`;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + w, y + (rand() - 0.5) * h);
    g.lineTo(x + (rand() - 0.5) * w, y + h);
    g.closePath();
    g.fill();
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.wrapS = RepeatWrapping;
  t.wrapT = RepeatWrapping;
  goldFoilTexCache = t;
  return t;
}

function falconBoosterTexture(): Texture {
  if (falconBodyTexCache) return falconBodyTexCache;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 512;
  const g = c.getContext('2d')!;
  // Clean off-white booster paint with realistic lower-stage flight soot gradient
  const grad = g.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0.0, '#f3f5f8');
  grad.addColorStop(0.45, '#eceff3');
  grad.addColorStop(0.74, '#cfd3d8');
  grad.addColorStop(0.92, '#7d8085');
  grad.addColorStop(1.0, '#44464a');
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 512);
  // Subtle panel rings
  g.strokeStyle = 'rgba(40, 46, 56, 0.16)';
  g.lineWidth = 2;
  for (const y of [96, 210, 325, 430]) {
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(256, y);
    g.stroke();
  }
  // Vertical dark flight-marking stripe & LOX raceway cue
  g.fillStyle = '#1b212b';
  g.fillRect(122, 20, 10, 470);
  // Subtle blue-slate upper fuselage accent band
  g.fillStyle = '#1f4e8c';
  g.fillRect(0, 52, 256, 8);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  falconBodyTexCache = t;
  return t;
}

function mat(opts: {
  color?: number;
  metalness?: number;
  roughness?: number;
  map?: Texture;
  envMap?: Texture | null;
}) {
  return new MeshStandardMaterial({
    color: opts.color ?? 0xffffff,
    metalness: opts.metalness ?? 0.3,
    roughness: opts.roughness ?? 0.45,
    map: opts.map ?? null,
    envMap: opts.envMap ?? null,
    envMapIntensity: 0.7,
  });
}

function addMesh(parent: Group, geo: any, material: MeshStandardMaterial, pos?: [number, number, number], rot?: [number, number, number]) {
  const m = new Mesh(geo, material);
  m.frustumCulled = false;
  if (pos) m.position.set(pos[0], pos[1], pos[2]);
  if (rot) m.rotation.set(rot[0], rot[1], rot[2]);
  parent.add(m);
  return m;
}

/**
 * SpaceX Starlink (v1.5 / v2-mini flat-panel architecture):
 * Canonical orbital frame: +X = velocity, +Y = zenith (solar fin up/aft), -Y = nadir phased arrays.
 */
function buildStarlink(envMap: Texture | null): Group {
  const g = new Group();
  const whiteShell = mat({ color: 0xe8edf4, metalness: 0.25, roughness: 0.38, envMap });
  const silverFrame = mat({ color: 0xbac4d2, metalness: 0.78, roughness: 0.28, envMap });
  const darkArray = mat({ color: 0x1a202c, metalness: 0.35, roughness: 0.52, envMap });
  const phasedTile = mat({ color: 0x262e3d, metalness: 0.48, roughness: 0.36, envMap });
  const solarMat = mat({ color: 0xd8e8ff, metalness: 0.45, roughness: 0.22, map: solarCellTexture(), envMap });
  const thrusterMat = mat({ color: 0x62738c, metalness: 0.85, roughness: 0.22, envMap });
  const laserOptic = mat({ color: 0x89c4ff, metalness: 0.9, roughness: 0.14, envMap });

  // Main flat rectangular chassis (2.8 x 0.20 x 1.35)
  addMesh(g, new BoxGeometry(2.8, 0.18, 1.35), whiteShell, [0, 0, 0]);
  // Metallic thermal perimeter frame & side rails
  addMesh(g, new BoxGeometry(2.86, 0.10, 1.41), silverFrame, [0, -0.02, 0]);
  // Nadir (-Y) dark phased-array Ku/Ka-band antenna deck (4 large flat tiles)
  for (const x of [-0.66, 0.66]) {
    for (const z of [-0.31, 0.31]) {
      addMesh(g, new BoxGeometry(1.18, 0.04, 0.54), phasedTile, [x, -0.105, z]);
    }
  }
  // Dual circular steerable gateway Ka-band dishes on underside
  for (const z of [-0.42, 0.42]) {
    addMesh(g, new CylinderGeometry(0.18, 0.15, 0.06, 20), silverFrame, [-1.05, -0.13, z]);
  }
  // Top radiator louver bay & avionics ridges
  addMesh(g, new BoxGeometry(2.2, 0.05, 0.95), darkArray, [0.1, 0.10, 0]);
  addMesh(g, new BoxGeometry(0.55, 0.08, 0.42), silverFrame, [-0.95, 0.11, 0]);

  // 4 Laser inter-satellite optical communication terminals ("space lasers") on chassis corners
  for (const [x, z] of [
    [1.36, 0.56],
    [1.36, -0.56],
    [-1.36, 0.56],
    [-1.36, -0.56],
  ]) {
    addMesh(g, new CylinderGeometry(0.065, 0.075, 0.14, 14), darkArray, [x, 0.03, z]);
    addMesh(g, new SphereGeometry(0.055, 12, 10), laserOptic, [x + (x > 0 ? 0.04 : -0.04), 0.04, z]);
  }

  // Hall-effect argon/krypton ion thruster assembly at aft (-X)
  addMesh(g, new CylinderGeometry(0.09, 0.13, 0.18, 16), thrusterMat, [-1.46, 0, 0], [0, 0, Math.PI / 2]);

  // Iconic single-sided deployable flat solar array wing ("shark fin" rising & canted gracefully on +Z/+Y)
  const wingRoot = new Group();
  wingRoot.position.set(0, 0.08, 0.68);
  // Real Starlink flies in open-book / shark-fin cant (~22 deg off zenith) so sunlight hits cleanly
  wingRoot.rotation.x = 0.34;
  // Deployment hinge brackets
  for (const x of [-0.9, 0, 0.9]) {
    addMesh(wingRoot, new BoxGeometry(0.10, 0.32, 0.09), silverFrame, [x, 0.14, 0]);
  }
  // 5 hinged solar panel segments (total span ~7.6 m tall/long)
  const segCount = 5;
  const segH = 1.48;
  for (let i = 0; i < segCount; i++) {
    const cy = 0.28 + (i + 0.5) * (segH + 0.04);
    addMesh(wingRoot, new BoxGeometry(2.68, segH, 0.045), silverFrame, [0, cy, 0]);
    addMesh(wingRoot, new BoxGeometry(2.58, segH - 0.06, 0.055), solarMat, [0, cy, 0]);
  }
  g.add(wingRoot);
  return g;
}

/**
 * OneWeb / Amazon Kuiper compact dual-wing broadband LEO spacecraft.
 */
function buildBroadband(envMap: Texture | null): Group {
  const g = new Group();
  const goldMat = mat({ color: 0xf0c24b, metalness: 0.86, roughness: 0.28, map: goldFoilTexture(), envMap });
  const silverMat = mat({ color: 0xd0d8e4, metalness: 0.78, roughness: 0.26, envMap });
  const darkMat = mat({ color: 0x1d2430, metalness: 0.35, roughness: 0.45, envMap });
  const solarMat = mat({ color: 0xd8e8ff, metalness: 0.45, roughness: 0.22, map: solarCellTexture(), envMap });

  // Compact trapezoidal/boxy MLI bus
  addMesh(g, new BoxGeometry(1.15, 0.95, 1.05), goldMat, [0, 0, 0]);
  addMesh(g, new BoxGeometry(1.18, 0.12, 1.08), silverMat, [0, 0.44, 0]);
  // Nadir Earth-facing multi-beam Ku/Ka antenna panel (-Y)
  addMesh(g, new BoxGeometry(0.95, 0.14, 0.90), darkMat, [0, -0.52, 0]);
  addMesh(g, new CylinderGeometry(0.28, 0.32, 0.12, 20), silverMat, [0.22, -0.62, 0]);
  addMesh(g, new CylinderGeometry(0.22, 0.25, 0.10, 20), silverMat, [-0.28, -0.61, 0]);
  // Aft ion thruster
  addMesh(g, new CylinderGeometry(0.10, 0.15, 0.22, 16), silverMat, [-0.66, 0, 0], [0, 0, Math.PI / 2]);

  // Twin symmetric solar wings along cross-track ±Z
  for (const s of [-1, 1]) {
    addMesh(g, new CylinderGeometry(0.045, 0.045, 0.65, 10), silverMat, [0, 0.05, s * 0.82], [Math.PI / 2, 0, 0]);
    for (let k = 0; k < 2; k++) {
      const z = s * (1.75 + k * 1.38);
      addMesh(g, new BoxGeometry(0.92, 0.04, 1.30), silverMat, [0, 0.05, z], [0.25 * s, 0, 0]);
      addMesh(g, new BoxGeometry(0.86, 0.05, 1.24), solarMat, [0, 0.05, z], [0.25 * s, 0, 0]);
    }
  }
  return g;
}

/**
 * GPS III / Galileo / GLONASS / BeiDou MEO Navigation Spacecraft (GNSS):
 * Crinkled gold-Kapton MLI bus + Earth-facing nadir L-band helical antenna deck + twin rectangular solar wings.
 */
function buildGnss(envMap: Texture | null): Group {
  const g = new Group();
  const goldMat = mat({ color: 0xf4c44e, metalness: 0.88, roughness: 0.26, map: goldFoilTexture(), envMap });
  const silverMat = mat({ color: 0xd4dce8, metalness: 0.82, roughness: 0.24, envMap });
  const darkMat = mat({ color: 0x202733, metalness: 0.4, roughness: 0.45, envMap });
  const whiteRad = mat({ color: 0xeaf0f6, metalness: 0.2, roughness: 0.35, envMap });
  const solarMat = mat({ color: 0xd8e8ff, metalness: 0.45, roughness: 0.22, map: solarCellTexture(), envMap });

  // Main gold-MLI navigation bus
  addMesh(g, new BoxGeometry(1.75, 1.55, 1.65), goldMat, [0, 0, 0]);
  // Thermal radiator panels on +X / -X sides
  addMesh(g, new BoxGeometry(0.06, 1.15, 1.25), whiteRad, [0.90, 0, 0]);
  addMesh(g, new BoxGeometry(0.06, 1.15, 1.25), whiteRad, [-0.90, 0, 0]);
  // Top telemetry whip & apogee kick motor nozzle (+Y zenith)
  addMesh(g, new CylinderGeometry(0.18, 0.34, 0.45, 20), darkMat, [0, 0.96, 0]);

  // Iconic Earth-facing (-Y nadir) L-band navigation antenna deck
  addMesh(g, new BoxGeometry(1.68, 0.14, 1.58), silverMat, [0, -0.84, 0]);
  // Outer ring of 8 L-band helical antenna elements + inner ring of 4 elements
  for (let i = 0; i < 8; i++) {
    const ang = (i / 8) * Math.PI * 2;
    addMesh(g, new CylinderGeometry(0.065, 0.08, 0.46, 12), silverMat, [Math.cos(ang) * 0.56, -1.12, Math.sin(ang) * 0.56]);
  }
  for (let i = 0; i < 4; i++) {
    const ang = (i / 4) * Math.PI * 2 + Math.PI / 4;
    addMesh(g, new CylinderGeometry(0.06, 0.075, 0.42, 12), silverMat, [Math.cos(ang) * 0.24, -1.10, Math.sin(ang) * 0.24]);
  }
  // Laser retroreflector corner-cube panel on nadir edge
  addMesh(g, new BoxGeometry(0.32, 0.08, 0.32), whiteRad, [0.64, -0.94, 0.58]);

  // Twin symmetric wide solar array wings along cross-track ±Z (3 segments per wing)
  for (const s of [-1, 1]) {
    addMesh(g, new CylinderGeometry(0.06, 0.06, 1.0, 12), silverMat, [0, 0, s * 1.25], [Math.PI / 2, 0, 0]);
    for (let k = 0; k < 3; k++) {
      const z = s * (2.35 + k * 1.56);
      addMesh(g, new BoxGeometry(1.42, 0.045, 1.48), silverMat, [0, 0, z]);
      addMesh(g, new BoxGeometry(1.34, 0.055, 1.40), solarMat, [0, 0, z]);
    }
  }
  return g;
}

/** Smooth ogive payload fairing via LatheGeometry (radius r at base, height h). */
function ogiveGeometry(r: number, h: number, segs = 24) {
  const pts: Vector2[] = [];
  const steps = 14;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    // Tangent ogive profile from cylinder wall to sleek rounded tip
    const y = t * h;
    const rad = i === steps ? 0.001 : r * Math.pow(1 - t * t, 0.62);
    pts.push(new Vector2(rad, y));
  }
  return new LatheGeometry(pts, segs);
}

/**
 * SpaceX Falcon 9 Block 5 (anchored at y = 0, total height = 10.0 units).
 */
function buildFalcon9(envMap: Texture | null): Group {
  const g = new Group();
  const boosterMat = mat({ color: 0xffffff, metalness: 0.18, roughness: 0.42, map: falconBoosterTexture(), envMap });
  const whiteMat = mat({ color: 0xf4f6f9, metalness: 0.15, roughness: 0.36, envMap });
  const carbonMat = mat({ color: 0x171b22, metalness: 0.35, roughness: 0.52, envMap });
  const titaniumMat = mat({ color: 0x5c6472, metalness: 0.82, roughness: 0.32, envMap });
  const nozzleMat = mat({ color: 0x2c323d, metalness: 0.85, roughness: 0.28, envMap });

  // 9 Merlin 1D engine bells in Octaweb cluster at y = 0..0.28
  addMesh(g, new CylinderGeometry(0.06, 0.09, 0.26, 12), nozzleMat, [0, 0.13, 0]);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    addMesh(g, new CylinderGeometry(0.045, 0.075, 0.25, 12), nozzleMat, [Math.cos(a) * 0.19, 0.125, Math.sin(a) * 0.19]);
  }
  // Octaweb black heat-shield skirt
  addMesh(g, new CylinderGeometry(0.28, 0.29, 0.35, 24), carbonMat, [0, 0.38, 0]);

  // First stage core (RP-1 / LOX booster, y = 0.55..5.65)
  addMesh(g, new CylinderGeometry(0.275, 0.275, 5.10, 24), boosterMat, [0, 3.10, 0]);

  // 4 folded black carbon-fiber landing legs flush against lower stage
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const leg = new Group();
    leg.rotation.y = a;
    addMesh(leg, new ConeGeometry(0.11, 1.35, 4), carbonMat, [0.27, 1.15, 0], [0, Math.PI / 4, 0.06]);
    g.add(leg);
  }

  // Black carbon-fiber interstage (y = 5.65..6.45)
  addMesh(g, new CylinderGeometry(0.278, 0.278, 0.82, 24), carbonMat, [0, 6.06, 0]);

  // 4 Titanium waffle grid fins near top of first stage / interstage base
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const fin = new Group();
    fin.rotation.y = a;
    addMesh(fin, new BoxGeometry(0.18, 0.26, 0.05), titaniumMat, [0.35, 5.68, 0], [0, 0, -0.15]);
    g.add(fin);
  }

  // White second stage (y = 6.45..7.95)
  addMesh(g, new CylinderGeometry(0.275, 0.275, 1.50, 24), whiteMat, [0, 7.20, 0]);

  // Payload fairing (wider 5.2m fairing taper -> cylinder -> ogive nose, y = 7.95..10.0)
  addMesh(g, new CylinderGeometry(0.38, 0.275, 0.36, 24), whiteMat, [0, 8.13, 0]);
  addMesh(g, new CylinderGeometry(0.38, 0.38, 0.72, 24), whiteMat, [0, 8.67, 0]);
  addMesh(g, ogiveGeometry(0.38, 1.05, 24), whiteMat, [0, 9.03, 0]);
  // Fairing seam accent lines
  addMesh(g, new BoxGeometry(0.77, 0.80, 0.015), carbonMat, [0, 8.70, 0]);

  return g;
}

/**
 * Soyuz 2.1b (iconic R-7 tapered core + 4 conical side boosters + signature orange LOX ring).
 */
function buildSoyuz(envMap: Texture | null): Group {
  const g = new Group();
  const grayGreen = mat({ color: 0x5c6662, metalness: 0.28, roughness: 0.52, envMap });
  const orangeBand = mat({ color: 0xe6681e, metalness: 0.22, roughness: 0.42, envMap });
  const whiteMat = mat({ color: 0xf2f4f7, metalness: 0.15, roughness: 0.38, envMap });
  const darkMetal = mat({ color: 0x262c34, metalness: 0.82, roughness: 0.32, envMap });

  // Central core stage (flared upper hammerhead, y = 0.25..5.6)
  addMesh(g, new CylinderGeometry(0.32, 0.24, 5.3, 20), grayGreen, [0, 2.9, 0]);
  addMesh(g, new CylinderGeometry(0.34, 0.34, 0.55, 20), orangeBand, [0, 5.75, 0]);
  addMesh(g, new CylinderGeometry(0.20, 0.26, 0.26, 16), darkMetal, [0, 0.13, 0]);

  // 4 iconic conical strap-on boosters around core
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const b = new Group();
    b.rotation.y = a;
    addMesh(b, new ConeGeometry(0.29, 3.85, 18), grayGreen, [0.46, 2.15, 0], [0, 0, 0.085]);
    addMesh(b, new CylinderGeometry(0.24, 0.28, 0.32, 16), orangeBand, [0.58, 0.65, 0]);
    addMesh(b, new CylinderGeometry(0.18, 0.24, 0.26, 16), darkMetal, [0.60, 0.14, 0]);
    g.add(b);
  }

  // Open lattice interstage ring + white third stage + bulbous fairing
  addMesh(g, new CylinderGeometry(0.33, 0.33, 0.42, 12), darkMetal, [0, 6.22, 0]);
  addMesh(g, new CylinderGeometry(0.34, 0.34, 1.35, 20), whiteMat, [0, 7.10, 0]);
  addMesh(g, new CylinderGeometry(0.46, 0.34, 0.40, 20), whiteMat, [0, 7.97, 0]);
  addMesh(g, new CylinderGeometry(0.46, 0.46, 0.90, 20), whiteMat, [0, 8.62, 0]);
  addMesh(g, ogiveGeometry(0.46, 1.0, 20), whiteMat, [0, 9.07, 0]);
  return g;
}

/**
 * Long March (CZ-2F/G, CZ-2D, CZ-6A, CZ-12):
 * White core + 4 side liquid boosters + red/blue CASC bands + white fairing.
 */
function buildLongMarch(envMap: Texture | null): Group {
  const g = new Group();
  const whiteMat = mat({ color: 0xf4f6fa, metalness: 0.16, roughness: 0.36, envMap });
  const redBand = mat({ color: 0xc92a2a, metalness: 0.2, roughness: 0.4, envMap });
  const blueBand = mat({ color: 0x1b4f9c, metalness: 0.2, roughness: 0.4, envMap });
  const darkMetal = mat({ color: 0x2a303a, metalness: 0.82, roughness: 0.30, envMap });

  // Core stage
  addMesh(g, new CylinderGeometry(0.31, 0.31, 6.6, 22), whiteMat, [0, 3.55, 0]);
  addMesh(g, new CylinderGeometry(0.315, 0.315, 0.24, 22), blueBand, [0, 5.2, 0]);
  addMesh(g, new CylinderGeometry(0.315, 0.315, 0.22, 22), redBand, [0, 6.3, 0]);
  addMesh(g, new CylinderGeometry(0.24, 0.29, 0.26, 16), darkMetal, [0, 0.13, 0]);

  // 4 cylindrical side boosters with angled nose cones
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const b = new Group();
    b.rotation.y = a;
    addMesh(b, new CylinderGeometry(0.20, 0.20, 2.85, 16), whiteMat, [0.53, 1.68, 0]);
    addMesh(b, new CylinderGeometry(0.205, 0.205, 0.18, 16), blueBand, [0.53, 2.55, 0]);
    addMesh(b, new ConeGeometry(0.20, 0.65, 16), whiteMat, [0.53, 3.42, 0], [0, 0, 0.08]);
    addMesh(b, new CylinderGeometry(0.14, 0.18, 0.25, 14), darkMetal, [0.53, 0.13, 0]);
    g.add(b);
  }

  // Fairing & sleek ogive nose
  addMesh(g, new CylinderGeometry(0.40, 0.31, 0.36, 22), whiteMat, [0, 7.03, 0]);
  addMesh(g, new CylinderGeometry(0.40, 0.40, 1.15, 22), whiteMat, [0, 7.78, 0]);
  addMesh(g, ogiveGeometry(0.40, 1.25, 22), whiteMat, [0, 8.35, 0]);
  return g;
}

/**
 * Ariane 6 / Vega-C / LVM3 (cryogenic core + twin solid rocket boosters + white ESA ogive fairing).
 */
function buildAriane(envMap: Texture | null): Group {
  const g = new Group();
  const whiteMat = mat({ color: 0xf4f6f9, metalness: 0.16, roughness: 0.36, envMap });
  const cryoMat = mat({ color: 0xdce2ea, metalness: 0.42, roughness: 0.36, envMap });
  const navyBand = mat({ color: 0x16386b, metalness: 0.25, roughness: 0.38, envMap });
  const darkMetal = mat({ color: 0x232933, metalness: 0.82, roughness: 0.32, envMap });

  // Central cryogenic core
  addMesh(g, new CylinderGeometry(0.40, 0.40, 6.2, 24), cryoMat, [0, 3.4, 0]);
  addMesh(g, new CylinderGeometry(0.405, 0.405, 0.32, 24), navyBand, [0, 5.9, 0]);
  addMesh(g, new CylinderGeometry(0.24, 0.34, 0.32, 18), darkMetal, [0, 0.16, 0]);

  // Twin tall solid rocket boosters (P120C / S200 style)
  for (const s of [-1, 1]) {
    addMesh(g, new CylinderGeometry(0.24, 0.24, 3.8, 18), whiteMat, [s * 0.68, 2.2, 0]);
    addMesh(g, new CylinderGeometry(0.245, 0.245, 0.20, 18), navyBand, [s * 0.68, 3.6, 0]);
    addMesh(g, new ConeGeometry(0.24, 0.62, 18), whiteMat, [s * 0.68, 4.41, 0]);
    addMesh(g, new CylinderGeometry(0.18, 0.25, 0.32, 16), darkMetal, [s * 0.68, 0.16, 0]);
  }

  // Tall sleek white payload fairing
  addMesh(g, new CylinderGeometry(0.42, 0.40, 1.55, 24), whiteMat, [0, 7.28, 0]);
  addMesh(g, ogiveGeometry(0.42, 1.70, 24), whiteMat, [0, 8.05, 0]);
  return g;
}

/**
 * Rocket Lab Electron (matte-black carbon-composite slender rocket with white bands).
 */
function buildElectron(envMap: Texture | null): Group {
  const g = new Group();
  const carbonMat = mat({ color: 0x181c22, metalness: 0.38, roughness: 0.44, envMap });
  const whiteBand = mat({ color: 0xf2f4f8, metalness: 0.15, roughness: 0.35, envMap });
  const redAccent = mat({ color: 0xd93025, metalness: 0.3, roughness: 0.38, envMap });
  const nozzleMat = mat({ color: 0x3b424f, metalness: 0.85, roughness: 0.26, envMap });

  addMesh(g, new CylinderGeometry(0.19, 0.19, 7.4, 22), carbonMat, [0, 3.92, 0]);
  addMesh(g, new CylinderGeometry(0.194, 0.194, 0.22, 22), whiteBand, [0, 5.8, 0]);
  addMesh(g, new CylinderGeometry(0.194, 0.194, 0.14, 22), redAccent, [0, 6.02, 0]);
  addMesh(g, new CylinderGeometry(0.14, 0.18, 0.24, 16), nozzleMat, [0, 0.12, 0]);
  addMesh(g, new CylinderGeometry(0.21, 0.19, 0.28, 22), carbonMat, [0, 7.76, 0]);
  addMesh(g, new CylinderGeometry(0.21, 0.21, 0.88, 22), carbonMat, [0, 8.34, 0]);
  addMesh(g, ogiveGeometry(0.21, 1.05, 22), carbonMat, [0, 8.78, 0]);
  return g;
}

export function buildProceduralCraft(id: ProceduralId, envMap: Texture | null): Group {
  switch (id) {
    case 'starlink':
      return buildStarlink(envMap);
    case 'broadband':
      return buildBroadband(envMap);
    case 'gnss':
      return buildGnss(envMap);
    case 'falcon9':
      return buildFalcon9(envMap);
    case 'soyuz':
      return buildSoyuz(envMap);
    case 'longmarch':
      return buildLongMarch(envMap);
    case 'ariane':
      return buildAriane(envMap);
    case 'electron':
      return buildElectron(envMap);
  }
}

/**
 * Upgrade legacy NASA Maya-exported matte materials (which often exported metalness=0, roughness=0.8)
 * to realistic PBR values based on their authentic NASA material names (gold mirrors, Kapton foils,
 * silver thermal blankets, photovoltaic solar panels).
 */
export function enhanceNasaPbrMaterial(modelId: string, m: MeshStandardMaterial) {
  const n = (m.name || '').toLowerCase();

  // JWST: true 24k gold hexagonal beryllium primary mirror + 5-layer metallic silver/violet Kapton sunshield
  if (modelId === 'jwst') {
    if (n.includes('gold') || n.includes('topreflector') || n.includes('mirror')) {
      m.color.setHex(0xffb824);
      m.metalness = 0.78;
      m.roughness = 0.22;
    } else if (n.includes('purpley') || n.includes('foillayer5') || n.includes('foilbasepanel')) {
      // Sun-facing silicon-doped Kapton layer (distinctive metallic silver-violet sheen)
      m.color.setHex(0xb288c4);
      m.metalness = 0.72;
      m.roughness = 0.28;
    } else if (n.includes('foillayer') || n.includes('silver')) {
      // Aluminum-coated Kapton sunshield layers 1-4 (bright metallic silver foil)
      m.color.setHex(0xdce1ea);
      m.metalness = 0.78;
      m.roughness = 0.28;
    } else if (n.includes('solar')) {
      m.color.setHex(0x1f366e);
      m.metalness = 0.45;
      m.roughness = 0.24;
    } else if (n.includes('bronze')) {
      m.color.setHex(0xc99c58);
      m.metalness = 0.75;
      m.roughness = 0.30;
    }
    return;
  }

  // Generic NASA Maya exports (Landsat 8, GOES, Fermi, GPM, SDO, Aura, Aqua, Chandra, Suomi, ICESat-2, TDRS)
  if (!m.map) {
    if (n.includes('gold') || n.includes('foil_gold') || n.includes('bronze')) {
      m.metalness = Math.max(m.metalness, 0.82);
      m.roughness = Math.min(m.roughness, 0.30);
    } else if (n.includes('silver') || n.includes('foil') || n.includes('metal') || n.includes('shiny')) {
      m.metalness = Math.max(m.metalness, 0.72);
      m.roughness = Math.min(m.roughness, 0.32);
    } else if (n.includes('solar')) {
      m.metalness = Math.max(m.metalness, 0.42);
      m.roughness = Math.min(m.roughness, 0.25);
    }
  } else if (modelId === 'hubble') {
    // Hubble's iconic shiny metallic aluminum MLI foil skin
    m.color.setHex(0xd8dfe8);
    m.metalness = 0.55;
    m.roughness = 0.38;
  } else if (modelId === 'tiangong') {
    // Crisp white thermal hull + golden-blue solar wings
    if (n.includes('solar') || n.includes('panel')) {
      m.metalness = 0.45;
      m.roughness = 0.24;
    }
  }
}

/** Match live Launch Library 2 rocket name to its real launch vehicle 3D model. */
export function modelForRocket(rocketName: string | undefined): ProceduralId | 'rocket' {
  const r = (rocketName ?? '').toLowerCase();
  if (/falcon/.test(r)) return 'falcon9';
  if (/soyuz/.test(r)) return 'soyuz';
  if (/long march|cz-|chang zheng|kinetica|kuaizhou|ceres|zhuque|jielong/.test(r)) return 'longmarch';
  if (/electron/.test(r)) return 'electron';
  if (/ariane|vega|lvm3|gslv|pslv|vulcan|atlas|h3|h-ii|new glenn/.test(r)) return 'ariane';
  if (/sls|saturn|artemis/.test(r)) return 'rocket';
  return 'falcon9';
}
