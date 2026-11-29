/**
 * Cinematic camera rig.
 *
 * Globe mode: the user looks at a surface point (lat/lon, Earth-fixed). The camera sits behind it (opposite the
 * heading, north by default) at distance D from the Earth centre and pitches up as it gets close; at the lowest
 * altitudes it looks almost level, so mountain ranges stand against the horizon and the atmosphere.
 * The camera never goes below the terrain (exaggerated relief) under it.
 * Target mode: the camera orbits a moving point (a satellite, the Moon) in the inertial frame.
 * Every change of mode is a flight: camera position is slerped around the Earth (with an arc lift) so
 * transitions never cut through the planet.
 */
import { MathUtils, Matrix4, PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { DEG, latLonToLocal } from '../astro/astro';
import { prefersReducedMotion } from './motion';

/** hdg: compass direction the camera faces (degrees, 0 = north). */
export type GlobeView = { kind: 'globe'; lat: number; lon: number; dist: number; hdg?: number };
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
/** Standing on the ground at an observer, looking at azimuth/elevation (radians). Frame is Earth-local. */
export type GroundView = {
  kind: 'ground';
  pos: Vector3;
  east: Vector3;
  north: Vector3;
  up: Vector3;
  az: number;
  el: number;
  fov: number;
  dist: number;
};
/** Free cinematic camera defined by world-space position, look target and up vector (used for solar limb shots). */
export type FreeView = {
  kind: 'free';
  get: () => { pos: Vector3; look: Vector3; up: Vector3 };
  dist: number;
};
export type View = GlobeView | TargetView | GroundView | FreeView;

export interface CinematicDrift {
  /** Globe longitude drift (deg/s). */
  lon?: number;
  /** Globe heading slow pan (deg/s). */
  hdg?: number;
  /** Target azimuth slow orbit (rad/s). */
  az?: number;
  /** Target elevation gentle wave amplitude (rad) & speed (rad/s). */
  elWave?: { base: number; amp: number; speed: number; t: number };
  /** Subtle zoom breathing multiplier per second (e.g. -0.004 gently pushes in). */
  zoom?: number;
}

const Y = new Vector3(0, 1, 0);
const tmpA = new Vector3();
const tmpB = new Vector3();
const tmpQ = new Quaternion();

const smooth = (x: number, a: number, b: number) => MathUtils.smoothstep(x, a, b);
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

export const GLOBE_MIN = 1.0012;
/** Far enough to frame this week's asteroid flybys (0.05 au ≈ 1,170 Earth radii) around the Earth. */
export const GLOBE_MAX = 3200;
/** Beyond this distance the globe view stops co-rotating with the Earth: near space stays still against the stars. */
const INERTIAL_FROM = 12;
const INERTIAL_FULL = 40;

export class CameraRig {
  view: View = { kind: 'globe', lat: 20, lon: 20, dist: 3.2 };
  /** Earth rotation angle (rad) – set every frame by the app. */
  earthAngle = 0;
  /** Smoothed zoom target. */
  private distTarget = 3.2;
  private vel = { x: 0, y: 0 };
  private transition: {
    pos: Vector3;
    look: Vector3;
    up: Vector3;
    t: number;
    dur: number;
    lift: number;
    quat: Quaternion;
    fov: number;
    ground: 'to' | 'from' | null;
    /** Earth ↔ near-space flights: log-scaled radius, gaze slerped onto the live target. */
    deep: boolean;
  } | null = null;
  private lastEarthAngle = NaN;
  readonly baseFov: number;
  private fovTarget = 70;
  private lastInput = performance.now();
  private pointers = new Map<number, { x: number; y: number }>();
  private dragMoved = 0;
  private pinchDist = 0;
  private lookNow = new Vector3();
  private upNow = new Vector3(0, 1, 0);
  autoRotate = true;
  /** Optional slow cinematic drift applied when active (Broadcast / Ambient mode). */
  cinematicDrift: CinematicDrift | null = null;
  onClick: (x: number, y: number) => void = () => {};
  onHover: (x: number, y: number) => void = () => {};
  onUserInput: () => void = () => {};
  /** Terrain height (scene units, already exaggerated) under a body-fixed unit direction. */
  groundAt: (bodyDir: Vector3) => number = () => 0;

  constructor(public camera: PerspectiveCamera, private dom: HTMLElement) {
    this.baseFov = camera.fov;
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

  /**
   * Camera motion the frame governor renders at the full display rate: a flight, a held pointer, inertia or zoom
   * easing, a followed (moving) target, a cinematic drift. The slow idle auto-rotation does not count.
   */
  get moving(): boolean {
    const v = this.view;
    return (
      this.transition !== null ||
      this.cinematicDrift !== null ||
      this.pointers.size > 0 ||
      v.kind === 'target' ||
      v.kind === 'free' ||
      Math.abs(this.vel.x) > 0.01 ||
      Math.abs(this.vel.y) > 0.01 ||
      Math.abs(this.distTarget - v.dist) > 1e-4 * Math.max(1e-3, v.dist)
    );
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
    if (prefersReducedMotion()) {
      this.set(view);
      this.vel.x = this.vel.y = 0;
      return;
    }
    const from = this.camera.position.clone();
    const dest = this.desired(view);
    const angle = from.angleTo(dest.pos);
    const rA = from.length();
    const rB = dest.pos.length();
    const deep = view.kind !== 'ground' && this.view.kind !== 'ground' && (Math.max(rA, rB) > 12 || dest.look.distanceTo(this.lookNow) > 8);
    const ground = view.kind === 'ground' ? 'to' : this.view.kind === 'ground' ? 'from' : null;
    this.transition = {
      pos: from,
      look: this.lookNow.clone(),
      up: this.upNow.clone(),
      t: 0,
      dur: duration,
      // Landing on the ground: a gentler arc.
      lift: ground === 'to' ? Math.min(0.6, angle * 0.4) : Math.min(1.4, angle * 0.55),
      quat: this.camera.quaternion.clone(),
      fov: this.camera.fov,
      ground,
      deep,
    };
    if (view.kind === 'ground') this.fovTarget = view.fov;
    this.view = view;
    this.distTarget = view.dist;
    this.vel.x = this.vel.y = 0;
  }

  /** Instantly jump (used for the opening shot). */
  set(view: View) {
    this.view = view;
    this.distTarget = view.dist;
    this.transition = null;
    if (view.kind === 'ground') this.fovTarget = view.fov;
  }

  zoomBy(factor: number) {
    const v = this.view;
    if (v.kind === 'free') return;
    if (v.kind === 'ground') {
      this.fovTarget = MathUtils.clamp(this.fovTarget * factor, 12, 110);
      return;
    }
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
  private rotating = false;
  private down = (e: PointerEvent) => {
    this.rotating = e.pointerType === 'mouse' && e.button === 2;
    if (e.button !== 0 && e.pointerType === 'mouse' && !this.rotating) return;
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
    if (this.rotating) {
      this.rotateBy(dx * 0.25);
      this.markInput();
      return;
    }
    this.applyDrag(dx, dy);
    this.vel.x = dx;
    this.vel.y = dy;
    this.markInput();
  };

  private up = (e: PointerEvent) => {
    if (!this.pointers.has(e.pointerId)) return;
    this.pointers.delete(e.pointerId);
    if (this.pointers.size === 0 && this.dragMoved < 5 && e.target === this.dom && !this.rotating) this.onClick(e.clientX, e.clientY);
    if (this.pointers.size === 0) this.rotating = false;
    if (this.pointers.size < 2) this.pinchDist = 0;
  };

  private wheel = (e: WheelEvent) => {
    e.preventDefault();
    const delta = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
    // Out in near space each notch covers more ground (Earth → L1 is ~230 Earth radii).
    const boost = 1 + 1.1 * MathUtils.smoothstep(this.camera.position.length(), 30, 500);
    this.zoomBy(Math.exp(delta * 0.0012 * boost));
    this.markInput();
  };

  private pinchSpan() {
    const [a, b] = [...this.pointers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y) || 1;
  }

  /** Turn the globe view's heading (degrees, clockwise). */
  rotateBy(deg: number) {
    const v = this.view;
    if (v.kind !== 'globe' || this.transition) return;
    v.hdg = ((((v.hdg ?? 0) + deg) % 360) + 360) % 360;
  }

  private applyDrag(dx: number, dy: number) {
    const v = this.view;
    if (this.transition || v.kind === 'free') return;
    if (v.kind === 'ground') {
      const k = (this.camera.fov * DEG) / Math.max(this.dom.clientHeight, 1);
      v.az = (v.az - dx * k) % (Math.PI * 2);
      v.el = MathUtils.clamp(v.el + dy * k, -8 * DEG, 89.9 * DEG);
      return;
    }
    if (v.kind === 'globe') {
      const k = MathUtils.clamp((v.dist - 1) * 0.0021, 0.00006, 0.004) / DEG; // deg per px
      // Screen up = heading: rotate the drag into east / north.
      const h = (v.hdg ?? 0) * DEG;
      const dE = -dx * Math.cos(h) + dy * Math.sin(h);
      const dN = dx * Math.sin(h) + dy * Math.cos(h);
      v.lon += (dE * k) / Math.max(0.25, Math.cos(v.lat * DEG));
      v.lat = MathUtils.clamp(v.lat + dN * k, -84, 84);
    } else {
      v.az -= dx * 0.005;
      v.el = MathUtils.clamp(v.el + dy * 0.005, -1.45, 1.45);
    }
  }

  // --- solve -----------------------------------------------------------
  /** Auto pitch (radians) for a camera at distance D: look toward the horizon when low. */
  static pitchFor(dist: number) {
    const alt = dist - 1;
    // 52° when low; below ~380 km keep raising the head until it is nearly level (86°) at ~10 km.
    return ((1 - MathUtils.smoothstep(alt, 0.06, 1.1)) * 52 + (1 - MathUtils.smoothstep(alt, 0.0016, 0.06)) * 34) * DEG;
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

  /** Camera pose (position, look-at point, up) the rig settles into for a view, at the current Earth rotation. */
  pose(view: View) {
    return this.desired(view);
  }

  private desired(view: View): { pos: Vector3; look: Vector3; up: Vector3; quat?: Quaternion } {
    if (view.kind === 'free') {
      return view.get();
    }
    if (view.kind === 'ground') {
      const rot = this.earthAngle;
      const pos = view.pos.clone().applyAxisAngle(Y, rot);
      const E = view.east.clone().applyAxisAngle(Y, rot);
      const N = view.north.clone().applyAxisAngle(Y, rot);
      const U = view.up.clone().applyAxisAngle(Y, rot);
      const ce = Math.cos(view.el);
      const f = N.clone().multiplyScalar(ce * Math.cos(view.az)).addScaledVector(E, ce * Math.sin(view.az)).addScaledVector(U, Math.sin(view.el));
      // Right = horizontal direction 90 deg clockwise of the view azimuth: never degenerate, even at the zenith.
      const R = E.clone().multiplyScalar(Math.cos(view.az)).addScaledVector(N, -Math.sin(view.az));
      const u = new Vector3().crossVectors(R, f).normalize();
      const quat = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(R, u, f.clone().negate()));
      return { pos, look: pos.clone().add(f), up: u, quat };
    }
    if (view.kind === 'globe') {
      const pitch = CameraRig.pitchFor(view.dist);
      const beta = CameraRig.betaFor(view.dist, pitch);
      const rot = this.earthAngle;
      const look = latLonToLocal(view.lat, view.lon, 1, new Vector3());
      // Forward (heading) in the local tangent plane of the look point.
      const la = view.lat * DEG;
      const lo = view.lon * DEG;
      const h = (view.hdg ?? 0) * DEG;
      const fwd = new Vector3(-Math.sin(la) * Math.cos(lo), Math.cos(la), Math.sin(la) * Math.sin(lo))
        .multiplyScalar(Math.cos(h))
        .add(new Vector3(-Math.sin(lo), 0, -Math.cos(lo)).multiplyScalar(Math.sin(h)));
      // Camera nadir = look point moved back (against the heading) by beta along the great circle.
      const camDir = look.clone().multiplyScalar(Math.cos(beta)).addScaledVector(fwd, -Math.sin(beta)).normalize();
      const pos = camDir.applyAxisAngle(Y, rot).multiplyScalar(view.dist);
      // When high above, look at the centre (identical line of sight, but stable).
      const lookPt = beta === 0 ? new Vector3() : look.applyAxisAngle(Y, rot);
      return { pos, look: lookPt, up: fwd.applyAxisAngle(Y, rot) };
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
    const reduced = prefersReducedMotion();
    if (reduced && this.transition) this.transition = null;
    // Inertia (disabled under reduced motion)
    if (reduced) {
      this.vel.x = this.vel.y = 0;
    } else if (this.pointers.size === 0 && (Math.abs(this.vel.x) > 0.01 || Math.abs(this.vel.y) > 0.01)) {
      this.applyDrag(this.vel.x, this.vel.y);
      const decay = Math.exp(-dt * 5.5);
      this.vel.x *= decay;
      this.vel.y *= decay;
    }
    // Never below the (exaggerated) terrain under the camera.
    if (v.kind === 'globe') {
      const nadir = tmpA.copy(this.camera.position).applyAxisAngle(Y, -this.earthAngle).normalize();
      const minD = Math.max(GLOBE_MIN, 1 + this.groundAt(nadir) + 0.0005);
      if (this.distTarget < minD) this.distTarget = minD;
      if (v.dist < minD) v.dist = minD;
    }
    // Smooth zoom (instant under reduced motion)
    const k = reduced ? 1 : 1 - Math.exp(-dt * 7);
    v.dist += (this.distTarget - v.dist) * k;
    // Field of view: wide when standing on the ground, the cinematic lens otherwise.
    const fovGoal = v.kind === 'ground' ? this.fovTarget : this.baseFov;
    if (v.kind === 'ground') v.fov = this.fovTarget;
    // Far out, the camera holds still in the inertial frame (the Moon's path, L1/L2 and flyby tracks don't
    // spin with the Earth, even at time warp); close in it keeps riding with the ground.
    if (v.kind === 'globe' && isFinite(this.lastEarthAngle)) {
      let dA = this.earthAngle - this.lastEarthAngle;
      dA = Math.atan2(Math.sin(dA), Math.cos(dA));
      const w = MathUtils.smoothstep(v.dist, INERTIAL_FROM, INERTIAL_FULL);
      if (w > 0) v.lon -= (dA / DEG) * w;
    }
    this.lastEarthAngle = this.earthAngle;
    // Cinematic broadcast drift or standard idle drift (both paused under reduced motion)
    if (!reduced && this.cinematicDrift && !this.transition && this.pointers.size === 0) {
      const cd = this.cinematicDrift;
      if (v.kind === 'globe') {
        if (cd.lon) v.lon += dt * cd.lon;
        if (cd.hdg) v.hdg = ((((v.hdg ?? 0) + dt * cd.hdg) % 360) + 360) % 360;
        if (cd.zoom) {
          const alt = Math.max(this.distTarget - 1, 1e-4) * Math.exp(cd.zoom * dt);
          this.distTarget = MathUtils.clamp(1 + alt, GLOBE_MIN, GLOBE_MAX);
        }
      } else if (v.kind === 'target') {
        if (cd.az) v.az += dt * cd.az;
        if (cd.elWave) {
          cd.elWave.t += dt;
          v.el = MathUtils.clamp(cd.elWave.base + Math.sin(cd.elWave.t * cd.elWave.speed) * cd.elWave.amp, -1.35, 1.35);
        }
        if (cd.zoom) {
          this.distTarget = MathUtils.clamp(this.distTarget * Math.exp(cd.zoom * dt), v.minDist, v.maxDist);
        }
      }
    } else if (!reduced && this.autoRotate && v.kind === 'globe' && !this.transition && this.idleSeconds > 12) {
      const ramp = MathUtils.smoothstep(this.idleSeconds, 12, 18);
      // Same apparent drift on screen at any height (2.2°/s at the default distance would be ~250 km/s low down);
      // slower in near space so labels stay readable.
      v.lon += dt * 2.2 * ramp * Math.min(1, (v.dist - 1) / 2.2) * (1 - 0.7 * MathUtils.smoothstep(v.dist, 20, 200));
    }

    const d = this.desired(v);
    if (this.transition) {
      const tr = this.transition;
      tr.t += dt / tr.dur;
      const e = easeInOut(Math.min(tr.t, 1));
      // Ground landings: arrive on the ground first (by 80 %), then raise the head; take-offs: the reverse.
      const ep = tr.ground === 'to' ? easeInOut(Math.min(tr.t / 0.8, 1)) : tr.ground === 'from' ? easeInOut(MathUtils.clamp((tr.t - 0.2) / 0.8, 0, 1)) : e;
      const rA = tr.pos.length();
      const rB = d.pos.length();
      const dirA = tmpA.copy(tr.pos).normalize();
      const dirB = tmpB.copy(d.pos).normalize();
      const q = new Quaternion().setFromUnitVectors(dirA, dirB);
      const dir = dirA.clone().applyQuaternion(new Quaternion().slerp(q, ep));
      // Arc: rise out mid-flight proportional to angular distance. Earth ↔ near space: the radius moves on a
      // log scale, so every doubling of distance takes the same time (no sudden lurch out to L1).
      const rBase = tr.deep ? Math.exp(MathUtils.lerp(Math.log(Math.max(rA, 1e-3)), Math.log(Math.max(rB, 1e-3)), ep)) : MathUtils.lerp(rA, rB, ep);
      const r = rBase * (1 + tr.lift * Math.sin(Math.PI * ep));
      this.camera.position.copy(dir.multiplyScalar(r));
      const fov = MathUtils.lerp(tr.fov, fovGoal, smooth(e, 0.25, 1));
      if (Math.abs(this.camera.fov - fov) > 1e-3) {
        this.camera.fov = fov;
        this.camera.updateProjectionMatrix();
      }
      if (tr.deep) {
        // Turn the gaze onto the (moving) destination early, then keep it there while travelling.
        const toLook = d.look.clone().sub(this.camera.position);
        if (toLook.lengthSq() > 1e-12) {
          const upHint = d.up.clone().cross(toLook).lengthSq() > 1e-12 ? d.up : this.upNow.clone().cross(toLook).lengthSq() > 1e-12 ? this.upNow : Y;
          const qLook = new Quaternion().setFromRotationMatrix(new Matrix4().lookAt(this.camera.position, d.look, upHint));
          this.camera.quaternion.copy(tr.quat.clone().slerp(qLook, smooth(e, 0, 0.45)));
        }
        this.lookNow.copy(d.look);
        this.upNow.copy(d.up);
        this.camera.up.copy(d.up);
      } else if (tr.ground === 'to') {
        // Look down at the spot while descending, then raise the head to the sky at the end.
        const toTarget = d.pos.clone().sub(this.camera.position);
        const qLook = new Quaternion();
        if (toTarget.lengthSq() > 1e-10) {
          const upHint = d.up.clone().cross(toTarget).lengthSq() > 1e-12 ? d.up : Y;
          qLook.setFromRotationMatrix(new Matrix4().lookAt(this.camera.position, d.pos, upHint));
        } else qLook.copy(d.quat!);
        const qFrom = tr.quat.clone().slerp(qLook, smooth(e, 0, 0.35));
        this.camera.quaternion.copy(qFrom.slerp(d.quat!, smooth(e, 0.62, 1)));
        this.lookNow.copy(d.look);
        this.upNow.copy(d.up);
      } else if (tr.ground === 'from') {
        // Lower the gaze first, then fly out.
        const qTo = new Quaternion().setFromRotationMatrix(new Matrix4().lookAt(this.camera.position, d.look, d.up));
        this.camera.quaternion.copy(tr.quat.clone().slerp(qTo, smooth(e, 0, 0.5)));
        this.lookNow.copy(d.look);
        this.upNow.copy(d.up);
      } else {
        this.lookNow.lerpVectors(tr.look, d.look, e);
        this.upNow.lerpVectors(tr.up, d.up, e);
        if (this.upNow.lengthSq() < 1e-4) this.upNow.copy(e < 0.5 ? tr.up : d.up); // opposite ups: no zero vector
        this.upNow.normalize();
        this.camera.up.copy(this.upNow);
        this.camera.lookAt(this.lookNow);
      }
      if (tr.t >= 1) this.transition = null;
      return;
    }
    this.camera.position.copy(d.pos);
    this.lookNow.copy(d.look);
    this.upNow.copy(d.up);
    const k2 = reduced ? 1 : 1 - Math.exp(-dt * 10);
    const fov = this.camera.fov + (fovGoal - this.camera.fov) * k2;
    if (Math.abs(this.camera.fov - fov) > 1e-3) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    if (d.quat) {
      this.camera.quaternion.copy(d.quat);
      this.camera.up.copy(d.up);
      return;
    }
    this.camera.up.copy(this.upNow);
    this.camera.lookAt(this.lookNow);
  }

  /** Current look-at point (world). */
  get look() {
    return this.lookNow;
  }
}
