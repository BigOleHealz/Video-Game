import { describe, expect, it } from 'vitest';
import { rotorBlur } from './aircraft-view';

// #948: at full power the rotor read as four crisp, still blades (a frame can't catch a real rotor), and the blur disc
// was too faint to see. The blur now takes over from the blades as the rotor comes up to speed.
describe('rotor blur', () => {
  it('is off idling and parked, full well before full power, and only ever grows with rotor speed', () => {
    expect(rotorBlur(0)).toBe(0);
    expect(rotorBlur(0.3)).toBe(0);
    expect(rotorBlur(0.8)).toBeCloseTo(0.8);
    expect(rotorBlur(1)).toBeCloseTo(0.8);
    let last = 0;
    for (let r = 0; r <= 1; r += 0.05) {
      expect(rotorBlur(r)).toBeGreaterThanOrEqual(last);
      last = rotorBlur(r);
    }
  });
});
