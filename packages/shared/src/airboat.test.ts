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

function run(physics: PhysicsWorld | undefined, v: VehicleState, throttle: number, steer: number, seconds: number): VehicleState {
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
    // On open water (the sawgrass drags at her both ways).
    const ahead = run(undefined, createBoat(1, 0, 0, EAST, VehicleModel.Airboat), 1, 0, 0.5).speed;
    const astern = run(undefined, createBoat(2, 0, 0, EAST, VehicleModel.Airboat), -1, 0, 0.5).speed;
    expect(astern).toBeLessThan(0);
    expect(-astern / ahead).toBeGreaterThan(0.18);
    expect(-astern / ahead).toBeLessThan(0.32);
    const slow = run(undefined, createBoat(3, 0, 0, EAST, VehicleModel.Airboat), -1, 0, 6).speed;
    expect(slow).toBeCloseTo(-AIRBOAT.astern, 0);
    // In the sawgrass she still backs out, slower.
    const physics = new PhysicsWorld(CITY);
    const grass = run(physics, createBoat(4, PRAIRIE.x, PRAIRIE.z, EAST, VehicleModel.Airboat), -1, 0, 6).speed;
    expect(grass).toBeLessThan(-1.5);
    expect(grass).toBeGreaterThan(slow);
  });

  it('swings round on its prop wash from a standstill, which a water-steered hull can\'t', () => {
    const physics = new PhysicsWorld(CITY);
    const air = run(physics, createBoat(1, PRAIRIE.x, PRAIRIE.z, EAST, VehicleModel.Airboat), 1, 1, 1);
    expect(Math.abs(air.yaw - EAST)).toBeGreaterThan(0.25);
    expect(air.spin).toBeGreaterThan(0);
    // The wash, and so the swing, grows with the throttle.
    const gentle = run(physics, createBoat(3, PRAIRIE.x, PRAIRIE.z, EAST, VehicleModel.Airboat), 0.3, 1, 1);
    expect(gentle.spin).toBeGreaterThan(0);
    expect(Math.abs(gentle.yaw - EAST)).toBeLessThan(Math.abs(air.yaw - EAST) * 0.6);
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

  // Open-water handling (issue #1074): a flat, keelless hull steered by air rudders in the fan's blast. Before this
  // tuning she spun at 1.36 rad/s at full lock flat out (a 15 m circle, the skid capped at 8 degrees, no speed lost),
  // turned 0.33 rad/s with the fan idle, leaned into turns at 0.12 rad and coasted 73 m from flat out.
  describe('on open water', () => {
    const drive = (v: VehicleState, throttle: number, steer: number, seconds: number): VehicleState => {
      for (let i = 0; i < Math.round(seconds / TICK_DT); i++) stepBoat(v, { throttle, steer }, TICK_DT);
      return v;
    };
    const flatOut = () => drive(createBoat(1, 0, 0, 0, VehicleModel.Airboat), 1, 0, 12);

    it('reaches about 20 m/s flat out', () => {
      expect(flatOut().speed).toBeCloseTo(AIRBOAT.ahead, 0);
    });

    it('turns wide at full lock flat out, sliding outside her heading and bleeding speed', () => {
      const v = drive(flatOut(), 1, 1, 6);
      const slip = Math.atan2(Math.abs(v.lateral), v.speed);
      expect(v.spin).toBeGreaterThan(0.5);
      expect(v.spin).toBeLessThan(0.85);
      expect(slip).toBeGreaterThan(0.3);
      expect(slip).toBeLessThan(0.45);
      expect(Math.hypot(v.speed, v.lateral) / v.spin).toBeGreaterThan(20);
      expect(v.speed).toBeLessThan(0.85 * AIRBOAT.ahead);
      expect(v.speed).toBeGreaterThan(0.6 * AIRBOAT.ahead);
      // A RIB, with a keel, turns tighter for its speed and barely skids.
      const rib = drive(drive(createBoat(2, 0, 0, 0, VehicleModel.Rib), 1, 0, 12), 1, 1, 6);
      expect(Math.atan2(Math.abs(rib.lateral), rib.speed)).toBeLessThan(slip / 2);
    });

    it('steers by the fan: with it idle, full lock barely turns her at speed', () => {
      const idle = drive(flatOut(), 0, 1, 2);
      expect(idle.speed).toBeGreaterThan(8);
      expect(Math.abs(idle.spin)).toBeLessThan(0.08);
      const open = drive(drive(createBoat(2, 0, 0, 0, VehicleModel.Airboat), 1, 0, 2.5), 1, 1, 2);
      expect(open.speed).toBeLessThan(idle.speed + 4);
      expect(open.spin).toBeGreaterThan(8 * Math.abs(idle.spin));
    });

    it('keeps sliding a moment after the throttle is cut mid-turn, then settles straight', () => {
      const v = drive(flatOut(), 1, 1, 4);
      const skidding = Math.abs(v.lateral);
      drive(v, 0, 1, 0.4);
      expect(Math.abs(v.lateral)).toBeGreaterThan(skidding * 0.3);
      drive(v, 0, 1, 4);
      expect(Math.abs(v.lateral)).toBeLessThan(0.2);
    });

    it('stays flat or tips a little out of a turn, never into it', () => {
      const v = drive(flatOut(), 1, 1, 4);
      expect(v.roll * v.spin).toBeLessThan(0);
      expect(Math.abs(v.roll)).toBeLessThanOrEqual(AIRBOAT.maxHeel);
      expect(AIRBOAT.maxHeel).toBeLessThanOrEqual(0.06);
    });

    it('bleeds speed quickly off the throttle: a flat hull drops off the plane', () => {
      const v = flatOut();
      let metres = 0;
      let seconds = 0;
      while (v.speed > 1) {
        const [x, z] = [v.x, v.z];
        drive(v, 0, 0, TICK_DT);
        metres += Math.hypot(v.x - x, v.z - z);
        seconds += TICK_DT;
      }
      expect(metres).toBeGreaterThan(35);
      expect(metres).toBeLessThan(60);
      expect(seconds).toBeLessThan(6.5);
    });
  });

  it('runs slower through standing sawgrass than over open water, and coasts shorter', () => {
    const physics = new PhysicsWorld(CITY);
    const marsh = run(physics, createBoat(1, PRAIRIE.x, PRAIRIE.z, EAST, VehicleModel.Airboat), 1, 0, 6);
    expect(marsh.speed).toBeLessThan(0.85 * AIRBOAT.ahead);
    expect(marsh.speed).toBeGreaterThan(0.7 * AIRBOAT.ahead);
    const water = run(undefined, createBoat(2, 0, 0, EAST, VehicleModel.Airboat), 1, 0, 6);
    water.speed = marsh.speed;
    const coast = (world: PhysicsWorld | undefined, v: VehicleState) => {
      const x = v.x;
      while (v.speed > 1) run(world, v, 0, 0, TICK_DT);
      return v.x - x;
    };
    expect(coast(physics, marsh)).toBeLessThan(0.85 * coast(undefined, water));
  });
});
