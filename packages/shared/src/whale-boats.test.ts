import { describe, expect, it } from 'vitest';
import { VehicleModel, createBoat } from './boat';
import { WATER_LEVEL } from './water';
import { WHALE_HULL_DEPTH, shoveBoatFromWhales } from './whale-boats';
import { humpbackPose, spermWhalePose, type WhalePose } from './whales';

/** The first second at or after `from` when the pose is (or isn't) at the surface. */
function find(pose: (s: number) => WhalePose, surfaced: boolean, from = 0): number {
  for (let s = from; s < from + 5000; s += 1) {
    const w = pose(s);
    if (w.present && w.y >= WATER_LEVEL - WHALE_HULL_DEPTH === surfaced) return s;
  }
  throw new Error('no such time');
}

describe('whales and boats', () => {
  it('pushes a speedboat out of a surfaced humpback and slows it', () => {
    const s = find((t) => humpbackPose(0, t), true);
    const w = humpbackPose(0, s);
    const boat = createBoat(1, w.x + 0.5, w.z + 0.3, 0, VehicleModel.Speedboat);
    boat.speed = 20;
    expect(shoveBoatFromWhales(boat, s)).toBe(true);
    expect(boat.speed).toBe(10);
    expect(Math.hypot(boat.x - w.x, boat.z - w.z)).toBeGreaterThan(0.11 * w.length);
    // Pushed clear: a second check finds nothing.
    expect(shoveBoatFromWhales(boat, s)).toBe(false);
  });

  it('lets boats pass over a diving whale', () => {
    const s = find((t) => humpbackPose(0, t), false);
    const w = humpbackPose(0, s);
    const boat = createBoat(1, w.x, w.z, 0, VehicleModel.Speedboat);
    expect(shoveBoatFromWhales(boat, s)).toBe(false);
    expect(boat.x).toBe(w.x);
  });

  it('blocks along the body, not just at the middle', () => {
    const s = find(spermWhalePose, true);
    const w = spermWhalePose(s);
    const fx = -Math.sin(w.yaw);
    const fz = -Math.cos(w.yaw);
    // A jet ski right over the head, a third of the way forward.
    const boat = createBoat(1, w.x + fx * w.length * 0.3, w.z + fz * w.length * 0.3, 0, VehicleModel.JetSki);
    expect(shoveBoatFromWhales(boat, s)).toBe(true);
  });

  it('ignores boats far from the whales, the destroyer and the sub', () => {
    expect(shoveBoatFromWhales(createBoat(1, 0, 0, 0), 100)).toBe(false);
    const s = find((t) => humpbackPose(0, t), true);
    const w = humpbackPose(0, s);
    expect(shoveBoatFromWhales(createBoat(1, w.x, w.z, 0, VehicleModel.Destroyer), s)).toBe(false);
    expect(shoveBoatFromWhales(createBoat(1, w.x, w.z, 0, VehicleModel.Sub), s)).toBe(false);
  });
});
