import { describe, expect, it } from 'vitest';
import { controlsFor } from './aircraft-controls';

describe('aircraft control cards', () => {
  it('the Apache lists every key, including the gun and rockets, and both weapons', () => {
    const c = controlsFor('apache');
    const keys = c.rows.map((r) => r[0]);
    expect(keys).toEqual(expect.arrayContaining(['W / S', 'A / D', 'Mouse', 'Space', 'Shift', 'LMB', 'RMB', 'E']));
    expect(c.weapons.map((w) => `${w.key} ${w.name}`)).toEqual(['LMB CHAIN GUN', 'RMB ROCKETS', 'X FLARES']);
  });
  it('the F-35B lists hover, gear, cannon, missile and the lock-on', () => {
    const c = controlsFor('f35');
    expect(c.rows.map((r) => r[0])).toEqual(expect.arrayContaining(['Q', 'R', 'LMB', 'RMB']));
    expect(c.rows.find((r) => r[0] === 'RMB')![1]).toMatch(/lock/i);
    expect(c.weapons.map((w) => w.name)).toEqual(['CANNON', 'MISSILE', 'FLARES']);
  });
  it('every aircraft lists X for its flares, and the F-35B how to take off from the runway', () => {
    for (const kind of ['apache', 'blackhawk', 'f35'] as const) {
      const c = controlsFor(kind);
      expect(c.rows.find((r) => r[0] === 'X')![1]).toMatch(/flares/i);
      expect(c.weapons.at(-1)).toEqual({ key: 'X', name: 'FLARES' });
    }
    expect(controlsFor('f35').note).toMatch(/runway take-off.*223 km\/h/i);
    expect(controlsFor('f35', true).note).toMatch(/Q/);
  });
  it('the Black Hawk is unarmed (only flares) and lists no fire keys', () => {
    const c = controlsFor('blackhawk');
    expect(c.weapons.map((w) => w.key)).toEqual(['X']);
    expect(c.rows.some((r) => r[0] === 'LMB' || r[0] === 'RMB')).toBe(false);
  });
});
