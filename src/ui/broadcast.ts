/**
 * Mission Broadcast / Ambient Mode ("Yayın / Ambient Modu"):
 * Hides all interface panels, leaving a refined lower-corner broadcast strip with live telemetry
 * and a dynamic bilingual (AZ/EN) info card while the camera glides cinematically across real
 * live events: ISS orbital pass/sunrise, sunlit 3D mountain ridges, latest major earthquake,
 * active cyclone/volcano, polar aurora peak, and live Sun (3D limb + NASA SDO AIA 193 Å).
 */
import { MathUtils, Vector3 } from 'three';
import { DEG, EARTH_RADIUS_KM, latLonToLocal, localToLatLon, siderealAngle, subSolarPoint } from '../astro/astro';
import { clock } from '../core/clock';
import type { CameraRig, CinematicDrift, View } from '../core/rig';
import { feeds, type EonetEvent, type Quake } from '../data/feeds';
import { relief } from '../globe/relief';
import type { AuroraLayer } from '../layers/aurora';
import type { EventLayer } from '../layers/events';
import type { QuakeLayer } from '../layers/quakes';
import type { SatelliteLayer } from '../layers/satellites';
import { MODEL_SPECS } from '../space/spacecraft';
import { h, ICONS, svgIcon } from './dom';
import { ago, flareClass, latLon, nf0, nf1, utcClock } from './format';
import { getLang, onLangChange, setLang, type Lang } from './i18n';
import { trb } from './i18n-broadcast';

const ISS_NORAD = 25544;
const Y_AXIS = new Vector3(0, 1, 0);

interface RidgeSpec {
  key: 'himalaya' | 'caucasus' | 'alps' | 'andes';
  lat: number;
  lon: number;
  elevM: number;
  hdg: number;
  dist: number;
}

/** Regions with 1 arc-min high-resolution NOAA ETOPO 2022 terrain patches. */
const RIDGES: RidgeSpec[] = [
  { key: 'himalaya', lat: 27.988, lon: 86.925, elevM: 8849, hdg: 344, dist: 1.024 },
  { key: 'caucasus', lat: 43.352, lon: 42.445, elevM: 5642, hdg: 32, dist: 1.022 },
  { key: 'alps', lat: 45.833, lon: 6.865, elevM: 4808, hdg: 46, dist: 1.022 },
  { key: 'andes', lat: -32.653, lon: -70.011, elevM: 6961, hdg: 20, dist: 1.024 },
];

export interface BroadcastMetric {
  label: string;
  value: string;
}

export interface BroadcastInfo {
  id: string;
  category: string;
  accent: string;
  title: string;
  summary: string;
  coords: string;
  metrics: BroadcastMetric[];
  source: string;
  altOrDist?: string;
  sdoImage?: boolean;
}

interface BroadcastStop {
  id: string;
  accent: string;
  holdSec: number;
  sdoImage?: boolean;
  apply: () => void;
  info: () => BroadcastInfo;
}

export interface BroadcastHooks {
  rig: CameraRig;
  sats: SatelliteLayer;
  quakes: QuakeLayer;
  events: EventLayer;
  aurora: AuroraLayer;
  getSunDir: () => Vector3;
  getCloudsVisible: () => boolean;
  setCloudsVisible: (v: boolean) => void;
  latLonOfWorld: (w: Vector3) => { lat: number; lon: number };
  sunlitAzimuth: (targetPos: Vector3) => number;
  setBroadcastSatIndex: (index: number) => void;
  setHighlights: (opts: { quakeId?: string | null; eventId?: string | null; satIndex?: number }) => void;
  isSoundOn: () => boolean;
  toggleSound: () => Promise<boolean>;
  openSnapshotMenu: (anchor: HTMLElement) => void;
  onStateChange: (active: boolean) => void;
}

interface SavedState {
  quakesVis: boolean;
  eventsVis: boolean;
  auroraVis: boolean;
  satsVis: boolean;
  cloudsVis: boolean;
}

export class BroadcastDirector {
  el: HTMLElement;
  active = false;
  paused = false;

  private stops: BroadcastStop[] = [];
  private stopIdx = 0;
  private elapsed = 0;
  private sunPhase = 0;
  private saved: SavedState | null = null;
  private manualPause = false;
  private idleTimer = 0;

  // DOM refs
  private dotEl = h('span.bc-dot');
  private brandEl = h('span.bc-brand');
  private catEl = h('span.bc-cat');
  private clockEl = h('span.bc-clock.num', { 'aria-hidden': 'true' });
  private counterEl = h('span.bc-counter.num');
  private sdoWrap = h('div.bc-sdo', { hidden: true });
  private sdoImg = h('img', { alt: 'NASA SDO AIA 193 Å', decoding: 'async' }) as HTMLImageElement;
  private sdoCap = h('span.bc-sdo-cap');
  private titleEl = h('h2.bc-title', { 'aria-live': 'polite' });
  private summaryEl = h('p.bc-summary');
  private metricsEl = h('div.bc-metrics');
  private coordsEl = h('span.bc-coords.num');
  private sourceEl = h('span.bc-source');
  private hintEl = h('div.bc-hint', { hidden: true });
  private progressBar = h('i.bc-progress-bar');

  private prevBtn!: HTMLButtonElement;
  private playBtn!: HTMLButtonElement;
  private nextBtn!: HTMLButtonElement;
  private snapBtn!: HTMLButtonElement;
  private soundBtn!: HTMLButtonElement;
  private langBtn!: HTMLButtonElement;
  private fullBtn!: HTMLButtonElement;
  private exitBtn!: HTMLButtonElement;
  private sdoLoadedAt = 0;

  constructor(private hooks: BroadcastHooks) {
    this.sdoImg.onerror = () => {
      this.sdoWrap.classList.add('err');
    };
    this.sdoImg.onload = () => {
      this.sdoWrap.classList.remove('err');
    };
    this.sdoWrap.append(this.sdoImg, this.sdoCap);

    this.prevBtn = h('button.bc-btn', { type: 'button', onclick: () => this.step(-1) }, svgIcon(ICONS.prev, 14)) as HTMLButtonElement;
    this.playBtn = h('button.bc-btn', { type: 'button', onclick: () => this.togglePause() }, svgIcon(ICONS.pause, 14)) as HTMLButtonElement;
    this.nextBtn = h('button.bc-btn', { type: 'button', onclick: () => this.step(1) }, svgIcon(ICONS.next, 14)) as HTMLButtonElement;
    this.snapBtn = h('button.bc-btn', { type: 'button', onclick: () => this.hooks.openSnapshotMenu(this.snapBtn) }, svgIcon(ICONS.camera, 14)) as HTMLButtonElement;
    this.soundBtn = h('button.bc-btn', { type: 'button', onclick: () => this.onSoundClick() }, svgIcon(ICONS.mute, 14)) as HTMLButtonElement;
    this.langBtn = h(
      'button.bc-btn.bc-lang',
      {
        type: 'button',
        onclick: () => setLang(getLang() === 'az' ? 'en' : 'az'),
      },
      getLang().toUpperCase(),
    ) as HTMLButtonElement;
    this.fullBtn = h('button.bc-btn', { type: 'button', onclick: () => this.toggleFullscreen() }, svgIcon(ICONS.full, 14)) as HTMLButtonElement;
    this.exitBtn = h('button.bc-btn.bc-exit', { type: 'button', onclick: () => this.stop() }, svgIcon(ICONS.close, 14)) as HTMLButtonElement;

    const topRow = h(
      'div.bc-top',
      {},
      h('div.bc-id', {}, this.dotEl, this.brandEl, h('span.bc-sep', {}, '·'), this.catEl),
      h('div.bc-right', {}, this.clockEl, this.counterEl),
    );

    const textCol = h('div.bc-copy', {}, this.titleEl, this.summaryEl, this.metricsEl);
    const bodyRow = h('div.bc-body', {}, this.sdoWrap, textCol);

    const footRow = h(
      'div.bc-foot',
      {},
      h('div.bc-meta', {}, this.coordsEl, h('span.bc-sep', {}, '·'), this.sourceEl),
      h('div.bc-ctrls', {}, this.prevBtn, this.playBtn, this.nextBtn, this.snapBtn, this.soundBtn, this.langBtn, this.fullBtn, this.exitBtn),
    );

    const progress = h('div.bc-progress', {}, this.progressBar);

    this.el = h(
      'section.broadcast.glass',
      { hidden: true, role: 'region' },
      topRow,
      bodyRow,
      this.hintEl,
      footRow,
      progress,
    );

    onLangChange((lang: Lang) => {
      this.langBtn.textContent = lang.toUpperCase();
      this.applyLocale();
      if (this.active) this.renderCard();
    });

    window.addEventListener('pointermove', () => this.pokeControls(), { passive: true });
    this.applyLocale();
  }

  private applyLocale() {
    const s = trb();
    this.el.setAttribute('aria-label', s.broadcastAria);
    this.prevBtn.title = s.ctrlPrev;
    this.prevBtn.setAttribute('aria-label', s.ctrlPrev);
    this.nextBtn.title = s.ctrlNext;
    this.nextBtn.setAttribute('aria-label', s.ctrlNext);
    this.snapBtn.title = s.ctrlSnap;
    this.snapBtn.setAttribute('aria-label', s.ctrlSnap);
    this.soundBtn.title = s.ctrlSound;
    this.soundBtn.setAttribute('aria-label', s.ctrlSound);
    this.fullBtn.title = s.ctrlFullscreen;
    this.fullBtn.setAttribute('aria-label', s.ctrlFullscreen);
    this.exitBtn.title = s.ctrlExit;
    this.exitBtn.setAttribute('aria-label', s.ctrlExit);
    this.sdoCap.textContent = s.sunSdoCaption;
    this.hintEl.textContent = s.pausedManualHint;
    this.langBtn.textContent = getLang().toUpperCase();
    this.syncPauseButton();
  }

  private syncPauseButton() {
    const s = trb();
    const label = this.paused ? s.ctrlResume : s.ctrlPause;
    this.playBtn.title = label;
    this.playBtn.setAttribute('aria-label', label);
    this.playBtn.replaceChildren(svgIcon(this.paused ? ICONS.play : ICONS.pause, 14));
    this.playBtn.setAttribute('aria-pressed', String(this.paused));
    this.hintEl.hidden = !this.manualPause;
  }

  syncSoundButton() {
    const on = this.hooks.isSoundOn();
    this.soundBtn.setAttribute('aria-pressed', String(on));
    this.soundBtn.replaceChildren(svgIcon(on ? ICONS.sound : ICONS.mute, 14));
  }

  private async onSoundClick() {
    await this.hooks.toggleSound();
    this.syncSoundButton();
  }

  private toggleFullscreen() {
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    } else {
      void document.documentElement.requestFullscreen?.().catch(() => {});
    }
  }

  private pokeControls() {
    if (!this.active) return;
    this.el.classList.remove('bc-idle');
    clearTimeout(this.idleTimer);
    this.idleTimer = window.setTimeout(() => {
      if (this.active) this.el.classList.add('bc-idle');
    }, 5500);
  }

  /** Start Ambient / Mission Broadcast mode. */
  start(initialStopId?: string) {
    if (this.active) return;
    this.saved = {
      quakesVis: this.hooks.quakes.visible,
      eventsVis: this.hooks.events.visible,
      auroraVis: this.hooks.aurora.visible,
      satsVis: this.hooks.sats.visible,
      cloudsVis: this.hooks.getCloudsVisible(),
    };
    this.active = true;
    this.paused = false;
    this.manualPause = false;
    this.elapsed = 0;
    this.stops = this.buildStops();
    this.stopIdx = 0;
    if (initialStopId) {
      const idx = this.stops.findIndex((st) => st.id === initialStopId);
      if (idx >= 0) this.stopIdx = idx;
    }

    document.body.classList.add('broadcast-mode');
    this.el.hidden = false;
    this.syncSoundButton();
    this.syncPauseButton();
    this.pokeControls();
    this.hooks.onStateChange(true);
    this.activateCurrentStop();
  }

  /** Exit Ambient / Mission Broadcast mode and restore prior UI & layer states. */
  stop() {
    if (!this.active) return;
    this.active = false;
    this.paused = false;
    this.manualPause = false;
    clearTimeout(this.idleTimer);
    this.el.classList.remove('bc-idle');
    this.el.hidden = true;
    document.body.classList.remove('broadcast-mode');
    this.hooks.rig.cinematicDrift = null;
    this.hooks.setBroadcastSatIndex(-1);
    this.hooks.setHighlights({ quakeId: null, eventId: null, satIndex: -1 });

    if (this.saved) {
      this.hooks.quakes.setVisible(this.saved.quakesVis);
      this.hooks.events.setVisible(this.saved.eventsVis);
      this.hooks.aurora.setVisible(this.saved.auroraVis);
      this.hooks.sats.setVisible(this.saved.satsVis);
      this.hooks.setCloudsVisible(this.saved.cloudsVis);
      this.saved = null;
    }

    // If exiting from a FreeView (e.g. Live Sun limb shot), fly back smoothly to a globe view.
    if (this.hooks.rig.view.kind === 'free' || this.hooks.rig.view.kind === 'target') {
      const ss = subSolarPoint(clock.date());
      this.hooks.rig.flyTo({ kind: 'globe', lat: 18, lon: ss.lon + 52, dist: 3.4 }, 3.2);
    }
    this.hooks.onStateChange(false);
  }

  toggle() {
    if (this.active) this.stop();
    else this.start();
  }

  /** Called when the user drags or zooms the 3D scene while in broadcast mode. */
  onUserInteract() {
    if (!this.active) return;
    this.hooks.rig.cinematicDrift = null;
    if (!this.paused) {
      this.paused = true;
      this.manualPause = true;
      this.syncPauseButton();
    }
    this.pokeControls();
  }

  togglePause() {
    if (!this.active) return;
    this.paused = !this.paused;
    this.manualPause = false;
    this.syncPauseButton();
    if (!this.paused) {
      // Re-apply current stop drift cleanly if user resumed after free exploration
      const st = this.stops[this.stopIdx];
      if (st && this.hooks.rig.cinematicDrift === null) st.apply();
    } else {
      this.hooks.rig.cinematicDrift = null;
    }
  }

  step(delta: number) {
    if (!this.active) return;
    // Rebuild playlist if new live feeds arrived since start
    const fresh = this.buildStops();
    if (fresh.length > this.stops.length) {
      const curId = this.stops[this.stopIdx]?.id;
      this.stops = fresh;
      const found = this.stops.findIndex((s) => s.id === curId);
      if (found >= 0) this.stopIdx = found;
    }
    if (!this.stops.length) return;
    this.stopIdx = (this.stopIdx + delta + this.stops.length) % this.stops.length;
    this.elapsed = 0;
    this.paused = false;
    this.manualPause = false;
    this.syncPauseButton();
    this.activateCurrentStop();
  }

  /** Jump directly to a stop by id (handy for testing and deep links). */
  goToStop(id: string): boolean {
    if (!this.active) {
      this.start(id);
      return this.currentStopId === id;
    }
    this.stops = this.buildStops();
    const idx = this.stops.findIndex((s) => s.id === id);
    if (idx < 0) return false;
    this.stopIdx = idx;
    this.elapsed = 0;
    this.paused = false;
    this.manualPause = false;
    this.syncPauseButton();
    this.activateCurrentStop();
    return true;
  }

  get stopIds(): string[] {
    return this.stops.map((s) => s.id);
  }

  get currentStopId(): string | null {
    return this.active ? (this.stops[this.stopIdx]?.id ?? null) : null;
  }

  /** Telemetry info for the active broadcast stop (used by Snapshot / Poster). */
  currentInfo(): BroadcastInfo | null {
    if (!this.active || !this.stops.length) return null;
    return this.stops[this.stopIdx].info();
  }

  /** Called every animation frame. */
  update(dt: number) {
    if (!this.active || !this.stops.length) return;
    this.sunPhase += dt;
    const st = this.stops[this.stopIdx];
    if (!this.paused) {
      this.elapsed += dt;
      const frac = Math.min(1, this.elapsed / st.holdSec);
      this.progressBar.style.transform = `scaleX(${frac.toFixed(4)})`;
      if (this.elapsed >= st.holdSec) {
        this.elapsed = 0;
        // Rebuild on wrap-around so live events stay fresh on long multi-hour runs
        if (this.stopIdx + 1 >= this.stops.length) {
          this.stops = this.buildStops();
          this.stopIdx = 0;
        } else {
          this.stopIdx++;
        }
        this.activateCurrentStop();
      }
    }
    this.clockEl.textContent = `${utcClock(clock.now())} UTC`;
  }

  /** Called once per second to refresh live telemetry numbers in the info card. */
  tick() {
    if (!this.active || !this.stops.length) return;
    this.renderCard();
  }

  private activateCurrentStop() {
    const st = this.stops[this.stopIdx];
    if (!st) return;
    this.elapsed = 0;
    this.sunPhase = 0;
    this.progressBar.style.transform = 'scaleX(0)';
    this.el.style.setProperty('--bc-accent', st.accent);
    this.el.classList.remove('bc-swap');
    void this.el.offsetWidth;
    this.el.classList.add('bc-swap');
    st.apply();
    this.renderCard();
  }

  private renderCard() {
    const st = this.stops[this.stopIdx];
    if (!st) return;
    const info = st.info();
    const s = trb();

    this.brandEl.textContent = this.paused
      ? s.brandTagPaused
      : clock.live
        ? s.brandTagLive
        : s.brandTagReplay;
    this.dotEl.className = `bc-dot${this.paused ? ' paused' : ''}`;
    this.catEl.textContent = info.category;
    this.clockEl.textContent = `${utcClock(clock.now())} UTC`;
    this.counterEl.textContent = `${String(this.stopIdx + 1).padStart(2, '0')} / ${String(this.stops.length).padStart(2, '0')}`;
    this.titleEl.textContent = info.title;
    this.summaryEl.textContent = info.summary;
    this.coordsEl.textContent = info.coords;
    this.sourceEl.textContent = info.source;

    this.metricsEl.replaceChildren(
      ...info.metrics.map((m) =>
        h('div.bc-metric', {}, h('span.bc-ml', {}, m.label), h('span.bc-mv.num', {}, m.value)),
      ),
    );

    const showSdo = !!info.sdoImage;
    this.sdoWrap.hidden = !showSdo;
    if (showSdo) {
      const now = Date.now();
      if (!this.sdoImg.src || now - this.sdoLoadedAt > 15 * 60_000) {
        this.sdoLoadedAt = now;
        this.sdoImg.src = `/api/sun-0193?t=${Math.floor(now / 900_000)}`;
      }
    }
  }

  // ------------------------------------------------------- live stop builder ---
  private buildStops(): BroadcastStop[] {
    const stops: BroadcastStop[] = [];

    // 1. ISS Orbital Pass / Sunrise
    const issStop = this.makeIssStop();
    if (issStop) stops.push(issStop);

    // 2. 3D Mountain Ridges (best currently sunlit 1' ETOPO 2022 ridge)
    stops.push(this.makeTerrainStop());

    // 3. Latest Major Earthquake (USGS)
    const quakeStop = this.makeQuakeStop();
    if (quakeStop) stops.push(quakeStop);

    // 4. Active Cyclone (NASA EONET severeStorms)
    const stormStop = this.makeStormStop();
    if (stormStop) stops.push(stormStop);

    // 5. Active Volcano (NASA EONET volcanoes)
    const volcanoStop = this.makeVolcanoStop();
    if (volcanoStop) stops.push(volcanoStop);

    // 6. Polar Aurora Oval (NOAA SWPC OVATION — only when live OVATION grid is available)
    const auroraStop = this.makeAuroraStop();
    if (auroraStop) stops.push(auroraStop);

    // 7. Live Sun (3D Earth Crescent + Live Sun + NASA SDO AIA 193 Å)
    stops.push(this.makeSunStop());

    // Add sweeping orbital overview when no live-feed event stops (ISS/quake/storm/volcano/aurora) are ready yet
    const hasLiveFeedStop = stops.some((st) => st.id !== 'terrain' && st.id !== 'sun');
    if (!hasLiveFeedStop) {
      stops.push(this.makeOrbitFallbackStop());
    }

    return stops;
  }

  private makeIssStop(): BroadcastStop | null {
    const resolveIdx = () => (this.hooks.sats.ready ? this.hooks.sats.indexOf(ISS_NORAD) : -1);
    if (resolveIdx() < 0) return null;

    const analyzeIss = () => {
      const idx = resolveIdx();
      if (idx < 0) return null;
      const pos = this.hooks.sats.worldOf(idx);
      const vel = this.hooks.sats.velWorldOf(idx);
      const sunDir = this.hooks.getSunDir();
      const altKm = Math.max(0, (pos.length() - 1) * EARTH_RADIUS_KM);
      const spdKms = this.hooks.sats.velocityOf(idx);
      const ll = this.hooks.latLonOfWorld(pos);

      const isEclipsedAt = (p: Vector3) => {
        const ps = p.dot(sunDir);
        if (ps >= 0) return false;
        const perpSq = p.lengthSq() - ps * ps;
        return perpSq < 1.0;
      };
      const inShadow = isEclipsedAt(pos);

      // Estimate minutes to next sunrise/sunset along the osculating circular orbital plane
      const rMag = pos.length();
      const vDir = vel.lengthSq() > 1e-12 ? vel.clone().normalize() : new Vector3(0, 1, 0);
      const rUnit = pos.clone().normalize();
      const tUnit = vDir.addScaledVector(rUnit, -vDir.dot(rUnit)).normalize();
      const omega = (Math.PI * 2) / (92.9 * 60); // ~92.9 min ISS period (rad/s)
      const probe = new Vector3();
      let nextChangeMin = 45;
      for (let m = 1; m <= 93; m++) {
        const ang = omega * m * 60;
        probe.copy(rUnit).multiplyScalar(Math.cos(ang) * rMag).addScaledVector(tUnit, Math.sin(ang) * rMag);
        if (isEclipsedAt(probe) !== inShadow) {
          nextChangeMin = m;
          break;
        }
      }
      let sinceChangeMin = 99;
      for (let m = 1; m <= 6; m++) {
        const ang = -omega * m * 60;
        probe.copy(rUnit).multiplyScalar(Math.cos(ang) * rMag).addScaledVector(tUnit, Math.sin(ang) * rMag);
        if (isEclipsedAt(probe) !== inShadow) {
          sinceChangeMin = m;
          break;
        }
      }

      const nearSunrise = (inShadow && nextChangeMin <= 5) || (!inShadow && sinceChangeMin <= 5);
      const nearSunset = (!inShadow && nextChangeMin <= 5) || (inShadow && sinceChangeMin <= 5);
      return { pos, altKm, spdKms, ll, inShadow, nextChangeMin, nearSunrise, nearSunset };
    };

    const lastPos = new Vector3(1.06, 0, 0);

    return {
      id: 'iss',
      accent: '#f2b45a',
      holdSec: 22,
      apply: () => {
        const idx = resolveIdx();
        if (idx < 0) return;
        this.hooks.sats.setVisible(true);
        // Let SpacecraftManager load and render the 3D NASA ISS model cleanly without a selection circle overlay
        this.hooks.setHighlights({ quakeId: null, eventId: null, satIndex: -1 });
        this.hooks.setBroadcastSatIndex(idx);
        const pos = this.hooks.sats.worldOf(idx);
        lastPos.copy(pos);
        const spec = MODEL_SPECS.iss;
        const az = this.hooks.sunlitAzimuth(pos) - 0.18;
        const view: View = {
          kind: 'target',
          get: () => {
            const cur = resolveIdx();
            if (cur >= 0) {
              this.hooks.setBroadcastSatIndex(cur);
              lastPos.copy(this.hooks.sats.worldOf(cur));
            }
            return lastPos;
          },
          az,
          el: 0.18,
          dist: spec.rideDist,
          minDist: spec.minDist,
          maxDist: 6,
          label: String(ISS_NORAD),
        };
        this.hooks.rig.flyTo(view, 5.8);
        const drift: CinematicDrift = {
          az: 0.032,
          elWave: { base: 0.18, amp: 0.06, speed: 0.16, t: 0 },
        };
        this.hooks.rig.cinematicDrift = drift;
      },
      info: () => {
        const s = trb();
        const a = analyzeIss();
        if (!a) {
          return {
            id: 'iss',
            category: s.catIss,
            accent: '#f2b45a',
            title: s.issDaylightTitle,
            summary: s.sunNoData,
            coords: '—',
            metrics: [],
            source: 'CelesTrak SGP4 · NASA ISS',
          };
        }
        const altStr = nf0.format(a.altKm);
        const spdStr = a.spdKms.toFixed(2);
        let title: string;
        let summary: string;
        let lightLabel: string;
        if (a.nearSunrise) {
          title = s.issSunriseTitle;
          summary = s.issSunriseSummary(altStr, spdStr);
          lightLabel = s.lightTerminator;
        } else if (a.nearSunset) {
          title = s.issSunsetTitle;
          summary = s.issSunsetSummary(altStr, spdStr);
          lightLabel = s.lightTerminator;
        } else if (!a.inShadow) {
          title = s.issDaylightTitle;
          summary = s.issDaylightSummary(altStr, spdStr, a.nextChangeMin);
          lightLabel = s.lightSunlit;
        } else {
          title = s.issNightTitle;
          summary = s.issNightSummary(altStr, spdStr, a.nextChangeMin);
          lightLabel = s.lightShadow;
        }
        return {
          id: 'iss',
          category: s.catIss,
          accent: '#f2b45a',
          title,
          summary,
          coords: latLon(a.ll.lat, a.ll.lon),
          altOrDist: `${altStr} km`,
          metrics: [
            { label: s.metricAlt, value: `${altStr} km` },
            { label: s.metricSpeed, value: `${spdStr} km/s` },
            { label: s.metricLight, value: lightLabel },
          ],
          source: 'CelesTrak SGP4 · NASA ISS',
        };
      },
    };
  }

  private pickBestRidge(): { ridge: RidgeSpec; sunElevDeg: number } {
    const sunDir = this.hooks.getSunDir();
    const theta = siderealAngle(clock.date());
    let best = RIDGES[0];
    let bestScore = -1e9;
    let bestElev = 0;

    for (const r of RIDGES) {
      const worldN = latLonToLocal(r.lat, r.lon, 1, new Vector3()).applyAxisAngle(Y_AXIS, theta).normalize();
      const elev = Math.asin(MathUtils.clamp(worldN.dot(sunDir), -1, 1)) / DEG;
      // Golden hour (4°..28°) gives the strongest 3D mountain shadows and alpenglow against the limb!
      let score: number;
      if (elev >= 3 && elev <= 30) score = 120 - Math.abs(elev - 14) * 2;
      else if (elev > 30) score = 85 - (elev - 30) * 0.4;
      else if (elev >= -6) score = 50 + elev * 5;
      else score = elev;
      // Gentle tie-breaker toward Himalaya/Caucasus 1' high-drama relief
      if (r.key === 'himalaya') score += 4;
      if (r.key === 'caucasus') score += 2;
      if (score > bestScore) {
        bestScore = score;
        best = r;
        bestElev = elev;
      }
    }
    return { ridge: best, sunElevDeg: bestElev };
  }

  private makeTerrainStop(): BroadcastStop {
    let activeRidge = this.pickBestRidge();
    return {
      id: 'terrain',
      accent: '#9cc8ff',
      holdSec: 21,
      apply: () => {
        activeRidge = this.pickBestRidge();
        this.hooks.setBroadcastSatIndex(-1);
        this.hooks.setHighlights({ quakeId: null, eventId: null, satIndex: -1 });
        const { ridge } = activeRidge;
        this.hooks.rig.flyTo(
          { kind: 'globe', lat: ridge.lat, lon: ridge.lon, dist: ridge.dist, hdg: ridge.hdg },
          6.2,
        );
        this.hooks.rig.cinematicDrift = {
          hdg: 1.4,
          lon: 0.012,
          zoom: -0.0018,
        };
      },
      info: () => {
        const s = trb();
        const { ridge } = activeRidge;
        const sunDir = this.hooks.getSunDir();
        const theta = siderealAngle(clock.date());
        const worldN = latLonToLocal(ridge.lat, ridge.lon, 1, new Vector3()).applyAxisAngle(Y_AXIS, theta).normalize();
        const elev = Math.asin(MathUtils.clamp(worldN.dot(sunDir), -1, 1)) / DEG;
        const sunState =
          elev >= 2 && elev <= 28
            ? s.sunGoldenHour
            : elev > 28
              ? s.sunDaylight
              : elev >= -8
                ? s.sunTwilight
                : s.sunNight;
        const meta = s.ridges[ridge.key];
        const ex = relief.exaggeration < 1.05 ? '1×' : `${relief.exaggeration.toFixed(1).replace(/\.0$/, '')}×`;
        return {
          id: 'terrain',
          category: s.catTerrain,
          accent: '#9cc8ff',
          title: meta.title,
          summary: s.ridgeSummary(meta.peak, nf0.format(ridge.elevM), sunState),
          coords: latLon(ridge.lat, ridge.lon),
          altOrDist: `${nf0.format(ridge.elevM)} m`,
          metrics: [
            { label: s.metricSummit, value: `${nf0.format(ridge.elevM)} m` },
            { label: s.metricRelief, value: ex },
            { label: s.metricSunElev, value: `${elev >= 0 ? '+' : ''}${elev.toFixed(0)}°` },
          ],
          source: 'NOAA ETOPO 2022 · 1′',
        };
      },
    };
  }

  private pickTopQuake(): Quake | null {
    const all = this.hooks.quakes.quakes;
    if (!all.length) return null;
    const now = clock.now();
    const visible = all.filter((q) => q.time <= now);
    const recent24 = visible.filter((q) => now - q.time < 24 * 3600_000);
    const pool = recent24.length ? recent24 : visible.length ? visible : all;
    return [...pool].sort((a, b) => b.mag - a.mag || b.time - a.time)[0] ?? null;
  }

  private makeQuakeStop(): BroadcastStop | null {
    const q0 = this.pickTopQuake();
    if (!q0) return null;
    let q = q0;
    return {
      id: 'quake',
      accent: '#ff6a3d',
      holdSec: 19,
      apply: () => {
        q = this.pickTopQuake() ?? q;
        this.hooks.quakes.setVisible(true);
        this.hooks.setBroadcastSatIndex(-1);
        this.hooks.setHighlights({ quakeId: q.id, eventId: null, satIndex: -1 });
        this.hooks.rig.flyTo({ kind: 'globe', lat: q.lat, lon: q.lon, dist: 1.54, hdg: 16 }, 5.6);
        this.hooks.rig.cinematicDrift = { lon: 0.16, hdg: 0.85, zoom: -0.002 };
      },
      info: () => {
        const s = trb();
        const depthWord = q.depth < 70 ? s.quakeShallowWord : q.depth > 300 ? s.quakeDeepWord : s.quakeMidWord;
        const agoText = ago(q.time);
        return {
          id: 'quake',
          category: s.catQuake,
          accent: '#ff6a3d',
          title: s.quakeTitle(q.mag.toFixed(1), q.place || '—'),
          summary: s.quakeSummary(nf0.format(q.depth), agoText, depthWord, q.tsunami > 0),
          coords: latLon(q.lat, q.lon),
          altOrDist: `M${q.mag.toFixed(1)} · ${nf0.format(q.depth)} km`,
          metrics: [
            { label: s.metricMag, value: `M${q.mag.toFixed(1)}` },
            { label: s.metricDepth, value: `${nf0.format(q.depth)} km` },
            { label: s.metricObserved, value: agoText },
          ],
          source: 'USGS Seismic Feed',
        };
      },
    };
  }

  private pickEvent(category: 'severeStorms' | 'volcanoes'): EonetEvent | null {
    const list = this.hooks.events.events.filter((e) => e.category === category && e.geometry.length > 0);
    if (!list.length) return null;
    return [...list].sort((a, b) => {
      const ta = Date.parse(a.geometry[a.geometry.length - 1].date);
      const tb = Date.parse(b.geometry[b.geometry.length - 1].date);
      if (category === 'severeStorms') {
        const ma = a.geometry[a.geometry.length - 1].magnitude ?? 0;
        const mb = b.geometry[b.geometry.length - 1].magnitude ?? 0;
        if (mb !== ma) return mb - ma;
      }
      return tb - ta;
    })[0];
  }

  private makeStormStop(): BroadcastStop | null {
    const ev0 = this.pickEvent('severeStorms');
    if (!ev0) return null;
    let ev = ev0;
    return {
      id: 'storm',
      accent: '#ff8a3d',
      holdSec: 20,
      apply: () => {
        ev = this.pickEvent('severeStorms') ?? ev;
        const g = ev.geometry[ev.geometry.length - 1];
        this.hooks.events.setVisible(true);
        this.hooks.setCloudsVisible(true);
        this.hooks.setBroadcastSatIndex(-1);
        this.hooks.setHighlights({ quakeId: null, eventId: ev.id, satIndex: -1 });
        this.hooks.rig.flyTo({ kind: 'globe', lat: g.lat, lon: g.lon, dist: 1.66, hdg: 350 }, 5.6);
        this.hooks.rig.cinematicDrift = { lon: 0.14, hdg: 0.75, zoom: -0.002 };
      },
      info: () => {
        const s = trb();
        const g = ev.geometry[ev.geometry.length - 1];
        const agoText = ago(Date.parse(g.date));
        const maxMag = ev.geometry.reduce((acc, pt) => Math.max(acc, pt.magnitude ?? 0), 0);
        const unit = g.unit ?? 'kts';
        const windText = maxMag > 0 ? `${nf0.format(maxMag)} ${unit}` : '';
        return {
          id: 'storm',
          category: s.catStorm,
          accent: '#ff8a3d',
          title: ev.title,
          summary: windText
            ? s.stormSummary(windText, ev.geometry.length, agoText)
            : s.stormNoWindSummary(ev.geometry.length, agoText),
          coords: latLon(g.lat, g.lon),
          altOrDist: windText || undefined,
          metrics: [
            ...(windText ? [{ label: s.metricWind, value: windText }] : []),
            { label: s.metricTrack, value: String(ev.geometry.length) },
            { label: s.metricObserved, value: agoText },
          ],
          source: 'NASA EONET · VIIRS Clouds',
        };
      },
    };
  }

  private makeVolcanoStop(): BroadcastStop | null {
    const ev0 = this.pickEvent('volcanoes');
    if (!ev0) return null;
    let ev = ev0;
    return {
      id: 'volcano',
      accent: '#ff7048',
      holdSec: 18,
      apply: () => {
        ev = this.pickEvent('volcanoes') ?? ev;
        const g = ev.geometry[ev.geometry.length - 1];
        this.hooks.events.setVisible(true);
        this.hooks.setBroadcastSatIndex(-1);
        this.hooks.setHighlights({ quakeId: null, eventId: ev.id, satIndex: -1 });
        this.hooks.rig.flyTo({ kind: 'globe', lat: g.lat, lon: g.lon, dist: 1.38, hdg: 24 }, 5.6);
        this.hooks.rig.cinematicDrift = { lon: 0.12, hdg: 1.1, zoom: -0.002 };
      },
      info: () => {
        const s = trb();
        const g = ev.geometry[ev.geometry.length - 1];
        const agoText = ago(Date.parse(g.date));
        return {
          id: 'volcano',
          category: s.catVolcano,
          accent: '#ff7048',
          title: ev.title,
          summary: s.volcanoSummary(agoText),
          coords: latLon(g.lat, g.lon),
          metrics: [
            { label: s.metricStatus, value: s.statusActive },
            { label: s.metricObserved, value: agoText },
          ],
          source: 'NASA EONET · GVP',
        };
      },
    };
  }

  private findAuroraPeak(): { lat: number; lon: number; prob: number; north: boolean } {
    const au = this.hooks.aurora;
    const sunDir = this.hooks.getSunDir();
    const theta = siderealAngle(clock.date());
    const ss = subSolarPoint(clock.date());
    let bestLat = au.maxNorth >= au.maxSouth ? 64 : -64;
    let bestLon = ((ss.lon + 180 + 180) % 360) - 180;
    let bestProb = Math.max(au.maxNorth, au.maxSouth);

    if (au.data) {
      const grid = au.data.grid;
      let peakNight = -1;
      const tmp = new Vector3();
      // Scan every 2 deg in lat/lon on the night side for peak visible aurora probability
      for (let latIdx = 15; latIdx < 166; latIdx += 2) {
        const lat = latIdx - 90;
        if (Math.abs(lat) < 42) continue;
        for (let lonIdx = 0; lonIdx < 360; lonIdx += 3) {
          const v = grid[latIdx * 360 + lonIdx];
          if (v <= peakNight) continue;
          const lon = lonIdx > 180 ? lonIdx - 360 : lonIdx;
          latLonToLocal(lat, lon, 1, tmp).applyAxisAngle(Y_AXIS, theta);
          if (tmp.dot(sunDir) < -0.04) {
            peakNight = v;
            bestLat = lat;
            bestLon = lon;
          }
        }
      }
      if (peakNight > 0) bestProb = peakNight;
    }

    return { lat: bestLat, lon: bestLon, prob: Math.round(bestProb), north: bestLat >= 0 };
  }

  private makeAuroraStop(): BroadcastStop | null {
    if (!this.hooks.aurora.data) return null;
    let peak = this.findAuroraPeak();
    return {
      id: 'aurora',
      accent: '#6ff0a8',
      holdSec: 20,
      apply: () => {
        peak = this.findAuroraPeak();
        this.hooks.aurora.setVisible(true);
        this.hooks.setBroadcastSatIndex(-1);
        this.hooks.setHighlights({ quakeId: null, eventId: null, satIndex: -1 });
        // Slightly equatorward of peak so the camera looks across the night limb through the glowing curtains
        const camLat = peak.north ? Math.min(68, Math.max(48, peak.lat - 4)) : Math.max(-68, Math.min(-48, peak.lat + 4));
        this.hooks.rig.flyTo({ kind: 'globe', lat: camLat, lon: peak.lon, dist: 1.68, hdg: peak.north ? 6 : 174 }, 6.0);
        this.hooks.rig.cinematicDrift = { lon: 0.25, hdg: 0.7, zoom: -0.0015 };
      },
      info: () => {
        const s = trb();
        const kp = feeds.kp.data?.at(-1);
        const wind = feeds.wind.data?.[0];
        const mag = feeds.mag.data?.[0];
        const kpText = kp ? ` · Kp ${nf1.format(kp.Kp)}` : '';
        const windText = wind ? ` · ${nf0.format(wind.speed)} km/s` : '';
        return {
          id: 'aurora',
          category: s.catAurora,
          accent: '#6ff0a8',
          title: s.auroraTitle(peak.north),
          summary: s.auroraSummary(peak.prob, kpText, windText),
          coords: latLon(peak.lat, peak.lon),
          altOrDist: `${peak.prob}%`,
          metrics: [
            { label: s.metricPeakChance, value: `${peak.prob}%` },
            ...(kp ? [{ label: s.metricKp, value: nf1.format(kp.Kp) }] : []),
            ...(wind ? [{ label: s.metricSolarWind, value: `${nf0.format(wind.speed)} km/s` }] : []),
            ...(mag ? [{ label: s.metricBz, value: `${mag.bz >= 0 ? '+' : ''}${nf1.format(mag.bz)} nT` }] : []),
          ],
          source: 'NOAA SWPC · OVATION',
        };
      },
    };
  }

  private makeSunStop(): BroadcastStop {
    return {
      id: 'sun',
      accent: '#ffb866',
      holdSec: 21,
      sdoImage: true,
      apply: () => {
        this.hooks.setBroadcastSatIndex(-1);
        this.hooks.setHighlights({ quakeId: null, eventId: null, satIndex: -1 });
        // Frame Earth's sunlit crescent atmosphere on the left with the gleaming 3D Sun rising on the right!
        const view: View = {
          kind: 'free',
          dist: 2.0,
          get: () => {
            const sun = this.hooks.getSunDir().clone().normalize();
            const side = new Vector3().crossVectors(Y_AXIS, sun);
            if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
            else side.normalize();
            const up = new Vector3().crossVectors(sun, side).normalize();
            // Gentle cinematic orbital drift along the limb
            const drift = Math.sin(this.sunPhase * 0.14) * 0.055;
            const pos = side
              .clone()
              .multiplyScalar(1.30 + drift)
              .addScaledVector(up, 0.22 + Math.cos(this.sunPhase * 0.11) * 0.03)
              .addScaledVector(sun, -1.48);
            // Look ~6 deg left of the Sun so the 3D Sun shines in the right third while Earth's sunlit rim fills the left
            const lookDir = sun
              .clone()
              .multiplyScalar(Math.cos(0.11))
              .addScaledVector(side, -Math.sin(0.11))
              .addScaledVector(up, -0.025)
              .normalize();
            return {
              pos,
              look: pos.clone().addScaledVector(lookDir, 2.0),
              up,
            };
          },
        };
        this.hooks.rig.flyTo(view, 6.2);
        this.hooks.rig.cinematicDrift = null;
      },
      info: () => {
        const s = trb();
        const xr = feeds.xrays.data?.at(-1);
        const wind = feeds.wind.data?.[0];
        const kp = feeds.kp.data?.at(-1);
        const sc = feeds.scales.data?.['0'];
        const ss = subSolarPoint(clock.date());
        const flareCls = xr ? flareClass(xr.flux) : '—';
        const windStr = wind ? nf0.format(wind.speed) : '—';
        const kpStr = kp ? nf1.format(kp.Kp) : '—';
        const summary = xr || wind || kp ? s.sunSummary(flareCls, windStr, kpStr) : s.sunNoData;
        return {
          id: 'sun',
          category: s.catSun,
          accent: '#ffb866',
          title: s.sunTitle,
          summary,
          coords: latLon(ss.lat, ss.lon),
          altOrDist: flareCls !== '—' ? `GOES ${flareCls}` : undefined,
          sdoImage: true,
          metrics: [
            { label: s.metricXray, value: flareCls },
            { label: s.metricSolarWind, value: wind ? `${windStr} km/s` : '—' },
            { label: s.metricKp, value: kpStr },
            ...(sc ? [{ label: s.metricScale, value: `R${sc.R.Scale}·S${sc.S.Scale}·G${sc.G.Scale}` }] : []),
          ],
          source: 'NASA SDO · NOAA GOES',
        };
      },
    };
  }

  private makeOrbitFallbackStop(): BroadcastStop {
    return {
      id: 'orbit',
      accent: '#9cc8ff',
      holdSec: 18,
      apply: () => {
        this.hooks.setBroadcastSatIndex(-1);
        this.hooks.setHighlights({ quakeId: null, eventId: null, satIndex: -1 });
        const ss = subSolarPoint(clock.date());
        this.hooks.rig.flyTo({ kind: 'globe', lat: 24, lon: ss.lon + 64, dist: 3.6, hdg: 0 }, 5.6);
        this.hooks.rig.cinematicDrift = { lon: 0.45, zoom: -0.002 };
      },
      info: () => {
        const s = trb();
        const ss = subSolarPoint(clock.date());
        const cnt = nf0.format(this.hooks.sats.metas.length);
        return {
          id: 'orbit',
          category: s.catOrbit,
          accent: '#9cc8ff',
          title: s.orbitTitle,
          summary: s.orbitSummary(cnt),
          coords: latLon(24, ((ss.lon + 64 + 540) % 360) - 180),
          metrics: [{ label: s.metricTracked, value: cnt }],
          source: 'CelesTrak GP · SGP4',
        };
      },
    };
  }
}

export function nadirLatLonOf(pos: Vector3, earthAngle: number) {
  return localToLatLon(pos.clone().applyAxisAngle(Y_AXIS, -earthAngle));
}
