import { describe, expect, it } from 'vitest';
import { controlsFor } from './aircraft-controls';

describe('aircraft control cards', () => {
  it('the Apache lists every key, including the gun and rockets, and both weapons', () => {
    const c = controlsFor('apache');
    const keys = c.rows.map((r) => r[0]);
    expect(keys).toEqual(expect.arrayContaining(['W / S', 'A / D', 'Mouse', 'Space', 'C', 'LMB', 'RMB', 'E']));
    expect(c.weapons.map((w) => `${w.key} ${w.name}`)).toEqual(['LMB CHAIN GUN', 'RMB ROCKETS']);
  });
  it('the F-35B lists hover, gear, cannon, missile and the lock-on', () => {
    const c = controlsFor('f35');
    expect(c.rows.map((r) => r[0])).toEqual(expect.arrayContaining(['Q', 'R', 'LMB', 'RMB']));
    expect(c.rows.find((r) => r[0] === 'RMB')![1]).toMatch(/lock/i);
    expect(c.weapons.map((w) => w.name)).toEqual(['CANNON', 'MISSILE']);
  });
  it('the Black Hawk is unarmed and lists no fire keys', () => {
    const c = controlsFor('blackhawk');
    expect(c.weapons).toEqual([]);
    expect(c.rows.some((r) => r[0] === 'LMB' || r[0] === 'RMB')).toBe(false);
  });
});
