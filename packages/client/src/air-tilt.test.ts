import { beforeAll, describe, expect, it } from 'vitest';
import { bridgesOf, BRIDGE_RISE, CITY, createVehicle, initPhysics, LeafPhase, roadTilt, Simulation, TICK_DT } from '@game/shared';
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
  const lerpAngle = (a: number, b: number, t: number) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;
  let prev = { ...sim.vehicles.get(900)! };
  for (let i = 0; i < 30 * 3; i++) {
    sim.setBridgeTick(1001 + i);
    sim.applyInput(1, { seq: i + 1, moveX: 0, moveZ: 0, yaw: 0, buttons: 0 }, TICK_DT);
    const v = sim.vehicles.get(900)!;
    for (const t of [0.5, 1]) {
      // As the client blends it (interpolation.ts): stepping across a take-off or a landing.
      const across = (prev.vy !== undefined) !== (v.vy !== undefined);
      const bodyPitch = across ? (t < 0.5 ? prev.pitch : v.pitch) : lerpAngle(prev.pitch, v.pitch, t);
      const flyingVy = across && t < 0.5 ? prev.vy : v.vy;
      const pose = { id: 900, x: prev.x + (v.x - prev.x) * t, y: prev.y + (v.y - prev.y) * t, z: prev.z + (v.z - prev.z) * t, yaw: 0, pitch: bodyPitch, roll: v.roll, speed: v.speed, wrecked: false, ...(flyingVy !== undefined ? { vy: flyingVy } : {}) } as Parameters<AirTilt['update']>[0][number];
      air.update([pose], TICK_DT / 2);
      // What's drawn: the road's tilt from here, then the body's own pitch over it (positive nose down), as nose-up.
      frames.push({ pitch: pose.tilt!.pitch - bodyPitch, road: ground(pose.x, pose.z, 0).pitch, flying: flyingVy !== undefined, z: pose.z });
    }
    prev = { ...v };
  }
  sim.dispose();
  return frames;
}

describe('car body tilt in the air', () => {
  // Regression: drawn from the road under it, a car off a raised leaf pointed nose down over the far leaf while still
  // climbing, then popped back up over the crest. Now the simulation flies it as a rigid body and the body is drawn
  // with its own attitude in the air, handing back to the road's tilt on landing without a jolt.
  it('leaves a raised leaf nose up, noses down smoothly through the flight and lands without a jump in its attitude', () => {
    for (const speed of [15, 22, 40, 55]) {
      const frames = jump(speed);
      const flight = frames.filter((f) => f.flying);
      expect(flight.length).toBeGreaterThan(10);
      // Off the leaf nose up, then only nosing down while it flies free (until it touches down).
      expect(flight[0]!.pitch).toBeGreaterThan(0.1);
      const turn = flight.findIndex((f, i) => i > 0 && f.pitch > flight[i - 1]!.pitch + 1e-4);
      const free = flight.slice(0, turn < 0 ? flight.length : turn);
      expect(free.length).toBeGreaterThan(8);
      // It never noses over much past the road below it (it comes down on its wheels, not its nose).
      for (const f of free) expect(f.pitch).toBeGreaterThan(Math.min(0, f.road) - 0.26);
      // No frame-to-frame jump anywhere: off the leaf, in the air, landing and handing back to the road.
      for (let i = 1; i < frames.length; i++) expect(Math.abs(frames[i]!.pitch - frames[i - 1]!.pitch)).toBeLessThan((5 * Math.PI) / 180);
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
