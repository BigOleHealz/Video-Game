import { Chain, type Bus } from './chain';
import type { SoundBank } from './sound-bank';
import { dopplerFactor, placement, PROFILES, type Listener } from './spatial';

/**
 * The Apache's M230 is heard as one real recording of a burst, not a thump per round. `chain` is its start followed by a
 * steady stretch: it plays once from the top, then wraps inside [start, end) (seconds into the file, from
 * reference/tools/sfx-build/build_apache_m230.py) for as long as rounds keep coming; `chain-tail` is the ring-out played
 * when they stop. The loop is a whole number of rounds long, so the recording's own cadence (about 10 a second, the
 * server's rate) carries through the seam.
 */
export const CHAIN_LOOP = { start: 1.3705, end: 3.3335 } as const;

/** Seconds without a round before a burst is over: our own gun fires every tenth of a second, others' arrive in 15 Hz snapshots. */
export const BURST_GAP = { own: 0.17, other: 0.26 } as const;

/** At most this many bursts sound at once, the nearest first. */
const MAX_BURSTS = 3;
const LEVEL = 1.1;
const TAIL_LEVEL = 1;

export const burstOver = (now: number, last: number, own: boolean): boolean => now - last > (own ? BURST_GAP.own : BURST_GAP.other);

interface Burst {
  chain: Chain;
  src: AudioBufferSourceNode;
  own: boolean;
  last: number;
  at: { x: number; y: number; z: number };
  v: { x: number; y: number; z: number };
}

/** The chain gun's sustained fire: one looping voice per gunner while the rounds keep coming, a tail when they stop. */
export class GunBursts {
  private bursts = new Map<number, Burst>();

  constructor(private bus: Bus, private bank: SoundBank) {}

  get active(): number {
    return this.bursts.size;
  }

  /** A round was fired: starts the gunner's burst, or keeps it going. `id` is the shooter (-1 for our own gun). */
  round(id: number, from: { x: number; y: number; z: number }, v: { x: number; y: number; z: number }, own: boolean, listener: Listener): void {
    const now = this.bus.ctx.currentTime;
    let b = this.bursts.get(id);
    if (!b) {
      const buffer = this.bank.loop('chain');
      if (!buffer) return;
      if (this.bursts.size >= MAX_BURSTS && !own) return;
      const chain = new Chain(this.bus, PROFILES.gun.echo);
      chain.input.gain.value = 0;
      const src = this.bus.ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = true;
      src.loopStart = CHAIN_LOOP.start;
      src.loopEnd = Math.min(CHAIN_LOOP.end, buffer.duration);
      src.connect(chain.input);
      src.start();
      b = { chain, src, own, last: now, at: from, v };
      this.bursts.set(id, b);
      this.place(b, listener, 0);
    }
    b.last = now;
    b.at = from;
    b.v = v;
  }

  private place(b: Burst, listener: Listener, smooth: number): number {
    const p = placement(listener, b.own ? { x: listener.x, y: listener.y, z: listener.z } : b.at, PROFILES.gun);
    b.chain.place(p, LEVEL * this.bank.gain('chain'), smooth);
    const d = p.distance;
    const closing = b.own || d < 0.5 ? 0 : (b.v.x * (listener.x - b.at.x) + b.v.y * (listener.y - b.at.y) + b.v.z * (listener.z - b.at.z)) / d;
    b.src.playbackRate.setTargetAtTime(dopplerFactor(closing), this.bus.ctx.currentTime, 0.05);
    return p.gain;
  }

  /** Once a frame: follows each burst to the listener, and ends those whose rounds have stopped. */
  update(listener: Listener): void {
    const now = this.bus.ctx.currentTime;
    for (const [id, b] of this.bursts) {
      if (!burstOver(now, b.last, b.own)) {
        this.place(b, listener, 0.03);
        continue;
      }
      this.bursts.delete(id);
      this.finish(b, listener);
    }
  }

  /** The loop fades out under the tail's first moment, and the tail rings out from where the gun was. */
  private finish(b: Burst, listener: Listener): void {
    const t = this.bus.ctx.currentTime;
    b.chain.input.gain.cancelScheduledValues(t);
    b.chain.input.gain.setTargetAtTime(0, t, 0.025);
    const tail = this.bank.loop('chain-tail');
    if (tail) {
      const p = placement(listener, b.own ? { x: listener.x, y: listener.y, z: listener.z } : b.at, PROFILES.gun);
      const level = TAIL_LEVEL * this.bank.gain('chain-tail');
      if (level * p.gain >= 0.004) {
        const chain = new Chain(this.bus, PROFILES.gun.echo);
        chain.place(p, level);
        const src = this.bus.ctx.createBufferSource();
        src.buffer = tail;
        src.connect(chain.input);
        src.onended = () => {
          src.disconnect();
          chain.dispose();
        };
        src.start(t + (b.own ? 0 : p.delay));
      }
    }
    setTimeout(() => this.drop(b), 300);
  }

  private drop(b: Burst): void {
    try { b.src.stop(); } catch { /* already stopped */ }
    b.src.disconnect();
    b.chain.dispose();
  }

  dispose(): void {
    for (const b of this.bursts.values()) this.drop(b);
    this.bursts.clear();
  }
}
