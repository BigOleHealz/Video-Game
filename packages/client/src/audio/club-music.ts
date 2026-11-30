import { Chain, type Bus } from './chain';
import { placement, PROFILES, type Listener } from './spatial';

/** Beyond this (m) the club's music is off and its voice released. */
const RANGE = 75;

/**
 * Four bars of original house music at `tempo`, rendered once at 16 kHz (ported from the old game's
 * beach-club-music.js): kick, clap, hats, a sub bass line and stabbed chords. Deterministic: no randomness but a
 * seeded LCG for the noise, so it renders the same everywhere.
 */
export function renderHouseLoop(ctx: BaseAudioContext, tempo: number): AudioBuffer {
  const rate = 16000;
  const beat = 60 / tempo;
  const tau = 2 * Math.PI;
  const buffer = ctx.createBuffer(1, Math.round(rate * beat * 16), rate);
  const samples = buffer.getChannelData(0);
  const bass = [55, 43.65, 65.41, 49];
  const third = [1.189, 1.26, 1.26, 1.189];
  let seed = 19;
  let previous = 0;
  for (let i = 0; i < samples.length; i++) {
    const t = i / rate;
    const b = t / beat;
    const bar = Math.floor(b / 4) % 4;
    const quarter = (b % 1) * beat;
    const eighth = (b % 0.5) * beat;
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const noise = seed / 2147483648 - 1;
    const high = noise - previous;
    previous = noise;
    const kick = 0.46 * Math.sin(tau * (50 * quarter + 2 * (1 - Math.exp(-quarter * 42)))) * Math.exp(-quarter * 18);
    const clap = Math.floor(b) % 2 ? 0.15 * high * Math.exp(-quarter * 28) : 0;
    const hat = (b % 1 > 0.5 ? 0.09 : 0.038) * high * Math.exp(-eighth * 65);
    const pulse = ((b + 0.5) % 1) * beat;
    const hz = bass[bar]!;
    const phase = tau * hz * pulse;
    const sub = 0.26 * Math.sin(phase) * Math.exp(-pulse * 9) * Math.min(1, pulse * 140);
    const keys = (Math.sin(phase * 4) + Math.sin(phase * 4 * third[bar]!) + Math.sin(phase * 6)) * 0.052 * Math.exp(-pulse * 12) * Math.min(1, pulse * 90);
    samples[i] = (kick + sub + clap + hat + keys) * Math.min(1, i / 60, (samples.length - 1 - i) / 60);
  }
  return buffer;
}

/**
 * The Beach Club's DJ: the house loop playing from the stage, placed like any other sound (distance, panning, air,
 * the outdoor reverb), started in step with the world clock so everyone near hears the same beat the lights pulse to.
 */
export class ClubMusic {
  private buffer: AudioBuffer | null = null;
  private voice: { src: AudioBufferSourceNode; gain: GainNode; chain: Chain } | null = null;

  constructor(
    private bus: Bus,
    private tempo: number,
    private at: { x: number; y: number; z: number },
    private level = 0.9,
  ) {}

  update(listener: Listener, seconds: number): void {
    const d = Math.hypot(this.at.x - listener.x, this.at.z - listener.z);
    if (d > RANGE) {
      this.release();
      return;
    }
    if (!this.voice) {
      this.buffer ??= renderHouseLoop(this.bus.ctx, this.tempo);
      const chain = new Chain(this.bus, PROFILES.music.echo);
      const gain = this.bus.ctx.createGain();
      gain.gain.value = 0;
      const src = this.bus.ctx.createBufferSource();
      src.buffer = this.buffer;
      src.loop = true;
      src.connect(gain).connect(chain.input);
      src.start(0, seconds % this.buffer.duration);
      gain.gain.setTargetAtTime(this.level, this.bus.ctx.currentTime, 0.8);
      this.voice = { src, gain, chain };
    }
    this.voice.chain.place(placement(listener, this.at, PROFILES.music), 1, 0.1);
  }

  private release(): void {
    const v = this.voice;
    if (!v) return;
    this.voice = null;
    v.gain.gain.setTargetAtTime(0, this.bus.ctx.currentTime, 0.3);
    setTimeout(() => {
      try { v.src.stop(); } catch { /* already stopped */ }
      v.src.disconnect();
      v.gain.disconnect();
      v.chain.dispose();
    }, 1500);
  }

  dispose(): void {
    const v = this.voice;
    this.voice = null;
    if (!v) return;
    try { v.src.stop(); } catch { /* already stopped */ }
    v.src.disconnect();
    v.gain.disconnect();
    v.chain.dispose();
  }
}
