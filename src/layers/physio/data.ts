/**
 * Physical Geography atlas data (public/assets/physio.json, built by scripts/build_physio.py).
 *
 * Geometry: Natural Earth 1:10m (public domain) — river centerlines, lake shores, label points.
 * Numbers: published reference values (Wikidata QIDs kept per item); unknown values are null, never guessed.
 * Ocean currents: schematic mean surface paths after standard oceanographic charts, validated offshore.
 */
import { DEG } from '../../astro/astro';

export type L = { en: string; az: string };

export type NumFact =
  | 'lengthKm'
  | 'minWidthKm'
  | 'areaKm2'
  | 'basinKm2'
  | 'dischargeM3s'
  | 'volumeKm3'
  | 'elevationM'
  | 'prominenceM'
  | 'depthM'
  | 'avgDepthM'
  | 'maxDepthM'
  | 'surfaceElevM'
  | 'speedMs'
  | 'transportSv'
  | 'opened'
  | 'firstAscent';
export type TextFact = 'mouth' | 'sourceName' | 'countries' | 'connects' | 'range' | 'ocean' | 'type' | 'location' | 'plates';
export type Facts = Partial<Record<NumFact, number | null>> & Partial<Record<TextFact, L | null>>;

export const NUM_FACTS: NumFact[] = [
  'elevationM',
  'depthM',
  'lengthKm',
  'minWidthKm',
  'areaKm2',
  'basinKm2',
  'dischargeM3s',
  'volumeKm3',
  'maxDepthM',
  'avgDepthM',
  'surfaceElevM',
  'prominenceM',
  'speedMs',
  'transportSv',
  'opened',
  'firstAscent',
];
export const TEXT_FACTS: TextFact[] = ['type', 'location', 'countries', 'range', 'ocean', 'connects', 'sourceName', 'mouth', 'plates'];

export type LandCat = 'continent' | 'ocean' | 'sea' | 'strait' | 'canal' | 'desert' | 'plain' | 'plateau' | 'range' | 'peak' | 'trench';
export const LAND_CATS: LandCat[] = ['continent', 'ocean', 'sea', 'strait', 'canal', 'desert', 'plain', 'plateau', 'range', 'peak', 'trench'];

export interface River {
  id: string;
  qid: string | null;
  name: L;
  rank: 1 | 2;
  facts: Facts;
  desc: L;
  mouth: [number, number];
  /** [lon, lat] vertices, each line oriented downstream. */
  lines: [number, number][][];
}
export interface Lake {
  id: string;
  qid: string | null;
  name: L;
  rank: 1 | 2;
  facts: Facts;
  desc: L;
  label: [number, number];
  rings: [number, number][][];
}
export interface Landform {
  id: string;
  qid: string | null;
  cat: LandCat;
  name: L;
  rank: 1 | 2;
  lon: number;
  lat: number;
  facts: Facts;
  desc: L;
}
export interface Current {
  id: string;
  name: L;
  warm: boolean;
  facts: Facts;
  desc: L;
  climate: L;
  /** [lon, lat] in the direction of flow. */
  path: [number, number][];
}
export interface PhysioData {
  version: 1;
  sources: { id: string; name: string; url: string; license: string }[];
  rivers: River[];
  lakes: Lake[];
  features: Landform[];
  currents: Current[];
}

export type PhysioKind = 'river' | 'lake' | 'landform' | 'current';
export type PhysioItem =
  | { kind: 'river'; item: River }
  | { kind: 'lake'; item: Lake }
  | { kind: 'landform'; item: Landform }
  | { kind: 'current'; item: Current };

let pending: Promise<PhysioData> | null = null;
/** Loads the atlas once; a failed load rejects (the UI reports it) and may be retried. */
export function loadPhysio(): Promise<PhysioData> {
  if (!pending) {
    pending = fetch('/assets/physio.json')
      .then((r) => {
        if (!r.ok) throw new Error(`physio.json: HTTP ${r.status}`);
        return r.json() as Promise<PhysioData>;
      })
      .catch((e) => {
        pending = null;
        throw e;
      });
  }
  return pending;
}

/** Great-circle length of a [lon, lat] polyline, km (mean Earth radius 6371 km). */
export function polylineKm(pts: [number, number][]) {
  let s = 0;
  for (let i = 1; i < pts.length; i++) s += haversineKm(pts[i - 1], pts[i]);
  return s;
}
export function haversineKm(a: [number, number], b: [number, number]) {
  const p1 = a[1] * DEG;
  const p2 = b[1] * DEG;
  const dp = p2 - p1;
  const dl = (b[0] - a[0]) * DEG;
  const x = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(x)));
}

/** Diacritic- and case-insensitive key (Azerbaijani ə/ı/ş/ç/ğ/ö/ü fold to Latin). */
export function foldKey(s: string) {
  return s
    .toLowerCase()
    .replace(/ə/g, 'e')
    .replace(/ı/g, 'i')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}
