import { describe, expect, it } from 'vitest';
import { Destruction, furnitureHold, furnitureOwners, ownDrawn, wallPatches, type Chunk } from './destruction';
import { CITY } from './world/city';

/**
 * Nothing in an interior is left floating when the wall or ceiling holding it falls (the Low Tide bar's turquoise back
 * wall stood alone in the rubble after a blast, with its string lights). Wall-hung pieces go with the wall panel behind
 * them, hung lights and floor-to-ceiling furniture walls with the ceiling tile over them.
 */
const d = new Destruction(CITY);
const walkIns = d.buildings.filter((b) => !ownDrawn(b));
const chunksOf = (id: string): Chunk[] => {
  const b = walkIns.find((w) => w.id === id)!;
  return d.chunks.slice(b.first, b.first + b.count);
};

describe('hung furniture', () => {
  it("the bar's wall paint is cut along the panels behind it, and every patch goes with its own panel", () => {
    const b = walkIns.find((w) => w.id === 'market-1')!;
    const chunks = chunksOf('market-1');
    const linings = b.plan.furniture.filter((f) => f.storey === 0 && f.kind === 'lining');
    expect(linings.length).toBeGreaterThan(0);
    for (const f of linings) {
      const patches = wallPatches(f, chunks);
      // The back wall is several panels: more than one patch, all on wall panels of the street floor.
      expect(patches.length, f.kind).toBeGreaterThan(1);
      for (const p of patches) expect(chunks.find((c) => c.id === p.owner)).toMatchObject({ kind: 'wall', storey: 0 });
      // Together they cover the whole lining along the wall.
      const covered = patches.reduce((s, p) => s + (p.u1 - p.u0), 0);
      expect(covered).toBeGreaterThanOrEqual(f.w - 0.05);
    }
  });

  it("the bar's TVs, surfboards and life ring go with the wall, its string lights with the ceiling", () => {
    const b = walkIns.find((w) => w.id === 'market-1')!;
    const chunks = chunksOf('market-1');
    const owners = furnitureOwners(b.plan, chunks);
    const kindOf = (i: number) => chunks.find((c) => c.id === owners[i])?.kind;
    b.plan.furniture.forEach((f, i) => {
      if (f.storey !== 0) return;
      if (['wall-tv', 'surfboard', 'life-ring', 'lining'].includes(f.kind)) expect(kindOf(i), f.kind).toBe('wall');
      if (f.kind === 'string-lights') expect(['slab', 'roof']).toContain(kindOf(i));
      // What stands on the street floor stays where it stands.
      if (['bar-counter', 'back-bar', 'stool', 'pool-table', 'high-top'].includes(f.kind)) expect(owners[i], f.kind).toBe(-1);
    });
  });

  it('the gun range wall goes with the ceiling over it', () => {
    const b = walkIns.find((w) => w.id === 'deco-w1')!;
    const chunks = chunksOf('deco-w1');
    const owners = furnitureOwners(b.plan, chunks);
    const i = b.plan.furniture.findIndex((f) => f.kind === 'range-wall');
    expect(i).toBeGreaterThanOrEqual(0);
    expect(['slab', 'roof']).toContain(chunks.find((c) => c.id === owners[i])?.kind);
  });

  it('in every walk-in, every piece lifted off its floor hangs from a chunk that can fall, unless that storey never falls', () => {
    for (const b of walkIns) {
      const chunks = d.chunks.slice(b.first, b.first + b.count);
      const owners = furnitureOwners(b.plan, chunks);
      b.plan.furniture.forEach((f, i) => {
        if (f.anchor || f.kind.startsWith('stair')) return;
        const hold = furnitureHold(f, b.plan, chunks);
        if (f.y - b.plan.levels[f.storey]!.floor <= 0.25) return;
        expect(hold, `${b.id} ${f.kind}`).not.toBe('floor');
        // A tower's fixed storeys (below its destructible floors, and the top fixed one's ceiling) hold their own.
        if (f.storey + 1 <= b.plan.base) return;
        expect(owners[i], `${b.id} ${f.kind} storey ${f.storey}`).toBeGreaterThanOrEqual(0);
      });
    }
  });
});
