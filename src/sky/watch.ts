/**
 * Sky-watch state: the chosen observer, its visible passes, local time zone and cloud forecast.
 * Pass prediction runs in the satellite worker on the same SGP4 elements the globe shows.
 */
import * as A from 'astronomy-engine';
import type { SatelliteLayer } from '../layers/satellites';
import { latLon } from '../ui/format';
import { getLang } from '../ui/i18n';
import { type Pass, sunAltitude } from './passes';
import { ObserverScene } from './scene';

/** ISS (Zarya), Tiangong (Tianhe core), Hubble. */
export const WATCH_IDS = [25544, 48274, 20580];
export const PASS_HOURS = 72;

export interface Place {
  name: string | null;
  sub: string | null;
  lat: number;
  lon: number;
  elevM: number;
  timezone: string | null;
  source: 'search' | 'click' | 'geo';
}

interface SiteWx {
  timezone: string | null;
  utcOffsetSec: number;
  hourly: [number, number][];
}

export class SkyWatch {
  place: Place | null = null;
  passes: Pass[] = [];
  status: 'idle' | 'waiting' | 'loading' | 'ready' = 'idle';
  wx: SiteWx | null = null;
  wxError: string | null = null;
  focus: Pass | null = null;
  scene = new ObserverScene();
  onChange: () => void = () => {};
  private calcFrom = 0;
  private placeSeq = 0;

  constructor(private sats: SatelliteLayer, private now: () => number) {}

  set(place: Place) {
    this.place = place;
    this.placeSeq++;
    const seq = this.placeSeq;
    this.passes = [];
    this.focus = null;
    this.wx = null;
    this.wxError = null;
    this.scene.setObserver(place.lat, place.lon, place.elevM / 1000);
    this.scene.setPasses([], null);
    this.compute();
    fetch(`/api/sitewx?lat=${place.lat}&lon=${place.lon}`)
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error ?? r.statusText);
        return j as SiteWx & { elevation: number };
      })
      .then((j) => {
        if (seq !== this.placeSeq) return;
        this.wx = j;
        if (!place.timezone && j.timezone) place.timezone = j.timezone;
        this.onChange();
      })
      .catch((e) => {
        if (seq !== this.placeSeq) return;
        this.wxError = String(e?.message ?? e);
        console.warn(`[sky] cloud forecast unavailable: ${this.wxError}`);
        this.onChange();
      });
    if (!place.name) this.nameIt(place, seq);
    this.onChange();
  }

  /** Name a clicked / located point by reverse geocoding (coordinates stay the fallback label). */
  nameIt(place: Place, seq = this.placeSeq) {
    fetch(`/api/reverse?lat=${place.lat}&lon=${place.lon}&lang=${getLang()}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((j) => {
        if (seq !== this.placeSeq || !j) return;
        place.name = j.name ?? j.admin ?? j.country ?? null;
        place.sub = [j.name ? j.admin : null, j.country].filter(Boolean).join(', ') || null;
        this.onChange();
      })
      .catch((e) => console.warn(`[sky] reverse geocoding failed: ${e?.message ?? e}`));
  }

  clear() {
    this.place = null;
    this.placeSeq++;
    this.passes = [];
    this.focus = null;
    this.status = 'idle';
    this.scene.clear();
    this.onChange();
  }

  compute() {
    const p = this.place;
    if (!p) return;
    if (!this.sats.ready) {
      this.status = 'waiting';
      return;
    }
    this.status = 'loading';
    const from = this.now();
    this.calcFrom = from;
    this.sats.requestPasses({ lat: p.lat, lon: p.lon, heightKm: p.elevM / 1000 }, WATCH_IDS, from, PASS_HOURS, (passes) => {
      this.passes = passes;
      this.status = 'ready';
      if (this.focus) this.focus = passes.find((x) => x.satId === this.focus!.satId && Math.abs(x.start.t - this.focus!.start.t) < 60_000) ?? null;
      this.scene.setPasses(passes, this.focus);
      this.onChange();
    });
    this.onChange();
  }

  /** Called every second: keep the 72 h window anchored to (simulated) now. */
  tick() {
    if (!this.place) return;
    if (this.status === 'waiting' && this.sats.ready) return this.compute();
    if (this.status !== 'ready') return;
    const now = this.now();
    if (now < this.calcFrom - 10 * 60_000 || now > this.calcFrom + 6 * 3600_000) this.compute();
  }

  setFocus(p: Pass | null) {
    this.focus = p;
    this.scene.setPasses(this.passes, p);
    this.onChange();
  }

  upcoming(now = this.now()) {
    return this.passes.filter((p) => p.end.t > now);
  }

  /** Hourly cloud cover (%) nearest to the given time, or null if no forecast covers it. */
  cloudAt(ms: number) {
    const h = this.wx?.hourly;
    if (!h?.length) return null;
    let best: [number, number] | null = null;
    for (const row of h) if (!best || Math.abs(row[0] - ms) < Math.abs(best[0] - ms)) best = row;
    return best && Math.abs(best[0] - ms) <= 90 * 60_000 && best[1] != null ? best[1] : null;
  }

  sunAlt(ms = this.now()) {
    const p = this.place!;
    return sunAltitude({ lat: p.lat, lon: p.lon, heightKm: p.elevM / 1000 }, ms);
  }

  moonAltAz(ms = this.now()) {
    const p = this.place!;
    const date = new Date(ms);
    const obs = new A.Observer(p.lat, p.lon, p.elevM);
    const eq = A.Equator(A.Body.Moon, date, obs, true, true);
    const hz = A.Horizon(date, obs, eq.ra, eq.dec, 'normal');
    return { alt: hz.altitude, az: hz.azimuth };
  }

  /** Local wall-clock formatter for this place (IANA zone when known, else the forecast's UTC offset). */
  localTime(ms: number, opts: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit', hour12: false }) {
    const loc = getLang() === 'az' ? 'az' : 'en-GB';
    const tz = this.place?.timezone;
    if (tz) {
      try {
        return new Intl.DateTimeFormat(loc, { ...opts, timeZone: tz }).format(ms);
      } catch {
        /* unknown zone name: fall through to the numeric offset */
      }
    }
    if (this.wx) return `${new Intl.DateTimeFormat(loc, { ...opts, timeZone: 'UTC' }).format(ms + this.wx.utcOffsetSec * 1000)}`;
    return `${new Intl.DateTimeFormat(loc, { ...opts, timeZone: 'UTC' }).format(ms)} UTC`;
  }

  /** Short label for the place. */
  label() {
    const p = this.place;
    if (!p) return '';
    return p.name ?? latLon(p.lat, p.lon);
  }
}
