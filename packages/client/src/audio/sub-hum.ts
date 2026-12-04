import { Chain, type Bus } from './chain';
import { PROFILES, placement, type Listener } from './spatial';

/** What the sub's drive sounds like at `speed` m/s (0..7 is its range) with someone at the helm. Pure, for tests. */
export function subDrive(speed: number, manned: boolean, submerged: boolean): { hum: number; blade: number; level: number; wash: number; tone: number } {
  const s = Math.min(1, Math.abs(speed) / 7);
  return {
    // The motor's hum: a deep note that climbs a little with the revs.
    hum: 48 + 22 * s,
    // The three-bladed prop's beat (Hz): a slow chop at a crawl, a whir at full ahead.
    blade: 3 + 14 * s,
    level: manned ? 0.5 + 0.4 * s : 0.18 + 0.5 * s,
    wash: (manned ? 0.1 : 0.04) + 0.5 * s,
    // Under water everything is muffled; on the surface the prop and wash are brighter.
    tone: submerged ? 420 + 300 * s : 1400 + 800 * s,
  };
}

/** Seconds between sonar pings while someone is at the helm. */
export const PING_EVERY = 7;

/**
 * A submarine's drive, synthesised (no recording to license or download): a low electric hum, the prop's chop and wash
 * through a muffling filter, plus an occasional sonar ping and hull creak for whoever is at the helm. One voice per sub
 * in earshot, placed in space like a car's.
 */
export class SubVoice {
  /** Not a boat engine from the sound bank: Engines tells these apart by this. */
  readonly boat = null;
  readonly synth = true;
  private chain: Chain;
  private nodes: AudioNode[] = [];
  private oscs: OscillatorNode[] = [];
  private hum1: OscillatorNode;
  private hum2: OscillatorNode;
  private humGain: GainNode;
  private tone: BiquadFilterNode;
  private bladeLfo: OscillatorNode;
  private washGain: GainNode;
  private nextPing: number;
  private nextCreak: number;
  private lastSubmerged = true;

  constructor(private readonly bus: Bus, readonly id: number) {
    const ctx = bus.ctx;
    this.chain = new Chain(bus, PROFILES.engine.echo);
    this.tone = ctx.createBiquadFilter();
    this.tone.type = 'lowpass';
    this.tone.Q.value = 0.6;
    this.tone.frequency.value = 500;
    this.tone.connect(this.chain.input);
    this.hum1 = ctx.createOscillator();
    this.hum1.type = 'sine';
    this.hum2 = ctx.createOscillator();
    this.hum2.type = 'triangle';
    this.humGain = ctx.createGain();
    this.humGain.gain.value = 0;
    this.hum1.connect(this.humGain);
    this.hum2.connect(this.humGain);
    this.humGain.connect(this.tone);
    // The wash: looped noise, chopped by the blades.
    const buffer = ctx.createBuffer(1, Math.round(ctx.sampleRate * 2), ctx.sampleRate);
    const data = new Float32Array(buffer.length);
    let seed = 4471 + id * 31;
    for (let i = 0; i < data.length; i++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      data[i] = (seed / 0x7fffffff - 0.5) * 2;
    }
    buffer.copyToChannel(data as Float32Array<ArrayBuffer>, 0);
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 260;
    band.Q.value = 0.7;
    const chop = ctx.createGain();
    chop.gain.value = 0.6;
    this.washGain = ctx.createGain();
    this.washGain.gain.value = 0;
    this.bladeLfo = ctx.createOscillator();
    this.bladeLfo.type = 'sine';
    const depth = ctx.createGain();
    depth.gain.value = 0.4;
    this.bladeLfo.connect(depth).connect(chop.gain);
    noise.connect(band).connect(chop).connect(this.washGain).connect(this.tone);
    this.oscs = [this.hum1, this.hum2, this.bladeLfo];
    for (const o of this.oscs) o.start();
    noise.start(0, (id * 0.41) % 2);
    this.nodes = [this.tone, this.hum1, this.hum2, this.humGain, noise, band, chop, this.washGain, this.bladeLfo, depth];
    this.nextPing = ctx.currentTime + 1.5;
    this.nextCreak = ctx.currentTime + 6 + (id % 5);
  }

  update(c: { x: number; y: number; z: number; speed: number; driver: number }, submerged: boolean, own: boolean, listener: Listener, doppler: number): void {
    const t = this.bus.ctx.currentTime;
    const manned = c.driver !== 0;
    const d = subDrive(c.speed, manned, submerged);
    this.chain.place(placement(listener, c, PROFILES.engine), 1, 0.06);
    this.hum1.frequency.setTargetAtTime(d.hum * doppler, t, 0.2);
    this.hum2.frequency.setTargetAtTime(d.hum * 2.01 * doppler, t, 0.2);
    this.humGain.gain.setTargetAtTime(d.level * 0.22, t, 0.2);
    this.bladeLfo.frequency.setTargetAtTime(d.blade, t, 0.25);
    this.washGain.gain.setTargetAtTime(d.wash * 0.3, t, 0.2);
    this.tone.frequency.setTargetAtTime(d.tone, t, this.lastSubmerged === submerged ? 0.3 : 0.1);
    this.lastSubmerged = submerged;
    if (!manned) return;
    if (t >= this.nextPing) {
      this.ping(t, own);
      this.nextPing = t + PING_EVERY + Math.random() * 3;
    }
    if (submerged && t >= this.nextCreak) {
      this.creak(t);
      this.nextCreak = t + 12 + Math.random() * 14;
    }
  }

  /** A sonar ping: a short sine blip with a long soft tail, and a fainter echo. */
  private ping(t: number, own: boolean): void {
    const ctx = this.bus.ctx;
    for (const [delay, level] of [[0, 1], [0.55, 0.25]] as const) {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = 1180;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t + delay);
      g.gain.linearRampToValueAtTime((own ? 0.1 : 0.05) * level, t + delay + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + delay + 1.1);
      o.connect(g).connect(this.chain.input);
      o.start(t + delay);
      o.stop(t + delay + 1.2);
      o.onended = (): void => { o.disconnect(); g.disconnect(); };
    }
  }

  /** The hull groaning under pressure: a low saw sliding down through a narrow filter. */
  private creak(t: number): void {
    const ctx = this.bus.ctx;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(95, t);
    o.frequency.exponentialRampToValueAtTime(62, t + 0.9);
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 320;
    f.Q.value = 6;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.06, t + 0.25);
    g.gain.linearRampToValueAtTime(0, t + 0.9);
    o.connect(f).connect(g).connect(this.chain.input);
    o.start(t);
    o.stop(t + 1);
    o.onended = (): void => { o.disconnect(); f.disconnect(); g.disconnect(); };
  }

  /** Fades out, then frees the nodes. */
  release(): void {
    const t = this.bus.ctx.currentTime;
    this.chain.input.gain.cancelScheduledValues(t);
    this.chain.input.gain.setTargetAtTime(0, t, 0.05);
    setTimeout(() => this.dispose(), 400);
  }

  dispose(): void {
    for (const o of this.oscs) {
      try { o.stop(); } catch { /* already stopped */ }
    }
    for (const n of this.nodes) n.disconnect();
    this.nodes = [];
    this.oscs = [];
    this.chain.dispose();
  }
}
