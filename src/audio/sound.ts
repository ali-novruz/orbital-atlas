/**
 * Generative sound, synthesised live with WebAudio (no samples):
 *  - an ambient bed: detuned low drones through a slowly breathing low-pass, plus filtered noise "solar wind"
 *    whose brightness follows the real solar-wind speed
 *  - interface ticks and a sonar ping for each new earthquake (pitch falls with magnitude)
 * Off until the user turns it on (browsers require a gesture anyway).
 */
export class Sound {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private reverb: ConvolverNode | null = null;
  enabled = false;

  async toggle() {
    if (!this.ctx) this.init();
    this.enabled = !this.enabled;
    const ctx = this.ctx!;
    if (ctx.state === 'suspended') await ctx.resume();
    this.master!.gain.cancelScheduledValues(ctx.currentTime);
    this.master!.gain.setTargetAtTime(this.enabled ? 0.55 : 0, ctx.currentTime, 0.8);
    return this.enabled;
  }

  private init() {
    const ctx = new AudioContext();
    this.ctx = ctx;
    const master = ctx.createGain();
    master.gain.value = 0;
    master.connect(ctx.destination);
    this.master = master;

    // Simple synthetic reverb (exponentially decaying noise impulse).
    const len = ctx.sampleRate * 4;
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
    }
    const rev = ctx.createConvolver();
    rev.buffer = ir;
    const revGain = ctx.createGain();
    revGain.gain.value = 0.55;
    rev.connect(revGain).connect(master);
    this.reverb = rev;

    // Drone: a low fifth + octave, detuned, through a breathing low-pass.
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 420;
    lp.Q.value = 0.7;
    const droneGain = ctx.createGain();
    droneGain.gain.value = 0.11;
    lp.connect(droneGain);
    droneGain.connect(master);
    droneGain.connect(rev);
    const freqs = [55, 55.4, 82.4, 110.2, 164.6];
    for (const f of freqs) {
      const o = ctx.createOscillator();
      o.type = f > 100 ? 'sine' : 'sawtooth';
      o.frequency.value = f;
      const g = ctx.createGain();
      g.gain.value = f > 100 ? 0.35 : 0.18;
      o.connect(g).connect(lp);
      o.start();
    }
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.035;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 220;
    lfo.connect(lfoGain).connect(lp.frequency);
    lfo.start();

    // Solar-wind noise bed
    const nbuf = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
    const nd = nbuf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < nd.length; i++) {
      last = last * 0.97 + (Math.random() * 2 - 1) * 0.03; // brown-ish
      nd[i] = last * 6;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = nbuf;
    noise.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 500;
    bp.Q.value = 0.6;
    const ng = ctx.createGain();
    ng.gain.value = 0.05;
    noise.connect(bp).connect(ng).connect(master);
    ng.connect(rev);
    noise.start();
    this.windFilter = bp;
  }

  /** Map real solar-wind speed (km/s, typically 300–800) to the noise bed's brightness. */
  setSolarWind(speed: number) {
    if (!this.ctx || !this.windFilter) return;
    const f = 300 + Math.max(0, Math.min(1, (speed - 280) / 600)) * 1400;
    this.windFilter.frequency.setTargetAtTime(f, this.ctx.currentTime, 3);
  }

  tick() {
    this.blip(1320, 0.03, 0.05, 'sine');
  }

  select() {
    this.blip(880, 0.05, 0.12, 'triangle');
    this.blip(1320, 0.03, 0.18, 'sine', 0.05);
  }

  correct() {
    this.blip(659.25, 0.055, 0.14, 'triangle');
    this.blip(880, 0.055, 0.18, 'sine', 0.07);
    this.blip(1174.66, 0.04, 0.24, 'sine', 0.14);
  }

  wrong() {
    this.blip(340, 0.05, 0.16, 'triangle');
    this.blip(255, 0.055, 0.24, 'sine', 0.09);
  }

  /** Sonar ping for an earthquake: lower and longer for larger magnitudes. */
  quake(mag: number) {
    const f = 660 / Math.pow(1.35, Math.max(0, mag - 2.5));
    this.blip(f, 0.12 + mag * 0.015, 0.9 + mag * 0.25, 'sine');
    this.blip(f * 1.5, 0.04, 0.6, 'sine', 0.02);
  }

  private blip(freq: number, gain: number, dur: number, type: OscillatorType, delay = 0) {
    if (!this.ctx || !this.enabled) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(freq * 0.97, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(this.master!);
    g.connect(this.reverb!);
    o.start(t);
    o.stop(t + dur + 0.05);
  }
}

export const sound = new Sound();
