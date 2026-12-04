import { CAVE_OPENINGS, inCave, CAVE_CASE_WEAPONS, CAVE_FIND_SPOTS, CAVE_LOOT_REACH, CAVE_LOOT_REFRESH_TICKS, CAVE_NODES, caveFloorAt, isDead, isSwimming, nearCaves, STASH_SPOT, SWIM_DRAFT, TREASURE_VALUES, TreasureKind, type Rng, type Simulation, type Treasure } from '@game/shared';

export interface CaveLootHooks {
  give(id: number, amount: number, reason: string): void;
  /** Hands over a gun from the stash's weapon case; false if it can't (already carried, or the room has no guns to give). */
  giveWeapon(id: number, weapon: number): boolean;
}

/** Wire ids for the cave's loot, above the range the reef's caches cycle through (treasure.ts). */
export const CAVE_LOOT_IDS = 0xff01;

interface Item {
  id: number;
  kind: number;
  x: number;
  y: number;
  z: number;
}

/**
 * The loot in Blackwater Caves (shared sea-caves.ts): the smuggler's stash in the chamber at the back (cash, and a
 * gun from its weapon case where the room gives guns) and two finds off the main passage (a little cash). Every diver
 * finds them for themselves: each taken item is gone for that diver only, and back for them CAVE_LOOT_REFRESH_TICKS
 * later, so a group can dive it together without a race. They ride in each client's treasure list (TreasureKind
 * CaveStash, CaveFind), filtered for that client.
 *
 * Claims are per player id in this room, cleared when they leave.
 */
export class CaveLoot {
  private readonly items: Item[];
  /** player id -> item id -> tick taken. */
  private readonly taken = new Map<number, Map<number, number>>();

  constructor(
    private sim: Simulation,
    private rng: Rng,
    private hooks: CaveLootHooks,
  ) {
    const stash = CAVE_NODES.stash;
    this.items = [{ id: CAVE_LOOT_IDS, kind: TreasureKind.CaveStash, x: STASH_SPOT.x, y: caveFloorAt(STASH_SPOT.x, STASH_SPOT.z, stash.y) + 0.05, z: STASH_SPOT.z }];
    CAVE_FIND_SPOTS.forEach((f, i) => {
      const n = CAVE_NODES[f.near];
      this.items.push({ id: CAVE_LOOT_IDS + 1 + i, kind: TreasureKind.CaveFind, x: f.x, y: caveFloorAt(f.x, f.z, n.y) + 0.05, z: f.z });
    });
  }

  private available(pid: number, item: Item, tick: number): boolean {
    const at = this.taken.get(pid)?.get(item.id);
    return at === undefined || tick - at >= CAVE_LOOT_REFRESH_TICKS;
  }

  step(tick: number): void {
    for (const [pid, p] of this.sim.players) {
      if (isDead(p) || p.vehicle || !isSwimming(p) || !nearCaves(p.x, p.z)) continue;
      const by = p.y + SWIM_DRAFT;
      for (const item of this.items) {
        if (Math.hypot(p.x - item.x, by - item.y, p.z - item.z) > CAVE_LOOT_REACH || !this.available(pid, item, tick)) continue;
        let mine = this.taken.get(pid);
        if (!mine) this.taken.set(pid, (mine = new Map()));
        mine.set(item.id, tick);
        this.hooks.give(pid, TREASURE_VALUES[item.kind]!, item.kind === TreasureKind.CaveStash ? 'cave stash' : 'cave find');
        if (item.kind === TreasureKind.CaveStash) {
          // The weapon case: a gun they don't carry yet, tried from a random start.
          const start = this.rng.int(0, CAVE_CASE_WEAPONS.length);
          for (let i = 0; i < CAVE_CASE_WEAPONS.length; i++) if (this.hooks.giveWeapon(pid, CAVE_CASE_WEAPONS[(start + i) % CAVE_CASE_WEAPONS.length]!)) break;
        }
      }
    }
  }

  /** The loot a player at (x, y, z) still has to find, for their snapshot: only once they're in the cave or at its mouths. */
  near(pid: number, x: number, y: number, z: number, tick: number): Treasure[] {
    if (!inCave(x, y, z, 3) && !CAVE_OPENINGS.some((o) => Math.hypot(x - o.x, y - o.y, z - o.z) < 30)) return [];
    return this.items.filter((i) => this.available(pid, i, tick)).map(({ id, kind, x: ix, y, z: iz }) => ({ id, kind, x: ix, y, z: iz }));
  }

  /** A player left: their claims go with them. */
  remove(pid: number): void {
    this.taken.delete(pid);
  }
}
