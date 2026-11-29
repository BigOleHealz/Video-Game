import { describe, expect, it } from 'vitest';
import { FixedLoop, type Clock } from './loop';

/** A manual clock: timers fire only when the test advances time. */
function fakeClock() {
  let now = 0;
  let timer: { at: number; fn: () => void } | null = null;
  const clock: Clock = {
    now: () => now,
    setTimeout: (fn, ms) => (timer = { at: now + ms, fn }),
    clearTimeout: () => { timer = null; },
  };
  return {
    clock,
    /** Advance to `to`, firing the timer whenever it is due. `stall` simulates a blocked event loop. */
    advance(to: number, stall = false) {
      if (stall) { now = to; }
      while (timer && timer.at <= to) {
        const t = timer;
        timer = null;
        now = Math.max(now, t.at);
        t.fn();
      }
      now = to;
    },
  };
}

describe('FixedLoop', () => {
  it('ticks at a fixed rate', () => {
    const c = fakeClock();
    let ticks = 0;
    const loop = new FixedLoop(10, () => ticks++, () => {}, c.clock);
    loop.start();
    c.advance(1000);
    expect(ticks).toBe(100);
  });

  it('publishes once per callback, not once per catch-up tick (regression for old #469)', () => {
    const c = fakeClock();
    let ticks = 0;
    const published: number[] = [];
    const loop = new FixedLoop(10, () => ticks++, (ran) => published.push(ran), c.clock, 4);
    loop.start();
    c.advance(10);
    expect(published).toEqual([1]);
    // The event loop is blocked for 50 ms: the next callback runs 4 ticks but publishes once.
    c.advance(60, true);
    expect(published.slice(1, 2)).toEqual([4]);
    c.advance(200);
    expect(ticks).toBe(20);
  });

  it('forgives a long stall instead of fast-forwarding the world', () => {
    const c = fakeClock();
    let ticks = 0;
    const loop = new FixedLoop(10, () => ticks++, () => {}, c.clock, 4, 30);
    loop.start();
    c.advance(5000, true);
    c.advance(6000);
    expect(loop.stats.droppedTicks).toBeGreaterThan(0);
    expect(ticks).toBeLessThan(600);
  });

  it('stops', () => {
    const c = fakeClock();
    let ticks = 0;
    const loop = new FixedLoop(10, () => ticks++, () => {}, c.clock);
    loop.start();
    c.advance(50);
    loop.stop();
    c.advance(500);
    expect(ticks).toBe(5);
    expect(loop.running).toBe(false);
  });
});
