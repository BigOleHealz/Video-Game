import {
  DROPPED_PICKUP_BASE,
  DROPPED_PICKUP_TICKS,
  isDead,
  MAX_PICKUPS_PER_SNAPSHOT,
  WEAPON_PICKUP_RADIUS,
  PICKUP_RESPAWN_TICKS,
  pickupSpots,
  type Armory,
  type Simulation,
  TICK_HZ,
  WATER_LEVEL,
  type WeaponPickup,
} from '@game/shared';
import type { Combat } from './combat';

interface Placed extends WeaponPickup {
  /** The tick a taken pickup comes back, 0 while it's lying there. */
  back: number;
}

/** A weapon lost over open water sinks to this depth under the surface (m) and is shown for this long (ticks). */
export const SUNK_DEPTH = 1.2;
export const SUNK_TICKS = 3 * TICK_HZ;

interface Dropped extends WeaponPickup {
  until: number;
}


/**
 * Weapons on the ground: the placed ones (back 30 s after they're taken) and ones that fell from
 * people who died. Walking over one you don't carry picks it up; it goes into your hands only if they were empty (fists).
 */
export class WeaponPickups {
  private placed: Placed[];
  private dropped: Dropped[] = [];
  /** Dropped weapons kept at once; the oldest goes first. Leaves room in the snapshot for the placed ones. */
  private readonly maxDropped: number;
  private nextDropId = DROPPED_PICKUP_BASE;

  constructor(
    private sim: Simulation,
    private combat: Combat,
    armory: Armory = 'testing',
    base = false,
  ) {
    this.placed = pickupSpots(armory, base).map((s, i) => ({ ...s, id: i + 1, back: 0 }));
    this.maxDropped = MAX_PICKUPS_PER_SNAPSHOT - this.placed.length;
    combat.onDrop = (weapon, x, y, z, tick) => this.drop(weapon, x, y, z, tick);
  }

  drop(weapon: number, x: number, y: number, z: number, tick: number): void {
    if (this.dropped.length >= this.maxDropped) this.dropped.shift();
    // Let go over open water, it goes under (clients splash as it appears) and is gone in a few seconds: nothing to pick up.
    const sea = y < WATER_LEVEL + 0.5 && this.sim.physics.carGround(x, z).y < WATER_LEVEL;
    if (sea) {
      this.dropped.push({ id: this.nextDropId, weapon, x, y: WATER_LEVEL - SUNK_DEPTH, z, until: tick + SUNK_TICKS });
    } else this.dropped.push({ id: this.nextDropId, weapon, x, y, z, until: tick + DROPPED_PICKUP_TICKS });
    this.nextDropId = this.nextDropId >= 0xffff ? DROPPED_PICKUP_BASE : this.nextDropId + 1;
  }

  step(tick: number): void {
    for (const k of this.placed) if (k.back && tick >= k.back) k.back = 0;
    this.dropped = this.dropped.filter((k) => tick < k.until);
    for (const [id, p] of this.sim.players) {
      if (isDead(p) || p.vehicle) continue;
      for (const k of this.placed) if (!k.back && near(p, k) && this.combat.give(id, k.weapon, tick)) k.back = tick + PICKUP_RESPAWN_TICKS;
      for (let i = this.dropped.length - 1; i >= 0; i--) {
        const k = this.dropped[i]!;
        if (k.y < WATER_LEVEL) continue;
        if (near(p, k) && this.combat.give(id, k.weapon, tick)) this.dropped.splice(i, 1);
      }
    }
  }

  /** Everything lying on the ground now, for snapshots. */
  list(): WeaponPickup[] {
    const out: WeaponPickup[] = [];
    for (const k of this.placed) if (!k.back) out.push({ id: k.id, weapon: k.weapon, x: k.x, y: k.y, z: k.z });
    for (const k of this.dropped) out.push({ id: k.id, weapon: k.weapon, x: k.x, y: k.y, z: k.z });
    return out;
  }
}

function near(p: { x: number; y: number; z: number }, k: WeaponPickup): boolean {
  return Math.abs(p.y - k.y) < 1.5 && Math.hypot(p.x - k.x, p.z - k.z) <= WEAPON_PICKUP_RADIUS;
}
