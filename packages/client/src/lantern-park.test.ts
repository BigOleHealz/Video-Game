import { describe, expect, it } from 'vitest';
import { PARK, PARK_STATICS } from '@game/shared';
import { parkPlanting } from './lantern-park';

/** Triangles per plant model (LOD0, from the pipeline's audit). */
const TRIS: Record<string, number> = {
  'props/park/ixora': 1206,
  'props/park/hibiscus': 1150,
  'props/park/bromeliad': 2693,
  'props/park/elephant-ear': 1514,
  'props/park/sago': 602,
  'props/park/monstera': 1400,
};

describe('Lantern Park planting', () => {
  it('stays in the park or the overlook planters, and off the furniture', () => {
    for (const [, places] of parkPlanting()) {
      for (const p of places) {
        const inPark = p.x > PARK[0] && p.x < PARK[2] && p.z > PARK[1] && p.z < PARK[3];
        expect(inPark || p.x < -70, `${p.x},${p.z}`).toBe(true);
        if (p.y) continue;
        for (const b of PARK_STATICS) {
          const inside = Math.abs(p.x - b.x) < b.hx && Math.abs(p.z - b.z) < b.hz;
          expect(inside, `${p.x},${p.z} in ${JSON.stringify(b)}`).toBe(false);
        }
      }
    }
  });

  it('keeps the planting within its triangle budget: under 400k, and under 220k thinned for Low', () => {
    const total = (thin: boolean) => parkPlanting(thin).reduce((s, [id, places]) => s + TRIS[id]! * places.length, 0);
    expect(total(false)).toBeLessThan(400_000);
    expect(total(true)).toBeLessThan(220_000);
  });
});
