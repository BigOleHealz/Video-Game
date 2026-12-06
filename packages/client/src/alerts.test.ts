import { describe, expect, it } from 'vitest';
import { ALERT_RADIUS, alertAt, alertGlobal, alertPersonal, alertVisible } from './alerts';

describe('alert scopes', () => {
  it('global and personal alerts always show', () => {
    expect(alertVisible(alertGlobal, null)).toBe(true);
    expect(alertVisible(alertPersonal, { x: 9999, z: 9999 })).toBe(true);
  });

  it('a local alert shows only within its radius', () => {
    const drop = alertAt(100, 100, ALERT_RADIUS.drop);
    expect(alertVisible(drop, { x: 100, z: 100 + ALERT_RADIUS.drop - 1 })).toBe(true);
    expect(alertVisible(drop, { x: 100, z: 100 + ALERT_RADIUS.drop + 1 })).toBe(false);
    expect(alertVisible(drop, { x: -4000, z: 3000 })).toBe(false);
    expect(alertVisible(drop, null)).toBe(false);
  });

  it('a player in a vehicle gets a larger radius', () => {
    const truck = alertAt(0, 0, ALERT_RADIUS.truck);
    const at = { x: ALERT_RADIUS.truck * 1.2, z: 0 };
    expect(alertVisible(truck, at)).toBe(false);
    expect(alertVisible(truck, at, true)).toBe(true);
  });
});
