/**
 * How each body is drawn: fallback colour until its map arrives, atmosphere rim, oblateness, rings.
 * Oblateness f = (a − c) / a from the NASA NSSDC fact sheets; ring radii from the NSSDC ring fact sheets.
 */
import type { BodyId } from './types';

export interface RingSpec {
  /** Inner / outer radius of the strip, km from the planet centre. */
  innerKm: number;
  outerKm: number;
  /** 'saturn' = Solar System Scope ring strip; 'uranus' = drawn from the measured ring radii below. */
  source: 'saturn' | 'uranus';
}

export interface BodyLook {
  color: number;
  atmo?: [number, number, number, number];
  flattening?: number;
  ring?: RingSpec;
  clouds?: boolean;
  /** Label / list swatch colour (CSS). */
  swatch: string;
}

export const LOOK: Record<BodyId, BodyLook> = {
  sun: { color: 0xffc56b, swatch: '#f3c766' },
  mercury: { color: 0x8c8781, swatch: '#a39c94' },
  venus: { color: 0xd9c08f, atmo: [1.0, 0.88, 0.62, 0.55], swatch: '#e2c98f' },
  earth: { color: 0x4f6f9a, atmo: [0.35, 0.58, 1.0, 0.95], flattening: 0.003353, clouds: true, swatch: '#79b4e2' },
  mars: { color: 0xb5643c, atmo: [0.95, 0.62, 0.45, 0.22], flattening: 0.00589, swatch: '#d0774c' },
  jupiter: { color: 0xc9a982, atmo: [0.9, 0.82, 0.68, 0.22], flattening: 0.06487, swatch: '#d4b48a' },
  saturn: {
    color: 0xd8c294,
    atmo: [0.92, 0.85, 0.66, 0.2],
    flattening: 0.09796,
    // Strip extent fitted to its features: C-ring inner edge 74 658 km (px 112), Cassini Division 117 580 km
    // (px 1368), A-ring outer edge 136 775 km (px 1928) → 34.2 km/px; Encke gap lands within 0.4 % of 133 590 km.
    ring: { innerKm: 70_800, outerKm: 140_900, source: 'saturn' },
    swatch: '#e0c98f',
  },
  uranus: {
    color: 0x9fd4dc,
    atmo: [0.62, 0.9, 0.95, 0.42],
    flattening: 0.02293,
    ring: { innerKm: 41_000, outerKm: 52_000, source: 'uranus' },
    swatch: '#9fd4dc',
  },
  neptune: { color: 0x4a6fd0, atmo: [0.42, 0.6, 1.0, 0.45], flattening: 0.01708, swatch: '#5d82e0' },
  pluto: { color: 0xc8b39a, atmo: [0.62, 0.72, 0.92, 0.12], swatch: '#cdb79c' },
  ceres: { color: 0x8a8580, swatch: '#9a948e' },
  eris: { color: 0xd9d6d0, swatch: '#dedad3' },
  haumea: { color: 0xd8d6d2, swatch: '#d9d7d3' },
  makemake: { color: 0xc49a7a, swatch: '#c9a07f' },
  moon: { color: 0x9a978f, swatch: '#b9b5ad' },
  io: { color: 0xd6c25a, swatch: '#d9c45e' },
  europa: { color: 0xc9b9a0, swatch: '#cfc0a6' },
  ganymede: { color: 0x9a8f80, swatch: '#a99e8f' },
  callisto: { color: 0x6f6458, swatch: '#887c6f' },
  titan: { color: 0xd39a4a, atmo: [1.0, 0.68, 0.32, 0.75], swatch: '#d9a052' },
  enceladus: { color: 0xeef2f5, swatch: '#e8eef2' },
  phobos: { color: 0x7a6e64, swatch: '#8c8177' },
  deimos: { color: 0x8f8476, swatch: '#9b9083' },
  triton: { color: 0xc9b8b0, swatch: '#cdbdb5' },
  charon: { color: 0x9a948f, swatch: '#a8a29c' },
};

/**
 * Uranus' rings (NSSDC Uranian rings fact sheet; French et al. 1991): radius km, width km, normal optical depth.
 * All but ε are only km wide: drawn ≥ one texel wide, with opacity from the optical depth.
 */
export const URANUS_RINGS: [string, number, number, number][] = [
  ['6', 41_837, 1.6, 0.3],
  ['5', 42_234, 2.2, 0.5],
  ['4', 42_571, 2.3, 0.3],
  ['α', 44_718, 7.1, 0.4],
  ['β', 45_661, 8.4, 0.3],
  ['η', 47_176, 1.6, 0.4],
  ['γ', 47_627, 2.5, 1.5],
  ['δ', 48_300, 5.3, 0.5],
  ['λ', 50_023, 1.5, 0.2],
  ['ε', 51_149, 58, 1.5],
];
