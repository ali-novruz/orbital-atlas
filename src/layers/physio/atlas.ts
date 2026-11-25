/**
 * Physical-geography atlas controller: owns the hydrology, landform and ocean-current layers plus the interior
 * cutaway, loads the atlas data on first use, and draws the cutaway's leader labels. The app wires it into the
 * scene, rail, panel, search and input.
 */
import { DataTexture, PerspectiveCamera, Vector3 } from 'three';
import { DEG, EARTH_RADIUS_KM, latLonToLocal } from '../../astro/astro';
import { INTERIOR, InteriorView, rOf, type LayerId } from '../../globe/interior';
import { h } from '../../ui/dom';
import { nf0 } from '../../ui/format';
import { getLang } from '../../ui/i18n';
import type { FrameCtx, Layer, Pick } from '../types';
import { CurrentsLayer } from './currents';
import { loadPhysio, type PhysioData, type PhysioItem } from './data';
import { HydroLayer } from './hydro';
import { LandformLayer } from './landforms';

const _v = new Vector3();
const _c = new Vector3();
const _b = new Vector3();

export class PhysioAtlas {
  hydro = new HydroLayer();
  currents = new CurrentsLayer();
  landforms: LandformLayer;
  interior = new InteriorView();
  data: PhysioData | null = null;
  status: 'idle' | 'loading' | 'ready' | 'error' = 'idle';
  error: string | null = null;
  /** Called when data arrives (or fails). */
  onData: (() => void) | null = null;
  /** DOM container for the cutaway layer labels. */
  labelsEl = h('div.core-labels');
  private coreLabels = new Map<LayerId, HTMLElement>();
  private ctx: FrameCtx | null = null;

  constructor(pixelRatio: number) {
    this.landforms = new LandformLayer(pixelRatio);
    const toWorld = (v: Vector3) => {
      const m = this.ctx?.earthMatrix;
      if (!m) throw new Error('PhysioAtlas: no frame yet');
      return v.clone().multiplyScalar(1.002).applyMatrix4(m);
    };
    this.hydro.worldNow = toWorld;
    this.currents.worldNow = toWorld;
    this.landforms.ctxNow = () => {
      if (!this.ctx) throw new Error('PhysioAtlas: no frame yet');
      return this.ctx;
    };
  }

  get groups() {
    return [this.currents.group, this.hydro.group, this.landforms.group, this.interior.group];
  }

  /** Pickable / per-frame layers. */
  get layers(): Layer[] {
    return [this.hydro, this.currents, this.landforms];
  }

  setHeightMap(tex: DataTexture) {
    this.hydro.setHeightMap(tex);
    this.currents.setHeightMap(tex);
    this.landforms.setHeightMap(tex);
  }

  ensure(): Promise<PhysioData> {
    if (this.data) return Promise.resolve(this.data);
    this.status = 'loading';
    return loadPhysio().then(
      (d) => {
        this.data = d;
        this.hydro.setData(d);
        this.currents.setData(d);
        this.landforms.setData(d);
        this.status = 'ready';
        this.error = null;
        this.onData?.();
        return d;
      },
      (e: Error) => {
        this.status = 'error';
        this.error = e.message;
        this.onData?.();
        throw e;
      },
    );
  }

  pickOf(p: PhysioItem): Pick {
    if (p.kind === 'river') return this.hydro.riverPick(p.item);
    if (p.kind === 'lake') return this.hydro.lakePick(p.item);
    if (p.kind === 'current') return this.currents.currentPick(p.item);
    return this.landforms.featurePick(p.item);
  }

  interiorPick(id: LayerId | null): Pick {
    return { kind: 'interior', id: id ?? 'overview', data: id, world: () => this.coreAnchor(id ?? 'innerCore') };
  }

  /** Highlight the selection on the globe. */
  select(p: Pick | null) {
    const id = p?.kind === 'physio' ? p.id : null;
    const [kind, key] = id ? (id.split(':') as [string, string]) : ['', ''];
    this.hydro.select(kind === 'river' || kind === 'lake' ? id : null);
    this.currents.select(kind === 'current' ? key : null);
    this.landforms.select(kind === 'landform' ? key : null);
    this.interior.select(p?.kind === 'interior' ? ((p.data as LayerId | null) ?? null) : null);
  }

  hover(p: Pick | null) {
    const id = p?.kind === 'physio' ? p.id : null;
    const [kind, key] = id ? (id.split(':') as [string, string]) : ['', ''];
    this.hydro.hover(kind === 'river' || kind === 'lake' ? id : null);
    this.currents.hover(kind === 'current' ? key : null);
    this.landforms.hover(kind === 'landform' ? key : null);
  }

  /** Camera target for a physio item: centre and a distance that frames it. */
  viewOf(p: PhysioItem): { lat: number; lon: number; dist: number } {
    if (p.kind === 'landform') {
      const c = p.item.cat;
      const dist = c === 'continent' || c === 'ocean' ? 2.9 : c === 'range' || c === 'desert' || c === 'plateau' || c === 'plain' || c === 'sea' ? 2.0 : 1.45;
      return { lat: p.item.lat, lon: p.item.lon, dist };
    }
    const pts = p.kind === 'river' ? p.item.lines.flat() : p.kind === 'lake' ? p.item.rings.flat() : p.item.path;
    // Mean direction and angular radius of the vertex cloud.
    const m = _c.set(0, 0, 0);
    for (const [lon, lat] of pts) m.add(latLonToLocal(lat, lon, 1, _v));
    m.normalize();
    let ext = 0;
    for (const [lon, lat] of pts) ext = Math.max(ext, Math.acos(Math.min(1, m.dot(latLonToLocal(lat, lon, 1, _v)))));
    const lat = Math.asin(m.y) / DEG;
    const lon = Math.atan2(-m.z, m.x) / DEG;
    const dist = Math.min(3.4, Math.max(1.35, 1 + ext * 2.1));
    return { lat, lon, dist };
  }

  update(ctx: FrameCtx) {
    this.ctx = ctx;
    this.interior.update(ctx.dt, ctx.t);
  }

  /** World anchor of a layer's label on the cut faces. */
  private coreAnchor(id: LayerId, out = new Vector3()) {
    const l = INTERIOR.find((x) => x.id === id)!;
    const rMid = (rOf(l.top) + rOf(l.bottom)) / 2;
    const m = this.ctx!.earthMatrix;
    if (id === 'innerCore') return this.interior.facePoint(2, 0.07, 0.5, m, out);
    if (id === 'outerCore' || id === 'lowerMantle') return this.interior.facePoint(2, rMid, 0.5, m, out);
    const phi = id === 'transition' ? 22 : id === 'upperMantle' ? 44 : 66;
    return this.interior.facePoint(0, rMid, phi * DEG, m, out);
  }

  /** Cutaway labels: deep layers centred on the equatorial face, thin outer layers on leaders outside the globe. */
  updateCoreLabels(camera: PerspectiveCamera, width: number, height: number, hidden: boolean) {
    const iv = this.interior;
    const show = !hidden && iv.active && iv.open > 0.75 && !iv.closing && !!this.ctx;
    this.labelsEl.style.opacity = show ? String(Math.min(1, (iv.open - 0.75) * 4)) : '0';
    if (!show) return;
    const lang = getLang();
    const camPos = camera.position;
    const camD = camPos.length();
    const center = projectRaw(_c.set(0, 0, 0), camera, width, height);
    const rPx = (Math.asin(Math.min(1, 1 / camD)) / ((camera.fov * DEG) / 2)) * (height / 2);
    const inv = this.ctx!.earthMatrix.clone().invert();
    for (const l of INTERIOR) {
      let el = this.coreLabels.get(l.id);
      if (!el) {
        el = h('div.core-lbl', { 'data-layer': l.id }, h('span.ln'), h('span.tx'));
        this.labelsEl.append(el);
        this.coreLabels.set(l.id, el);
      }
      const a = this.coreAnchor(l.id, _v);
      const s = projectRaw(a, camera, width, height);
      // Visible when the camera ray enters the globe inside the removed wedge (then the faces are what it sees).
      const dir = _b.copy(a).sub(camPos).normalize();
      const bq = camPos.dot(dir);
      const disc = bq * bq - (camD * camD - 1);
      let vis = !!s;
      if (vis && disc > 0) {
        const t0 = -bq - Math.sqrt(disc);
        const hit = dir.multiplyScalar(t0).add(camPos).applyMatrix4(inv);
        const cut = Math.cos(Math.max(iv.open * (Math.PI / 4), 1e-4));
        const len = Math.hypot(hit.x, hit.z);
        const d = this.cutDirXZ();
        vis = hit.y > -0.02 && len > 0 && (hit.x * d[0] + hit.z * d[1]) / len > cut - 0.05;
      }
      el.classList.toggle('on', vis);
      el.classList.toggle('sel', iv.selected === l.id);
      if (!vis || !s) continue;
      const tx = el.querySelector('.tx') as HTMLElement;
      const ln = el.querySelector('.ln') as HTMLElement;
      const name = l.name[lang];
      const depth = l.id === 'innerCore' ? `r ${nf0.format(EARTH_RADIUS_KM - l.top)} km` : `${nf0.format(l.top)}–${nf0.format(l.bottom)} km`;
      const txt = `${name} · ${depth}`;
      if (tx.textContent !== txt) tx.textContent = txt;
      const leader = l.id === 'crust' || l.id === 'upperMantle' || l.id === 'transition';
      el.classList.toggle('lead', leader);
      el.style.transform = `translate(${s.x.toFixed(1)}px, ${s.y.toFixed(1)}px)`;
      if (leader && center) {
        const left = s.x < center.x;
        const targetX = center.x + (left ? -1 : 1) * (rPx + 26);
        const L = Math.max(16, Math.abs(targetX - s.x));
        el.classList.toggle('left', left);
        ln.style.width = `${L.toFixed(0)}px`;
        tx.style.setProperty('--lead', `${L.toFixed(0)}px`);
      }
    }
  }

  private cutDirXZ(): [number, number] {
    const l = this.interior.lon0 * DEG;
    return [Math.cos(l), -Math.sin(l)];
  }
}

function projectRaw(w: Vector3, camera: PerspectiveCamera, width: number, height: number) {
  const p = _b.copy(w).project(camera);
  if (p.z > 1 || p.z < -1) return null;
  return { x: (p.x * 0.5 + 0.5) * width, y: (-p.y * 0.5 + 0.5) * height };
}
