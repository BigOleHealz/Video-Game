import { describe, expect, it } from 'vitest';
import { rejoinFor } from './rejoin';

const bay = { room: 'bay-1', resume: '0123456789abcdef0123456789abcdef' };
const q = (s: string): URLSearchParams => new URLSearchParams(s);

describe('rejoinFor', () => {
  it('keeps the saved room on a plain reload', () => {
    expect(rejoinFor(bay, q(''))).toBe(bay);
    expect(rejoinFor(bay, q('?play'))).toBe(bay);
  });

  it('drops a Bay rejoin when the link asks for the military base (the tab was edited to ?military)', () => {
    expect(rejoinFor(bay, q('?military'))).toBeNull();
    expect(rejoinFor({ room: '' }, q('?military'))).toBeNull();
  });

  it('keeps a base rejoin on a reload of ?military, so the character resumes', () => {
    const base = { room: 'base-1', resume: bay.resume };
    expect(rejoinFor(base, q('?military'))).toBe(base);
    expect(rejoinFor(base, q('?play=zombies'))).toBeNull();
  });

  it('follows ?room= over a different saved room', () => {
    expect(rejoinFor(bay, q('?room=bay-1'))).toBe(bay);
    expect(rejoinFor(bay, q('?room=base-1'))).toBeNull();
  });

  it('passes no rejoin through', () => {
    expect(rejoinFor(null, q('?military'))).toBeNull();
  });
});
