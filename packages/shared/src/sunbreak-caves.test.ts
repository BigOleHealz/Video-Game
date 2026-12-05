import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics, PhysicsWorld } from './physics';
import { Simulation } from './sim';
import { startSwimming, SWIM_REST_Y } from './swim';
import { MoveMode } from './movement';
import { TICK_DT } from './constants';
import { seabedY } from './water';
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

  it('reads the flooded cave floor and roof from its collision mesh', () => {
    const physics = new PhysicsWorld(caveLayout);
    const floor = physics.interiorFloorY(425, 128, -0.9, 0.15);
    const roof = physics.interiorCeilingY(400, 124, -0.3, 0.15);
    expect(floor).toBeGreaterThan(-1.7);
    expect(floor).toBeLessThan(-1.2);
    expect(roof).toBeGreaterThan(0.5);
    expect(roof).toBeLessThan(1.1);
    expect(physics.floorAt(425, 128)).toBeCloseTo(floor, 1);
    expect(physics.surfaceRay(428.983, 4, 128, 0, -1, 0, 4.5)).toBeNull();
    expect(seabedY([PALM_CAY.land], 429.377, 128)).toBeLessThan(-1.5);
    expect(physics.interiorFloorY(100, 100, -0.9, 0.15)).toBe(-Infinity);
    expect(physics.interiorCeilingY(100, 100, -0.3, 0.15)).toBe(Infinity);
    physics.dispose();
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

  it('lets a sea swimmer wade onto the dry ledge and return without falling or popping upward', () => {
    const sim = new Simulation(caveLayout);
    sim.setPlayer(9, { x: 435, y: -0.9, z: 128, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
    const p = sim.players.get(9)!;
    startSwimming(p, 435, 128);
    sim.physics.placeCharacter(9, p.x, p.y, p.z);
    let seq = 0;
    const inward = [
      { x: 429, z: 128 }, { x: 420, z: 128 }, { x: 408, z: 126 },
      { x: 376, z: 119 }, { x: 352, z: 111 }, { x: 345, z: 110 }, { x: 340, z: 110 },
    ];
    const travel = (target: { x: number; z: number }): void => {
      let distance = Infinity;
      for (let tick = 0; tick < 500; tick++) {
        distance = Math.hypot(target.x - p.x, target.z - p.z);
        if (distance < 1.2) return;
        const before = p.y;
        const beforeMode = p.mode;
        sim.applyInput(9, { seq: ++seq, moveX: (target.x - p.x) / distance, moveZ: (target.z - p.z) / distance, yaw: 0, buttons: 0 }, TICK_DT);
        expect(p.mode, `unexpected mode near ${p.x},${p.z}`).not.toBe(MoveMode.Fall);
        expect(p.mode, `unexpected seawall climb near ${p.x},${p.z}`).not.toBe(MoveMode.Climb);
        expect(Math.abs(p.y - before), `height pop near ${p.x},${p.z}: ${beforeMode}/${before} -> ${p.mode}/${p.y}`).toBeLessThan(0.2);
      }
      expect(distance, `stalled en route to ${target.x},${target.z}`).toBeLessThan(1.2);
    };
    try {
      for (const target of inward) travel(target);
      expect(p.y).toBeGreaterThan(0.2);
      for (const target of [...inward.slice(0, -1).toReversed(), { x: 435, z: 128 }]) travel(target);
      expect(p.y).toBeCloseTo(SWIM_REST_Y, 1);
    } finally {
      sim.dispose();
    }
  });
});
