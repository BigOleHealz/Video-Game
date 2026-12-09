import { describe, expect, it } from 'vitest';
import { MARSH_BODY, marshBedSeen, marshSheen, marshTransmit } from './marsh-water';

describe('marsh water', () => {
  it('leaves the open sea alone: no change to its reflection outside the island', () => {
    for (const up of [0.02, 0.2, 0.5, 1]) expect(marshSheen(0, up)).toBe(1);
  });

  it('keeps the sky sheen at grazing angles and dulls it seen from above (no pale sheet from a boat or the air)', () => {
    expect(marshSheen(1, 0.05)).toBe(1);
    expect(marshSheen(1, Math.sin(0.5))).toBeLessThan(0.4);
    expect(marshSheen(1, 1)).toBeLessThan(0.4);
    // Rising smoothly toward the horizon.
    let last = 0;
    for (let up = 1; up >= 0; up -= 0.05) {
      const s = marshSheen(1, up);
      expect(s).toBeGreaterThanOrEqual(last - 1e-9);
      last = s;
    }
  });

  it('stains what is seen through it tea-brown: blue goes first, then green', () => {
    const [r, g, b] = marshTransmit(0.25, 0.7);
    expect(r).toBeGreaterThan(g);
    expect(g).toBeGreaterThan(b * 2);
    expect(b).toBeLessThan(0.1);
    // A creek's metre of water, seen from a boat, is nearly black.
    expect(Math.max(...marshTransmit(0.8, 0.25))).toBeLessThan(0.05);
  });

  it('is dark and brown, never the pale golden bed or the bay\'s green', () => {
    const [r, g, b] = marshBedSeen([0.2, 0.18, 0.1]);
    expect(r).toBeGreaterThan(g);
    expect(g).toBeGreaterThan(b);
    expect(r).toBeLessThan(0.12);
    const [br, bg, bb] = MARSH_BODY;
    expect(br).toBeGreaterThanOrEqual(bg);
    expect(bg).toBeGreaterThan(bb);
    expect(br).toBeLessThan(0.05);
  });
});
