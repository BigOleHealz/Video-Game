import { describe, expect, it } from 'vitest';
import { SUB_HEAD_ROOM, insideSubCabin, SUB_SEATED_HEAD, SUB_HATCH, SUB_HULL, SUB_PILOT_EYE, SUB_SEATS, SUB_SIZE } from './sub';

describe('the research sub', () => {
  it('seats six, one of them the pilot, in seat 0', () => {
    expect(SUB_SEATS).toHaveLength(6);
    expect(SUB_SEATS.filter((s) => s.pilot)).toEqual([SUB_SEATS[0]]);
  });

  it('has every seat inside the cabin with head and shoulder room', () => {
    for (const s of SUB_SEATS) {
      expect(insideSubCabin(s.x, s.y, s.z)).toBe(true);
      for (const dx of [-SUB_HEAD_ROOM, SUB_HEAD_ROOM]) expect(insideSubCabin(s.x + dx, s.y + SUB_SEATED_HEAD + SUB_HEAD_ROOM, s.z)).toBe(true);
      // Shoulders, 0.23 m either side of the spine.
      for (const dx of [-0.23, 0.23]) expect(insideSubCabin(s.x + dx, s.y + 0.5, s.z)).toBe(true);
    }
  });

  it('keeps the seats apart: nobody sits in anybody', () => {
    for (let i = 0; i < SUB_SEATS.length; i++) {
      for (let j = i + 1; j < SUB_SEATS.length; j++) {
        const [a, b] = [SUB_SEATS[i]!, SUB_SEATS[j]!];
        expect(Math.max(Math.abs(a.x - b.x) / 0.5, Math.abs(a.z - b.z) / 0.8)).toBeGreaterThanOrEqual(1);
      }
    }
  });

  it('puts the pilot in the dome, eye inside the glass, and the hatch over the cabin', () => {
    expect(SUB_SEATS[0]!.z).toBeLessThan(SUB_HULL.bow + 0.4);
    expect(insideSubCabin(SUB_PILOT_EYE.x, SUB_PILOT_EYE.y, SUB_PILOT_EYE.z)).toBe(true);
    expect(SUB_HATCH.z).toBeGreaterThan(SUB_HULL.bow);
    expect(SUB_HATCH.z).toBeLessThan(SUB_HULL.stern);
    expect(SUB_HATCH.y).toBeGreaterThan(SUB_HULL.radius);
  });

  it('fits its hull inside its outer box', () => {
    expect(SUB_SIZE.halfWidth).toBeGreaterThan(SUB_HULL.radius);
    expect(SUB_SIZE.ahead).toBeGreaterThan(SUB_HULL.radius - SUB_HULL.bow);
    expect(SUB_SIZE.astern).toBeGreaterThan(SUB_HULL.stern + SUB_HULL.sternDish);
  });
});
