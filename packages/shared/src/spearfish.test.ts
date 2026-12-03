import { describe, expect, it } from 'vitest';
import { openWater } from './marine';
import {
  bountyKind,
  BOUNTY_TICKS,
  catchCash,
  catchPoints,
  FISH,
  FISH_TOTAL,
  FishKind,
  fishContact,
  fishKey,
  fishOf,
  fishById,
  fishPose,
  fishWeightKg,
  liveStartle,
  SCHOOLS,
  STARTLE_TICKS,
  streakMultiplier,
} from './spearfish';
import { deepSeabedY, outsideShelf, WATER_LEVEL } from './water';
import { CITY } from './world/city';

describe('spearfish schools', () => {
  it('keeps every fish in open water, clear of the seabed, for five minutes', () => {
    for (let s = 0; s < SCHOOLS.length; s++) {
      const school = SCHOOLS[s]!;
      for (let i = 0; i < school.count; i++) {
        for (let sec = 0; sec < 300; sec += 0.5) {
          for (const startle of [null, { tick: Math.round(sec * 30) - 30, x: school.x + 2, z: school.z }]) {
            const p = fishPose(school, i, sec, startle);
            const where = `school ${s} fish ${i} at ${sec}s`;
            expect(openWater(CITY.lands, p.x, p.z, p.depth + 0.6, 0.5), where).toBe(true);
            expect(p.depth, where).toBeGreaterThan(0.4);
          }
        }
      }
    }
  });

  it('poses are a pure function of time and startle', () => {
    const a = fishPose(SCHOOLS[2]!, 3, 41.7, { tick: 1240, x: 120, z: -458 });
    const b = fishPose(SCHOOLS[2]!, 3, 41.7, { tick: 1240, x: 120, z: -458 });
    expect(a).toEqual(b);
  });

  it('a startle pushes fish away and wears off', () => {
    const school = SCHOOLS[1]!;
    const calm = fishPose(school, 0, 20);
    const st = { tick: 20 * 30 - 15, x: calm.x - 1, z: calm.z };
    const scared = fishPose(school, 0, 20, st);
    expect(Math.hypot(scared.x - st.x, scared.z - st.z)).toBeGreaterThan(Math.hypot(calm.x - st.x, calm.z - st.z));
    expect(liveStartle(st, st.tick + STARTLE_TICKS - 1)).toBe(st);
    expect(liveStartle(st, st.tick + STARTLE_TICKS)).toBeNull();
    expect(fishPose(school, 0, 20 + 5, st)).toEqual(fishPose(school, 0, 25));
  });

  it('fish keys round-trip', () => {
    let k = 0;
    for (let s = 0; s < SCHOOLS.length; s++) {
      for (let i = 0; i < SCHOOLS[s]!.count; i++, k++) {
        expect(fishKey(s, i)).toBe(k);
        expect(fishOf(k)).toEqual({ school: s, fish: i });
      }
    }
    expect(k).toBe(FISH_TOTAL);
    expect(fishOf(FISH_TOTAL)).toBeNull();
    expect(fishOf(-1)).toBeNull();
    expect(fishOf(1.5)).toBeNull();
  });
});

describe('fish species', () => {
  it('lists every kind once, in order, with unique ids and sensible ranges', () => {
    expect(FISH.length).toBe(Object.keys(FishKind).length);
    expect(new Set(FISH.map((f) => f.id)).size).toBe(FISH.length);
    for (const f of FISH) {
      expect(f.depth[0], f.id).toBeLessThan(f.depth[1]);
      expect(f.sizeCm[0], f.id).toBeLessThan(f.sizeCm[1]);
      // A school's fish (0.84..1.08 of the body length) sit inside the species' size range.
      expect(f.length * 100 * 0.84, f.id).toBeGreaterThanOrEqual(f.sizeCm[0]);
      expect(f.length * 100 * 1.08, f.id).toBeLessThanOrEqual(f.sizeCm[1]);
      expect(fishById(f.id)).toBe(f);
    }
  });

  it('weighs fish by length, heavier the longer, and a big yellowfin in the right range', () => {
    expect(fishWeightKg(FishKind.YellowfinTuna, 150)).toBeGreaterThan(50);
    expect(fishWeightKg(FishKind.YellowfinTuna, 150)).toBeLessThan(80);
    expect(fishWeightKg(FishKind.Marlin, 300)).toBeGreaterThan(120);
    expect(fishWeightKg(FishKind.Marlin, 300)).toBeLessThan(250);
    for (const f of FISH) expect(fishWeightKg(FISH.indexOf(f) as FishKind, f.sizeCm[1])).toBeGreaterThan(fishWeightKg(FISH.indexOf(f) as FishKind, f.sizeCm[0]));
  });

  it('puts pelagics past the drop-off and reef fish in the bay', () => {
    for (const s of SCHOOLS) {
      const f = FISH[s.kind]!;
      if (s.kind === FishKind.YellowfinTuna || s.kind === FishKind.BluefinTuna || s.kind === FishKind.Marlin) {
        // Open sea: past the plateau's rim, in water deeper than the fish swim.
        expect(outsideShelf(s.x, s.z), `${f.id} school at ${s.x}, ${s.z}`).toBeGreaterThan(25);
        expect(s.depth, f.id).toBeGreaterThanOrEqual(f.depth[0]);
      } else {
        expect(outsideShelf(s.x, s.z), `${f.id} school at ${s.x}, ${s.z}`).toBeLessThan(25);
      }
      expect(s.depth + 0.6 + 0.5, f.id).toBeLessThan(-deepSeabedY(s.x, s.z) + WATER_LEVEL);
    }
  });

  it('keeps fish keys and the spear message inside a byte', () => {
    expect(FISH_TOTAL).toBeLessThanOrEqual(255);
    expect(SCHOOLS.length).toBeLessThanOrEqual(255);
  });
});

describe('spear contact', () => {
  const pose = { x: 0, z: 0, depth: 1.5, yaw: 0.7, roll: 0, scale: 1 };
  const y = WATER_LEVEL - 1.5;
  it('hits a fish dead ahead at about its distance', () => {
    const t = fishContact(0, y, 5, 0, 0, -1, pose, FishKind.Coral);
    expect(t).toBeGreaterThan(4);
    expect(t).toBeLessThan(5);
  });
  it('misses one behind, beside, or around the start', () => {
    expect(fishContact(0, y, 5, 0, 0, 1, pose, FishKind.Coral)).toBe(Infinity);
    expect(fishContact(2, y, 5, 0, 0, -1, pose, FishKind.Coral)).toBe(Infinity);
    expect(fishContact(0, y, 0, 0, 0, -1, pose, FishKind.Coral)).toBe(Infinity);
  });
  it('a long barracuda is easier to hit end-on along its length than across', () => {
    const along = { ...pose, yaw: 0 };
    // Ray across x at z = 0.5: inside the barracuda's half-length (0.75) but beyond a coral fish's (0.44).
    expect(fishContact(-5, y, 0.5, 1, 0, 0, along, FishKind.Barracuda)).toBeLessThan(Infinity);
    expect(fishContact(-5, y, 0.5, 1, 0, 0, along, FishKind.Coral)).toBe(Infinity);
  });
});

describe('spearfish scoring', () => {
  it('streak, trophy and bounty multiply', () => {
    expect(streakMultiplier(0)).toBe(1);
    expect(streakMultiplier(1)).toBe(1);
    expect(streakMultiplier(3)).toBe(1.5);
    expect(streakMultiplier(99)).toBe(2);
    expect(catchPoints(FishKind.Coral, 50, false, 1, false)).toBe(50);
    expect(catchPoints(FishKind.Barracuda, 120, true, 5, true)).toBe(Math.round(120 * FISH[2]!.value * 1.5 * 2 * 2));
    expect(catchCash(3)).toBe(1);
    expect(catchCash(250)).toBe(25);
  });
  it('the bounty rotates through every species', () => {
    expect(bountyKind(0)).toBe(0);
    expect(bountyKind(BOUNTY_TICKS)).toBe(1);
    expect(bountyKind(BOUNTY_TICKS * 2 + 5)).toBe(2);
    expect(bountyKind(BOUNTY_TICKS * FISH.length)).toBe(0);
    expect(bountyKind(BOUNTY_TICKS * (FISH.length - 1))).toBe(FISH.length - 1);
    expect(bountyKind(-50)).toBe(0);
  });
});
