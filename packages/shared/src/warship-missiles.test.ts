import { describe, expect, it } from 'vitest';
import { WATER_LEVEL } from './water';
import { aimPoint, BOOST_TICKS, cruiseDirection, magazineFire, magazineReady, MAGAZINE, MissileMode, missileLaunch, newMagazine, REARM_TICKS, stepRearm, torpedoDirection, torpedoSeek, tubeSide, underHull } from './warship-missiles';

const flat = (): number => WATER_LEVEL;

describe('warship missiles', () => {
  it('keeps each mode to its rounds and its gap', () => {
    const m = newMagazine();
    expect(magazineReady(m, MissileMode.Land, 0)).toBe(true);
    magazineFire(m, MissileMode.Land, 0);
    expect(magazineReady(m, MissileMode.Land, MAGAZINE[0]!.interval - 1)).toBe(false);
    expect(magazineReady(m, MissileMode.Land, MAGAZINE[0]!.interval)).toBe(true);
    for (let i = 0; i < 3; i++) magazineFire(m, MissileMode.Land, 0);
    expect(magazineReady(m, MissileMode.Land, 1e6)).toBe(false);
    expect(magazineReady(m, MissileMode.Torpedo, 0)).toBe(true);
  });

  it('re-arms only while stopped near the anchorage, starting over if she moves', () => {
    const m = newMagazine();
    magazineFire(m, MissileMode.Air, 0);
    const buoy = { x: 0, z: 0 };
    for (let i = 0; i < REARM_TICKS - 1; i++) stepRearm(m, { x: 20, z: 0, speed: 0 }, buoy);
    stepRearm(m, { x: 20, z: 0, speed: 3 }, buoy);
    expect(m.rearm).toBe(0);
    let filled = false;
    for (let i = 0; i < REARM_TICKS && !filled; i++) filled = stepRearm(m, { x: 20, z: 0, speed: 0 }, buoy);
    expect(filled).toBe(true);
    expect(m.rounds[MissileMode.Air]).toBe(MAGAZINE[MissileMode.Air]!.rounds);
    magazineFire(m, MissileMode.Air, 0);
    for (let i = 0; i < REARM_TICKS * 2; i++) stepRearm(m, { x: 150, z: 0, speed: 0 }, buoy);
    expect(m.rounds[MissileMode.Air]).toBe(MAGAZINE[MissileMode.Air]!.rounds - 1);
  });

  it('finds where a view line meets the sea, or nothing when it looks up', () => {
    const at = aimPoint({ x: 0, y: 30, z: 0 }, { x: 0, y: -Math.SQRT1_2, z: -Math.SQRT1_2 }, flat, 1000)!;
    expect(at.y).toBeCloseTo(WATER_LEVEL, 1);
    expect(at.z).toBeCloseTo(-(30 - WATER_LEVEL), 0);
    expect(aimPoint({ x: 0, y: 30, z: 0 }, { x: 0, y: 0.2, z: -0.98 }, flat, 1000)).toBeNull();
  });

  it('flies the land attack profile: straight up while boosting, then over toward the goal', () => {
    const up = { x: 0, y: 1, z: 0 };
    expect(cruiseDirection(up, { x: 0, y: 10, z: 0 }, { x: 0, y: 0, z: -1000 }, BOOST_TICKS - 1, flat)).toEqual(up);
    let dir = up;
    const at = { x: 0, y: 10, z: 0 };
    for (let t = 0; t < 30 * 12; t++) {
      dir = cruiseDirection(dir, at, { x: 0, y: 0, z: -2000 }, t, flat);
      at.x += dir.x * 140 / 30;
      at.y += dir.y * 140 / 30;
      at.z += dir.z * 140 / 30;
    }
    // Out along the line to the goal, settled near cruise height.
    expect(at.z).toBeLessThan(-1000);
    expect(at.y).toBeGreaterThan(15);
    expect(at.y).toBeLessThan(60);
  });

  it('seeks the nearest hull in its cone, runs at depth, and fuses under a hull', () => {
    const at = { x: 0, y: WATER_LEVEL - 4, z: 0 };
    const ahead = { x: 0, y: 0, z: -1 };
    const near = { id: 1, x: 10, y: WATER_LEVEL, z: -200, yaw: 0, halfWidth: 1.5, halfLength: 5 };
    const wide = { id: 2, x: 200, y: WATER_LEVEL, z: -100, yaw: 0, halfWidth: 1.5, halfLength: 5 };
    expect(torpedoSeek(at, ahead, [near, wide])?.id).toBe(1);
    expect(torpedoSeek(at, ahead, [wide])).toBeNull();
    const d = torpedoDirection({ x: 0, y: -0.5, z: -0.87 }, { x: 0, y: WATER_LEVEL - 1, z: 0 }, null);
    expect(d.y).toBeGreaterThan(-0.5);
    expect(underHull({ x: 10.5, y: WATER_LEVEL - 4, z: -203 }, near)).toBe(true);
    expect(underHull({ x: 15, y: WATER_LEVEL - 4, z: -203 }, near)).toBe(false);
  });

  it('drops a torpedo from the tube on the side facing the aim; missiles go straight up', () => {
    // Bow north (yaw 0): port is west, its aim yaw +pi/2.
    expect(tubeSide(0, Math.PI / 2)).toBe(-1);
    expect(tubeSide(0, -Math.PI / 2)).toBe(1);
    const t = missileLaunch({ x: 0, y: WATER_LEVEL, z: 0, yaw: 0 }, MissileMode.Torpedo, Math.PI / 2);
    expect(t.at.x).toBeLessThan(0);
    expect(t.dir.y).toBeLessThan(0);
    expect(missileLaunch({ x: 0, y: WATER_LEVEL, z: 0, yaw: 0 }, MissileMode.Land, 0).dir).toEqual({ x: 0, y: 1, z: 0 });
  });
});
