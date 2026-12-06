import { describe, expect, it } from 'vitest';
import { ammoLine, crosshairShown, depthLabel, flightLines, fuelLabel, helmLabel, missileReadout, mountLine, navalLine, weaponPanel } from './hud';

describe('submarine depth gauge', () => {
  it('reads SURFACED afloat and whole metres under', () => {
    expect(depthLabel(0)).toBe('SURFACED');
    expect(depthLabel(0.3)).toBe('SURFACED');
    expect(depthLabel(12.6)).toBe('DEPTH 13 M');
  });
});

describe('fuel readout', () => {
  it('shows the tank, never 0% while there is any left, and the fill at a pump', () => {
    expect(fuelLabel(100)).toBe('FUEL 100%');
    expect(fuelLabel(63.7)).toBe('FUEL 63%');
    expect(fuelLabel(0.1)).toBe('FUEL 1%');
    expect(fuelLabel(0)).toBe('OUT OF FUEL');
    expect(fuelLabel(42.4, 'Pelican Fuel')).toBe('PELICAN FUEL · FILLING 42%');
    expect(fuelLabel(100, 'Pelican Fuel')).toBe('PELICAN FUEL · TANK FULL');
  });
});

describe('crosshair', () => {
  it('shows on foot and for the speargun under water, not swimming unarmed, driving or dead', () => {
    expect(crosshairShown({ health: 100 })).toBe(true);
    expect(crosshairShown({ health: 100, swimming: true })).toBe(false);
    expect(crosshairShown({ health: 100, swimming: true, spear: true })).toBe(true);
    expect(crosshairShown({ health: 100, driving: true })).toBe(false);
    // In a tank the crosshair is where the turret is turning to.
    expect(crosshairShown({ health: 100, driving: true, tank: 0.5 })).toBe(true);
    expect(crosshairShown({ health: 0, driving: true, tank: 1 })).toBe(false);
    expect(crosshairShown({ health: 0, swimming: true, spear: true })).toBe(false);
  });
});

describe('flight readout', () => {
  it('shows height and speed, the rotor for a helicopter, and the jet\'s nozzle, throttle and gear', () => {
    const heli = flightLines({ jet: false, altitude: 42.4, speed: 20, power: 1, gun: true });
    expect(heli.top).toBe('42 m · 72 km/h');
    expect(heli.mode).toBe('ROTOR 100%');
    expect(flightLines({ jet: true, altitude: 120, speed: 80, power: 0.75, gun: true, nozzle: 0, hover: false, gearUp: true }).mode).toBe('WINGBORNE · THR 75% · GEAR UP');
    expect(flightLines({ jet: true, altitude: 5, speed: 2, power: 0.55, gun: true, nozzle: 1, hover: true, gearUp: false }).mode).toBe('HOVER · THR 55% · GEAR DOWN');
    expect(flightLines({ jet: true, altitude: 60, speed: 40, power: 0.3, gun: true, nozzle: 0.5, hover: false, gearUp: false, stall: true }).mode).toBe('STALL · NOZZLE 45° · THR 30% · GEAR DOWN');
  });

  it('counts the flares left', () => {
    const jet = flightLines({ jet: true, altitude: 120, speed: 80, power: 0.75, gun: true, nozzle: 0, hover: false, gearUp: true, flares: 28 });
    expect(jet.mode).toBe('WINGBORNE · THR 75% · GEAR UP · FLARES 28');
    expect(flightLines({ jet: false, altitude: 30, speed: 10, power: 1, gun: true, flares: 0 }).mode).toBe('ROTOR 100% · FLARES 0');
  });
});

describe('ammo readout', () => {
  it('shows the magazine size where reloads are free, the spare rounds where they are finite, and a nudge when dry', () => {
    expect(ammoLine(9, 12, undefined, 'SIDEARM')).toBe('<span>9</span>/ 12 SIDEARM');
    expect(ammoLine(9, 12, 36, 'SIDEARM')).toBe('<span>9</span>/ 36 SIDEARM');
    expect(ammoLine(0, 12, 0, 'SIDEARM')).toBe('<span>0</span>NO AMMO · BUY MORE SIDEARM');
  });
});

describe('helmLabel', () => {
  it('reads the telegraph, knots, rudder and water under the keel', () => {
    expect(helmLabel({ notch: 3, speed: 12, rudder: 0.343, keel: 14.2 })).toEqual({ text: 'AHEAD FULL · 23 KN · RUDDER 12° STBD · 14 M UNDER KEEL', level: 'ok' });
    expect(helmLabel({ notch: 0, speed: 0, rudder: 0, keel: 120 }).text).toBe('STOP · 0 KN · RUDDER AMIDSHIPS · DEEP WATER');
    expect(helmLabel({ notch: -1, speed: -3, rudder: -1, keel: 50 }).text).toBe('BACK HALF · 6 KN ASTERN · RUDDER 35° PORT · 50 M UNDER KEEL');
  });

  it('warns amber in shoal water and red as she is about to touch', () => {
    expect(helmLabel({ notch: 1, speed: 4, rudder: 0, keel: 2.4 })).toMatchObject({ level: 'low', text: expect.stringContaining('2.4 M UNDER KEEL') as string });
    expect(helmLabel({ notch: 1, speed: 4, rudder: 0, keel: 0.6 }).level).toBe('empty');
    expect(helmLabel({ notch: 1, speed: 4, rudder: 0, keel: -1 }).text).toContain('0.0 M UNDER KEEL');
  });
});

describe('mountLine', () => {
  it("reads the Phalanx's heat, its lock-out, and a 25 mm's name", () => {
    expect(mountLine({ name: 'Phalanx', heat: 0.4, locked: false })).toBe('PHALANX · HEAT 40%');
    expect(mountLine({ name: 'Phalanx', heat: 0.9, locked: true })).toBe('PHALANX OVERHEATED');
    expect(mountLine({ name: '25 mm port' })).toBe('25 MM PORT');
  });
});

describe('missileReadout', () => {
  it('reads out the mode, its rounds and what it needs', () => {
    expect(missileReadout({ mode: 0, rounds: 4, rearm: 0, range: 1840 }).line).toBe('LAND ATTACK 4 · 1.8 KM');
    expect(missileReadout({ mode: 0, rounds: 3, rearm: 0 }).line).toBe('LAND ATTACK 3 · OUT OF RANGE');
    expect(missileReadout({ mode: 1, rounds: 8, rearm: 0, lock: 0.5 }).line).toBe('ANTI-AIR 8 · LOCKING 50%');
    expect(missileReadout({ mode: 1, rounds: 8, rearm: 0, lock: 1 }).line).toBe('ANTI-AIR 8 · LOCKED');
    expect(missileReadout({ mode: 2, rounds: 0, rearm: 0.25 }).line).toBe('TORPEDO 0 · EMPTY: RE-ARM AT THE BUOY · RE-ARMING 25%');
    expect(missileReadout({ mode: 2, rounds: 6, rearm: 0, touch: true }).hint).toBe('FIRE: TORPEDO · RELOAD: MODE');
  });
});

describe('battery gun readout', () => {
  it('reads as a 3-inch with its 12-round rack, and the rack refill when empty', () => {
    expect(navalLine({ rounds: 11, load: 1, refill: 0, coastal: true })).toBe('3-INCH READY · 11/12');
    expect(navalLine({ rounds: 5, load: 0.4, refill: 0, coastal: true })).toBe('3-INCH LOADING · 5/12');
    expect(navalLine({ rounds: 0, load: 0, refill: 8.2, coastal: true })).toBe('RACK REFILL 9 S');
    expect(navalLine({ rounds: 17, load: 1, refill: 0 })).toBe('5-INCH READY · 17/20');
  });
});

describe('weapon panel with the rod out (#962)', () => {
  it('names the rod instead of the gun\'s ammo, and never shows it as out', () => {
    const rod = weaponPanel({ weapon: 1, ammo: 30, reserve: 0, reloading: false, rod: true });
    expect(rod.html).toContain('FISHING ROD');
    expect(rod.html).not.toContain('30');
    expect(rod.out).toBe(false);
    expect(weaponPanel({ weapon: 1, ammo: 30, reloading: false }).html).not.toContain('ROD');
  });
});
