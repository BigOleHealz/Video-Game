import { describe, expect, it } from 'vitest';
import { ARMORED_TRUCK_ID_BASE, ARMORED_TRUCK_SHAPE, carClassIndex, carOverlap, CHEETAH, landShape, PICKUP_CLASS, PICKUP_LENGTH, PICKUP_SHAPE } from './vehicle';

/** The crew-cab pickup is drawn 5.2 m long; its collision box must match, or its bumpers clip through cars and walls. */
describe('pickup collision shape', () => {
  const ids = Array.from({ length: 400 }, (_, i) => i + 1);
  const pickup = ids.find((id) => carClassIndex(id) === PICKUP_CLASS)!;
  const other = ids.find((id) => carClassIndex(id) !== PICKUP_CLASS)!;

  it('gives a traffic pickup its own length', () => {
    expect(landShape({ id: pickup })).toBe(PICKUP_SHAPE);
    expect(PICKUP_SHAPE.halfLength * 2).toBeCloseTo(PICKUP_LENGTH);
  });

  it('leaves other cars, police cars and models on the Cheetah box', () => {
    expect(landShape({ id: other })).toBe(CHEETAH);
    expect(landShape({ id: pickup, police: true })).toBe(CHEETAH);
    expect(landShape({ id: ARMORED_TRUCK_ID_BASE })).toBe(ARMORED_TRUCK_SHAPE);
  });

  it('overlaps nose to tail by the longer box', () => {
    // Two cars in a line, centres 4.8 m apart: Cheetahs (4.57 m) clear, a pickup behind a Cheetah touches.
    expect(carOverlap(0, 0, 0, 0, 4.8, 0)).toBe(0);
    expect(carOverlap(0, 0, 0, 0, 4.8, 0, PICKUP_SHAPE, CHEETAH)).toBeCloseTo(PICKUP_SHAPE.halfLength + CHEETAH.halfLength - 4.8);
  });
});
