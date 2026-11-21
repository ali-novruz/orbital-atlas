/**
 * Cinematic camera rig.
 *
 * Globe mode: the user looks at a surface point (lat/lon, Earth-fixed). The camera sits "south" of it at
 * distance D from the Earth centre and pitches up as it gets close, so low passes show the limb, the
 * atmosphere and the horizon instead of a flat map.
 * Target mode: the camera orbits a moving point (a satellite, the Moon) in the inertial frame.
 * Every change of mode is a flight: camera position is slerped around the Earth (with an arc lift) so
 * transitions never cut through the planet.
 */
import { MathUtils, PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { DEG, latLonToLocal } from '../astro/astro';

export type GlobeView = { kind: 'globe'; lat: number; lon: number; dist: number };
export type TargetView = {
  kind: 'target';
  get: () => Vector3;
  /** Offset direction (world) from target to camera; distance separate. */
  az: number;
  el: number;
  dist: number;
  minDist: number;
  maxDist: number;
  label?: string;
};
export type View = GlobeView | TargetView;

const Y = new Vector3(0, 1, 0);
const tmpA = new Vector3();
const tmpB = new Vector3();
const tmpQ = new Quaternion();

const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

export const GLOBE_MIN = 1.045;
export const GLOBE_MAX = 60;

export class CameraRig {
  view: View = { kind: 'globe', lat: 20, lon: 20, dist: 3.2 };
  /** Earth rotation angle (rad) – set every frame by the app. */
  earthAngle = 0;
  /** Smoothed zoom target. */
  private distTarget = 3.2;
  private vel = { x: 0, y: 0 };
  private transition: { pos: Vector3; look: Vector3; up: Vector3; t: number; dur: number; lift: number } | null = null;
  private lastInput = performance.now();
  private pointers = new Map<number, { x: number; y: number }>();
  private dragMoved = 0;
  private pinchDist = 0;
  private lookNow = new Vector3();
  private upNow = new Vector3(0, 1, 0);
  autoRotate = true;
  onClick: (x: number, y: number) => void = () => {};
  onHover: (x: number, y: number) => void = () => {};
  onUserInput: () => void = () => {};

  constructor(public camera: PerspectiveCamera, private dom: HTMLElement) {
    dom.addEventListener('pointerdown', this.down);
    window.addEventListener('pointermove', this.move);
    window.addEventListener('pointerup', this.up);
    window.addEventListener('pointercancel', this.up);
    dom.addEventListener('wheel', this.wheel, { passive: false });
    dom.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  get transitioning() {
    return this.transition !== null;
  }

  get idleSeconds() {
    return (performance.now() - this.lastInput) / 1000;
  }

  markInput() {
    this.lastInput = performance.now();
    this.onUserInput();
  }

  /** Altitude of the camera above the surface in Earth radii. */
  altitude() {
    return this.camera.position.length() - 1;
  }

  flyTo(view: View, duration = 2.6) {
    const from = this.camera.position.clone();
    const angle = from.angleTo(this.desired(view).pos);
    this.transition = {
      pos: from,
      look: this.lookNow.clone(),
      up: this.upNow.clone(),
      t: 0,
      dur: duration,
      lift: Math.min(1.4, angle * 0.55),
    };
    this.view = view;
    this.distTarget = view.dist;
    this.vel.x = this.vel.y = 0;
  }

  /** Instantly jump (used for the opening shot). */
  set(view: View) {
    this.view = view;
    this.distTarget = view.dist;
    this.transition = null;
  }

  zoomBy(factor: number) {
    const v = this.view;
    const min = v.kind === 'globe' ? GLOBE_MIN : v.minDist;
    const max = v.kind === 'globe' ? GLOBE_MAX : v.maxDist;
    if (v.kind === 'globe') {
      const alt = Math.max(this.distTarget - 1, 1e-4) * factor;
      this.distTarget = MathUtils.clamp(1 + alt, min, max);
    } else {
      this.distTarget = MathUtils.clamp(this.distTarget * factor, min, max);
    }
  }

  // --- input -----------------------------------------------------------
  private down = (e: PointerEvent) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.dragMoved = 0;
    if (this.pointers.size === 2) this.pinchDist = this.pinchSpan();
    this.dom.setPointerCapture?.(e.pointerId);
    this.markInput();
  };

  private move = (e: PointerEvent) => {
    const p = this.pointers.get(e.pointerId);
    if (!p) {
      if (e.target === this.dom) this.onHover(e.clientX, e.clientY);
      return;
    }
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    p.x = e.clientX;
    p.y = e.clientY;
    if (this.pointers.size === 2) {
      const span = this.pinchSpan();
      if (this.pinchDist > 0) this.zoomBy(this.pinchDist / span);
      this.pinchDist = span;
      this.dragMoved += 10;
      return;
    }
    this.dragMoved += Math.abs(dx) + Math.abs(dy);
    if (this.dragMoved < 3) return;
    this.applyDrag(dx, dy);
    this.vel.x = dx;
    this.vel.y = dy;
    this.markInput();
  };

  private up = (e: PointerEvent) => {
    if (!this.pointers.has(e.pointerId)) return;
    this.pointers.delete(e.pointerId);
    if (this.pointers.size === 0 && this.dragMoved < 5 && e.target === this.dom) this.onClick(e.clientX, e.clientY);
    if (this.pointers.size < 2) this.pinchDist = 0;
  };

  private wheel = (e: WheelEvent) => {
    e.preventDefault();
    const delta = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
    this.zoomBy(Math.exp(delta * 0.0012));
    this.markInput();
  };

  private pinchSpan() {
    const [a, b] = [...this.pointers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y) || 1;
  }

  private applyDrag(dx: number, dy: number) {
    const v = this.view;
    if (this.transition) return;
    if (v.kind === 'globe') {
      const k = MathUtils.clamp((v.dist - 1) * 0.0021, 0.00006, 0.004) / DEG; // deg per px
      v.lon -= dx * k / Math.max(0.25, Math.cos(v.lat * DEG));
      v.lat = MathUtils.clamp(v.lat + dy * k, -84, 84);
    } else {
      v.az -= dx * 0.005;
      v.el = MathUtils.clamp(v.el + dy * 0.005, -1.45, 1.45);
    }
  }

  // --- solve -----------------------------------------------------------
  /** Auto pitch (radians) for a camera at distance D: look toward the horizon when low. */
  static pitchFor(dist: number) {
    const alt = dist - 1;
    return (1 - MathUtils.smoothstep(alt, 0.06, 1.1)) * 52 * DEG;
  }

  /** Angular offset β (rad) between the camera nadir and the looked-at surface point for pitch p. */
  static betaFor(dist: number, pitch: number) {
    if (pitch < 1e-4) return 0;
    const tp = Math.tan(pitch);
    let b = pitch * (dist - 1);
    for (let i = 0; i < 12; i++) {
      const f = Math.sin(b) - tp * (dist - Math.cos(b));
      const df = Math.cos(b) - tp * Math.sin(b);
      if (Math.abs(df) < 1e-5) break;
      b -= Math.max(-0.3, Math.min(0.3, f / df));
      if (!isFinite(b)) return 0;
    }
    return MathUtils.clamp(b, 0, Math.acos(Math.min(1, 1 / Math.max(dist, 1.0001))) * 0.95);
  }

  private desired(view: View) {
    if (view.kind === 'globe') {
      const pitch = CameraRig.pitchFor(view.dist);
      const beta = CameraRig.betaFor(view.dist, pitch);
      const rot = this.earthAngle;
      const look = latLonToLocal(view.lat, view.lon, 1, new Vector3()).applyAxisAngle(Y, rot);
      // Camera nadir = look point moved south by beta along its meridian.
      const camDir = latLonToLocal(view.lat - beta / DEG, view.lon, 1, new Vector3()).applyAxisAngle(Y, rot);
      const pos = camDir.multiplyScalar(view.dist);
      // When high above, look at the centre (identical line of sight, but stable).
      const lookPt = beta === 0 ? new Vector3() : look;
      const north = latLonToLocal(Math.min(view.lat + 1, 89.9), view.lon, 1, new Vector3())
        .applyAxisAngle(Y, rot)
        .sub(look)
        .normalize();
      return { pos, look: lookPt, up: north };
    }
    const target = view.get();
    const off = new Vector3(
      Math.cos(view.el) * Math.cos(view.az),
      Math.sin(view.el),
      -Math.cos(view.el) * Math.sin(view.az),
    ).multiplyScalar(view.dist);
    // Offset is expressed in a frame whose "up" is the radial direction at the target.
    const radial = tmpA.copy(target).normalize();
    tmpQ.setFromUnitVectors(Y, radial.lengthSq() > 0 ? radial : Y);
    off.applyQuaternion(tmpQ);
    return { pos: target.clone().add(off), look: target.clone(), up: radial.clone() };
  }

  update(dt: number) {
    const v = this.view;
    // Inertia
    if (this.pointers.size === 0 && (Math.abs(this.vel.x) > 0.01 || Math.abs(this.vel.y) > 0.01)) {
      this.applyDrag(this.vel.x, this.vel.y);
      const decay = Math.exp(-dt * 5.5);
      this.vel.x *= decay;
      this.vel.y *= decay;
    }
    // Smooth zoom
    const k = 1 - Math.exp(-dt * 7);
    v.dist += (this.distTarget - v.dist) * k;
    // Idle drift
    if (this.autoRotate && v.kind === 'globe' && !this.transition && this.idleSeconds > 12) {
      const ramp = MathUtils.smoothstep(this.idleSeconds, 12, 18);
      v.lon += dt * 2.2 * ramp;
    }

    const d = this.desired(v);
    if (this.transition) {
      const tr = this.transition;
      tr.t += dt / tr.dur;
      const e = easeInOut(Math.min(tr.t, 1));
      const rA = tr.pos.length();
      const rB = d.pos.length();
      const dirA = tmpA.copy(tr.pos).normalize();
      const dirB = tmpB.copy(d.pos).normalize();
      const q = new Quaternion().setFromUnitVectors(dirA, dirB);
      const dir = dirA.clone().applyQuaternion(new Quaternion().slerp(q, e));
      // Arc: rise out mid-flight proportional to angular distance.
      const r = MathUtils.lerp(rA, rB, e) * (1 + tr.lift * Math.sin(Math.PI * e));
      this.camera.position.copy(dir.multiplyScalar(r));
      this.lookNow.lerpVectors(tr.look, d.look, e);
      this.upNow.lerpVectors(tr.up, d.up, e);
      if (this.upNow.lengthSq() < 1e-4) this.upNow.copy(e < 0.5 ? tr.up : d.up); // opposite ups: no zero vector
      this.upNow.normalize();
      if (tr.t >= 1) this.transition = null;
    } else {
      this.camera.position.copy(d.pos);
      this.lookNow.copy(d.look);
      this.upNow.copy(d.up);
    }
    this.camera.up.copy(this.upNow);
    this.camera.lookAt(this.lookNow);
  }

  /** Current look-at point (world). */
  get look() {
    return this.lookNow;
  }
}
