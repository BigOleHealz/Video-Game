import { describe, expect, it } from 'vitest';
import { RAMP_LENGTH, STUNT_RAMPS } from '@game/shared';
import { StuntCam, StuntFlight, STUNT_FOV, STUNT_PULL } from './stunt-cam';

const r = STUNT_RAMPS[0]!;
/** A car `past` metres past the ramp's lip, along its direction. */
const car = (past: number, vy?: number) => ({ x: r.x + r.dx * (RAMP_LENGTH + past), z: r.z + r.dz * (RAMP_LENGTH + past), ...(vy === undefined ? {} : { vy }) });

describe('StuntFlight', () => {
  it('starts when the car leaves the ground at a lip and ends when it lands', () => {
    const f = new StuntFlight();
    expect(f.update(STUNT_RAMPS, car(-1))).toBe(false);
    expect(f.update(STUNT_RAMPS, car(1.2, 4))).toBe(true);
    expect(f.update(STUNT_RAMPS, car(20, 1))).toBe(true);
    expect(f.update(STUNT_RAMPS, car(30))).toBe(false);
    expect(f.active).toBe(false);
  });

  it('ignores a car that is in the air far from any lip (a drawbridge jump, a fall) and a car with no ramp', () => {
    const f = new StuntFlight();
    expect(f.update(STUNT_RAMPS, car(40, 3))).toBe(false);
    expect(f.update([], car(1, 3))).toBe(false);
    expect(f.update(STUNT_RAMPS, null)).toBe(false);
  });
});

describe('StuntCam', () => {
  it('swings out quickly in flight and eases back more slowly, to nothing', () => {
    const cam = new StuntCam();
    for (let i = 0; i < 60; i++) cam.update(true, 1 / 60);
    expect(cam.k).toBeGreaterThan(0.9);
    expect(cam.distance(7.5)).toBeGreaterThan(7.5 * (1 + STUNT_PULL * 0.9));
    expect(cam.fov(60)).toBeGreaterThan(60 + STUNT_FOV * 0.9);
    const up = cam.k;
    for (let i = 0; i < 30; i++) cam.update(false, 1 / 60);
    expect(cam.k).toBeLessThan(up);
    expect(cam.k).toBeGreaterThan(0.3);
    for (let i = 0; i < 600; i++) cam.update(false, 1 / 60);
    expect(cam.k).toBe(0);
    expect(cam.distance(7.5)).toBe(7.5);
  });
});
