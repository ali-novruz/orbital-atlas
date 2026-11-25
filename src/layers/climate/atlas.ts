/**
 * Climate & Biogeography Atlas controller:
 *  - Owns Köppen-Geiger overlay, Natural Zones / Biomes overlay, Global Winds & Cells layer,
 *    and the 3D pulsing probe pin for live Open-Meteo weather + 12-month ERA5 climatogram.
 *  - Handles gateway requests (/api/climate, /api/reverse) with race-free AbortController.
 *  - Keeps base overlays mutually non-muddy (switching between Köppen & Biomes cleanly) while
 *    allowing Global Winds & Cells to layer seamlessly over either.
 */
import type { UpstreamCode } from '../../ui/upstream-msg';
import {
  AdditiveBlending,
  DataTexture,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  RingGeometry,
  SphereGeometry,
  Vector3,
} from 'three';
import { latLonToLocal } from '../../astro/astro';
import { relief } from '../../globe/relief';
import { getLang } from '../../ui/i18n';
import type { FrameCtx, Layer, Pick } from '../types';
import {
  BIOME_BY_ID,
  BIOMES,
  KOPPEN_BY_ID,
  KOPPEN_CLASSES,
  type BiomeInfo,
  type KoppenClass,
  type KoppenGroup,
} from './catalog';
import { ThematicOverlayLayer } from './surface-overlay';
import { GlobalWindsLayer } from './winds';

export interface LiveWeatherData {
  time: string;
  timezone: string | null;
  timezoneAbbrev: string | null;
  utcOffsetSec: number;
  elevation: number | null;
  temperatureC: number | null;
  apparentTempC: number | null;
  humidityPct: number | null;
  precipitationMm: number | null;
  rainMm: number | null;
  snowfallCm: number | null;
  weatherCode: number | null;
  isDay: boolean | null;
  cloudCoverPct: number | null;
  pressureMslHpa: number | null;
  surfacePressureHpa: number | null;
  windSpeedKmh: number | null;
  windDirDeg: number | null;
  windGustsKmh: number | null;
}

export interface MonthlyNormalData {
  month: number;
  tMean: number;
  tMax: number;
  tMin: number;
  precipMm: number;
}

export interface ClimateNormalsData {
  period: string;
  years: number;
  elevation: number | null;
  months: MonthlyNormalData[];
  annualTempC: number;
  annualPrecipMm: number;
  tempRangeC: number;
  wettestMonth: number;
  driestMonth: number;
}

export interface ClimateApiResponse {
  lat: number;
  lon: number;
  fetchedAt: number;
  stale: boolean;
  cache: { current: string; normals: string };
  current: LiveWeatherData | null;
  normals: ClimateNormalsData | null;
  errors: { current: string | null; normals: string | null } | null;
  /** Why a field is null: 'quota' (HTTP 429), 'unreachable' or 'upstream' (see src/ui/upstream-msg.ts). */
  codes: { current: UpstreamCode | null; normals: UpstreamCode | null };
  /** When a quota window ends (epoch ms), per field. */
  retryAt: { current: number | null; normals: number | null };
}

export interface ClimateProbeState {
  lat: number;
  lon: number;
  placeName: string | null;
  placeSub: string | null;
  loading: boolean;
  error: string | null;
  /** Classified reasons per field when the whole request failed (both live weather and normals). */
  errorCodes: { current: UpstreamCode | null; normals: UpstreamCode | null } | null;
  errorRetryAt: { current: number | null; normals: number | null } | null;
  api: ClimateApiResponse | null;
  koppen: KoppenClass | null;
  biome: BiomeInfo | null;
  elevationM: number | null;
}

export class ClimateAtlas {
  koppen: ThematicOverlayLayer;
  biomes: ThematicOverlayLayer;
  winds: GlobalWindsLayer;

  /** When active, single clicks on Earth probe live weather & climatogram directly. */
  probeMode = false;
  probe: ClimateProbeState | null = null;

  // Legend filter states
  koppenGroupFilter: KoppenGroup | null = null;
  koppenClassFilter: number | null = null;
  biomeFilter: number | null = null;

  // 3D probe pin group (attached to earth.group)
  pinGroup = new Group();
  private pinDot: Mesh;
  private pinRing: Mesh;
  private pinRingMat: MeshBasicMaterial;
  private pinLocal = new Vector3();

  private ctrl: AbortController | null = null;
  private ctx: FrameCtx | null = null;
  onChange: (() => void) | null = null;

  constructor() {
    this.koppen = new ThematicOverlayLayer(
      'koppen',
      '/assets/koppen_1991_2020.png',
      KOPPEN_CLASSES.map((c) => ({ id: c.id, color: c.color })),
      0.58,
      3,
    );
    this.biomes = new ThematicOverlayLayer(
      'biomes',
      '/assets/biomes_2017.png',
      BIOMES.map((b) => ({ id: b.id, color: b.color })),
      0.60,
      3,
    );
    this.winds = new GlobalWindsLayer();

    this.pinGroup.visible = false;
    this.pinDot = new Mesh(
      new SphereGeometry(0.0055, 16, 12),
      new MeshBasicMaterial({ color: 0x7ef5ff, depthTest: true }),
    );
    this.pinRingMat = new MeshBasicMaterial({
      color: 0x7ef5ff,
      transparent: true,
      opacity: 0.85,
      side: DoubleSide,
      blending: AdditiveBlending,
      depthWrite: false,
    });
    this.pinRing = new Mesh(new RingGeometry(0.009, 0.014, 32), this.pinRingMat);
    this.pinDot.renderOrder = 12;
    this.pinRing.renderOrder = 12;
    this.pinGroup.add(this.pinDot, this.pinRing);
  }

  get groups() {
    return [this.koppen.group, this.biomes.group, this.winds.group, this.pinGroup];
  }

  get layers(): Layer[] {
    return [this.koppen, this.biomes, this.winds];
  }

  get anyOverlayVisible() {
    return this.koppen.visible || this.biomes.visible || this.winds.visible;
  }

  setHeightMap(tex: DataTexture) {
    this.koppen.setHeightMap(tex);
    this.biomes.setHeightMap(tex);
    this.winds.setHeightMap(tex);
  }

  /** Desired visibility: a toggle whose load resolves after a newer toggle must not override it. */
  readonly want = { koppen: false, biomes: false };

  async setKoppenVisible(on: boolean) {
    this.want.koppen = on;
    if (on) {
      // Mutually exclusive thematic surface base so colors never overlap muddily
      this.want.biomes = false;
      if (this.biomes.visible) this.biomes.setVisible(false);
      await this.koppen.ensure();
      if (!this.want.koppen) return;
    }
    this.koppen.setVisible(on);
    this.onChange?.();
  }

  async setBiomesVisible(on: boolean) {
    this.want.biomes = on;
    if (on) {
      this.want.koppen = false;
      if (this.koppen.visible) this.koppen.setVisible(false);
      await this.biomes.ensure();
      if (!this.want.biomes) return;
    }
    this.biomes.setVisible(on);
    this.onChange?.();
  }

  setWindsVisible(on: boolean) {
    this.winds.setVisible(on);
    this.onChange?.();
  }

  setKoppenFilter(group: KoppenGroup | null, classId: number | null) {
    this.koppenGroupFilter = group;
    this.koppenClassFilter = classId;
    if (classId !== null) {
      this.koppen.applyFilter(null, classId);
    } else if (group !== null) {
      const ids = new Set(KOPPEN_CLASSES.filter((c) => c.group === group).map((c) => c.id));
      this.koppen.applyFilter(ids, null);
    } else {
      this.koppen.applyFilter(null, null);
    }
    this.onChange?.();
  }

  setBiomeFilter(biomeId: number | null) {
    this.biomeFilter = biomeId;
    this.biomes.applyFilter(null, biomeId);
    this.onChange?.();
  }

  /** Probe any geographic point on Earth: samples Köppen + Biome rasters and fetches live Open-Meteo data. */
  async probePoint(lat: number, lon: number, labelOverride?: { name: string; sub?: string }): Promise<ClimateProbeState> {
    this.ctrl?.abort();
    const ctrl = new AbortController();
    this.ctrl = ctrl;

    // Ensure rasters are loaded so Köppen & Biome classification is instant even if overlays were off
    const ensureRasters = Promise.allSettled([this.koppen.ensure(), this.biomes.ensure()]);

    const elevM = relief.hasElevation ? relief.elevationAt(lat, lon) : null;
    const state: ClimateProbeState = {
      lat,
      lon,
      placeName: labelOverride?.name ?? null,
      placeSub: labelOverride?.sub ?? null,
      loading: true,
      error: null,
      errorCodes: null,
      errorRetryAt: null,
      api: null,
      koppen: this.koppen.status === 'ready' ? (KOPPEN_BY_ID.get(this.koppen.sampleAt(lat, lon)) ?? null) : null,
      biome: this.biomes.status === 'ready' ? (BIOME_BY_ID.get(this.biomes.sampleAt(lat, lon)) ?? null) : null,
      elevationM: elevM,
    };
    this.probe = state;
    this.placePin(lat, lon);
    this.onChange?.();

    // Update raster classification as soon as both PNGs are decoded
    void ensureRasters.then(() => {
      if (this.probe !== state) return;
      state.koppen = KOPPEN_BY_ID.get(this.koppen.sampleAt(lat, lon)) ?? null;
      state.biome = BIOME_BY_ID.get(this.biomes.sampleAt(lat, lon)) ?? null;
      this.onChange?.();
    });

    // Reverse geocode name (if not already given by preset)
    if (!labelOverride?.name) {
      const lang = getLang();
      void fetch(`/api/reverse?lat=${lat.toFixed(3)}&lon=${lon.toFixed(3)}&lang=${lang}`, { signal: ctrl.signal })
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => {
          if (!j || this.probe !== state) return;
          const parts = [j.name, j.admin, j.country].filter(Boolean);
          if (parts.length) {
            state.placeName = parts[0];
            state.placeSub = parts.slice(1).join(' · ') || null;
            this.onChange?.();
          }
        })
        .catch(() => {});
    }

    // Fetch live Open-Meteo current weather + 10-year ERA5 12-month normals
    try {
      const res = await fetch(`/api/climate?lat=${lat.toFixed(3)}&lon=${lon.toFixed(3)}`, { signal: ctrl.signal });
      const body = await res.json();
      if (this.probe !== state) return state;
      if (!res.ok) {
        state.errorCodes = body?.codes ?? null;
        state.errorRetryAt = body?.retryAt ?? null;
        throw new Error(body?.error || `${res.status} ${res.statusText}`);
      }
      state.api = body as ClimateApiResponse;
      if (state.elevationM == null) {
        state.elevationM = state.api.current?.elevation ?? state.api.normals?.elevation ?? null;
      }
      state.loading = false;
      state.error = null;
      state.errorCodes = null;
      state.errorRetryAt = null;
      this.onChange?.();
    } catch (e: any) {
      if (ctrl.signal.aborted || this.probe !== state) return state;
      state.loading = false;
      state.error = String(e?.message ?? e);
      this.onChange?.();
    }
    return state;
  }

  clearProbe() {
    this.ctrl?.abort();
    this.probe = null;
    this.pinGroup.visible = false;
    this.onChange?.();
  }

  probePick(): Pick | null {
    if (!this.probe) return null;
    const p = this.probe;
    return {
      kind: 'climate',
      id: `climate:${p.lat.toFixed(2)},${p.lon.toFixed(2)}`,
      data: p,
      world: () => {
        const m = this.ctx?.earthMatrix;
        const v = latLonToLocal(p.lat, p.lon, relief.markerR(p.lat, p.lon, 1.006));
        return m ? v.applyMatrix4(m) : v;
      },
    };
  }

  private placePin(lat: number, lon: number) {
    const r = relief.markerR(lat, lon, 1.005);
    latLonToLocal(lat, lon, r, this.pinLocal);
    this.pinGroup.position.copy(this.pinLocal);
    this.pinGroup.lookAt(this.pinLocal.clone().multiplyScalar(2));
    this.pinGroup.visible = true;
  }

  update(ctx: FrameCtx) {
    this.ctx = ctx;
    if (this.pinGroup.visible && this.probe) {
      // Keep pin cleanly above terrain & animate subtle pulse ring
      const r = relief.markerR(this.probe.lat, this.probe.lon, 1.005);
      latLonToLocal(this.probe.lat, this.probe.lon, r, this.pinLocal);
      this.pinGroup.position.copy(this.pinLocal);
      this.pinGroup.lookAt(this.pinLocal.clone().multiplyScalar(2));
      const alt = Math.max(0.05, ctx.camera.position.length() - 1);
      const s = Math.min(2.6, Math.max(0.45, alt * 0.65));
      this.pinDot.scale.setScalar(s);
      const pulse = (ctx.t * 0.85) % 1;
      this.pinRing.scale.setScalar(s * (0.9 + pulse * 1.9));
      this.pinRingMat.opacity = (1 - pulse) * 0.78;
    }
  }
}
