import { describe, expect, it } from 'vitest';
import { gaitBlend, SpeedEstimator } from './locomotion';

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

describe('SpeedEstimator', () => {
  // Regression: on a 120 Hz screen the avatar moves in 30 Hz steps, so single-frame speeds hit
  // 13+ m/s. Those were thrown away as teleports, the speed decayed to zero and running players
  // slid in the idle pose.
  it.each([30, 60, 120, 144])('reads a steady run at %i fps', (fps) => {
    const est = new SpeedEstimator();
    const dt = 1 / fps;
    for (let t = 0; t < 3; t += dt) {
      // Position advances only on 30 Hz ticks.
      const x = Math.floor((t + 1e-9) * 30) * (3.4 / 30);
      est.update(dt, x, 0);
    }
    expect(est.speed).toBeCloseTo(3.4, 1);
  });

  it('ignores a teleport', () => {
    const est = new SpeedEstimator();
    for (let i = 0; i < 60; i++) est.update(1 / 60, 0, 0);
    est.update(1 / 60, 40, 0);
    for (let i = 0; i < 30; i++) est.update(1 / 60, 40, 0);
    expect(est.speed).toBeLessThan(0.1);
  });
});
