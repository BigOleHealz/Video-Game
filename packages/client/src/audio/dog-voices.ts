import { DogAct, type DogSnapshot } from '@game/shared';

/**
 * When the dogs make a noise. Client-only and not synced, like the gulls: each client hears its own barking, worked
 * out from what the server says each dog is doing. A barking dog barks in bursts, a dog going for someone growls as
 * it starts and barks as it runs, a hurt or lost one whimpers now and then, and a round, a blast, a car or a boot
 * that takes health off it gets a yelp (its last, if it killed it). The bite itself plays with the server's swing.
 */

/** How far a dog is heard (m). */
export const DOG_EARSHOT = 70;
/** The quiet between barks (s), shortest and longest, while it barks at trouble or runs at someone. */
export const BARK_GAP: readonly [number, number] = [0.45, 1.1];
export const ATTACK_BARK_GAP: readonly [number, number] = [0.9, 1.7];
export const WHIMPER_GAP: readonly [number, number] = [1.3, 2.8];

export type DogCallKind = 'bark' | 'growl' | 'whimper' | 'yelp';

export interface DogCall {
  id: number;
  kind: DogCallKind;
  x: number;
  y: number;
  z: number;
}

interface Heard {
  act: number;
  health: number;
  wait: number;
}

export class DogVoices {
  private readonly heard = new Map<number, Heard>();
  private seed: number;

  constructor(seed = 7) {
    this.seed = seed >>> 0 || 1;
  }

  /** Advances `dt` seconds with the dogs as drawn and the listener at (x, z). Returns the calls to play now. */
  step(dogs: readonly DogSnapshot[], dt: number, x: number, z: number): DogCall[] {
    const calls: DogCall[] = [];
    const seen = new Set<number>();
    for (const d of dogs) {
      seen.add(d.id);
      const near = Math.hypot(d.x - x, d.z - z) <= DOG_EARSHOT;
      const call = (kind: DogCallKind) => {
        if (near) calls.push({ id: d.id, kind, x: d.x, y: d.y + 0.45, z: d.z });
      };
      let h = this.heard.get(d.id);
      if (!h) {
        // First heard: no yelp for health it lost before we met it, and a bark waits a beat rather than all at once.
        h = { act: d.act, health: d.health, wait: this.gap(BARK_GAP) * this.r() };
        this.heard.set(d.id, h);
      }
      const hurt = d.health < h.health && h.health > 0;
      const started = d.act !== h.act;
      h.health = d.health;
      h.act = d.act;
      if (hurt) {
        call('yelp');
        h.wait = this.gap(WHIMPER_GAP);
        continue;
      }
      if (d.health <= 0) continue;
      // Thrown: a yelp as it leaves the arms.
      if (started && d.act === DogAct.Thrown) {
        call('yelp');
        h.wait = this.gap(WHIMPER_GAP);
        continue;
      }
      if (started && d.act === DogAct.Attack) {
        call('growl');
        h.wait = this.gap(ATTACK_BARK_GAP);
        continue;
      }
      // Held in someone's arms or paddling in the bay, it whines like a hurt one.
      const whining = d.act === DogAct.Whimper || d.act === DogAct.Carried || d.act === DogAct.Swim || d.act === DogAct.Pinned;
      const gap = d.act === DogAct.Bark ? BARK_GAP : d.act === DogAct.Attack ? ATTACK_BARK_GAP : whining ? WHIMPER_GAP : null;
      if (!gap) continue;
      if (started) h.wait = Math.min(h.wait, 0.15);
      h.wait -= dt;
      if (h.wait > 0) continue;
      h.wait = this.gap(gap);
      call(whining ? 'whimper' : 'bark');
    }
    for (const id of this.heard.keys()) if (!seen.has(id)) this.heard.delete(id);
    return calls;
  }

  private gap([lo, hi]: readonly [number, number]): number {
    return lo + this.r() * (hi - lo);
  }

  /** xorshift32: deterministic per client, which keeps the test repeatable. */
  private r(): number {
    let v = this.seed;
    v ^= v << 13;
    v ^= v >>> 17;
    v ^= v << 5;
    this.seed = v >>> 0;
    return this.seed / 0x100000000;
  }
}
