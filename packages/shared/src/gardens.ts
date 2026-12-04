import { createRng } from './rng';
import { rockTopY } from './drop-off-rocks';
import { REEF_SITES, WRECKS } from './reefs';
import { ARCH_CENTRE, nearArches } from './sea-arches';
import { DEBRIS_SITE, inDebrisFootprint, PLANE } from './debris-field';
import { nearVents, VENT_SITE } from './vents';
import { DEEP_WRECK_SITE, onLandOrWall, seabedY, WATER_LEVEL } from './water';
import type { Land } from './world/block';

/**
 * Anemone and sponge gardens along the swims out to the dive sites: patches of life on the open floor between a reef
 * and the site it points toward, so the way out isn't bare sand. Shallow gardens (on the plateau) are anemone beds,
 * pink and purple-tipped, with tube sponges among them; deep ones (on the deep floor past the wall's foot) are sponge
 * gardens: barrel sponges, blue vase sponges and tube sponges, with a few anemones. Seeded, so every client places the
 * same. Nothing here is solid: it's all soft and small enough to swim through.
 */

/** What grows in a garden. */
export const GardenKind = {
  /** A sea anemone: a column and a crown of tentacles that sway (code-built). */
  Anemone: 0,
  /** An azure vase sponge: a flared cup (code-built). */
  VaseSponge: 1,
  /** A tube sponge cluster (the reefs' own, code-built). */
  TubeSponge: 2,
  /** A giant barrel sponge (the reefs' photogrammetry scan). */
  BarrelSponge: 3,
} as const;
export type GardenKind = (typeof GardenKind)[keyof typeof GardenKind];

/** A garden: where, how wide (m), and the route it lies on (for the map and debugging). */
export interface Garden {
  name: string;
  x: number;
  z: number;
  radius: number;
}

/** A thing growing in a garden: kind, place on the floor, turn, size, and which seeded variant of its kind. */
export interface GardenPiece {
  kind: GardenKind;
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
  variant: number;
}

const reef = (name: string): { x: number; z: number } => {
  const r = REEF_SITES.find((s) => s.name === name);
  if (!r) throw new Error(`no reef ${name}`);
  return r;
};

/** The gardens: each a fraction of the way along a swim from a reef to a dive site. A pure lookup table. */
export const GARDENS: readonly Garden[] = (() => {
  const routes: [string, { x: number; z: number }, { x: number; z: number }, number[]][] = [
    ['West Ledge to the Arches', reef('West Ledge'), ARCH_CENTRE, [0.5]],
    // (0.4 of the way, since the debris field went east with the plateau's edge: mid-channel north of Isla Larga, clear of the airport island's shelf.)
    ['Sand Key to the debris field', reef('Sand Key patch'), DEBRIS_SITE, [0.4]],
    ['North Bar to the shipwreck', reef('North Bar'), DEEP_WRECK_SITE, [0.3, 0.75]],
    ['East Quay to the vents', reef('East Quay reef'), VENT_SITE, [0.3, 0.66, 0.84]],
  ];
  const out: Garden[] = [];
  for (const [name, a, b, at] of routes) {
    for (const f of at) out.push({ name, x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f, radius: 11 });
  }
  return out;
})();

/** Whether (x, z) is in (or within `pad` m of) a garden. */
export function nearGarden(x: number, z: number, pad = 0): boolean {
  return GARDENS.some((g) => Math.hypot(x - g.x, z - g.z) < g.radius + pad);
}

/** Variants built per kind (the client builds as many). */
export const GARDEN_VARIANTS: Record<GardenKind, number> = { [GardenKind.Anemone]: 3, [GardenKind.VaseSponge]: 2, [GardenKind.TubeSponge]: 3, [GardenKind.BarrelSponge]: 1 };

/** Below this depth (m) a garden is a sponge garden, above it an anemone bed. */
const DEEP = 15;

const cache = new WeakMap<readonly Land[], readonly GardenPiece[]>();

/** Everything growing in the gardens, settled on these lands' seabed. Built once per lands array. */
export function gardenPieces(lands: readonly Land[]): readonly GardenPiece[] {
  const cached = cache.get(lands);
  if (cached) return cached;
  const out: GardenPiece[] = [];
  const clear = (x: number, z: number): boolean => {
    if (onLandOrWall(lands, x, z, 2)) return false;
    if (REEF_SITES.some((r) => Math.hypot(x - r.x, z - r.z) < r.radius + 2)) return false;
    if (WRECKS.some((w) => Math.hypot(x - w.x, z - w.z) < 14)) return false;
    if (Math.hypot(x - DEEP_WRECK_SITE.x, z - DEEP_WRECK_SITE.z) < DEEP_WRECK_SITE.radius) return false;
    if (nearArches(x, z, 4) || nearVents(x, z, 4) || inDebrisFootprint(x, z, 1.5) || Math.hypot(x - PLANE.x, z - PLANE.z) < 14) return false;
    return true;
  };
  GARDENS.forEach((g, gi) => {
    const rng = createRng(0x9a2d + gi * 101);
    const deep = WATER_LEVEL - seabedY(lands, g.x, g.z) > DEEP;
    // Life grows in clumps: a few centres, pieces gathered round each.
    const clumps = deep ? 9 + rng.int(0, 4) : 8 + rng.int(0, 4);
    for (let c = 0; c < clumps; c++) {
      const a = rng.next() * Math.PI * 2;
      const d = Math.sqrt(rng.next()) * g.radius * 0.85;
      const cx = g.x + Math.cos(a) * d;
      const cz = g.z + Math.sin(a) * d;
      const n = deep ? 5 + rng.int(0, 4) : 10 + rng.int(0, 7);
      for (let i = 0; i < n; i++) {
        const pa = rng.next() * Math.PI * 2;
        const pd = rng.next() * rng.next() * 2.4;
        const x = cx + Math.cos(pa) * pd;
        const z = cz + Math.sin(pa) * pd;
        const pick = rng.next();
        const yaw = rng.next() * Math.PI * 2;
        const size = rng.next();
        const variantR = rng.next();
        if (!clear(x, z)) continue;
        const floor = seabedY(lands, x, z);
        // Not inside a rock (the drop-off's boulders, the outcrops).
        if (rockTopY(lands, x, z) > floor + 0.2) continue;
        let kind: GardenKind;
        if (deep) kind = pick < 0.22 ? GardenKind.BarrelSponge : pick < 0.5 ? GardenKind.VaseSponge : pick < 0.82 ? GardenKind.TubeSponge : GardenKind.Anemone;
        else kind = pick < 0.68 ? GardenKind.Anemone : pick < 0.88 ? GardenKind.TubeSponge : GardenKind.VaseSponge;
        const room = (p: GardenPiece): number => (p.kind === GardenKind.BarrelSponge || kind === GardenKind.BarrelSponge ? 0.9 : 0.32);
        if (out.some((p) => Math.hypot(p.x - x, p.z - z) < room(p))) continue;
        const scale = kind === GardenKind.BarrelSponge ? 0.7 + size * 0.7 : kind === GardenKind.Anemone ? 1.1 + size * 0.7 : kind === GardenKind.TubeSponge ? 0.6 + size * 0.45 : 0.8 + size * 0.6;
        out.push({ kind, x, y: floor - 0.03, z, yaw, scale, variant: Math.floor(variantR * GARDEN_VARIANTS[kind]) });
      }
    }
  });
  cache.set(lands, out);
  return out;
}
