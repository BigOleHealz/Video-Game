import { beforeAll, describe, expect, it } from 'vitest';
import { CITY, CITY_WITH_BASE, createVehicle, initPhysics, MessageType, Simulation, STUNT_ALL_BONUS, STUNT_RAMPS, StuntResult, TICK_DT, type StuntEventMessage } from '@game/shared';
import { Stunts } from './stunts';

beforeAll(() => initPhysics());

/** A sim, a stunt watcher and a wallet that records what it pays. */
function setup(layout = CITY_WITH_BASE) {
  const sim = new Simulation(layout);
  const paid: { id: number; amount: number; reason: string }[] = [];
  const stunts = new Stunts(sim, { give: (id, amount, reason) => void paid.push({ id, amount, reason }) });
  const events: StuntEventMessage[] = [];
  let tick = 0;
  /** Drives player 1 at ramp `index` from 30 m back at `speed`, for `seconds`. */
  function drive(index: number, speed: number, seconds = 3, damage?: (v: { health?: number }) => void) {
    const r = STUNT_RAMPS[index]!;
    const x0 = r.x - r.dx * 30;
    const z0 = r.z - r.dz * 30;
    const yaw = Math.atan2(-r.dx, -r.dz);
    sim.setVehicle({ ...createVehicle(900 + index, x0, z0, yaw), speed, driver: 1 });
    sim.setPlayer(1, { x: x0, y: 0, z: z0, vx: 0, vz: 0, yaw, vehicle: 900 + index });
    for (let i = 0; i < seconds / TICK_DT; i++) {
      tick++;
      sim.applyInput(1, { seq: tick, moveX: 0, moveZ: -1, yaw, buttons: 0 }, TICK_DT);
      damage?.(sim.vehicles.get(900 + index)!);
      stunts.step(tick);
      stunts.flush((_id, m) => events.push(m));
    }
  }
  return { sim, stunts, paid, events, drive };
}

describe('stunt jumps', () => {
  it('pays a clean jump once in full, and a repeat a quarter', () => {
    const { stunts, paid, events, drive } = setup();
    drive(0, 28);
    expect(events).toHaveLength(1);
    const first = events[0]!;
    expect(first).toMatchObject({ type: MessageType.StuntEvent, ramp: 0, result: StuntResult.Clean, first: true, tally: 1, total: STUNT_RAMPS.length });
    expect(first.distance).toBeGreaterThan(STUNT_RAMPS[0]!.minDistance);
    expect(first.cash).toBeGreaterThanOrEqual(100);
    expect(paid).toEqual([{ id: 1, amount: first.cash, reason: expect.stringContaining('stunt jump') }]);
    drive(0, 28);
    expect(events).toHaveLength(2);
    expect(events[1]).toMatchObject({ result: StuntResult.Clean, first: false, tally: 1 });
    expect(events[1]!.cash).toBeLessThan(first.cash / 2);
    expect(stunts.tallyOf(1)).toBe(1);
  });

  it('counts a different ramp towards the tally and pays the bonus for the last one', () => {
    const { paid, events, drive } = setup();
    for (let i = 0; i < STUNT_RAMPS.length; i++) drive(i, 28);
    const clean = events.filter((e) => e.result === StuntResult.Clean);
    expect(clean.map((e) => e.tally)).toEqual(STUNT_RAMPS.map((_, i) => i + 1));
    expect(clean[clean.length - 1]!.cash).toBeGreaterThanOrEqual(STUNT_ALL_BONUS);
    expect(paid.reduce((n, p) => n + p.amount, 0)).toBe(clean.reduce((n, e) => n + e.cash, 0));
  });

  it('pays nothing for a jump that ends in a crash, says so once, and does not judge the same flight again', () => {
    const { paid, events, drive } = setup();
    // The car is wrecked the moment it is in the air.
    drive(0, 28, 3, (v) => {
      if ((v as { vy?: number }).vy !== undefined) (v as { wrecked?: boolean }).wrecked = true;
    });
    expect(events.map((e) => e.result)).toEqual([StuntResult.Crashed]);
    expect(paid).toEqual([]);
  });

  it('calls a landing on the roof a crash, not a jump', () => {
    const { paid, events, drive } = setup();
    let flew = false;
    drive(0, 28, 3, (v) => {
      const car = v as { vy?: number; roll: number };
      if (car.vy !== undefined) flew = true;
      // Flipped over as it comes down.
      else if (flew) car.roll = 3;
    });
    expect(events.map((e) => e.result)).toEqual([StuntResult.Crashed]);
    expect(paid).toEqual([]);
  });

  it('pays nothing for a crawl over the ramp', () => {
    const { paid, events, drive } = setup();
    drive(0, 3, 4);
    expect(paid).toEqual([]);
    expect(events.every((e) => e.result !== StuntResult.Clean)).toBe(true);
  });

  it('forgets a player who leaves', () => {
    const { stunts, drive } = setup();
    drive(0, 28);
    expect(stunts.tallyOf(1)).toBe(1);
    stunts.remove(1);
    expect(stunts.tallyOf(1)).toBe(0);
  });

  it('does nothing in a room without the base', () => {
    const { sim, stunts, paid, events } = setup(CITY);
    sim.setVehicle({ ...createVehicle(900, 0, 20, 0), speed: 20, driver: 1 });
    sim.setPlayer(1, { x: 0, y: 0, z: 20, vx: 0, vz: 0, yaw: 0, vehicle: 900 });
    for (let i = 1; i < 90; i++) {
      sim.applyInput(1, { seq: i, moveX: 0, moveZ: -1, yaw: 0, buttons: 0 }, TICK_DT);
      stunts.step(i);
    }
    stunts.flush((_id, m) => events.push(m));
    expect(events).toEqual([]);
    expect(paid).toEqual([]);
  });
});
