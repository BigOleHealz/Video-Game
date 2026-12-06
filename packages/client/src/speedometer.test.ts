import { describe, expect, it } from 'vitest';
import { CHEETAH, HUMVEE_SPEC, JET_SKI, PALOMA, SPEEDBOAT, SUB, TANK_AHEAD } from '@game/shared';
import { arcPath, dialMax, dialTicks, PHONE_GAUGE, speedReadout } from './speedometer';

describe('speedometer', () => {
  it('reads mph and km/h from m/s', () => {
    expect(speedReadout(89.4, CHEETAH.maxSpeed, 'mph').value).toBe(200);
    expect(speedReadout(27.78, CHEETAH.maxSpeed, 'kmh').value).toBe(100);
  });

  it('reads reverse as a positive speed and a creep under half a unit as 0', () => {
    expect(speedReadout(-4.47, 20, 'mph').value).toBe(10);
    expect(speedReadout(0.2, 20, 'mph').value).toBe(0);
  });

  it('ends the dial just past the top speed, on a step of 20', () => {
    expect(dialMax(CHEETAH.maxSpeed, 'mph')).toBe(220);
    expect(dialMax(CHEETAH.maxSpeed, 'kmh')).toBe(360);
    for (const top of [CHEETAH.maxSpeed, HUMVEE_SPEC.maxSpeed, TANK_AHEAD, PALOMA.ahead, JET_SKI.ahead, SPEEDBOAT.ahead, SUB.ahead]) {
      for (const unit of ['mph', 'kmh'] as const) {
        const max = dialMax(top, unit);
        expect(max).toBeGreaterThanOrEqual(40);
        // The top speed fits on the dial, and the needle never runs past its end.
        expect(speedReadout(top, top, unit).share).toBeLessThan(1);
        expect(speedReadout(top * 3, top, unit).share).toBe(1);
      }
    }
  });

  it('puts a tick at 0 and at the end of every dial', () => {
    for (const max of [40, 60, 120, 220, 360]) {
      const ticks = dialTicks(max);
      expect(ticks[0]).toBe(0);
      expect(ticks.length).toBeGreaterThan(2);
      expect(ticks.length).toBeLessThanOrEqual(12);
      expect(ticks.at(-1)).toBe(max);
    }
  });

  it('draws nothing at rest and a large arc past half way', () => {
    expect(arcPath(0)).toBe('');
    expect(arcPath(0.3)).toContain(' 0 0 1 ');
    expect(arcPath(0.9)).toContain(' 0 1 1 ');
  });
});

describe('the speedometer on a phone', () => {
  it('sits clear of the minimap, the top bar and the fuel line, on small and large phones', () => {
    for (const h of [320, 342, 375, 430]) {
      const top = h - PHONE_GAUGE.b - PHONE_GAUGE.s;
      // The minimap (about 110 px) is to its left; the menu and room pills end about 55 px down.
      expect(PHONE_GAUGE.l).toBeGreaterThanOrEqual(120);
      expect(top).toBeGreaterThan(60);
    }
    // The fuel or pump line's top (hud.ts, phone: 160 px up, about 15 px tall) is below it.
    expect(PHONE_GAUGE.b).toBeGreaterThan(160 + 15);
  });
});
