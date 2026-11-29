/**
 * Political, human & economic geography controller: owns the political map, cities, submarine cables, trade
 * corridors and the compare arc; loads each asset on first use, fetches World Bank indicators and live weather
 * through the gateway, and keeps the selection / compare state that drives highlights on the globe.
 */
import type { UpstreamCode } from '../../ui/upstream-msg';
import { Group, Vector3 } from 'three';
import { latLonToLocal } from '../../astro/astro';
import { relief } from '../../globe/relief';
import { getLang } from '../../ui/i18n';
import type { ClimateApiResponse } from '../climate/atlas';
import type { FrameCtx, Layer, Pick } from '../types';
import { CompareArc } from './arc';
import { CableLayer } from './cables';
import { CityLayer } from './cities';
import {
  type City,
  type Country,
  type WorldBank,
  fetchWorldBank,
  haversineKm,
  loadCables,
  loadCities,
  loadCountries,
  loadTrade,
} from './data';
import { PoliticalLayer } from './political';
import { TradeLayer } from './trade';

export type CompareItem = { kind: 'country'; c: Country } | { kind: 'city'; c: City };
export type CompareMode = 'country' | 'city';
export interface PlaceWx {
  status: 'loading' | 'ready' | 'error';
  error: string | null;
  /** Classified reasons per field when the request failed as a whole (see src/ui/upstream-msg.ts). */
  codes: { current: UpstreamCode | null; normals: UpstreamCode | null } | null;
  retryAt: { current: number | null; normals: number | null } | null;
  api: ClimateApiResponse | null;
}
type Status = 'idle' | 'loading' | 'ready' | 'error';

export const placeName = (n: { en: string; az: string | null }) => (getLang() === 'az' ? n.az ?? n.en : n.en);

/** Where a compare item sits (capital for countries). */
export function itemPoint(it: CompareItem): { lat: number; lon: number } | null {
  if (it.kind === 'city') return { lat: it.c.lat, lon: it.c.lon };
  const cap = it.c.capital;
  if (cap?.lat != null && cap.lon != null) return { lat: cap.lat, lon: cap.lon };
  return { lat: it.c.label[1], lon: it.c.label[0] };
}

/**
 * Whether a cached weather entry should be asked for again (see HumanAtlas.weatherAt): only if a field is missing,
 * never sooner than 60 s after the last attempt (whatever the clocks say), and not before a field's quota window
 * ends — a field without a window (unreachable) can be retried after the cooldown.
 */
function wxDue(w: PlaceWx & { at: number }, now = Date.now()): boolean {
  if (w.status === 'loading' || now - w.at < 60_000) return false;
  const codes = w.status === 'error' ? w.codes : w.api?.codes;
  const retry = w.status === 'error' ? w.retryAt : w.api?.retryAt;
  const missing = (['current', 'normals'] as const).filter((k) => (w.status === 'error' ? true : !w.api?.[k] && codes?.[k]));
  if (!missing.length) return false;
  return missing.some((k) => !retry?.[k] || now >= retry[k]!);
}

/** UTC offset (minutes) of an IANA zone at a given instant, from the browser's tz database. */
export function tzOffsetMin(tz: string, at = Date.now()): number {
  const part =
    new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'longOffset' }).formatToParts(new Date(at)).find((p) => p.type === 'timeZoneName')?.value ?? '';
  if (part === 'GMT' || part === 'UTC') return 0;
  const m = /(?:GMT|UTC)([+\-\u2212])(\d{1,2})(?::?(\d{2}))?/.exec(part); // "GMT+04:00", "GMT-3:30", "GMT−03:30"
  if (!m) throw new Error(`unparseable UTC offset "${part}" for ${tz}`);
  return (m[1] === '+' ? 1 : -1) * (Number(m[2]) * 60 + Number(m[3] ?? 0));
}

export class HumanAtlas {
  political = new PoliticalLayer();
  cities: CityLayer;
  cables: CableLayer;
  trade: TradeLayer;
  arc: CompareArc;

  countries: Country[] = [];
  byA3 = new Map<string, Country>();
  byIndex = new Map<number, Country>();
  cityList: City[] = [];
  cityById = new Map<number, City>();

  status: Record<'countries' | 'cities' | 'cables' | 'trade', Status> = { countries: 'idle', cities: 'idle', cables: 'idle', trade: 'idle' };
  errors: Record<'countries' | 'cities' | 'cables' | 'trade', string | null> = { countries: null, cities: null, cables: null, trade: null };
  private loads: Partial<Record<'countries' | 'cities' | 'cables' | 'trade', Promise<void>>> = {};

  wb: WorldBank | null = null;
  wbStatus: Status = 'idle';
  wbError: string | null = null;
  private wbP: Promise<void> | null = null;

  selectedCountry: Country | null = null;
  compare: { mode: CompareMode; a: CompareItem | null; b: CompareItem | null } = { mode: 'country', a: null, b: null };
  /** While the compare dossier is open, globe clicks fill the empty slot. */
  compareOpen = false;

  private wx = new Map<string, PlaceWx & { at: number }>();
  private wxInflight = new Set<string>();
  onChange: () => void = () => {};

  constructor(pixelRatio: number) {
    this.cities = new CityLayer(pixelRatio);
    this.cables = new CableLayer(pixelRatio);
    this.trade = new TradeLayer(pixelRatio);
    this.arc = new CompareArc(pixelRatio);
  }

  get groups(): Group[] {
    return [this.political.group, this.cables.group, this.trade.group, this.cities.group, this.arc.group];
  }

  /** Pickable layers for the app's generic pick loop. */
  get layers(): Layer[] {
    return [this.cities, this.trade, this.cables];
  }

  get anyVisible() {
    return this.political.visible || this.cities.visible || this.cables.visible || this.trade.visible;
  }

  setHeightMap(tex: Parameters<PoliticalLayer['setHeightMap']>[0]) {
    this.political.setHeightMap(tex);
    this.cities.setHeightMap(tex);
    this.cables.setHeightMap(tex);
    this.trade.setHeightMap(tex);
    this.arc.rebuild();
  }

  /** Called when the relief exaggeration changes. */
  onReliefChange() {
    this.arc.rebuild();
  }

  // ------------------------------------------------------------------ loading
  private ensure(key: 'countries' | 'cities' | 'cables' | 'trade', run: () => Promise<void>) {
    if (this.status[key] === 'ready') return Promise.resolve();
    if (this.loads[key]) return this.loads[key]!;
    this.status[key] = 'loading';
    this.errors[key] = null;
    const p: Promise<void> = Promise.resolve()
      .then(run)
      .then(() => {
        this.status[key] = 'ready';
        this.onChange();
      })
      .catch((e: Error) => {
        this.status[key] = 'error';
        this.errors[key] = e.message;
        this.onChange();
        throw e;
      })
      .finally(() => {
        if (this.loads[key] === p) delete this.loads[key];
      });
    this.loads[key] = p;
    this.onChange();
    return p;
  }

  ensureCountries() {
    return this.ensure('countries', async () => {
      const doc = await loadCountries();
      this.countries = doc.countries;
      // Several Natural Earth units can share an ISO-3 code (AUS: mainland + Ashmore & Cartier + Indian Ocean
      // territories); the code means the unit with the largest bounding box, never whichever came last.
      const span = (x: Country) => (x.bbox[2] - x.bbox[0]) * (x.bbox[3] - x.bbox[1]);
      for (const c of doc.countries) {
        const prev = this.byA3.get(c.a3);
        if (!prev || span(c) > span(prev)) this.byA3.set(c.a3, c);
        this.byIndex.set(c.i, c);
      }
      this.political.status = 'loading';
      try {
        await this.political.load(doc);
      } catch (e) {
        this.political.status = 'error';
        this.political.error = (e as Error).message;
        throw e;
      }
    });
  }

  ensureCities() {
    return this.ensure('cities', async () => {
      this.cityList = await loadCities();
      for (const c of this.cityList) this.cityById.set(c.id, c);
      this.cities.setData(this.cityList);
      this.syncHighlights();
    });
  }

  ensureCables() {
    return this.ensure('cables', async () => {
      const d = await loadCables();
      this.cables.setData(d.cables, d.landings);
    });
  }

  ensureTrade() {
    return this.ensure('trade', async () => {
      const d = await loadTrade();
      this.trade.setData(d.corridors, d.chokepoints);
    });
  }

  /** After a failed World Bank load, no new request before this time (performance.now()). */
  private wbRetryAt = 0;
  ensureWorldBank() {
    if (this.wbStatus === 'ready' || this.wbP) return this.wbP ?? Promise.resolve();
    // The panel renders on every onChange and asks again: without a pause a failing upstream became a request loop
    // (failure → onChange → re-render → request → failure…). The error stays on screen until the next try.
    if (this.wbStatus === 'error' && performance.now() < this.wbRetryAt) return Promise.resolve();
    this.wbStatus = 'loading';
    this.wbError = null;
    this.wbP = fetchWorldBank()
      .then((wb) => {
        this.wb = wb;
        this.wbStatus = 'ready';
      })
      .catch((e: Error) => {
        this.wbStatus = 'error';
        this.wbError = e.message;
        this.wbRetryAt = performance.now() + 60_000;
      })
      .finally(() => {
        this.wbP = null;
        this.onChange();
      });
    return this.wbP;
  }

  // ------------------------------------------------------------------ layer toggles
  /** Desired visibility per layer: a toggle that resolves after a newer one must not override it. */
  readonly want: Record<'political' | 'cities' | 'cables' | 'trade', boolean> = { political: false, cities: false, cables: false, trade: false };

  private async toggle(k: 'political' | 'cities' | 'cables' | 'trade', on: boolean, ensure: () => Promise<void>, apply: (v: boolean) => void) {
    this.want[k] = on;
    if (on) await ensure();
    if (this.want[k] !== on) return;
    apply(on);
    this.onChange();
  }

  setPoliticalVisible(on: boolean) {
    return this.toggle('political', on, () => this.ensureCountries(), (v) => this.political.setVisible(v));
  }

  setCitiesVisible(on: boolean) {
    return this.toggle('cities', on, () => this.ensureCities(), (v) => this.cities.setVisible(v));
  }

  setCablesVisible(on: boolean) {
    return this.toggle('cables', on, () => this.ensureCables(), (v) => this.cables.setVisible(v));
  }

  setTradeVisible(on: boolean) {
    return this.toggle('trade', on, () => this.ensureTrade(), (v) => this.trade.setVisible(v));
  }

  // ------------------------------------------------------------------ countries
  countryAt(lat: number, lon: number): Country | null {
    if (this.political.status !== 'ready') return null;
    const i = this.political.indexAt(lat, lon);
    return i ? this.byIndex.get(i) ?? null : null;
  }

  countryWorld(c: Country, ctx: FrameCtx, out = new Vector3()) {
    const [lon, lat] = c.label;
    return latLonToLocal(lat, lon, relief.markerR(lat, lon, 1.004), out).applyMatrix4(ctx.earthMatrix);
  }

  countryPick(c: Country): Pick {
    return { kind: 'country', id: `country:${c.a3}`, data: c, world: () => this.countryWorld(c, this.ctxNow()) };
  }

  comparePick(): Pick {
    return {
      kind: 'compare',
      id: 'compare',
      data: null,
      world: () => {
        const ctx = this.ctxNow();
        const a = this.compare.a ? itemPoint(this.compare.a) : null;
        const b = this.compare.b ? itemPoint(this.compare.b) : null;
        const p = a ?? b ?? { lat: 0, lon: 0 };
        return latLonToLocal(p.lat, p.lon, 1.01).applyMatrix4(ctx.earthMatrix);
      },
    };
  }

  ctxNow: () => FrameCtx = () => {
    throw new Error('HumanAtlas.ctxNow not wired');
  };

  /** Selected country outline (dossier). Compare highlights take over while comparing. */
  selectCountry(c: Country | null) {
    this.selectedCountry = c;
    this.syncHighlights();
  }

  syncHighlights() {
    const cmp = this.compareOpen ? this.compare : null;
    const ca = cmp?.a?.kind === 'country' ? cmp.a.c.i : 0;
    const cb = cmp?.b?.kind === 'country' ? cmp.b.c.i : 0;
    if (cmp) this.political.setSelection(ca, cb);
    else this.political.setSelection(this.selectedCountry?.i ?? 0, 0);
    const ia = cmp?.a?.kind === 'city' ? cmp.a.c.id : null;
    const ib = cmp?.b?.kind === 'city' ? cmp.b.c.id : null;
    if (cmp) this.cities.select(ia, ib);
    else if (this.cities.selB !== null) this.cities.select(null);
  }

  // ------------------------------------------------------------------ compare
  setCompareOpen(on: boolean) {
    this.compareOpen = on;
    this.refreshArc();
    this.syncHighlights();
    this.onChange();
  }

  setCompareMode(mode: CompareMode) {
    if (this.compare.mode === mode) return;
    this.compare = { mode, a: null, b: null };
    this.refreshArc();
    this.syncHighlights();
    this.onChange();
  }

  setCompare(slot: 'a' | 'b', it: CompareItem | null) {
    if (it && it.kind !== this.compare.mode) this.compare = { mode: it.kind, a: null, b: null };
    const other = this.compare[slot === 'a' ? 'b' : 'a'];
    if (it && other && other.c === it.c) return; // comparing a place with itself says nothing
    this.compare = { ...this.compare, [slot]: it };
    if (it) {
      const p = itemPoint(it);
      if (p) this.weatherAt(p.lat, p.lon);
    }
    this.refreshArc();
    this.syncHighlights();
    this.onChange();
  }

  /** Fill A, else B, else replace B. */
  addCompare(it: CompareItem) {
    if (it.kind !== this.compare.mode) this.compare = { mode: it.kind, a: null, b: null };
    if (!this.compare.a) this.setCompare('a', it);
    else this.setCompare('b', it);
  }

  swapCompare() {
    this.compare = { mode: this.compare.mode, a: this.compare.b, b: this.compare.a };
    this.refreshArc();
    this.syncHighlights();
    this.onChange();
  }

  private refreshArc() {
    const { a, b } = this.compare;
    if (this.compareOpen && a && b) this.arc.set(itemPoint(a), itemPoint(b));
    else this.arc.clear();
  }

  compareDistanceKm(): number | null {
    const { a, b } = this.compare;
    if (!a || !b) return null;
    const pa = itemPoint(a);
    const pb = itemPoint(b);
    return pa && pb ? haversineKm(pa.lat, pa.lon, pb.lat, pb.lon) : null;
  }

  // ------------------------------------------------------------------ weather (existing /api/climate gateway)
  /**
   * Live weather + ERA5 normals for a point; one request at a time per point. Failed points (or points whose normals
   * are missing) ask again after 60 s, or once a reported quota window has ended. A refresh keeps what was shown.
   */
  weatherAt(lat: number, lon: number): PlaceWx {
    const key = `${lat.toFixed(2)},${lon.toFixed(2)}`;
    const hit = this.wx.get(key);
    if (hit && (this.wxInflight.has(key) || !wxDue(hit))) return hit;
    const st: PlaceWx & { at: number } = hit ?? { status: 'loading', error: null, codes: null, retryAt: null, api: null, at: Date.now() };
    if (!hit) this.wx.set(key, st);
    this.wxInflight.add(key);
    fetch(`/api/climate?lat=${lat.toFixed(3)}&lon=${lon.toFixed(3)}`)
      .then(async (r) => {
        const text = await r.text();
        let j: any = null;
        try {
          j = JSON.parse(text);
        } catch {
          /* non-JSON body (proxy error page): reported with the HTTP status below */
        }
        if (!r.ok || !j) throw Object.assign(new Error(j?.error ?? `${r.status} ${r.statusText}`), { codes: j?.codes ?? null, retryAt: j?.retryAt ?? null });
        this.wx.set(key, { status: 'ready', error: null, codes: null, retryAt: null, api: j as ClimateApiResponse, at: Date.now() });
      })
      .catch((e: Error & { codes?: PlaceWx['codes']; retryAt?: PlaceWx['retryAt'] }) => {
        // A failed refresh keeps the data already shown; only a point with nothing yet becomes an error.
        if (st.api) this.wx.set(key, { ...st, at: Date.now() });
        else this.wx.set(key, { status: 'error', error: e.message, codes: e.codes ?? null, retryAt: e.retryAt ?? null, api: null, at: Date.now() });
      })
      .finally(() => {
        this.wxInflight.delete(key);
        this.onChange();
      });
    return st;
  }

  // ------------------------------------------------------------------ search
  search(q: string, limit = 8): ({ kind: 'country'; c: Country } | { kind: 'city'; c: City })[] {
    const s = norm(q);
    if (s.length < 2) return [];
    const score = (names: (string | null)[]) => {
      let best = 99;
      for (const n of names) {
        if (!n) continue;
        const x = norm(n);
        if (x === s) best = Math.min(best, 0);
        else if (x.startsWith(s)) best = Math.min(best, 1);
        else if (x.includes(s)) best = Math.min(best, 2);
      }
      return best;
    };
    const out: { kind: 'country' | 'city'; c: any; sc: number; w: number }[] = [];
    for (const c of this.countries) {
      const sc = score([c.name.en, c.name.az, c.official, c.native, c.a3]);
      if (sc < 99) out.push({ kind: 'country', c, sc, w: 1e12 });
    }
    for (const c of this.cityList) {
      const sc = score([c.name.en, c.name.az]);
      if (sc < 99) out.push({ kind: 'city', c, sc, w: c.pop });
    }
    out.sort((a, b) => a.sc - b.sc || b.w - a.w);
    return out.slice(0, limit).map(({ kind, c }) => ({ kind, c }) as CompareItem);
  }

  update(ctx: FrameCtx) {
    this.political.update(ctx);
    this.arc.update(ctx);
  }
}

/** Case/diacritic-insensitive key (Azərbaycan → azerbaycan, İrəvan → irevan, Bakı → baki). */
export function norm(s: string) {
  return s
    .toLocaleLowerCase('tr')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\u0259\u01dd\u04d9]/g, 'e')
    .replace(/ı/g, 'i')
    .trim();
}
