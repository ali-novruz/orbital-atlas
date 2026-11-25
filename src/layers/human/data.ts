/**
 * Political, human & economic geography data: static assets built by scripts/build_human.py plus the live
 * World Bank indicators served by the gateway (/api/worldbank). Each asset is fetched once, on first use.
 */

export type LL = [number, number]; // [lon, lat]

export interface Country {
  i: number; // 1..N, value in countries_index.png
  a3: string;
  a2: string | null;
  name: { en: string; az: string | null };
  official: string | null;
  native: string | null;
  type: string;
  sov: string | null;
  continent: string;
  region: string;
  subregion: string;
  areaKm2: number | null;
  currencies: { code: string; name: string | null; symbol: string | null; az: string | null }[];
  languages: { code: string; name: string; az: string | null }[];
  borders: string[];
  landlocked: boolean | null;
  unMember: boolean | null;
  independent: boolean | null;
  idd: string | null;
  tld: string | null;
  capital: { en: string; az: string | null; lat: number | null; lon: number | null; tz: string | null; qid: string | null } | null;
  mapcolor: number;
  label: LL;
  labelrank: number;
  bbox: [number, number, number, number];
  qid: string | null;
  /** Decoded rings ([lon, lat] pairs). */
  rings: LL[][];
}

export interface City {
  id: number;
  name: { en: string; az: string | null };
  a3: string | null;
  lat: number;
  lon: number;
  pop: number;
  popSrc: 'un2025' | 'ne';
  cap: 0 | 1 | 2;
  mega: boolean;
  cauc: boolean;
  tz: string | null;
  /** Natural Earth urban-extent area (km²), null when unknown. */
  areaKm2: number | null;
  qid: string | null;
}

export interface Cable {
  id: string;
  name: string;
  color: string;
  lines: LL[][];
}

export interface Landing {
  id: string;
  name: string;
  lon: number;
  lat: number;
}

export interface Corridor {
  id: string;
  kind: 'container' | 'oil' | 'bulk' | 'multimodal';
  name: { en: string; az: string };
  desc: { en: string; az: string };
  lengthKm: number;
  lengthApprox?: boolean;
  passages: string[];
  legs: { mode: 'sea' | 'rail'; pts: LL[] }[];
}

export interface Valued {
  v: number;
  year: number | string;
  unit?: string;
  note?: string;
}

export interface Chokepoint {
  id: string;
  kind: 'canal' | 'strait';
  lat: number;
  lon: number;
  name: { en: string; az: string };
  desc: { en: string; az: string };
  facts: {
    lengthKm?: number;
    minWidthKm?: number;
    opened?: number;
    maxDraftM?: number;
    transits?: Valued;
    oilMbd?: Valued;
    oilMbdRecent?: Valued;
  };
  sources: string[];
}

export type WbKey = 'pop' | 'gdp' | 'gdpPc' | 'growth' | 'dens' | 'urban' | 'life' | 'area';
export type WbRow = Partial<Record<WbKey, [number, number]>>;
export interface WorldBank {
  fetchedAt: number;
  stale: boolean;
  error: string | null;
  updated: string;
  data: Record<string, WbRow>;
}

export interface CableDetail {
  id: string;
  name: string;
  length: string | null;
  rfs: string | null;
  rfsYear: number | null;
  planned: boolean | null;
  owners: string | null;
  suppliers: string | null;
  url: string | null;
  notes: string | null;
  landings: { id: string; name: string; country: string | null }[];
  stale: boolean;
  error: string | null;
}

function undelta(flat: number[]): LL[] {
  const out: LL[] = [];
  let x = 0;
  let y = 0;
  for (let i = 0; i < flat.length; i += 2) {
    x += flat[i];
    y += flat[i + 1];
    out.push([x / 100, y / 100]);
  }
  return out;
}

async function getJson<T>(url: string): Promise<T> {
  const r = await fetch(url);
  if (!r.ok) {
    let msg = `${r.status} ${r.statusText}`;
    try {
      const j = await r.json();
      if (j?.error) msg = String(j.error);
    } catch {
      /* body was not JSON: keep the HTTP status as the message */
    }
    throw new Error(`${url.split('?')[0]}: ${msg}`);
  }
  return (await r.json()) as T;
}

export interface CountriesDoc {
  meta: { palette: string[]; raster: { w: number; h: number } };
  countries: Country[];
}

export async function loadCountries(): Promise<CountriesDoc> {
  const raw = await getJson<{ meta: CountriesDoc['meta']; countries: (Omit<Country, 'rings'> & { rings: number[][] })[] }>('/assets/countries.json');
  return { meta: raw.meta, countries: raw.countries.map((c) => ({ ...c, rings: c.rings.map(undelta) })) };
}

export async function loadCities(): Promise<City[]> {
  return (await getJson<{ cities: City[] }>('/assets/cities.json')).cities;
}

export async function loadCables(): Promise<{ cables: Cable[]; landings: Landing[] }> {
  const raw = await getJson<{ cables: { id: string; name: string; color: string; lines: number[][] }[]; landings: { id: string; name: string; x: number; y: number }[] }>(
    '/assets/cables.json',
  );
  return {
    cables: raw.cables.map((c) => ({ ...c, lines: c.lines.map(undelta) })),
    landings: raw.landings.map((l) => ({ id: l.id, name: l.name, lon: l.x / 100, lat: l.y / 100 })),
  };
}

export async function loadTrade(): Promise<{ corridors: Corridor[]; chokepoints: Chokepoint[] }> {
  return getJson('/assets/trade.json');
}

/** Gateway JSON plus its freshness headers (X-Fetched-At / X-Stale / X-Upstream-Error). */
async function getFresh<T>(url: string): Promise<T & { fetchedAt: number; stale: boolean; error: string | null }> {
  const r = await fetch(url);
  if (!r.ok) {
    let msg = `${r.status} ${r.statusText}`;
    try {
      const j = await r.json();
      if (j?.error) msg = String(j.error);
    } catch {
      /* body was not JSON: keep the HTTP status as the message */
    }
    throw new Error(msg);
  }
  const body = (await r.json()) as T;
  return { ...body, fetchedAt: Number(r.headers.get('X-Fetched-At')), stale: r.headers.get('X-Stale') === '1', error: r.headers.get('X-Upstream-Error') };
}

export const fetchWorldBank = () => getFresh<Omit<WorldBank, 'fetchedAt' | 'stale' | 'error'>>('/api/worldbank');
export const fetchCable = (id: string) => getFresh<Omit<CableDetail, 'stale' | 'error'>>(`/api/cable?id=${encodeURIComponent(id)}`);
export const flagUrl = (a2: string) => `/api/flag?cc=${a2.toLowerCase()}`;

export const EARTH_R_KM = 6371.0088;
export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number) {
  const d = Math.PI / 180;
  const h = Math.sin(((lat2 - lat1) * d) / 2) ** 2 + Math.cos(lat1 * d) * Math.cos(lat2 * d) * Math.sin(((lon2 - lon1) * d) / 2) ** 2;
  return 2 * EARTH_R_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function pointInRing(x: number, y: number, ring: LL[]) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
