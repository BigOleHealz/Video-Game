import { BEACH_WATERLINE, CAY_LANDINGS, GLADE_DOCK, NORTH_POINT_LANDING, type Land } from '@game/shared';
import type { LandRect } from './shore';

/**
 * Everything standing in the bay that the water should foam against, and the shelves of seabed
 * round each island that show through the water. Solid land (the mainland, Harbor Key, its beach)
 * counts out to the face of its seawall, a beach out to its waterline (shared BEACH_WATERLINE, where the slope meets the water), so the foam sits on it. Bridges don't: the water runs under them, and their piers
 * come in as structures (water/causeway.ts). Nor do the marina's piers (`piled`): the water runs under their decks, and a
 * surf line round them read as a pale band hugging every pier. Lands that touch share one shelf.
 */
export function bayLands(world: readonly Land[], seawall: number, structures: readonly LandRect[] = []): { lands: LandRect[]; shelves: LandRect[] } {
  // An isle's irregular beach (isle-view.ts) shelves into the water by its own terrain: no box hides the sea round it.
  // The keys' landings (cays.ts) and Sawgrass Island's dock and North Point's landing come ashore on beaches: their water is the shore's own
  // terrain's, not a seawall's shelf.
  const ground = world.filter((l) => l.kind !== 'bridge' && !l.outline && !CAY_LANDINGS.includes(l) && l !== GLADE_DOCK && l !== NORTH_POINT_LANDING);
  const solid = ground.map((l) => {
    const pad = l.kind === 'sand' ? Math.max(seawall, BEACH_WATERLINE) : seawall;
    return { x0: l.west - pad, x1: l.east + pad, z0: l.north - pad, z1: l.south + pad };
  });
  // A land with its own shelf (the Mudshark portal island) merges only with others like it, so its bounding box with
  // the mainland's doesn't lay a shelf over the open water between them.
  const shelves: LandRect[] = [];
  const own: boolean[] = [];
  solid.forEach((r, k) => {
    const mine = !!ground[k]!.ownShelf;
    let merged = { ...r };
    for (let i = shelves.length - 1; i >= 0; i--) {
      const s = shelves[i]!;
      if (own[i] === mine && s.x0 <= merged.x1 && merged.x0 <= s.x1 && s.z0 <= merged.z1 && merged.z0 <= s.z1) {
        merged = { x0: Math.min(s.x0, merged.x0), x1: Math.max(s.x1, merged.x1), z0: Math.min(s.z0, merged.z0), z1: Math.max(s.z1, merged.z1) };
        shelves.splice(i, 1);
        own.splice(i, 1);
      }
    }
    shelves.push(merged);
    own.push(mine);
  });
  return { lands: [...solid.filter((_, i) => !ground[i]!.piled), ...structures], shelves };
}
