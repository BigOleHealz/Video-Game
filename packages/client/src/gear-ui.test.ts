import { afterEach, describe, expect, it, vi } from 'vitest';
import { GEAR, GEAR_DESK, GEAR_INFO, GEAR_STATE_TYPE, gearBit, GearActionCode, QUARTERMASTER, type GearStateMessage } from '@game/shared';
import { deskPanel, gearToggle, GearUi, scubaToggle } from './gear-ui';

const state = (owned: number, worn: number): GearStateMessage => ({ type: GEAR_STATE_TYPE, owned, worn, notice: 0, noticeSeq: 0 });
const price = GEAR_INFO.scuba.price;
const SCUBA = gearBit('scuba');
const JET = gearBit('jetpack');
const SCOOTER = gearBit('scooter');
const ROD = gearBit('rod');

describe('deskPanel', () => {
  it('offers the scuba set at the dive desk, on foot', () => {
    expect(deskPanel(state(0, 0), GEAR_DESK.x, GEAR_DESK.z, true, 1000, false)?.button).toEqual({ label: `Buy Scuba set $${price} (U)`, action: GearActionCode.Buy, item: 'scuba' });
    expect(deskPanel(state(0, 0), GEAR_DESK.x, GEAR_DESK.z, true, 40, true)?.button?.label).toBe(`Buy Scuba set $${price} · you have $40`);
  });
  it('says it is yours once bought, and shows nothing away from the desk or in a boat', () => {
    expect(deskPanel(state(SCUBA | SCOOTER | ROD, SCUBA), GEAR_DESK.x, GEAR_DESK.z, true, 0, false)).toEqual({ title: `${GEAR_DESK.name}: your scuba set, diver scooter and fishing rod are in your kit`, button: null });
    expect(deskPanel(state(SCUBA | ROD, SCUBA), GEAR_DESK.x, GEAR_DESK.z, true, 0, false)?.button?.item).toBe('scooter');
    expect(deskPanel(state(0, 0), GEAR_DESK.x + 30, GEAR_DESK.z, true, 1000, false)).toBeNull();
    expect(deskPanel(state(0, 0), GEAR_DESK.x, GEAR_DESK.z, false, 1000, false)).toBeNull();
    expect(deskPanel(null, GEAR_DESK.x, GEAR_DESK.z, true, 1000, false)).toBeNull();
  });
  it('offers the diver scooter at the dive desk once the scuba set is bought, or the scuba set if the scooter is', () => {
    expect(deskPanel(state(SCUBA, SCUBA), GEAR_DESK.x, GEAR_DESK.z, true, 1000, false)?.button).toEqual({ label: `Buy Diver scooter $${GEAR_INFO.scooter.price} (U)`, action: GearActionCode.Buy, item: 'scooter' });
    expect(deskPanel(state(SCOOTER, 0), GEAR_DESK.x, GEAR_DESK.z, true, 1000, true)?.button?.item).toBe('scuba');
  });
  it('offers the jetpack at the quartermaster, only in a room with the base', () => {
    expect(deskPanel(state(SCUBA, 0), QUARTERMASTER.x, QUARTERMASTER.z, true, 30000, false)?.button).toEqual({ label: 'Buy Jetpack $25,000 (U)', action: GearActionCode.Buy, item: 'jetpack' });
    expect(deskPanel(state(0, 0), QUARTERMASTER.x, QUARTERMASTER.z, true, 1200, true)?.button?.label).toBe('Buy Jetpack $25,000 · you have $1,200');
    expect(deskPanel(state(JET, 0), QUARTERMASTER.x, QUARTERMASTER.z, true, 0, false)).toEqual({ title: `${QUARTERMASTER.name}: your jetpack is in your kit`, button: null });
    expect(deskPanel(state(0, 0), QUARTERMASTER.x, QUARTERMASTER.z, true, 30000, false, false)).toBeNull();
  });
});

describe('the fishing rod', () => {
  it('is offered at the dive desk once the scuba set and scooter are owned, and switches out and away', () => {
    expect(deskPanel(state(SCUBA | SCOOTER, SCUBA), GEAR_DESK.x, GEAR_DESK.z, true, 500, false)?.button).toEqual({ label: `Buy Fishing rod $${GEAR_INFO.rod.price} (U)`, action: GearActionCode.Buy, item: 'rod' });
    expect(gearToggle(state(ROD, ROD), 'rod', false)?.label).toBe('Rod out (H)');
    expect(gearToggle(state(ROD, 0), 'rod', true)).toEqual({ label: 'Rod away', action: GearActionCode.Wear, item: 'rod' });
  });
});

describe('gear switches', () => {
  it('switches an owned scuba set on and off', () => {
    expect(scubaToggle(state(SCUBA, SCUBA), false)).toEqual({ label: 'Scuba auto (U)', action: GearActionCode.TakeOff, item: 'scuba' });
    expect(scubaToggle(state(SCUBA, 0), true)).toEqual({ label: 'Scuba off', action: GearActionCode.Wear, item: 'scuba' });
    expect(scubaToggle(state(0, 0), false)).toBeNull();
  });
  it('switches an owned jetpack on and off with V, independently of the scuba set', () => {
    expect(gearToggle(state(JET, JET), 'jetpack', false)).toEqual({ label: 'Jetpack on (V)', action: GearActionCode.TakeOff, item: 'jetpack' });
    expect(gearToggle(state(JET | SCUBA, SCUBA), 'jetpack', true)).toEqual({ label: 'Jetpack off', action: GearActionCode.Wear, item: 'jetpack' });
    expect(gearToggle(state(SCUBA, SCUBA), 'jetpack', false)).toBeNull();
  });
  it('switches an owned diver scooter with Y: auto when on, since it only comes out in the water', () => {
    expect(gearToggle(state(SCOOTER, SCOOTER), 'scooter', false)).toEqual({ label: 'Scooter auto (Y)', action: GearActionCode.TakeOff, item: 'scooter' });
    expect(gearToggle(state(SCOOTER, 0), 'scooter', true)).toEqual({ label: 'Scooter off', action: GearActionCode.Wear, item: 'scooter' });
  });
});

describe('GearUi keys', () => {
  afterEach(() => vi.unstubAllGlobals());
  /** Just enough DOM for the panel, and the keydown listener it adds. */
  const keys = (): { press: (code: string) => void } => {
    const el = (): object => ({ style: {}, append() {}, appendChild() {}, replaceChildren() {}, remove() {}, addEventListener() {} });
    vi.stubGlobal('document', { createElement: el, head: el(), body: el() });
    let onKey: ((e: { code: string; repeat: boolean }) => void) | null = null;
    vi.stubGlobal('window', { addEventListener: (type: string, f: typeof onKey) => { if (type === 'keydown') onKey = f; }, removeEventListener() {} });
    return { press: (code) => onKey!({ code, repeat: false }) };
  };

  it('buys what the desk offers now when U comes before the next frame (a purchase just landed)', () => {
    const { press } = keys();
    const sent: [number, number][] = [];
    const ui = new GearUi((action, item) => sent.push([action, item]), false);
    ui.update(state(0, 0));
    ui.frame(GEAR_DESK.x, GEAR_DESK.z, true, 1000);
    press('KeyU');
    // The scuba set is bought; U is pressed again before a frame has run (one takes seconds on a slow device).
    ui.update(state(SCUBA, 0));
    press('KeyU');
    expect(sent.map(([action, item]) => [action, GEAR[item]])).toEqual([[GearActionCode.Buy, 'scuba'], [GearActionCode.Buy, 'scooter']]);
    ui.dispose();
  });

  it('switches a jetpack bought since the last frame with V', () => {
    const { press } = keys();
    const sent: [number, number][] = [];
    const ui = new GearUi((action, item) => sent.push([action, item]), false);
    ui.update(state(0, 0));
    ui.frame(QUARTERMASTER.x, QUARTERMASTER.z, true, 100_000);
    ui.update(state(JET, 0));
    press('KeyV');
    expect(sent.map(([action, item]) => [action, GEAR[item]])).toEqual([[GearActionCode.Wear, 'jetpack']]);
    ui.dispose();
  });
});
