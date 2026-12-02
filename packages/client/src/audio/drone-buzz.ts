import { Chain, type Bus } from './chain';
import { staticLevel } from '../drone-static';
import { dopplerFactor, placement, type Listener, type Profile } from './spatial';

/** A drone for the audio: where it is, how fast it moves, which kind, and whether the listener is flying it. */
export interface DroneSound {
  id: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** 0 the camera drone, 1 the bomb drone (shared DroneKind). */
  kind: number;
  /** Falling out of the sky: the motors scream unevenly. */
  falling?: boolean;
  /** The listener is flying it (the feed's own, quieter, centred buzz). */
  own?: boolean;
  /** For the pilot's own: how clean the link is, 1 to 0. Below 1 the feed's audio crackles and drops out. */
  signal?: number | undefined;
}

/** Loop length (s). Every partial is a whole number of cycles in it, so the loop has no seam. */
const LOOP = 2;
/** The four motors' base pitch (Hz) for each kind: a camera quad's whine, and a racing quad's higher, harsher one. */
const MOTOR_HZ = [[176, 178.5, 174, 180.5], [262, 265.5, 259, 268]] as const;

/**
 * Fills one channel with a drone's buzz: four motors a little out of tune with each other (the beating is what makes a
 * quad sound like a quad), each a stack of harmonics, the blades chopping the air at twice the motor speed, and some
 * hiss. Synthesised, so there's no recording to license. Pure: tests check it loops cleanly.
 */
export function droneBuzz(rate: number, kind: number): Float32Array {
  const n = Math.round(rate * LOOP);
  const out = new Float32Array(n);
  const motors = MOTOR_HZ[kind === 1 ? 1 : 0];
  const harmonics = kind === 1 ? 8 : 6;
  // Seeded noise, the same every load.
  let seed = 1234567 + kind;
  const rand = (): number => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff - 0.5;
  };
  let hiss = 0;
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    let s = 0;
    for (let m = 0; m < motors.length; m++) {
      const f = motors[m]!;
      const chop = 0.75 + 0.25 * Math.sin(2 * Math.PI * f * 2 * t + m);
      for (let h = 1; h <= harmonics; h++) s += (Math.sin(2 * Math.PI * f * h * t + m * h) / h ** (kind === 1 ? 0.9 : 1.25)) * chop;
    }
    hiss = hiss * 0.85 + rand() * 0.15;
    out[i] = s * 0.09 + hiss * 0.35;
  }
  let peak = 0;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(out[i]!));
  if (peak > 0) for (let i = 0; i < n; i++) out[i]! /= peak * 1.1;
  return out;
}

/** How a drone carries: a small source, quiet past a few tens of metres (shared spatial Profile). */
const PROFILE: Profile = { ref: 9, echo: 0.15, delay: false };
/** Heard no further than this (m), and at most this many at once. */
const RANGE = 120;
const MAX_VOICES = 4;
/** The pilot's own drone in the feed: a steady, quieter buzz. */
const OWN_LEVEL = 0.22;

/** Pitch rises with how hard the motors work: speed and climbing. */
export function buzzRate(speed: number, kind: number, falling = false): number {
  const top = kind === 1 ? 40 : 18;
  return (falling ? 1.25 : 1) * (0.92 + 0.22 * Math.min(1, speed / top));
}

class Voice {
  private chain: Chain;
  private src: AudioBufferSourceNode;
  private gain: GainNode;
  private hiss: AudioBufferSourceNode | null = null;
  private hissGain: GainNode | null = null;
  private hissFilter: BiquadFilterNode | null = null;
  private noise: AudioBuffer;

  constructor(private bus: Bus, buffer: AudioBuffer, id: number, noise: AudioBuffer) {
    this.noise = noise;
    const ctx = bus.ctx;
    this.chain = new Chain(bus, PROFILE.echo);
    this.gain = ctx.createGain();
    this.gain.gain.value = 0;
    this.src = ctx.createBufferSource();
    this.src.buffer = buffer;
    this.src.loop = true;
    this.src.start(0, (id * 0.37) % LOOP);
    this.src.connect(this.gain).connect(this.chain.input);
  }

  update(d: DroneSound, listener: Listener, gain: number): void {
    const t = this.bus.ctx.currentTime;
    const speed = Math.hypot(d.vx, d.vy, d.vz);
    if (d.own) {
      // A weakening link: the motors muffle and cut in and out, and radio static comes up under them.
      const bad = staticLevel(d.signal ?? 1);
      const dropout = bad > 0 && Math.sin(t * 23) * Math.sin(t * 7.3 + 1) > 1 - bad * 1.1 ? 1 - 0.85 * bad : 1;
      this.chain.place({ gain: 1, pan: 0, distance: 0, air: 9000 - 7600 * bad, wet: 0, delay: 0 }, 1, 0.1);
      this.gain.gain.setTargetAtTime(OWN_LEVEL * gain * (1 - 0.5 * bad) * dropout, t, 0.03);
      if (bad > 0 && !this.hiss) {
        this.hiss = this.bus.ctx.createBufferSource();
        this.hiss.buffer = this.noise;
        this.hiss.loop = true;
        this.hissFilter = this.bus.ctx.createBiquadFilter();
        this.hissFilter.type = 'bandpass';
        this.hissFilter.frequency.value = 2600;
        this.hissFilter.Q.value = 0.4;
        this.hissGain = this.bus.ctx.createGain();
        this.hissGain.gain.value = 0;
        this.hiss.start(0, (d.id * 0.61) % LOOP);
        this.hiss.connect(this.hissFilter).connect(this.hissGain).connect(this.chain.input);
      }
      if (this.hissGain) {
        this.hissGain.gain.setTargetAtTime(0.5 * bad * bad * gain, t, 0.05);
        this.hissFilter!.frequency.setTargetAtTime(1800 + 3000 * Math.abs(Math.sin(t * 5)), t, 0.04);
      }
      this.src.playbackRate.setTargetAtTime(buzzRate(speed, d.kind), t, 0.2);
      return;
    }
    const p = placement(listener, d, PROFILE);
    this.chain.place(p, 1, 0.08);
    const lx = listener.x - d.x;
    const ly = listener.y - d.y;
    const lz = listener.z - d.z;
    const dist = Math.hypot(lx, ly, lz);
    const closing = dist < 0.5 ? 0 : (d.vx * lx + d.vy * ly + d.vz * lz) / dist;
    this.gain.gain.setTargetAtTime(gain * (d.kind === 1 ? 1 : 0.8), t, 0.15);
    this.src.playbackRate.setTargetAtTime(buzzRate(speed, d.kind, d.falling) * dopplerFactor(closing), t, 0.15);
  }

  release(): void {
    this.gain.gain.setTargetAtTime(0, this.bus.ctx.currentTime, 0.2);
    setTimeout(() => this.dispose(), 1200);
  }

  dispose(): void {
    try { this.src.stop(); } catch { /* already stopped */ }
    try { this.hiss?.stop(); } catch { /* already stopped */ }
    this.hiss?.disconnect();
    this.hissFilter?.disconnect();
    this.hissGain?.disconnect();
    this.src.disconnect();
    this.gain.disconnect();
    this.chain.dispose();
  }
}

/** The nearest drones' buzz, positioned on each, and the pilot's own in the feed. */
export class DroneSounds {
  private voices = new Map<number, Voice>();
  private buffers: AudioBuffer[] = [];
  private noiseBuffer: AudioBuffer | null = null;

  constructor(private bus: Bus) {}

  private buffer(kind: number): AudioBuffer {
    const k = kind === 1 ? 1 : 0;
    let b = this.buffers[k];
    if (!b) {
      const ctx = this.bus.ctx;
      b = ctx.createBuffer(1, Math.round(ctx.sampleRate * LOOP), ctx.sampleRate);
      b.copyToChannel(droneBuzz(ctx.sampleRate, k) as Float32Array<ArrayBuffer>, 0);
      this.buffers[k] = b;
    }
    return b;
  }

  /** Two seconds of white noise for the static, the same every load. */
  private noiseLoop(): AudioBuffer {
    if (!this.noiseBuffer) {
      const ctx = this.bus.ctx;
      const b = ctx.createBuffer(1, Math.round(ctx.sampleRate * LOOP), ctx.sampleRate);
      const data = new Float32Array(b.length);
      let seed = 99;
      for (let i = 0; i < data.length; i++) {
        seed = (seed * 1103515245 + 12345) & 0x7fffffff;
        data[i] = (seed / 0x7fffffff - 0.5) * 2;
      }
      b.copyToChannel(data as Float32Array<ArrayBuffer>, 0);
      this.noiseBuffer = b;
    }
    return this.noiseBuffer;
  }

  update(drones: readonly DroneSound[], listener: Listener, gain = 1): void {
    const near = drones
      .map((d) => ({ d, r: d.own ? -1 : Math.hypot(d.x - listener.x, d.y - listener.y, d.z - listener.z) }))
      .filter((x) => x.r < RANGE)
      .sort((a, b) => a.r - b.r)
      .slice(0, MAX_VOICES);
    const keep = new Set(near.map((x) => x.d.id));
    for (const [id, v] of this.voices) {
      if (keep.has(id)) continue;
      v.release();
      this.voices.delete(id);
    }
    for (const { d } of near) {
      let v = this.voices.get(d.id);
      if (!v) {
        v = new Voice(this.bus, this.buffer(d.kind), d.id, this.noiseLoop());
        this.voices.set(d.id, v);
      }
      v.update(d, listener, gain);
    }
  }

  dispose(): void {
    for (const v of this.voices.values()) v.dispose();
    this.voices.clear();
  }
}
