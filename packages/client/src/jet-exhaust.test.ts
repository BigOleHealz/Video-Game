import { describe, expect, it } from 'vitest';
import { exhaustLook } from './jet-exhaust';

describe('jet exhaust look', () => {
  it('is out with the engine off', () => {
    expect(exhaustLook(1, 0, false)).toEqual({ heat: 0, dry: 0, burner: 0, length: 0, haze: 0 });
  });

  it('only shimmers at idle', () => {
    const idle = exhaustLook(0, 0, true);
    expect(idle.heat).toBeGreaterThan(0.3);
    expect(idle.dry).toBe(0);
    expect(idle.burner).toBe(0);
  });

  it('lights the burner over the last fifth of the throttle, wing-borne only', () => {
    expect(exhaustLook(0.75, 0, true).burner).toBe(0);
    expect(exhaustLook(1, 0, true).burner).toBe(1);
    // In the hover the F-35B has no reheat: a dry plume pointing down and a long column of hot air.
    const hover = exhaustLook(1, 1, true);
    expect(hover.burner).toBe(0);
    expect(hover.dry).toBe(1);
    expect(hover.haze).toBeGreaterThan(exhaustLook(1, 0, true).haze);
  });

  it('grows with the throttle', () => {
    let last = exhaustLook(0, 0, true);
    for (let t = 0.1; t <= 1.001; t += 0.1) {
      const l = exhaustLook(t, 0, true);
      expect(l.length).toBeGreaterThan(last.length);
      expect(l.heat).toBeGreaterThanOrEqual(last.heat);
      last = l;
    }
    expect(last.length).toBeLessThan(10);
  });
});
