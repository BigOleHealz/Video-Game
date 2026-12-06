import { describe, expect, it } from 'vitest';
import { Destruction, furnitureHold } from './destruction';
import { PARTITION_THICKNESS } from './walk-in';
import { CITY } from './world/city';
import { venueOf } from './world/venues';

describe('walk-in wall art', () => {
  const d = new Destruction(CITY);
  // Pictures and office whiteboards (a venue's own boards, like the fish market's price board, hang on its outer walls).
  const all = d.buildings.flatMap((b) => b.plan.furniture.filter((f) => f.kind === 'wall-art' || (f.kind === 'whiteboard' && !(f.storey === 0 && venueOf(b.id)))).map((f) => ({ b, f })));

  it('hangs pictures in homes, flats, offices and lobbies, and whiteboards in offices', () => {
    expect(all.length).toBeGreaterThan(40);
    for (const id of ['house-1', 'house-2', 'tower-c2', 'biscayne-tower']) expect(all.some(({ b }) => b.id === id), id).toBe(true);
    expect(all.filter(({ f }) => f.kind === 'whiteboard').length).toBeGreaterThan(5);
    expect(all.filter(({ f }) => f.kind === 'wall-art').length).toBeGreaterThan(30);
  });

  it('never hangs one over a doorway, on street glass, or behind something taller than its bottom edge', () => {
    for (const { b, f } of all) {
      const lv = b.plan.levels[f.storey]!;
      expect(f.solid).toBe(false);
      expect(f.y - lv.floor).toBeGreaterThan(f.kind === 'whiteboard' ? 0.95 : 1.2);
      expect(f.y + f.h).toBeLessThan(lv.ceiling - 0.3);
      // On a partition's face: within half a partition (plus the picture's depth) of a partition line on its storey.
      const onPartition = b.plan.partitions.some((p) => {
        if (p.storey !== f.storey || p.y0 !== undefined) return false;
        const across = p.axis === 'x' ? Math.abs(f.z - p.at) : Math.abs(f.x - p.at);
        const along = p.axis === 'x' ? f.x : f.z;
        const clear = !p.door || along + f.w / 2 < p.door[0] || along - f.w / 2 > p.door[1];
        return across < PARTITION_THICKNESS / 2 + f.d + 0.02 && along > p.from && along < p.to && clear;
      });
      expect(onPartition, `${b.id} storey ${f.storey} at ${f.x.toFixed(2)},${f.z.toFixed(2)}`).toBe(true);
    }
  });

  it('goes with the wall it hangs on', () => {
    for (const { b, f } of all.slice(0, 60)) {
      const chunks = d.chunks.slice(b.first, b.first + b.count);
      expect(furnitureHold(f, b.plan, chunks), b.id).toBe('wall');
    }
  });
});
