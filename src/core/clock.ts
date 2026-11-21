/** Simulation clock. Live by default; supports time-warp and scrubbing while staying anchored to real time. */
export type ClockListener = () => void;

export class SimClock {
  private realAnchor = performance.now();
  private simAnchor = Date.now();
  private _rate = 1;
  private listeners = new Set<ClockListener>();

  /** Current simulated epoch in ms. */
  now() {
    return this.simAnchor + (performance.now() - this.realAnchor) * this._rate;
  }

  date() {
    return new Date(this.now());
  }

  get rate() {
    return this._rate;
  }

  /** True when sim time tracks wall-clock time (within 2 s) at 1×. */
  get live() {
    return this._rate === 1 && Math.abs(this.now() - Date.now()) < 2000;
  }

  /** Offset of sim time vs wall clock (ms, positive = future). */
  offset() {
    return this.now() - Date.now();
  }

  setRate(rate: number) {
    this.rebase();
    this._rate = rate;
    this.emit();
  }

  jumpTo(ms: number) {
    this.realAnchor = performance.now();
    this.simAnchor = ms;
    this.emit();
  }

  goLive() {
    this._rate = 1;
    this.jumpTo(Date.now());
  }

  on(fn: ClockListener) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private rebase() {
    this.simAnchor = this.now();
    this.realAnchor = performance.now();
  }

  private emit() {
    for (const l of this.listeners) l();
  }
}

export const clock = new SimClock();
