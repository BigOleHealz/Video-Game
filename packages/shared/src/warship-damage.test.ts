import { describe, expect, it } from 'vitest';
import { WATER_LEVEL } from './water';
import { DESTROYER_KEEL } from './warship';
import { destroyerHullDistance, FLOOD_BOW, FLOOD_MID, FLOOD_PORT, FLOOD_STARBOARD, FLOOD_STERN, floodAfterHit, floodAttitude, floodSpeedFactor, hullZone, SHIP_SINK_TICKS, sinkPose } from './warship-damage';

// Facing west (-X), as at her anchorage: forward is -X, starboard is -Z (north).
const ship = { x: 0, y: WATER_LEVEL, z: 0, yaw: Math.PI / 2 };

describe('warship damage', () => {
  it('measures a blast to her steel, not her middle', () => {
    expect(destroyerHullDistance(ship, -70, 3, -10.4)).toBe(0);
    expect(destroyerHullDistance(ship, 0, 3, -15.4)).toBeCloseTo(5, 5);
    expect(destroyerHullDistance(ship, -100, 3, 0)).toBeCloseTo(24, 5);
    // The bridge stands high amidships; the foredeck doesn't.
    expect(destroyerHullDistance(ship, -22, 25, 0)).toBe(0);
    expect(destroyerHullDistance(ship, -60, 25, 0)).toBeGreaterThan(10);
  });

  it('floods the zone and side a hit lands on, and spreads a hit with no point along her keel', () => {
    expect(hullZone(ship, -60, 0)).toBe(FLOOD_BOW);
    expect(hullZone(ship, 0, 0)).toBe(FLOOD_MID);
    expect(hullZone(ship, 60, 0)).toBe(FLOOD_STERN);
    const bowHit = floodAfterHit(ship, 250 / 15, 250, { x: -60, z: -10 });
    expect(bowHit[FLOOD_BOW]).toBeGreaterThan(0);
    expect(bowHit[FLOOD_STARBOARD]).toBeGreaterThan(0);
    expect(bowHit[FLOOD_STERN]).toBe(0);
    expect(bowHit[FLOOD_PORT]).toBe(0);
    const spread = floodAfterHit(ship, 30, 250);
    expect(spread[FLOOD_BOW]).toBe(spread[FLOOD_STERN]);
    expect(spread[FLOOD_STARBOARD]).toBe(0);
  });

  it('trims her by the flooded end and lists her to the flooded side, and slows her', () => {
    const lean = floodAttitude([255, 0, 0, 0, 255]);
    expect(lean.pitch).toBeGreaterThan(0);
    expect(lean.roll).toBeGreaterThan(0);
    expect(floodAttitude(undefined)).toEqual({ pitch: 0, roll: 0 });
    expect(floodSpeedFactor([255, 255, 255, 0, 0])).toBe(0.4);
  });

  it('settles, rolls and slides under, and rests on the bottom heeled over', () => {
    const flood = [255, 128, 0, 0, 255];
    const floor = -50;
    const start = sinkPose(0, flood, floor);
    expect(start.y).toBeCloseTo(WATER_LEVEL, 5);
    const settled = sinkPose(SHIP_SINK_TICKS * 0.7, flood, floor);
    expect(settled.y).toBeLessThan(WATER_LEVEL - 5);
    expect(settled.y).toBeGreaterThan(WATER_LEVEL - 12);
    const rest = sinkPose(SHIP_SINK_TICKS, flood, floor);
    expect(rest.y).toBeCloseTo(floor + DESTROYER_KEEL * 0.8, 5);
    expect(rest.roll).toBeGreaterThan(0.3);
    expect(rest.pitch).toBeGreaterThan(0);
    for (let t = 0; t <= SHIP_SINK_TICKS; t += 30) {
      const p = sinkPose(t, flood, floor);
      expect(Number.isFinite(p.y) && Number.isFinite(p.pitch) && Number.isFinite(p.roll)).toBe(true);
      expect(p.y).toBeLessThanOrEqual(WATER_LEVEL + 1e-9);
    }
  });
});
