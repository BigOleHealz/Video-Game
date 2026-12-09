import { describe, expect, it } from 'vitest';
import { rejoinFor } from './rejoin';

const bay = { room: 'bay-1', resume: '0123456789abcdef0123456789abcdef' };
const q = (s: string): URLSearchParams => new URLSearchParams(s);

describe('rejoinFor', () => {
  it('keeps the saved room on a plain reload', () => {
    expect(rejoinFor(bay, q(''))).toBe(bay);
    expect(rejoinFor(bay, q('?play'))).toBe(bay);
  });

  it('keeps a Bay rejoin on a reload of ?military: the base is in every room, so the character resumes where it is', () => {
    expect(rejoinFor(bay, q('?military'))).toBe(bay);
    expect(rejoinFor({ room: '' }, q('?military'))).toBeNull();
    expect(rejoinFor({ room: 'zombies-1' }, q('?military'))).toBeNull();
  });

  it('never resumes on a place link (?at=): each link starts a fresh character at its place', () => {
    expect(rejoinFor(bay, q('?at=sawgrass'))).toBeNull();
    expect(rejoinFor(bay, q('?at=10,20'))).toBeNull();
    // ?at=list only lists the places.
    expect(rejoinFor(bay, q('?at=list'))).toBe(bay);
  });

  it('follows ?room= over a different saved room', () => {
    expect(rejoinFor(bay, q('?room=bay-1'))).toBe(bay);
    expect(rejoinFor(bay, q('?room=base-1'))).toBeNull();
  });

  it('passes no rejoin through', () => {
    expect(rejoinFor(null, q('?military'))).toBeNull();
  });
});
