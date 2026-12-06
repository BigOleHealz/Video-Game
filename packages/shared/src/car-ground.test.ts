import { describe, expect, it } from 'vitest';
import { beachGround, carGround, CITY, CITY_WITH_BASE, createRng, insideLand, nearLands, seabedY, SHELF_BOUNDS, type CarGround, type Land } from './index';

/** carGround as it was before its fast path for points well inside a land: the beach, the first land holding it, the seabed. */
function reference(lands: readonly Land[], x: number, z: number): CarGround {
  const slope = beachGround(lands, x, z);
  if (slope !== undefined) return { y: slope, sand: true };
  for (const l of nearLands(lands, x, z)) if (insideLand(l, x, z)) return { y: l.relief ? l.relief(x, z) : 0, sand: l.kind === 'sand' || !!l.relief };
  return { y: seabedY(lands, x, z), sand: true };
}

describe('carGround', () => {
  it('answers exactly as the full test everywhere: random points over the plateau, and on and either side of every land edge', () => {
    for (const lands of [CITY.lands, CITY_WITH_BASE.lands]) {
      const rng = createRng(11);
      const b = SHELF_BOUNDS;
      const points: [number, number][] = [];
      for (let i = 0; i < 40_000; i++) points.push([b.west + rng.next() * (b.east - b.west), b.north + rng.next() * (b.south - b.north)]);
      // Land edges and the 16 m cells' edges near them are where a shortcut would go wrong.
      for (const l of lands) {
        for (const e of [-1e-7, 0, 1e-7, 0.5, -0.5]) {
          for (let t = 0; t <= 1; t += 1 / 64) {
            const x = l.west + (l.east - l.west) * t;
            const z = l.north + (l.south - l.north) * t;
            points.push([l.west + e, z], [l.east + e, z], [x, l.north + e], [x, l.south + e]);
          }
        }
      }
      let mismatch = '';
      for (const [x, z] of points) {
        const a = carGround(lands, x, z);
        const r = reference(lands, x, z);
        if ((a.y !== r.y || a.sand !== r.sand) && !mismatch) mismatch = `${x}, ${z}: ${JSON.stringify(a)} vs ${JSON.stringify(r)}`;
      }
      expect(mismatch).toBe('');
    }
  });
});
