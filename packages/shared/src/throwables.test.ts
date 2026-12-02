import { describe, expect, it } from 'vitest';
import {
  FIRE_GUTTER_TICKS,
  FIRE_LIFE_TICKS,
  FIRE_SPREAD_TICKS,
  ThrownKind,
  fireRadius,
  inFire,
  molotovSpill,
  stepThrown,
  throwArc,
  throwVelocity,
  type Thrown,
  type ThrowWorld,
} from './throwables';
import { WATER_LEVEL } from './water';

/** A flat floor at y 0 for x < `shore` (open water beyond, 6 m deep), and a wall across z = `wall`. */
function yard(wall = -1000, shore = 1000): ThrowWorld {
  const cast = (ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number) => {
    let best: { t: number; nx: number; ny: number; nz: number } | null = null;
    if (dy < 0 && oy >= 0) {
      const t = -oy / dy;
      const x = ox + dx * t;
      if (t <= max && x < shore) best = { t, nx: 0, ny: 1, nz: 0 };
    }
    if (dz < 0 && oz > wall) {
      const t = (wall - oz) / dz;
      if (t <= max && (!best || t < best.t)) best = { t, nx: 0, ny: 0, nz: 1 };
    }
    return best;
  };
  return {
    raycast: (ox, oy, oz, dx, dy, dz, max) => {
      const h = cast(ox, oy, oz, dx, dy, dz, max);
      return h ? { t: h.t } : null;
    },
    surfaceRay: cast,
    seabed: (x) => (x < shore ? 0 : WATER_LEVEL - 6),
  };
}

const thrown = (kind: ThrownKind, v = throwVelocity(kind, 0, 0)): Thrown => ({ id: 1, kind, thrower: 1, x: 0, y: 1.5, z: 0, ...v });

describe('throwing', () => {
  it('a level throw still lobs: up and out ahead (north, -z)', () => {
    const v = throwVelocity(ThrownKind.Grenade, 0, 0);
    expect(v.vy).toBeGreaterThan(2);
    expect(v.vz).toBeLessThan(-14);
    expect(Math.abs(v.vx)).toBeLessThan(1e-9);
    // The thrower's run carries into it.
    expect(throwVelocity(ThrownKind.Grenade, 0, 0, 0, -5).vz).toBeCloseTo(v.vz - 5, 9);
  });

  it('a grenade bounces off the street, skips on and comes to rest on it', () => {
    const g = thrown(ThrownKind.Grenade);
    const world = yard();
    let bounces = 0;
    for (let i = 0; i < 150 && !g.rest; i++) {
      const hit = stepThrown(g, world);
      if (hit?.kind === 'surface') bounces++;
      expect(g.y).toBeGreaterThan(0);
    }
    expect(g.rest).toBe(true);
    expect(bounces).toBeGreaterThan(1);
    expect(g.y).toBeCloseTo(0.045, 2);
    expect(g.z).toBeLessThan(-12);
  });

  it('comes back off a wall instead of going through it', () => {
    const g = thrown(ThrownKind.Grenade);
    const world = yard(-4);
    for (let i = 0; i < 150 && !g.rest; i++) stepThrown(g, world);
    // Back off the wall (it may roll on back past the thrower), never through it.
    expect(g.z).toBeGreaterThan(-4);
  });

  it('a bottle breaks on the first hard impact', () => {
    const m = thrown(ThrownKind.Molotov);
    const world = yard();
    let hit = null;
    for (let i = 0; i < 90 && !hit; i++) hit = stepThrown(m, world);
    expect(hit?.kind).toBe('surface');
    expect(hit!.speed).toBeGreaterThan(2.2);
    expect(m.y).toBeLessThan(0.2);
  });

  it('into the bay it splashes, slows and sinks to the bottom', () => {
    const g = thrown(ThrownKind.Grenade);
    const world = yard(-1000, -1000);
    let splash = null;
    for (let i = 0; i < 300 && !g.rest; i++) {
      const hit = stepThrown(g, world);
      if (hit?.kind === 'water') splash = hit;
    }
    expect(splash).not.toBeNull();
    expect(g.wet).toBe(true);
    expect(g.rest).toBe(true);
    expect(g.y).toBeCloseTo(WATER_LEVEL - 6 + 0.045, 3);
  });

  it('the preview arc ends where it first touches down, the same path the throw flies', () => {
    const world = yard();
    const v = throwVelocity(ThrownKind.Molotov, 0, 0.2);
    const arc = throwArc(ThrownKind.Molotov, { x: 0, y: 1.5, z: 0 }, v, world, 200);
    const m = thrown(ThrownKind.Molotov, v);
    for (let i = 1; i < arc.points.length; i++) {
      stepThrown(m, world);
      expect(m.z).toBeCloseTo(arc.points[i]!.z, 9);
    }
    expect(arc.land!.y).toBeLessThan(0.2);
    expect(arc.land!.z).toBeCloseTo(m.z, 6);
  });
});

describe('fire', () => {
  it('a pool spreads, burns and gutters out', () => {
    const f = { id: 1, x: 0, y: 0, z: 0, radius: 2, tick: 100 };
    expect(fireRadius(f, 99)).toBe(0);
    expect(fireRadius(f, 100 + FIRE_SPREAD_TICKS)).toBeCloseTo(2, 6);
    expect(fireRadius(f, 100 + FIRE_LIFE_TICKS - FIRE_GUTTER_TICKS / 2)).toBeLessThan(2);
    expect(fireRadius(f, 100 + FIRE_LIFE_TICKS)).toBe(0);
    expect(inFire(f, 1.5, 0, 0, 200)).toBe(true);
    expect(inFire(f, 2.5, 0, 0, 200)).toBe(false);
    // On a balcony above it: out of it.
    expect(inFire(f, 0, 3, 0, 200)).toBe(false);
  });

  it("a Molotov's fuel runs on ahead along the throw, the same for everyone", () => {
    const spill = molotovSpill(42, 0, -12);
    expect(spill).toEqual(molotovSpill(42, 0, -12));
    expect(spill[0]).toMatchObject({ dx: 0, dz: 0, delay: 0 });
    for (const s of spill.slice(1)) {
      expect(s.dz).toBeLessThan(0);
      expect(s.delay).toBeGreaterThan(0);
    }
    // Straight down: round about the break.
    const dropped = molotovSpill(42, 0, 0);
    expect(dropped.slice(1).some((s) => s.dz > 0)).toBe(true);
  });
});
