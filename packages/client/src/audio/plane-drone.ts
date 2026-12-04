import { Chain, type Bus } from './chain';
import { dopplerFactor, placement, type Listener, type Profile } from './spatial';

/** The smuggling run's plane for the audio: where it is and how it moves. */
export interface PlaneSound {
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
}

/** Loop length (s). Every partial is a whole number of cycles in it, so the loop has no seam. */
const LOOP = 2;
/** The two engines' firing rate (Hz: a six-cylinder at about 2,300 rpm), a little out of step, and the props' blade rate. */
const FIRING_HZ = [115, 117.5] as const;
const BLADE_HZ = [76.5, 78] as const;

/**
 * A twin piston engine's drone: each engine a stack of firing harmonics with a rough edge, the propellers' beat under
 * them, an exhaust rumble, and the two engines a little out of tune with each other (the throb that makes a twin sound
 * like a twin).
 * Synthesised, so there's no recording to license. Pure: a test checks it loops cleanly.
 */
export function planeDrone(rate: number): Float32Array {
  const n = Math.round(rate * LOOP);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    let s = 0;
    for (let e = 0; e < 2; e++) {
      const f = FIRING_HZ[e]!;
      // Each firing stroke a sharp pulse: odd and even harmonics falling off slowly.
      for (let h = 1; h <= 10; h++) s += Math.sin(2 * Math.PI * f * h * t + e * h * 0.7) / h ** 1.1;
      // The blades chopping the air.
      s += 0.9 * Math.sin(2 * Math.PI * BLADE_HZ[e]! * t + e) + 0.35 * Math.sin(2 * Math.PI * BLADE_HZ[e]! * 2 * t);
    }
    // The exhausts' low rumble (whole cycles in the loop, like everything else).
    const rumble = 0.5 * Math.sin(2 * Math.PI * 31.5 * t) + 0.35 * Math.sin(2 * Math.PI * 23 * t + 1.3) + 0.2 * Math.sin(2 * Math.PI * 57.5 * t + 0.4);
    out[i] = s * 0.12 + rumble * 0.3;
  }
  let peak = 0;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(out[i]!));
  if (peak > 0) for (let i = 0; i < n; i++) out[i]! /= peak * 1.1;
  return out;
}

/** A light twin carries a long way over open water. */
const PROFILE: Profile = { ref: 55, echo: 0.45, delay: false };
/** Heard no further than this (m). */
const RANGE = 900;
const LEVEL = 0.85;

/** The drop plane's engines, positioned on it, with its Doppler shift as it passes over. */
export class PlaneSounds {
  private chain: Chain | null = null;
  private src: AudioBufferSourceNode | null = null;
  private gain: GainNode | null = null;

  constructor(private bus: Bus) {}

  private start(): void {
    const ctx = this.bus.ctx;
    const buffer = ctx.createBuffer(1, Math.round(ctx.sampleRate * LOOP), ctx.sampleRate);
    buffer.copyToChannel(planeDrone(ctx.sampleRate) as Float32Array<ArrayBuffer>, 0);
    this.chain = new Chain(this.bus, PROFILE.echo);
    this.gain = ctx.createGain();
    this.gain.gain.value = 0;
    this.src = ctx.createBufferSource();
    this.src.buffer = buffer;
    this.src.loop = true;
    this.src.start();
    this.src.connect(this.gain).connect(this.chain.input);
  }

  update(plane: PlaneSound | null, listener: Listener): void {
    const near = plane && Math.hypot(plane.x - listener.x, plane.y - listener.y, plane.z - listener.z) < RANGE ? plane : null;
    if (!near) {
      if (this.gain) this.gain.gain.setTargetAtTime(0, this.bus.ctx.currentTime, 0.4);
      return;
    }
    if (!this.src) this.start();
    const t = this.bus.ctx.currentTime;
    const p = placement(listener, near, PROFILE);
    this.chain!.place(p, 1, 0.1);
    const lx = listener.x - near.x;
    const ly = listener.y - near.y;
    const lz = listener.z - near.z;
    const dist = Math.hypot(lx, ly, lz) || 1;
    const closing = (near.vx * lx + near.vz * lz) / dist;
    this.gain!.gain.setTargetAtTime(LEVEL, t, 0.3);
    this.src!.playbackRate.setTargetAtTime(dopplerFactor(closing), t, 0.2);
  }

  dispose(): void {
    try { this.src?.stop(); } catch { /* already stopped */ }
    this.src?.disconnect();
    this.gain?.disconnect();
    this.chain?.dispose();
    this.src = null;
  }
}
