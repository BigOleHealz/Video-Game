import { describe, expect, it } from 'vitest';
import { CAMP_BUYER, CAMP_DOCK, CAMP_SHACK, CAMP_STASH, CAMP_WRECK, atCampStash, campStand, campStatics, nearCamp, SHACK_FEET_Y, SHACK_FLOOR_Y, shackToWorld } from './glades-camp';
import { GLADE_HAMMOCK_LANDS } from './glades';
import { gladesBedY } from './glades-bank';
import { isleField, isleFieldAt } from '../viaduct-physics';
import { WATER_LEVEL } from '../water';

const gumbo = GLADE_HAMMOCK_LANDS.find((l) => /Gumbo/.test(l.name))!;
const ground = (x: number, z: number) => Math.max(gladesBedY(x, z), isleFieldAt(isleField(gumbo), x, z) ?? -9);

describe("the smuggler's camp", () => {
  it('stands its shack on the hammock, over the ground on stilts, and its dock out over the slough', () => {
    for (const [mx, mz] of [[-0.275, -0.265], [0.35, -0.265], [-0.275, 0.025], [0.25, 0.275], [0, 0]] as const) {
      const { x, z } = shackToWorld(mx, mz);
      expect(ground(x, z)).toBeGreaterThan(WATER_LEVEL + 0.5);
      // The stilts' feet (model SHACK_FEET_Y) within a hand of the ground.
      const feet = CAMP_SHACK.floor + CAMP_SHACK.scale * (SHACK_FEET_Y - SHACK_FLOOR_Y);
      expect(Math.abs(feet - ground(x, z))).toBeLessThan(0.4);
    }
    // The dock's end and the buyer's berth are in water an airboat floats in.
    expect(WATER_LEVEL - gladesBedY(CAMP_DOCK.east - 1, CAMP_DOCK.z)).toBeGreaterThan(0.5);
    expect(WATER_LEVEL - gladesBedY(CAMP_BUYER.x, CAMP_BUYER.z)).toBeGreaterThan(0.5);
    // Nowhere along it is the shore higher than the deck.
    for (let x = CAMP_DOCK.west; x < CAMP_DOCK.east; x += 0.5) expect(ground(x, CAMP_DOCK.z)).toBeLessThan(CAMP_DOCK.top);
  });

  it('walks up the front steps from the shore and in at the door, a step at a time', () => {
    const door = shackToWorld(0.164, 0.459);
    let y = ground(door.x + 0.1, door.z);
    for (let x = door.x - 0.05; x > shackToWorld(0, 0).x; x -= 0.05) {
      const top = campStand(x, door.z, y);
      expect(top, `at x ${x.toFixed(2)}`).toBeDefined();
      expect(top! - y).toBeLessThanOrEqual(0.4);
      y = top!;
    }
    expect(y).toBeCloseTo(CAMP_SHACK.floor, 5);
    // The doorway is open: no wall box across it at head height.
    const at = shackToWorld(0.164, 0.275);
    const blocked = campStatics().some((b) => !b.ground && Math.abs(at.x - b.x) <= b.hx && Math.abs(CAMP_SHACK.floor + 1 - b.y) <= b.hy && Math.abs(at.z - b.z) <= b.hz);
    expect(blocked).toBe(false);
    // And the dock's own deck from end to end.
    for (let x = CAMP_DOCK.west + 0.1; x < CAMP_DOCK.east; x += 0.5) expect(campStand(x, CAMP_DOCK.z, CAMP_DOCK.top)).toBe(CAMP_DOCK.top);
  });

  it('reaches the stash inside the shack only', () => {
    expect(atCampStash(CAMP_STASH.x + 0.8, CAMP_SHACK.floor, CAMP_STASH.z)).toBe(true);
    expect(campStand(CAMP_STASH.x, CAMP_STASH.z, CAMP_SHACK.floor)).toBe(CAMP_SHACK.floor);
    // Not from under the floor, or from outside the back wall.
    expect(atCampStash(CAMP_STASH.x, CAMP_SHACK.floor - 1.5, CAMP_STASH.z)).toBe(false);
    expect(atCampStash(CAMP_STASH.x, CAMP_SHACK.floor, CAMP_STASH.z + 2.5)).toBe(false);
  });

  it('puts the wreck in its deep hole, and keeps the plants off it all', () => {
    expect(WATER_LEVEL - gladesBedY(CAMP_WRECK.x, CAMP_WRECK.z)).toBeGreaterThan(2);
    const mid = shackToWorld(0, 0);
    expect(nearCamp(mid.x, mid.z, 0)).toBe(true);
    expect(nearCamp(CAMP_WRECK.x, CAMP_WRECK.z, 0)).toBe(true);
    expect(nearCamp(mid.x - 40, mid.z, 0)).toBe(false);
  });
});
