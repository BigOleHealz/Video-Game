import { describe, expect, it } from 'vitest';
import { RocketKind, ThreatLevel } from '@game/shared';
import { bearingFrom, missileIncoming, warnText } from './lock-hud';

describe('missile warning', () => {
  const me = { x: 0, y: 30, z: 0 };
  it('warns of a missile pointed at us, not one flying past, an unguided rocket, or one far off', () => {
    const at = { x: 0, y: 30, z: -600 };
    expect(missileIncoming({ kind: RocketKind.Missile, dx: 0, dy: 0, dz: 1 }, at, me)).toBe(true);
    expect(missileIncoming({ kind: RocketKind.Missile, dx: 1, dy: 0, dz: 0 }, at, me)).toBe(false);
    expect(missileIncoming({ kind: RocketKind.Hydra, dx: 0, dy: 0, dz: 1 }, at, me)).toBe(false);
    expect(missileIncoming({ kind: RocketKind.Missile, dx: 0, dy: 0, dz: 1 }, { x: 0, y: 30, z: -3000 }, me)).toBe(false);
  });
});

describe('crew warnings', () => {
  it('warns of a Stinger missile pointed at us too', () => {
    expect(missileIncoming({ kind: RocketKind.Stinger, dx: 0, dy: 0, dz: 1 }, { x: 0, y: 30, z: -600 }, { x: 0, y: 30, z: 0 })).toBe(true);
  });

  it('points the arrow at the missile from the way the camera looks', () => {
    const me = { x: 0, z: 0 };
    // Looking north (yaw 0): a missile to the north is dead ahead, one to the east is a quarter turn right.
    expect(bearingFrom(0, me, { x: 0, z: -100 })).toBeCloseTo(0, 5);
    expect(bearingFrom(0, me, { x: 100, z: 0 })).toBeCloseTo(Math.PI / 2, 5);
    expect(bearingFrom(0, me, { x: -100, z: 0 })).toBeCloseTo(-Math.PI / 2, 5);
    // Looking east (yaw -π/2): the same missile to the east is dead ahead.
    expect(bearingFrom(-Math.PI / 2, me, { x: 100, z: 0 })).toBeCloseTo(0, 5);
  });

  it('says what is on us, and the countermeasure key once a missile is coming', () => {
    expect(warnText(ThreatLevel.Seek).title).toBe('LOCK WARNING');
    expect(warnText(ThreatLevel.Lock).title).toBe('LOCKED');
    expect(warnText(ThreatLevel.Missile, 642.4, 'FLARES')).toEqual({ title: 'MISSILE', detail: 'INCOMING 642 m · X FLARES' });
    expect(warnText(ThreatLevel.Missile, 90, null).detail).toBe('INCOMING 90 m');
  });
});
