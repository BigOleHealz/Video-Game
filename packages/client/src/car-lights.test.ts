import { describe, expect, it } from 'vitest';
import { carLit } from './car-lights';

const car = { id: 2, x: 0, y: 0, z: 0, yaw: 0, wrecked: false };

describe('car lights', () => {
  it('come on for a driven car, a traffic driver or a patrol, never a parked car or a wreck', () => {
    expect(carLit({ ...car })).toBe(false);
    expect(carLit({ ...car, occupant: 0 })).toBe(false);
    expect(carLit({ ...car, driven: true })).toBe(true);
    expect(carLit({ ...car, occupant: 3 })).toBe(true);
    expect(carLit({ ...car, police: true })).toBe(true);
    expect(carLit({ ...car, driven: true, wrecked: true })).toBe(false);
  });
});
