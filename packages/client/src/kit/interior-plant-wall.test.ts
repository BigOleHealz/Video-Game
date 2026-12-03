import { describe, expect, it } from 'vitest';
import { CITY, Destruction } from '@game/shared';
import { VERTEX_STRIDE } from './chunk-skin';
import { buildInteriors, NO_MODELS } from './interior';

// The lobby plant wall is real foliage geometry (folded leaves, vines, a frame and a trough), not a grid of cubes. It
// stays inside its footprint and its triangle budget, and every placement keeps it.
describe('lobby plant wall', () => {
  const d = new Destruction(CITY);
  const placed = d.buildings.filter((b) => b.plan.furniture.some((f) => f.kind === 'plant-wall'));
  it('is placed in the corporate lobbies', () => expect(placed.length).toBeGreaterThanOrEqual(4));
  for (const b of placed) {
    it(`${b.id}: leaves stay on the wall and under 11k triangles`, () => {
      const wall = b.plan.furniture.find((f) => f.kind === 'plant-wall')!;
      const parts = buildInteriors([{ plan: { ...b.plan, furniture: b.plan.furniture.filter((f) => f === wall) }, index: 0 }], []);
      const bare = buildInteriors([{ plan: { ...b.plan, furniture: [] }, index: 0 }], []);
      const seen = new Set<string>();
      for (const part of bare.values()) for (let i = 0; i < part.vertices.length; i += VERTEX_STRIDE) seen.add(`${part.vertices[i]},${part.vertices[i + 1]},${part.vertices[i + 2]}`);
      let tris = 0;
      const [c, s] = [Math.cos(wall.yaw), Math.sin(wall.yaw)];
      for (const part of parts.values()) {
        for (let i = 0; i < part.vertices.length; i += VERTEX_STRIDE) {
          if (seen.has(`${part.vertices[i]},${part.vertices[i + 1]},${part.vertices[i + 2]}`)) continue;
          tris += 1 / 3;
          const [dx, dy, dz] = [part.vertices[i]! - wall.x, part.vertices[i + 1]! - wall.y, part.vertices[i + 2]! - wall.z];
          const lx = dx * c - dz * s;
          const lz = dx * s + dz * c;
          // Frame width, plus a hand of leaf overhang; depth within the trough's reach.
          expect(Math.abs(lx)).toBeLessThan(wall.w / 2 + 0.2);
          expect(lz).toBeGreaterThan(-wall.d / 2 - 0.01);
          expect(lz).toBeLessThan(wall.d / 2 + 0.4);
          expect(dy).toBeGreaterThan(-0.01);
          expect(dy).toBeLessThan(wall.h + 0.01);
        }
      }
      expect(Math.round(tris)).toBeGreaterThan(2_000);
      expect(Math.round(tris)).toBeLessThan(11_000);
    });
  }
});

describe('lobby plant wall on Low', () => {
  const d = new Destruction(CITY);
  const trisOf = (id: string, lean: boolean): number => {
    const b = d.buildings.find((x) => x.id === id)!;
    const wall = b.plan.furniture.find((f) => f.kind === 'plant-wall')!;
    const plan = { ...b.plan, furniture: [wall] };
    const bare = { ...b.plan, furniture: [] };
    const count = (p: typeof plan, lean: boolean): number => {
      let n = 0;
      for (const part of buildInteriors([{ plan: p, index: 0 }], [], { ...NO_MODELS, lean }).values()) n += part.vertices.length / VERTEX_STRIDE / 3;
      return n;
    };
    return count(plan, lean) - count(bare, lean);
  };
  for (const id of ['tower-w2', 'tower-c1', 'biscayne-tower', 'hero-810']) {
    it(`${id} costs under 2.5k triangles and a third of the full wall`, () => {
      const lean = trisOf(id, true);
      expect(lean).toBeGreaterThan(300);
      expect(lean).toBeLessThan(2_500);
      expect(lean).toBeLessThan(trisOf(id, false) / 3);
    });
  }
});
