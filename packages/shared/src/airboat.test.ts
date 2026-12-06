import { beforeAll, describe, expect, it } from 'vitest';
import { AIRBOAT, createBoat, isAirboat, RIB, stepBoat, VehicleModel } from './boat';
import { TICK_DT } from './constants';
import { initPhysics, PhysicsWorld } from './physics';
import { seabedY, WATER_LEVEL } from './water';
import { AIRBOAT_BERTHS, CITY } from './world/city';
import type { Mooring } from './world/block';
import type { VehicleState } from './vehicle';

beforeAll(() => initPhysics());

/** Out on the sawgrass prairie east of the boardwalk: a hand of water over the bed, open marsh to the east. */
const PRAIRIE = { x: 1840, z: -1300 } as const;
/** Heading east (forward is (-sin yaw, -cos yaw)). */
const EAST = -Math.PI / 2;

function run(physics: PhysicsWorld, v: VehicleState, throttle: number, steer: number, seconds: number): VehicleState {
  for (let i = 0; i < Math.round(seconds / TICK_DT); i++) stepBoat(v, { throttle, steer }, TICK_DT, physics);
  return v;
}

describe('the airboat', () => {
  it('moors at the ranger station dock, afloat', () => {
    expect(AIRBOAT_BERTHS.length).toBe(2);
    for (const b of AIRBOAT_BERTHS) {
      expect(b.model).toBe(VehicleModel.Airboat);
      expect(seabedY(CITY.lands, b.x, b.z)).toBeLessThan(AIRBOAT.keel);
    }
    // Side by side, either side of the dock: each has open water ahead, not the other's stern.
    const [a, b] = AIRBOAT_BERTHS as [Mooring, Mooring];
    expect(Math.abs(a.x - b.x)).toBeGreaterThan(2 * AIRBOAT.halfWidth + 2);
    expect(isAirboat({ model: VehicleModel.Airboat })).toBe(true);
  });

  it('skims the sawgrass at speed where a RIB runs aground', () => {
    const physics = new PhysicsWorld(CITY);
    const depth = WATER_LEVEL - seabedY(CITY.lands, PRAIRIE.x, PRAIRIE.z);
    expect(depth).toBeGreaterThan(0.1);
    expect(depth).toBeLessThan(0.5);
    const air = run(physics, createBoat(1, PRAIRIE.x, PRAIRIE.z, EAST, VehicleModel.Airboat), 1, 0, 5);
    expect(air.speed).toBeGreaterThan(14);
    expect(air.x - PRAIRIE.x).toBeGreaterThan(30);
    const rib = run(physics, createBoat(2, PRAIRIE.x, PRAIRIE.z, EAST, VehicleModel.Rib), 1, 0, 5);
    expect(rib.speed).toBeLessThan(3);
    expect(rib.x - PRAIRIE.x).toBeLessThan((air.x - PRAIRIE.x) / 4);
    expect(RIB.keel).toBeLessThan(seabedY(CITY.lands, PRAIRIE.x, PRAIRIE.z));
  });

  it('backs at a quarter of its thrust, to a slow top speed astern', () => {
    const physics = new PhysicsWorld(CITY);
    const ahead = run(physics, createBoat(1, PRAIRIE.x, PRAIRIE.z, EAST, VehicleModel.Airboat), 1, 0, 0.5).speed;
    const astern = run(physics, createBoat(2, PRAIRIE.x, PRAIRIE.z, EAST, VehicleModel.Airboat), -1, 0, 0.5).speed;
    expect(astern).toBeLessThan(0);
    expect(-astern / ahead).toBeGreaterThan(0.18);
    expect(-astern / ahead).toBeLessThan(0.32);
    const slow = run(physics, createBoat(3, PRAIRIE.x, PRAIRIE.z, EAST, VehicleModel.Airboat), -1, 0, 6).speed;
    expect(slow).toBeCloseTo(-AIRBOAT.astern, 0);
  });

  it('swings round on its prop wash from a standstill, which a water-steered hull can\'t', () => {
    const physics = new PhysicsWorld(CITY);
    const air = run(physics, createBoat(1, PRAIRIE.x, PRAIRIE.z, EAST, VehicleModel.Airboat), 0.3, 1, 1);
    expect(Math.abs(air.yaw - EAST)).toBeGreaterThan(0.25);
    expect(air.spin).toBeGreaterThan(0);
    // With the fan idle the rudders do nothing.
    const idle = run(physics, createBoat(2, PRAIRIE.x, PRAIRIE.z, EAST, VehicleModel.Airboat), 0, 1, 1);
    expect(idle.yaw).toBeCloseTo(EAST, 6);
  });

  it('is held by dry land: driven at the shell mound, it stops on its foot', () => {
    const physics = new PhysicsWorld(CITY);
    // South of the mound in the basin, heading north at it.
    const v = run(physics, createBoat(1, 1800, -1028, 0, VehicleModel.Airboat), 1, 0, 8);
    expect(v.z).toBeGreaterThan(-1085);
    expect(Math.abs(v.speed)).toBeLessThan(3);
  });

  it('is reproduced exactly by a second run (the helmsman\'s prediction)', () => {
    const a = new PhysicsWorld(CITY);
    const b = new PhysicsWorld(CITY);
    const va = createBoat(1, PRAIRIE.x, PRAIRIE.z, EAST, VehicleModel.Airboat);
    const vb = createBoat(1, PRAIRIE.x, PRAIRIE.z, EAST, VehicleModel.Airboat);
    for (let i = 0; i < 120; i++) {
      const input = { throttle: i < 80 ? 1 : -1, steer: Math.sin(i / 9) };
      stepBoat(va, input, TICK_DT, a);
      stepBoat(vb, input, TICK_DT, b);
    }
    expect(vb).toEqual(va);
  });
});
