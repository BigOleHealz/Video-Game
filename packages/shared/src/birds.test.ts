import { describe, expect, it } from 'vitest';
import { BIRD_RADIUS, BIRD_TOTAL, birdContact, birdKey, BirdKind, birdPose, FLOCKS, flockReach, isWader, liveScare, SCARE_SECONDS, SCARE_TICKS, scareTicksOf, WADER_SCARE_SECONDS, type BirdPose } from './birds';
import { GLADE_WADE_DEPTH, gladesBedY } from './world/glades-bank';
import { GLADE_BIRD_SPOTS } from './world/glades-birds';
import { MANGROVE_BIRD_SPOTS } from './world/mangrove-birds';
import { mangroveGroundAt, mangroveCores } from './world/mangrove-key';
import { MANGROVE_KEY } from './world/cays';
import { TICK_HZ } from './constants';
import { WATER_LEVEL } from './water';
import { CITY } from './world/city';

const every = (fn: (f: number, i: number) => void) => FLOCKS.forEach((flock, f) => { for (let i = 0; i < flock.count; i++) fn(f, i); });
const gulls = (fn: (f: number, i: number) => void) => every((f, i) => isWader(FLOCKS[f]!.kind) || fn(f, i));
const waders = (fn: (f: number, i: number) => void) => every((f, i) => isWader(FLOCKS[f]!.kind) && fn(f, i));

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
        const p = birdPose(flock, i, tick / TICK_HZ, liveScare(scare, tick, flock));
        if (last) fastest = Math.max(fastest, Math.hypot(p.x - last.x, p.y - last.y, p.z - last.z) / (3 / TICK_HZ));
        last = { ...p };
      }
    });
    expect(fastest).toBeLessThan(20);
  });

  it('rests on its perches and flies above the water, clear of the buildings', () => {
    let perched = 0;
    let flying = 0;
    gulls((f, i) => {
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

describe('wading birds', () => {
  it('feed at spots in wading water on Sawgrass Island, egrets in groups and herons alone or in twos', () => {
    const flocks = FLOCKS.filter((f) => isWader(f.kind)).slice(0, GLADE_BIRD_SPOTS.length);
    expect(flocks).toHaveLength(GLADE_BIRD_SPOTS.length);
    for (const f of flocks) {
      for (const p of f.perches) {
        expect(Math.abs(gladesBedY(p.x, p.z) - p.y)).toBeLessThan(0.02);
        const depth = WATER_LEVEL - p.y;
        expect(depth).toBeGreaterThan(0.03);
        expect(depth).toBeLessThan(Math.min(0.35, GLADE_WADE_DEPTH));
      }
      if (f.kind === BirdKind.Heron) expect(f.count).toBeLessThanOrEqual(2);
      else expect(f.count).toBeGreaterThanOrEqual(3);
    }
  });

  it("feed in Mangrove Key's shallows too, after Sawgrass's, clear of the trees' roots", () => {
    const flocks = FLOCKS.filter((f) => isWader(f.kind)).slice(GLADE_BIRD_SPOTS.length);
    expect(flocks).toHaveLength(MANGROVE_BIRD_SPOTS.length);
    const cores = mangroveCores();
    for (const f of flocks) {
      for (const p of f.perches) {
        expect(Math.abs(mangroveGroundAt(MANGROVE_KEY, p.x, p.z) - p.y)).toBeLessThan(0.02);
        const depth = WATER_LEVEL - p.y;
        expect(depth).toBeGreaterThan(0.03);
        expect(depth).toBeLessThan(0.35);
        for (const c of cores) expect(Math.hypot(c.x - p.x, c.z - p.z) > c.radius + 0.5 || c.y > 50).toBe(true);
      }
      if (f.kind === BirdKind.Heron) expect(f.count).toBe(1);
      else expect(f.count).toBeGreaterThanOrEqual(3);
    }
  });

  it('mostly stand at their spots, feet on the bed, stalking a step at a time', () => {
    let standing = 0;
    let all = 0;
    let fastest = 0;
    waders((f, i) => {
      const flock = FLOCKS[f]!;
      let last: BirdPose | null = null;
      for (let s = 0; s < 1200; s += 0.5) {
        const p = birdPose(flock, i, s);
        all++;
        if (p.perched) {
          standing++;
          expect(flock.perches.some((q) => q.y === p.y && Math.hypot(q.x - p.x, q.z - p.z) < 6.5)).toBe(true);
          if (last?.perched) fastest = Math.max(fastest, Math.hypot(p.x - last.x, p.z - last.z) / 0.5);
        }
        last = { ...p };
      }
    });
    expect(standing / all).toBeGreaterThan(0.85);
    // A heron's stalk, not a run.
    expect(fastest).toBeLessThan(0.8);
  });

  it('flush from a scare to the spot farthest from it, stand there, and come back by the end', () => {
    const f = FLOCKS.findIndex((fl) => isWader(fl.kind) && fl.count >= 3);
    const flock = FLOCKS[f]!;
    const tick = 2000 * TICK_HZ;
    const near = flock.perches[0]!;
    const scare = { tick, x: near.x + 2, z: near.z };
    let refuge = near;
    for (const p of flock.perches) if (Math.hypot(p.x - scare.x, p.z - scare.z) > Math.hypot(refuge.x - scare.x, refuge.z - scare.z)) refuge = p;
    for (let i = 0; i < flock.count; i++) {
      const up = birdPose(flock, i, tick / TICK_HZ + 2.5, liveScare(scare, tick + 2.5 * TICK_HZ, flock));
      expect(up.perched).toBe(false);
      const there = birdPose(flock, i, tick / TICK_HZ + 30, liveScare(scare, tick + 30 * TICK_HZ, flock));
      expect(there.perched).toBe(true);
      expect(Math.hypot(there.x - refuge.x, there.z - refuge.z)).toBeLessThan(6);
      const end = tick + scareTicksOf(flock);
      expect(liveScare(scare, end, flock)).toBeNull();
      expect(liveScare(scare, end - 1, flock)).not.toBeNull();
      const justBefore = birdPose(flock, i, (end - 1) / TICK_HZ, liveScare(scare, end - 1, flock));
      const calm = birdPose(flock, i, (end - 1) / TICK_HZ);
      expect(Math.hypot(justBefore.x - calm.x, justBefore.y - calm.y, justBefore.z - calm.z)).toBeLessThan(0.5);
    }
    expect(scareTicksOf(flock)).toBe(WADER_SCARE_SECONDS * TICK_HZ);
  });

  it('are hit at the body standing tall over the water, not at the feet', () => {
    const flock = FLOCKS.find((fl) => fl.kind === BirdKind.Heron)!;
    const p = birdPose(flock, 0, 50);
    expect(p.perched).toBe(true);
    const at = (y: number) => birdContact(p.x - 10, y, p.z, 1, 0, 0, p, flock.kind);
    expect(at(p.y + 0.75)).toBeLessThan(10);
    expect(at(p.y + 0.02)).toBe(Infinity);
  });
});
