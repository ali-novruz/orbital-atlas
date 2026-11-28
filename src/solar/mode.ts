/**
 * Solar System workspace: the lazy chunk's entry point (app.ts → import('./solar/mode')).
 * Owns the 3D scene (scene.ts), the body/structure/probe/comet index (left), the dossier (right),
 * live JPL gateway fetches (/api/solar-probes, /api/solar-comets, /api/sun-*), and the scale / time bar (bottom).
 * Shareable state: ?mode=solar&body=<id>&scale=real.
 */
import { Vector3 } from 'three';
import './solar.css';
import { h, ICONS, svgIcon, setText } from '../ui/dom';
import { fmtDateTime, fmtFixed, nf0, nf1, nf2 } from '../ui/format';
import { getLang, onLangChange } from '../ui/i18n';
import { BODIES } from './catalog';
import { BASELINE_COMETS, type CometRecord } from './comets';
import { SPIN_X } from './compare';
import { trsol } from './i18n';
import { LAB, meanSunKm, solarDayH, type Gas, type InteriorLayer } from './lab-data';
import { trlab } from './lab-i18n';
import { LOOK } from './look';
import { PROBE_BY_ID, PROBES_CATALOG, type ProbeId, type SolarProbesResponse } from './probes';
import {
  SIM_MAX_MS,
  SIM_MIN_MS,
  SolarScene,
  solarStats,
  type FocusId,
  type SdoChannelId,
  type SdoChannelStatus,
  type SolarCameraPreset,
  type SolarLayerKey,
  type SolarPickId,
} from './scene';
import { texStats, TEX } from './textures';
import type { BodyDef, BodyId } from './types';

export interface SolarHost {
  ui: HTMLElement;
  startMs: number;
  lite: boolean;
  reducedMotion: boolean;
  /** True when mounted as the 3D stage behind Studio lessons or Solar 3D quizzes. */
  hosted?: boolean;
  onUrlChange(mode: 'push' | 'replace'): void;
  toast(title: string, body: string): void;
}

interface FeedMeta {
  loading: boolean;
  ok: boolean;
  stale: boolean;
  fetchedAt: number | null;
  error: string | null;
}

const AU_KM = 149_597_870.7;
const C_KMS = 299_792.458;
const DAY_MS = 86_400_000;
const TDB_MINUS_UTC_MS = 69_184;
const BY_ID = new Map(BODIES.map((b) => [b.id, b] as const));

const jdToDateStr = (jd: number) => fmtDateTime(Math.round((jd - 2440587.5) * DAY_MS - TDB_MINUS_UTC_MS), false);

function assetName(what: string): string {
  if (what === 'belts') return trsol().beltsAsset;
  const [id, extra] = what.split(/ (.+)/);
  const b = BY_ID.get(id as BodyId);
  if (!b) return what === 'sky' ? trsol().skyMap : what;
  const x = extra === 'ring' ? trsol().ring : extra === 'clouds' ? trsol().clouds : extra ?? '';
  return `${bodyName(b.id)}${x ? ` ${x}` : ''}`;
}

/** Azerbaijani ablative by vowel harmony (Marsdan, Yupiterdən, Plutondan); English "from X". */
export function fromName(name: string): string {
  if (getLang() !== 'az') return name;
  const v = name.toLocaleLowerCase('tr').match(/[aıoueəiöü](?=[^aıoueəiöü]*$)/)?.[0] ?? 'a';
  return `${name}${'aıou'.includes(v) ? 'dan' : 'dən'}`;
}

export function bodyName(id: BodyId): string {
  const b = BY_ID.get(id);
  if (!b) throw new Error(`solar: unknown body ${id}`);
  return getLang() === 'az' ? b.name.az : b.name.en;
}

export function probeName(id: ProbeId): string {
  const p = PROBE_BY_ID.get(id)!;
  return getLang() === 'az' ? p.name.az : p.name.en;
}

/** ?body= token → body, probe, or comet id (case-insensitive). */
export function parseBody(tok: string | null, comets: CometRecord[] = BASELINE_COMETS): FocusId | null {
  if (!tok) return null;
  const t = tok.trim().toLocaleLowerCase('tr');
  if (t === 'system' || t === 'all') return 'system';
  for (const b of BODIES) if (b.id === t || b.name.en.toLocaleLowerCase('tr') === t || b.name.az.toLocaleLowerCase('tr') === t) return b.id;
  for (const p of PROBES_CATALOG) if (p.id === t || p.name.en.toLocaleLowerCase('tr') === t || p.name.az.toLocaleLowerCase('tr') === t) return p.id;
  for (const c of comets) {
    if (c.id === t || c.pdes.toLowerCase() === t || c.name.toLowerCase() === t) return c.id as `comet-${string}`;
  }
  if (t.startsWith('comet-')) return t as `comet-${string}`;
  return null;
}

const SUP: Record<string, string> = { '-': '⁻', '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹' };
function sci(n: number, digits = 3): string {
  const e = Math.floor(Math.log10(Math.abs(n)));
  const m = n / 10 ** e;
  return `${fmtFixed(m, digits)} × 10${String(e).replace(/./g, (c) => SUP[c] ?? c)}`;
}

const GM_SUN = 1.32712440018e11; // km³/s² (IAU 2015 nominal)
const PLANETS: BodyId[] = ['mercury', 'venus', 'earth', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune'];
const WEIGHT_KEY = 'orbital.solar.weightKg';
const PCT_TRACE = 0.01;

/** "78,08%" (AZ) / "78.08%" (EN); ppm as "420 ppm"; tiny percentages keep two significant digits. */
function fmtGas(g: Gas): string {
  if (g.ppm != null) return `${g.ppm >= 100 ? nf0.format(g.ppm) : fmtFixed(g.ppm, g.ppm >= 10 ? 1 : 2)} ppm`;
  const v = g.pct!;
  const d = v >= 10 ? 2 : v >= 1 ? 2 : v >= 0.1 ? 3 : 3;
  return `${fmtFixed(v, d).replace(/([.,]\d*?)0+$/, '$1').replace(/[.,]$/, '')}%`;
}
/** Share of the bar for a gas (ppm → %). */
const gasPct = (g: Gas) => (g.ppm != null ? g.ppm / 1e4 : g.pct!);

/** Signed °C with a true minus sign (U+2212). */
function fmtC(c: number): string {
  const a = Math.abs(c);
  const v = a >= 1e5 ? nf0.format(Math.round(a / 1e4) * 1e4) : a % 1 ? fmtFixed(a, 1) : nf0.format(a);
  return `${c < 0 ? '−' : ''}${v} °C`;
}

function fmtBar(bar: number): string {
  if (bar >= 0.1) return `${fmtFixed(bar, bar >= 10 ? 0 : 3).replace(/([.,]\d*?)0+$/, '$1').replace(/[.,]$/, '')} bar`;
  if (bar >= 1e-4) return `${fmtFixed(bar * 1000, 2)} mbar`;
  if (bar >= 1e-7) return `${fmtFixed(bar * 1e6, 0)} μbar`;
  return `${sci(bar, 0).replace(/^1 × /, '')} bar`;
}

const SDO_CHANNEL_LIST: SdoChannelId[] = ['photo', '0171', '0193', '0304', '0131', 'HMIIC', 'HMIB'];
const LAYER_LIST: SolarLayerKey[] = ['mainBelt', 'trojans', 'kuiper', 'comets', 'probes', 'heliosphere', 'habitableZone', 'orbits'];

export class SolarMode {
  readonly stage = h('div.solar-stage');
  readonly el = h('div.solar-ui');
  readonly scene: SolarScene;
  private rail = h('nav.solar-rail.glass');
  private chips = h('nav.solar-chips.glass');
  private dossier = h('aside.solar-dossier.glass', { hidden: true, role: 'region' });
  private bar = h('div.solar-bar.glass');
  private rowBtns = new Map<FocusId, HTMLButtonElement[]>();
  private layerBtns = new Map<SolarLayerKey, HTMLButtonElement>();
  private live = {
    sun: h('span.num'),
    earth: h('span.num'),
    light: h('span.num'),
    lightSun: h('span.num'),
    speed: h('span.num'),
    relSpeed: h('span.num'),
    parent: h('span.num'),
    tail: h('span'),
  };
  private dateEl = h('span.num');
  private stateEl = h('span.solar-state');
  private rateBtns: HTMLButtonElement[] = [];
  private scaleBtns: HTMLButtonElement[] = [];
  private scaleNote = h('p.solar-note');
  private timer = 0;
  private offLang: () => void;
  private liveTime = true;
  private abort = new AbortController();
  private disposed = false;

  private comets: CometRecord[] = [...BASELINE_COMETS];
  private probesMeta: FeedMeta = { loading: true, ok: false, stale: false, fetchedAt: null, error: null };
  private cometsMeta: FeedMeta = { loading: true, ok: false, stale: false, fetchedAt: null, error: null };
  private sdoStatus: SdoChannelStatus = { channel: 'photo', loading: false, ok: true, stale: false, fetchedAt: null, error: null, previewUrl: null };
  private sdoBox = h('div.solar-sdo-status');
  private sdoPreview = h('img.solar-sdo-img', { alt: 'NASA SDO', hidden: true }) as HTMLImageElement;
  private sdoBtns = new Map<SdoChannelId, HTMLButtonElement>();
  private probeCovNote = h('p.solar-fstatus', { hidden: true });
  private pendingDeepFocus: string | null = null;
  private weightKg = this.loadWeight();
  private tmOpen = false;
  private tmPanel = h('aside.solar-tm.glass', { hidden: true, role: 'region' });
  private tmRaf = 0;
  private tmRows = new Map<BodyId, { speed: HTMLElement; orbits: HTMLElement; bar: HTMLElement; dot: SVGCircleElement }>();
  private tmElapsed = h('span.num');
  private tmMsg = h('p.solar-tm-msg', { role: 'status' });
  private tmBtn: HTMLButtonElement | null = null;
  private cmp: { a: BodyId; b: BodyId; cut: boolean } | null = null;
  private cmpPanel = h('aside.solar-dossier.solar-cmp.glass', { hidden: true, role: 'region' });

  constructor(private host: SolarHost) {
    document.body.append(this.stage);
    try {
      this.scene = new SolarScene(
        this.stage,
        {
          onFocus: (id) => this.onPicked(id),
          onError: (what, msg) => host.toast(trsol().texError(assetName(what), msg), ''),
          labelText: (id) => this.targetLabel(id),
          heliosphereLabels: () => {
            const t = trsol();
            return { heliopause: t.heliopauseLabel, shock: t.shockLabel, habitableZone: t.habitableZoneLabel };
          },
          onSdoStatus: (st) => {
            this.sdoStatus = st;
            this.syncSdoUi();
          },
          layerLabel: (l) => (getLang() === 'az' ? l.name.az : l.name.en),
          compareLabel: (id) => ({ name: bodyName(id), size: trlab().sizeLine(nf0.format(BY_ID.get(id)!.phys.radiusKm * 2)) }),
          onTimeLimit: (edge) => {
            host.toast(trlab().tmLimit(edge, fmtDateTime(this.scene.simMs, false)), '');
            this.syncRate();
          },
        },
        { startMs: host.startMs, lite: host.lite, reducedMotion: host.reducedMotion },
      );
    } catch (e) {
      this.stage.remove();
      throw new Error(trsol().webglError((e as Error).message));
    }
    this.liveTime = Math.abs(host.startMs - Date.now()) < 5000;
    if (host.hosted) this.el.classList.add('hosted');
    this.el.append(this.rail, this.chips, this.dossier, this.cmpPanel, this.tmPanel, this.bar);
    host.ui.append(this.el);
    this.scene.start();
    this.render();
    this.offLang = onLangChange(() => this.render());
    this.timer = window.setInterval(() => this.tick(), 500);
    this.tick();
    void this.fetchLiveFeeds();
    (window as unknown as { __solar: unknown }).__solar = this;
  }

  private targetLabel(id: Exclude<FocusId, 'system'>): string {
    if (BY_ID.has(id as BodyId)) return bodyName(id as BodyId);
    if (PROBE_BY_ID.has(id as ProbeId)) return probeName(id as ProbeId);
    const c = this.comets.find((x) => x.id === id);
    return c ? c.name : id;
  }

  /** Fetch real NASA/JPL live ephemerides for the 9 probes & active comets through the local cached gateway. */
  private async fetchLiveFeeds() {
    const sig = this.abort.signal;
    const readFeed = async <T>(url: string, meta: FeedMeta): Promise<T | null> => {
      meta.loading = true;
      try {
        const r = await fetch(url, { signal: sig });
        if (!r.ok) {
          const j = await r.json().catch(() => ({}));
          throw new Error(j.error ?? `HTTP ${r.status}`);
        }
        const data = (await r.json()) as T;
        meta.ok = true;
        meta.stale = r.headers.get('X-Stale') === '1';
        meta.fetchedAt = Number(r.headers.get('X-Fetched-At')) || null;
        const upErr = r.headers.get('X-Upstream-Error');
        meta.error = upErr ? decodeURIComponent(upErr) : null;
        return data;
      } catch (e: any) {
        if (sig.aborted || e?.name === 'AbortError') return null;
        meta.ok = false;
        meta.error = String(e?.message ?? e);
        return null;
      } finally {
        meta.loading = false;
      }
    };

    const [probesData, cometsData] = await Promise.all([
      readFeed<SolarProbesResponse>('/api/solar-probes', this.probesMeta),
      readFeed<{ generated: number; comets: CometRecord[]; warnings?: string[] }>('/api/solar-comets', this.cometsMeta),
    ]);
    if (this.disposed) return;

    if (probesData?.probes?.length) {
      this.scene.setProbesData(probesData);
    }
    if (cometsData?.comets?.length) {
      this.comets = cometsData.comets;
      this.scene.setCometsData(this.comets);
      if (cometsData.warnings?.length && !this.cometsMeta.error) {
        this.cometsMeta.error = cometsData.warnings.join('; ');
      }
    }
    this.render();
    // If URL deep-linked a probe or dynamically loaded comet before data arrived, re-fly cleanly to its real position
    if (this.pendingDeepFocus) {
      const target = parseBody(this.pendingDeepFocus, this.comets);
      this.pendingDeepFocus = null;
      if (target && target !== 'system') this.focus(target);
    } else if (this.scene.selected && PROBE_BY_ID.has(this.scene.selected as ProbeId)) {
      this.scene.flyTo(this.scene.selected);
    }
  }

  get focusId(): FocusId {
    return this.scene.selected ?? 'system';
  }
  get scaleTarget() {
    return this.scene.scaleTarget;
  }

  /** QA / debugging snapshot. */
  stats() {
    const info = this.scene.renderer.info;
    return {
      focus: this.focusId,
      s: this.scene.s,
      fps: Math.round(this.scene.fps),
      geometries: info.memory.geometries,
      textures: info.memory.textures,
      programs: info.programs?.length ?? 0,
      calls: info.render.calls,
      tex: { ...texStats },
      contexts: { ...solarStats },
      simMs: this.scene.simMs,
      rate: this.scene.rate,
      belts: { ...this.scene.belts.stats },
      layers: { ...this.scene.layers },
      heliosphereAlpha: this.scene.heliosphere.alpha,
      rateTarget: this.scene.rateTarget,
      cut: this.scene.cutStats(),
      compare: this.scene.compare
        ? { ids: this.scene.compare.sides.map((x) => x.id), cut: this.scene.compare.cut, px: this.scene.compare.sides.map((x) => ({ id: x.id, x: Math.round(x.sx), y: Math.round(x.sy), r: +x.rpx.toFixed(1) })) }
        : null,
      tmOpen: this.tmOpen,
      sdoChannel: this.scene.sunSdoChannel,
      probesFeed: { ...this.probesMeta },
      cometsFeed: { ...this.cometsMeta },
      probes: Object.fromEntries(
        [...this.scene.probeNodes.values()].map((p) => [
          p.spec.id,
          {
            inCoverage: p.inCoverage,
            au: p.inCoverage ? +(p.posKm.length() / AU_KM).toFixed(3) : null,
            kms: p.inCoverage ? +p.velKmS.length().toFixed(2) : null,
            glb: p.glbState,
            traj: p.live?.traj?.t.length ?? 0,
            error: p.live?.error ?? null,
          },
        ]),
      ),
      comets: Object.fromEntries(
        [...this.scene.cometNodes.values()].map((c) => [
          c.rec.id,
          {
            name: c.rec.name,
            au: +(c.posKm.length() / AU_KM).toFixed(3),
            activity: +c.activity.toFixed(3),
            tailVisible: c.ionTail.visible,
          },
        ]),
      ),
      screen: Object.fromEntries(
        [...this.scene.nodes.values()].map((n) => [
          n.def.id,
          { x: n.sx, y: n.sy, rpx: n.rpx, on: n.onScreen, label: !n.label.hidden, map: n.hiState === 'ready' ? 'hi' : n.baseState },
        ]),
      ),
    };
  }

  // -------------------------------------------------------------- state ----
  focus(id: FocusId) {
    this.scene.flyTo(id);
    this.syncSelection();
  }

  setScale(target: 0 | 1, animate = true) {
    this.scene.setScale(target, animate);
    this.syncScale();
  }

  applyParams(p: URLSearchParams, animate: boolean) {
    const scale = p.get('scale') === 'real' ? 1 : 0;
    if (scale !== this.scene.scaleTarget) this.setScale(scale, animate);
    const rawBody = p.get('body');
    const parsed = parseBody(rawBody, this.comets);
    const b = parsed ?? 'system';
    if (rawBody && (!parsed || PROBE_BY_ID.has(b as ProbeId) || (typeof b === 'string' && b.startsWith('comet-')))) {
      this.pendingDeepFocus = rawBody;
    } else {
      this.pendingDeepFocus = null;
    }
    if (b !== this.focusId) this.focus(b);
    const cmpTok = p.get('cmp');
    if (cmpTok) {
      const [x, y] = cmpTok.split(',').map((v) => parseBody(v));
      if (x && y && BY_ID.has(x as BodyId) && BY_ID.has(y as BodyId)) {
        this.openCompare(x as BodyId, y as BodyId, p.get('cmpcut') === '1');
      } else {
        this.host.toast(trlab().badCmp(cmpTok), '');
        if (this.cmp) this.closeCompare(false);
      }
    } else if (this.cmp) {
      this.closeCompare(false);
    }
    const wantCut = p.get('cut') === '1' && BY_ID.has(b as BodyId) && !!LAB[b as BodyId].interior;
    this.setCut(wantCut ? (b as BodyId) : null, false);
    const tm = p.get('tm') === '1';
    if (tm !== this.tmOpen) this.toggleTm(false);
  }

  writeParams(p: URLSearchParams) {
    p.set('mode', 'solar');
    if (this.scene.selected) p.set('body', this.scene.selected);
    if (this.scene.scaleTarget === 1) p.set('scale', 'real');
    if (this.scene.cut) p.set('cut', '1');
    if (this.cmp) {
      p.set('cmp', `${this.cmp.a},${this.cmp.b}`);
      if (this.cmp.cut) p.set('cmpcut', '1');
    }
    if (this.tmOpen) p.set('tm', '1');
  }

  handleKey(e: KeyboardEvent): boolean {
    const k = e.key.toLowerCase();
    if (k === 'escape') {
      if (this.cmp) {
        this.closeCompare();
        return true;
      }
      if (!this.scene.selected) return false;
      this.scene.flyTo('system');
      this.onPicked('system');
      return true;
    }
    if (k === ' ') {
      e.preventDefault();
      this.setRate(this.scene.rateTarget === 0 ? 1 : 0);
      return true;
    }
    if (k === 't') {
      this.toggleTm();
      return true;
    }
    if (k === 'v') {
      this.setScale(this.scene.scaleTarget === 1 ? 0 : 1);
      this.host.onUrlChange('replace');
      return true;
    }
    return false;
  }

  private onPicked(id: FocusId) {
    if (this.scene.cut && this.scene.cut.id !== id) this.setCut(null, false);
    this.syncSelection();
    this.host.onUrlChange('push');
  }

  private setRate(r: number) {
    this.scene.setRate(r);
    if (r !== 1) this.liveTime = false;
    this.syncRate();
  }

  private goNow() {
    this.scene.setTime(Date.now());
    this.scene.setRate(1, false);
    this.liveTime = true;
    this.syncRate();
  }

  private toggleLayer(key: SolarLayerKey) {
    const next = !this.scene.layers[key];
    this.scene.setLayer(key, next);
    this.layerBtns.get(key)?.setAttribute('aria-pressed', String(next));
  }

  // ------------------------------------------------------------- render ----
  private render() {
    const t = trsol();
    this.scene.relabel();
    this.rowBtns.clear();
    this.layerBtns.clear();

    const row = (id: FocusId, name: string, meta: string, swatch: string, cls = '') => {
      const b = h(
        `button.layer.solar-row${cls}`,
        { type: 'button', 'data-body': id, 'aria-pressed': 'false', onclick: () => this.pick(id) },
        h('span.sw', { style: `--c:${swatch}` }),
        h('span.name', {}, name),
        h('span.meta', {}, meta),
      ) as HTMLButtonElement;
      (this.rowBtns.get(id) ?? this.rowBtns.set(id, []).get(id)!).push(b);
      return b;
    };

    const layerBtn = (key: SolarLayerKey, meta = '') => {
      const on = this.scene.layers[key];
      const b = h(
        'button.solar-ltog',
        { type: 'button', 'data-layer': key, 'aria-pressed': String(on), onclick: () => this.toggleLayer(key) },
        h('span.dot'),
        h('span.lname', {}, t.layers[key]),
        meta ? h('span.lmeta', {}, meta) : null,
      ) as HTMLButtonElement;
      this.layerBtns.set(key, b);
      return b;
    };

    const group = (title: string, ...kids: HTMLElement[]) => h('div.rail-group', {}, h('h2', {}, title), ...kids);
    const moonsOf = (p: BodyId) => BODIES.filter((b) => b.parent === p);
    const withMoons = (b: BodyDef) => {
      const ms = moonsOf(b.id);
      const parts: HTMLElement[] = [row(b.id, bodyName(b.id), '', LOOK[b.id].swatch)];
      if (ms.length) parts.push(h('div.sub.open', {}, ...ms.map((m) => row(m.id, bodyName(m.id), '', LOOK[m.id].swatch))));
      return parts;
    };

    const quickViews = h(
      'div.solar-views',
      {},
      row('system', t.overview, '', '#e0a64b', '.overview'),
      h('div.solar-view-pills', {},
        h('button.solar-vpill', { type: 'button', 'data-view': 'kuiper', onclick: () => { this.pendingDeepFocus = null; this.scene.viewKuiperBelt(); this.layerBtns.get('kuiper')?.setAttribute('aria-pressed', 'true'); this.onPicked('system'); } }, t.viewKuiper),
        h('button.solar-vpill', { type: 'button', 'data-view': 'heliosphere', onclick: () => { this.pendingDeepFocus = null; this.scene.viewHeliosphere(); this.layerBtns.get('heliosphere')?.setAttribute('aria-pressed', 'true'); this.onPicked('system'); } }, t.viewHelio),
      ),
    );

    const probeRows = PROBES_CATALOG.map((p) => {
      const node = this.scene.probeNodes.get(p.id);
      const au = node?.inCoverage ? `${fmtFixed(node.posKm.length() / AU_KM, node.posKm.length() / AU_KM >= 10 ? 1 : 2)} ${t.units.au}` : this.probesMeta.loading ? '…' : '—';
      return row(p.id, probeName(p.id), au, p.swatch, '.probe-row');
    });

    const cometRows = this.comets.map((c) => {
      const node = this.scene.cometNodes.get(c.id);
      const au = node ? `${fmtFixed(node.posKm.length() / AU_KM, 1)} ${t.units.au}` : '';
      return row(c.id as `comet-${string}`, c.name, au, c.featured ? '#7ce0ff' : '#8bc4e0', '.comet-row');
    });

    const layerRows = LAYER_LIST.map((k) => {
      const m = k === 'mainBelt' ? t.layerMeta.mainBelt : k === 'trojans' ? t.layerMeta.trojans : k === 'kuiper' ? t.layerMeta.kuiper : k === 'habitableZone' ? t.layerMeta.habitableZone : '';
      return layerBtn(k, m);
    });

    this.rail.replaceChildren(
      h('div.solar-head', {}, h('p.title', {}, t.title), h('p.kicker', {}, t.subtitle)),
      h('div.rail-group.first', {}, quickViews),
      group(t.groups.layers, h('div.solar-layers', {}, ...layerRows)),
      group(t.groups.star, row('sun', bodyName('sun'), '', LOOK.sun.swatch)),
      group(t.groups.planet, ...BODIES.filter((b) => b.kind === 'planet').flatMap(withMoons)),
      group(t.groups.dwarf, ...BODIES.filter((b) => b.kind === 'dwarf').flatMap(withMoons)),
      group(t.groups.probe, ...probeRows),
      group(t.groups.comet, ...cometRows),
    );

    for (const b of BODIES) {
      const ms = moonsOf(b.id).length;
      const meta = this.rowBtns.get(b.id)?.[0]?.querySelector('.meta');
      if (meta) meta.textContent = b.phys.moons != null && (b.kind === 'planet' || b.kind === 'dwarf') ? `${b.phys.moons}` : ms ? String(ms) : '';
    }
    this.rail.setAttribute('aria-label', t.title);

    // Phones: scrolling chip strip
    const chipIds: FocusId[] = [
      'system',
      ...BODIES.map((b) => b.id),
      ...PROBES_CATALOG.map((p) => p.id),
      ...this.comets.slice(0, 5).map((c) => c.id as `comet-${string}`),
    ];
    this.chips.replaceChildren(
      ...chipIds.map((id) => {
        const swatch =
          id === 'system' ? '#e0a64b' :
          BY_ID.has(id as BodyId) ? LOOK[id as BodyId].swatch :
          PROBE_BY_ID.has(id as ProbeId) ? PROBE_BY_ID.get(id as ProbeId)!.swatch : '#7ce0ff';
        const label = id === 'system' ? t.overview : this.targetLabel(id as Exclude<FocusId, 'system'>);
        const b = h(
          'button.solar-chip',
          { type: 'button', 'data-body': id, 'aria-pressed': 'false', onclick: () => this.pick(id) },
          h('i', { style: `--c:${swatch}` }),
          label,
        ) as HTMLButtonElement;
        (this.rowBtns.get(id) ?? this.rowBtns.set(id, []).get(id)!).push(b);
        return b;
      }),
    );
    this.chips.setAttribute('aria-label', t.title);

    // Bottom: scale + time
    this.scaleBtns = [
      h('button', { type: 'button', title: t.scaleVisualHint, onclick: () => this.userScale(0) }, t.scaleVisual) as HTMLButtonElement,
      h('button', { type: 'button', title: t.scaleRealHint, onclick: () => this.userScale(1) }, t.scaleReal) as HTMLButtonElement,
    ];
    const lt = trlab();
    const pauseBtn = h('button.solar-pause', { type: 'button', title: t.pause, 'aria-label': t.pause, 'data-rate': '0', onclick: () => this.setRate(this.scene.rateTarget === 0 ? 1 : 0) }, svgIcon(ICONS.pause, 13)) as HTMLButtonElement;
    const rb = (r: { r: number; label: string; hint: string }) => h('button', { type: 'button', 'data-rate': String(r.r), title: r.hint, onclick: () => this.setRate(r.r) }, r.label) as HTMLButtonElement;
    const back = lt.rates.filter((r) => r.r < 0).map(rb);
    const fwd = lt.rates.filter((r) => r.r > 0).map(rb);
    this.rateBtns = [...back, pauseBtn, ...fwd];
    this.tmBtn = h('button.solar-tm-btn', { type: 'button', 'aria-pressed': String(this.tmOpen), title: `${lt.tmTitle} (T)`, 'aria-label': lt.tmTitle, onclick: () => this.toggleTm() }, h('span.ico', { 'aria-hidden': 'true' }, '⏱'), h('span.txt', {}, lt.tmOpen)) as HTMLButtonElement;
    this.bar.replaceChildren(
      h('div.solar-scale', {}, h('span.lbl', {}, t.scaleLabel), h('div.seg.solar-seg', { role: 'group', 'aria-label': t.scaleLabel }, ...this.scaleBtns)),
      h('div.solar-time', {}, h('span.lbl', {}, t.timeLabel), h('div.warp', { role: 'group', 'aria-label': t.timeLabel }, ...this.rateBtns), h('button.tl-live', { type: 'button', title: t.nowHint, onclick: () => this.goNow() }, t.now), this.tmBtn),
      h('div.solar-clock', {}, this.dateEl, this.stateEl),
      this.scaleNote,
      h('p.solar-hint', {}, t.dragHint),
    );
    this.syncScale();
    this.syncRate();
    this.syncSelection();
    this.renderDossier();
    if (this.cmp) this.renderCompare();
    if (this.tmOpen) this.renderTm();
  }

  private userScale(v: 0 | 1) {
    this.setScale(v);
    this.host.onUrlChange('replace');
  }

  private pick(id: FocusId) {
    this.pendingDeepFocus = null;
    this.scene.flyTo(id);
    this.onPicked(id);
  }

  private syncScale() {
    const t = trsol();
    this.scaleBtns.forEach((b, i) => b.setAttribute('aria-pressed', String(i === this.scene.scaleTarget)));
    this.scaleNote.textContent = this.scene.scaleTarget === 1 ? t.scaleNoteReal : t.scaleNoteVisual;
  }

  private syncRate() {
    const r = this.scene.rateTarget;
    this.rateBtns.forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.rate) === r)));
    this.tick();
  }

  private lastDossier: FocusId | null = null;
  private syncSelection() {
    const sel = this.focusId;
    for (const [id, bs] of this.rowBtns) for (const b of bs) b.setAttribute('aria-pressed', String(id === sel));
    const chip = this.rowBtns.get(sel)?.find((b) => b.classList.contains('solar-chip'));
    chip?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
    if (this.lastDossier !== sel) this.renderDossier();
  }

  private feedBanner(meta: FeedMeta, extraErr?: string | null): HTMLElement {
    const t = trsol();
    if (meta.loading && !meta.ok) return h('p.solar-fstatus.loading', {}, t.feedLoading);
    if (meta.ok && meta.stale) {
      const at = meta.fetchedAt ? fmtDateTime(meta.fetchedAt, true) : t.unknown;
      return h('p.solar-fstatus.stale', {}, t.feedStale(at, extraErr ?? meta.error ?? 'offline'));
    }
    if (meta.ok) {
      const at = meta.fetchedAt ? fmtDateTime(meta.fetchedAt, true) : '';
      return h('p.solar-fstatus.live', {}, extraErr ? `${t.feedLive(at)} · ${extraErr}` : t.feedLive(at));
    }
    return h('p.solar-fstatus.err', {}, t.feedUnavailable(extraErr ?? meta.error ?? 'network'));
  }

  private syncSdoUi() {
    const t = trsol();
    const st = this.sdoStatus;
    for (const [ch, btn] of this.sdoBtns) btn.setAttribute('aria-pressed', String(ch === st.channel));
    if (st.channel === 'photo') {
      this.sdoPreview.hidden = true;
      setText(this.sdoBox, t.sdoNote);
      this.sdoBox.className = 'solar-sdo-status';
      return;
    }
    if (st.previewUrl && st.ok) {
      if (this.sdoPreview.src !== new URL(st.previewUrl, location.href).href) this.sdoPreview.src = st.previewUrl;
      this.sdoPreview.hidden = false;
    } else {
      this.sdoPreview.hidden = true;
    }
    if (st.loading) {
      setText(this.sdoBox, t.sdoLoading);
      this.sdoBox.className = 'solar-sdo-status loading';
    } else if (st.ok && st.stale) {
      setText(this.sdoBox, t.sdoStale(st.fetchedAt ? fmtDateTime(st.fetchedAt, true) : t.unknown, st.error ?? 'SDO'));
      this.sdoBox.className = 'solar-sdo-status stale';
    } else if (st.ok) {
      setText(this.sdoBox, `NASA SDO · ${t.sdoChannels[st.channel]} · ${st.fetchedAt ? fmtDateTime(st.fetchedAt, true) : ''}`);
      this.sdoBox.className = 'solar-sdo-status live';
    } else {
      setText(this.sdoBox, t.sdoUnavailable(st.error ?? 'NASA SDO'));
      this.sdoBox.className = 'solar-sdo-status err';
    }
  }

  // ------------------------------------------------------------ dossier ----
  private renderDossier() {
    const id = this.scene.selected;
    this.lastDossier = this.focusId;
    document.body.classList.toggle('solar-dossier-open', !!id || !!this.cmp);
    if (this.cmp) {
      this.dossier.hidden = true;
      return;
    }
    if (!id) {
      this.dossier.hidden = true;
      return;
    }
    if (PROBE_BY_ID.has(id as ProbeId)) return this.renderProbeDossier(id as ProbeId);
    if (typeof id === 'string' && id.startsWith('comet-')) return this.renderCometDossier(id as `comet-${string}`);
    this.renderBodyDossier(id as BodyId);
  }

  private renderProbeDossier(id: ProbeId) {
    const t = trsol();
    const lang = getLang();
    const spec = PROBE_BY_ID.get(id)!;
    const node = this.scene.probeNodes.get(id)!;

    const liveDl = h('dl.dl.num');
    liveDl.append(
      h('dt', {}, t.distSun), h('dd', {}, this.live.sun),
      h('dt', {}, t.distEarth), h('dd', {}, this.live.earth),
      h('dt', {}, t.lightTime), h('dd', {}, this.live.light),
      h('dt', {}, t.lightTimeSun), h('dd', {}, this.live.lightSun),
      h('dt', {}, t.helioSpeed), h('dd', {}, this.live.speed),
      h('dt', {}, t.earthSpeed), h('dd', {}, this.live.relSpeed),
    );

    const misDl = h('dl.dl');
    const addM = (k: string, v: string) => misDl.append(h('dt', {}, k), h('dd', {}, v));
    addM(t.agency, lang === 'az' ? spec.agency.az : spec.agency.en);
    addM(t.launched, spec.launchDate);
    addM(t.target, lang === 'az' ? spec.target.az : spec.target.en);
    addM(t.phase, lang === 'az' ? spec.phase.az : spec.phase.en);
    addM(t.power, lang === 'az' ? spec.power.az : spec.power.en);
    if (spec.heliopauseNote) addM(t.heliopauseCross, lang === 'az' ? spec.heliopauseNote.az : spec.heliopauseNote.en);

    const src = (k: string, v: string) => h('p.solar-src', {}, h('b', {}, `${k}: `), v);
    const actions: HTMLElement[] = [
      h('button.btn', { type: 'button', onclick: () => this.copyLink() }, svgIcon(ICONS.link, 13), t.share),
    ];
    if (spec.interstellar || id === 'newhorizons') {
      actions.unshift(
        h('button.btn', { type: 'button', onclick: () => { this.pendingDeepFocus = null; this.scene.viewHeliosphere(); this.layerBtns.get('heliosphere')?.setAttribute('aria-pressed', 'true'); this.onPicked('system'); } }, t.viewHelio),
      );
    }

    this.dossier.replaceChildren(
      h(
        'div.solar-dhead',
        {},
        h('span.sw', { style: `--c:${spec.swatch}` }),
        h('p.kicker', {}, t.kind.probe),
        h('button.iconbtn.solar-close', { type: 'button', 'aria-label': t.close, title: t.close, onclick: () => this.pick('system') }, svgIcon(ICONS.close, 14)),
      ),
      h(
        'div.body',
        {},
        h('p.title', {}, probeName(id)),
        h('p.solar-summary', {}, lang === 'az' ? spec.summary.az : spec.summary.en),
        h('section', {}, h('h2', {}, t.liveNow), this.feedBanner(this.probesMeta, node.live?.error), this.probeCovNote, liveDl),
        h('section', {}, h('h2', {}, t.mission), misDl),
        h(
          'section.solar-sources',
          {},
          src(t.ephemSource, t.probeEphemSrc(spec.horizonsId)),
          src(t.modelSource, lang === 'az' ? spec.modelCredit.az : spec.modelCredit.en),
          h('div.actions', {}, ...actions),
        ),
      ),
    );
    this.dossier.setAttribute('aria-label', probeName(id));
    this.dossier.hidden = false;
    this.tick();
  }

  private renderCometDossier(id: `comet-${string}`) {
    const t = trsol();
    const cv = this.scene.cometNodes.get(id);
    const rec = cv?.rec ?? this.comets.find((c) => c.id === id);
    if (!rec) {
      this.dossier.hidden = true;
      return;
    }

    const liveDl = h('dl.dl.num');
    liveDl.append(
      h('dt', {}, t.distSun), h('dd', {}, this.live.sun),
      h('dt', {}, t.distEarth), h('dd', {}, this.live.earth),
      h('dt', {}, t.lightTime), h('dd', {}, this.live.light),
      h('dt', {}, t.helioSpeed), h('dd', {}, this.live.speed),
      h('dt', {}, t.cometTail), h('dd', {}, this.live.tail),
    );

    const orbDl = h('dl.dl.num');
    const addO = (k: string, v: string) => orbDl.append(h('dt', {}, k), h('dd', {}, v));
    addO(t.perihelion, `${fmtFixed(rec.qAu, 3)} ${t.units.au}`);
    const Q = rec.e < 1 && rec.aAu ? rec.aAu * (1 + rec.e) : null;
    addO(t.aphelion, Q != null ? `${fmtFixed(Q, 2)} ${t.units.au}` : rec.e >= 1 ? t.cometHyperbolic : t.unknown);
    addO(t.ecc, fmtFixed(rec.e, 4));
    addO(t.incl, `${fmtFixed(rec.iDeg, 2)}°`);
    addO(t.period, rec.periodD != null ? (rec.periodD >= 730 ? `${fmtFixed(rec.periodD / 365.25, 2)} ${t.units.yr}` : `${fmtFixed(rec.periodD, 1)} ${t.units.d}`) : t.unknown);
    addO(t.periDate, jdToDateStr(rec.tpJd));
    if (rec.m1 != null) addO(t.cometMag, fmtFixed(rec.m1, 1));

    const src = (k: string, v: string) => h('p.solar-src', {}, h('b', {}, `${k}: `), v);
    const clsLabel = t.cometClasses[rec.orbitClass] ?? t.kind.comet;

    this.dossier.replaceChildren(
      h(
        'div.solar-dhead',
        {},
        h('span.sw', { style: `--c:${rec.featured ? '#7ce0ff' : '#8bc4e0'}` }),
        h('p.kicker', {}, clsLabel),
        h('button.iconbtn.solar-close', { type: 'button', 'aria-label': t.close, title: t.close, onclick: () => this.pick('system') }, svgIcon(ICONS.close, 14)),
      ),
      h(
        'div.body',
        {},
        h('p.title', {}, rec.name),
        h('section', {}, h('h2', {}, t.liveNow), this.feedBanner(this.cometsMeta), liveDl),
        h('section', {}, h('h2', {}, t.orbit), orbDl),
        h(
          'section.solar-sources',
          {},
          src(t.ephemSource, rec.source),
          h('div.actions', {}, h('button.btn', { type: 'button', onclick: () => this.copyLink() }, svgIcon(ICONS.link, 13), t.share)),
        ),
      ),
    );
    this.dossier.setAttribute('aria-label', rec.name);
    this.dossier.hidden = false;
    this.tick();
  }

  private renderBodyDossier(id: BodyId) {
    const t = trsol();
    const b = BY_ID.get(id)!;
    const p = b.phys;
    const parentName = b.parent ? bodyName(b.parent) : null;
    const dash = t.unknown;
    const fmtH = (hh: number | null) => {
      if (hh == null) return dash;
      const a = Math.abs(hh);
      const v = a >= 48 ? `${fmtFixed(a / 24, a / 24 >= 100 ? 1 : 2)} ${t.units.d}` : `${fmtFixed(a, a >= 10 ? 2 : 3)} ${t.units.h}`;
      return hh < 0 ? `${v} (${t.retro})` : v;
    };
    const fmtP = (d: number | null) => (d == null ? dash : d >= 730 ? `${fmtFixed(d / 365.25, 2)} ${t.units.yr}` : `${fmtFixed(d, d >= 100 ? 1 : 3)} ${t.units.d}`);
    const dl = h('dl.dl.num');
    const add = (k: string, v: string | HTMLElement) => dl.append(h('dt', {}, k), h('dd', {}, v));
    add(t.radius, `${nf0.format(p.radiusKm)} ${t.units.km}`);
    if (p.axesKm) add(t.axes, `${p.axesKm.map((x) => nf0.format(x)).join(' × ')} ${t.units.km}`);
    add(t.mass, p.massKg != null ? `${sci(p.massKg)} ${t.units.kg}` : dash);
    add(t.density, p.density != null ? `${fmtFixed(p.density, 2)} ${t.units.gcm3}` : dash);
    add(t.gravity, p.gravity != null ? `${fmtFixed(p.gravity, 2)} ${t.units.ms2}` : dash);
    add(t.escape, p.escapeKmS != null ? `${fmtFixed(p.escapeKmS, 2)} ${t.units.kms}` : dash);
    if (p.meanTempC != null) add(t.temp, `${nf0.format(p.meanTempC)} °C`);
    if (p.albedo != null && p.albedo !== undefined) add(t.albedo, fmtFixed(p.albedo, 2));
    if (p.moons != null) add(t.moons, nf0.format(p.moons));

    const dl2 = h('dl.dl.num');
    const add2 = (k: string, v: string) => dl2.append(h('dt', {}, k), h('dd', {}, v));
    add2(t.rotation, fmtH(p.rotationH));
    add2(t.tilt, p.axialTiltDeg != null ? `${fmtFixed(p.axialTiltDeg, 2)}°` : dash);
    if (id !== 'sun') {
      add2(t.period, fmtP(p.orbitalPeriodD));
      add2(t.semiMajor, p.semiMajorKm != null ? (b.kind === 'moon' ? `${nf0.format(p.semiMajorKm)} ${t.units.km}` : `${fmtFixed(p.semiMajorKm / AU_KM, 3)} ${t.units.au}`) : dash);
      add2(t.ecc, p.eccentricity != null ? fmtFixed(p.eccentricity, 4) : dash);
      add2(b.kind === 'moon' ? t.inclMoon : t.incl, p.inclinationDeg != null ? `${fmtFixed(p.inclinationDeg, 2)}°` : dash);
    }
    add2(t.discovered, p.discovered == null ? t.ancient : String(p.discovered));

    const liveDl = h('dl.dl.num');
    if (id !== 'sun') liveDl.append(h('dt', {}, t.distSun), h('dd', {}, this.live.sun));
    if (id !== 'sun') liveDl.append(h('dt', {}, trlab().lightFromSun), h('dd', {}, this.live.lightSun));
    if (b.parent) liveDl.append(h('dt', {}, t.distParent(fromName(parentName!))), h('dd', {}, this.live.parent));
    if (id !== 'earth') {
      if (b.parent !== 'earth') liveDl.append(h('dt', {}, t.distEarth), h('dd', {}, this.live.earth));
      liveDl.append(h('dt', {}, t.lightTime), h('dd', {}, this.live.light));
    }

    // Live NASA SDO section specifically on the Sun dossier
    let sdoSection: HTMLElement | null = null;
    if (id === 'sun') {
      this.sdoBtns.clear();
      const pills = SDO_CHANNEL_LIST.map((ch) => {
        const btn = h(
          'button.solar-sdo-btn',
          { type: 'button', 'data-sdo': ch, 'aria-pressed': String(this.scene.sunSdoChannel === ch), onclick: () => this.scene.setSunSdoChannel(ch) },
          ch === 'photo' ? t.sdoChannels.photo : ch,
        ) as HTMLButtonElement;
        btn.title = t.sdoChannels[ch];
        this.sdoBtns.set(ch, btn);
        return btn;
      });
      sdoSection = h('section.solar-sdo', {}, h('h2', {}, t.sdoHeading), h('div.solar-sdo-pills', {}, ...pills), this.sdoPreview, this.sdoBox);
      this.syncSdoUi();
    }

    const tex = TEX[id];
    const src = (k: string, v: string) => h('p.solar-src', {}, h('b', {}, `${k}: `), v);
    this.dossier.replaceChildren(
      h(
        'div.solar-dhead',
        {},
        h('span.sw', { style: `--c:${LOOK[id].swatch}` }),
        h('p.kicker', {}, b.kind === 'moon' ? t.moonOf(parentName!) : t.kind[b.kind]),
        h('button.iconbtn.solar-close', { type: 'button', 'aria-label': t.close, title: t.close, onclick: () => this.pick('system') }, svgIcon(ICONS.close, 14)),
      ),
      h(
        'div.body',
        {},
        h('p.title', {}, bodyName(id)),
        this.labActions(id),
        h('section', {}, h('h2', {}, t.liveNow), liveDl),
        sdoSection,
        this.labSection(id),
        this.weightSection(id),
        this.atmoSection(id),
        this.interiorSection(id),
        h('section', {}, h('h2', {}, t.physical), dl),
        h('section', {}, h('h2', {}, t.orbit), dl2),
        this.missionsSection(id),
        h(
          'section.solar-sources',
          {},
          src(t.ephemSource, id === 'sun' ? t.ephemAE : b.ephem === 'kepler' ? t.ephemKepler(b.orbit!.source) : t.ephemAE),
          src(t.rotationSource, b.rotation ? (b.rotation.poleUnknown ? `${t.poleUnknown} · ${b.rotation.source}` : b.rotation.source) : t.rotationAE),
          src(t.factsSource, b.factsSource),
          src(t.textureSource, tex.concept ? `${t.textureConcept} · ${tex.credit}` : tex.credit),
          h('div.actions', {}, h('button.btn', { type: 'button', onclick: () => this.copyLink() }, svgIcon(ICONS.link, 13), t.share)),
        ),
      ),
    );
    this.dossier.setAttribute('aria-label', bodyName(id));
    this.dossier.hidden = false;
    this.tick();
  }

  private copyLink() {
    const t = trsol();
    void navigator.clipboard?.writeText(location.href).then(
      () => this.host.toast(t.copied, location.href),
      (e: Error) => this.host.toast(t.share, `${location.href} (${e.message})`),
    );
  }

  /** Studio-hosted control helpers (safe to call from StudioController). */
  setLayer(key: SolarLayerKey, on: boolean) {
    this.scene.setLayer(key, on);
    this.layerBtns.get(key)?.setAttribute('aria-pressed', String(on));
  }

  setRateImmediate(r: number, smooth = true) {
    this.liveTime = false;
    this.scene.setRate(r, smooth);
    this.syncRate();
  }

  setTimeMs(ms: number) {
    this.liveTime = false;
    this.scene.setTime(ms);
    this.syncRate();
  }

  setAxialAxis(id: BodyId | null) {
    this.scene.setAxialAxis(id);
  }

  setSunSdo(ch: SdoChannelId) {
    this.scene.setSunSdoChannel(ch);
  }

  setTmOpen(open: boolean) {
    if (this.tmOpen !== open) this.toggleTm(false);
  }

  focusPreset(preset: SolarCameraPreset) {
    this.pendingDeepFocus = null;
    this.scene.focusPreset(preset);
    this.syncSelection();
  }

  flyToWithZoom(id: FocusId, zoomK = 1, el?: number) {
    this.pendingDeepFocus = null;
    this.scene.flyToWithZoom(id, zoomK, el);
    this.syncSelection();
  }

  setPickInterceptor(fn: ((id: SolarPickId | null, x: number, y: number) => boolean) | null, includeBelts = false) {
    this.scene.pickInterceptor = fn;
    this.scene.pickIncludeBelts = includeBelts;
    this.scene.canvas.classList.toggle('quiz-aim', !!fn);
  }

  setQuizBlind(blind: boolean) {
    this.scene.setQuizBlind(blind);
  }

  setQuizFeedback(fb: { target: SolarPickId | null; guess?: SolarPickId | null; color?: string; targetLabel?: string; guessLabel?: string } | null) {
    this.scene.setQuizFeedback(fb);
  }

  getScreenPoint(id: SolarPickId) {
    return this.scene.getScreenPoint(id);
  }

  private layoutInsets() {
    if (getComputedStyle(this.host.ui).opacity === '0') {
      this.scene.blockers = [];
      this.scene.insets = { top: 0, bottom: 0, left: 0, right: 0 };
      return;
    }
    const top = document.querySelector('.topbar');
    const studioCards = this.host.hosted
      ? [...document.querySelectorAll('.studio-stage, .quiz-prompt, .quiz-feedback, .quiz-summary')]
      : [];
    const shown = (e: Element) => !(e as HTMLElement).hidden && (e as HTMLElement).offsetParent !== null;
    const rects = [this.rail, this.chips, this.dossier, this.cmpPanel, this.tmPanel, this.bar, ...studioCards, ...(top ? [...top.children] : [])]
      .filter(shown)
      .map((e) => e.getBoundingClientRect());
    this.scene.blockers = rects;
    const W = innerWidth;
    const H = innerHeight;
    const r = (e: Element | null) => (e && shown(e) ? e.getBoundingClientRect() : null);
    const topB = top ? Math.max(0, ...[...top.children].filter(shown).map((c) => c.getBoundingClientRect().bottom)) : 0;
    const bar = r(this.bar);
    const chips = r(this.chips);
    const dos = r(this.dossier) ?? r(this.cmpPanel);
    const rail = r(this.rail);
    const phone = W <= 820;

    let left = !phone && rail ? rail.right : 0;
    let right = !phone && dos ? W - dos.left : 0;
    let topIn = topB;
    let bottomEdge = Math.min(bar?.top ?? H, chips?.top ?? H, phone && dos ? dos.top : H);

    if (this.host.hosted) {
      const stStage = r(document.querySelector('.studio-stage'));
      const qPrompt = r(document.querySelector('.quiz-prompt'));
      const qFb = r(document.querySelector('.quiz-feedback'));
      const tm = r(this.tmPanel);
      if (phone) {
        if (stStage) bottomEdge = Math.min(bottomEdge, stStage.top);
        if (qPrompt) bottomEdge = Math.min(bottomEdge, qPrompt.top);
        if (qFb) bottomEdge = Math.min(bottomEdge, qFb.top);
      } else {
        if (stStage) left = Math.max(left, stStage.right);
        if (tm && tm.left > W * 0.4) right = Math.max(right, W - tm.left);
        if (qPrompt && qPrompt.bottom < H * 0.45) topIn = Math.max(topIn, qPrompt.bottom);
        if (qFb && qFb.top > H * 0.5) bottomEdge = Math.min(bottomEdge, qFb.top);
      }
    }

    this.scene.insets = {
      top: topIn,
      bottom: Math.max(0, H - bottomEdge),
      left,
      right,
    };
  }

  private tmpA = new Vector3();
  private tmpB = new Vector3();
  private tmpEarthVel = new Vector3();

  private fmtLightTime(km: number, showBothMin = false): string {
    const t = trsol();
    const sec = km / C_KMS;
    if (sec >= 3600) {
      const hrs = `${nf2.format(sec / 3600)} ${t.units.h}`;
      return showBothMin ? `${hrs} (${nf0.format(sec / 60)} ${t.units.min})` : hrs;
    }
    if (sec >= 60) return `${nf1.format(sec / 60)} ${t.units.min}`;
    return `${nf2.format(sec)} ${t.units.s}`;
  }

  private fmtDist(km: number): string {
    const t = trsol();
    const s = km > 0.05 * AU_KM
      ? `${fmtFixed(km / AU_KM, km / AU_KM >= 100 ? 2 : 3)} ${t.units.au} · ${km >= 1e9 ? `${nf2.format(km / 1e9)} ${getLang() === 'az' ? 'mlrd' : 'B'}` : `${nf1.format(km / 1e6)} ${getLang() === 'az' ? 'mln' : 'M'}`} ${t.units.km}`
      : `${nf0.format(km)} ${t.units.km}`;
    return s;
  }

  private tick() {
    const t = trsol();
    this.layoutInsets();
    if (this.liveTime && this.scene.rate === 1 && Math.abs(this.scene.simMs - Date.now()) > 2000) this.scene.simMs = Date.now();
    setText(this.dateEl, fmtDateTime(this.scene.simMs, true));
    const live = this.liveTime && this.scene.rate === 1;
    setText(this.stateEl, live ? t.live : t.simulated);
    this.stateEl.classList.toggle('on', live);

    const id = this.scene.selected;
    if (!id) return;

    if (PROBE_BY_ID.has(id as ProbeId)) {
      const p = this.scene.probeNodes.get(id as ProbeId)!;
      if (p.live?.coverage && !p.inCoverage) {
        setText(this.probeCovNote, t.probeOutOfCoverage(fmtDateTime(p.live.coverage[0], false), fmtDateTime(p.live.coverage[1], false)));
        this.probeCovNote.className = 'solar-fstatus stale';
        this.probeCovNote.hidden = false;
      } else if (p.inCoverage && !p.inLiveTrack) {
        setText(this.probeCovNote, t.probeCruiseTrack);
        this.probeCovNote.className = 'solar-fstatus live';
        this.probeCovNote.hidden = false;
      } else {
        this.probeCovNote.hidden = true;
      }
      if (!p.inCoverage) {
        setText(this.live.sun, t.unknown);
        setText(this.live.earth, t.unknown);
        setText(this.live.light, t.unknown);
        setText(this.live.lightSun, t.unknown);
        setText(this.live.speed, t.unknown);
        setText(this.live.relSpeed, t.unknown);
        return;
      }
      const sunKm = p.posKm.length();
      const earthPos = this.scene.trueHelio('earth', this.tmpB);
      const earthKm = this.tmpA.copy(p.posKm).sub(earthPos).length();
      const spd = p.velKmS.length();
      this.scene.earthVelKmS(this.tmpEarthVel);
      const relSpd = this.tmpA.copy(p.velKmS).sub(this.tmpEarthVel).length();

      setText(this.live.sun, this.fmtDist(sunKm));
      setText(this.live.earth, this.fmtDist(earthKm));
      setText(this.live.light, this.fmtLightTime(earthKm, true));
      setText(this.live.lightSun, this.fmtLightTime(sunKm, true));
      setText(this.live.speed, `${fmtFixed(spd, 2)} ${t.units.kms} · ${nf0.format(spd * 3600)} ${t.units.kmh}`);
      setText(this.live.relSpeed, `${fmtFixed(relSpd, 2)} ${t.units.kms}`);
      return;
    }

    if (typeof id === 'string' && id.startsWith('comet-')) {
      const cv = this.scene.cometNodes.get(id);
      if (!cv) return;
      const sunKm = cv.posKm.length();
      const earthKm = this.tmpA.copy(cv.posKm).sub(this.scene.trueHelio('earth', this.tmpB)).length();
      setText(this.live.sun, this.fmtDist(sunKm));
      setText(this.live.earth, this.fmtDist(earthKm));
      setText(this.live.light, this.fmtLightTime(earthKm, true));
      setText(this.live.speed, `${fmtFixed(cv.velKmS.length(), 2)} ${t.units.kms}`);
      setText(this.live.tail, cv.activity > 0.08 ? t.cometTailActive : t.cometTailFaint);
      return;
    }

    const bid = id as BodyId;
    if (bid !== 'sun') {
      const hk = this.scene.helioKm(bid);
      setText(this.live.sun, this.fmtDist(hk));
      setText(this.live.lightSun, this.fmtLightTime(hk, false));
    }
    const b = BY_ID.get(bid)!;
    if (b.parent) setText(this.live.parent, `${nf0.format(this.scene.nodes.get(bid)!.relKm.length())} ${t.units.km}`);
    if (bid !== 'earth') {
      const d = this.scene.trueHelio(bid, this.tmpA).sub(this.scene.trueHelio('earth', this.tmpB)).length();
      setText(this.live.earth, this.fmtDist(d));
      setText(this.live.light, this.fmtLightTime(d, false));
    }
  }

  // -------------------------------------------------------- science lab ----
  private loadWeight(): number {
    const v = Number(localStorage.getItem(WEIGHT_KEY));
    return v >= 1 && v <= 500 ? v : 70;
  }

  /** Weight a scale would show on `id` for someone weighing `kg` on Earth (NSSDC surface-gravity ratio). */
  weightOn(id: BodyId, kg = this.weightKg): number | null {
    const g = BY_ID.get(id)!.phys.gravity;
    const ge = BY_ID.get('earth')!.phys.gravity!;
    return g == null ? null : (kg * g) / ge;
  }

  private labActions(id: BodyId): HTMLElement {
    const lt = trlab();
    const hasInt = !!LAB[id].interior;
    const partner: BodyId = id === 'earth' ? 'jupiter' : 'earth';
    const cutBtn = h('button.btn.solar-cut-btn', { type: 'button', 'aria-pressed': String(this.scene.cut?.id === id), disabled: !hasInt, title: hasInt ? lt.cutHint : lt.noInterior, onclick: () => this.setCut(this.scene.cut?.id === id ? null : id) }, this.scene.cut?.id === id ? lt.cutClose : lt.cutOpen);
    const cmpBtn = h('button.btn.solar-cmp-btn', { type: 'button', onclick: () => this.openCompare(id, partner) }, lt.compareWith(bodyName(partner)));
    return h('div.solar-lab-actions', {}, cutBtn, cmpBtn);
  }

  private labSection(id: BodyId): HTMLElement {
    const t = trsol();
    const lt = trlab();
    const lab = LAB[id];
    const p = BY_ID.get(id)!.phys;
    const dl = h('dl.dl.num');
    const add = (k: string, v: string | HTMLElement) => dl.append(h('dt', {}, k), h('dd', {}, v));
    if (lab.temp) {
      const { min, max } = lab.temp;
      const v = min != null && max != null ? (min === max ? `≈ ${fmtC(min)}` : `${fmtC(min)} … ${fmtC(max)}`) : max != null ? `≈ ${fmtC(max)}` : fmtC(min!);
      add(lt.tempRange, h('span', {}, v, h('small.solar-note-inline', {}, getLang() === 'az' ? lab.temp.note.az : lab.temp.note.en)));
    }
    if (p.meanTempC != null) add(`${lt.tempMean}`, fmtC(p.meanTempC));
    const sd = solarDayH(id);
    if (sd != null) add(lt.solarDay, this.fmtHours(sd));
    if (p.rotationH != null) add(lt.siderealDay, `${this.fmtHours(Math.abs(p.rotationH))}${p.rotationH < 0 ? ` (${t.retro})` : ''}`);
    if (p.orbitalPeriodD != null && BY_ID.get(id)!.kind !== 'moon') add(lt.yearLen, p.orbitalPeriodD >= 730 ? `${fmtFixed(p.orbitalPeriodD / 365.25, 2)} ${t.units.yr} · ${nf0.format(p.orbitalPeriodD)} ${t.units.d}` : `${fmtFixed(p.orbitalPeriodD, 1)} ${t.units.d}`);
    if (p.axialTiltDeg != null) add(t.tilt, `${fmtFixed(p.axialTiltDeg, 2)}°`);
    const ms = meanSunKm(id);
    if (ms != null) add(`${lt.lightFromSun} (${getLang() === 'az' ? 'orta' : 'mean'})`, `${fmtFixed(ms / C_KMS / 60, 1)} ${t.units.min}`);
    add(lt.discovery, lab.discovery ? lt.discoveredBy(getLang() === 'az' ? lab.discovery.by.az : lab.discovery.by.en, String(lab.discovery.year)) : lt.ancient);
    return h('section.solar-lab', {}, h('h2', {}, lt.lab), dl);
  }

  private fmtHours(hh: number): string {
    const t = trsol();
    if (hh >= 48) return `${fmtFixed(hh / 24, hh / 24 >= 100 ? 1 : 2)} ${t.units.d} · ${nf1.format(hh)} ${t.units.h}`;
    return `${fmtFixed(hh, 3)} ${t.units.h}`;
  }

  private weightSection(id: BodyId): HTMLElement | null {
    if (BY_ID.get(id)!.phys.gravity == null) return null;
    const lt = trlab();
    const t = trsol();
    const out = h('output.solar-weight-out.num', { 'aria-live': 'polite' });
    const ratio = h('span.solar-weight-ratio.num');
    const err = h('p.solar-fstatus.err', { hidden: true }, lt.weightBad);
    const show = () => {
      const w = this.weightOn(id)!;
      out.textContent = `${fmtFixed(w, w >= 100 ? 0 : 1)} ${t.units.kg}`;
      ratio.textContent = `× ${fmtFixed(w / this.weightKg, 3)}`;
    };
    const input = h('input.solar-weight-in.num', {
      type: 'text',
      inputmode: 'decimal',
      value: fmtFixed(this.weightKg, this.weightKg % 1 ? 1 : 0),
      'aria-label': lt.weightPrompt,
      oninput: (e: Event) => {
        const v = Number((e.target as HTMLInputElement).value.replace(',', '.').replace(/\s/g, ''));
        const ok = Number.isFinite(v) && v >= 1 && v <= 500;
        err.hidden = ok;
        if (!ok) return;
        this.weightKg = v;
        localStorage.setItem(WEIGHT_KEY, String(v));
        show();
      },
    }) as HTMLInputElement;
    show();
    return h(
      'section.solar-weight',
      {},
      h('h2', {}, lt.weight),
      h('label.solar-weight-row', {}, h('span', {}, lt.weightPrompt), input),
      h('div.solar-weight-res', {}, h('span', {}, lt.weightOn(bodyName(id))), out, ratio),
      err,
      h('p.solar-note', {}, lt.weightNote),
    );
  }

  private atmoSection(id: BodyId): HTMLElement {
    const lt = trlab();
    const lab = LAB[id];
    const az = getLang() === 'az';
    const kids: (HTMLElement | null)[] = [h('h2', {}, lt.atmosphere)];
    if (lab.atmosphere) {
      const main = lab.atmosphere.filter((g) => gasPct(g) >= 0.5);
      const rest = Math.max(0, 100 - main.reduce((a, g) => a + gasPct(g), 0));
      const palette = ['#7cc4ff', '#f3c766', '#e58a5c', '#9de0a8', '#c59cf0', '#f08fb0'];
      kids.push(
        h(
          'div.solar-atmo-bar',
          { role: 'img', 'aria-label': main.map((g) => `${g.f} ${fmtGas(g)}`).join(', ') },
          ...main.map((g, i) => h('span', { style: `--w:${gasPct(g)};--c:${palette[i % palette.length]}`, title: `${az ? g.name.az : g.name.en} ${fmtGas(g)}` })),
          rest > 0.05 ? h('span.rest', { style: `--w:${rest}` }) : null,
        ),
      );
      const dl = h('dl.dl.num.solar-atmo-list');
      lab.atmosphere.forEach((g, i) => {
        const sw = gasPct(g) >= 0.5 ? h('i', { style: `--c:${palette[main.indexOf(g) % palette.length]}` }) : h('i.trace');
        dl.append(h('dt', {}, sw, h('b', {}, g.f), ` ${az ? g.name.az : g.name.en}`), h('dd', {}, gasPct(g) < PCT_TRACE && g.ppm == null ? lt.trace : fmtGas(g)));
        void i;
      });
      kids.push(dl);
    } else {
      kids.push(h('p.solar-note', {}, lt.noAtmo));
    }
    if (lab.atmoNote) kids.push(h('p.solar-note', {}, az ? lab.atmoNote.az : lab.atmoNote.en));
    const pdl = h('dl.dl.num');
    pdl.append(h('dt', {}, lt.pressure), h('dd', {}, lab.pressureBar != null ? fmtBar(lab.pressureBar) : lt.pressureGiant));
    if (lab.pressureBar != null || BY_ID.get(id)!.kind === 'planet') kids.push(pdl);
    return h('section.solar-atmo', {}, ...kids);
  }

  private interiorSection(id: BodyId): HTMLElement | null {
    const lab = LAB[id];
    if (!lab.interior) return null;
    const lt = trlab();
    const az = getLang() === 'az';
    const R = BY_ID.get(id)!.phys.radiusKm;
    const layers = lab.interior.layers;
    const on = this.scene.cut?.id === id;
    const list = h('ol.solar-layers-list');
    layers.forEach((l: InteriorLayer, i) => {
      const inner = i + 1 < layers.length ? layers[i + 1].outerKm : 0;
      const li = h(
        'li',
        { 'data-layer': l.id, style: `--c:${l.color}`, onpointerenter: () => this.scene.highlightLayer(i), onpointerleave: () => this.scene.highlightLayer(-1) },
        h('i'),
        h('div', {}, h('b', {}, az ? l.name.az : l.name.en), h('span.num', {}, `${lt.layerRange(nf0.format(l.outerKm), nf0.format(inner))} · ${lt.depth} ${nf0.format(R - l.outerKm)} km · ${fmtFixed((100 * (l.outerKm - inner)) / R, 1)}% R`), h('span', {}, `${az ? l.state.az : l.state.en} — ${az ? l.composition.az : l.composition.en}`)),
      );
      list.append(li);
    });
    return h(
      'section.solar-interior',
      {},
      h('h2', {}, lt.interior),
      h('button.btn.solar-cut-btn', { type: 'button', 'aria-pressed': String(on), onclick: () => this.setCut(on ? null : id) }, on ? lt.cutClose : lt.cutOpen),
      on ? h('p.solar-note', {}, lt.cutHint) : null,
      list,
      h('p.solar-src', {}, h('b', {}, '≈ model: '), lab.interior.source),
    );
  }

  private missionsSection(id: BodyId): HTMLElement {
    const lt = trlab();
    const ms = LAB[id].missions;
    if (!ms.length) return h('section.solar-missions', {}, h('h2', {}, lt.missions), h('p.solar-note', {}, lt.noMissions));
    return h(
      'section.solar-missions',
      {},
      h('h2', {}, lt.missions),
      h(
        'ul.solar-mission-list',
        {},
        ...ms.map((m) => h('li', { 'data-type': m.type }, h('span.num.yr', {}, String(m.year)), h('b', {}, m.name), h('span.ag', {}, m.agency), h('span.ty', {}, m.type === 'enroute' || m.type === 'planned' ? `${lt.missionTypes[m.type]} · ${lt.planned} ${m.year}` : lt.missionTypes[m.type]))),
      ),
      h('p.solar-src', {}, h('b', {}, 'Sources: '), LAB[id].src),
    );
  }

  /** Open / close the cutaway of `id` (null closes). The camera keeps its framing. */
  setCut(id: BodyId | null, pushUrl = true) {
    if (id && !LAB[id].interior) throw new Error(`solar: no interior model for ${id}`);
    if ((this.scene.cut?.id ?? null) === id) return;
    this.scene.setCutaway(id);
    if (id && this.scene.selected !== id) this.focus(id);
    if (this.lastDossier && BY_ID.has(this.lastDossier as BodyId)) this.renderDossier();
    if (pushUrl) this.host.onUrlChange('replace');
  }

  // --------------------------------------------------------- comparison ----
  openCompare(a: BodyId, b: BodyId, cut = false) {
    if (a === b) b = a === 'earth' ? 'moon' : 'earth';
    this.cmp = { a, b, cut };
    this.scene.openCompare(a, b, cut);
    document.body.classList.add('solar-comparing');
    this.renderCompare();
    this.host.onUrlChange('replace');
  }

  closeCompare(pushUrl = true) {
    if (!this.cmp) return;
    this.cmp = null;
    this.scene.closeCompare();
    this.cmpPanel.hidden = true;
    document.body.classList.remove('solar-comparing');
    this.renderDossier();
    if (pushUrl) this.host.onUrlChange('replace');
  }

  private renderCompare() {
    if (!this.cmp) return;
    const { a, b, cut } = this.cmp;
    const lt = trlab();
    const t = trsol();
    const az = getLang() === 'az';
    const A = BY_ID.get(a)!;
    const B = BY_ID.get(b)!;
    const opts = (sel: BodyId) => BODIES.map((x) => h('option', { value: x.id, selected: x.id === sel }, bodyName(x.id)));
    const selA = h('select.solar-cmp-sel', { 'aria-label': 'A', onchange: (e: Event) => this.openCompare((e.target as HTMLSelectElement).value as BodyId, b, cut) }, ...opts(a));
    const selB = h('select.solar-cmp-sel', { 'aria-label': 'B', onchange: (e: Event) => this.openCompare(a, (e.target as HTMLSelectElement).value as BodyId, cut) }, ...opts(b));
    const presets: [BodyId, BodyId][] = [['earth', 'mars'], ['earth', 'jupiter'], ['moon', 'titan'], ['earth', 'moon'], ['jupiter', 'saturn'], ['europa', 'enceladus']];
    const hasInt = !!LAB[a].interior || !!LAB[b].interior;
    const big = A.phys.radiusKm >= B.phys.radiusKm ? A : B;
    const small = big === A ? B : A;
    const k = big.phys.radiusKm / small.phys.radiusKm;
    const ratio = k < 1.05 ? lt.ratioSame(bodyName(A.id), bodyName(B.id)) : lt.ratioBigger(bodyName(big.id), bodyName(small.id), k >= 100 ? nf0.format(k) : fmtFixed(k, k >= 10 ? 1 : 2));

    const dash = t.unknown;
    const ge = BY_ID.get('earth')!.phys;
    const row = (label: string, f: (d: BodyDef) => string) => h('tr', {}, h('th', { scope: 'row' }, label), h('td.num', {}, f(A)), h('td.num', {}, f(B)));
    const temp = (d: BodyDef) => {
      const tt = LAB[d.id].temp;
      if (!tt) return dash;
      if (tt.min != null && tt.max != null) return tt.min === tt.max ? `≈ ${fmtC(tt.min)}` : `${fmtC(tt.min)} … ${fmtC(tt.max)}`;
      return `≈ ${fmtC((tt.max ?? tt.min)!)}`;
    };
    const atmo = (d: BodyDef) => {
      const at = LAB[d.id].atmosphere;
      return at ? at.filter((g) => gasPct(g) >= 0.5).slice(0, 3).map((g) => `${g.f} ${fmtGas(g)}`).join(' · ') : lt.noAtmo.split(' (')[0];
    };
    const table = h(
      'table.solar-cmp-table',
      {},
      h('thead', {}, h('tr', {}, h('th', {}), h('th', { scope: 'col', style: `--c:${LOOK[a].swatch}` }, bodyName(a)), h('th', { scope: 'col', style: `--c:${LOOK[b].swatch}` }, bodyName(b)))),
      h(
        'tbody',
        {},
        row(lt.rows.diameter, (d) => `${nf0.format(d.phys.radiusKm * 2)} ${t.units.km}`),
        row(`${lt.rows.mass} (${lt.rows.massEarth})`, (d) => (d.phys.massKg != null ? fmtFixed(d.phys.massKg / ge.massKg!, d.phys.massKg / ge.massKg! >= 10 ? 1 : d.phys.massKg / ge.massKg! >= 0.01 ? 3 : 5) : dash)),
        row(lt.rows.density, (d) => (d.phys.density != null ? `${fmtFixed(d.phys.density, 2)} ${t.units.gcm3}` : dash)),
        row(lt.rows.gravity, (d) => (d.phys.gravity != null ? `${fmtFixed(d.phys.gravity, 2)} ${t.units.ms2} (${fmtFixed(d.phys.gravity / ge.gravity!, 3)})` : dash)),
        row(`${lt.rows.weightYou} (${fmtFixed(this.weightKg, 0)} ${t.units.kg})`, (d) => {
          const w = this.weightOn(d.id);
          return w == null ? dash : `${fmtFixed(w, w >= 100 ? 0 : 1)} ${t.units.kg}`;
        }),
        row(lt.rows.escape, (d) => (d.phys.escapeKmS != null ? `${fmtFixed(d.phys.escapeKmS, 2)} ${t.units.kms}` : dash)),
        row(lt.rows.temp, temp),
        row(lt.rows.meanTemp, (d) => (d.phys.meanTempC != null ? fmtC(d.phys.meanTempC) : dash)),
        row(lt.rows.solarDay, (d) => {
          const sd = solarDayH(d.id);
          return sd == null ? dash : sd >= 48 ? `${fmtFixed(sd / 24, 2)} ${t.units.d}` : `${fmtFixed(sd, 2)} ${t.units.h}`;
        }),
        row(lt.rows.rotation, (d) => (d.phys.rotationH == null ? dash : `${Math.abs(d.phys.rotationH) >= 48 ? `${fmtFixed(Math.abs(d.phys.rotationH) / 24, 2)} ${t.units.d}` : `${fmtFixed(Math.abs(d.phys.rotationH), 2)} ${t.units.h}`}${d.phys.rotationH < 0 ? ` (${t.retro})` : ''}`)),
        row(lt.rows.year, (d) => (d.phys.orbitalPeriodD == null ? dash : d.phys.orbitalPeriodD >= 730 ? `${fmtFixed(d.phys.orbitalPeriodD / 365.25, 2)} ${t.units.yr}` : `${fmtFixed(d.phys.orbitalPeriodD, d.phys.orbitalPeriodD >= 10 ? 1 : 3)} ${t.units.d}`)),
        row(lt.rows.tilt, (d) => (d.phys.axialTiltDeg != null ? `${fmtFixed(d.phys.axialTiltDeg, 2)}°` : dash)),
        row(lt.rows.distSun, (d) => {
          const km = meanSunKm(d.id);
          return km == null ? '—' : `${fmtFixed(km / AU_KM, 3)} ${t.units.au}`;
        }),
        row(lt.rows.moons, (d) => (d.phys.moons != null ? nf0.format(d.phys.moons) : '—')),
        row(lt.rows.atmo, atmo),
        row(lt.rows.pressure, (d) => (LAB[d.id].pressureBar != null ? fmtBar(LAB[d.id].pressureBar!) : d.kind === 'planet' ? '—' : dash)),
      ),
    );

    this.cmpPanel.replaceChildren(
      h(
        'div.solar-dhead',
        {},
        h('span.sw', { style: `--c:${LOOK[a].swatch}` }),
        h('p.kicker', {}, lt.compareTitle),
        h('button.iconbtn.solar-close', { type: 'button', 'aria-label': lt.close, title: lt.close, onclick: () => this.closeCompare() }, svgIcon(ICONS.close, 14)),
      ),
      h(
        'div.body',
        {},
        h('div.solar-cmp-pick', {}, selA, h('button.iconbtn.solar-cmp-swap', { type: 'button', title: lt.swap, 'aria-label': lt.swap, onclick: () => this.openCompare(b, a, cut) }, '⇄'), selB),
        h('div.solar-cmp-presets', { role: 'group', 'aria-label': lt.presets }, ...presets.map(([x, y]) => h('button.solar-vpill', { type: 'button', 'aria-pressed': String(x === a && y === b), onclick: () => this.openCompare(x, y, cut) }, `${bodyName(x)} – ${bodyName(y)}`))),
        h('p.solar-cmp-ratio', {}, ratio),
        h('button.btn.solar-cut-btn', { type: 'button', 'aria-pressed': String(cut), disabled: !hasInt, title: hasInt ? lt.cutHint : lt.noInterior, onclick: () => this.openCompare(a, b, !cut) }, `${lt.cutBoth}: ${cut ? '✓' : '—'}`),
        h('p.solar-note', {}, lt.spinNote(nf0.format(SPIN_X))),
        table,
        h('p.solar-src', {}, h('b', {}, 'NSSDC: '), az ? 'NASA NSSDC fakt vərəqləri; JPL SSD' : 'NASA NSSDC fact sheets; JPL SSD'),
      ),
    );
    this.cmpPanel.setAttribute('aria-label', lt.compareTitle);
    this.cmpPanel.hidden = false;
    this.dossier.hidden = true;
  }

  // ------------------------------------------------------- time machine ----
  toggleTm(pushUrl = true) {
    this.tmOpen = !this.tmOpen;
    this.tmBtn?.setAttribute('aria-pressed', String(this.tmOpen));
    document.body.classList.toggle('solar-tm-open', this.tmOpen);
    if (this.tmOpen) {
      this.renderTm();
      const loop = () => {
        if (!this.tmOpen || this.disposed) return;
        this.updateTm();
        this.tmRaf = requestAnimationFrame(loop);
      };
      this.tmRaf = requestAnimationFrame(loop);
    } else {
      cancelAnimationFrame(this.tmRaf);
      this.tmPanel.hidden = true;
    }
    if (pushUrl) this.host.onUrlChange('replace');
  }

  /** Planet positions on the orrery: true heliocentric ecliptic longitude, radius ∝ a^0.4 (compressed). */
  private renderTm() {
    const lt = trlab();
    const t = trsol();
    const SVG = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('viewBox', '-110 -110 220 220');
    svg.setAttribute('class', 'solar-orrery');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', lt.tmRhythm);
    const sun = document.createElementNS(SVG, 'circle');
    sun.setAttribute('r', '4.5');
    sun.setAttribute('fill', '#f3c766');
    svg.append(sun);
    this.tmRows.clear();
    const tbody = h('tbody');
    for (const id of PLANETS) {
      const d = BY_ID.get(id)!;
      const r = this.orreryR(d.phys.semiMajorKm!);
      const ring = document.createElementNS(SVG, 'circle');
      ring.setAttribute('r', r.toFixed(2));
      ring.setAttribute('class', 'orb');
      const dot = document.createElementNS(SVG, 'circle');
      dot.setAttribute('r', id === 'jupiter' || id === 'saturn' ? '3.4' : '2.6');
      dot.setAttribute('fill', LOOK[id].swatch);
      dot.setAttribute('data-body', id);
      svg.append(ring, dot);
      const a = d.phys.semiMajorKm!;
      const e = d.phys.eccentricity!;
      const vp = Math.sqrt((GM_SUN / a) * ((1 + e) / (1 - e)));
      const va = Math.sqrt((GM_SUN / a) * ((1 - e) / (1 + e)));
      const speed = h('span.num');
      const orbits = h('span.num');
      const bar = h('span.solar-tm-bar');
      tbody.append(
        h(
          'tr',
          { 'data-body': id },
          h('th', { scope: 'row' }, h('i', { style: `--c:${LOOK[id].swatch}` }), bodyName(id)),
          h('td', {}, speed, h('span.solar-tm-track', {}, bar)),
          h('td.num', {}, `${fmtFixed(vp, 1)} – ${fmtFixed(va, 1)}`),
          h('td', {}, orbits),
        ),
      );
      this.tmRows.set(id, { speed, orbits, bar, dot });
    }
    const input = h('input.solar-tm-date.num', { type: 'text', inputmode: 'numeric', placeholder: '2061-07-28', 'aria-label': lt.tmJump, value: new Date(this.scene.simMs).toISOString().slice(0, 10) }) as HTMLInputElement;
    const go = () => {
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(input.value.trim());
      const ms = m ? Date.UTC(+m[1], +m[2] - 1, +m[3], 12) : NaN;
      const d = new Date(ms);
      if (!m || Number.isNaN(ms) || d.getUTCMonth() !== +m[2] - 1 || ms < SIM_MIN_MS || ms >= SIM_MAX_MS) {
        this.tmMsg.textContent = lt.tmBadDate;
        this.tmMsg.className = 'solar-tm-msg err';
        return;
      }
      this.tmMsg.textContent = '';
      this.liveTime = false;
      this.scene.setTime(ms);
      this.syncRate();
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') go();
      e.stopPropagation();
    });
    this.tmPanel.replaceChildren(
      h(
        'div.solar-dhead',
        {},
        h('span.sw', { style: '--c:#e0a64b' }),
        h('p.kicker', {}, lt.tmTitle),
        h('button.iconbtn.solar-close', { type: 'button', 'aria-label': t.close, title: t.close, onclick: () => this.toggleTm() }, svgIcon(ICONS.close, 14)),
      ),
      h(
        'div.body',
        {},
        h('div.solar-tm-jump', {}, input, h('button.btn', { type: 'button', onclick: go }, lt.tmGo)),
        h('div.solar-tm-presets', {}, ...lt.tmPresets.map((pr) => h('button.solar-vpill', { type: 'button', onclick: () => { input.value = pr.iso; go(); } }, pr.label))),
        this.tmMsg,
        h('p.solar-tm-elapsed', {}, h('span', {}, `${lt.tmElapsed}: `), this.tmElapsed),
        h('div.solar-tm-grid', {}, svg, h('p.solar-note', {}, lt.tmRhythm)),
        h('table.solar-tm-table', {}, h('thead', {}, h('tr', {}, h('th', {}, lt.tmPlanet), h('th', {}, `${lt.tmSpeed} (${t.units.kms})`), h('th', {}, lt.tmRange), h('th', {}, lt.tmOrbits))), tbody),
        h('p.solar-note', {}, lt.tmKepler),
        h('p.solar-src', {}, lt.tmRange0(fmtDateTime(SIM_MIN_MS, false).split(',')[0], fmtDateTime(SIM_MAX_MS - DAY_MS, false).split(',')[0])),
      ),
    );
    this.tmPanel.setAttribute('aria-label', lt.tmTitle);
    this.tmPanel.hidden = false;
    this.updateTm();
  }

  private orreryR(aKm: number) {
    const k = (aKm / AU_KM) ** 0.4;
    return 12 + (k - 0.68) * (92 / (30.07 ** 0.4 - 0.68));
  }

  /** QA hook: live Kepler readout of the time machine. */
  tmReadout() {
    return Object.fromEntries([...this.tmRows.entries()].map(([id, r]) => [id, { speed: r.speed.textContent, orbits: r.orbits.textContent, cx: r.dot.getAttribute('cx'), cy: r.dot.getAttribute('cy') }]));
  }

  private updateTm() {
    const lt = trlab();
    const dtMs = this.scene.simMs - Date.now();
    const yrs = dtMs / (365.25 * DAY_MS);
    this.tmElapsed.textContent = Math.abs(yrs) >= 1 ? `${yrs < 0 ? '−' : '+'}${fmtFixed(Math.abs(yrs), 2)} ${lt.years}` : `${dtMs < 0 ? '−' : '+'}${nf1.format(Math.abs(dtMs) / DAY_MS)} ${lt.days}`;
    for (const [id, r] of this.tmRows) {
      const d = BY_ID.get(id)!;
      const pos = this.scene.nodes.get(id)!.relKm;
      const rKm = pos.length();
      const a = d.phys.semiMajorKm!;
      const v = Math.sqrt(GM_SUN * (2 / rKm - 1 / a)); // vis-viva at the true current distance
      const e = d.phys.eccentricity!;
      const vp = Math.sqrt((GM_SUN / a) * ((1 + e) / (1 - e)));
      const va = Math.sqrt((GM_SUN / a) * ((1 - e) / (1 + e)));
      r.speed.textContent = fmtFixed(v, 2);
      r.bar.style.setProperty('--f', String(Math.max(0, Math.min(1, (v - va) / Math.max(1e-6, vp - va)))));
      const orbits = dtMs / DAY_MS / d.phys.orbitalPeriodD!;
      r.orbits.textContent = `${orbits < 0 ? '−' : ''}${fmtFixed(Math.abs(orbits), Math.abs(orbits) >= 100 ? 0 : 2)}`;
      // Ecliptic longitude: scene = (x, z, −y) → λ = atan2(−z, x); SVG y grows downward, ecliptic north up.
      const lam = Math.atan2(-pos.z, pos.x);
      const rr = this.orreryR(a) * (rKm / a);
      r.dot.setAttribute('cx', (rr * Math.cos(lam)).toFixed(2));
      r.dot.setAttribute('cy', (-rr * Math.sin(lam)).toFixed(2));
    }
  }

  // ------------------------------------------------------------ teardown ----
  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.tmRaf);
    document.body.classList.remove('solar-comparing', 'solar-tm-open');
    this.abort.abort();
    clearInterval(this.timer);
    this.offLang();
    const gpu = this.scene.dispose();
    this.stage.remove();
    this.el.remove();
    document.body.classList.remove('solar-dossier-open');
    const w = window as unknown as { __solar?: unknown };
    if (w.__solar === this) delete w.__solar;
    return { gpu, tex: { ...texStats }, contexts: { ...solarStats } };
  }
}

export { solarStats, texStats };
export type { FocusId, SdoChannelId, SolarCameraPreset, SolarLayerKey, SolarPickId };
