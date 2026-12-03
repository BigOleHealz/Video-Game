import type { Bus } from './chain';

/** The local player's own air: how fast they move through it (m/s), and how hard a wingsuit's fabric is flapping (0..1). */
export interface WindSound {
  speed: number;
  flutter: number;
}

/** Loop length (s) of the noise. */
const LOOP = 2;
/** Below this airspeed (m/s) the wind is silent; by FULL it's at its loudest. */
const QUIET = 9;
const FULL = 60;

/** How loud the rush is (0..1) at `speed` m/s: nothing at a run, building smoothly to a roar at a dive. Pure, for tests. */
export function windLevel(speed: number): number {
  const t = Math.max(0, Math.min(1, (speed - QUIET) / (FULL - QUIET)));
  return t * t * (3 - 2 * t);
}

/**
 * The roar of air past someone falling or flying a wingsuit, heard only by them: band-passed noise whose level and
 * pitch rise with the airspeed, and a buzz of fabric (noise chopped at a flapping rate) on top while the suit is
 * spread. Synthesised, so there's no recording to license. Nothing runs until the first time there's wind.
 */
export class WindRush {
  private nodes: { src: AudioBufferSourceNode; band: BiquadFilterNode; gain: GainNode; buzz: GainNode; chop: OscillatorNode; all: AudioNode[] } | null = null;

  constructor(private readonly bus: Bus) {}

  update(wind: WindSound | null): void {
    const level = wind ? windLevel(wind.speed) : 0;
    if (!this.nodes && level <= 0) return;
    const n = this.nodes ?? this.build();
    const now = this.bus.ctx.currentTime;
    const speed = wind?.speed ?? 0;
    n.gain.gain.setTargetAtTime(level * 0.32, now, 0.15);
    n.band.frequency.setTargetAtTime(260 + speed * 22, now, 0.2);
    const flutter = wind ? Math.max(0, Math.min(1, wind.flutter)) * level : 0;
    n.buzz.gain.setTargetAtTime(flutter * 0.12, now, 0.1);
    n.chop.frequency.setTargetAtTime(14 + speed * 0.35, now, 0.2);
  }

  private build(): NonNullable<WindRush['nodes']> {
    const ctx = this.bus.ctx;
    const buffer = ctx.createBuffer(1, Math.round(ctx.sampleRate * LOOP), ctx.sampleRate);
    const data = new Float32Array(buffer.length);
    let seed = 4242;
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
    band.Q.value = 0.6;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    src.connect(band).connect(gain).connect(this.bus.dry);
    // The fabric: high noise, its level chopped by a low oscillator.
    const high = ctx.createBiquadFilter();
    high.type = 'highpass';
    high.frequency.value = 1400;
    const buzz = ctx.createGain();
    buzz.gain.value = 0;
    const chopped = ctx.createGain();
    chopped.gain.value = 0.5;
    const chop = ctx.createOscillator();
    chop.type = 'triangle';
    chop.frequency.value = 18;
    const depth = ctx.createGain();
    depth.gain.value = 0.5;
    chop.connect(depth).connect(chopped.gain);
    src.connect(high).connect(chopped).connect(buzz).connect(this.bus.dry);
    src.start();
    chop.start();
    this.nodes = { src, band, gain, buzz, chop, all: [src, band, gain, high, buzz, chopped, chop, depth] };
    return this.nodes;
  }

  dispose(): void {
    if (!this.nodes) return;
    this.nodes.src.stop();
    this.nodes.chop.stop();
    for (const node of this.nodes.all) node.disconnect();
    this.nodes = null;
  }
}
