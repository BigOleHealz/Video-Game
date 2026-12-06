import { describe, expect, it } from 'vitest';
import { Destruction } from './destruction';
import { CITY } from './world/city';

describe('walk-in kitchens', () => {
  const d = new Destruction(CITY);
  const kitchens = d.buildings.flatMap((b) => b.plan.rooms.filter((r) => r.use === 'kitchen').map((r) => ({ b, r })));
  const inRoom = (r: { x0: number; x1: number; z0: number; z1: number }, x: number, z: number) => x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1;

  it('gives nearly every kitchen a table, even the narrow ones in flats', () => {
    const tables = kitchens.filter(({ b, r }) => b.plan.furniture.some((f) => f.kind === 'dining' && f.storey === r.storey && inRoom(r, f.x, f.z)));
    expect(kitchens.length).toBeGreaterThan(20);
    expect(tables.length / kitchens.length).toBeGreaterThan(0.75);
  });

  it('keeps the table clear of the counters and the fridge', () => {
    for (const { b, r } of kitchens) {
      const mine = b.plan.furniture.filter((f) => f.storey === r.storey && inRoom(r, f.x, f.z));
      const table = mine.find((f) => f.kind === 'dining');
      if (!table) continue;
      for (const f of mine.filter((x) => x.kind === 'kitchen' || x.kind === 'fridge')) {
        const t = Math.abs(Math.sin(f.yaw)) > 0.5;
        const tt = Math.abs(Math.sin(table.yaw)) > 0.5;
        const gapX = Math.abs(f.x - table.x) - ((t ? f.d : f.w) + (tt ? table.d : table.w)) / 2;
        const gapZ = Math.abs(f.z - table.z) - ((t ? f.w : f.d) + (tt ? table.w : table.d)) / 2;
        expect(Math.max(gapX, gapZ), `${b.id} storey ${r.storey}`).toBeGreaterThan(0.5);
      }
    }
  });
});
