import { describe, expect, it } from 'vitest';
import { BIRD_RADIUS, BIRD_TOTAL, birdContact, birdKey, birdPose, FLOCKS, flockReach, liveScare, SCARE_SECONDS, SCARE_TICKS, type BirdPose } from './birds';
import { TICK_HZ } from './constants';
import { WATER_LEVEL } from './water';
import { CITY } from './world/city';

const every = (fn: (f: number, i: number) => void) => FLOCKS.forEach((flock, f) => { for (let i = 0; i < flock.count; i++) fn(f, i); });

describe('birdPose', () => {
  it('is the same for the same tick and scare: nothing to send', () => {
    every((f, i) => {
      const a = birdPose(FLOCKS[f]!, i, 123.4);
      const b = birdPose(FLOCKS[f]!, i, 123.4);
      expect(a).toEqual(b);
    });
  });

  it('never jumps: a bird moves at most a fast gull’s speed between ticks, scared or not', () => {
    let fastest = 0;
    every((f, i) => {
      const flock = FLOCKS[f]!;
      const scare = { tick: 200 * TICK_HZ, x: flock.x + 5, z: flock.z };
      let last: BirdPose | null = null;
      for (let tick = 180 * TICK_HZ; tick < 420 * TICK_HZ; tick += 3) {
        const p = birdPose(flock, i, tick / TICK_HZ, liveScare(scare, tick));
        if (last) fastest = Math.max(fastest, Math.hypot(p.x - last.x, p.y - last.y, p.z - last.z) / (3 / TICK_HZ));
        last = { ...p };
      }
    });
    expect(fastest).toBeLessThan(20);
  });

  it('rests on its perches and flies above the water, clear of the buildings', () => {
    let perched = 0;
    let flying = 0;
    every((f, i) => {
      const flock = FLOCKS[f]!;
      for (let s = 0; s < 600; s += 2.5) {
        const p = birdPose(flock, i, s);
        if (p.perched) {
          perched++;
          expect(flock.perches.some((q) => q.y === p.y && Math.hypot(q.x - p.x, q.z - p.z) < 4.5)).toBe(true);
          continue;
        }
        flying++;
        expect(p.y).toBeGreaterThanOrEqual(WATER_LEVEL - 0.01);
        expect(Math.hypot(p.x - flock.x, p.z - flock.z)).toBeLessThan(flockReach(flock));
        for (const b of CITY.buildings) {
          const inside = Math.abs(p.x - b.x) < b.w / 2 + 1 && Math.abs(p.z - b.z) < b.d / 2 + 1;
          if (inside) expect(p.y, `${b.id} at ${p.x.toFixed(1)}, ${p.z.toFixed(1)}`).toBeGreaterThan(b.h + 1);
        }
      }
    });
    // Gulls spend a good part of the day sitting about.
    expect(perched / (perched + flying)).toBeGreaterThan(0.2);
    expect(flying / (perched + flying)).toBeGreaterThan(0.4);
  });

  it('bursts up and away from a shot, then settles back into its routine', () => {
    const flock = FLOCKS[4]!;
    const tick = 1000 * TICK_HZ;
    const scare = { tick, x: flock.x, z: flock.z };
    for (let i = 0; i < flock.count; i++) {
      const calm = birdPose(flock, i, tick / TICK_HZ + 3);
      const scared = birdPose(flock, i, tick / TICK_HZ + 3, scare);
      expect(scared.y).toBeGreaterThan(calm.y + 5);
      expect(scared.perched).toBe(false);
      const after = birdPose(flock, i, (tick + SCARE_TICKS) / TICK_HZ, liveScare(scare, tick + SCARE_TICKS));
      expect(after).toEqual(birdPose(flock, i, (tick + SCARE_TICKS) / TICK_HZ));
    }
    expect(liveScare(scare, tick + SCARE_SECONDS * TICK_HZ)).toBeNull();
  });

  it('keys every bird once', () => {
    const keys = new Set<number>();
    every((f, i) => keys.add(birdKey(f, i)));
    expect(keys.size).toBe(BIRD_TOTAL);
    expect(Math.max(...keys)).toBe(BIRD_TOTAL - 1);
  });
});

describe('birdContact', () => {
  const pose: BirdPose = { x: 0, y: 10, z: -20, yaw: 0, bank: 0, flap: 0, perched: false };
  it('hits a bird the ray passes through, and misses one beside it or behind', () => {
    const d = Math.hypot(10, 20);
    expect(birdContact(0, 0, 0, 0, 10 / d, -20 / d, pose)).toBeCloseTo(d - BIRD_RADIUS, 2);
    const off = Math.hypot(1, 10, 20);
    expect(birdContact(0, 0, 0, 1 / off, 10 / off, -20 / off, pose)).toBe(Infinity);
    expect(birdContact(0, 0, 0, 0, -10 / d, 20 / d, pose)).toBe(Infinity);
  });
});
