import { describe, expect, it } from 'vitest';
import { REEF_SITES, reefSpurs } from '../reefs';
import { WATER_LEVEL } from '../water';
import { cayBankY } from './cay-bank';
import { cayInland, PALM_CAY } from './cays';
import { palmShallowStones } from './palm-cay-shallows';
import { STONE_SIZE, turtleReefStones } from './turtle-rocks';

const site = (name: string) => REEF_SITES.find((r) => r.name === name)!;

describe("Palm Cay's shallows", () => {
  it('lifts the cove to a sand flat a couple of metres down, deep enough for boats at the jetty', () => {
    const l = PALM_CAY.landing;
    // The jetty's seaward end, and the middle of the cove.
    for (const [x, z] of [[l.x - l.length, l.z], [1046, -312], [1030, -354]] as const) {
      const depth = WATER_LEVEL - cayBankY(x, z);
      expect(depth).toBeGreaterThan(1.5);
      expect(depth).toBeLessThan(3.2);
    }
    // Out past the cove's mouth the bank's 9 m is back.
    expect(WATER_LEVEL - cayBankY(880, -312)).toBeGreaterThan(7);
  });

  it('grows the reef on its own flat off the north shore, out in the water', () => {
    const reef = site('Palm Cay reef');
    expect(reef.snorkel).toBe(true);
    for (const sp of reefSpurs(reef)) {
      for (const [x, z] of [sp.a, sp.b]) {
        expect(cayInland(PALM_CAY, x, z)).toBeLessThan(-1);
        const depth = WATER_LEVEL - cayBankY(x, z);
        expect(depth).toBeGreaterThan(1.8);
        expect(depth).toBeLessThan(5);
      }
    }
  });

  it("keeps the cove's coral heads out of the boats' way in to the jetty", () => {
    const heads = site('Palm Cay cove heads');
    const l = PALM_CAY.landing;
    // The approach runs west from the jetty along its line.
    expect(Math.abs(heads.z - l.z) - heads.radius).toBeGreaterThan(25);
  });

  it("leaves Turtle Rocks' reef stones on Turtle Rocks", () => {
    const t = site('Turtle Rocks reef');
    for (const s of turtleReefStones()) expect(Math.hypot(s.x - t.x, s.z - t.z)).toBeLessThan(t.radius + 20);
  });

  it('keeps every stone under the water, off the land', () => {
    const stones = palmShallowStones();
    expect(stones.length).toBeGreaterThan(40);
    expect(stones.length).toBeLessThan(110);
    for (const s of stones) {
      expect(s.y + STONE_SIZE[s.kind]!.h * s.scale).toBeLessThan(WATER_LEVEL - 0.3);
      expect(cayInland(PALM_CAY, s.x, s.z)).toBeLessThan(0);
    }
  });
});
