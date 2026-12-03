import { describe, expect, it } from 'vitest';
import { ROBOT_SHOT_GAPS, ROBOT_SHOT_PERIOD, TICK_HZ } from '@game/shared';
import { BURST_LEAD, robotSlot } from './robot-cadence';

describe('robot dog gun cadence', () => {
  it('cycles at a light machine gun rate, 700 to 800 rounds a minute', () => {
    const rpm = 60 / ROBOT_SHOT_PERIOD;
    expect(rpm).toBeGreaterThanOrEqual(700);
    expect(rpm).toBeLessThanOrEqual(800);
    expect(ROBOT_SHOT_GAPS.reduce((a, b) => a + b, 0) / ROBOT_SHOT_GAPS.length).toBeCloseTo(TICK_HZ / (rpm / 60), 5);
  });

  it('lays lumpy snapshot arrivals on one even beat', () => {
    // Fifteen snapshots a second against twelve rounds: they arrive one or two at a time, 67 ms apart. The beat ignores that.
    const arrivals = [0, 0.067, 0.133, 0.2, 0.2, 0.333, 0.4];
    let next = 0;
    const starts: number[] = [];
    for (const now of arrivals) {
      const s = robotSlot(next, now, ROBOT_SHOT_PERIOD);
      starts.push(s.start);
      next = s.next;
    }
    expect(starts[0]).toBeCloseTo(BURST_LEAD, 5);
    for (let i = 1; i < starts.length; i++) expect(starts[i]! - starts[i - 1]!).toBeCloseTo(ROBOT_SHOT_PERIOD, 5);
  });

  it('starts a fresh burst behind the news after a pause, and recovers from a stream that ran ahead', () => {
    const after = robotSlot(1, 2, ROBOT_SHOT_PERIOD);
    expect(after.start).toBeCloseTo(2 + BURST_LEAD, 5);
    expect(robotSlot(5, 2, ROBOT_SHOT_PERIOD).start).toBeCloseTo(2 + BURST_LEAD, 5);
  });
});
