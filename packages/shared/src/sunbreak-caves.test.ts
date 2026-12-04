import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics, PhysicsWorld } from './physics';
import { SUNBREAK_CAVE_MESH, SUNBREAK_CHAMBER, SUNBREAK_DRY_NORTH, SUNBREAK_DRY_WEST, SUNBREAK_GROTTO, SUNBREAK_SEA_SPUR, SUNBREAK_TERRAIN_CUTOUTS, sunbreakChamberFloor } from './sunbreak-caves';
import { PALM_CAY, palmCayHeight } from './world/palm-cay';
import { coastMouthAt } from './world/coast-cliff';
import type { BlockLayout } from './world/block';

const pathLength = (stations: readonly { x: number; z: number }[]): number => stations.slice(1).reduce((length, p, i) => length + Math.hypot(p.x - stations[i]!.x, p.z - stations[i]!.z), 0);
const caveLayout: BlockLayout = {
  bounds: PALM_CAY.land, lands: [PALM_CAY.land], roads: [], sidewalk: 0,
  buildings: [], spawn: { x: 305, z: 145, yaw: 0 }, vehicles: [], lamps: [],
};

describe('Sunbreak Caves', () => {
  beforeAll(() => initPhysics());

  it('uses one triangle mesh for dry floors, roof, wall collision and the visual contract', () => {
    expect(PALM_CAY.land.interiorCollision![0]).toBe(SUNBREAK_CAVE_MESH);
    expect(SUNBREAK_CAVE_MESH.indices.length / 3).toBeGreaterThan(250);
    expect(SUNBREAK_CAVE_MESH.indices.length / 3).toBeLessThan(2500);
    for (const i of SUNBREAK_CAVE_MESH.indices) expect(i).toBeLessThan(SUNBREAK_CAVE_MESH.positions.length / 3);
    for (const p of [...SUNBREAK_DRY_WEST, ...SUNBREAK_DRY_NORTH]) expect(p.roof - p.floor).toBeGreaterThanOrEqual(2.2);
    const westDoor = SUNBREAK_DRY_WEST.at(-1)!;
    const northDoor = SUNBREAK_DRY_NORTH[0]!;
    const throughChamber = Math.hypot(westDoor.x - SUNBREAK_CHAMBER.x, westDoor.z - SUNBREAK_CHAMBER.z) +
      Math.hypot(northDoor.x - SUNBREAK_CHAMBER.x, northDoor.z - SUNBREAK_CHAMBER.z);
    const dryLength = pathLength(SUNBREAK_DRY_WEST) + throughChamber + pathLength(SUNBREAK_DRY_NORTH);
    expect(dryLength).toBeGreaterThanOrEqual(80);
    expect(dryLength).toBeLessThanOrEqual(120);
    expect(SUNBREAK_CHAMBER.rx * 2).toBeGreaterThanOrEqual(18);
    expect(SUNBREAK_CHAMBER.rx * 2).toBeLessThanOrEqual(24);
    expect(SUNBREAK_CHAMBER.rz * 2).toBeGreaterThanOrEqual(10);
    expect(SUNBREAK_CHAMBER.rz * 2).toBeLessThanOrEqual(14);
    expect(sunbreakChamberFloor(340)).toBeGreaterThan(0);
    expect(sunbreakChamberFloor(351)).toBeLessThan(-0.9);
    expect((sunbreakChamberFloor(341) - sunbreakChamberFloor(351)) / 10).toBeLessThan(0.2);
    expect(SUNBREAK_CHAMBER.roof - sunbreakChamberFloor(340)).toBeGreaterThan(2.2);
    expect(SUNBREAK_CHAMBER.skylightRadius).toBeGreaterThan(2);
    expect(pathLength(SUNBREAK_GROTTO)).toBeGreaterThanOrEqual(8);
    expect(pathLength(SUNBREAK_GROTTO)).toBeLessThanOrEqual(15);
  });

  it('opens the limestone sea mouth and leaves a separate north wave-cut grotto', () => {
    const sea = SUNBREAK_SEA_SPUR.at(-1)!;
    expect(coastMouthAt(PALM_CAY.land, 5, sea.x, sea.z)).toBe(true);
    expect(coastMouthAt(PALM_CAY.land, 1, 215, 19)).toBe(true);
    expect(SUNBREAK_SEA_SPUR.at(-1)!.roof).toBeGreaterThan(-0.9);
    expect(SUNBREAK_SEA_SPUR.at(-1)!.floor).toBeLessThan(-0.9);
    expect(SUNBREAK_TERRAIN_CUTOUTS).toHaveLength(4);
    expect(Math.abs(palmCayHeight(305, 145) - SUNBREAK_DRY_WEST[0]!.floor)).toBeLessThan(0.26);
    expect(Math.abs(palmCayHeight(315, 46) - SUNBREAK_DRY_NORTH.at(-1)!.floor)).toBeLessThan(0.26);
  });

  it('lets a standing capsule traverse the connected dry route in both directions', () => {
    const physics = new PhysicsWorld(caveLayout);
    const route = [...SUNBREAK_DRY_WEST, { x: SUNBREAK_CHAMBER.x, z: SUNBREAK_CHAMBER.z, floor: 0.55 }, ...SUNBREAK_DRY_NORTH];
    const traverse = (points: typeof route, id: number) => {
      let at = { x: points[0]!.x, y: points[0]!.floor, z: points[0]!.z };
      physics.addCharacter(id, at.x, at.y, at.z);
      for (let i = 1; i < points.length; i++) {
        const target = points[i]!;
        let remaining = Math.hypot(target.x - at.x, target.z - at.z);
        let steps = 0;
        while (remaining > 0.65 && steps++ < 180) {
          const dx = (target.x - at.x) / remaining * Math.min(0.45, remaining);
          const dz = (target.z - at.z) / remaining * Math.min(0.45, remaining);
          at = physics.moveCharacter(id, dx, dz);
          const drop = physics.groundBelow(id, 2);
          if (drop !== null && drop > 0) {
            at.y -= drop;
            physics.placeCharacter(id, at.x, at.y, at.z);
          }
          const next = Math.hypot(target.x - at.x, target.z - at.z);
          expect(next, `stalled near ${at.x.toFixed(1)},${at.z.toFixed(1)} toward ${target.x},${target.z}`).toBeLessThan(remaining - 0.05);
          remaining = next;
        }
        expect(remaining).toBeLessThan(0.65);
      }
      physics.removeCharacter(id);
    };
    traverse(route, 1);
    traverse(route.toReversed(), 2);
    physics.dispose();
  });
});
