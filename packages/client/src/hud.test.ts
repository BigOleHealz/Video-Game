import { describe, expect, it } from 'vitest';
import { fuelLabel } from './hud';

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
