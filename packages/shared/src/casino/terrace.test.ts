import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics, PhysicsWorld } from '../physics';
import { CITY } from '../world/city';
import { PALMA_QUAY, RESORT_BUILDINGS } from '../world/resort';
import { FORECOURT_SLAB, type StaticBox } from './geometry';
import { BAR_STOOLS, CABANAS, COMPASS, HELIPAD, TERRACE_BAR, TERRACE_PALMS, TERRACE_PAVING, TERRACE_POOL, TERRACE_STATICS, terracePoolFloor, TURNTABLE, turnOnTable, turntableAt, TURNTABLES } from './terrace';

const blocked = (b: StaticBox, x: number, z: number, r = 0.4): boolean => b.y + b.hy > 0.3 && Math.abs(x - b.x) < b.hx + r && Math.abs(z - b.z) < b.hz + r;
const overlaps = (b: StaticBox, f: { x: number; z: number; w: number; d: number }): boolean => Math.abs(b.x - f.x) < b.hx + f.w / 2 && Math.abs(b.z - f.z) < b.hz + f.d / 2;

describe('resort terrace', () => {
  it('stands every solid on the quay, clear of its seawall, the buildings and the forecourt', () => {
    const Q = PALMA_QUAY;
    for (const b of TERRACE_STATICS) {
      const at = `${b.x.toFixed(1)},${b.z.toFixed(1)}`;
      expect(b.x - b.hx, at).toBeGreaterThan(Q.west + 0.8);
      expect(b.x + b.hx, at).toBeLessThan(Q.east - 0.8);
      expect(b.z - b.hz, at).toBeGreaterThan(Q.north + 0.8);
      expect(b.z + b.hz, at).toBeLessThan(Q.south - 0.8);
      for (const f of RESORT_BUILDINGS) expect(overlaps(b, f), `${at} in ${f.id}`).toBe(false);
      const slab = { x: FORECOURT_SLAB.x, z: FORECOURT_SLAB.z, w: FORECOURT_SLAB.hx * 2, d: FORECOURT_SLAB.hz * 2 };
      expect(overlaps(b, slab), `${at} on the forecourt`).toBe(false);
    }
  });

  it('keeps every piece on the paving', () => {
    const paved = (x: number, z: number) => TERRACE_PAVING.some((r) => x >= r.west && x <= r.east && z >= r.north && z <= r.south);
    for (const p of [...TERRACE_PALMS, ...CABANAS, ...TURNTABLES, ...BAR_STOOLS, COMPASS, HELIPAD, TERRACE_BAR, TERRACE_POOL]) expect(paved(p.x, p.z), `${p.x},${p.z}`).toBe(true);
  });

  it('leaves a walk from the forecourt round the pool, along the promenade, up the palm walk and across the north side', () => {
    const route: [number, number][] = [[-95, 66.3], [-95, 69.5], [-81.6, 69.5], [-81.6, 88.8], [-154.5, 88.8], [-154.5, 5], [-80, 5]];
    for (let i = 1; i < route.length; i++) {
      const [[x0, z0], [x1, z1]] = [route[i - 1]!, route[i]!];
      const n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 0.1);
      for (let k = 0; k <= n; k++) {
        const [x, z] = [x0 + ((x1 - x0) * k) / n, z0 + ((z1 - z0) * k) / n];
        for (const b of TERRACE_STATICS) expect(blocked(b, x, z), `${x.toFixed(1)},${z.toFixed(1)}`).toBe(false);
        for (const f of RESORT_BUILDINGS) expect(Math.abs(x - f.x) < f.w / 2 + 0.4 && Math.abs(z - f.z) < f.d / 2 + 0.4, `${x.toFixed(1)},${z.toFixed(1)} in ${f.id}`).toBe(false);
      }
    }
  });

  it('puts the bar stools outside the counter and inside the canopy', () => {
    for (const s of BAR_STOOLS) {
      const r = Math.hypot(s.x - TERRACE_BAR.x, s.z - TERRACE_BAR.z);
      expect(r).toBeGreaterThan(TERRACE_BAR.outer + 0.3);
      expect(r).toBeLessThan(TERRACE_BAR.canopy - 0.5);
    }
  });
});

describe('terrace car ground', () => {
  beforeAll(() => initPhysics());

  it('stands cars on the turntables and down in the pool (not hovering over its water)', () => {
    const physics = new PhysicsWorld(CITY);
    for (const t of TURNTABLES) expect(physics.carGround(t.x + 1, t.z - 1).y).toBe(TURNTABLE.height);
    expect(physics.carGround(TERRACE_POOL.x + 6, TERRACE_POOL.z).y).toBe(terracePoolFloor(TERRACE_POOL.x + 6));
    expect(physics.carGround(TERRACE_POOL.x + 6, TERRACE_POOL.z).y).toBeLessThan(-1);
  });

  it("turns a point about a turntable the way a car's yaw turns", () => {
    const t = TURNTABLES[0]!;
    // A point straight ahead of a car facing yaw 0 (north, -Z) is straight ahead of it a turn later.
    const yaw = TURNTABLE.spin * 2;
    const at = turnOnTable(t, t.x, t.z - 2, 2);
    expect(at.x).toBeCloseTo(t.x - Math.sin(yaw) * 2, 6);
    expect(at.z).toBeCloseTo(t.z - Math.cos(yaw) * 2, 6);
    expect(turntableAt(t.x + t.radius - 0.1, t.z)).toBe(t);
    expect(turntableAt(t.x + t.radius + 0.1, t.z)).toBeUndefined();
  });
});
