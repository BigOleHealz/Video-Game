import { describe, expect, it } from 'vitest';
import { bearingOffBow, NAV_LIGHTS, navLightSeen } from './warship-lights';

const light = (name: string) => NAV_LIGHTS.find((l) => l.name === name)!;
const DEG = Math.PI / 180;

describe("the destroyer's navigation lights", () => {
  it('measures bearings off her bow clockwise to starboard', () => {
    // Heading yaw 0: bow at -z, starboard at +x.
    expect(bearingOffBow(0, 0, 0, 0, -100)).toBeCloseTo(0, 6);
    expect(bearingOffBow(0, 0, 0, 100, 0)).toBeCloseTo(Math.PI / 2, 6);
    expect(bearingOffBow(0, 0, 0, -100, 0)).toBeCloseTo(-Math.PI / 2, 6);
    // At her anchorage heading (pi/2: bow -x, starboard -z).
    expect(bearingOffBow(3300, 270, Math.PI / 2, 3300, 100)).toBeCloseTo(Math.PI / 2, 6);
  });

  it('shows each sidelight only on its own side, the masthead ahead and the stern light astern', () => {
    expect(navLightSeen(light('port'), -45 * DEG)).toBe(true);
    expect(navLightSeen(light('port'), 45 * DEG)).toBe(false);
    expect(navLightSeen(light('starboard'), 45 * DEG)).toBe(true);
    expect(navLightSeen(light('starboard'), -45 * DEG)).toBe(false);
    // Dead ahead both sidelights and the masthead; 22.5 degrees abaft the beam is their limit.
    expect(navLightSeen(light('masthead'), 0)).toBe(true);
    expect(navLightSeen(light('masthead'), 110 * DEG)).toBe(true);
    expect(navLightSeen(light('masthead'), 120 * DEG)).toBe(false);
    expect(navLightSeen(light('stern'), Math.PI)).toBe(true);
    expect(navLightSeen(light('stern'), -170 * DEG)).toBe(true);
    expect(navLightSeen(light('stern'), 100 * DEG)).toBe(false);
    // Anchor lights all round.
    expect(navLightSeen(light('anchor-fore'), 2)).toBe(true);
  });

  it('puts red to port and green to starboard', () => {
    expect(light('port').at[0]).toBeLessThan(0);
    expect(light('port').colour[0]).toBeGreaterThan(light('port').colour[1]);
    expect(light('starboard').at[0]).toBeGreaterThan(0);
    expect(light('starboard').colour[1]).toBeGreaterThan(light('starboard').colour[0]);
  });
});
