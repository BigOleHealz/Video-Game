import { cayNaturalHeight, inSunbreak, inSunbreakFlood, nearSunbreak, PALM_CAY, sunbreakCache, sunbreakFinds, SUNBREAK_CACHE_REACH, sunbreakPlan, CAVE_OPENINGS, inCave, CAVE_CASE_WEAPONS, CAVE_FIND_SPOTS, CAVE_LOOT_REACH, CAVE_LOOT_REFRESH_TICKS, CAVE_NODES, caveFloorAt, isDead, isSwimming, nearCaves, STASH_SPOT, SWIM_DRAFT, TREASURE_VALUES, TreasureKind, type Rng, type Simulation, type Treasure } from '@game/shared';

export interface CaveLootHooks {
  give(id: number, amount: number, reason: string): void;
  /** Hands over a gun from the stash's weapon case; false if it can't (already carried, or the room has no guns to give). */
  giveWeapon(id: number, weapon: number): boolean;
}

/** Wire ids for the cave's loot, above the range the reef's caches cycle through (treasure.ts). */
export const CAVE_LOOT_IDS = 0xff01;
/** The Sunbreak Caves' scavenger cache, and their finds (shared sunbreakFinds) from SUNBREAK_FIND_IDS on. */
export const SUNBREAK_CACHE_ID = 0xff08;
export const SUNBREAK_FIND_IDS = 0xff10;

interface Item {
  id: number;
  kind: number;
  x: number;
  y: number;
  z: number;
  /** Found on foot (the Sunbreak Caves' cache and dry finds), not by a diver. */
  walk?: boolean;
  /** In the Sunbreak Caves (the dry labyrinth or its flooded level), not Blackwater. */
  sunbreak?: boolean;
}

const palmGround = (x: number, z: number): number => cayNaturalHeight(PALM_CAY, x, z);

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
    // The Sunbreak Caves' scavenger cache, where the room has Palm Cay.
    if (sim.layout.lands.some((l) => l.name === PALM_CAY.name)) {
      const c = sunbreakCache();
      this.items.push({ id: SUNBREAK_CACHE_ID, kind: TreasureKind.ScavengerCache, x: c.x, y: sunbreakPlan(c.x, c.z).floor, z: c.z, walk: true, sunbreak: true });
      // And the finds off the beaten track: a lost dry-bag at the back of a far dead end, or down a flooded side passage.
      sunbreakFinds().forEach((f, i) => {
        this.items.push({ id: SUNBREAK_FIND_IDS + i, kind: TreasureKind.CaveFind, x: f.x, y: f.y + (f.drowned ? 0.05 : 0), z: f.z, walk: !f.drowned, sunbreak: true });
      });
    }
  }

  private available(pid: number, item: Item, tick: number): boolean {
    const at = this.taken.get(pid)?.get(item.id);
    return at === undefined || tick - at >= CAVE_LOOT_REFRESH_TICKS;
  }

  step(tick: number): void {
    for (const [pid, p] of this.sim.players) {
      if (isDead(p) || p.vehicle) continue;
      const swimming = isSwimming(p);
      const sunbreak = nearSunbreak(p.x, p.z);
      if (!sunbreak && !(swimming && nearCaves(p.x, p.z))) continue;
      const by = swimming ? p.y + SWIM_DRAFT : p.y + 0.5;
      for (const item of this.items) {
        if (!item.walk !== swimming || !!item.sunbreak !== sunbreak) continue;
        const reach = item.walk ? SUNBREAK_CACHE_REACH : CAVE_LOOT_REACH;
        if (Math.hypot(p.x - item.x, by - item.y, p.z - item.z) > reach || !this.available(pid, item, tick)) continue;
        let mine = this.taken.get(pid);
        if (!mine) this.taken.set(pid, (mine = new Map()));
        mine.set(item.id, tick);
        this.hooks.give(pid, TREASURE_VALUES[item.kind]!, item.kind === TreasureKind.CaveStash ? 'cave stash' : item.walk ? 'scavenger cache' : 'cave find');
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
    // The Sunbreak cache: once they're in those caves (or close by them).
    if (nearSunbreak(x, z, 10)) {
      // The dry ones once they're in the labyrinth (or close by); a drowned find once they're down in the flooded level.
      const inside = inSunbreak(x, y, z, palmGround);
      const down = inSunbreakFlood(x, y, z, 1);
      const here = this.items.filter((i) => {
        if (!i.sunbreak || !this.available(pid, i, tick)) return false;
        const d = Math.hypot(x - i.x, z - i.z);
        // The cache from anywhere in the labyrinth; a find from its part of it (nobody sees further in there anyway).
        if (i.kind === TreasureKind.ScavengerCache) return inside || d < 40;
        return i.walk ? d < 45 : (down || y < i.y + 12) && d < 40;
      });
      return here.map(({ id, kind, x: ix, y: iy, z: iz }) => ({ id, kind, x: ix, y: iy, z: iz }));
    }
    if (!inCave(x, y, z, 3) && !CAVE_OPENINGS.some((o) => Math.hypot(x - o.x, y - o.y, z - o.z) < 30)) return [];
    return this.items.filter((i) => !i.walk && !i.sunbreak && this.available(pid, i, tick)).map(({ id, kind, x: ix, y, z: iz }) => ({ id, kind, x: ix, y, z: iz }));
  }

  /** A player left: their claims go with them. */
  remove(pid: number): void {
    this.taken.delete(pid);
  }
}
