/**
 * Seasons & 23.5° Axial Tilt Simulator 3D Layer.
 *
 * Visually renders directly on the 3D Earth:
 *  - Illumination Circle (Terminator ring, 0° solar elevation) + Civil Twilight ring (-6°)
 *  - Earth's Rotation Axis (North–South Pole rod) + Ecliptic Plane reference ring (tilted 23.44°)
 *  - Subsolar Point (zenith beacon where Sun rays hit at 90°) + perpendicular Sun ray beam
 *  - Selected City Latitude Parallel dynamically split into radiant Day Arc & indigo Night Arc
 */
import {
  BufferAttribute,
  BufferGeometry,
  Group,
  Line,
  LineBasicMaterial,
  LineLoop,
  LineSegments,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  RingGeometry,
  SphereGeometry,
  Vector3,
} from 'three';
import { DEG, latLonToLocal } from '../../astro/astro';
import { relief } from '../../globe/relief';
import { fmtFixed } from '../../ui/format';
import { getLang } from '../../ui/i18n';
import { trg } from '../../ui/i18n-geo';
import type { FrameCtx, Layer } from '../types';
import type { GeoLabelItem } from './graticule';
import { OBLIQUITY_DEG, SEASON_CITIES, solarGeometry } from './math';

const RING_SEGS = 180;
const PARALLEL_SEGS = 180;

export interface SelectedSeasonCity {
  id: string;
  lat: number;
  lon: number;
  nameEn: string;
  nameAz: string;
}

export class SeasonsLayer implements Layer {
  id = 'seasons';
  visible = false;
  group = new Group();
  city: SelectedSeasonCity = SEASON_CITIES[0]; // Default: Baku
  onChange: (() => void) | null = null;

  private terminatorLine: LineLoop;
  private terminatorPos: Float32Array;
  private twilightLine: LineLoop;
  private twilightPos: Float32Array;
  private axisLine: Line;
  private eclipticRing: LineLoop;
  private subsolarRing: Mesh;
  private subsolarDot: Mesh;
  private sunRayLine: Line;
  private sunRayPos: Float32Array;
  private cityPin: Mesh;
  private dayArcLine: LineSegments;
  private nightArcLine: LineSegments;
  private dayArcBuf = new Float32Array(PARALLEL_SEGS * 2 * 3);
  private nightArcBuf = new Float32Array(PARALLEL_SEGS * 2 * 3);

  private lastSunBody = new Vector3(1, 0, 0);
  private lastSubsolar = { lat: 0, lon: 0 };

  constructor() {
    this.group.visible = false;

    // 1. Illumination Circle (Terminator, dot(n, sun) = 0)
    this.terminatorPos = new Float32Array(RING_SEGS * 3);
    const termGeo = new BufferGeometry();
    termGeo.setAttribute('position', new BufferAttribute(this.terminatorPos, 3));
    const termMat = relief.liftMaterial(
      new LineBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.92, depthWrite: false }),
    );
    this.terminatorLine = new LineLoop(termGeo, termMat);
    this.terminatorLine.frustumCulled = false;
    this.terminatorLine.renderOrder = 11;
    this.group.add(this.terminatorLine);

    // 2. Civil Twilight ring (-6° solar depression)
    this.twilightPos = new Float32Array(RING_SEGS * 3);
    const twiGeo = new BufferGeometry();
    twiGeo.setAttribute('position', new BufferAttribute(this.twilightPos, 3));
    const twiMat = relief.liftMaterial(
      new LineBasicMaterial({ color: 0x6f94ff, transparent: true, opacity: 0.36, depthWrite: false }),
    );
    this.twilightLine = new LineLoop(twiGeo, twiMat);
    this.twilightLine.frustumCulled = false;
    this.twilightLine.renderOrder = 10;
    this.group.add(this.twilightLine);

    // 3. Earth's Rotation Axis (North–South Pole rod extending above the poles)
    const axisGeo = new BufferGeometry().setFromPoints([
      new Vector3(0, -1.42, 0),
      new Vector3(0, 1.42, 0),
    ]);
    this.axisLine = new Line(
      axisGeo,
      new LineBasicMaterial({ color: 0x9cd8ff, transparent: true, opacity: 0.65, depthWrite: false }),
    );
    this.axisLine.renderOrder = 9;
    this.group.add(this.axisLine);

    // Pole caps
    const poleGeo = new SphereGeometry(0.011, 14, 14);
    const poleMat = new MeshBasicMaterial({ color: 0xbfe6ff });
    const np = new Mesh(poleGeo, poleMat);
    np.position.set(0, 1.42, 0);
    const sp = new Mesh(poleGeo, poleMat);
    sp.position.set(0, -1.42, 0);
    this.group.add(np, sp);

    // 4. Ecliptic Plane Reference Ring (tilted 23.44° from equator around Earth's orbit plane)
    const ecPts: Vector3[] = [];
    const ecR = 1.24;
    for (let i = 0; i < 120; i++) {
      const a = (i / 120) * Math.PI * 2;
      ecPts.push(new Vector3(ecR * Math.cos(a), 0, ecR * Math.sin(a)));
    }
    const ecGeo = new BufferGeometry().setFromPoints(ecPts);
    this.eclipticRing = new LineLoop(
      ecGeo,
      new LineBasicMaterial({ color: 0xf2b45a, transparent: true, opacity: 0.32, depthWrite: false }),
    );
    this.eclipticRing.rotation.x = OBLIQUITY_DEG * DEG;
    this.eclipticRing.renderOrder = 7;
    this.group.add(this.eclipticRing);

    // 5. Subsolar Point beacon + Perpendicular Sun Ray beam
    this.subsolarRing = new Mesh(
      new RingGeometry(0.012, 0.019, 32),
      new MeshBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.96, side: 2, depthWrite: false }),
    );
    this.subsolarRing.renderOrder = 14;
    this.subsolarDot = new Mesh(
      new SphereGeometry(0.009, 14, 14),
      new MeshBasicMaterial({ color: 0xfff2c2 }),
    );
    this.subsolarDot.renderOrder = 15;

    this.sunRayPos = new Float32Array(6);
    const rayGeo = new BufferGeometry();
    rayGeo.setAttribute('position', new BufferAttribute(this.sunRayPos, 3));
    this.sunRayLine = new Line(
      rayGeo,
      new LineBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.82, depthWrite: false }),
    );
    this.sunRayLine.frustumCulled = false;
    this.sunRayLine.renderOrder = 13;
    this.group.add(this.subsolarRing, this.subsolarDot, this.sunRayLine);

    // 6. Selected City Latitude Parallel split into Day Arc (gold) & Night Arc (indigo)
    const dayGeo = new BufferGeometry();
    dayGeo.setAttribute('position', new BufferAttribute(this.dayArcBuf, 3));
    dayGeo.setDrawRange(0, 0);
    this.dayArcLine = new LineSegments(
      dayGeo,
      relief.liftMaterial(new LineBasicMaterial({ color: 0xffcc5c, transparent: true, opacity: 0.95, depthWrite: false })),
    );
    this.dayArcLine.frustumCulled = false;
    this.dayArcLine.renderOrder = 12;

    const nightGeo = new BufferGeometry();
    nightGeo.setAttribute('position', new BufferAttribute(this.nightArcBuf, 3));
    nightGeo.setDrawRange(0, 0);
    this.nightArcLine = new LineSegments(
      nightGeo,
      relief.liftMaterial(new LineBasicMaterial({ color: 0x5d82ff, transparent: true, opacity: 0.85, depthWrite: false })),
    );
    this.nightArcLine.frustumCulled = false;
    this.nightArcLine.renderOrder = 12;

    this.cityPin = new Mesh(
      new RingGeometry(0.006, 0.011, 24),
      new MeshBasicMaterial({ color: 0x6ff0a8, transparent: true, opacity: 0.98, side: 2, depthWrite: false }),
    );
    this.cityPin.renderOrder = 15;
    this.group.add(this.dayArcLine, this.nightArcLine, this.cityPin);
  }

  setCity(city: SelectedSeasonCity) {
    this.city = city;
    this.onChange?.();
  }

  setCustomPoint(lat: number, lon: number) {
    // The city record stores both names up front, so each language is built explicitly (not via getLang()).
    const coord = (az: boolean) => {
      const ns = lat >= 0 ? (az ? 'Şm' : 'N') : az ? 'C' : 'S';
      const ew = lon >= 0 ? (az ? 'Şq' : 'E') : az ? 'Q' : 'W';
      const f = (v: number) => (az ? Math.abs(v).toFixed(1).replace('.', ',') : Math.abs(v).toFixed(1));
      return `${f(lat)}° ${ns}, ${f(lon)}° ${ew}`;
    };
    this.city = {
      id: 'custom',
      lat,
      lon,
      nameEn: coord(false),
      nameAz: coord(true),
    };
    this.onChange?.();
  }

  setVisible(v: boolean) {
    this.visible = v;
    this.group.visible = v;
  }

  update(ctx: FrameCtx) {
    if (!this.visible) return;
    const { subsolarLat, subsolarLon, sunBodyDir } = solarGeometry(ctx.date);
    this.lastSunBody.copy(sunBodyDir);
    this.lastSubsolar = { lat: subsolarLat, lon: subsolarLon };

    // Build orthonormal basis (u, v) perpendicular to sunBodyDir
    const ref = Math.abs(sunBodyDir.y) > 0.9 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0);
    const u = new Vector3().crossVectors(ref, sunBodyDir).normalize();
    const v = new Vector3().crossVectors(sunBodyDir, u).normalize();

    const rTerm = 1.0044;
    const rTwi = 1.0034;
    const twiCos = Math.cos(6 * DEG);
    const twiSin = Math.sin(6 * DEG);

    for (let i = 0; i < RING_SEGS; i++) {
      const a = (i / RING_SEGS) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const dx = u.x * ca + v.x * sa;
      const dy = u.y * ca + v.y * sa;
      const dz = u.z * ca + v.z * sa;

      const idx = i * 3;
      this.terminatorPos[idx] = dx * rTerm;
      this.terminatorPos[idx + 1] = dy * rTerm;
      this.terminatorPos[idx + 2] = dz * rTerm;

      // Twilight ring sits 6° into the night hemisphere (-sunBodyDir)
      this.twilightPos[idx] = (dx * twiCos - sunBodyDir.x * twiSin) * rTwi;
      this.twilightPos[idx + 1] = (dy * twiCos - sunBodyDir.y * twiSin) * rTwi;
      this.twilightPos[idx + 2] = (dz * twiCos - sunBodyDir.z * twiSin) * rTwi;
    }
    this.terminatorLine.geometry.attributes.position.needsUpdate = true;
    this.twilightLine.geometry.attributes.position.needsUpdate = true;

    // Align ecliptic ring with the Sun direction in the body frame!
    // Vernal equinox in scene frame is +X; in Earth-fixed frame it rotates by -siderealAngle.
    // Even simpler: compute exact normal to ecliptic in Earth-fixed frame!
    // In equatorial scene frame (X=vernal equinox, Y=North pole, Z=-Y_eq), the ecliptic pole is
    // (0, cos(ε), sin(ε)). Rotating into body frame by -earthAngle gives the exact ecliptic normal!
    const theta = ctx.earthMatrix.elements;
    // Matrix4.elements is column-major rotation about Y by +siderealAngle: R_y(θ)
    // Ecliptic pole in world frame: (0, cos(ε), sin(ε))
    const cosE = Math.cos(OBLIQUITY_DEG * DEG);
    const sinE = Math.sin(OBLIQUITY_DEG * DEG);
    // Transform world (0, cosE, sinE) by R_y(-θ) = transpose(earthMatrix)
    const epLocal = new Vector3(
      theta[2] * sinE,
      cosE,
      theta[10] * sinE,
    ).normalize();
    this.eclipticRing.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), epLocal);

    // Subsolar beacon + perpendicular Sun ray beam
    const subR = relief.markerR(subsolarLat, subsolarLon, 1.006);
    const subPos = sunBodyDir.clone().multiplyScalar(subR);
    this.subsolarRing.position.copy(subPos);
    this.subsolarRing.lookAt(subPos.clone().multiplyScalar(2));
    const pulse = 1 + 0.14 * Math.sin(ctx.t * 3.5);
    this.subsolarRing.scale.setScalar(pulse);
    this.subsolarDot.position.copy(subPos);

    this.sunRayPos[0] = sunBodyDir.x * (subR + 0.005);
    this.sunRayPos[1] = sunBodyDir.y * (subR + 0.005);
    this.sunRayPos[2] = sunBodyDir.z * (subR + 0.005);
    this.sunRayPos[3] = sunBodyDir.x * 1.44;
    this.sunRayPos[4] = sunBodyDir.y * 1.44;
    this.sunRayPos[5] = sunBodyDir.z * 1.44;
    this.sunRayLine.geometry.attributes.position.needsUpdate = true;

    // Selected city latitude parallel split into Day Arc & Night Arc
    const cityLat = this.city.lat;
    const rPar = 1.0046;
    const h0 = Math.sin(-0.833 * DEG);
    const p0 = new Vector3();
    const p1 = new Vector3();
    const mid = new Vector3();
    let dCount = 0;
    let nCount = 0;
    for (let i = 0; i < PARALLEL_SEGS; i++) {
      const lon0 = -180 + (i / PARALLEL_SEGS) * 360;
      const lon1 = -180 + ((i + 1) / PARALLEL_SEGS) * 360;
      latLonToLocal(cityLat, lon0, rPar, p0);
      latLonToLocal(cityLat, lon1, rPar, p1);
      mid.copy(p0).add(p1).normalize();
      const isDay = mid.dot(sunBodyDir) >= h0;
      if (isDay) {
        const o = dCount * 3;
        this.dayArcBuf[o] = p0.x;
        this.dayArcBuf[o + 1] = p0.y;
        this.dayArcBuf[o + 2] = p0.z;
        this.dayArcBuf[o + 3] = p1.x;
        this.dayArcBuf[o + 4] = p1.y;
        this.dayArcBuf[o + 5] = p1.z;
        dCount += 2;
      } else {
        const o = nCount * 3;
        this.nightArcBuf[o] = p0.x;
        this.nightArcBuf[o + 1] = p0.y;
        this.nightArcBuf[o + 2] = p0.z;
        this.nightArcBuf[o + 3] = p1.x;
        this.nightArcBuf[o + 4] = p1.y;
        this.nightArcBuf[o + 5] = p1.z;
        nCount += 2;
      }
    }
    this.dayArcLine.geometry.setDrawRange(0, dCount);
    this.dayArcLine.geometry.attributes.position.needsUpdate = true;
    this.nightArcLine.geometry.setDrawRange(0, nCount);
    this.nightArcLine.geometry.attributes.position.needsUpdate = true;

    // Selected city beacon
    const cR = relief.markerR(this.city.lat, this.city.lon, 1.0065);
    const cPos = latLonToLocal(this.city.lat, this.city.lon, cR);
    this.cityPin.position.copy(cPos);
    this.cityPin.lookAt(cPos.clone().multiplyScalar(2));
    const alt = Math.max(0.05, ctx.camera.position.length() - 1);
    this.cityPin.scale.setScalar(Math.min(2.0, Math.max(0.5, alt * 0.55)));
  }

  getLabels(camWorld: Vector3, earthMatrix: Matrix4): GeoLabelItem[] {
    if (!this.visible || camWorld.length() > 16) return [];
    const s = trg();
    const out: GeoLabelItem[] = [];

    // Subsolar label
    const subWorld = this.lastSunBody.clone().multiplyScalar(1.06).applyMatrix4(earthMatrix);
    const az = getLang() === 'az';
    const ns = this.lastSubsolar.lat >= 0 ? (az ? 'Şm' : 'N') : az ? 'C' : 'S';
    out.push({
      key: 'sea-subsolar',
      cls: '.geo-pin',
      world: subWorld,
      text: `${s.subsolar} · ${fmtFixed(Math.abs(this.lastSubsolar.lat), 1)}° ${ns}`,
      color: '#ffd166',
    });

    // North Pole / Axis Tilt label
    const npWorld = new Vector3(0, 1.45, 0).applyMatrix4(earthMatrix);
    out.push({
      key: 'sea-np',
      cls: '.geo-spec',
      world: npWorld,
      text: `${s.northPole} (${s.axisTiltTag})`,
      color: '#9cd8ff',
    });

    // Selected city label
    const cityName = getLang() === 'az' ? this.city.nameAz : this.city.nameEn;
    const cR = relief.markerR(this.city.lat, this.city.lon, 1.012);
    const cWorld = latLonToLocal(this.city.lat, this.city.lon, cR).applyMatrix4(earthMatrix);
    out.push({
      key: 'sea-city',
      cls: '.geo-pin',
      world: cWorld,
      text: cityName,
      color: '#6ff0a8',
    });

    return out;
  }
}
