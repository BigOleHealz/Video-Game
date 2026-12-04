import { dropOffAt, isDead, LOOSE_BAG_REACH, LOOSE_BAG_SECONDS, SECOND_TICKS, type LooseBag, type Simulation } from '@game/shared';

/**
 * Things a player carries in their hands to a drop-off: the cash truck's bags today, and built to take the planned
 * smuggling run's packages and the fish market's trophy haul (docs/PLAN.md). One item at a time. It pays out at a
 * heist drop-off (on foot or in a vehicle), falls where its carrier died or left, and lies there for anyone (any
 * player) to pick up by walking over it. Room-owned; nothing here touches the network or a database.
 */
export interface CarryHooks {
  give(id: number, amount: number, reason: string): void;
}

interface Loose extends LooseBag {
  until: number;
}

export class Carry {
  /** What each player has in their hands (its cash value). */
  readonly carried = new Map<number, number>();
  readonly loose: Loose[] = [];
  /** Moves whenever anything here changes, so the owner knows to tell the clients. */
  revision = 0;

  constructor(
    private readonly sim: Simulation,
    private readonly hooks: CarryHooks,
    /** What a payout is called in the wallet's log. */
    private readonly reason: string,
  ) {}

  carrying(id: number): number {
    return this.carried.get(id) ?? 0;
  }

  /** Puts an item worth `value` in `id`'s hands. False when their hands are full. */
  pickUp(id: number, value: number): boolean {
    if (this.carried.has(id) || value <= 0) return false;
    this.carried.set(id, value);
    this.revision++;
    return true;
  }

  /** Lets go of what `id` carries where (x, y, z) is, for anyone to pick up. */
  drop(id: number, x: number, y: number, z: number, tick: number): void {
    const value = this.carried.get(id);
    if (value === undefined) return;
    this.carried.delete(id);
    this.loose.push({ x, y, z, value, until: tick + LOOSE_BAG_SECONDS * SECOND_TICKS });
    this.revision++;
  }

  /** A carrier died: it falls where they lay. */
  playerDied(id: number, x: number, y: number, z: number, tick: number): void {
    this.drop(id, x, y, z, tick);
  }

  /** A carrier left the room: it falls where they stood (in a vehicle, beside it). */
  remove(id: number, tick: number): void {
    const p = this.sim.players.get(id);
    if (!p) {
      if (this.carried.delete(id)) this.revision++;
      return;
    }
    const at = this.where(p);
    this.drop(id, at.x, p.y, at.z, tick);
  }

  /** Clears everything (the room is going). */
  clear(): void {
    if (!this.carried.size && !this.loose.length) return;
    this.carried.clear();
    this.loose.length = 0;
    this.revision++;
  }

  /** A few times a second: payouts at the drop-offs, dropped items picked up or gone. */
  step(tick: number): void {
    for (const [id, value] of this.carried) {
      const p = this.sim.players.get(id);
      if (!p) {
        this.carried.delete(id);
        this.revision++;
        continue;
      }
      if (isDead(p)) continue;
      const at = this.where(p);
      const drop = dropOffAt(at.x, at.z);
      if (!drop) continue;
      this.carried.delete(id);
      this.hooks.give(id, value, `${this.reason} at ${drop.name}`);
      this.revision++;
    }
    for (let i = this.loose.length - 1; i >= 0; i--) {
      const b = this.loose[i]!;
      if (tick >= b.until) {
        this.loose.splice(i, 1);
        this.revision++;
        continue;
      }
      for (const [id, p] of this.sim.players) {
        if (p.vehicle || isDead(p) || this.carried.has(id)) continue;
        if (Math.hypot(p.x - b.x, p.z - b.z) > LOOSE_BAG_REACH || Math.abs(p.y - b.y) > 2) continue;
        this.loose.splice(i, 1);
        this.carried.set(id, b.value);
        this.revision++;
        break;
      }
    }
  }

  private where(p: { x: number; z: number; vehicle: number }): { x: number; z: number } {
    const v = p.vehicle ? this.sim.vehicles.get(p.vehicle) : undefined;
    return v ?? p;
  }
}
