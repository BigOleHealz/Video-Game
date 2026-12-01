import { describe, expect, it } from 'vitest';
import { crosshairShown, flightLines, fuelLabel } from './hud';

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
    expect(heli.keys).toContain('RMB rockets');
    expect(flightLines({ jet: false, altitude: 0, speed: 0, power: 0.4, gun: false }).keys).not.toContain('rockets');
    expect(flightLines({ jet: true, altitude: 120, speed: 80, power: 0.75, gun: true, nozzle: 0, hover: false, gearUp: true }).mode).toBe('WINGBORNE · THR 75% · GEAR UP');
    expect(flightLines({ jet: true, altitude: 5, speed: 2, power: 0.55, gun: true, nozzle: 1, hover: true, gearUp: false }).mode).toBe('HOVER · THR 55% · GEAR DOWN');
    expect(flightLines({ jet: true, altitude: 60, speed: 40, power: 0.3, gun: true, nozzle: 0.5, hover: false, gearUp: false, stall: true }).mode).toBe('STALL · NOZZLE 45° · THR 30% · GEAR DOWN');
  });

  it('counts the flares left and lists X for them, and tells a pilot on the runway how to take off', () => {
    const jet = flightLines({ jet: true, altitude: 120, speed: 80, power: 0.75, gun: true, nozzle: 0, hover: false, gearUp: true, flares: 28 });
    expect(jet.mode).toBe('WINGBORNE · THR 75% · GEAR UP · FLARES 28');
    expect(jet.keys).toContain('X flares');
    expect(flightLines({ jet: false, altitude: 30, speed: 10, power: 1, gun: true, flares: 0 }).mode).toBe('ROTOR 100% · FLARES 0');
    const rolling = flightLines({ jet: true, altitude: 0, speed: 0, power: 0, gun: true, nozzle: 0, hover: false, gearUp: false, flares: 32, ground: true });
    expect(rolling.keys).toContain('W throttle');
    expect(rolling.keys).toContain('to rotate at 223 km/h');
  });
});
