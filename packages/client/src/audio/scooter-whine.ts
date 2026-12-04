import type { Bus } from './chain';

/** The local player's diver scooter: whether its motor is turning, how fast they're going (m/s), and whether they're under. */
export interface ScooterSound {
  motor: boolean;
  speed: number;
  under: boolean;
}

/** Loop length (s) of the wash's noise. */
const LOOP = 2;
/** The motor's whine at a standstill and at full speed (Hz). */
const IDLE_HZ = 160;
const FULL_HZ = 310;
const FULL_SPEED = 8;

/** The whine's pitch (Hz) at `speed` m/s: rising with the revs. Pure, for tests. */
export function whinePitch(speed: number): number {
  return IDLE_HZ + (FULL_HZ - IDLE_HZ) * Math.max(0, Math.min(1, speed / FULL_SPEED));
}

/**
 * The diver scooter's motor, heard by its rider: an electric whine (a buzzy oscillator pitched by speed, muffled under
 * water) and the hiss of the prop's wash. Synthesised, so there's no recording to license. Nothing runs until the
 * first time a motor turns.
 */
export class ScooterWhine {
  private nodes: { src: AudioBufferSourceNode; osc: OscillatorNode; tone: BiquadFilterNode; whine: GainNode; band: BiquadFilterNode; wash: GainNode; all: AudioNode[] } | null = null;

  constructor(private readonly bus: Bus) {}

  update(s: ScooterSound | null): void {
    const on = !!s?.motor;
    if (!this.nodes && !on) return;
    const n = this.nodes ?? this.build();
    const now = this.bus.ctx.currentTime;
    const speed = s?.speed ?? 0;
    n.osc.frequency.setTargetAtTime(whinePitch(speed), now, 0.25);
    // Under water the whine is a dull hum; at the surface it's brighter.
    n.tone.frequency.setTargetAtTime(s?.under ? 700 : 2200, now, 0.2);
    n.whine.gain.setTargetAtTime(on ? 0.07 : 0, now, on ? 0.12 : 0.3);
    n.band.frequency.setTargetAtTime(400 + speed * 60, now, 0.2);
    n.wash.gain.setTargetAtTime(on ? 0.05 + 0.1 * Math.min(1, speed / FULL_SPEED) : 0, now, 0.25);
  }

  private build(): NonNullable<ScooterWhine['nodes']> {
    const ctx = this.bus.ctx;
    const buffer = ctx.createBuffer(1, Math.round(ctx.sampleRate * LOOP), ctx.sampleRate);
    const data = new Float32Array(buffer.length);
    let seed = 9137;
    for (let i = 0; i < data.length; i++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      data[i] = (seed / 0x7fffffff - 0.5) * 2;
    }
    buffer.copyToChannel(data as Float32Array<ArrayBuffer>, 0);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.Q.value = 0.8;
    const wash = ctx.createGain();
    wash.gain.value = 0;
    src.connect(band).connect(wash).connect(this.bus.dry);
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = IDLE_HZ;
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.Q.value = 0.7;
    const whine = ctx.createGain();
    whine.gain.value = 0;
    osc.connect(tone).connect(whine).connect(this.bus.dry);
    src.start();
    osc.start();
    this.nodes = { src, osc, tone, whine, band, wash, all: [src, band, wash, osc, tone, whine] };
    return this.nodes;
  }

  dispose(): void {
    if (!this.nodes) return;
    this.nodes.src.stop();
    this.nodes.osc.stop();
    for (const node of this.nodes.all) node.disconnect();
    this.nodes = null;
  }
}
