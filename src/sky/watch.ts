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

/** Offset formatters per IANA zone (building one per frame for the sky HUD would be wasteful). */
const OFFSET_FMT = new Map<string, Intl.DateTimeFormat>();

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

  /** Wall-clock fields at this place: IANA zone when known, else the forecast's UTC offset, else UTC. */
  private wall(ms: number) {
    const tz = this.place?.timezone;
    let zone = 'UTC';
    let shift = 0;
    let utc = false;
    if (tz) zone = tz;
    else if (this.wx) shift = this.wx.utcOffsetSec * 1000;
    else utc = true;
    let parts: Intl.DateTimeFormatPart[];
    try {
      parts = new Intl.DateTimeFormat('en-US', {
        timeZone: zone,
        hourCycle: 'h23',
        weekday: 'short',
        year: 'numeric',
        month: 'numeric',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }).formatToParts(ms + shift);
    } catch {
      parts = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', hourCycle: 'h23', weekday: 'short', year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(ms);
      utc = true;
    }
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
    return {
      wd: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday')),
      d: Number(get('day')),
      m: Number(get('month')) - 1,
      hh: get('hour').padStart(2, '0'),
      mm: get('minute').padStart(2, '0'),
      ss: get('second').padStart(2, '0'),
      utc,
    };
  }

  /**
   * The place's UTC offset at an instant, e.g. "UTC+4", "UTC−3:30", "UTC+0". "UTC" when the zone is unknown: times are
   * then UTC and localTime() already says so.
   */
  zoneLabel(ms: number): string {
    const tz = this.place?.timezone;
    let offMin: number | null = null;
    if (tz) {
      let fmt = OFFSET_FMT.get(tz);
      if (!fmt) OFFSET_FMT.set(tz, (fmt = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'longOffset' })));
      const part = fmt.formatToParts(ms).find((p) => p.type === 'timeZoneName')?.value ?? '';
      const m = /(?:GMT|UTC)([+\-−])(\d{1,2})(?::?(\d{2}))?/.exec(part);
      offMin = part === 'GMT' || part === 'UTC' ? 0 : m ? (m[1] === '+' ? 1 : -1) * (Number(m[2]) * 60 + Number(m[3] ?? 0)) : null;
      if (offMin === null) throw new Error(`unparseable UTC offset "${part}" for ${tz}`);
    } else if (this.wx) offMin = Math.round(this.wx.utcOffsetSec / 60);
    if (offMin === null) return 'UTC';
    if (offMin === 0) return 'UTC+0';
    const a = Math.abs(offMin);
    return `UTC${offMin > 0 ? '+' : '−'}${Math.floor(a / 60)}${a % 60 ? `:${String(a % 60).padStart(2, '0')}` : ''}`;
  }

  /** Local time at this place in the active language. `style`: 'hm' | 'hms' | 'day' | 'dayhms'. */
  localTime(ms: number, style: 'hm' | 'hms' | 'day' | 'dayhms' = 'hm') {
    const w = this.wall(ms);
    const az = getLang() === 'az';
    const WD = az ? ['B.', 'B.e.', 'Ç.a.', 'Ç.', 'C.a.', 'C.', 'Ş.'] : ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const MO = az
      ? ['yan', 'fev', 'mar', 'apr', 'may', 'iyn', 'iyl', 'avq', 'sen', 'okt', 'noy', 'dek']
      : ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const hm = `${w.hh}:${w.mm}`;
    const sfx = w.utc ? ' UTC' : '';
    if (style === 'hm') return hm + sfx;
    if (style === 'hms') return `${hm}:${w.ss}${sfx}`;
    if (style === 'day') return `${WD[w.wd]} ${w.d} ${MO[w.m]}`;
    return `${WD[w.wd]} ${hm}:${w.ss}${sfx}`;
  }

  /** Short label for the place. */
  label() {
    const p = this.place;
    if (!p) return '';
    return p.name ?? latLon(p.lat, p.lon);
  }
}
