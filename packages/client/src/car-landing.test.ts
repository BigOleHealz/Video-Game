import { describe, expect, it } from 'vitest';
import { LandingWatch } from './car-landing';

/** A drawbridge jump's vertical speed, tick by tick, from the server (40 m/s off the raised leaf, 2G in the tumble). */
const flight = (fall: number): (number | undefined)[] => {
  const ticks: (number | undefined)[] = [undefined, undefined];
  for (let vy = 6.3; vy > -fall; vy -= 0.654) ticks.push(vy);
  // Touchdown: the springs take it over two ticks, then it's back on its tyres.
  ticks.push(-fall * 0.5, -0.8, undefined, undefined);
  return ticks;
};

describe('a car landing (fx thud, dust and sparks)', () => {
  it('lands once, at touchdown, never in the air: frames come faster than ticks and replays repeat a tick', () => {
    const watch = new LandingWatch(5);
    const hits: { frame: number; impact: number }[] = [];
    const ticks = flight(15.9);
    let frame = 0;
    for (const vy of ticks) {
      // Two or three frames a tick (60 to 144 Hz), each reading the same tick's state.
      for (let f = 0; f < 2 + (frame % 2); f++, frame++) {
        const impact = watch.update(1, vy, 1 / 60);
        if (impact !== null) hits.push({ frame, impact });
      }
    }
    expect(hits).toHaveLength(1);
    expect(hits[0]!.impact).toBeGreaterThan(15);
    // On the frame of the first tick the fall stops, not before.
    const touchdown = ticks.indexOf(-15.9 * 0.5);
    expect(hits[0]!.frame).toBeGreaterThanOrEqual(touchdown * 2);
  });

  // Regression: the landing was read off the drawn height differenced frame to frame. Over the open drawbridge the
  // predicted car's height moves at the tick, frames don't, and reconciles nudge it, so the "fall speed" jumped about
  // and the car threw sparks and a crash sound over and over in mid-air on its way down. The simulated fall only ever
  // speeds up in the air, so nothing fires until the wheels touch.
  it('stays quiet all the way down a long fall', () => {
    const watch = new LandingWatch(5);
    for (let vy = 0; vy > -30; vy -= 0.654) {
      expect(watch.update(1, vy, 1 / 60)).toBeNull();
      expect(watch.update(1, vy, 1 / 60)).toBeNull();
    }
  });

  it('counts a soft hop as nothing, a bounce after a hard landing as its own landing, and forgets a car', () => {
    const watch = new LandingWatch(5);
    for (const vy of [undefined, 2, 0, -2, -3.5, undefined]) expect(watch.update(1, vy, 1 / 60)).toBeNull();
    const seen: number[] = [];
    // A tenth of a second a reading: the bounce falls again long after the landing's quiet time.
    for (const vy of [-4, -8, -12, -4, 3, 1, -1, -3, -6, -7, -2, undefined]) {
      const impact = watch.update(1, vy, 0.1);
      if (impact !== null) seen.push(impact);
    }
    expect(seen).toEqual([12, 7]);
    watch.forget(1);
    expect(watch.update(1, 4, 1 / 60)).toBeNull();
  });

  it('takes a reconcile that re-says the last tick of the fall just after touchdown as the same landing', () => {
    const watch = new LandingWatch(5);
    const seen: number[] = [];
    for (const vy of [-2, -9, -15.5, undefined, -13.5, undefined, undefined]) {
      const impact = watch.update(1, vy, 1 / 60);
      if (impact !== null) seen.push(impact);
    }
    expect(seen).toEqual([15.5]);
  });
});
