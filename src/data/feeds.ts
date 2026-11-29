/**
 * Client side of the live-data gateway: polling, freshness and honest status per feed.
 * A feed is never filled with invented values. On failure the UI shows the error (or "stale since …"
 * when the gateway is serving the last good copy).
 */
export interface FeedStatus {
  name: string;
  label: string;
  source: string;
  ok: boolean;
  stale: boolean;
  fetchedAt: number | null; // upstream fetch time reported by the gateway
  error: string | null;
  loading: boolean;
}

type Listener<T> = (data: T, status: FeedStatus) => void;

/**
 * Background tabs don't poll: a scheduled refresh that comes due while the page is hidden waits, and every waiting
 * feed refreshes once when the page is shown again (no network or battery spent on a view nobody sees).
 */
const waitingForVisible = new Set<{ refresh(): unknown }>();
if (typeof document !== 'undefined')
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    const due = [...waitingForVisible];
    waitingForVisible.clear();
    for (const f of due) void f.refresh();
  });
const wrappers = new WeakMap<() => unknown, { refresh(): unknown }>();
/** Wrap a periodic job (e.g. a setInterval body) so it runs now if visible, else once when the page is shown. */
export function whenVisible(fn: () => unknown): () => void {
  let w = wrappers.get(fn);
  if (!w) wrappers.set(fn, (w = { refresh: fn }));
  const job = w;
  return () => {
    if (document.hidden) waitingForVisible.add(job);
    else void fn();
  };
}

export class Feed<T> {
  data: T | null = null;
  status: FeedStatus;
  private listeners = new Set<Listener<T>>();
  private timer = 0;
  private enabled = false;

  constructor(
    public name: string,
    label: string,
    source: string,
    private intervalMs: number,
    private parse: (r: Response) => Promise<T> = (r) => r.json(),
  ) {
    this.status = { name, label, source, ok: false, stale: false, fetchedAt: null, error: null, loading: false };
  }

  on(fn: Listener<T>) {
    this.listeners.add(fn);
    if (this.data) fn(this.data, this.status);
    return () => this.listeners.delete(fn);
  }

  start() {
    this.enabled = true;
    void this.refresh();
    return this;
  }

  stop() {
    this.enabled = false;
    clearTimeout(this.timer);
    waitingForVisible.delete(this);
  }

  get isEnabled() {
    return this.enabled;
  }

  private inflight = false;

  async refresh() {
    clearTimeout(this.timer);
    if (this.inflight) return; // one polling loop per feed
    this.inflight = true;
    this.status.loading = true;
    statusBus.emit();
    let offline = false;
    try {
      let r: Response;
      try {
        r = await fetch(`/api/${this.name}`);
      } catch {
        // No HTTP answer for this feed. Only call the whole data service down when its health check fails too;
        // otherwise this one feed failed on its own (blocked, reset, timed out) and only this feed says so.
        offline = !(await server.probe());
        throw new Error(offline ? SERVER_OFFLINE : FEED_NETWORK);
      }
      server.setReachable(true);
      if (!r.ok) {
        const body = await r.json().catch(() => ({}));
        throw new Error(body.error ?? `${r.status} ${r.statusText}`);
      }
      const data = await this.parse(r);
      this.data = data;
      this.status.ok = true;
      this.status.stale = r.headers.get('X-Stale') === '1';
      this.status.fetchedAt = Number(r.headers.get('X-Fetched-At')) || null;
      const upErr = r.headers.get('X-Upstream-Error');
      this.status.error = upErr ? decodeURIComponent(upErr) : null;
      for (const l of this.listeners) l(data, this.status);
    } catch (e: any) {
      this.status.ok = this.data !== null;
      this.status.error = String(e?.message ?? e);
      if (offline) server.setReachable(false);
      else console.warn(`[feed] ${this.name}: ${this.status.error}`);
    } finally {
      this.status.loading = false;
      this.inflight = false;
      statusBus.emit();
      // Back off on failure (the gateway also rate-limits retries upstream).
      // While the server is down, retry every 10 s so everything recovers as soon as it is back.
      const wait = offline ? 10_000 : this.status.error && !this.data ? Math.min(this.intervalMs, 60_000) : this.intervalMs;
      clearTimeout(this.timer);
      if (this.enabled) this.timer = window.setTimeout(() => this.scheduled(), wait);
    }
  }

  /** A timed refresh: deferred to the next time the page is visible if it is hidden now. */
  private scheduled() {
    if (!this.enabled) return;
    if (document.hidden) waitingForVisible.add(this);
    else void this.refresh();
  }
}

class Bus {
  private l = new Set<() => void>();
  on(fn: () => void) {
    this.l.add(fn);
    return () => this.l.delete(fn);
  }
  emit() {
    for (const f of this.l) f();
  }
}
export const statusBus = new Bus();

export const SERVER_OFFLINE = 'server offline';
/** This feed's request got no HTTP answer while the data service itself is up. */
export const FEED_NETWORK = 'feed network error';

/** Whether the live-data service answers at all (checked with /api/health, never inferred from one feed). */
class ServerState {
  reachable = true;
  private probing: Promise<boolean> | null = null;
  /** One shared health check at a time; true when the service answers. */
  probe(): Promise<boolean> {
    this.probing ??= fetch('/api/health', { cache: 'no-store' })
      .then((r) => r.ok, () => false)
      .finally(() => setTimeout(() => (this.probing = null), 2000));
    return this.probing;
  }
  private l = new Set<(up: boolean) => void>();
  on(fn: (up: boolean) => void) {
    this.l.add(fn);
    return () => this.l.delete(fn);
  }
  setReachable(up: boolean) {
    if (up === this.reachable) return;
    this.reachable = up;
    if (!up) console.warn('[feed] data server unreachable; retrying every 10 s');
    for (const f of this.l) f(up);
    // Server is back: refresh every feed that failed while it was gone.
    if (up) for (const f of Object.values(feeds)) if (f.status.error === SERVER_OFFLINE && f.isEnabled) void f.refresh();
  }
}
export const server = new ServerState();

// ---- Typed payloads -----------------------------------------------------
export interface Quake {
  id: string;
  mag: number;
  place: string;
  time: number;
  tsunami: number;
  alert: string | null;
  sig: number;
  felt: number | null;
  url: string;
  lon: number;
  lat: number;
  depth: number;
}
export interface EonetEvent {
  id: string;
  title: string;
  category: string;
  categoryTitle: string;
  source: string | null;
  geometry: { date: string; lon: number; lat: number; magnitude: number | null; unit: string | null }[];
}
export interface AuroraGrid {
  observed: string;
  forecast: string;
  width: number;
  height: number;
  grid: number[];
}
export interface Launch {
  id: string;
  name: string;
  net: string;
  windowStart: string;
  status: string;
  statusName: string;
  provider: string;
  rocket: string;
  mission: string | null;
  missionType: string | null;
  orbit: string | null;
  description: string | null;
  pad: string;
  location: string;
  lat: number | null;
  lon: number | null;
  image: string | null;
  webcast: boolean;
  probability: number | null;
}
export interface Article {
  id: number;
  title: string;
  url: string;
  site: string;
  published: string;
  image: string;
  summary: string;
}
export interface Astronaut {
  id: number;
  name: string;
  agency: string;
  nationality: string | null;
  image: string | null;
  lastFlight: string | null;
  firstFlight: string | null;
  flights: number;
  timeInSpace: string | null;
}
export interface Neo {
  des: string;
  name: string;
  date: string;
  distAu: number;
  vRel: number;
  h: number | null;
  diameter: number | null;
}
/** Geocentric ICRF samples: times (Unix ms UTC) and x, y, z (km), vx, vy, vz (km/s) per sample. */
export interface TrackData {
  t: number[];
  pv: number[];
}
/** One of this week's Earth close approaches (JPL CAD) with its real trajectory (JPL Horizons). */
export interface Flyby {
  des: string;
  name: string;
  orbitId: string;
  ca: number;
  caSigma: string;
  distAu: number;
  distMinAu: number;
  distMaxAu: number;
  vRel: number;
  vInf: number;
  h: number | null;
  diameter: number | null;
  diameterSigma: number | null;
  track: TrackData | null;
  error: string | null;
}
export interface DeepCraft {
  id: 'soho' | 'dscovr' | 'jwst';
  point: 'L1' | 'L2';
  track: TrackData | null;
  coverage: [number, number] | null;
  note: string | null;
  error: string | null;
}
export type AircraftRow = [string, string, string, number, number, number, number, number, number];

const MIN = 60_000;
export const feeds = {
  tle: new Feed<string>('tle', 'Satellite orbits', 'CelesTrak GP · active', 30 * MIN, (r) => r.text()),
  quakes: new Feed<{ generated: number; features: Quake[] }>('quakes', 'Earthquakes', 'USGS · M2.5+ past 7 days', MIN),
  events: new Feed<{ events: EonetEvent[] }>('events', 'Natural events', 'NASA EONET', 10 * MIN),
  aurora: new Feed<AuroraGrid>('aurora', 'Aurora forecast', 'NOAA SWPC · OVATION', 5 * MIN),
  kp: new Feed<{ time_tag: string; Kp: number }[]>('kp', 'Planetary K-index', 'NOAA SWPC', 10 * MIN),
  wind: new Feed<{ t: string; speed: number; density: number; temp: number }[]>('wind', 'Solar wind plasma', 'NOAA SWPC · RTSW', MIN),
  mag: new Feed<{ t: string; bt: number; bz: number }[]>('mag', 'Interplanetary field', 'NOAA SWPC · RTSW', MIN),
  xrays: new Feed<{ t: string; flux: number }[]>('xrays', 'Solar X-ray flux', 'NOAA GOES', MIN),
  flares: new Feed<any[]>('flares', 'Solar flares (7 d)', 'NOAA GOES', 5 * MIN),
  scales: new Feed<Record<string, any>>('scales', 'NOAA space weather scales', 'NOAA SWPC', 5 * MIN),
  news: new Feed<Article[]>('news', 'Spaceflight news', 'Spaceflight News API', 5 * MIN),
  launches: new Feed<Launch[]>('launches', 'Upcoming launches', 'The Space Devs · LL2', 30 * MIN),
  crew: new Feed<Astronaut[]>('crew', 'People in space', 'The Space Devs · LL2', 60 * MIN),
  neo: new Feed<Neo[]>('neo', 'Asteroid close approaches', 'NASA JPL SBDB', 60 * MIN),
  flybys: new Feed<{ generated: number; window: [number, number]; objects: Flyby[] }>('flybys', 'Asteroid flyby trajectories', 'NASA JPL SBDB CAD + Horizons', 60 * MIN),
  deep: new Feed<{ generated: number; crafts: DeepCraft[] }>('deep', 'SOHO · DSCOVR · JWST orbits', 'NASA JPL Horizons', 6 * 60 * MIN),
  aircraft: new Feed<{ time: number; states: AircraftRow[] }>('aircraft', 'Aircraft in flight', 'OpenSky Network', 15 * MIN),
};
export type FeedName = keyof typeof feeds;
