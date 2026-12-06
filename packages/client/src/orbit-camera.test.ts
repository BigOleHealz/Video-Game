import { describe, expect, it } from 'vitest';
import { DESTROYER_SUPERSTRUCTURE, enterBoxFraction, insideBoxFraction, MIN_DISTANCE, orbitPosition } from './orbit-camera';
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

describe('insideBoxFraction', () => {
  const min = { x: -1, y: 0, z: -1 };
  const max = { x: 1, y: 2, z: 1 };
  it('keeps an offset that stays inside', () => {
    expect(insideBoxFraction({ x: 0, y: 1, z: 0 }, { x: 0.5, y: 0.5, z: 0 }, min, max)).toBe(1);
  });
  it('pulls in to the first face crossed', () => {
    // Up 2 from y 1 crosses the roof at half way; sideways 1 would be fine.
    expect(insideBoxFraction({ x: 0, y: 1, z: 0 }, { x: 1, y: 2, z: 0 }, min, max)).toBeCloseTo(0.5);
    expect(insideBoxFraction({ x: 0.5, y: 1, z: 0 }, { x: -3, y: 0, z: 0 }, min, max)).toBeCloseTo(0.5);
  });
  it('ignores an axis the start is already outside of', () => {
    expect(insideBoxFraction({ x: 1.2, y: 1, z: 0 }, { x: 0.5, y: 0, z: 0 }, min, max)).toBe(1);
  });
});

describe('enterBoxFraction', () => {
  const { min, max } = DESTROYER_SUPERSTRUCTURE;
  it("stops the 5-inch gunner's camera short of the bridge when looking forward", () => {
    // Over the mount (z -46.6), the camera 26 m aft of it: it would sit inside the bridge.
    const t = enterBoxFraction({ x: -0.3, y: 12.5, z: -46.6 }, { x: 0, y: 2, z: 26 }, min, max);
    expect(-46.6 + 26 * t).toBeCloseTo(-35, 5);
  });
  it('leaves the camera alone looking aft (camera forward over the bow) or above the masts', () => {
    expect(enterBoxFraction({ x: -0.3, y: 12.5, z: -46.6 }, { x: 0, y: 2, z: -26 }, min, max)).toBe(1);
    expect(enterBoxFraction({ x: 0, y: 50, z: -46.6 }, { x: 0, y: 0, z: 40 }, min, max)).toBe(1);
    expect(enterBoxFraction({ x: 20, y: 12, z: -46.6 }, { x: 0, y: 0, z: 40 }, min, max)).toBe(1);
  });
});
