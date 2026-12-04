import { beforeAll, describe, expect, it } from 'vitest';
import { TICK_DT, TICK_HZ } from './constants';
import { GEAR_DESK } from './gear';
import type { InputCommand } from './input';
import { Buttons } from './movement';
import { initPhysics } from './physics';
import { SCOOTER_BATTERY, SCOOTER_SPEED, SCOOTER_SURFACE_SPEED, batteryOf, chargeScooter, scooterThrust } from './scooter';
import { insideWreck, sectionToWorld, TANK_TOP, MAIN_DECK, WRECK_SECTIONS } from './shipwreck';
import { Simulation } from './sim';
import { FIN_BOOST, SWIM_REST_Y, SWIM_SPEED, startSwimming } from './swim';
import { WATER_LEVEL } from './water';
import { CITY_WITH_BASE } from './world/military';

beforeAll(() => initPhysics());

/** A diver at (x, y, z) in open water, with the scuba set and (by default) the scooter out. */
function diver(x: number, z: number, y = SWIM_REST_Y, scooter = true) {
  const sim = new Simulation(CITY_WITH_BASE);
  sim.setPlayer(1, { x, y: WATER_LEVEL, z, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
  const p = sim.players.get(1)!;
  startSwimming(p, x, z);
  p.scuba = true;
  if (scooter) p.scooter = true;
  p.y = y;
  sim.physics.placeCharacter(1, x, y, z);
  let seq = 0;
  const run = (input: Omit<InputCommand, 'seq'>, ticks: number, each?: () => void) => {
    for (let i = 0; i < ticks; i++) {
      sim.applyInput(1, { seq: ++seq, ...input }, TICK_DT);
      each?.();
    }
    return sim.players.get(1)!;
  };
  return { sim, run, p };
}

/** Full forward, facing north (yaw 0), level. */
const forward = (buttons = 0, pitch = 0): Omit<InputCommand, 'seq'> => ({ moveX: 0, moveZ: -1, yaw: 0, pitch, buttons });

// Open water east of the shipwreck, about 45 m deep, nothing in the way for a long run north.
const OPEN = { x: 150, z: -640 };

describe('the diver scooter', () => {
  it('pulls a diver along under water at its speed, about twice a finned kick', () => {
    const scoot = diver(OPEN.x, OPEN.z, SWIM_REST_Y - 6);
    scoot.run(forward(), 3 * TICK_HZ);
    const z0 = scoot.p.z;
    const p = scoot.run(forward(), TICK_HZ);
    expect(z0 - p.z).toBeGreaterThan(SCOOTER_SPEED * 0.95);
    expect(z0 - p.z).toBeLessThan(SCOOTER_SPEED * 1.02);
    expect(p.motor).toBe(true);
    // Most of the speed is there after 1.5 s.
    const fresh = diver(OPEN.x, OPEN.z, SWIM_REST_Y - 6);
    fresh.run(forward(), 1.5 * TICK_HZ);
    expect(Math.hypot(fresh.p.vx, fresh.p.vz)).toBeGreaterThan(SCOOTER_SPEED * 0.9);
    const kick = diver(OPEN.x, OPEN.z, SWIM_REST_Y - 6, false);
    kick.run(forward(), 3 * TICK_HZ);
    expect(Math.hypot(kick.p.vx, kick.p.vz)).toBeLessThan(SWIM_SPEED * FIN_BOOST * 1.01);
    for (const w of [scoot, fresh, kick]) w.sim.dispose();
  });

  it('goes slower across the surface, and under water dives along the view when looking down', () => {
    const top = diver(OPEN.x, OPEN.z);
    const p = top.run(forward(), 3 * TICK_HZ);
    expect(Math.hypot(p.vx, p.vz)).toBeCloseTo(SCOOTER_SURFACE_SPEED, 0);
    expect(p.y).toBeCloseTo(SWIM_REST_Y, 3);
    top.sim.dispose();
    // Under water, looking 30 degrees down, it pulls down at about half its speed.
    const under = diver(OPEN.x, OPEN.z, SWIM_REST_Y - 2);
    const y0 = under.p.y;
    const q = under.run(forward(0, -0.52), TICK_HZ * 2);
    expect(y0 - q.y).toBeGreaterThan(5);
    under.sim.dispose();
  });

  it('runs only pushed forward, and its battery drains a tick per tick of motor', () => {
    const w = diver(OPEN.x, OPEN.z, SWIM_REST_Y - 6);
    w.run({ moveX: 1, moveZ: 0, yaw: 0, buttons: 0 }, 30);
    expect(w.p.motor).toBeUndefined();
    expect(w.p.battery).toBeUndefined();
    w.run(forward(), 30);
    expect(batteryOf(w.p)).toBe(SCOOTER_BATTERY - 30);
    // Back to idle: it stops turning and the battery holds (no charging in the water away from the desk).
    w.run({ moveX: 0, moveZ: 0, yaw: 0, buttons: 0 }, 30);
    expect(w.p.motor).toBeUndefined();
    expect(batteryOf(w.p)).toBe(SCOOTER_BATTERY - 30);
    w.sim.dispose();
  });

  it('stops pulling when the battery is flat, and the diver swims on', () => {
    const w = diver(OPEN.x, OPEN.z, SWIM_REST_Y - 6);
    w.p.battery = 3;
    w.run(forward(), 3);
    expect(w.p.battery).toBe(0);
    const p = w.run(forward(), 3 * TICK_HZ);
    expect(p.motor).toBeUndefined();
    expect(Math.hypot(p.vx, p.vz)).toBeLessThan(SWIM_SPEED * FIN_BOOST * 1.01);
    expect(Math.hypot(p.vx, p.vz)).toBeGreaterThan(SWIM_SPEED * 0.9);
    w.sim.dispose();
  });

  it('does nothing for an out-of-breath diver being carried up, or with the scooter stowed', () => {
    expect(scooterThrust({ scooter: true, surfacing: true }, 1)).toBe(0);
    expect(scooterThrust({}, 1)).toBe(0);
    expect(scooterThrust({ scooter: true }, 0.2)).toBe(0);
    expect(scooterThrust({ scooter: true }, 1)).toBe(1);
    expect(scooterThrust({ scooter: true, battery: 0 }, 1)).toBe(0);
  });

  it('charges fast at the dive desk and slowly anywhere else on land', () => {
    const atDesk = { x: GEAR_DESK.x, y: 0, z: GEAR_DESK.z, vx: 0, vz: 0, yaw: 0, battery: 0 };
    for (let i = 0; i < 8 * TICK_HZ; i++) chargeScooter(atDesk, true);
    expect(atDesk.battery).toBeUndefined();
    const away = { x: 0, y: 0, z: 0, vx: 0, vz: 0, yaw: 0, battery: 0 };
    for (let i = 0; i < 8 * TICK_HZ; i++) chargeScooter(away, true);
    expect(away.battery).toBe(8 * TICK_HZ);
    // In the water away from the desk: none.
    const swimming = { x: 0, y: 0, z: 0, vx: 0, vz: 0, yaw: 0, battery: 10 };
    chargeScooter(swimming, false);
    expect(swimming.battery).toBe(10);
  });

  it('charges a walker stood at the desk through the simulation', () => {
    const sim = new Simulation(CITY_WITH_BASE);
    sim.setPlayer(1, { x: GEAR_DESK.x - 1, y: 0, z: GEAR_DESK.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, battery: 100 });
    for (let i = 0; i < 9 * TICK_HZ; i++) sim.applyInput(1, { seq: i + 1, moveX: 0, moveZ: 0, yaw: 0, buttons: 0 }, TICK_DT);
    expect(sim.players.get(1)!.battery).toBeUndefined();
    sim.dispose();
  });
});

describe('the diver scooter at the shipwreck', () => {
  const [bow, stern] = WRECK_SECTIONS as [(typeof WRECK_SECTIONS)[number], (typeof WRECK_SECTIONS)[number]];

  /** Drives full speed toward `target` (forward only, turning the view at it, rising or diving to its height); the body never in the steel. */
  function ram(start: { x: number; y: number; z: number }, target: { x: number; y: number; z: number }, ticks: number) {
    const w = diver(start.x, start.z, start.y);
    let fastest = 0;
    for (let i = 0; i < ticks; i++) {
      const q = w.p;
      const yaw = Math.atan2(-(target.x - q.x), -(target.z - q.z));
      const buttons = q.y < target.y - 0.1 ? Buttons.Rise : q.y > target.y + 0.1 ? Buttons.Dive : 0;
      w.run({ moveX: 0, moveZ: -1, yaw, pitch: 0, buttons }, 1);
      fastest = Math.max(fastest, Math.hypot(q.vx, q.vz));
      for (const h of [0.1, 0.9, 1.7]) {
        for (const [dx, dz] of [[0, 0], [0.2, 0], [-0.2, 0], [0, 0.2], [0, -0.2]] as const) {
          expect(insideWreck(q.x + dx, q.y + h, q.z + dz), `body in the wreck at ${q.x.toFixed(2)},${(q.y + h).toFixed(2)},${q.z.toFixed(2)}`).toBe(false);
        }
      }
    }
    return { w, fastest };
  }

  it('is stopped by the hull plating at full speed, from either side and both sections', () => {
    for (const s of [bow, stern]) {
      for (const side of [-1, 1]) {
        const mid = (s.from + s.to) / 2;
        const start = sectionToWorld(s, mid, side * 30, TANK_TOP + 1);
        const { w, fastest } = ram(start, sectionToWorld(s, mid, -side * 30, TANK_TOP + 1), 8 * TICK_HZ);
        expect(fastest).toBeGreaterThan(SCOOTER_SPEED * 0.9);
        const centre = sectionToWorld(s, mid, 0, 0);
        expect(Math.hypot(w.p.x - centre.x, w.p.z - centre.z)).toBeGreaterThan(4.5);
        w.sim.dispose();
      }
    }
  });

  it('flies along the main deck and through the open hold at speed without passing into the steel', () => {
    const start = sectionToWorld(bow, -10, 0, TANK_TOP + 0.3);
    const { w } = ram(start, sectionToWorld(bow, 9, 0, TANK_TOP + 0.3), 6 * TICK_HZ);
    w.sim.dispose();
    const over = sectionToWorld(bow, -14, 0, MAIN_DECK + 1.2);
    ram(over, sectionToWorld(bow, 20, 0, MAIN_DECK + 1.2), 6 * TICK_HZ).w.sim.dispose();
  });
});
