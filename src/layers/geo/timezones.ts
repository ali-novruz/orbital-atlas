/**
 * 24 Time Zones Layer — Real Natural Earth 10m Time Zone boundaries.
 *
 * Lazy-loads /assets/timezones.json (~150 KB) on first activation, draws all
 * geopolitical time-zone outlines hugging the 3D terrain, highlights any clicked
 * time zone polygon with a live pin, and provides exact UTC offset + civil time
 * + true solar time lookups.
 */
import { BufferAttribute, BufferGeometry, Group, LineBasicMaterial, LineSegments, Matrix4, Mesh, MeshBasicMaterial, RingGeometry, Vector3 } from 'three';
import { DEG, latLonToLocal, localToLatLon } from '../../astro/astro';
import { relief } from '../../globe/relief';
import type { FrameCtx, Layer } from '../types';
import { lookupTimeZone, type TimeZoneDataset, type TimeZoneFeature, type TimeZoneLookup } from './math';
import type { GeoLabelItem } from './graticule';

function densifyRingToSegments(ring: [number, number][], r: number, out: number[], maxStepDeg = 1.6) {
  const a = new Vector3();
  const b = new Vector3();
  const c = new Vector3();
  for (let i = 0; i < ring.length - 1; i++) {
    const [lon0, lat0] = ring[i];
    const [lon1, lat1] = ring[i + 1];
    // Skip antimeridian wrap artifacts if any ring jumps >180° across ±180°
    if (Math.abs(lon1 - lon0) > 180) continue;
    latLonToLocal(lat0, lon0, 1, a);
    latLonToLocal(lat1, lon1, 1, b);
    const ang = Math.acos(Math.max(-1, Math.min(1, a.dot(b)))) / DEG;
    const steps = Math.max(1, Math.ceil(ang / maxStepDeg));
    let prev = a.clone().multiplyScalar(r);
    for (let s = 1; s <= steps; s++) {
      c.copy(a).lerp(b, s / steps).normalize().multiplyScalar(r);
      out.push(prev.x, prev.y, prev.z, c.x, c.y, c.z);
      prev = c.clone();
    }
  }
}

export interface TimeZoneSelection {
  lat: number;
  lon: number;
  lookup: TimeZoneLookup;
}

export class TimeZoneLayer implements Layer {
  id = 'timezones';
  visible = false;
  group = new Group();
  dataset: TimeZoneDataset | null = null;
  loading = false;
  selection: TimeZoneSelection | null = null;
  onChange: (() => void) | null = null;

  private loadPromise: Promise<TimeZoneDataset | null> | null = null;
  private baseGroup = new Group();
  private highlightLine: LineSegments | null = null;
  private pinMesh: Mesh;

  constructor() {
    this.group.visible = false;
    this.group.add(this.baseGroup);

    // Pin beacon for the clicked point
    const ringGeo = new RingGeometry(0.0045, 0.0085, 28);
    const ringMat = new MeshBasicMaterial({
      color: 0xf2b45a,
      transparent: true,
      opacity: 0.95,
      side: 2,
      depthWrite: false,
    });
    this.pinMesh = new Mesh(ringGeo, ringMat);
    this.pinMesh.visible = false;
    this.pinMesh.renderOrder = 14;
    this.group.add(this.pinMesh);
  }

  async ensureLoaded(): Promise<TimeZoneDataset | null> {
    if (this.dataset) return this.dataset;
    if (!this.loadPromise) {
      this.loading = true;
      this.onChange?.();
      this.loadPromise = fetch('/assets/timezones.json')
        .then((r) => {
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return r.json() as Promise<TimeZoneDataset>;
        })
        .then((data) => {
          this.dataset = data;
          this.loading = false;
          this.buildGeometry(data);
          // Re-run lookup if a point was already selected before load finished
          if (this.selection) {
            this.selectPoint(this.selection.lat, this.selection.lon);
          } else {
            this.onChange?.();
          }
          return data;
        })
        .catch((err) => {
          console.warn('[timezones] failed to load dataset:', err);
          this.loading = false;
          this.loadPromise = null;
          this.onChange?.();
          return null;
        });
    }
    return this.loadPromise;
  }

  private buildGeometry(data: TimeZoneDataset) {
    this.baseGroup.clear();
    const evenVerts: number[] = [];
    const oddVerts: number[] = [];
    const fracVerts: number[] = [];
    const r = 1.0027;

    for (const f of data.zones) {
      const isFrac = Math.abs(f.z % 1) > 0.05;
      const bucket = isFrac ? fracVerts : Math.abs(Math.round(f.z)) % 2 === 0 ? evenVerts : oddVerts;
      for (const ring of f.r) {
        densifyRingToSegments(ring, r, bucket, 1.8);
      }
    }

    const addBucket = (verts: number[], color: number, opacity: number) => {
      if (!verts.length) return;
      const geo = new BufferGeometry();
      geo.setAttribute('position', new BufferAttribute(new Float32Array(verts), 3));
      const mat = relief.liftMaterial(
        new LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false, depthTest: true }),
      );
      const seg = new LineSegments(geo, mat);
      seg.frustumCulled = false;
      seg.renderOrder = 8;
      this.baseGroup.add(seg);
    };

    addBucket(evenVerts, 0x7ec8ff, 0.56);
    addBucket(oddVerts, 0xa3b7ff, 0.42);
    addBucket(fracVerts, 0xf2b45a, 0.72); // Half/quarter-hour zones (India +5:30, Iran +3:30, Nepal +5:45, etc.)
  }

  selectPoint(lat: number, lon: number) {
    const lookup = lookupTimeZone(lat, lon, this.dataset);
    this.selection = { lat, lon, lookup };
    this.updateHighlight(lookup.feature);
    this.updatePin(lat, lon);
    this.onChange?.();
    return this.selection;
  }

  clearSelection() {
    this.selection = null;
    this.updateHighlight(null);
    this.pinMesh.visible = false;
    this.onChange?.();
  }

  private updateHighlight(feature: TimeZoneFeature | null) {
    if (this.highlightLine) {
      this.group.remove(this.highlightLine);
      this.highlightLine.geometry.dispose();
      (this.highlightLine.material as LineBasicMaterial).dispose();
      this.highlightLine = null;
    }
    if (!feature) return;
    const verts: number[] = [];
    for (const ring of feature.r) {
      densifyRingToSegments(ring, 1.0042, verts, 1.2);
    }
    if (!verts.length) return;
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(new Float32Array(verts), 3));
    const mat = relief.liftMaterial(
      new LineBasicMaterial({ color: 0xf5c15d, transparent: true, opacity: 0.96, depthWrite: false, depthTest: true }),
    );
    this.highlightLine = new LineSegments(geo, mat);
    this.highlightLine.frustumCulled = false;
    this.highlightLine.renderOrder = 12;
    this.group.add(this.highlightLine);
  }

  private updatePin(lat: number, lon: number) {
    const r = relief.markerR(lat, lon, 1.0055);
    const pos = latLonToLocal(lat, lon, r);
    this.pinMesh.position.copy(pos);
    this.pinMesh.lookAt(pos.clone().multiplyScalar(2));
    this.pinMesh.visible = true;
  }

  setVisible(v: boolean) {
    this.visible = v;
    this.group.visible = v;
    if (v) void this.ensureLoaded();
  }

  update(ctx: FrameCtx) {
    if (!this.visible) return;
    if (this.selection && this.pinMesh.visible) {
      const r = relief.markerR(this.selection.lat, this.selection.lon, 1.0055);
      const pos = latLonToLocal(this.selection.lat, this.selection.lon, r);
      this.pinMesh.position.copy(pos);
      const alt = Math.max(0.05, ctx.camera.position.length() - 1);
      const sc = Math.min(2.2, Math.max(0.45, alt * 0.65)) * (1 + 0.08 * Math.sin(ctx.t * 4));
      this.pinMesh.scale.setScalar(sc);
    }
  }

  /** Floating UTC band labels across the front-facing hemisphere. */
  getLabels(camWorld: Vector3, earthMatrix: Matrix4, earthAngle: number): GeoLabelItem[] {
    if (!this.visible) return [];
    const camDist = camWorld.length();
    if (camDist > 14) return [];

    const nadir = camWorld.clone().applyAxisAngle(new Vector3(0, 1, 0), -earthAngle).normalize();
    const camLL = localToLatLon(nadir);
    const bandLat = Math.max(-42, Math.min(42, camLL.lat * 0.65));
    const out: GeoLabelItem[] = [];

    const step = camDist < 2.4 ? 1 : 2;
    for (let h = -12; h <= 12; h += step) {
      if (h === -12) continue; // avoid duplicating ±12
      const lon = h * 15;
      const v = latLonToLocal(bandLat, lon, 1);
      if (v.dot(nadir) < 0.36) continue;
      const r = relief.markerR(bandLat, lon, 1.007);
      const world = latLonToLocal(bandLat, lon, r).applyMatrix4(earthMatrix);
      const label = h === 0 ? 'UTC±0' : h > 0 ? `UTC+${h}` : `UTC${h}`;
      out.push({ key: `tz-band-${h}`, cls: '.geo-tz', world, text: label });
    }

    if (this.selection) {
      const { lat, lon, lookup } = this.selection;
      const r = relief.markerR(lat, lon, 1.009);
      const world = latLonToLocal(lat, lon, r).applyMatrix4(earthMatrix);
      out.push({
        key: 'tz-sel-pin',
        cls: '.geo-pin',
        world,
        text: lookup.offsetLabel,
        color: '#f5c15d',
      });
    }

    return out;
  }
}
