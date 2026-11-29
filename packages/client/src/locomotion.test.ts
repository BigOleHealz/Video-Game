import { describe, expect, it } from 'vitest';
import { gaitBlend } from './locomotion';

// Values the asset build reports for the Quaternius clips on our rig.
const clips = {
  walk: { duration: 1.333, groundSpeed: 0.833 },
  jog: { duration: 0.933, groundSpeed: 2.363 },
  sprint: { duration: 0.667, groundSpeed: 3.441 },
};
const footSpeed = (speed: number): number => {
  const b = gaitBlend(speed, clips);
  const strides = [clips.walk, clips.jog, clips.sprint].map((c) => c.groundSpeed * c.duration);
  return b.gaits.reduce((sum, w, i) => sum + w * strides[i]!, 0) / b.cycle;
};

describe('gaitBlend', () => {
  it('stands still on idle', () => {
    expect(gaitBlend(0, clips)).toMatchObject({ idle: 1, gaits: [0, 0, 0] });
  });

  it('weights always sum to one', () => {
    for (const s of [0.2, 0.833, 1.6, 2.363, 3.4, 5.6, 9]) {
      const b = gaitBlend(s, clips);
      expect(b.idle + b.gaits.reduce((a, w) => a + w, 0)).toBeCloseTo(1, 6);
    }
  });

  it('moves the stance foot at the travel speed for walk, run and sprint (no sliding)', () => {
    for (const s of [0.833, 1.6, 3.4, 5.6]) expect(footSpeed(s)).toBeCloseTo(s, 6);
  });

  it('blends the two nearest gaits', () => {
    const b = gaitBlend(1.6, clips);
    expect(b.gaits[0]).toBeGreaterThan(0);
    expect(b.gaits[1]).toBeGreaterThan(0);
    expect(b.gaits[2]).toBe(0);
  });
});
