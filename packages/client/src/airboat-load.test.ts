import { describe, expect, it } from 'vitest';
import { AIRBOAT, createBoat, stepBoat, TICK_DT, VehicleModel } from '@game/shared';
import { AirboatSpool, airboatLoadFromMotion } from './airboat-load';
import { airboatEngine } from './audio/vehicle-sound';
import { fanTarget, FAN_IDLE } from './airboat-parts';

const DT = 1 / 60;
const run = (spool: AirboatSpool, seconds: number, speed: (t: number) => number, spin: number, manned: boolean, throttle: number | undefined): number => {
  for (let i = 0; i < Math.round(seconds / DT); i++) spool.step(speed(i * DT), spin, manned, throttle, DT);
  return spool.load;
};

describe('airboat engine load (#1074): the roar and the fan follow the throttle, not the speed', () => {
  it('full throttle at a standstill (a pivot on the spot) is a high load within half a second', () => {
    const spool = new AirboatSpool();
    expect(run(spool, 0.5, () => 0, 0.8, true, 1)).toBeGreaterThan(0.95);
    const e = airboatEngine(spool.load, 0, true);
    // Near full roar standing still: well over idle, the speed's touch is all that's missing.
    expect(e.level).toBeGreaterThan(0.9);
    expect(e.rate).toBeGreaterThan(1.25);
    expect(fanTarget(spool.load, true)).toBeGreaterThan(0.95);
  });

  it('a throttle cut at speed drops to idle within 0.6 s while she coasts on', () => {
    const spool = new AirboatSpool();
    run(spool, 2, () => 20, 0, true, 1);
    expect(spool.load).toBeGreaterThan(0.99);
    const load = run(spool, 0.6, (t) => 20 - 4 * t, 0, true, 0);
    expect(load).toBeLessThan(0.05);
    const e = airboatEngine(load, 17.6 / 20, true);
    const idle = airboatEngine(0, 0, true);
    expect(e.level - idle.level).toBeLessThan(0.07);
    expect(fanTarget(load, true)).toBeLessThan(FAN_IDLE + 0.05);
  });

  it('idles manned with the throttle shut, and is off unmanned', () => {
    const spool = new AirboatSpool();
    expect(run(spool, 1, () => 0, 0, true, 0)).toBe(0);
    expect(fanTarget(0, true)).toBe(FAN_IDLE);
    expect(airboatEngine(0, 0, true).level).toBeGreaterThan(0.5);
    run(spool, 1, () => 0, 0, true, 1);
    expect(run(spool, 1, () => 5, 0, false, undefined)).toBeLessThan(0.01);
    expect(airboatEngine(1, 0.5, false).level).toBe(0);
  });

  it('reads a remote boat throttle off her motion: pulling away, holding pace, coasting, pivoting', () => {
    // Pulling away at full thrust: full load whatever the speed so far.
    expect(airboatLoadFromMotion(AIRBOAT.thrust, 2, 0)).toBeGreaterThan(0.95);
    // Holding 10 m/s of her 20 takes half throttle.
    expect(airboatLoadFromMotion(0, 10, 0)).toBeCloseTo(0.5, 2);
    // Slowing on the water's drag: off the throttle.
    expect(airboatLoadFromMotion(-(AIRBOAT.drag + AIRBOAT.dragSpeed * 15), 15, 0)).toBe(0);
    // Turning on the spot: only the fan's wash does that.
    expect(airboatLoadFromMotion(0, 0, 0.8)).toBeGreaterThan(0.95);
    expect(airboatLoadFromMotion(0, 0, 0)).toBe(0);
    // A hard turn at 15 m/s, her scrub holding the speed down: still the fan flat out (not her 75 % pace).
    expect(airboatLoadFromMotion(-0.5, 15.5, 0.69)).toBeGreaterThan(0.95);
    // Slowing into a hard turn flat out (the scrub), the turn holding: full.
    expect(airboatLoadFromMotion(-4, 17, 0.6, 0)).toBeGreaterThan(0.95);
    // Coasting through a turn off the throttle: slowing and the turn easing, so off, though she's still turning.
    expect(airboatLoadFromMotion(-3.5, 14.6, 0.5, 1)).toBe(0);
  });

  it('estimates from the snapshots alone (no throttle sent) a drive the simulation ran: launch, cruise, cut', () => {
    const boat = createBoat(1, 0, 0, 0, VehicleModel.Airboat);
    const spool = new AirboatSpool();
    const at = (seconds: number, throttle: number, steer = 0): number => {
      for (let i = 0; i < Math.round(seconds / TICK_DT); i++) {
        stepBoat(boat, { throttle, steer }, TICK_DT);
        spool.step(boat.speed, boat.spin, true, undefined, TICK_DT);
      }
      return spool.load;
    };
    // Pivot: full throttle, full helm, she barely moves but the spool reads the fan's wash turning her.
    expect(at(1.5, 1, 1)).toBeGreaterThan(0.7);
    // Launch then cruise flat out: full load.
    expect(at(1, 1)).toBeGreaterThan(0.9);
    expect(at(6, 1)).toBeGreaterThan(0.8);
    // A flat-out turn: the estimate stays full while her scrub holds the speed down.
    expect(at(2, 1, 1)).toBeGreaterThan(0.9);
    expect(at(1, 1)).toBeGreaterThan(0.9);
    // Throttle cut in a hard turn: down within about 0.6 s, though she's still turning.
    at(2, 1, 1);
    expect(at(0.7, 0, 1)).toBeLessThan(0.2);
    at(3, 1);
    // Throttle cut at speed: down to idle within about 0.6 s (the speed's smoothed fall has to show first).
    expect(boat.speed).toBeGreaterThan(15);
    expect(at(0.7, 0)).toBeLessThan(0.15);
    expect(boat.speed).toBeGreaterThan(12);
  });
});
