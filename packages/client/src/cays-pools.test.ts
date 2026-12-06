import { describe, expect, it } from 'vitest';
import { CAY_ISLES, CAYS, isleField, isleFieldAt, ISLE_FIELD_STEP, POOL_SHELF } from '@game/shared';
import { groundBuild } from './cays-view';
import { inPoolHole, poolBasin, poolEdge, poolHoleRadius } from './cays-pools';
import { poolSheet } from './cays-landing';

const keys = CAYS.map((c, k) => ({ c, f: isleField(CAY_ISLES[k]!) })).filter(({ c }) => c.pools.length > 0);

describe("the tide pools' rock basins", () => {
  it('covers every ground triangle the hole dropped, and sinks under the ground where it still stands', () => {
    for (const { c, f } of keys) {
      const parts = groundBuild(c, f, 1);
      let r = parts.next();
      while (!r.done) r = parts.next();
      const land = r.value.land;
      const pos = land.getAttribute('position');
      c.pools.forEach((p, i) => {
        const g = poolBasin(c, f, p, c.seed + i);
        const reach = Math.max(...Array.from({ length: g.getAttribute('position').count }, (_, v) => Math.hypot(g.getAttribute('position').getX(v) - p.x, g.getAttribute('position').getZ(v) - p.z)));
        // No ground vertex is left inside the hole; the basin reaches past the far corner of any cell the hole cut.
        for (let v = 0; v < pos.count; v++) expect(inPoolHole(c, pos.getX(v), pos.getZ(v))).toBe(false);
        expect(reach).toBeGreaterThan(poolHoleRadius(p) + ISLE_FIELD_STEP * Math.SQRT2);
        // Its outermost ring lies just under the ground's own surface.
        const bp = g.getAttribute('position');
        const n = bp.count;
        for (let v = n - 40; v < n; v++) {
          const ground = isleFieldAt(f, bp.getX(v), bp.getZ(v))!;
          expect(bp.getY(v)).toBeLessThan(ground);
          expect(bp.getY(v)).toBeGreaterThan(ground - 0.06);
        }
        g.dispose();
      });
      land.dispose();
      r.value.seabed.dispose();
    }
  });

  it('stands a sharp wall from the floor to a lip over the shelf, faces up, and holds the water inside it', () => {
    for (const { c, f } of keys) {
      c.pools.forEach((p, i) => {
        const g = poolBasin(c, f, p, c.seed + i);
        const pos = g.getAttribute('position');
        const nrm = g.getAttribute('normal');
        const edge = poolEdge(p, c.seed + i);
        let wallTop = 0;
        let up = 0;
        for (let v = 0; v < pos.count; v++) {
          const [dx, dz] = [pos.getX(v) - p.x, pos.getZ(v) - p.z];
          const e = edge(Math.atan2(dz, dx));
          const d = Math.hypot(dx, dz);
          // Within 10 cm of the wall's line the rock stands at the shelf or higher: a step, not a bowl.
          if (Math.abs(d - e) < 0.02) wallTop = Math.max(wallTop, pos.getY(v));
          if (d < e - 0.3) expect(pos.getY(v)).toBeLessThan(p.surface - 0.1);
          if (nrm.getY(v) > 0) up++;
        }
        expect(wallTop).toBeGreaterThan(p.surface + POOL_SHELF);
        expect(up / pos.count).toBeGreaterThan(0.9);
        // The water reaches under the wall all round (no dry ring between them).
        const sheet = poolSheet(p, c.seed + i, edge);
        const sp = sheet.getAttribute('position');
        let outer = Infinity;
        for (let v = sp.count - 36; v < sp.count; v++) {
          const [dx, dz] = [sp.getX(v) - p.x, sp.getZ(v) - p.z];
          outer = Math.min(outer, Math.hypot(dx, dz) - edge(Math.atan2(dz, dx)));
        }
        expect(outer).toBeGreaterThan(0.05);
        sheet.dispose();
        g.dispose();
      });
    }
  });

  it('leaves the ground whole on a coarser grid (Low draws the plain bowl there)', () => {
    const { c, f } = keys.find(({ c }) => c.id === 'turtle-rocks')!;
    const parts = groundBuild(c, f, 2);
    let r = parts.next();
    while (!r.done) r = parts.next();
    const pos = r.value.land.getAttribute('position');
    const near = Array.from({ length: pos.count }, (_, v) => v).filter((v) => inPoolHole(c, pos.getX(v), pos.getZ(v)));
    expect(near.length).toBeGreaterThan(0);
  });
});
