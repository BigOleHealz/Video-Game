import { describe, expect, it } from 'vitest';
import { crosshairShown, fuelLabel } from './hud';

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
