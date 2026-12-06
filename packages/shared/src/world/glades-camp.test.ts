import { describe, expect, it } from 'vitest';
import { CAMP_BUYER, CAMP_DOCK, CAMP_SHACK, CAMP_STASH, CAMP_WRECK, atCampStash, campStand, campStatics, nearCamp } from './glades-camp';
import { GLADE_HAMMOCK_LANDS } from './glades';
import { gladesBedY } from './glades-bank';
import { isleField, isleFieldAt } from '../viaduct-physics';
import { WATER_LEVEL } from '../water';

const gumbo = GLADE_HAMMOCK_LANDS.find((l) => /Gumbo/.test(l.name))!;
const ground = (x: number, z: number) => Math.max(gladesBedY(x, z), isleFieldAt(isleField(gumbo), x, z) ?? -9);

describe("the smuggler's camp", () => {
  it('stands its shack on the hammock, over the ground on stilts, and its dock out over the slough', () => {
    const s = CAMP_SHACK;
    for (const [x, z] of [[s.x - s.hx, s.z - s.hz], [s.x + s.hx, s.z + s.hz], [s.x, s.z]] as const) {
      expect(ground(x, z)).toBeGreaterThan(WATER_LEVEL + 0.5);
      expect(s.floor - ground(x, z)).toBeGreaterThan(0.6);
    }
    // The dock's end and the buyer's berth are in water an airboat floats in.
    expect(WATER_LEVEL - gladesBedY(CAMP_DOCK.east - 1, CAMP_DOCK.z)).toBeGreaterThan(0.5);
    expect(WATER_LEVEL - gladesBedY(CAMP_BUYER.x, CAMP_BUYER.z)).toBeGreaterThan(0.5);
    // Nowhere along it is the shore higher than the deck.
    for (let x = s.x + s.hx + s.porch + s.steps * 0.3; x < CAMP_DOCK.east; x += 0.5) expect(ground(x, CAMP_DOCK.z)).toBeLessThan(CAMP_DOCK.top);
  });

  it('walks from the dock up the steps into the shack, a step at a time', () => {
    let y = CAMP_DOCK.top;
    for (let x = CAMP_DOCK.east - 1; x > CAMP_SHACK.x; x -= 0.1) {
      const top = campStand(x, CAMP_DOCK.z, y);
      expect(top).toBeDefined();
      expect(top! - y).toBeLessThanOrEqual(0.4);
      y = top!;
    }
    expect(y).toBeCloseTo(CAMP_SHACK.floor, 5);
    expect(atCampStash(CAMP_STASH.x + 0.8, CAMP_SHACK.floor, CAMP_STASH.z)).toBe(true);
    // Not from under the floor, or from outside the back wall.
    expect(atCampStash(CAMP_STASH.x, CAMP_SHACK.floor - 1.5, CAMP_STASH.z)).toBe(false);
    expect(atCampStash(CAMP_STASH.x - 2.5, CAMP_SHACK.floor, CAMP_STASH.z)).toBe(false);
  });

  it('puts the wreck in its deep hole, and keeps the plants off it all', () => {
    expect(WATER_LEVEL - gladesBedY(CAMP_WRECK.x, CAMP_WRECK.z)).toBeGreaterThan(2);
    expect(nearCamp(CAMP_SHACK.x, CAMP_SHACK.z, 0)).toBe(true);
    expect(nearCamp(CAMP_WRECK.x, CAMP_WRECK.z, 0)).toBe(true);
    expect(nearCamp(CAMP_SHACK.x - 40, CAMP_SHACK.z, 0)).toBe(false);
    // The doorway is open: no wall box across it at head height.
    const door = { x: CAMP_SHACK.x + CAMP_SHACK.hx, y: CAMP_SHACK.floor + 1, z: CAMP_SHACK.z };
    const blocked = campStatics().some((b) => !b.ground && Math.abs(door.x - b.x) <= b.hx + 0.01 && Math.abs(door.y - b.y) <= b.hy && Math.abs(door.z - b.z) <= b.hz);
    expect(blocked).toBe(false);
  });
});
