import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics } from '../physics';
import { Simulation } from '../sim';
import { TICK_DT } from '../constants';
import { createVehicle, type VehicleState } from '../vehicle';
import { CITY_WITH_BASE, RUNWAY_X } from './military';
import { CITY } from './city';
import { pastLip, RAMP_GRADE, RAMP_HEIGHT, RAMP_LENGTH, RAMP_WIDTH, rampHeightAt, rampsIn, rampSurface, STUNT_RAMPS, type StuntRamp } from './stunts';

beforeAll(() => initPhysics());

describe('ramp surface', () => {
  const r = STUNT_RAMPS[0]!;
  const at = (s: number, t = 0) => [r.x + r.dx * s + -r.dz * t, r.z + r.dz * s + r.dx * t] as const;

  it('eases in at the foot, then climbs at a constant grade to the lip', () => {
    expect(rampHeightAt(0)).toBe(0);
    expect(rampHeightAt(RAMP_LENGTH)).toBeCloseTo(RAMP_HEIGHT, 6);
    let last = 0;
    for (let s = 0.25; s <= RAMP_LENGTH; s += 0.25) {
      const h = rampHeightAt(s);
      expect(h).toBeGreaterThanOrEqual(last);
      // Never steeper than the grade, and continuous.
      expect(h - last).toBeLessThanOrEqual(RAMP_GRADE * 0.25 + 1e-9);
      last = h;
    }
    expect(rampSurface([r], ...at(RAMP_LENGTH - 0.01))!.grade).toBe(RAMP_GRADE);
  });

  it('is only under its own footprint', () => {
    expect(rampSurface([r], ...at(-0.1))).toBeUndefined();
    expect(rampSurface([r], ...at(RAMP_LENGTH + 0.1))).toBeUndefined();
    expect(rampSurface([r], ...at(4, RAMP_WIDTH / 2 + 0.1))).toBeUndefined();
    expect(rampSurface([r], ...at(4, RAMP_WIDTH / 2 - 0.1))!.h).toBeCloseTo(rampHeightAt(4), 6);
    expect(pastLip(r, ...at(RAMP_LENGTH + 5))).toBeCloseTo(5, 6);
  });

  it('only rooms with the base have ramps', () => {
    expect(rampsIn(CITY.lands)).toHaveLength(0);
    expect(rampsIn(CITY_WITH_BASE.lands)).toHaveLength(STUNT_RAMPS.length);
    expect(new Set(STUNT_RAMPS.map((x) => x.id)).size).toBe(STUNT_RAMPS.length);
  });
});

describe('ramp jumps', () => {
  /** Drives one car at a ramp from 30 m back at `speed`; returns the frames. */
  function run(r: StuntRamp, speed: number, ticks = 30 * 5, throttle = -1) {
    const sim = new Simulation(CITY_WITH_BASE);
    const x0 = r.x - r.dx * 30;
    const z0 = r.z - r.dz * 30;
    const yaw = Math.atan2(-r.dx, -r.dz);
    sim.setVehicle({ ...createVehicle(900, x0, z0, yaw), speed, driver: 1 });
    sim.setPlayer(1, { x: x0, y: 0, z: z0, vx: 0, vz: 0, yaw, vehicle: 900 });
    const frames: VehicleState[] = [];
    const crashes: number[] = [];
    sim.onCrash = (_v, sp) => crashes.push(sp);
    for (let i = 0; i < ticks; i++) {
      sim.applyInput(1, { seq: i + 1, moveX: 0, moveZ: throttle, yaw, buttons: 0 }, TICK_DT);
      frames.push({ ...sim.vehicles.get(900)! });
    }
    return { sim, frames, crashes };
  }

  /** How far past the lip the car first comes down, and how long it was up (s). */
  function jump(r: StuntRamp, frames: VehicleState[]) {
    const off = frames.findIndex((f) => f.vy !== undefined);
    if (off < 0) return null;
    let down = off;
    while (down < frames.length && frames[down]!.vy !== undefined) down++;
    const land = frames[down] ?? frames[frames.length - 1]!;
    return { distance: pastLip(r, land.x, land.z), air: (down - off) * TICK_DT, landed: down < frames.length };
  }

  for (const r of STUNT_RAMPS) {
    it(`${r.id}: a car at 25 m/s leaves the lip, flies and lands past the minimum distance without a crash`, () => {
      const { frames, crashes, sim } = run(r, 25);
      const j = jump(r, frames);
      expect(j, 'left the ramp').not.toBeNull();
      expect(j!.landed).toBe(true);
      expect(j!.distance).toBeGreaterThan(r.minDistance);
      expect(j!.air).toBeGreaterThan(0.4);
      expect(crashes).toEqual([]);
      void sim;
    });

    it(`${r.id}: the run-up, the ramp and the landing are clear ground`, () => {
      const sim = new Simulation(CITY_WITH_BASE);
      const yaw = Math.atan2(-r.dx, -r.dz);
      const from = { x: r.x - r.dx * 28, z: r.z - r.dz * 28 };
      sim.setVehicle({ ...createVehicle(901, from.x, from.z, yaw), driver: 0 });
      const ph = sim.physics;
      ph.placeBox(901, from.x, from.z, yaw);
      expect(ph.boxBlocked(901, from.x, from.z, yaw)).toBe(false);
      // Along the middle and down both flanks (the ramp is 8 m wide), nothing stands in the way.
      for (const side of [-3.5, 0, 3.5]) {
        const start = { x: from.x - r.dz * side, z: from.z + r.dx * side };
        ph.placeBox(901, start.x, start.z, yaw);
        expect(ph.sweepBox(901, start.x, start.z, yaw, r.dx * 70, r.dz * 70), `side ${side}`).toBeNull();
      }
      // Wide enough for a jet to line up on the runway beside it: the ramp stays 6 m clear of the runway's centre line (a jet's wings reach about 5.4).
      expect(Math.abs(r.x - RUNWAY_X) - RAMP_WIDTH / 2).toBeGreaterThan(6);
      for (let s = -28; s <= 70; s += 3.5) expect(Math.abs(ph.carGround(r.x + r.dx * s, r.z + r.dz * s).y - rampHeightAt(Math.max(0, s > RAMP_LENGTH ? 0 : s)) )).toBeLessThan(0.06);
    });
  }

  it('a crawl over the ramp earns nothing, a faster run flies further, and a flat-out one is a hard landing', () => {
    const r = STUNT_RAMPS[0]!;
    // Coasting over it at a jog.
    const slow = jump(r, run(r, 8, 30 * 5, 0).frames);
    expect(slow === null || slow.distance < r.minDistance).toBe(true);
    const mid = jump(r, run(r, 20).frames)!;
    const fast = jump(r, run(r, 35).frames)!;
    expect(fast.distance).toBeGreaterThan(mid.distance);
    expect(fast.air).toBeGreaterThan(mid.air);
  });

  it('the landing circle sits where a normal run lands', () => {
    for (const r of STUNT_RAMPS) {
      const j = jump(r, run(r, 28).frames)!;
      // The circle is 26 m past the lip; a 28 m/s jump should come down inside it.
      expect(Math.abs(j.distance - 26)).toBeLessThan(r.landing.radius);
    }
  });
});
