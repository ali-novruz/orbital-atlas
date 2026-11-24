/**
 * Aircraft in flight (OpenSky Network anonymous state vectors).
 * Positions are advanced along great circles from the last report using reported ground speed and track
 * (≤ 20 min). Altitude is exaggerated so aircraft ride above the cloud deck.
 */
import { AdditiveBlending, BufferAttribute, BufferGeometry, Group, Points, ShaderMaterial, Uniform, Vector3 } from 'three';
import type { AircraftRow } from '../data/feeds';
import { toScreen, type FrameCtx, type Layer } from './types';
import { RELIEF_GLSL, relief } from '../globe/relief';

const MAX_EXTRAPOLATION_S = 20 * 60;

const VERT = /* glsl */ `
  ${RELIEF_GLSL}
  attribute vec4 aState; // lat, lon (deg), track (deg), speed (m/s)
  attribute float aAlt;  // metres
  uniform float uDt;
  uniform float uPixelRatio;
  uniform float uSel;
  varying float vAngle;
  varying float vAlt;
  varying float vSel;
  const float D2R = 0.017453292519943295;
  vec3 local(float lat, float lon, float r) {
    return vec3(r * cos(lat) * cos(lon), r * sin(lat), -r * cos(lat) * sin(lon));
  }
  void main() {
    float lat = aState.x * D2R, lon = aState.y * D2R, th = aState.z * D2R;
    float d = aState.w * uDt / 6371000.0;
    float lat2 = asin(sin(lat) * cos(d) + cos(lat) * sin(d) * cos(th));
    float lon2 = lon + atan(sin(th) * sin(d) * cos(lat), cos(d) - sin(lat) * sin(lat2));
    vec3 dir = local(lat2, lon2, 1.0);
    float r = markerR(dir, 1.0078 + aAlt / 6371000.0 * 2.0);
    vec3 p = dir * r;
    // Heading on screen: project a point slightly ahead along the track.
    float d2 = d + 0.002;
    float lat3 = asin(sin(lat) * cos(d2) + cos(lat) * sin(d2) * cos(th));
    float lon3 = lon + atan(sin(th) * sin(d2) * cos(lat), cos(d2) - sin(lat) * sin(lat3));
    vec4 c0 = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
    vec4 c1 = projectionMatrix * modelViewMatrix * vec4(local(lat3, lon3, r), 1.0);
    vec2 s = c1.xy / c1.w - c0.xy / c0.w;
    vAngle = atan(s.y, s.x);
    vAlt = aAlt;
    vSel = float(abs(float(gl_VertexID) - uSel) < 0.5);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    float dist = -mv.z;
    gl_PointSize = uPixelRatio * clamp(7.0 / dist, 2.6, 16.0) * (1.0 + vSel * 1.2);
    gl_Position = c0;
  }
`;
const FRAG = /* glsl */ `
  varying float vAngle;
  varying float vAlt;
  varying float vSel;
  void main() {
    vec2 q = gl_PointCoord * 2.0 - 1.0;
    q.y = -q.y;
    float c = cos(-vAngle), s = sin(-vAngle);
    q = vec2(c * q.x - s * q.y, s * q.x + c * q.y); // rotate so +x is the direction of travel
    // Arrowhead
    float body = max(abs(q.y) - (0.55 - (q.x + 0.6) * 0.5), q.x - 0.65);
    body = max(body, -q.x - 0.6);
    float a = smoothstep(0.08, -0.04, body);
    float ring = vSel * smoothstep(0.1, 0.0, abs(length(q) - 0.9));
    if (a + ring < 0.01) discard;
    vec3 col = mix(vec3(0.55, 0.95, 0.85), vec3(0.85, 1.0, 0.95), smoothstep(3000.0, 11000.0, vAlt));
    gl_FragColor = vec4(col * (a * 0.55 + ring * 1.4), 1.0);
  }
`;

export class AircraftLayer implements Layer {
  id = 'aircraft';
  visible = false;
  group = new Group();
  rows: AircraftRow[] = [];
  dataTime = 0; // ms
  private points: Points | null = null;
  private mat: ShaderMaterial;
  private tmp = new Vector3();
  /** True when the simulated time is too far from the data to extrapolate honestly. */
  outOfRange = false;

  constructor() {
    this.group.visible = false;
    this.mat = new ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: { ...relief.uniforms, uDt: new Uniform(0), uPixelRatio: new Uniform(Math.min(devicePixelRatio, 2)), uSel: new Uniform(-1) },
    });
  }

  setData(d: { time: number; states: AircraftRow[] }) {
    this.rows = d.states;
    this.dataTime = d.time * 1000;
    const n = this.rows.length;
    const st = new Float32Array(n * 4);
    const alt = new Float32Array(n);
    const pos = new Float32Array(n * 3);
    this.rows.forEach((r, i) => {
      st.set([r[4], r[3], r[7], r[6]], i * 4);
      alt[i] = r[5];
    });
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(pos, 3));
    g.setAttribute('aState', new BufferAttribute(st, 4));
    g.setAttribute('aAlt', new BufferAttribute(alt, 1));
    if (this.points) {
      this.group.remove(this.points);
      this.points.geometry.dispose();
    }
    this.points = new Points(g, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 15;
    this.group.add(this.points);
  }

  setVisible(v: boolean) {
    this.visible = v;
    this.group.visible = v && !this.outOfRange;
  }

  select(icao: string | null) {
    this.mat.uniforms.uSel.value = icao ? this.rows.findIndex((r) => r[0] === icao) : -1;
  }

  private dt(now: number) {
    return (now - this.dataTime) / 1000;
  }

  update(ctx: FrameCtx) {
    const dt = this.dt(ctx.now);
    this.outOfRange = this.rows.length > 0 && (dt < -60 || dt > MAX_EXTRAPOLATION_S);
    this.group.visible = this.visible && !this.outOfRange;
    this.mat.uniforms.uDt.value = Math.max(0, Math.min(dt, MAX_EXTRAPOLATION_S));
  }

  /** Same great-circle advance as the shader, for picking and the dossier. */
  localOf(i: number, now: number, out = new Vector3()) {
    const r = this.rows[i];
    const D = Math.PI / 180;
    const lat = r[4] * D;
    const lon = r[3] * D;
    const th = r[7] * D;
    const d = (r[6] * Math.max(0, Math.min(this.dt(now), MAX_EXTRAPOLATION_S))) / 6371000;
    const lat2 = Math.asin(Math.sin(lat) * Math.cos(d) + Math.cos(lat) * Math.sin(d) * Math.cos(th));
    const lon2 = lon + Math.atan2(Math.sin(th) * Math.sin(d) * Math.cos(lat), Math.cos(d) - Math.sin(lat) * Math.sin(lat2));
    const R = relief.markerR(lat2 / D, lon2 / D, 1.0078 + (r[5] / 6371000) * 2);
    return out.set(R * Math.cos(lat2) * Math.cos(lon2), R * Math.sin(lat2), -R * Math.cos(lat2) * Math.sin(lon2));
  }

  pick(x: number, y: number, ctx: FrameCtx, maxPx: number) {
    if (!this.group.visible) return null;
    let bestI = -1;
    let bestD = maxPx;
    const s = { x: 0, y: 0 };
    for (let i = 0; i < this.rows.length; i++) {
      const w = this.localOf(i, ctx.now, this.tmp).applyMatrix4(ctx.earthMatrix);
      if (!toScreen(w, ctx, s)) continue;
      const d = Math.hypot(s.x - x, s.y - y);
      if (d < bestD) {
        bestD = d;
        bestI = i;
      }
    }
    if (bestI < 0) return null;
    const i = bestI;
    return {
      px: bestD + 2, // satellites/events win ties
      pick: {
        kind: 'aircraft' as const,
        id: this.rows[i][0],
        data: { row: this.rows[i], index: i },
        world: () => this.localOf(i, ctx.now).applyMatrix4(ctx.earthMatrix),
      },
    };
  }
}
