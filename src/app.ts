/**
 * ORBITAL ATLAS application: wires renderer, sky, Earth, live layers, camera, UI and sound.
 */
import { Matrix4, Texture, TextureLoader, Timer, Vector3 } from 'three';
import { DEG, localToLatLon, moonState, precessionMatrix, siderealAngle, subSolarPoint, sunVector } from './astro/astro';
import { sound } from './audio/sound';
import { clock } from './core/clock';
import { Renderer } from './core/renderer';
import { CameraRig, type View } from './core/rig';
import { feeds, server, statusBus, type EonetEvent, type FeedName, type Quake } from './data/feeds';
import { Atmosphere } from './globe/atmosphere';
import { Earth } from './globe/earth';
import { AircraftLayer } from './layers/aircraft';
import { AuroraLayer } from './layers/aurora';
import { EventLayer } from './layers/events';
import { LaunchLayer, type PadGroup } from './layers/launches';
import { QuakeLayer } from './layers/quakes';
import { SAT_GROUPS, SatelliteLayer, type SatState } from './layers/satellites';
import type { FrameCtx, Layer, Pick } from './layers/types';
import { toScreen } from './layers/types';
import { Moon, Sun } from './space/bodies';
import { Sky, type Constellation, type StarCatalog } from './space/sky';
import { h, ICONS, svgIcon } from './ui/dom';
import { ago, nf0, utcClock, utcDate } from './ui/format';
import { eventCategoryLabel, feedInfo, getLang, onLangChange, satGroupLabel, setLang, tr, type Lang } from './ui/i18n';
import { Panel, titleCase } from './ui/panel';
import { Timeline } from './ui/timeline';

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

function loadTex(loader: TextureLoader, url: string): Promise<Texture> {
  return new Promise((resolve, reject) => loader.load(url, resolve, undefined, () => reject(new Error(`Could not load ${url}`))));
}
async function loadJson<T>(url: string): Promise<T> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Could not load ${url} (${r.status})`);
  return r.json();
}

export class App {
  R: Renderer;
  rig: CameraRig;
  earth!: Earth;
  atmosphere!: Atmosphere;
  sky!: Sky;
  sun!: Sun;
  moon!: Moon;
  quakes = new QuakeLayer();
  events = new EventLayer();
  aurora = new AuroraLayer();
  launches = new LaunchLayer();
  sats = new SatelliteLayer();
  aircraft = new AircraftLayer();
  layers: Layer[] = [];
  panel!: Panel;
  timeline = new Timeline();
  selection: Pick | null = null;
  following: Pick | null = null;
  ctx: FrameCtx;
  private timer = new Timer();
  private sunDir = new Vector3(1, 0, 0);
  private moonPos = new Vector3();
  private ui = document.getElementById('ui')!;
  private labelsEl = h('div.labels');
  private tooltip = h('div.tooltip.glass');
  private toasts = h('div.toasts', { 'aria-live': 'polite' });
  private clockT = h('span.num');
  private clockD = h('span.num');
  private liveDot = h('span.live-dot', {}, tr().statusLive);
  private ticker = h('a.ticker', { target: '_blank', rel: 'noopener' });
  private sources = h('div.sources.glass', { role: 'dialog', 'aria-label': tr().sourcesAria });
  private rail = h('nav.rail.glass', { 'aria-label': tr().layersAria });
  private labelPool = new Map<string, HTMLElement>();
  private seenQuakes = new Set<string>();
  private lastHover = 0;
  private constellationsOn = false;
  private cloudsUserOff = false;
  private touring = false;
  private tourTimer = 0;
  private tourBtn!: HTMLButtonElement;
  private soundBtn!: HTMLButtonElement;
  private currentNewsItem: { title: string; site: string; published: string; url: string } | null = null;
  private bootEl!: HTMLElement;
  private bootSub!: HTMLElement;
  private bootFeeds = h('div.feeds');
  private bootBar = h('i');

  constructor(canvas: HTMLCanvasElement) {
    this.R = new Renderer(canvas);
    this.rig = new CameraRig(this.R.camera, canvas);
    this.ctx = {
      date: new Date(),
      now: Date.now(),
      t: 0,
      dt: 0,
      camera: this.R.camera,
      earthMatrix: new Matrix4(),
      sunDir: this.sunDir,
      width: innerWidth,
      height: innerHeight,
    };
  }

  // ---------------------------------------------------------------- boot ----
  async start() {
    this.buildBoot();
    const loader = new TextureLoader();
    const res = this.R.maxTexture >= 8192 ? '8k' : '4k';
    let done = 0;
    const total = 9;
    const step = <T>(p: Promise<T>) =>
      p.then((v) => {
        done++;
        this.bootBar.style.width = `${(done / total) * 60}%`;
        return v;
      });
    const [day, lights, normal, ocean, landSoft, skyTex, moonTex, stars, consts] = await Promise.all([
      step(loadTex(loader, `/assets/earth_day_${res}.jpg`)),
      step(loadTex(loader, `/assets/earth_lights_${res}.jpg`)),
      step(loadTex(loader, `/assets/earth_normal_${res}.jpg`)),
      step(loadTex(loader, `/assets/earth_ocean_${res}.png`)),
      step(loadTex(loader, '/assets/earth_landsoft.png')),
      step(loadTex(loader, `/assets/sky_${res}.jpg`)),
      step(loadTex(loader, '/assets/moon_4k.jpg')),
      step(loadJson<StarCatalog>('/assets/stars.json')),
      step(loadJson<Constellation[]>('/assets/constellations.json')),
    ]);

    this.earth = new Earth({ day, lights, normal, ocean, landSoft }, this.R.renderer);
    this.atmosphere = new Atmosphere();
    this.sky = new Sky(skyTex, stars, consts, this.R.renderer.getPixelRatio());
    this.sun = new Sun();
    this.moon = new Moon(moonTex);
    this.earth.group.add(this.quakes.group, this.events.group, this.aurora.group, this.launches.group, this.aircraft.group);
    this.sats.earthGroup = this.earth.group;
    this.R.scene.add(this.sky.group, this.sun.mesh, this.earth.group, this.atmosphere.mesh, this.moon.group, this.sats.group);
    this.layers = [this.quakes, this.events, this.aurora, this.launches, this.aircraft, this.sats];

    this.wireFeeds();
    this.buildUI();
    this.bindInput();
    // Pre-compile all shaders so the first frames don't hitch.
    this.R.renderer.compile(this.R.scene, this.R.camera);

    const params = new URLSearchParams(location.search);
    if (params.has('t')) clock.jumpTo(Date.parse(params.get('t')!));
    const ss = subSolarPoint(clock.date());
    // Opening shot: start far out over the day/night line, then descend.
    const startView: View = { kind: 'globe', lat: 16, lon: ss.lon + 58, dist: 4.5 };
    if (params.has('lat')) {
      startView.lat = Number(params.get('lat'));
      startView.lon = Number(params.get('lon'));
      startView.dist = Number(params.get('dist') ?? 3.2);
    }
    const intro = !reducedMotion && !params.has('nointro');
    this.rig.set(intro ? { ...startView, dist: 30, lon: startView.lon - 55 } : { ...startView });
    this.loop();

    this.bootBar.style.width = '100%';
    await new Promise((r) => setTimeout(r, intro ? 700 : 0));
    this.bootEl.classList.add('done');
    if (intro) {
      this.rig.flyTo(startView, 7);
      setTimeout(() => document.body.classList.remove('hide-ui'), 4200);
    } else document.body.classList.remove('hide-ui');
    setTimeout(() => this.bootEl.remove(), 1600);
    (window as any).__atlas = this;
  }

  private buildBoot() {
    document.body.classList.add('hide-ui');
    this.bootSub = h('p', {}, tr().bootSubtitle);
    this.bootEl = h(
      'div.boot',
      { role: 'status' },
      h(
        'div.inner',
        {},
        h('h1', {}, 'Orbital Atlas'),
        this.bootSub,
        h('div.bar', {}, this.bootBar),
        this.bootFeeds,
      ),
    );
    document.body.append(this.bootEl);
    const draw = () => {
      if (!this.bootEl.isConnected) return;
      this.bootSub.textContent = tr().bootSubtitle;
      this.bootFeeds.replaceChildren(
        ...Object.values(feeds)
          .filter((f) => f.name !== 'aircraft')
          .map((f) => {
            const s = f.status;
            const cls = s.ok ? 'ok' : s.error ? 'bad' : 'wait';
            return h(`span.${cls}`, { title: s.error ?? '' }, feedInfo(f.name as FeedName).label);
          }),
      );
    };
    statusBus.on(draw);
    onLangChange(draw);
    draw();
  }

  // ---------------------------------------------------------------- data ----
  private wireFeeds() {
    feeds.quakes.on((d) => {
      this.quakes.setData(d.features);
      this.timeline.quakes = this.quakes.quakes;
      this.announceQuakes(d.features);
      this.refreshRail();
    });
    feeds.events.on((d) => {
      this.events.setData(d.events);
      this.refreshRail();
    });
    feeds.aurora.on((d) => {
      this.aurora.setData(d);
      this.refreshRail();
    });
    feeds.launches.on((d) => {
      this.launches.setData(d, Date.now());
      this.timeline.launches = d;
      this.refreshRail();
    });
    feeds.tle.on((txt) => {
      if (this.sats.metas.length === 0) this.sats.load(txt, () => clock.now());
    });
    this.sats.onReady = () => this.refreshRail();
    clock.on(() => this.sats.invalidate());
    feeds.aircraft.on((d) => {
      this.aircraft.setData(d);
      this.refreshRail();
    });
    feeds.news.on((d) => this.setTicker(d));
    feeds.wind.on((d) => d[0] && sound.setSolarWind(d[0].speed));
    statusBus.on(() => this.refreshSources());

    for (const f of Object.values(feeds)) if (f.name !== 'aircraft') f.start();
    // Clouds: a live texture, refreshed hourly.
    const loadClouds = () =>
      new TextureLoader().load(
        `/api/clouds?ts=${Date.now()}`,
        (t) => {
          const wasOff = this.cloudsUserOff;
          this.earth.setClouds(t, this.R.renderer);
          if (wasOff) this.earth.setCloudsVisible(false);
          this.refreshRail();
        },
        undefined,
        () => console.warn('[clouds] live cloud map unavailable'),
      );
    loadClouds();
    setInterval(loadClouds, 60 * 60_000);
    // If the data server was down, pick up clouds again as soon as it answers.
    server.on((up) => up && !this.earth.cloudMaterial.uniforms.cloudMap.value && loadClouds());
  }

  private announceQuakes(list: Quake[]) {
    const first = this.seenQuakes.size === 0;
    const fresh = list.filter((q) => !this.seenQuakes.has(q.id));
    for (const q of list) this.seenQuakes.add(q.id);
    if (first || !clock.live) return;
    for (const q of fresh.sort((a, b) => a.time - b.time)) {
      if (Date.now() - q.time > 3 * 3600_000) continue;
      sound.quake(q.mag);
      if (q.mag >= 4.5) this.toast(tr().quakeToastTitle(q.mag.toFixed(1)), q.place ?? '', () => this.selectQuake(q));
    }
  }

  private setTicker(items: { title: string; site: string; published: string; url: string }[]) {
    let i = 0;
    const show = () => {
      const a = items[i % items.length];
      if (!a) return;
      this.currentNewsItem = a;
      this.ticker.replaceChildren(h('b', {}, a.site), ` · ${a.title}`);
      this.ticker.title = `${a.title} — ${ago(Date.parse(a.published))}`;
      (this.ticker as HTMLAnchorElement).href = a.url;
      i++;
    };
    show();
    clearInterval((this as any)._tick);
    (this as any)._tick = setInterval(show, 12_000);
  }

  // ------------------------------------------------------------------ UI ----
  private buildUI() {
    const input = h('input', {
      type: 'search',
      autocomplete: 'off',
      spellcheck: 'false',
    }) as HTMLInputElement;
    const results = h('div.results.glass', { role: 'listbox' });
    let active = 0;
    let items: { label: string; kind: string; go: () => void }[] = [];
    const renderResults = () => {
      results.replaceChildren(
        ...(items.length
          ? items.map((it, i) =>
              h(
                `button${i === active ? '.active' : ''}`,
                {
                  role: 'option',
                  onclick: () => {
                    it.go();
                    input.value = '';
                    results.classList.remove('open');
                    input.blur();
                  },
                },
                h('span', {}, it.label),
                h('span.k', {}, it.kind),
              ),
            )
          : [h('div.empty', {}, input.value ? tr().searchEmpty : '')]),
      );
      results.classList.toggle('open', input.value.length > 0);
    };
    input.addEventListener('input', () => {
      items = this.search(input.value);
      active = 0;
      renderResults();
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') active = Math.min(active + 1, items.length - 1);
      else if (e.key === 'ArrowUp') active = Math.max(active - 1, 0);
      else if (e.key === 'Enter' && items[active]) {
        items[active].go();
        input.value = '';
        input.blur();
      } else if (e.key === 'Escape') input.blur();
      else return;
      e.preventDefault();
      renderResults();
    });
    input.addEventListener('blur', () => setTimeout(() => results.classList.remove('open'), 150));
    const search = h('div.search', {}, svgIcon(ICONS.search), input, h('kbd', {}, '/'), results);

    this.soundBtn = h('button.iconbtn', { 'aria-pressed': 'false' }, svgIcon(ICONS.mute, 16)) as HTMLButtonElement;
    this.soundBtn.onclick = async () => {
      const on = await sound.toggle();
      this.soundBtn.setAttribute('aria-pressed', String(on));
      this.soundBtn.replaceChildren(svgIcon(on ? ICONS.sound : ICONS.mute, 16));
    };
    this.tourBtn = h('button.iconbtn', { 'aria-pressed': 'false' }, svgIcon(ICONS.tour, 16)) as HTMLButtonElement;
    this.tourBtn.onclick = () => (this.touring ? this.stopTour() : this.startTour());
    const srcBtn = h('button.iconbtn', {}, svgIcon(ICONS.sources, 16)) as HTMLButtonElement;
    srcBtn.onclick = () => this.sources.classList.toggle('open');
    const hideBtn = h('button.iconbtn.hide-btn', {}, svgIcon(ICONS.hide, 16)) as HTMLButtonElement;
    const layersBtn = h('button.iconbtn.mobile-only', {}, svgIcon(ICONS.layers, 16)) as HTMLButtonElement;
    layersBtn.onclick = () => document.body.classList.toggle('show-rail');
    hideBtn.onclick = () => this.toggleChrome();

    const langBtns: [Lang, HTMLButtonElement][] = (['az', 'en'] as const).map((code) => {
      const b = h('button', {
        type: 'button',
        'aria-pressed': String(getLang() === code),
        onclick: () => {
          setLang(code);
          sound.tick();
        },
      }, code.toUpperCase()) as HTMLButtonElement;
      return [code, b];
    });
    const langSwitch = h('div.lang-switch', { role: 'group' }, ...langBtns.map(([, b]) => b));

    const brandSub = h('p');
    const applyLocale = () => {
      const s = tr();
      brandSub.textContent = s.brandSubtitle;
      input.placeholder = s.searchPlaceholder;
      input.setAttribute('aria-label', s.searchAria);
      this.soundBtn.setAttribute('aria-label', s.btnSoundAria);
      this.soundBtn.title = s.btnSoundTitle;
      this.tourBtn.setAttribute('aria-label', s.btnTourAria);
      this.tourBtn.title = s.btnTourTitle;
      srcBtn.setAttribute('aria-label', s.btnSourcesAria);
      srcBtn.title = s.btnSourcesTitle;
      hideBtn.setAttribute('aria-label', s.btnHideAria);
      hideBtn.title = s.btnHideTitle;
      layersBtn.setAttribute('aria-label', s.btnLayersAria);
      layersBtn.title = s.btnLayersTitle;
      langSwitch.setAttribute('aria-label', s.langSwitchAria);
      for (const [code, b] of langBtns) b.setAttribute('aria-pressed', String(getLang() === code));
      this.rail.setAttribute('aria-label', s.layersAria);
      this.sources.setAttribute('aria-label', s.sourcesAria);
      if (this.currentNewsItem) this.ticker.title = `${this.currentNewsItem.title} — ${ago(Date.parse(this.currentNewsItem.published))}`;
      if (input.value) {
        items = this.search(input.value);
        renderResults();
      }
      for (const el of this.labelPool.values()) el.remove();
      this.labelPool.clear();
      this.refreshRail();
      this.refreshSources();
    };

    const top = h(
      'header.topbar',
      {},
      h('div.mark', {}, h('h1', {}, 'Orbital ', h('b', {}, 'Atlas')), brandSub),
      h('div.spacer'),
      search,
      layersBtn,
      this.tourBtn,
      this.soundBtn,
      srcBtn,
      langSwitch,
      hideBtn,
      h('div.clock', {}, h('div.t.num', {}, this.clockT, h('small', {}, 'UTC')), h('div.d', {}, this.clockD, this.liveDot)),
    );

    this.panel = new Panel({
      flyToLatLon: (lat, lon, dist) => this.flyToLatLon(lat, lon, dist),
      follow: (p) => this.toggleFollow(p),
      isFollowing: (p) => this.following?.id === p.id,
      clearSelection: () => this.select(null),
      selectLaunchPad: (key) => {
        const pad = this.launches.pads.find((p) => p.key === key);
        if (pad) this.select(this.padPick(pad));
      },
      satWorld: (i) => this.sats.worldOf(i),
      satSpeed: (i) => this.sats.velocityOf(i),
      quakeById: (id) => this.quakes.quakes.find((q) => q.id === id),
      selectQuake: (q) => this.selectQuake(q),
      selectSatelliteById: (id) => {
        const i = this.sats.indexOf(id);
        if (i >= 0) this.select(this.satPick(i));
        return i >= 0;
      },
      aurora: () => ({ north: this.aurora.maxNorth, south: this.aurora.maxSouth, observed: this.aurora.data?.observed ?? null }),
      sunDir: () => this.sunDir,
    });

    this.timeline.onPickQuake = (q) => this.selectQuake(q);
    this.timeline.onScrub = () => this.stopTour();

    this.timeline.slot.replaceWith(this.ticker);
    const offline = h('div.offline-banner.glass', { role: 'alert', hidden: true });
    const syncOffline = (up: boolean) => {
      offline.hidden = up;
      offline.textContent = tr().serverOffline;
    };
    server.on(syncOffline);
    syncOffline(server.reachable);
    this.ui.append(top, this.rail, this.panel.el, this.timeline.el, this.toasts, this.sources, offline);
    document.body.append(this.labelsEl, this.tooltip);
    applyLocale();
    onLangChange(applyLocale);
    setInterval(() => this.panel.tick(), 1000);
  }

  private railState = {
    satsOpen: false,
  };

  refreshRail() {
    if (!this.panel) return;
    const s = tr();
    const rows: HTMLElement[] = [h('h2', {}, s.layersHeading)];
    const layerRow = (opts: {
      label: string;
      color: string;
      on: boolean;
      meta: string;
      err?: string | null;
      toggle: () => void;
      key?: string;
      expand?: () => void;
    }) => {
      const b = h(
        'button.layer',
        { 'aria-pressed': String(opts.on), style: `--c:${opts.color}`, title: opts.err ?? (opts.key ? s.toggleLayerKey(opts.key) : '') },
        h('span.sw'),
        h('span.name', {}, opts.label),
        h(`span.meta.num${opts.err ? '.err' : ''}`, {}, opts.err ? s.metaUnavailable : opts.meta),
      );
      b.onclick = (e) => {
        if (opts.expand && (e as MouseEvent).altKey) return opts.expand();
        opts.toggle();
        sound.tick();
        this.refreshRail();
      };
      return b;
    };
    const st = (n: keyof typeof feeds) => (feeds[n].data ? null : feeds[n].status.error);

    const satCount = this.sats.metas.length;
    rows.push(
      layerRow({
        label: s.layerSatellites,
        color: '#a9d8ff',
        on: this.sats.visible,
        meta: satCount ? nf0.format(satCount) : '…',
        err: st('tle'),
        key: '1',
        toggle: () => this.sats.setVisible(!this.sats.visible),
      }),
    );
    if (satCount) {
      const sub = h(`div.sub${this.railState.satsOpen ? '.open' : ''}`);
      SAT_GROUPS.forEach((g, i) => {
        if (!this.sats.counts[i]) return;
        const b = h(
          'button.layer',
          { 'aria-pressed': String(this.sats.groupVisible[i]), style: `--c:${g.color}` },
          h('span.sw'),
          h('span.name', {}, satGroupLabel(g.id, g.label)),
          h('span.meta.num', {}, nf0.format(this.sats.counts[i])),
        );
        b.onclick = () => {
          this.sats.setGroupVisible(i, !this.sats.groupVisible[i]);
          this.refreshRail();
        };
        sub.append(b);
      });
      const more = h('button', { style: 'margin:0 0 4px 36px;color:var(--ink-3);font-size:12px', 'aria-expanded': String(this.railState.satsOpen) }, this.railState.satsOpen ? s.hideGroups : s.showGroups);
      more.onclick = () => {
        this.railState.satsOpen = !this.railState.satsOpen;
        this.refreshRail();
      };
      rows.push(more, sub);
    }
    const qn = this.quakes.quakes.length;
    rows.push(
      layerRow({ label: s.layerQuakes, color: '#ff6a3d', on: this.quakes.visible, meta: qn ? nf0.format(qn) : '…', err: st('quakes'), key: '2', toggle: () => this.quakes.setVisible(!this.quakes.visible) }),
    );
    const en = this.events.events.length;
    rows.push(
      layerRow({ label: s.layerEvents, color: '#ff8a3d', on: this.events.visible, meta: en ? nf0.format(en) : '…', err: st('events'), key: '3', toggle: () => this.events.setVisible(!this.events.visible) }),
    );
    rows.push(
      layerRow({
        label: s.layerAurora,
        color: '#6ff0a8',
        on: this.aurora.visible,
        meta: this.aurora.data ? s.metaMaxPct(Math.max(this.aurora.maxNorth, this.aurora.maxSouth)) : '…',
        err: st('aurora'),
        key: '4',
        toggle: () => this.aurora.setVisible(!this.aurora.visible),
      }),
    );
    rows.push(
      layerRow({ label: s.layerLaunches, color: '#f2b45a', on: this.launches.visible, meta: this.launches.pads.length ? String(this.launches.pads.length) : '…', err: st('launches'), key: '5', toggle: () => this.launches.setVisible(!this.launches.visible) }),
    );
    rows.push(
      layerRow({
        label: s.layerAircraft,
        color: '#8ff0d8',
        on: this.aircraft.visible,
        meta: this.aircraft.rows.length ? nf0.format(this.aircraft.rows.length) : feeds.aircraft.status.loading ? s.metaLoading : s.metaOff,
        err: this.aircraft.visible ? st('aircraft') : null,
        key: '6',
        toggle: () => {
          const v = !this.aircraft.visible;
          this.aircraft.setVisible(v);
          if (v && !feeds.aircraft.data) feeds.aircraft.start();
        },
      }),
    );
    rows.push(
      layerRow({
        label: s.layerClouds,
        color: '#e6eef8',
        on: this.earth.clouds.visible,
        meta: s.metaLive,
        key: '7',
        toggle: () => {
          this.cloudsUserOff = this.earth.clouds.visible;
          this.earth.setCloudsVisible(!this.earth.clouds.visible);
        },
      }),
    );
    rows.push(
      layerRow({
        label: s.layerConstellations,
        color: '#7f9ccc',
        on: this.constellationsOn,
        meta: '88',
        key: '8',
        toggle: () => {
          this.constellationsOn = !this.constellationsOn;
          this.sky.constellations.visible = this.constellationsOn;
        },
      }),
    );
    this.rail.replaceChildren(...rows);
  }

  private refreshSources() {
    const t = tr();
    const rows = Object.values(feeds).map((f) => {
      const s = f.status;
      const fi = feedInfo(f.name as FeedName);
      const color = s.ok ? (s.stale || s.error ? '#f2b45a' : '#6ff0a8') : s.error ? '#ff6a5a' : '#6b7a90';
      const age = s.fetchedAt ? ago(s.fetchedAt) : s.loading ? t.metaLoading : f.name === 'aircraft' && !f.data ? t.sourceOffUntilEnabled : '—';
      return h(
        'tr',
        {},
        h('td', {}, h('span.dot', { style: `background:${color}` }), h('span', {}, fi.label), h('div.muted', { style: 'font-size:11px;margin-left:15px' }, fi.source)),
        h('td.num', { title: s.error ?? '' }, s.error && !s.ok ? t.sourceError : s.stale ? t.sourceStale(age) : age),
      );
    });
    this.sources.replaceChildren(
      h('div.row', {}, h('p.title.sm', { style: 'margin:0 0 8px' }, t.sourcesTitle), h('button.iconbtn', { 'aria-label': t.btnCloseAria, style: 'width:28px;height:28px', onclick: () => this.sources.classList.remove('open') }, svgIcon(ICONS.close))),
      h('table', {}, h('tbody', {}, ...rows)),
      h('p.muted', { style: 'font-size:11.5px;margin:10px 0 0' }, t.sourcesAttribution),
    );
  }

  private toast(title: string, body: string, onClick?: () => void) {
    const t = h('div.toast.glass', { role: 'status' }, h('span.tt', {}, title), h('span.dim', {}, body));
    if (onClick) {
      t.style.cursor = 'pointer';
      t.onclick = onClick;
    }
    this.toasts.prepend(t);
    while (this.toasts.childElementCount > 3) this.toasts.lastElementChild!.remove();
    setTimeout(() => {
      t.classList.add('out');
      setTimeout(() => t.remove(), 450);
    }, 7000);
  }

  private toggleChrome() {
    this.ui.style.opacity = this.ui.style.opacity === '0' ? '' : '0';
    this.ui.style.pointerEvents = this.ui.style.opacity === '0' ? 'none' : '';
    this.labelsEl.style.opacity = this.ui.style.opacity;
  }

  // ------------------------------------------------------------- search ----
  private search(q: string) {
    const t = tr();
    const s = q.trim().toLowerCase();
    if (!s) return [];
    const out: { label: string; kind: string; go: () => void }[] = [];
    if ('moon'.startsWith(s) || 'ay'.startsWith(s)) out.push({ label: t.theMoon, kind: t.searchKindBody, go: () => this.select(this.moonPick()) });
    for (const r of this.sats.findByName(s, 6)) out.push({ label: r.meta.name, kind: t.searchKindSatellite(r.meta.id), go: () => this.select(this.satPick(r.index)) });
    const words = (txt: string) => txt.toLowerCase().split(/[^a-z0-9]+/);
    const hit = (txt: string) => words(txt).some((w) => w.startsWith(s)) || (s.includes(' ') && txt.toLowerCase().includes(s));
    const quakes = this.quakes.quakes.filter((qk) => qk.place && hit(qk.place)).sort((a, b) => b.mag - a.mag);
    for (const qk of quakes.slice(0, 5)) out.push({ label: `M${qk.mag.toFixed(1)} · ${qk.place}`, kind: t.searchKindEarthquake, go: () => this.selectQuake(qk) });
    for (const e of this.events.events) {
      if (out.length > 14) break;
      if (hit(e.title)) out.push({ label: e.title, kind: eventCategoryLabel(e.category), go: () => this.selectEvent(e) });
    }
    for (const p of this.launches.pads) {
      if (out.length > 16) break;
      const l = p.launches[0];
      if ([l.name, l.location, l.mission ?? ''].some((x) => x.toLowerCase().includes(s)))
        out.push({ label: l.mission ?? l.name, kind: t.searchKindLaunch, go: () => this.select(this.padPick(p)) });
    }
    return out;
  }

  // ----------------------------------------------------------- selection ----
  private satPick(index: number): Pick {
    return { kind: 'satellite', id: String(this.sats.metas[index].id), data: { meta: this.sats.metas[index], index } satisfies SatState, world: () => this.sats.worldOf(index) };
  }

  private padPick(p: PadGroup): Pick {
    const ctx = this.ctx;
    return {
      kind: 'launch',
      id: p.key,
      data: p,
      world: () => latLonWorld(p.lat, p.lon, 1.0079, ctx.earthMatrix),
    };
  }

  private moonPick(): Pick {
    return { kind: 'moon', id: 'moon', data: null, world: () => this.moonPos.clone() };
  }

  selectQuake(q: Quake) {
    this.select({ kind: 'quake', id: q.id, data: q, world: () => latLonWorld(q.lat, q.lon, 1.0072, this.ctx.earthMatrix) });
  }

  selectEvent(e: EonetEvent) {
    const g = e.geometry[e.geometry.length - 1];
    this.select({ kind: 'event', id: e.id, data: e, world: () => latLonWorld(g.lat, g.lon, 1.0078, this.ctx.earthMatrix) });
  }

  select(p: Pick | null, fly = true) {
    this.selection = p;
    this.quakes.select(p?.kind === 'quake' ? p.id : null);
    this.events.select(p?.kind === 'event' ? p.id : null);
    this.launches.select(p?.kind === 'launch' ? p.id : null);
    this.aircraft.select(p?.kind === 'aircraft' ? p.id : null);
    this.sats.select(p?.kind === 'satellite' ? (p.data as SatState).index : -1);
    if (this.following && (!p || p.id !== this.following.id)) this.following = null;
    this.panel.show(p);
    this.tooltip.classList.remove('on');
    if (p) sound.select();
    if (!p && this.rig.view.kind === 'target') {
      // Leaving a close-up (Moon / ride-along): come home to the globe.
      const ss = subSolarPoint(clock.date());
      this.rig.flyTo({ kind: 'globe', lat: 16, lon: ss.lon + 58, dist: 3.4 }, 3.5);
      return;
    }
    if (!p || !fly) return;
    if (p.kind === 'satellite') {
      const w = p.world();
      const alt = w.length() - 1;
      if (alt > 2) this.rig.flyTo({ kind: 'globe', ...this.latLonOfWorld(w), dist: Math.min(w.length() * 1.6, 40) });
      else this.rig.flyTo({ kind: 'globe', ...this.latLonOfWorld(w), dist: Math.max(1.6, 1 + alt * 6) });
    } else if (p.kind === 'moon') {
      this.rig.flyTo({ kind: 'target', get: () => this.moonPos, az: 0.4, el: -1.2, dist: 1.25, minDist: 0.4, maxDist: 20 }, 4.5);
    } else {
      const ll = this.latLonOfWorld(p.world());
      this.rig.flyTo({ kind: 'globe', lat: ll.lat, lon: ll.lon, dist: p.kind === 'aircraft' ? 1.25 : p.kind === 'launch' ? 1.45 : 1.75 });
    }
  }

  toggleFollow(p: Pick) {
    if (this.following?.id === p.id) {
      this.following = null;
      const ll = this.latLonOfWorld(p.world());
      this.rig.flyTo({ kind: 'globe', lat: ll.lat, lon: ll.lon, dist: 2.2 }, 2.5);
      return;
    }
    this.following = p;
    const w = p.world();
    const alt = w.length() - 1;
    this.rig.flyTo(
      { kind: 'target', get: () => p.world(), az: Math.PI * 0.85, el: 0.42, dist: Math.max(0.045, alt * 0.55), minDist: 0.01, maxDist: 6, label: p.id },
      3.2,
    );
  }

  private latLonOfWorld(w: Vector3) {
    const theta = siderealAngle(clock.date());
    return localToLatLon(w.clone().applyAxisAngle(new Vector3(0, 1, 0), -theta));
  }

  flyToLatLon(lat: number, lon: number, dist = 1.8) {
    this.rig.flyTo({ kind: 'globe', lat, lon, dist });
  }

  // ---------------------------------------------------------------- tour ----
  private startTour() {
    const stops: { title: () => string; body: () => string; go: () => void; hold: number }[] = [];
    const iss = this.sats.metas.findIndex((m) => m.id === 25544);
    if (iss >= 0) {
      stops.push({
        title: () => tr().tourIssTitle,
        body: () => tr().tourIssBody(nf0.format((this.sats.worldOf(iss).length() - 1) * 6371), this.sats.velocityOf(iss).toFixed(2)),
        go: () => {
          const p = this.satPick(iss);
          this.select(p, false);
          this.toggleFollow(p);
        },
        hold: 16,
      });
    }
    const day = this.quakes.quakes.filter((q) => Date.now() - q.time < 86400_000).sort((a, b) => b.mag - a.mag)[0];
    if (day) stops.push({ title: () => tr().quakeToastTitle(day.mag.toFixed(1)), body: () => `${day.place} · ${ago(day.time)}`, go: () => this.selectQuake(day), hold: 11 });
    for (const st of this.events.events.filter((e) => e.category === 'severeStorms').slice(0, 2)) {
      const g = st.geometry[st.geometry.length - 1];
      stops.push({ title: () => st.title, body: () => tr().tourStormBody(String(g.magnitude ?? ''), g.unit ?? '', ago(Date.parse(g.date))), go: () => this.selectEvent(st), hold: 11 });
    }
    if (this.aurora.data) {
      const north = this.aurora.maxNorth >= this.aurora.maxSouth;
      const ss = subSolarPoint(clock.date());
      stops.push({
        title: () => tr().tourAuroraTitle(north),
        body: () => tr().tourAuroraBody(Math.max(this.aurora.maxNorth, this.aurora.maxSouth)),
        go: () => {
          this.select(null, false);
          this.rig.flyTo({ kind: 'globe', lat: north ? 58 : -60, lon: ss.lon + 180, dist: 1.9 }, 4);
        },
        hold: 12,
      });
    }
    const pad = this.launches.pads.slice().sort((a, b) => Date.parse(a.launches[0].net) - Date.parse(b.launches[0].net))[0];
    if (pad) stops.push({ title: () => pad.launches[0].mission ?? pad.launches[0].name, body: () => `${pad.launches[0].location}`, go: () => this.select(this.padPick(pad)), hold: 10 });
    stops.push({
      title: () => tr().tourSwarmTitle,
      body: () => tr().tourSwarmBody(nf0.format(this.sats.metas.length)),
      go: () => {
        this.select(null, false);
        this.rig.flyTo({ kind: 'globe', lat: 30, lon: subSolarPoint(clock.date()).lon + 75, dist: 4.6 }, 4);
      },
      hold: 10,
    });
    if (!stops.length) return;
    this.touring = true;
    this.tourBtn.setAttribute('aria-pressed', 'true');
    this.tourBtn.replaceChildren(svgIcon(ICONS.stop, 16));
    let i = 0;
    const next = () => {
      if (!this.touring) return;
      const s = stops[i % stops.length];
      this.following = null;
      s.go();
      this.toast(s.title(), s.body());
      i++;
      this.tourTimer = window.setTimeout(next, s.hold * 1000);
    };
    next();
  }

  private stopTour() {
    if (!this.touring) return;
    this.touring = false;
    clearTimeout(this.tourTimer);
    this.tourBtn.setAttribute('aria-pressed', 'false');
    this.tourBtn.replaceChildren(svgIcon(ICONS.tour, 16));
  }

  // --------------------------------------------------------------- input ----
  private bindInput() {
    const canvas = this.R.renderer.domElement;
    this.rig.onUserInput = () => {
      if (this.touring) this.stopTour();
      if (this.following && this.rig.view.kind !== 'target') this.following = null;
    };
    this.rig.onClick = (x, y) => {
      const hit = this.pickAt(x, y, 14);
      if (hit) {
        if (hit.kind === 'satellite') this.select(hit, false);
        else this.select(hit);
      } else if (this.selection) this.select(null, false);
    };
    this.rig.onHover = (x, y) => {
      const now = performance.now();
      if (now - this.lastHover < 40) return;
      this.lastHover = now;
      const hit = this.pickAt(x, y, 10);
      this.sats.hover(hit?.kind === 'satellite' ? (hit.data as SatState).index : -1);
      canvas.classList.toggle('pointing', !!hit);
      if (hit) {
        this.tooltip.replaceChildren(...this.tooltipFor(hit));
        this.tooltip.style.left = `${x}px`;
        this.tooltip.style.top = `${y}px`;
        this.tooltip.classList.add('on');
      } else this.tooltip.classList.remove('on');
    };
    canvas.addEventListener('pointerdown', () => canvas.classList.add('grabbing'));
    window.addEventListener('pointerup', () => canvas.classList.remove('grabbing'));
    canvas.addEventListener('pointerleave', () => this.tooltip.classList.remove('on'));

    window.addEventListener('keydown', (e) => {
      this.tooltip.classList.remove('on');
      const tag = (e.target as HTMLElement).tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      const k = e.key.toLowerCase();
      if (k === '/') {
        e.preventDefault();
        (document.querySelector('.search input') as HTMLInputElement)?.focus();
      } else if (k === 'escape') {
        if (this.sources.classList.contains('open')) {
          this.sources.classList.remove('open');
          return;
        }
        this.stopTour();
        if (this.following) this.toggleFollow(this.following);
        else this.select(null, false);
      } else if (k === 'l') clock.goLive();
      else if (k === 't') this.tourBtn.click();
      else if (k === 'm') this.soundBtn.click();
      else if (k === 'h') this.toggleChrome();
      else if (k === ' ') {
        e.preventDefault();
        clock.setRate(clock.rate === 0 ? 1 : 0);
      } else if (k >= '1' && k <= '8') {
        const btns = this.rail.querySelectorAll<HTMLButtonElement>(':scope > button.layer');
        btns[Number(k) - 1]?.click();
      } else if (k === '+' || k === '=') this.rig.zoomBy(0.8);
      else if (k === '-') this.rig.zoomBy(1.25);
    });
  }

  private pickAt(x: number, y: number, maxPx: number): Pick | null {
    let best: { pick: Pick; px: number } | null = null;
    for (const l of this.layers) {
      const r = l.pick?.(x, y, this.ctx, maxPx);
      if (r && (!best || r.px < best.px)) best = r;
    }
    // The Moon is a disc: pick within its apparent radius.
    const ms = toScreen(this.moonPos, this.ctx);
    if (ms) {
      const d = Math.hypot(ms.x - x, ms.y - y);
      const rPx = (Moon.RADIUS / this.moonPos.distanceTo(this.R.camera.position)) * (innerHeight / 2) / Math.tan((this.R.camera.fov * DEG) / 2);
      if (d < Math.max(rPx, 8) && (!best || d - rPx < best.px)) best = { pick: this.moonPick(), px: d - rPx };
    }
    return best?.pick ?? null;
  }

  private tooltipFor(p: Pick): (HTMLElement | string)[] {
    const s = tr();
    if (p.kind === 'satellite') {
      const { meta, index } = p.data as SatState;
      const alt = (this.sats.worldOf(index).length() - 1) * 6371;
      const grp = SAT_GROUPS.find((g) => g.cats.includes(meta.cat))!;
      return [h('div.tt', {}, meta.name), h('div.dim.num', {}, `${satGroupLabel(grp.id, grp.label)} · ${nf0.format(alt)} km`)];
    }
    if (p.kind === 'quake') {
      const q = p.data as Quake;
      return [h('div.tt', {}, `M${q.mag.toFixed(1)} · ${q.place ?? ''}`), h('div.dim', {}, `${ago(q.time)} · ${s.kmDeep(nf0.format(q.depth))}`)];
    }
    if (p.kind === 'event') {
      const e = p.data as EonetEvent;
      return [h('div.tt', {}, e.title), h('div.dim', {}, `${eventCategoryLabel(e.category, e.categoryTitle)} · ${ago(Date.parse(e.geometry[e.geometry.length - 1].date))}`)];
    }
    if (p.kind === 'launch') {
      const pad = p.data as PadGroup;
      const l = pad.launches[0];
      return [h('div.tt', {}, l.mission ?? l.name), h('div.dim', {}, `${l.location} · ${ago(Date.parse(l.net))}`)];
    }
    if (p.kind === 'aircraft') {
      const { row } = p.data as { row: any[] };
      return [h('div.tt', {}, row[1] || row[0]), h('div.dim.num', {}, `${row[2]} · ${nf0.format(row[5])} m · ${s.unitKmh(nf0.format(row[6] * 3.6))}`)];
    }
    if (p.kind === 'moon') {
      const m = moonState(clock.date());
      return [h('div.tt', {}, s.theMoon), h('div.dim.num', {}, s.moonAway(nf0.format(m.distanceKm)))];
    }
    return [];
  }

  // ---------------------------------------------------------------- labels ----
  private label(key: string, cls: string, html: () => (HTMLElement | string)[]) {
    let el = this.labelPool.get(key);
    if (!el) {
      el = h(`div.label${cls}`);
      el.append(...html());
      this.labelsEl.append(el);
      this.labelPool.set(key, el);
    }
    return el;
  }

  private updateLabels() {
    const used = new Set<string>();
    const place = (key: string, cls: string, world: Vector3, content: () => (HTMLElement | string)[]) => {
      const s = toScreen(world, this.ctx);
      if (!s) return;
      const el = this.label(key, cls, content);
      el.style.transform = `translate(${s.x.toFixed(1)}px, ${s.y.toFixed(1)}px) translate(-50%, -100%)`;
      used.add(key);
    };
    // Crewed stations
    if (this.sats.visible && this.sats.ready && this.sats.groupVisible[0]) {
      this.sats.metas.forEach((m, i) => {
        if (m.cat !== 'station' || !/ISS \(ZARYA\)|CSS \(TIANHE\)/.test(m.name)) return;
        const short = m.name.startsWith('ISS') ? 'ISS' : 'Tiangong';
        place(`st-${m.id}`, '', this.sats.worldOf(i), () => [h('span.lt', {}, short)]);
      });
    }
    // Selection
    const sel = this.selection;
    if (sel && sel.kind !== 'satellite' && !(sel.kind === 'moon' && this.rig.view.kind === 'target')) {
      const title =
        sel.kind === 'quake'
          ? `M${(sel.data as Quake).mag.toFixed(1)}`
          : sel.kind === 'event'
            ? (sel.data as EonetEvent).title
            : sel.kind === 'launch'
              ? (sel.data as PadGroup).launches[0].location
                : sel.kind === 'moon'
                  ? tr().theMoon
                  : String((sel.data as any)?.row?.[1] || sel.id);
      place(`sel-${sel.id}`, '.sel', sel.world(), () => [h('span.lt', {}, title)]);
    } else if (sel?.kind === 'satellite') {
      const { meta } = sel.data as SatState;
      if (!/ISS \(ZARYA\)|CSS \(TIANHE\)/.test(meta.name)) place(`sel-${sel.id}`, '.sel', sel.world(), () => [h('span.lt', {}, titleCase(meta.name))]);
    }
    // Moon label when far away
    if (this.rig.view.kind === 'globe') place('moon', '', this.moonPos.clone().add(new Vector3(0, Moon.RADIUS * 1.6, 0)), () => [h('span.lt', {}, tr().moonShort)]);
    // Constellation names
    if (this.constellationsOn) {
      const m = this.sky.group.matrixWorld;
      for (const c of this.sky.constellationLabels) {
        const w = c.pos.clone().applyMatrix4(m);
        place(`c-${c.name}`, '.const', w, () => [c.name]);
      }
    }
    for (const [k, el] of this.labelPool) {
      if (!used.has(k)) {
        el.remove();
        this.labelPool.delete(k);
      }
    }
  }

  // ------------------------------------------------------------------ loop ----
  private loop = () => {
    requestAnimationFrame(this.loop);
    this.timer.update();
    const dt = Math.min(this.timer.getDelta(), 0.1);
    const ctx = this.ctx;
    ctx.dt = dt;
    ctx.t += dt;
    ctx.now = clock.now();
    ctx.date = new Date(ctx.now);
    ctx.width = innerWidth;
    ctx.height = innerHeight;

    const theta = siderealAngle(ctx.date);
    this.earth.group.rotation.y = theta;
    this.earth.group.updateMatrixWorld();
    ctx.earthMatrix.copy(this.earth.group.matrixWorld);
    this.rig.earthAngle = theta;
    sunVector(ctx.date, this.sunDir);
    moonState(ctx.date, this.moonPos);
    precessionMatrix(ctx.date, this.sky.group.matrix);
    this.sky.group.position.copy(this.R.camera.position);
    this.sky.group.matrix.setPosition(this.R.camera.position);
    this.sky.group.matrixWorldNeedsUpdate = true;

    this.earth.update(this.sunDir, ctx.t);
    this.atmosphere.update(this.sunDir);
    this.moon.update(this.moonPos, this.sunDir);
    this.sky.update(ctx.t);
    for (const l of this.layers) l.update(ctx);
    this.rig.update(dt);
    this.sun.update(this.sunDir, ctx.t, this.R.camera.position);
    // Close to the surface the bloom radius covers whole cities: ease it off with altitude.
    const alt = this.R.camera.position.length() - 1;
    this.R.bloom.strength = 0.25 + 0.45 * Math.min(1, Math.max(0, (alt - 0.1) / 1.2));
    this.earth.material.uniforms.nightGain.value = 1.6 + 0.8 * Math.min(1, alt / 1.5);
    this.R.render(ctx.t);

    this.updateLabels();
    this.timeline.draw();
    this.clockT.textContent = utcClock(ctx.now);
    this.clockD.textContent = utcDate(ctx.now);
    const live = clock.live;
    const t = tr();
    this.liveDot.className = `live-dot${live ? '' : ' off'}`;
    this.liveDot.textContent = live ? t.statusLive : clock.rate === 0 ? t.statusPaused : clock.rate !== 1 ? `${clock.rate}×` : clock.offset() > 0 ? t.statusAhead : t.statusReplay;
  };
}

function latLonWorld(lat: number, lon: number, r: number, m: Matrix4) {
  const la = lat * DEG;
  const lo = lon * DEG;
  return new Vector3(r * Math.cos(la) * Math.cos(lo), r * Math.sin(la), -r * Math.cos(la) * Math.sin(lo)).applyMatrix4(m);
}
