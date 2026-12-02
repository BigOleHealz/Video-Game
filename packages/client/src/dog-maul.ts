import { MarinePhase, Species, WATER_LEVEL, type MarineSnapshot } from '@game/shared';
import type { KillGore } from './shark-kill';

/**
 * A feeding frenzy on a dog thrown into the bay. The server drowns the dog's body among the circling sharks (it kills
 * the dog once one is on it); every client draws the rest the same way from what it says: blood pouring in pulses, the
 * dog's legs and head torn off one after another (with chunks of it floating up to the surface), and the closest shark's
 * jaws holding the body. Pure decisions, so it can be tested without a renderer. 'reduced' gore keeps the blood and
 * drops the tearing; null draws none of it.
 */

/** A shark this close to a dead dog in the water is at it (m). */
export const MAUL_REACH = 5;
/** Seconds between blood pulses. */
export const MAUL_PULSE = 0.3;
/** When parts come off, seconds into the feeding. */
export const MAUL_TEARS = [0.4, 1.1, 1.9, 2.8, 3.8] as const;
/** The parts a shark takes, in the order the tears go: a dog's legs are the rig's arms and thighs. */
export const MAUL_PARTS = ['Lthigh', 'Rupperarm', 'Rthigh', 'Lupperarm', 'head'] as const;

export type MaulEvent =
  | { kind: 'start'; dog: number; shark: number }
  | { kind: 'pulse'; dog: number; amount: number }
  | { kind: 'tear'; dog: number; part: (typeof MAUL_PARTS)[number] };

export interface MauledDog {
  id: number;
  x: number;
  y: number;
  z: number;
  health: number;
}

export class MaulDirector {
  private readonly feeds = new Map<number, { t: number; pulse: number; tears: number; shark: number }>();
  /** Which shark is on which dog this step (the dog's id to the shark's), for the jaws to hold the body. */
  readonly holds = new Map<number, number>();

  constructor(private readonly gore: KillGore) {}

  get active(): number {
    return this.feeds.size;
  }

  step(dt: number, dogs: readonly MauledDog[], animals: readonly Pick<MarineSnapshot, 'id' | 'species' | 'phase' | 'x' | 'z'>[]): MaulEvent[] {
    const events: MaulEvent[] = [];
    this.holds.clear();
    for (const d of dogs) {
      if (d.health > 0 || d.y > WATER_LEVEL) continue;
      let shark = 0;
      let best = MAUL_REACH;
      for (const a of animals) {
        if (a.species !== Species.Shark || a.phase !== MarinePhase.Frenzy) continue;
        const dist = Math.hypot(a.x - d.x, a.z - d.z);
        if (dist < best) {
          best = dist;
          shark = a.id;
        }
      }
      if (!shark) continue;
      this.holds.set(d.id, shark);
      let f = this.feeds.get(d.id);
      if (!f) {
        f = { t: 0, pulse: 0, tears: 0, shark };
        this.feeds.set(d.id, f);
        events.push({ kind: 'start', dog: d.id, shark });
        continue;
      }
      f.shark = shark;
      f.t += dt;
      if (this.gore === null) continue;
      f.pulse -= dt;
      if (f.pulse <= 0) {
        f.pulse += MAUL_PULSE;
        events.push({ kind: 'pulse', dog: d.id, amount: this.gore === 'full' ? 1.4 : 0.7 });
      }
      while (this.gore === 'full' && f.tears < MAUL_TEARS.length && f.t >= MAUL_TEARS[f.tears]!) {
        events.push({ kind: 'tear', dog: d.id, part: MAUL_PARTS[(f.tears + d.id) % MAUL_PARTS.length]! });
        f.tears++;
      }
    }
    // A dog that's gone (or left the water) is forgotten; a shark that swims off for a moment doesn't reset the tearing.
    for (const id of [...this.feeds.keys()]) if (!dogs.some((d) => d.id === id && d.health <= 0)) this.feeds.delete(id);
    return events;
  }
}
