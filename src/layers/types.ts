import { Camera, Matrix4, Vector3 } from 'three';

export interface FrameCtx {
  date: Date;
  now: number; // sim epoch ms
  t: number; // seconds since start (real)
  dt: number;
  camera: Camera;
  earthMatrix: Matrix4; // body-fixed → world
  sunDir: Vector3;
  width: number;
  height: number;
}

export type PickKind = 'quake' | 'event' | 'satellite' | 'launch' | 'aircraft' | 'moon' | 'sun' | 'place' | 'jwst' | 'asteroid' | 'lpoint' | 'probe' | 'physio' | 'interior' | 'climate' | 'country' | 'city' | 'cable' | 'trade' | 'compare';

export interface Pick {
  kind: PickKind;
  id: string;
  /** Current world position (re-evaluated every frame while selected). */
  world: () => Vector3;
  data: unknown;
}

export interface Layer {
  id: string;
  visible: boolean;
  setVisible(v: boolean): void;
  update(ctx: FrameCtx): void;
  /** Return the nearest pickable within maxPx of the screen point, with its distance in px. */
  pick?(x: number, y: number, ctx: FrameCtx, maxPx: number): { pick: Pick; px: number } | null;
}

const _v = new Vector3();
const _d = new Vector3();

/** Project a world point; returns null if behind the camera or hidden by the Earth. */
export function toScreen(world: Vector3, ctx: FrameCtx, out = { x: 0, y: 0 }) {
  const cam = ctx.camera.position;
  // Earth occlusion (unit sphere at origin), with a tiny tolerance so surface markers stay visible.
  _d.copy(world).sub(cam);
  const len = _d.length();
  _d.divideScalar(len);
  const b = cam.dot(_d);
  const c = cam.lengthSq() - 0.997 * 0.997;
  const h = b * b - c;
  if (h > 0) {
    const t0 = -b - Math.sqrt(h);
    if (t0 > 0 && t0 < len - 1e-4) return null;
  }
  _v.copy(world).project(ctx.camera);
  if (_v.z > 1 || _v.z < -1) return null;
  out.x = (_v.x * 0.5 + 0.5) * ctx.width;
  out.y = (-_v.y * 0.5 + 0.5) * ctx.height;
  return out;
}

/** Which geography layers are on: stashed while the app sits in Space mode, put back when Geography opens again. */
export interface GeoLayerState {
  graticule: boolean;
  timezones: boolean;
  seasons: boolean;
  measure: boolean;
  hydro: boolean;
  landforms: boolean;
  currents: boolean;
  koppen: boolean;
  biomes: boolean;
  winds: boolean;
  political: boolean;
  cities: boolean;
  trade: boolean;
  cables: boolean;
}
