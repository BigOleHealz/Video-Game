import { Chain, type Bus } from './chain';
import type { SoundBank } from './sound-bank';
import { placement, PROFILES, unit, type Listener } from './spatial';

/** Someone on fire, for their screams: where they are (their head), and which voice they have. */
export interface Screamer {
  id: number;
  x: number;
  y: number;
  z: number;
  female: boolean;
}

/** The two sets of takes (lazy-loaded the first time anyone burns). */
export const SCREAM_SOUNDS = ['burn-scream-m', 'burn-scream-f'] as const;
/** At most this many people on fire scream at once (the nearest): a burning crowd would only be noise. */
export const MAX_SCREAMERS = 3;
/** Heard from this far (m). */
export const SCREAM_RANGE = 70;
/** A breath between screams (s): this, plus up to SCREAM_GAP_SPREAD more. */
const SCREAM_GAP = 0.12;
const SCREAM_GAP_SPREAD = 0.55;
/** A scream fades out this fast (s) when the screamer dies or the fire goes out. */
const CUT_FADE = 0.18;
const LEVEL = 1.25;

/** The seconds between the end of one of someone's screams and the next (a pure function of who and which scream). */
export function screamGap(id: number, n: number): number {
  return SCREAM_GAP + SCREAM_GAP_SPREAD * unit(id * 31 + n * 7 + 5);
}

/** The nearest `max` screamers within `range` of the listener, nearest first. Pure, for tests. */
export function loudest(list: readonly Screamer[], listener: Listener, max = MAX_SCREAMERS, range = SCREAM_RANGE): Screamer[] {
  return list
    .map((s) => ({ s, d: Math.hypot(s.x - listener.x, s.y - listener.y, s.z - listener.z) }))
    .filter((e) => e.d < range)
    .sort((a, b) => a.d - b.d)
    .slice(0, max)
    .map((e) => e.s);
}

interface Voice {
  chain: Chain;
  src: AudioBufferSourceNode;
  /** When this scream ends (context time). */
  ends: number;
  cut: boolean;
}

/**
 * People on fire screaming as they run: one take after another with a breath between, each following its screamer
 * (the take is placed afresh every frame, so it runs with them rather than staying where it started). A scream is cut
 * short with a quick fade when they die or the fire goes out. The nearest few only.
 */
export class Screams {
  private voices = new Map<number, Voice>();
  /** When each screamer may start their next scream, and how many they've screamed. */
  private next = new Map<number, { at: number; n: number }>();
  private loading = false;
  /** Screams started, for tests and the debug readout. */
  started = 0;

  constructor(private bus: Bus, private bank: SoundBank) {}

  get active(): number {
    return this.voices.size;
  }

  update(list: readonly Screamer[], listener: Listener): void {
    if (!list.length && !this.voices.size) return;
    if (list.length && !this.loading) {
      this.loading = true;
      void this.bank.load(SCREAM_SOUNDS);
    }
    const now = this.bus.ctx.currentTime;
    const near = loudest(list, listener);
    const live = new Set(near.map((s) => s.id));
    for (const [id, v] of this.voices) {
      if (now >= v.ends) this.end(id);
      else if (!live.has(id) && !v.cut) this.cut(v, now);
    }
    for (const id of this.next.keys()) if (!list.some((s) => s.id === id) && !this.voices.has(id)) this.next.delete(id);
    for (const s of near) {
      const v = this.voices.get(s.id);
      if (v) {
        if (!v.cut) v.chain.place(placement(listener, s, PROFILES.voice), LEVEL, 0.03);
        continue;
      }
      const due = this.next.get(s.id);
      if (due && now < due.at) continue;
      this.start(s, listener, now, due?.n ?? 0);
    }
  }

  private start(s: Screamer, listener: Listener, now: number, n: number): void {
    const name = s.female ? 'burn-scream-f' : 'burn-scream-m';
    const buffer = this.bank.pick(name, s.id * 13 + n);
    if (!buffer) return;
    const chain = new Chain(this.bus, PROFILES.voice.echo);
    chain.place(placement(listener, s, PROFILES.voice), LEVEL * this.bank.gain(name));
    const src = this.bus.ctx.createBufferSource();
    src.buffer = buffer;
    // Each person's own voice: a little higher or lower, kept for every scream they give.
    src.playbackRate.value = 0.93 + 0.14 * unit(s.id * 3 + 1);
    src.connect(chain.input);
    src.start(now);
    const ends = now + buffer.duration / src.playbackRate.value;
    this.voices.set(s.id, { chain, src, ends, cut: false });
    this.next.set(s.id, { at: ends + screamGap(s.id, n), n: n + 1 });
    this.started++;
  }

  private cut(v: Voice, now: number): void {
    v.cut = true;
    v.chain.input.gain.setTargetAtTime(0, now, CUT_FADE / 3);
    v.ends = Math.min(v.ends, now + CUT_FADE);
  }

  private end(id: number): void {
    const v = this.voices.get(id);
    if (!v) return;
    try {
      v.src.stop();
    } catch {
      // Already finished.
    }
    v.src.disconnect();
    v.chain.dispose();
    this.voices.delete(id);
  }

  dispose(): void {
    for (const id of [...this.voices.keys()]) this.end(id);
    this.next.clear();
  }
}
