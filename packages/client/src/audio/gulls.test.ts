import { describe, expect, it } from 'vitest';
import { GULL_ALARMS, GULL_EARSHOT, GULL_GAP, GullCaller, type GullCall } from './gulls';

/** Runs `seconds` at 60 fps and returns every call. */
function listen(caller: GullCaller, seconds: number, distance: (f: number) => number, scare: (f: number, t: number) => number = () => 0): GullCall[] {
  const calls: GullCall[] = [];
  for (let t = 0; t < seconds; t += 1 / 60) calls.push(...caller.step(1 / 60, distance, (f) => scare(f, t), () => 10));
  return calls;
}

describe('GullCaller', () => {
  it('has a calm flock in earshot call every few seconds, from its own birds', () => {
    const calls = listen(new GullCaller(2), 120, (f) => (f === 0 ? 20 : 500));
    expect(calls.every((c) => c.flock === 0 && !c.alarm && c.bird >= 0 && c.bird < 10)).toBe(true);
    expect(calls.length).toBeGreaterThan(120 / GULL_GAP[1]);
    expect(calls.length).toBeLessThan(120 / GULL_GAP[0] + 1);
  });

  it('keeps a flock out of earshot silent', () => {
    expect(listen(new GullCaller(1), 60, () => GULL_EARSHOT + 1)).toEqual([]);
  });

  it('shrieks once when a flock nearby is scared, not on every frame the scare lasts', () => {
    const calls = listen(new GullCaller(1), 1, () => 30, (_, t) => (t > 0.5 ? 900 : 0));
    expect(calls.filter((c) => c.alarm)).toHaveLength(GULL_ALARMS);
  });

  it('does not shriek for a scare out of earshot', () => {
    const calls = listen(new GullCaller(1), 1, () => 300, (_, t) => (t > 0.5 ? 900 : 0));
    expect(calls).toEqual([]);
  });
});
