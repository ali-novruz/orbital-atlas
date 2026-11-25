/**
 * Interactive Great-Circle Distance, Spherical Area & Live Elevation Profile Layer.
 *
 * Lets the user click 2+ points on the 3D Earth (or load a classroom preset such as
 * Caspian Sea -28 m → Greater Caucasus → Black Sea) to visualize:
 *  - Elevated 3D geodesic flight arcs + ground-hugging terrain slice
 *  - Optional closed spherical polygon fill with exact Girard spherical-excess km² area
 *  - Real-time elevation profile sampled from NOAA ETOPO 2022 (3' global + 1' Caucasus/Himalaya/Alps/Andes patches)
 *  - Synchronized 3D hover marker tracking the mouse cursor on the 2D elevation chart
 */
import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  Group,
  Line,
  LineBasicMaterial,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  RingGeometry,
  SphereGeometry,
  Vector3,
} from 'three';
import { latLonToLocal, localToLatLon } from '../../astro/astro';
import { relief } from '../../globe/relief';
import { getLang } from '../../ui/i18n';
import type { FrameCtx, Layer } from '../types';
import type { GeoLabelItem } from './graticule';
import { centralAngle, greatCircleKm, sphericalPolygonAreaKm2, type GeoPoint } from './math';

export interface ProfileSample {
  distKm: number;
  elevM: number;
  lat: number;
  lon: number;
}

export interface MeasureSummary {
  totalKm: number;
  areaKm2: number;
  maxElevM: number;
  minElevM: number;
  gainM: number;
  segmentKm: number[];
  samples: ProfileSample[];
  vertexDistsKm: number[];
}

export class MeasureLayer implements Layer {
  id = 'measure';
  visible = false;
  group = new Group();
  points: GeoPoint[] = [];
  closed = false;
  summary: MeasureSummary = {
    totalKm: 0,
    areaKm2: 0,
    maxElevM: 0,
    minElevM: 0,
    gainM: 0,
    segmentKm: [],
    samples: [],
    vertexDistsKm: [],
  };
  hoverSample: ProfileSample | null = null;
  onChange: (() => void) | null = null;

  private dynGroup = new Group();
  private hoverDot: Mesh;
  private hoverRing: Mesh;

  constructor() {
    this.group.visible = false;
    this.group.add(this.dynGroup);

    this.hoverDot = new Mesh(
      new SphereGeometry(0.0065, 14, 14),
      new MeshBasicMaterial({ color: 0xfff0b8 }),
    );
    this.hoverDot.visible = false;
    this.hoverDot.renderOrder = 17;

    this.hoverRing = new Mesh(
      new RingGeometry(0.0085, 0.013, 24),
      new MeshBasicMaterial({ color: 0xf5c15d, transparent: true, opacity: 0.95, side: DoubleSide, depthWrite: false }),
    );
    this.hoverRing.visible = false;
    this.hoverRing.renderOrder = 16;

    this.group.add(this.hoverDot, this.hoverRing);
  }

  addPoint(lat: number, lon: number) {
    this.points.push({ lat, lon });
    this.rebuild();
  }

  setPoints(pts: GeoPoint[], closed = false) {
    this.points = pts.map((p) => ({ ...p }));
    this.closed = closed && pts.length >= 3;
    this.hoverSample = null;
    this.rebuild();
  }

  undo() {
    if (!this.points.length) return;
    this.points.pop();
    if (this.points.length < 3) this.closed = false;
    this.hoverSample = null;
    this.rebuild();
  }

  clear() {
    this.points = [];
    this.closed = false;
    this.hoverSample = null;
    this.rebuild();
  }

  toggleClosed() {
    if (this.points.length < 3) return;
    this.closed = !this.closed;
    this.rebuild();
  }

  setHoverSample(sample: ProfileSample | null) {
    this.hoverSample = sample;
    if (!sample) {
      this.hoverDot.visible = false;
      this.hoverRing.visible = false;
      return;
    }
    const r = relief.markerR(sample.lat, sample.lon, 1.0055);
    const pos = latLonToLocal(sample.lat, sample.lon, r);
    this.hoverDot.position.copy(pos);
    this.hoverRing.position.copy(pos);
    this.hoverRing.lookAt(pos.clone().multiplyScalar(2));
    this.hoverDot.visible = true;
    this.hoverRing.visible = true;
  }

  /** Recompute geometry + ETOPO 2022 elevation profile. Also called when higher-res patches arrive. */
  rebuild() {
    this.disposeDyn();
    this.computeSummary();

    if (this.points.length === 0) {
      this.onChange?.();
      return;
    }

    // 1. Waypoint markers
    const pinGeo = new RingGeometry(0.005, 0.009, 24);
    const dotGeo = new SphereGeometry(0.0042, 12, 12);
    for (let i = 0; i < this.points.length; i++) {
      const p = this.points[i];
      const r = relief.markerR(p.lat, p.lon, 1.0052);
      const pos = latLonToLocal(p.lat, p.lon, r);
      const col = i === 0 ? 0xf5c15d : 0x6ff0a8;
      const ring = new Mesh(
        pinGeo,
        new MeshBasicMaterial({ color: col, transparent: true, opacity: 0.96, side: DoubleSide, depthWrite: false }),
      );
      ring.position.copy(pos);
      ring.lookAt(pos.clone().multiplyScalar(2));
      ring.renderOrder = 15;
      ring.userData = { isPin: true, lat: p.lat, lon: p.lon };

      const dot = new Mesh(dotGeo, new MeshBasicMaterial({ color: 0xffffff }));
      dot.position.copy(pos);
      dot.renderOrder = 16;
      dot.userData = { isPin: true, lat: p.lat, lon: p.lon };
      this.dynGroup.add(ring, dot);
    }

    // 2. Geodesic flight arcs + ground-hugging terrain slice traces
    const segCount = this.closed && this.points.length >= 3 ? this.points.length : this.points.length - 1;
    const groundVerts: number[] = [];
    const arcVerts: number[] = [];

    for (let s = 0; s < segCount; s++) {
      const a = this.points[s];
      const b = this.points[(s + 1) % this.points.length];
      const va = latLonToLocal(a.lat, a.lon, 1);
      const vb = latLonToLocal(b.lat, b.lon, 1);
      const omega = centralAngle(a, b);
      const sinO = Math.sin(omega);
      const steps = Math.max(24, Math.min(120, Math.ceil((omega * 180) / Math.PI * 2.2)));
      // Parabolic flight-arc apex height grows smoothly with distance (max ~0.13 R for antipodal flights)
      const apex = Math.min(0.13, 0.006 + omega * 0.055);
      const tmp = new Vector3();

      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        if (sinO < 1e-6) {
          tmp.copy(va).lerp(vb, t).normalize();
        } else {
          const k1 = Math.sin((1 - t) * omega) / sinO;
          const k2 = Math.sin(t * omega) / sinO;
          tmp.set(va.x * k1 + vb.x * k2, va.y * k1 + vb.y * k2, va.z * k1 + vb.z * k2).normalize();
        }
        const gR = 1.0032;
        groundVerts.push(tmp.x * gR, tmp.y * gR, tmp.z * gR);

        const ll = localToLatLon(tmp);
        const liftR = relief.markerR(ll.lat, ll.lon, 1.004) + apex * Math.sin(Math.PI * t);
        arcVerts.push(tmp.x * liftR, tmp.y * liftR, tmp.z * liftR);
      }

      // Draw each segment individually so arcs stay cleanly separated when needed
      const gGeo = new BufferGeometry();
      gGeo.setAttribute('position', new BufferAttribute(new Float32Array(groundVerts.splice(0)), 3));
      const gMat = relief.liftMaterial(
        new LineBasicMaterial({ color: 0x6ff0a8, transparent: true, opacity: 0.62, depthWrite: false }),
      );
      const gLine = new Line(gGeo, gMat);
      gLine.frustumCulled = false;
      gLine.renderOrder = 12;
      this.dynGroup.add(gLine);

      const aGeo = new BufferGeometry();
      aGeo.setAttribute('position', new BufferAttribute(new Float32Array(arcVerts.splice(0)), 3));
      const aMat = new LineBasicMaterial({ color: 0xf5c15d, transparent: true, opacity: 0.94, depthWrite: false });
      const aLine = new Line(aGeo, aMat);
      aLine.frustumCulled = false;
      aLine.renderOrder = 13;
      this.dynGroup.add(aLine);
    }

    // 3. Closed spherical polygon fill mesh (subdivided triangles projected onto sphere)
    if (this.closed && this.points.length >= 3) {
      const fillMesh = this.buildSphericalPolygonFill(this.points);
      if (fillMesh) this.dynGroup.add(fillMesh);
    }

    this.onChange?.();
  }

  private buildSphericalPolygonFill(pts: GeoPoint[]): Mesh | null {
    // Subdivide fan from centroid onto the unit sphere so large polygons wrap Earth smoothly without sinking inside
    const vecs = pts.map((p) => latLonToLocal(p.lat, p.lon, 1));
    const centroid = new Vector3();
    for (const v of vecs) centroid.add(v);
    if (centroid.lengthSq() < 1e-6) return null;
    centroid.normalize();

    const pos: number[] = [];
    const r = 1.0026;
    const SUB = 10; // 10×10 barycentric grid per fan triangle
    const tmp = new Vector3();
    const pushVert = (a: Vector3, b: Vector3, c: Vector3, u: number, v: number) => {
      const w = 1 - u - v;
      tmp.set(a.x * w + b.x * u + c.x * v, a.y * w + b.y * u + c.y * v, a.z * w + b.z * u + c.z * v).normalize();
      pos.push(tmp.x * r, tmp.y * r, tmp.z * r);
    };

    for (let i = 0; i < vecs.length; i++) {
      const a = centroid;
      const b = vecs[i];
      const c = vecs[(i + 1) % vecs.length];
      for (let row = 0; row < SUB; row++) {
        for (let col = 0; col < SUB - row; col++) {
          const u0 = col / SUB;
          const v0 = row / SUB;
          const u1 = (col + 1) / SUB;
          const v1 = (row + 1) / SUB;
          // Lower triangle
          pushVert(a, b, c, u0, v0);
          pushVert(a, b, c, u1, v0);
          pushVert(a, b, c, u0, v1);
          // Upper triangle
          if (col + row < SUB - 1) {
            pushVert(a, b, c, u1, v0);
            pushVert(a, b, c, u1, v1);
            pushVert(a, b, c, u0, v1);
          }
        }
      }
    }

    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    const mat = relief.liftMaterial(
      new MeshBasicMaterial({
        color: 0x6ff0a8,
        transparent: true,
        opacity: 0.22,
        side: DoubleSide,
        depthWrite: false,
      }),
    );
    const mesh = new Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 10;
    return mesh;
  }

  private computeSummary() {
    const pts = this.points;
    if (pts.length < 2) {
      this.summary = {
        totalKm: 0,
        areaKm2: 0,
        maxElevM: pts.length === 1 ? relief.elevationAt(pts[0].lat, pts[0].lon) : 0,
        minElevM: pts.length === 1 ? relief.elevationAt(pts[0].lat, pts[0].lon) : 0,
        gainM: 0,
        segmentKm: [],
        samples: [],
        vertexDistsKm: pts.length === 1 ? [0] : [],
      };
      return;
    }

    const segCount = this.closed && pts.length >= 3 ? pts.length : pts.length - 1;
    const segmentKm: number[] = [];
    const vertexDistsKm: number[] = [0];
    let totalKm = 0;
    for (let i = 0; i < segCount; i++) {
      const d = greatCircleKm(pts[i], pts[(i + 1) % pts.length]);
      segmentKm.push(d);
      totalKm += d;
      vertexDistsKm.push(totalKm);
    }

    const TARGET_SAMPLES = 220;
    const samples: ProfileSample[] = [];
    let cumKm = 0;
    const tmp = new Vector3();

    for (let i = 0; i < segCount; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      const segLen = segmentKm[i];
      const va = latLonToLocal(a.lat, a.lon, 1);
      const vb = latLonToLocal(b.lat, b.lon, 1);
      const omega = centralAngle(a, b);
      const sinO = Math.sin(omega);
      const segSamples = Math.max(8, Math.round((segLen / Math.max(totalKm, 1e-6)) * TARGET_SAMPLES));

      const startJ = i === 0 ? 0 : 1;
      for (let j = startJ; j <= segSamples; j++) {
        const t = j / segSamples;
        if (sinO < 1e-6) {
          tmp.copy(va).lerp(vb, t).normalize();
        } else {
          const k1 = Math.sin((1 - t) * omega) / sinO;
          const k2 = Math.sin(t * omega) / sinO;
          tmp.set(va.x * k1 + vb.x * k2, va.y * k1 + vb.y * k2, va.z * k1 + vb.z * k2).normalize();
        }
        const ll = localToLatLon(tmp);
        const elevM = relief.elevationAt(ll.lat, ll.lon);
        samples.push({
          distKm: cumKm + segLen * t,
          elevM,
          lat: ll.lat,
          lon: ll.lon,
        });
      }
      cumKm += segLen;
    }

    let maxElevM = -Infinity;
    let minElevM = Infinity;
    let gainM = 0;
    for (let i = 0; i < samples.length; i++) {
      const e = samples[i].elevM;
      if (e > maxElevM) maxElevM = e;
      if (e < minElevM) minElevM = e;
      if (i > 0 && e > samples[i - 1].elevM) {
        gainM += e - samples[i - 1].elevM;
      }
    }

    const areaKm2 = this.closed && pts.length >= 3 ? sphericalPolygonAreaKm2(pts) : 0;

    this.summary = {
      totalKm,
      areaKm2,
      maxElevM: isFinite(maxElevM) ? maxElevM : 0,
      minElevM: isFinite(minElevM) ? minElevM : 0,
      gainM,
      segmentKm,
      samples,
      vertexDistsKm,
    };
  }

  private disposeDyn() {
    while (this.dynGroup.children.length) {
      const c = this.dynGroup.children[0] as Mesh | Line;
      this.dynGroup.remove(c);
      c.geometry?.dispose();
      const mat = c.material;
      if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
      else mat?.dispose();
    }
  }

  setVisible(v: boolean) {
    this.visible = v;
    this.group.visible = v;
    if (!v) this.setHoverSample(null);
  }

  update(ctx: FrameCtx) {
    if (!this.visible) return;
    const alt = Math.max(0.04, ctx.camera.position.length() - 1);
    const sc = Math.min(2.2, Math.max(0.45, alt * 0.55));
    for (const c of this.dynGroup.children) {
      if (c.userData?.isPin) {
        const r = relief.markerR(c.userData.lat, c.userData.lon, 1.0052);
        latLonToLocal(c.userData.lat, c.userData.lon, r, c.position);
        c.scale.setScalar(sc);
      }
    }
    if (this.hoverSample && this.hoverDot.visible) {
      this.hoverDot.scale.setScalar(sc);
      this.hoverRing.scale.setScalar(sc * (1 + 0.1 * Math.sin(ctx.t * 5)));
    }
  }

  getLabels(camWorld: Vector3, earthMatrix: Matrix4): GeoLabelItem[] {
    if (!this.visible || camWorld.length() > 16) return [];
    const out: GeoLabelItem[] = [];
    for (let i = 0; i < this.points.length; i++) {
      const p = this.points[i];
      const r = relief.markerR(p.lat, p.lon, 1.009);
      const world = latLonToLocal(p.lat, p.lon, r).applyMatrix4(earthMatrix);
      out.push({
        key: `msr-pt-${i}`,
        cls: '.geo-pin',
        world,
        text: `${i + 1} · ${pinText(p)}`,
        color: i === 0 ? '#f5c15d' : '#6ff0a8',
      });
    }
    return out;
  }
}

const NF = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const signed = (m: number) => `${m > 0 ? '+' : m < 0 ? '−' : ''}${NF.format(Math.abs(Math.round(m)))} m`;

/**
 * Pin text. A named place with a surveyed height shows that height (the figure lessons quote); every other value is
 * the ETOPO 2022 grid cell under the pin and says so ("ETOPO ~"), because cells average away sharp summits.
 */
export function pinText(p: GeoPoint): string {
  const name = p.name ? p.name[getLang()] : null;
  if (name && p.refM !== undefined) return `${name} ${signed(p.refM)}`;
  const grid = `ETOPO ~${signed(relief.elevationAt(p.lat, p.lon))}`;
  return name ? `${name} · ${grid}` : grid;
}
