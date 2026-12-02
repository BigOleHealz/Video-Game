import { describe, expect, it } from 'vitest';
import { GEAR_DESK, GEAR_INFO, GEAR_STATE_TYPE, GearActionCode, type GearStateMessage } from '@game/shared';
import { deskPanel, scubaToggle } from './gear-ui';

const state = (owned: number, worn: number): GearStateMessage => ({ type: GEAR_STATE_TYPE, owned, worn, notice: 0, noticeSeq: 0 });
const price = GEAR_INFO.scuba.price;

describe('deskPanel', () => {
  it('offers the scuba set at the dive desk, on foot', () => {
    expect(deskPanel(state(0, 0), GEAR_DESK.x, GEAR_DESK.z, true, 1000, false)?.button).toEqual({ label: `Buy Scuba set $${price} (U)`, action: GearActionCode.Buy });
    expect(deskPanel(state(0, 0), GEAR_DESK.x, GEAR_DESK.z, true, 40, true)?.button?.label).toBe(`Buy Scuba set $${price} · you have $40`);
  });
  it('says it is yours once bought, and shows nothing away from the desk or in a boat', () => {
    expect(deskPanel(state(1, 1), GEAR_DESK.x, GEAR_DESK.z, true, 0, false)?.button).toBeNull();
    expect(deskPanel(state(0, 0), GEAR_DESK.x + 30, GEAR_DESK.z, true, 1000, false)).toBeNull();
    expect(deskPanel(state(0, 0), GEAR_DESK.x, GEAR_DESK.z, false, 1000, false)).toBeNull();
    expect(deskPanel(null, GEAR_DESK.x, GEAR_DESK.z, true, 1000, false)).toBeNull();
  });
});

describe('scubaToggle', () => {
  it('switches an owned set on and off', () => {
    expect(scubaToggle(state(1, 1), false)).toEqual({ label: 'Scuba auto (U)', action: GearActionCode.TakeOff });
    expect(scubaToggle(state(1, 0), true)).toEqual({ label: 'Scuba off', action: GearActionCode.Wear });
    expect(scubaToggle(state(0, 0), false)).toBeNull();
  });
});
