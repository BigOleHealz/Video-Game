import { describe, expect, it } from 'vitest';
import { MIN_DISTANCE, orbitPosition } from './orbit-camera';
import { clampPitch, PITCH_LIMIT } from './input';

const target = { x: 10, y: 1.6, z: -4 };
/** The pitch of the line from the camera through the aim point (up positive). */
const sightPitch = (c: { x: number; y: number; z: number }) => Math.atan2(target.y - c.y, Math.hypot(target.x - c.x, target.z - c.z));

describe('orbit camera', () => {
  it('lets the view pitch about 80 degrees up and down', () => {
    expect(PITCH_LIMIT).toBeGreaterThan((75 * Math.PI) / 180);
    expect(PITCH_LIMIT).toBeLessThan(Math.PI / 2);
    expect(clampPitch(3)).toBe(PITCH_LIMIT);
    expect(clampPitch(-3)).toBe(-PITCH_LIMIT);
    expect(clampPitch(0.9)).toBe(0.9);
  });

  it('sits the full distance back along the view when nothing is in the way', () => {
    const c = orbitPosition(target, 0.7, -0.3, 5, 0.3);
    expect(Math.hypot(c.x - target.x, c.y - target.y, c.z - target.z)).toBeCloseTo(5, 6);
    expect(sightPitch(c)).toBeCloseTo(-0.3, 6);
  });

  it('looking steeply up, pulls in above the ground and still looks along the aim', () => {
    for (const pitch of [0.4, 0.9, PITCH_LIMIT]) {
      const c = orbitPosition(target, 2, pitch, 5, 0.3);
      expect(c.y).toBeGreaterThanOrEqual(0.3 - 1e-9);
      // The screen centre is still on the aim line: the shot goes where the crosshair is.
      expect(sightPitch(c), `${pitch}`).toBeCloseTo(pitch, 6);
    }
  });

  it('looking steeply down indoors, pulls in under the ceiling', () => {
    const c = orbitPosition(target, 0, -PITCH_LIMIT, 3.6, 0.3, 2.6);
    expect(c.y).toBeLessThanOrEqual(2.6 + 1e-9);
    expect(sightPitch(c)).toBeCloseTo(-PITCH_LIMIT, 6);
  });

  it('never gets inside the head, and never under the ground, with the aim point down low', () => {
    // A swimmer or someone knocked down: the aim point is barely over the floor.
    const c = orbitPosition({ x: 0, y: 0.5, z: 0 }, 0, PITCH_LIMIT, 5, 0.3);
    expect(c.y).toBeGreaterThanOrEqual(0.3);
    expect(Math.hypot(c.x, c.z)).toBeCloseTo(MIN_DISTANCE * Math.cos(PITCH_LIMIT), 6);
  });
});
