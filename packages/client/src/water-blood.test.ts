import { describe, expect, it } from 'vitest';
import { SpearHit, type SpearShot } from '@game/shared';
import { SPEAR_SPEED } from './speargun';
import { TRAIL_EVERY, TRAIL_SECONDS, WaterBlood, type Animal } from './water-blood';

const shot = (hit: SpearHit, length = 10): SpearShot => ({ shooter: 1, tick: 0, from: [0, -3, 0], to: [0, -3, -length], hit, target: 0, parry: false });

function record(scale: number | null = 1) {
  const puffs: { x: number; z: number; amount: number }[] = [];
  const blood = new WaterBlood((x, _y, z, amount) => puffs.push({ x, z, amount }), scale);
  return { blood, puffs };
}

describe('WaterBlood', () => {
  it('blooms where the spear stopped, once the shaft gets there', () => {
    const { blood, puffs } = record();
    blood.shot(shot(SpearHit.Fish, 10));
    blood.update(10 / SPEAR_SPEED - 0.05, []);
    expect(puffs).toEqual([]);
    blood.update(0.1, []);
    expect(puffs).toHaveLength(1);
    expect(puffs[0]!.z).toBe(-10);
  });

  it('leaves a bigger cloud on an animal, then a trail behind it as it swims off', () => {
    const { blood, puffs } = record();
    const manatee: Animal = { id: 7, x: 0.5, y: -3, z: -10 };
    blood.shot(shot(SpearHit.Animal));
    blood.update(1, [manatee]);
    expect(puffs[0]!.amount).toBeGreaterThan(0.6);
    expect(blood.trailing).toBe(1);
    // It swims off: the trail follows it.
    for (let t = 0; t < 3; t += 0.05) {
      manatee.x += 0.05;
      blood.update(0.05, [manatee]);
    }
    const trail = puffs.slice(1);
    expect(trail.length).toBeGreaterThanOrEqual(Math.floor(3 / TRAIL_EVERY) - 1);
    expect(trail.at(-1)!.x).toBeGreaterThan(trail[0]!.x);
    for (let t = 0; t < TRAIL_SECONDS; t += 0.1) blood.update(0.1, [manatee]);
    expect(blood.trailing).toBe(0);
  });

  it('draws nothing for a miss, and nothing at all with gore off', () => {
    const miss = record();
    miss.blood.shot(shot(SpearHit.Miss));
    miss.blood.update(2, []);
    expect(miss.puffs).toEqual([]);
    const off = record(null);
    off.blood.shot(shot(SpearHit.Animal));
    off.blood.update(2, [{ id: 1, x: 0, y: -3, z: -10 }]);
    expect(off.puffs).toEqual([]);
  });
});

describe('WaterBlood bullets', () => {
  it('bleeds where a round went into a drawn animal, and trails it', () => {
    const { blood, puffs } = record();
    const shark: Animal = { id: 2, x: 10, y: -3, z: 0 };
    expect(blood.bullet(30, -3, 0, [shark])).toBe(false);
    expect(blood.bullet(11.2, -2.8, 0, [shark])).toBe(true);
    expect(puffs).toHaveLength(1);
    expect(blood.trailing).toBe(1);
    // With gore off it still counts as the animal's (nothing else happens to the round), but draws nothing.
    const off = record(null);
    expect(off.blood.bullet(11.2, -2.8, 0, [shark])).toBe(true);
    expect(off.puffs).toHaveLength(0);
  });
});
