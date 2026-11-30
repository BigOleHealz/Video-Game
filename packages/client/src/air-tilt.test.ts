import { beforeAll, describe, expect, it } from 'vitest';
import { bridgesOf, BRIDGE_RISE, CITY, createVehicle, initPhysics, LEAF_OPEN, LeafPhase, roadTilt, Simulation, TICK_DT } from '@game/shared';
import { AirTilt } from './air-tilt';

beforeAll(async () => {
  await initPhysics();
});

const decks = bridgesOf(CITY.lands);
const causeway = decks.find((b) => b.name === 'Causeway')!;

/** A car driven off the raised south leaf at `speed`, drawn at 60 fps (heights blended between the 30 Hz ticks). */
function jump(speed: number) {
  const sim = new Simulation(CITY);
  sim.bridgeStates[0] = { phase: LeafPhase.Open, since: 0 };
  sim.setBridgeTick(1000);
  const z0 = causeway.openSouth + 4;
  sim.setVehicle({ ...createVehicle(900, 3, z0, 0), y: BRIDGE_RISE, speed, driver: 1 });
  sim.setPlayer(1, { x: 3, y: 0, z: z0, vx: 0, vz: 0, yaw: 0, vehicle: 900 });
  const ground = (x: number, z: number, yaw: number) => roadTilt(decks, x, z, yaw, sim.physics.bridgeAngles);
  const air = new AirTilt(ground);
  const frames: { pitch: number; road: number; flying: boolean; z: number }[] = [];
  let prev = { ...sim.vehicles.get(900)! };
  for (let i = 0; i < 30 * 3; i++) {
    sim.setBridgeTick(1001 + i);
    sim.applyInput(1, { seq: i + 1, moveX: 0, moveZ: 0, yaw: 0, buttons: 0 }, TICK_DT);
    const v = sim.vehicles.get(900)!;
    for (const t of [0.5, 1]) {
      const pose = { id: 900, x: prev.x + (v.x - prev.x) * t, y: prev.y + (v.y - prev.y) * t, z: prev.z + (v.z - prev.z) * t, yaw: 0, speed: v.speed, wrecked: false, ...(v.vy !== undefined ? { vy: v.vy } : {}) } as Parameters<AirTilt['update']>[0][number];
      air.update([pose], TICK_DT / 2);
      frames.push({ pitch: pose.tilt!.pitch, road: ground(pose.x, pose.z, 0).pitch, flying: v.vy !== undefined, z: pose.z });
    }
    prev = { ...v };
  }
  sim.dispose();
  return frames;
}

describe('car body tilt in the air', () => {
  // Regression: drawn from the road under it, a car off a raised leaf pointed nose down over the far leaf while still
  // climbing, then popped back up over the crest.
  it('leaves a raised leaf at its angle and turns smoothly nose down through the flight, with no dip and recovery', () => {
    for (const speed of [15, 22, 40, 55]) {
      const frames = jump(speed);
      const flight = frames.filter((f) => f.flying);
      expect(flight.length).toBeGreaterThan(10);
      // It may carry on lifting for a moment off the leaf, then only noses down: no dip and recovery, and it turns
      // no faster than a few degrees a frame.
      const peak = flight.reduce((best, f, i) => (f.pitch > flight[best]!.pitch ? i : best), 0);
      // Off the leaf nose up, about as steep as it (fast, the suspension is still bringing the body round at the lip).
      expect(peak).toBeLessThan(20);
      expect(flight[peak]!.pitch).toBeGreaterThan(LEAF_OPEN * 0.65);
      for (let i = 1; i < flight.length; i++) {
        if (i > peak) expect(flight[i]!.pitch).toBeLessThanOrEqual(flight[i - 1]!.pitch + 1e-3);
        expect(Math.abs(flight[i]!.pitch - flight[i - 1]!.pitch)).toBeLessThan((3 * Math.PI) / 180);
      }
      // Over the far leaf (the road under it pitched 20 degrees nose down), the body is nowhere near that.
      const overFarLeaf = flight.filter((f) => f.road < -LEAF_OPEN * 0.9);
      for (const f of overFarLeaf) expect(f.pitch).toBeGreaterThan(-LEAF_OPEN * 0.5);
      // Down again, it settles onto the road within half a second.
      const landed = frames.findIndex((f, i) => i > 0 && !f.flying && frames[i - 1]!.flying);
      const settled = frames[Math.min(frames.length - 1, landed + 30)]!;
      expect(Math.abs(settled.pitch - settled.road)).toBeLessThan(0.04);
    }
  });

  it('on the road it follows the grade: up a closed ramp at speed, the body climbs with it', () => {
    const air = new AirTilt(() => ({ pitch: 0.08, roll: 0 }));
    let pitch = 0;
    for (let f = 0; f < 30; f++) {
      const pose = { id: 1, x: 0, y: 0, z: -f, yaw: 0, speed: 20, wrecked: false };
      air.update([pose], 1 / 60);
      pitch = (pose as { tilt?: { pitch: number } }).tilt!.pitch;
    }
    expect(pitch).toBeCloseTo(0.08, 3);
  });
});
