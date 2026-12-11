import { describe, expect, it } from 'vitest';
import { fixtures, fracture } from './destruction';
import { PLAYER_RADIUS } from './physics';
import { walkInPlan } from './walk-in';
import { CITY } from './world/city';

/**
 * A slot narrower than a walker between two solid pieces of furniture (a coffee table and its sofa, 0.4 m) is a
 * corner a walker jams in and grinds through Rapier's 20 slide iterations every tick: the server tick gate swung
 * by ~0.5 ms on whether a load-test bot ended up in one (issue #1655). Coffee tables' collision boxes run on to
 * the sofa (Item.hit), so the slot isn't there to walk into.
 */
describe('walk-in furniture', () => {
  it('leaves no slot narrower than a walker beside a coffee table', () => {
    const narrow: string[] = [];
    let tables = 0;
    for (const b of CITY.buildings) {
      if (!b.destructible) continue;
      const plan = walkInPlan(b, CITY);
      const boxes = fixtures(plan, fracture(b, 0, CITY, plan));
      const solid = plan.furniture.filter((f) => f.solid);
      solid.forEach((f, i) => {
        if (f.kind !== 'coffee-table') return;
        tables++;
        const t = boxes[i]!;
        for (const o of boxes) {
          if (o === t || Math.abs(o.y - o.hy - (t.y - t.hy)) > 0.01) continue;
          const gapX = Math.abs(o.x - t.x) - o.hx - t.hx;
          const gapZ = Math.abs(o.z - t.z) - o.hz - t.hz;
          const slot = gapX > 0.01 && gapZ < -0.1 ? gapX : gapZ > 0.01 && gapX < -0.1 ? gapZ : Infinity;
          if (slot < 2 * PLAYER_RADIUS) narrow.push(`${b.id} storey ${f.storey}: ${slot.toFixed(2)} m at ${t.x.toFixed(1)},${t.z.toFixed(1)}`);
        }
      });
    }
    expect(tables).toBeGreaterThan(20);
    expect(narrow).toEqual([]);
  });
});
