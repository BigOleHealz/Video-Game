import { describe, expect, it } from 'vitest';
import { CITY, Destruction, HOUSEHOLDS, VENUES } from '@game/shared';
import { VERTEX_STRIDE } from './chunk-skin';
import { buildInteriors } from './interior';

// Each venue's interior stays within its Low triangle cap (docs/PLAN.md M6c: 15k per venue in range; the Mangle Café
// is in view of the spawn, so it is held to the same cap with its street floor drawn).
describe('venue interiors', () => {
  const d = new Destruction(CITY);
  for (const id of [...Object.keys(VENUES), ...Object.keys(HOUSEHOLDS)]) {
    it(`${id} draws under 15k triangles on its street floor`, () => {
      const b = d.buildings.find((x) => x.id === id)!;
      const plan = { ...b.plan, furniture: b.plan.furniture.filter((f) => f.storey === 0 && !f.kind.startsWith('stair')) };
      const parts = buildInteriors([{ plan, index: 0 }], []);
      let tris = 0;
      for (const p of parts.values()) tris += p.vertices.length / VERTEX_STRIDE / 3;
      expect(tris).toBeGreaterThan(500);
      expect(tris).toBeLessThan(15_000);
    });
  }
});
