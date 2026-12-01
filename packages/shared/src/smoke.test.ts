import { describe, expect, it } from 'vitest';
import { grenadeAt, SMOKE_FLIGHT, SMOKE_GRENADES, SMOKE_LIFE_TICKS, SMOKE_RADIUS, SMOKE_TARGET, smokeBlocker, smokeBlocks, smokeClouds, smokeDone, smokeLoad, smokeSources, SMOKE_LOAD, type SmokeSalvo } from './smoke';
import { TICK_DT } from './constants';
import { VehicleModel } from './boat';

// A tank at the origin, turret facing north (-Z).
const salvo: SmokeSalvo = { id: 3, vehicle: 60, x: 0, y: 0, z: 0, yaw: 0, tick: 100 };
const after = (s: number) => 100 + s / TICK_DT;

describe('tank smoke', () => {
  it('only tanks carry it', () => {
    expect(smokeLoad({ model: VehicleModel.Tank })).toBe(SMOKE_LOAD);
    expect(smokeLoad({ model: VehicleModel.F35B })).toBe(0);
    expect(smokeLoad({})).toBe(0);
  });

  it('the grenades lob out ahead of the turret, then burst into a wall that blooms, stands and thins away', () => {
    expect(grenadeAt(salvo, 0, 99)).toBeNull();
    const mid = grenadeAt(salvo, 3, after(SMOKE_FLIGHT / 2))!;
    expect(mid.z).toBeLessThan(-5);
    expect(mid.y).toBeGreaterThan(3);
    expect(grenadeAt(salvo, 3, after(SMOKE_FLIGHT))).toBeNull();
    expect(smokeClouds(salvo, after(0.3))).toEqual([]);
    const young = smokeClouds(salvo, after(SMOKE_FLIGHT + 0.2));
    const full = smokeClouds(salvo, after(6));
    expect(full).toHaveLength(SMOKE_GRENADES);
    expect(young[0]!.r).toBeLessThan(full[0]!.r);
    expect(full[0]!.r).toBeCloseTo(SMOKE_RADIUS + 0.5, 5);
    // A wall across the north: every cloud well ahead, spread east to west.
    for (const c of full) expect(c.z).toBeLessThan(-15);
    expect(Math.min(...full.map((c) => c.x))).toBeLessThan(-10);
    expect(Math.max(...full.map((c) => c.x))).toBeGreaterThan(10);
    expect(smokeClouds(salvo, 100 + SMOKE_LIFE_TICKS - 30)[0]!.density).toBeLessThan(0.5);
    expect(smokeDone(salvo, 100 + SMOKE_LIFE_TICKS + 1)).toBe(true);
    expect(smokeSources([salvo], after(6))[0]!.id).toBe(SMOKE_TARGET + 3 * SMOKE_GRENADES);
  });

  it('hides the tank from anyone looking through it, but not from the side or before it blooms', () => {
    const tank = { x: 0, y: 1, z: 0 };
    const north = { x: 0, y: 1.5, z: -300 };
    const east = { x: 300, y: 1.5, z: 0 };
    expect(smokeBlocks([salvo], north, tank, after(0.5))).toBe(false);
    expect(smokeBlocks([salvo], north, tank, after(4))).toBe(true);
    expect(smokeBlocker([salvo], north, tank, after(4))).toBeGreaterThanOrEqual(SMOKE_TARGET);
    expect(smokeBlocks([salvo], east, tank, after(4))).toBe(false);
    expect(smokeBlocks([salvo], north, tank, 100 + SMOKE_LIFE_TICKS + 5)).toBe(false);
  });
});
