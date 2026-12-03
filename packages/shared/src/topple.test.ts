import { describe, expect, it } from 'vitest';
import { TICK_HZ } from './constants';
import { TOPPLE_LEAN, toppleAngle, toppleBlock, toppleCorners, toppleField, toppleLandTicks, toppleLanding, toppleMove, toppleStop, type ToppleBlock } from './topple';
import type { Footprint } from './world/block';

const tower: Footprint = { id: 't', x: 0, z: 0, w: 16, d: 16, h: 20, kind: 'tower' };
const storeys = { ground: 4, floors: 5, floorHeight: 3.2, parapet: 0, roof: 20 };

describe('topple', () => {
  it('hinges on the weak side’s foot at the failed storey’s floor', () => {
    const b = toppleBlock(tower, storeys, 0, 0);
    expect(b).toMatchObject({ hinge: 8, y0: 0, width: 16, height: 20, v0: -8, v1: 8 });
    const up = toppleBlock(tower, storeys, 2, 3);
    expect(up).toMatchObject({ hinge: -8, y0: 4 + 3.2, width: 16 });
    expect(up.height).toBeCloseTo(20 - 7.2, 6);
    // Upright, its corners are the block itself.
    expect(toppleCorners(b, 0).map(([u, y]) => [Math.round(u), Math.round(y)])).toEqual([[0, 0], [-16, 0], [-16, 20], [0, 20]]);
  });

  it('lies flat on open ground, swings on down past flat when hinged high, and stops on a building in the way', () => {
    const ground = toppleBlock(tower, storeys, 0, 0);
    expect(toppleStop(ground, [])).toEqual({ stop: 90, hit: -1, through: [] });
    const high = toppleBlock(tower, storeys, 2, 0);
    const swing = toppleStop(high, []).stop;
    expect(swing).toBeGreaterThan(90);
    // Its top comes down on the street there.
    const top = toppleCorners(high, (swing * Math.PI) / 180)[3]!;
    expect(top[1]).toBeLessThan(0.5);
    // A 12 m building across a 10 m street in the way: it lands on that one's roof, sooner.
    const across = { x0: 18, x1: 34, z0: -8, z1: 8, top: 12 };
    const hit = toppleStop(ground, [across]);
    expect(hit.hit).toBe(0);
    expect(hit.stop).toBeLessThan(90);
    expect(hit.stop).toBeGreaterThan(30);
    // A low shop in the way is smashed through: it lies flat, and says when it went through it.
    const shop = toppleStop(ground, [{ ...across, x1: 24, top: 6, soft: true }]);
    expect(shop.stop).toBe(90);
    expect(shop.through).toHaveLength(1);
    expect(shop.through[0]!.index).toBe(0);
    expect(shop.through[0]!.deg).toBeGreaterThan(30);
    expect(shop.through[0]!.deg).toBeLessThan(90);
    // Not one beside the line it falls on, nor one behind it.
    expect(toppleStop(ground, [{ x0: 18, x1: 34, z0: 9, z1: 30, top: 40 }, { x0: -40, x1: -10, z0: -8, z1: 8, top: 40 }]).hit).toBe(-1);
  });

  it('falls like a felled tree: slow to start, a few seconds for a tower, reaching its stop when it lands', () => {
    const b = toppleBlock(tower, storeys, 0, 0);
    const ticks = toppleLandTicks(b.height, 90);
    expect(ticks / TICK_HZ).toBeGreaterThan(2);
    expect(ticks / TICK_HZ).toBeLessThan(6);
    expect(toppleAngle(b.height, 0, 90)).toBeCloseTo(TOPPLE_LEAN, 6);
    let last = 0;
    for (let t = 0; t <= ticks; t += 5) {
      const a = toppleAngle(b.height, t, 90);
      expect(a).toBeGreaterThanOrEqual(last);
      last = a;
    }
    // A third of the way in it has barely moved; at the end it is down.
    expect(toppleAngle(b.height, Math.floor(ticks / 3), 90)).toBeLessThan(0.35);
    expect(toppleAngle(b.height, ticks, 90)).toBeCloseTo(Math.PI / 2, 6);
    // A point of the block turns with it: the top of the far wall ends up out along the fall, at the ground.
    const top = toppleMove(b, Math.PI / 2, 8, 20, 3);
    expect(top.x).toBeCloseTo(28, 6);
    expect(top.y).toBeCloseTo(0, 6);
    expect(top.z).toBe(3);
    // A taller one takes longer.
    expect(toppleLandTicks(60, 90)).toBeGreaterThan(ticks);
  });

  it('lands along the line it fell, and leaves a field from the footprint out to where its top came down', () => {
    const b: ToppleBlock = toppleBlock(tower, storeys, 0, 2);
    const spots = toppleLanding(b, 90);
    // Along +z, past the hinge, out to about its height.
    expect(Math.min(...spots.map((s) => s.z))).toBeGreaterThanOrEqual(8 - 1e-6);
    expect(Math.max(...spots.map((s) => s.z))).toBeCloseTo(28, 0);
    expect(spots.every((s) => s.x >= -8 && s.x <= 8 && s.y >= 0)).toBe(true);
    const f = toppleField(b, 90);
    expect(f.z - f.hz - f.spread).toBeLessThan(0.5);
    expect(f.z + f.hz + f.spread).toBeGreaterThan(26);
    expect(f.h).toBeGreaterThanOrEqual(1);
    expect(f.h).toBeLessThanOrEqual(4);
    expect(Math.abs(f.x)).toBeLessThan(1e-6);
  });
});
