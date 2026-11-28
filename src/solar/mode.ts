/**
 * Solar System workspace: the lazy chunk's entry point (app.ts → import('./solar/mode')).
 * Owns the 3D scene (scene.ts), the body index (left), the dossier (right) and the scale / time bar (bottom).
 * Shareable state: ?mode=solar&body=<id>&scale=real.
 */
import { Vector3 } from 'three';
import './solar.css'; // lazy: ships with this chunk, not with the Earth's first paint
import { h, ICONS, svgIcon, setText } from '../ui/dom';
import { fmtDateTime, fmtFixed, nf0, nf1, nf2 } from '../ui/format';
import { getLang, onLangChange } from '../ui/i18n';
import { BODIES } from './catalog';
import { trsol } from './i18n';
import { LOOK } from './look';
import { SolarScene, solarStats, type FocusId } from './scene';
import { texStats, TEX } from './textures';
import type { BodyDef, BodyId } from './types';

export interface SolarHost {
  ui: HTMLElement;
  startMs: number;
  lite: boolean;
  reducedMotion: boolean;
  onUrlChange(mode: 'push' | 'replace'): void;
  toast(title: string, body: string): void;
}

const AU_KM = 149_597_870.7;
const C_KMS = 299_792.458;
const BY_ID = new Map(BODIES.map((b) => [b.id, b] as const));

/** Name of a solar asset for error messages: a body, or one of its extra maps ('saturn ring', 'mars (4K)'). */
function assetName(what: string): string {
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

/** ?body= token → body: id, or the English / Azerbaijani name (case-insensitive). */
export function parseBody(tok: string | null): FocusId | null {
  if (!tok) return null;
  const t = tok.trim().toLocaleLowerCase('tr');
  if (t === 'system' || t === 'all') return 'system';
  for (const b of BODIES) if (b.id === t || b.name.en.toLocaleLowerCase('tr') === t || b.name.az.toLocaleLowerCase('tr') === t) return b.id;
  return null;
}

const SUP: Record<string, string> = { '-': '⁻', '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹' };
function sci(n: number, digits = 3): string {
  const e = Math.floor(Math.log10(Math.abs(n)));
  const m = n / 10 ** e;
  return `${fmtFixed(m, digits)} × 10${String(e).replace(/./g, (c) => SUP[c] ?? c)}`;
}

export class SolarMode {
  readonly stage = h('div.solar-stage');
  readonly el = h('div.solar-ui');
  private scene: SolarScene;
  private rail = h('nav.solar-rail.glass');
  private chips = h('nav.solar-chips.glass');
  private dossier = h('aside.solar-dossier.glass', { hidden: true, role: 'region' });
  private bar = h('div.solar-bar.glass');
  private rowBtns = new Map<FocusId, HTMLButtonElement[]>();
  private live = { sun: h('span.num'), earth: h('span.num'), light: h('span.num'), parent: h('span.num') };
  private dateEl = h('span.num');
  private stateEl = h('span.solar-state');
  private rateBtns: HTMLButtonElement[] = [];
  private scaleBtns: HTMLButtonElement[] = [];
  private scaleNote = h('p.solar-note');
  private timer = 0;
  private offLang: () => void;
  private liveTime = true;

  constructor(private host: SolarHost) {
    document.body.append(this.stage);
    try {
      this.scene = new SolarScene(
        this.stage,
        {
          onFocus: (id) => this.onPicked(id),
          onError: (what, msg) => host.toast(trsol().texError(assetName(what), msg), ''),
          labelText: (id) => bodyName(id),
        },
        { startMs: host.startMs, lite: host.lite, reducedMotion: host.reducedMotion },
      );
    } catch (e) {
      this.stage.remove(); // no black curtain left over the Earth
      throw new Error(trsol().webglError((e as Error).message));
    }
    this.liveTime = Math.abs(host.startMs - Date.now()) < 5000;
    this.el.append(this.rail, this.chips, this.dossier, this.bar);
    host.ui.append(this.el);
    this.render();
    this.offLang = onLangChange(() => this.render());
    this.timer = window.setInterval(() => this.tick(), 500);
    this.scene.start();
    this.tick();
    (window as unknown as { __solar: unknown }).__solar = this;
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
      geometries: info.memory.geometries,
      textures: info.memory.textures,
      programs: info.programs?.length ?? 0,
      calls: info.render.calls,
      tex: { ...texStats },
      contexts: { ...solarStats },
      simMs: this.scene.simMs,
      rate: this.scene.rate,
      screen: Object.fromEntries([...this.scene.nodes.values()].map((n) => [n.def.id, { x: n.sx, y: n.sy, rpx: n.rpx, on: n.onScreen, label: !n.label.hidden, map: n.hiState === 'ready' ? 'hi' : n.baseState }])),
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

  /** Apply ?body= / ?scale= (boot, Back / Forward). */
  applyParams(p: URLSearchParams, animate: boolean) {
    const scale = p.get('scale') === 'real' ? 1 : 0;
    if (scale !== this.scene.scaleTarget) this.setScale(scale, animate);
    const b = parseBody(p.get('body')) ?? 'system';
    if (p.get('body') && !parseBody(p.get('body'))) console.warn(`[solar] unknown body "${p.get('body')}"`);
    if (b !== this.focusId) this.focus(b);
  }

  writeParams(p: URLSearchParams) {
    p.set('mode', 'solar');
    if (this.scene.selected) p.set('body', this.scene.selected);
    if (this.scene.scaleTarget === 1) p.set('scale', 'real');
  }

  handleKey(e: KeyboardEvent): boolean {
    const k = e.key.toLowerCase();
    if (k === 'escape') {
      if (!this.scene.selected) return false;
      this.scene.flyTo('system');
      this.onPicked('system');
      return true;
    }
    if (k === ' ') {
      e.preventDefault();
      this.setRate(this.scene.rate === 0 ? 1 : 0);
      return true;
    }
    if (k === 'v') {
      this.setScale(this.scene.scaleTarget === 1 ? 0 : 1);
      this.host.onUrlChange('replace');
      return true;
    }
    return false;
  }

  private onPicked(_id: FocusId) {
    this.syncSelection();
    this.host.onUrlChange('push');
  }

  private setRate(r: number) {
    this.scene.rate = r;
    if (r !== 1) this.liveTime = false;
    this.syncRate();
  }

  private goNow() {
    this.scene.simMs = Date.now();
    this.scene.rate = 1;
    this.liveTime = true;
    this.syncRate();
  }

  // ------------------------------------------------------------- render ----
  private render() {
    const t = trsol();
    this.scene.relabel();
    this.rowBtns.clear();

    // Left: body index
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
    const group = (title: string, ...kids: HTMLElement[]) => h('div.rail-group', {}, h('h2', {}, title), ...kids);
    const moonsOf = (p: BodyId) => BODIES.filter((b) => b.parent === p);
    const withMoons = (b: BodyDef) => {
      const ms = moonsOf(b.id);
      const parts: HTMLElement[] = [row(b.id, bodyName(b.id), b.kind === 'planet' || b.kind === 'dwarf' ? `${ms.length ? `${ms.length} ·` : ''}` : '', LOOK[b.id].swatch)];
      if (ms.length) parts.push(h('div.sub.open', {}, ...ms.map((m) => row(m.id, bodyName(m.id), '', LOOK[m.id].swatch))));
      return parts;
    };
    this.rail.replaceChildren(
      h('div.solar-head', {}, h('p.title', {}, t.title), h('p.kicker', {}, t.subtitle)),
      h('div.rail-group.first', {}, row('system', t.overview, '', '#e0a64b', '.overview')),
      group(t.groups.star, row('sun', bodyName('sun'), '', LOOK.sun.swatch)),
      group(t.groups.planet, ...BODIES.filter((b) => b.kind === 'planet').flatMap(withMoons)),
      group(t.groups.dwarf, ...BODIES.filter((b) => b.kind === 'dwarf').flatMap(withMoons)),
    );
    // strip the placeholder "n ·" meta: show the moon count only
    for (const b of BODIES) {
      const ms = moonsOf(b.id).length;
      const meta = this.rowBtns.get(b.id)?.[0]?.querySelector('.meta');
      if (meta) meta.textContent = b.phys.moons != null && (b.kind === 'planet' || b.kind === 'dwarf') ? `${b.phys.moons}` : ms ? String(ms) : '';
    }
    this.rail.setAttribute('aria-label', t.title);

    // Phones: one scrolling strip of chips
    this.chips.replaceChildren(
      ...(['system', ...BODIES.map((b) => b.id)] as FocusId[]).map((id) => {
        const b = h('button.solar-chip', { type: 'button', 'data-body': id, 'aria-pressed': 'false', onclick: () => this.pick(id) }, h('i', { style: `--c:${id === 'system' ? '#e0a64b' : LOOK[id as BodyId].swatch}` }), id === 'system' ? t.overview : bodyName(id as BodyId)) as HTMLButtonElement;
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
    const pauseBtn = h('button.solar-pause', { type: 'button', title: t.pause, 'aria-label': t.pause, onclick: () => this.setRate(this.scene.rate === 0 ? 1 : 0) }, svgIcon(ICONS.pause, 13)) as HTMLButtonElement;
    this.rateBtns = [pauseBtn, ...t.rates.map((r) => h('button', { type: 'button', 'data-rate': String(r.r), onclick: () => this.setRate(r.r) }, r.label) as HTMLButtonElement)];
    this.bar.replaceChildren(
      h('div.solar-scale', {}, h('span.lbl', {}, t.scaleLabel), h('div.seg.solar-seg', { role: 'group', 'aria-label': t.scaleLabel }, ...this.scaleBtns)),
      h('div.solar-time', {}, h('span.lbl', {}, t.timeLabel), h('div.warp', { role: 'group', 'aria-label': t.timeLabel }, ...this.rateBtns), h('button.tl-live', { type: 'button', title: t.nowHint, onclick: () => this.goNow() }, t.now)),
      h('div.solar-clock', {}, this.dateEl, this.stateEl),
      this.scaleNote,
      h('p.solar-hint', {}, t.dragHint),
    );
    this.syncScale();
    this.syncRate();
    this.syncSelection();
    this.renderDossier();
  }

  private userScale(v: 0 | 1) {
    this.setScale(v);
    this.host.onUrlChange('replace');
  }

  private pick(id: FocusId) {
    this.scene.flyTo(id);
    this.onPicked(id);
  }

  private syncScale() {
    const t = trsol();
    this.scaleBtns.forEach((b, i) => b.setAttribute('aria-pressed', String(i === this.scene.scaleTarget)));
    this.scaleNote.textContent = this.scene.scaleTarget === 1 ? t.scaleNoteReal : t.scaleNoteVisual;
  }

  private syncRate() {
    const r = this.scene.rate;
    this.rateBtns.forEach((b, i) => b.setAttribute('aria-pressed', String(i === 0 ? r === 0 : Number(b.dataset.rate) === r)));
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

  // ------------------------------------------------------------ dossier ----
  private renderDossier() {
    const id = this.scene.selected;
    this.lastDossier = this.focusId;
    document.body.classList.toggle('solar-dossier-open', !!id);
    if (!id) {
      this.dossier.hidden = true;
      return;
    }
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
    if (b.parent) liveDl.append(h('dt', {}, t.distParent(fromName(parentName!))), h('dd', {}, this.live.parent));
    if (id !== 'earth') {
      if (b.parent !== 'earth') liveDl.append(h('dt', {}, t.distEarth), h('dd', {}, this.live.earth));
      liveDl.append(h('dt', {}, t.lightTime), h('dd', {}, this.live.light));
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
        h('section', {}, h('h2', {}, t.liveNow), liveDl),
        h('section', {}, h('h2', {}, t.physical), dl),
        h('section', {}, h('h2', {}, t.orbit), dl2),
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
    this.tick(); // also re-measures the insets, so the flight lands framed beside the dossier
  }

  private copyLink() {
    const t = trsol();
    void navigator.clipboard?.writeText(location.href).then(
      () => this.host.toast(t.copied, location.href),
      (e: Error) => this.host.toast(t.share, `${location.href} (${e.message})`),
    );
  }

  /** Tell the scene which parts of the screen the UI covers (labels avoid them, the camera centres in the rest). */
  private layoutInsets() {
    if (getComputedStyle(this.host.ui).opacity === '0') {
      // interface hidden ('H'): the whole screen is the view
      this.scene.blockers = [];
      this.scene.insets = { top: 0, bottom: 0, left: 0, right: 0 };
      return;
    }
    const top = document.querySelector('.topbar');
    const shown = (e: Element) => !(e as HTMLElement).hidden && (e as HTMLElement).offsetParent !== null;
    const rects = [this.rail, this.chips, this.dossier, this.bar, ...(top ? [...top.children] : [])].filter(shown).map((e) => e.getBoundingClientRect());
    this.scene.blockers = rects;
    const W = innerWidth;
    const H = innerHeight;
    const r = (e: HTMLElement) => (shown(e) ? e.getBoundingClientRect() : null);
    const topB = top ? Math.max(0, ...[...top.children].filter(shown).map((c) => c.getBoundingClientRect().bottom)) : 0;
    const bar = r(this.bar);
    const chips = r(this.chips);
    const dos = r(this.dossier);
    const rail = r(this.rail);
    const phone = W <= 820;
    const bottomEdge = Math.min(bar?.top ?? H, chips?.top ?? H, phone && dos ? dos.top : H);
    this.scene.insets = {
      top: topB,
      bottom: Math.max(0, H - bottomEdge),
      left: !phone && rail ? rail.right : 0,
      right: !phone && dos ? W - dos.left : 0,
    };
  }

  private tmpA = new Vector3();
  private tmpB = new Vector3();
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
    const fmtDist = (km: number) => (km > 0.05 * AU_KM ? `${fmtFixed(km / AU_KM, 3)} ${t.units.au} · ${nf1.format(km / 1e6)} mln ${t.units.km}` : `${nf0.format(km)} ${t.units.km}`);
    const azFix = (s: string) => (getLang() === 'az' ? s : s.replace(' mln ', ' M '));
    if (id !== 'sun') setText(this.live.sun, azFix(fmtDist(this.scene.helioKm(id))));
    const b = BY_ID.get(id)!;
    if (b.parent) setText(this.live.parent, `${nf0.format(this.scene.nodes.get(id)!.relKm.length())} ${t.units.km}`);
    if (id !== 'earth') {
      const d = this.scene.trueHelio(id, this.tmpA).sub(this.scene.trueHelio('earth', this.tmpB)).length();
      setText(this.live.earth, azFix(fmtDist(d)));
      const sec = d / C_KMS;
      setText(this.live.light, sec >= 3600 ? `${nf2.format(sec / 3600)} ${t.units.h}` : sec >= 60 ? `${nf1.format(sec / 60)} ${t.units.min}` : `${nf2.format(sec)} ${t.units.s}`);
    }
  }

  // ------------------------------------------------------------ teardown ----
  dispose() {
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
