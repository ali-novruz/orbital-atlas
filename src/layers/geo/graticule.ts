/**
 * Coordinates & Special Parallels/Meridians Layer (Graticule).
 *
 * Renders:
 *  - 15°/30° latitude-longitude graticule conforming to the 3D terrain relief
 *  - Special parallels: Equator (0°), Tropics of Cancer & Capricorn (±23.44°),
 *    Arctic & Antarctic Circles (±66.56°)
 *  - Special meridians: Prime Meridian (Greenwich 0°) and International Date Line (180° + real zigzag)
 *  - Smart camera-facing degree labels and special-line annotations
 */
import { BufferAttribute, BufferGeometry, Group, LineBasicMaterial, LineSegments, Matrix4, Vector3 } from 'three';
import { DEG, latLonToLocal, localToLatLon } from '../../astro/astro';
import { relief } from '../../globe/relief';
import { getLang } from '../../ui/i18n';
import { trg } from '../../ui/i18n-geo';
import type { FrameCtx, Layer } from '../types';
import { OBLIQUITY_DEG } from './math';

export interface GeoLabelItem {
  key: string;
  cls: string;
  world: Vector3;
  text: string;
  color?: string;
}

const TROPIC = OBLIQUITY_DEG; // 23.439°
const POLAR = 90 - OBLIQUITY_DEG; // 66.561°

// Real geopolitical International Date Line polyline [lon, lat] (passes east of Chukotka/Kiribati/Samoa/Chathams)
const REAL_IDL: [number, number][] = [
  [180, 90],
  [180, 75],
  [-168.97, 65.6], // Bering Strait
  [-170.0, 52.5], // Aleutians bend
  [172.5, 52.5],
  [180, 48.0],
  [180, 5.0],
  [-159.5, 5.0], // Kiribati Line Islands (+14)
  [-149.8, 5.0],
  [-149.8, -11.5],
  [-172.5, -11.5], // Samoa / Tonga (+13)
  [-172.5, -45.5], // Chatham Islands
  [180, -51.0],
  [180, -90],
];

function pushParallel(out: number[], latDeg: number, r: number, segs: number, dashed = false) {
  const tmp = new Vector3();
  for (let i = 0; i < segs; i++) {
    if (dashed && i % 2 === 1) continue;
    const lon0 = -180 + (i / segs) * 360;
    const lon1 = -180 + ((i + 1) / segs) * 360;
    latLonToLocal(latDeg, lon0, r, tmp);
    out.push(tmp.x, tmp.y, tmp.z);
    latLonToLocal(latDeg, lon1, r, tmp);
    out.push(tmp.x, tmp.y, tmp.z);
  }
}

function pushMeridian(out: number[], lonDeg: number, r: number, segs: number, latMin = -82, latMax = 82, dashed = false) {
  const tmp = new Vector3();
  for (let i = 0; i < segs; i++) {
    if (dashed && i % 2 === 1) continue;
    const lat0 = latMin + (i / segs) * (latMax - latMin);
    const lat1 = latMin + ((i + 1) / segs) * (latMax - latMin);
    latLonToLocal(lat0, lonDeg, r, tmp);
    out.push(tmp.x, tmp.y, tmp.z);
    latLonToLocal(lat1, lonDeg, r, tmp);
    out.push(tmp.x, tmp.y, tmp.z);
  }
}

function pushPolyline(out: number[], pts: [number, number][], r: number, maxStepDeg = 2) {
  const a = new Vector3();
  const b = new Vector3();
  const c = new Vector3();
  for (let i = 0; i < pts.length - 1; i++) {
    latLonToLocal(pts[i][1], pts[i][0], 1, a);
    latLonToLocal(pts[i + 1][1], pts[i + 1][0], 1, b);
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

function makeLines(verts: number[], color: number, opacity: number, renderOrder: number) {
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(verts), 3));
  const mat = relief.liftMaterial(
    new LineBasicMaterial({
      color,
      transparent: true,
      opacity,
      depthWrite: false,
      depthTest: true,
    }),
  );
  const seg = new LineSegments(geo, mat);
  seg.frustumCulled = false;
  seg.renderOrder = renderOrder;
  return seg;
}

export class GraticuleLayer implements Layer {
  id = 'graticule';
  visible = false;
  group = new Group();

  constructor() {
    this.group.visible = false;
    const rGrid = 1.0022;
    const rSpec = 1.0031;

    // 1. Minor 15° grid (excluding 30° multiples & 0°/180°)
    const minor: number[] = [];
    for (let lat = -75; lat <= 75; lat += 15) {
      if (lat % 30 === 0) continue;
      pushParallel(minor, lat, rGrid, 144);
    }
    for (let lon = -165; lon <= 165; lon += 15) {
      if (lon % 30 === 0) continue;
      pushMeridian(minor, lon, rGrid, 72, -80, 80);
    }
    this.group.add(makeLines(minor, 0x9cc8ff, 0.16, 7));

    // 2. Major 30° grid (excluding Equator 0° and Prime/180° meridians)
    const major: number[] = [];
    for (let lat = -60; lat <= 60; lat += 30) {
      if (lat === 0) continue;
      pushParallel(major, lat, rGrid + 0.0002, 180);
    }
    for (let lon = -150; lon <= 150; lon += 30) {
      if (lon === 0) continue;
      pushMeridian(major, lon, rGrid + 0.0002, 90, -85, 85);
    }
    this.group.add(makeLines(major, 0xa8d4ff, 0.30, 7));

    // 3. Equator (0°) — luminous warm gold
    const eq: number[] = [];
    pushParallel(eq, 0, rSpec + 0.0003, 240);
    this.group.add(makeLines(eq, 0xf5c15d, 0.88, 9));

    // 4. Tropics of Cancer (+23.44°) & Capricorn (-23.44°) — dashed solar coral-gold
    const tropics: number[] = [];
    pushParallel(tropics, TROPIC, rSpec, 240, true);
    pushParallel(tropics, -TROPIC, rSpec, 240, true);
    this.group.add(makeLines(tropics, 0xff9c4a, 0.78, 9));

    // 5. Arctic (+66.56°) & Antarctic (-66.56°) Circles — dashed arctic cyan
    const polar: number[] = [];
    pushParallel(polar, POLAR, rSpec, 180, true);
    pushParallel(polar, -POLAR, rSpec, 180, true);
    this.group.add(makeLines(polar, 0x72d6ff, 0.76, 9));

    // 6. Prime Meridian (Greenwich 0°) — luminous emerald-mint
    const prime: number[] = [];
    pushMeridian(prime, 0, rSpec + 0.0003, 140, -90, 90);
    this.group.add(makeLines(prime, 0x6ff0a8, 0.86, 9));

    // 7. International Date Line — 180° reference dashed + real geopolitical zigzag
    const idlRef: number[] = [];
    pushMeridian(idlRef, 180, rSpec, 140, -90, 90, true);
    this.group.add(makeLines(idlRef, 0xd58cff, 0.36, 9));

    const idlReal: number[] = [];
    pushPolyline(idlReal, REAL_IDL, rSpec + 0.0004, 1.5);
    this.group.add(makeLines(idlReal, 0xd58cff, 0.88, 9));
  }

  setVisible(v: boolean) {
    this.visible = v;
    this.group.visible = v;
  }

  update(_ctx: FrameCtx) {
    // Static body-fixed geometry; terrain lift updates automatically via shared relief.uniforms.
  }

  /** Compute smart, decluttered labels on the hemisphere facing the camera. */
  getLabels(camWorld: Vector3, earthMatrix: Matrix4, earthAngle: number): GeoLabelItem[] {
    if (!this.visible) return [];
    const camDist = camWorld.length();
    if (camDist > 16) return [];

    // Camera nadir in body-fixed lat/lon
    const nadir = camWorld.clone().applyAxisAngle(new Vector3(0, 1, 0), -earthAngle).normalize();
    const camLL = localToLatLon(nadir);
    const s = trg();
    const out: GeoLabelItem[] = [];

    const toWorld = (lat: number, lon: number, base = 1.006) => {
      const r = relief.markerR(lat, lon, base);
      return latLonToLocal(lat, lon, r).applyMatrix4(earthMatrix);
    };
    const frontEnough = (lat: number, lon: number, minDot = 0.28) => {
      const v = latLonToLocal(lat, lon, 1);
      return v.dot(nadir) > minDot;
    };

    // Place special parallel titles slightly left/right of camera center longitude so they read cleanly
    const labelLon = Math.round(camLL.lon / 30) * 30 + 14;
    const specials: [string, number, string, string][] = [
      ['eq', 0, s.equator, '#f5c15d'],
      ['tc', TROPIC, s.tropicCancer, '#ff9c4a'],
      ['tcap', -TROPIC, s.tropicCapricorn, '#ff9c4a'],
      ['ac', POLAR, s.arcticCircle, '#72d6ff'],
      ['anc', -POLAR, s.antarcticCircle, '#72d6ff'],
    ];
    for (const [id, lat, text, color] of specials) {
      if (frontEnough(lat, labelLon, 0.25)) {
        out.push({ key: `grat-${id}`, cls: '.geo-spec', world: toWorld(lat, labelLon), text, color });
      }
    }

    // Prime Meridian & IDL labels near camera latitude
    const mLat = Math.max(-52, Math.min(52, Math.round(camLL.lat / 15) * 15 + 7));
    if (frontEnough(mLat, 0, 0.25)) {
      out.push({ key: 'grat-pm', cls: '.geo-spec', world: toWorld(mLat, 0), text: s.primeMeridian, color: '#6ff0a8' });
    }
    if (frontEnough(mLat, 180, 0.25)) {
      out.push({ key: 'grat-idl', cls: '.geo-spec', world: toWorld(mLat, 180), text: s.dateLine, color: '#d58cff' });
    }

    // Degree tick labels (30° steps from orbit, 15° steps when zoomed in)
    const step = camDist < 2.1 ? 15 : 30;
    const tickLon = Math.round(camLL.lon / step) * step;
    const az = getLang() === 'az';
    for (let lat = -75; lat <= 75; lat += step) {
      if (lat === 0) continue;
      if (!frontEnough(lat, tickLon, 0.35)) continue;
      const txt = `${Math.abs(lat)}°${lat > 0 ? (az ? 'Şm' : 'N') : az ? 'C' : 'S'}`;
      out.push({ key: `grat-lat-${lat}`, cls: '.geo-deg', world: toWorld(lat, tickLon, 1.004), text: txt });
    }

    const tickLat = Math.max(-45, Math.min(45, Math.round(camLL.lat / 30) * 30));
    for (let lon = -150; lon <= 180; lon += step) {
      if (lon === 0 || lon === 180) continue;
      if (!frontEnough(tickLat, lon, 0.35)) continue;
      const txt = `${Math.abs(lon)}°${lon > 0 ? (az ? 'Şq' : 'E') : az ? 'Q' : 'W'}`;
      out.push({ key: `grat-lon-${lon}`, cls: '.geo-deg', world: toWorld(tickLat, lon, 1.004), text: txt });
    }

    return out;
  }
}
