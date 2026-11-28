/**
 * Solar System cutaway: a 90° wedge (all latitudes, longitudes cutDir ± 45°) is removed from a body and the two
 * exposed half-disc faces show its layered interior at true radial proportion.
 *
 * Frames. The faces mesh is a child of the body mesh (so it inherits the spin and the flattening / triaxial
 * scale), built around +X in its own frame and turned by rotation.y = −φ, which maps faces-local azimuth ψ to
 * mesh-local azimuth φ + ψ (three.js Ry: x' = x cos θ + z sin θ, z' = −x sin θ + z cos θ, θ = −φ). The surface
 * shader discards mesh-local directions whose azimuth is within 45° of φ (CUT_GLSL), so the hole and the faces
 * always match. φ follows the camera, so the wedge stays open toward the viewer while the body turns.
 */
import { BufferAttribute, BufferGeometry, Color, DoubleSide, Mesh, ShaderMaterial, Uniform, Vector2, Vector3, type IUniform } from 'three';
import type { InteriorLayer } from './lab-data';

export const MAX_LAYERS = 10;
export const CUT_HALF = Math.PI / 4;

/** Surface-shader side of the cut: discard inside the wedge. `vLocal` is the mesh-local unit direction. */
export const CUT_GLSL = /* glsl */ `
uniform float cutOn;
uniform vec2 cutDir;
uniform float cutCos;
bool inCut(vec3 n) {
  float l = length(n.xz);
  return cutOn > 0.5 && l > 1e-6 && dot(n.xz, cutDir) > cutCos * l;
}
`;

export function cutUniforms() {
  return {
    cutOn: new Uniform(0),
    cutDir: new Uniform(new Vector2(1, 0)),
    cutCos: new Uniform(Math.cos(CUT_HALF)),
  };
}

const FACES_VS = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
attribute vec3 aFace; // x: face sign (±1), y: radius fraction r, z: latitude θ on the face
varying float vR;
varying float vTheta;
varying vec3 vV;
varying vec3 vN;
void main() {
  vR = aFace.y;
  vTheta = aFace.z;
  float psi = aFace.x * ${CUT_HALF.toFixed(8)};
  // Normal points into the removed wedge (toward the faces-local +X axis).
  vec3 n = aFace.x > 0.0 ? vec3(sin(psi), 0.0, -cos(psi)) : vec3(-sin(psi), 0.0, cos(psi));
  vN = normalize(normalMatrix * n);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vV = mv.xyz;
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}
`;

const FACES_FS = /* glsl */ `
#include <logdepthbuf_pars_fragment>
#define MAXL ${MAX_LAYERS}
uniform float layerR[MAXL];
uniform vec3 layerCol[MAXL];
uniform float layerFluid[MAXL];
uniform int layerN;
uniform int hiLayer;
uniform vec3 sunV;
uniform float time;
varying float vR;
varying float vTheta;
varying vec3 vV;
varying vec3 vN;
float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n21(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y);
}
void main() {
  #include <logdepthbuf_fragment>
  // Layers are ordered surface → centre (layerR[0] = 1); layer i spans (layerR[i+1], layerR[i]].
  // Walk centre → surface so no index ever goes past the array (constant-index rule of GLSL ES 3.00).
  int li = 0;
  float top = 1.0;
  float bot = 0.0;
  vec3 col = layerCol[0];
  float fluid = 0.0;
  float below = 0.0;
  bool found = false;
  for (int i = MAXL - 1; i >= 0; i--) {
    if (i < layerN) {
      if (!found && vR <= layerR[i] + 1e-6) {
        found = true;
        li = i; top = layerR[i]; bot = below; col = layerCol[i]; fluid = layerFluid[i];
      }
      below = layerR[i];
    }
  }
  // Within-layer shading: slightly darker toward the top, texture by state (banded flow for fluids, grain for solids).
  float u = clamp((vR - bot) / max(1e-4, top - bot), 0.0, 1.0);
  vec2 q = vec2(vTheta * 9.0, vR * 60.0);
  float grain = n21(q * 3.0) * 0.6 + n21(q * 9.0) * 0.4;
  float flow = 0.5 + 0.5 * sin(vR * 140.0 + vTheta * 3.0 + n21(q) * 2.5 + time * 0.25);
  float tex = mix(grain, flow, fluid);
  col *= 0.86 + 0.14 * tex;
  col *= mix(1.06, 0.9, u);
  // Boundary lines (screen-space width).
  float w = max(fwidth(vR) * 1.3, 1e-5);
  for (int i = 1; i < MAXL; i++) {
    if (i >= layerN) break;
    float d = abs(vR - layerR[i]);
    col *= mix(0.42, 1.0, smoothstep(0.0, w, d));
  }
  col *= mix(0.6, 1.0, smoothstep(0.0, max(fwidth(vR) * 2.0, 1e-5), 1.0 - vR));
  if (hiLayer >= 0) col *= (li == hiLayer) ? 1.25 : 0.45;
  // Readable, mostly self-lit: an interior has no day side. A little Lambert keeps the faces 3D.
  // vN already points into the removed wedge, i.e. toward the viewer, on both faces (whatever the triangle winding).
  vec3 N = normalize(vN);
  vec3 dL = sunV - vV;
  float dLen = length(dL);
  vec3 L = dLen > 1e-5 ? dL / dLen : vec3(0.0, 0.0, 1.0);
  float lam = 0.72 + 0.28 * max(dot(N, L), 0.0);
  gl_FragColor = vec4(col * lam, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

let sharedGeo: BufferGeometry | null = null;

/** Two half-discs at faces-local azimuth ±45°, polar grid over (r, θ). Shared by every cutaway mesh. */
function facesGeometry(): BufferGeometry {
  if (sharedGeo) return sharedGeo;
  const RS = 64;
  const TS = 96;
  const pos: number[] = [];
  const face: number[] = [];
  const idx: number[] = [];
  for (const sgn of [1, -1]) {
    const psi = sgn * CUT_HALF;
    const base = pos.length / 3;
    for (let i = 0; i <= RS; i++) {
      const r = i / RS;
      for (let j = 0; j <= TS; j++) {
        const th = -Math.PI / 2 + (Math.PI * j) / TS;
        const rho = r * Math.cos(th);
        pos.push(rho * Math.cos(psi), r * Math.sin(th), rho * Math.sin(psi));
        face.push(sgn, r, th);
      }
    }
    for (let i = 0; i < RS; i++) {
      for (let j = 0; j < TS; j++) {
        const a = base + i * (TS + 1) + j;
        const b = a + TS + 1;
        idx.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('aFace', new BufferAttribute(new Float32Array(face), 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  sharedGeo = g;
  return g;
}

export function disposeInteriorShared() {
  sharedGeo?.dispose();
  sharedGeo = null;
}

export interface CutawayFaces {
  mesh: Mesh;
  mat: ShaderMaterial;
  layers: InteriorLayer[];
}

/** `radiusKm`: the body's mean radius; layers carry outer radii in km, surface → centre. */
export function makeCutawayFaces(layers: InteriorLayer[], radiusKm: number): CutawayFaces {
  if (!layers.length || layers.length > MAX_LAYERS) throw new Error(`cutaway: ${layers.length} layers (1…${MAX_LAYERS})`);
  if (!(radiusKm > 0 && Number.isFinite(radiusKm))) throw new Error(`cutaway: bad radius ${radiusKm}`);
  if (Math.abs(layers[0].outerKm / radiusKm - 1) > 0.002) throw new Error(`cutaway: outer layer ${layers[0].id} must reach the surface (${layers[0].outerKm} vs ${radiusKm} km)`);
  for (const l of layers) if (!(l.outerKm > 0 && Number.isFinite(l.outerKm))) throw new Error(`cutaway: layer ${l.id} has outer radius ${l.outerKm}`);
  const R = new Array<number>(MAX_LAYERS).fill(0);
  const C = Array.from({ length: MAX_LAYERS }, () => new Color(0, 0, 0));
  const F = new Array<number>(MAX_LAYERS).fill(0);
  layers.forEach((l, i) => {
    R[i] = i === 0 ? 1 : Math.min(1, l.outerKm / radiusKm);
    C[i] = new Color(l.color);
    F[i] = l.fluid ? 1 : 0;
  });
  for (let i = 1; i < layers.length; i++) {
    if (!(R[i] < R[i - 1])) throw new Error(`cutaway: layer ${layers[i].id} outer radius must be below ${layers[i - 1].id}`);
  }
  const mat = new ShaderMaterial({
    vertexShader: FACES_VS,
    fragmentShader: FACES_FS,
    side: DoubleSide,
    uniforms: {
      layerR: new Uniform(R),
      layerCol: new Uniform(C),
      layerFluid: new Uniform(F),
      layerN: new Uniform(layers.length),
      hiLayer: new Uniform(-1),
      sunV: new Uniform(new Vector3()),
      time: new Uniform(0),
    },
  });
  const mesh = new Mesh(facesGeometry(), mat);
  mesh.name = 'cutaway';
  mesh.frustumCulled = false;
  return { mesh, mat, layers };
}

/**
 * Point the wedge at the camera (plus `offset`): `camLocal` is the camera position in the body mesh's local frame.
 * Sets the surface uniforms (cutDir) and the faces' rotation from the same φ, so they cannot disagree.
 */
export function aimCutaway(faces: Mesh, surfaceUniforms: Record<string, IUniform>[], camLocal: Vector3, offset = 0) {
  // offset (rad) turns the wedge away from the line of sight so a level camera still sees both faces in depth.
  const phi = Math.atan2(camLocal.z, camLocal.x) + offset;
  faces.rotation.y = -phi;
  for (const u of surfaceUniforms) (u.cutDir.value as Vector2).set(Math.cos(phi), Math.sin(phi));
}

/** Faces-local point at radius fraction r, latitude θ on face sgn (±1) — for label placement. */
export function facePoint(r: number, theta: number, sgn: 1 | -1, out: Vector3): Vector3 {
  const psi = sgn * CUT_HALF;
  const rho = r * Math.cos(theta);
  return out.set(rho * Math.cos(psi), r * Math.sin(theta), rho * Math.sin(psi));
}
