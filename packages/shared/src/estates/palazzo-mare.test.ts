import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics } from '../physics';
import { Simulation } from '../sim';
import { TICK_DT } from '../constants';
import { CITY } from '../world/city';
import { estateAction } from './geometry';
import { furnitureExtent, houseAt, houseOf, houseStatics } from './houses';
import { lawnAround, MARE_GALLERY, MARE_LEVELS, MARE_MAIN, MARE_PIECES, MARE_POOL, MARE_SAFE, MARE_STAIR, PIANO } from './palazzo-mare';

beforeAll(() => initPhysics());

/** Walks player 1 from `from` through each waypoint in turn (up to `seconds` each); returns where they ended up. */
function walk(sim: Simulation, from: [number, number], points: [number, number][], seconds = 8): { x: number; y: number; z: number } {
  const [x, z] = from;
  sim.setPlayer(1, { x, y: 0, z, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
  sim.physics.placeCharacter(1, x, 0, z);
  let seq = 0;
  for (const [tx, tz] of points) {
    for (let i = 0; i < seconds * 30; i++) {
      const p = sim.players.get(1)!;
      if (Math.hypot(tx - p.x, tz - p.z) < 0.35) break;
      sim.applyInput(1, { seq: ++seq, moveX: 0, moveZ: -1, yaw: Math.atan2(-(tx - p.x), -(tz - p.z)), buttons: 0 }, TICK_DT);
    }
  }
  const p = sim.players.get(1)!;
  return { x: p.x, y: p.y, z: p.z };
}

describe('Palazzo Mare', () => {
  it('lets you walk in from the street: through the gate, round the fountain, under the portico into the hall', () => {
    const sim = new Simulation(CITY);
    const end = walk(sim, [30, -442], [[30, -446.5], [26.4, -449], [26.4, -454.2], [30, -456.6], [30, -462.5]]);
    expect(Math.hypot(end.x - 30, end.z + 462.5)).toBeLessThan(0.5);
    expect(houseAt(end.x, end.z, end.y)?.house.id).toBe('palazzo');
    sim.dispose();
  });

  it('keeps the safe in the library, reached from the hall through the salon', () => {
    const sim = new Simulation(CITY);
    const end = walk(sim, [30, -462.5], [[26.6, -461.6], [23.6, -461.6], [18.4, -465.5], [16, -466], [MARE_SAFE.pad.x, MARE_SAFE.pad.z]]);
    expect(Math.hypot(end.x - MARE_SAFE.pad.x, end.z - MARE_SAFE.pad.z)).toBeLessThan(0.5);
    expect(estateAction(end.x, end.z)?.estate.id).toBe('palazzo');
    sim.dispose();
  });

  it('carries you up the imperial staircase to the gallery and into the primary suite', () => {
    const sim = new Simulation(CITY);
    const landingZ = MARE_STAIR.foot - MARE_STAIR.steps * 0.3 - 1.2;
    const sideX = 25.15 + MARE_STAIR.sideWidth / 2;
    const atLanding = walk(sim, [30, -463], [[30, landingZ]]);
    expect(atLanding.y).toBeCloseTo(MARE_STAIR.landing, 1);
    const sim2 = sim;
    const end = walk(sim2, [30, -463], [[30, landingZ], [sideX, landingZ], [sideX, MARE_GALLERY.north + 0.6], [sideX, -461.6], [23.2, -461.6], [22, -462.4]]);
    expect(end.y).toBeCloseTo(MARE_LEVELS.upper, 1);
    expect(Math.hypot(end.x - 22, end.z + 462.4)).toBeLessThan(0.5);
    // Upstairs the room is the suite (its ceiling the upper floor's), not the salon under it.
    expect(houseAt(end.x, end.z, end.y)?.room.ceiling).toBe(MARE_LEVELS.upperCeiling);
    sim.dispose();
  });

  it('opens the guest suite\'s door onto a furnished study (it was a shut leaf on an empty room)', () => {
    const sim = new Simulation(CITY);
    const sideX = 34.85 - MARE_STAIR.sideWidth / 2;
    const landingZ = MARE_STAIR.foot - MARE_STAIR.steps * 0.3 - 1.2;
    // Up the stairs, along the east gallery, through the hall door into the suite, through the study door.
    const end = walk(sim, [30, -463], [[30, landingZ], [sideX, landingZ], [sideX, MARE_GALLERY.north + 0.6], [sideX, -461.6], [37.2, -461.6], [37, -465.4], [37, -467.6], [37.6, -470.4]]);
    expect(end.y).toBeCloseTo(MARE_LEVELS.upper, 1);
    expect(Math.hypot(end.x - 37.6, end.z + 470.4)).toBeLessThan(0.5);
    const study = houseAt(end.x, end.z, end.y);
    expect(study?.room.north).toBeCloseTo(MARE_MAIN.north + 0.2, 1);
    // The door is a real doorway in the house's list, and the study holds furniture (a sofa, a fireplace's books).
    expect(houseOf('palazzo').doors.some((d) => Math.abs(d.x - 37) < 0.1 && Math.abs(d.z + 466.5) < 0.1 && (d.bottom ?? 0) > 4)).toBe(true);
    expect(houseOf('palazzo').furniture.some((f) => f.kind === 'sofa-chesterfield' && f.x > 35 && f.z < -466.6 && (f.y ?? 0) > 4)).toBe(true);
    sim.dispose();
  });

  it('lays no lawn over the house floors or the pool (the lawn sat over both, so rooms and pool read as grass)', () => {
    const over = (r: { x0: number; x1: number; z0: number; z1: number }, w: number, e: number, n: number, s: number) => r.x0 < e && r.x1 > w && r.z0 < s && r.z1 > n;
    const lawns = MARE_PIECES.filter((p) => p.mat === 'lawn').map((p) => ({ x0: p.x - p.w / 2, x1: p.x + p.w / 2, z0: p.z - p.d / 2, z1: p.z + p.d / 2 }));
    expect(lawns.length).toBeGreaterThan(0);
    for (const l of lawns) {
      expect(over(l, MARE_MAIN.west, MARE_MAIN.east, MARE_MAIN.north, MARE_MAIN.south)).toBe(false);
      expect(over(l, MARE_POOL.west, MARE_POOL.east, MARE_POOL.north, MARE_POOL.south)).toBe(false);
    }
    // A hole in the middle leaves four pieces of the area, totalling its area less the hole's.
    const parts = lawnAround([0, 10, 0, 10], [[4, 6, 4, 6]]);
    expect(parts.reduce((a, [w, e, n, s]) => a + (e - w) * (s - n), 0)).toBeCloseTo(96, 6);
  });

  it('keeps the library floor clear (a base course block once filled the wing to 0.55 m, burying its furniture)', () => {
    const [x, z] = [13.6, -465];
    const over = MARE_PIECES.filter((p) => p.mat !== 'none' && p.bottom < 0.05 && p.top > 0.1 && Math.abs(p.x - x) < p.w / 2 && Math.abs(p.z - z) < p.d / 2);
    expect(over).toEqual([]);
  });

  it('draws every collider it has (nothing invisible but the rails, roofs and fountain stand-ins)', () => {
    const solids = MARE_PIECES.filter((p) => p.solid);
    expect(houseStatics(houseOf('palazzo')).length).toBeGreaterThanOrEqual(solids.length);
    for (const p of solids) expect(p.w > 0 && p.d > 0 && p.top > p.bottom, JSON.stringify(p)).toBe(true);
  });
});

describe('Palazzo Mare courtyard dressing', () => {
  it('keeps a solid stand-in under every urn plinth and every parterre urn', async () => {
    const { MARE_URNS, MARE_PARTERRE_POTS, MARE_PARTERRE } = await import('./palazzo-mare');
    expect(MARE_URNS.length).toBe(4);
    for (const u of MARE_URNS) {
      expect(MARE_PIECES.some((p) => p.solid && p.mat === 'none' && Math.abs(p.x - u.x) < 0.5 && Math.abs(p.z - u.z) < 0.5 && p.top === 0.75), JSON.stringify(u)).toBe(true);
    }
    expect(MARE_PARTERRE_POTS.length).toBe(12);
    for (const pot of MARE_PARTERRE_POTS) {
      expect(MARE_PIECES.some((p) => p.solid && p.shape === 'cyl' && Math.abs(p.x - pot.x) < 0.01 && Math.abs(p.z - pot.z) < 0.01 && p.top === MARE_PARTERRE.urnTop), JSON.stringify(pot)).toBe(true);
    }
  });

  it('keeps every parterre bed walled by solid boxwood and draws no hedge boxes of its own', async () => {
    const { MARE_PARTERRE_BEDS, MARE_PARTERRE } = await import('./palazzo-mare');
    expect(MARE_PARTERRE_BEDS.length).toBe(12);
    for (const b of MARE_PARTERRE_BEDS) {
      const sides = MARE_PIECES.filter((p) => p.solid && p.mat === 'none' && p.top === MARE_PARTERRE.hedgeH && p.x > b.x0 - 0.01 && p.x < b.x1 + 0.01 && p.z > b.z0 - 0.01 && p.z < b.z1 + 0.01);
      expect(sides.length, JSON.stringify(b)).toBe(4);
    }
    // The boxwood is the client's (palazzo-parterre.ts); a flat 'hedge' box anywhere outdoors is a regression (the stray
    // zero-width slab on the south lawn was one).
    expect(MARE_PIECES.filter((p) => p.mat === 'hedge')).toEqual([]);
    for (const p of MARE_PIECES) if (p.solid && p.shape === 'box') expect(p.w > 0.05 && p.d > 0.05, JSON.stringify(p)).toBe(true);
  });
});

describe('Palazzo Mare dock', () => {
  it('walks from the north lawn through the balustrade gap, out along the dock to its head', () => {
    const sim = new Simulation(CITY);
    const end = walk(sim, [29, -496], [[29, -505], [29, -512.4], [35, -512.4]]);
    expect(Math.hypot(end.x - 35, end.z + 512.4)).toBeLessThan(0.5);
    expect(end.y).toBeGreaterThan(-0.2);
    sim.dispose();
  });
});

describe('Palazzo Mare pool', () => {
  it('lets you walk down the steps at the shallow end and swim in the deep end', async () => {
    const { poolSurfaceAt, poolFloorAt: poolFloor } = await import('../pools');
    const { MARE_POOL } = await import('./palazzo-mare');
    expect(poolSurfaceAt(30, -482)).toBe(MARE_POOL.surface);
    expect(poolSurfaceAt(30, -478)).toBeUndefined();
    // Steps down from the west end, the shallow end, then the deep end.
    expect(poolFloor(19.2, -482)).toBeGreaterThan(poolFloor(22, -482));
    expect(MARE_POOL.surface - poolFloor(25, -482)).toBeCloseTo(MARE_POOL.shallow, 5);
    expect(MARE_POOL.surface - poolFloor(40, -482)).toBeCloseTo(MARE_POOL.deep, 5);
    const sim = new Simulation(CITY);
    // Walk in from the west deck, down the steps, and on toward the deep end.
    const end = walk(sim, [17.6, -478.4], [[18.6, -482], [26, -482], [38, -482]], 10);
    expect(end.x).toBeGreaterThan(30);
    expect(sim.players.get(1)!.mode).toBeDefined();
    expect(end.y).toBeLessThan(MARE_POOL.surface - 0.5);
    sim.dispose();
  });
});

describe('Palazzo Mare furniture', () => {
  const mare = houseOf('palazzo');

  it('has the grand piano at the size of a real one (it was once a 0.8 m toy: the model carried a 2.3 m ground plane that fed its fit)', () => {
    const piano = mare.furniture.find((f) => f.kind === 'grand-piano')!;
    expect(piano.x).toBe(PIANO.x);
    expect(Math.min(piano.w, piano.d)).toBeGreaterThanOrEqual(1.4);
    expect(Math.max(piano.w, piano.d)).toBeGreaterThanOrEqual(1.8);
    expect(Math.max(piano.w, piano.d)).toBeLessThanOrEqual(2.7);
    expect(piano.h).toBeGreaterThanOrEqual(0.95);
    expect(piano.solid).toBe(true);
  });

  it('keeps solid ground-floor furniture off every doorway (the piano a full door swing clear)', () => {
    for (const f of mare.furniture) {
      const SWING = f.kind === 'grand-piano' ? 1.0 : 0.45;
      if (!f.solid || f.y > 0.5 || f.outdoor) continue;
      const { hx, hz } = furnitureExtent(f);
      for (const d of mare.doors) {
        if ((d.bottom ?? 0) > 0.5) continue;
        const dx = d.alongX ? d.width / 2 : 0;
        const dz = d.alongX ? 0 : d.width / 2;
        const apartX = Math.abs(f.x - d.x) - hx - dx;
        const apartZ = Math.abs(f.z - d.z) - hz - dz;
        expect(apartX < SWING && apartZ < SWING, `${f.kind} at ${f.x}, ${f.z} blocks the door at ${d.x}, ${d.z}`).toBe(false);
      }
    }
  });
});

describe('palazzo cabanas', () => {
  it('keep a solid daybed collider in each cabana, drawn by the client rather than as plain boxes', async () => {
    const { MARE_PIECES, MARE_CABANA_XS, MARE_CABANA_Z, MARE_DAYBED } = await import('./palazzo-mare');
    for (const cx of MARE_CABANA_XS) {
      const bed = MARE_PIECES.find((p) => Math.abs(p.x - cx) < 1e-6 && Math.abs(p.z - MARE_CABANA_Z) < 1e-6 && p.top === MARE_DAYBED.top);
      expect(bed?.solid).toBe(true);
      expect(bed?.mat).toBe('none');
      // No leftover visible box at the daybed (the client draws it).
      expect(MARE_PIECES.filter((p) => p.mat === 'linen' && Math.abs(p.x - cx) < 1.3 && Math.abs(p.z - MARE_CABANA_Z) < 1.1)).toHaveLength(0);
    }
  });
});
