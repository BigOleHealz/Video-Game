import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics, PhysicsWorld } from '../physics';
import { CITY } from './city';
import { cayHeight, landingLand, TURTLE_ROCKS } from './cays';
import { BATTERY_FIELD, BATTERY_HEIGHTS } from './turtle-battery-data';
import { BATTERY_BASE_Y, BATTERY_HALF, BATTERY_PITS, batteryGuns, batteryLocal, batteryOutside, batteryStand, batteryToWorld, batteryWalls, TURTLE_BATTERY } from './turtle-battery';
import { turtleStones } from './turtle-rocks';
import { mapPois } from './map';
import { Simulation } from '../sim';
import { TICK_DT } from '../constants';
import { MoveMode, type PlayerState } from '../movement';
import type { SimPlayer } from '../sim';

const cellH = (i: number, j: number): number | undefined => {
  if (i < 0 || j < 0 || i >= BATTERY_FIELD.cols || j >= BATTERY_FIELD.rows) return undefined;
  const v = BATTERY_HEIGHTS[j * BATTERY_FIELD.cols + i]!;
  return v === BATTERY_FIELD.none ? undefined : v / 100;
};
const cellOf = (x: number, z: number): [number, number] => [Math.floor((x - BATTERY_FIELD.x0) / BATTERY_FIELD.cell), Math.floor((z - BATTERY_FIELD.z0) / BATTERY_FIELD.cell)];

describe("Turtle Rocks' battery", () => {
  it('sits on the key, its parapet to the channel, clear of the landing, trails, pools, palms and lookouts', () => {
    // Its seaward side faces east, toward the ship channel.
    const sea = batteryToWorld(0, -10);
    expect(sea.x).toBeGreaterThan(TURTLE_BATTERY.x + 9);
    // Every corner is on dry ground.
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
      const c = batteryToWorld(sx * BATTERY_HALF.x, sz * BATTERY_HALF.z);
      expect(cayHeight(TURTLE_ROCKS, c.x, c.z)).toBeGreaterThan(1);
    }
    const land = landingLand(TURTLE_ROCKS);
    expect(batteryOutside((land.west + land.east) / 2, (land.north + land.south) / 2)).toBeGreaterThan(30);
    for (const t of TURTLE_ROCKS.trails) {
      for (let i = 1; i < t.points.length; i++) {
        const [a, b] = [t.points[i - 1]!, t.points[i]!];
        for (let f = 0; f <= 1; f += 0.05) expect(batteryOutside(a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f)).toBeGreaterThan(1.5);
      }
    }
    for (const p of TURTLE_ROCKS.pools) expect(batteryOutside(p.x, p.z)).toBeGreaterThan(p.r + 1);
    for (const p of TURTLE_ROCKS.palms!) expect(batteryOutside(p.x, p.z)).toBeGreaterThan(2);
    for (const s of TURTLE_ROCKS.sights) expect(batteryOutside(s.x, s.z)).toBeGreaterThan(6);
  });

  it('stands on a pad levelled from the key, blended back round it', () => {
    for (let mx = -BATTERY_HALF.x; mx <= BATTERY_HALF.x; mx += 6)
      for (let mz = -BATTERY_HALF.z; mz <= BATTERY_HALF.z; mz += 4) {
        const w = batteryToWorld(mx, mz);
        expect(cayHeight(TURTLE_ROCKS, w.x, w.z)).toBeCloseTo(TURTLE_BATTERY.pad, 5);
      }
    // Well clear of it the key's own ground is untouched: a smooth blend, no cliff at the pad's edge.
    for (let d = 0; d <= 6; d += 0.5) {
      const a = batteryToWorld(-BATTERY_HALF.x - d, 0);
      const b = batteryToWorld(-BATTERY_HALF.x - d - 0.5, 0);
      expect(Math.abs(cayHeight(TURTLE_ROCKS, a.x, a.z) - cayHeight(TURTLE_ROCKS, b.x, b.z))).toBeLessThan(0.3);
    }
  });

  it('has no loose stone on it, its pad or the bank round it, and keeps the bank off the tide pools', () => {
    // (Near its foot the bank is under the ground, which is what's stood on: physics takes the higher.)
    const overGround = (x: number, z: number) => (batteryStand(x, z) ?? -Infinity) - cayHeight(TURTLE_ROCKS, x, z);
    for (const p of TURTLE_ROCKS.pools) for (let a = 0; a < 16; a++) {
      const r = p.r * 1.15;
      expect(overGround(p.x + Math.cos(a) * r, p.z + Math.sin(a) * r)).toBeLessThan(0.3);
    }
    for (const s of turtleStones()) {
      expect(batteryOutside(s.x, s.z)).toBeGreaterThan(2);
      // (A tide pool's stones may have the bank's foot round them, no deeper than they're already set in the ground.)
      expect(overGround(s.x, s.z)).toBeLessThan(0.4);
    }
  });

  it('runs its earth cover down to the ground in a bank, with no sheer cut on the channel side or the ends (#968)', () => {
    // Every cell of the scanned cover on its front and ends, higher than the apron, has the bank against each open side
    // (no cut left standing over the ground), and nowhere does it drop to the bank by more than a man's height. (Beside
    // the tide pools the bank runs down steeply, to keep off their rock shelves.)
    let edges = 0;
    for (let j = 0; j < BATTERY_FIELD.rows; j++)
      for (let i = 0; i < BATTERY_FIELD.cols; i++) {
        const h = cellH(i, j);
        const [x, z] = [BATTERY_FIELD.x0 + (i + 0.5) * BATTERY_FIELD.cell, BATTERY_FIELD.z0 + (j + 0.5) * BATTERY_FIELD.cell];
        if (h === undefined || h < TURTLE_BATTERY.pad - BATTERY_BASE_Y + 0.5 || Math.abs(x) > BATTERY_HALF.x || Math.abs(z) > BATTERY_HALF.z) continue;
        if (!(z < 0 || Math.abs(x) > BATTERY_HALF.x - 3)) continue;
        for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
          const n = cellH(i + a, j + b);
          if (n === undefined || h - n > 1.2) edges++;
        }
      }
    expect(edges).toBe(0);
    // Out in front of the parapet the bank stands over the levelled ground, falling toward the channel.
    const front = [-10, -12, -14].map((z) => batteryStand(...(Object.values(batteryToWorld(0, z)) as [number, number])));
    expect(front[0]).toBeDefined();
    expect(front[0]!).toBeGreaterThan(front[1] ?? -Infinity);
  });

  it('is stood on at its apron, its gun platforms and its roof', () => {
    // The apron in front of the middle magazine door, a little over the pad.
    const apron = batteryToWorld(5, 6.5);
    expect(batteryStand(apron.x, apron.z)! - TURTLE_BATTERY.pad).toBeGreaterThan(-0.2);
    expect(batteryStand(apron.x, apron.z)! - TURTLE_BATTERY.pad).toBeLessThan(0.5);
    for (const p of BATTERY_PITS) {
      const w = batteryToWorld(p.x, p.z);
      expect(batteryStand(w.x, w.z)).toBeCloseTo(BATTERY_BASE_Y + p.floor, 0);
    }
    // The earth over the magazines stands well over the apron.
    const roof = batteryToWorld(5, -1);
    expect(batteryStand(roof.x, roof.z)! - BATTERY_BASE_Y).toBeGreaterThan(4.5);
    // Off it: nothing.
    const off = batteryToWorld(0, BATTERY_HALF.z + 3);
    expect(batteryStand(off.x, off.z)).toBeUndefined();
  });

  it('has a way up from the apron to both gun platforms by stairs (no step taller than a tread)', () => {
    const start = cellOf(5, 6.5);
    const seen = new Set<number>([start[1] * BATTERY_FIELD.cols + start[0]]);
    const queue: [number, number][] = [start];
    while (queue.length) {
      const [i, j] = queue.shift()!;
      const h = cellH(i, j)!;
      for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const n = cellH(i + a, j + b);
        const k = (j + b) * BATTERY_FIELD.cols + i + a;
        if (n === undefined || Math.abs(n - h) > 0.55 || seen.has(k)) continue;
        seen.add(k);
        queue.push([i + a, j + b]);
      }
    }
    for (const p of BATTERY_PITS) {
      const [i, j] = cellOf(p.x, p.z);
      expect(seen.has(j * BATTERY_FIELD.cols + i)).toBe(true);
    }
  });

  it('has its walls on its footprint, from about the pad up', () => {
    const walls = batteryWalls();
    expect(walls.length).toBeGreaterThan(40);
    for (const w of walls) {
      expect(batteryOutside(w.x, w.z)).toBeLessThan(0.6);
      expect(w.y - w.hy).toBeGreaterThan(TURTLE_BATTERY.pad - 0.8);
      expect(w.y + w.hy).toBeLessThan(BATTERY_BASE_Y + 7);
    }
  });

  it('puts each gun in its pit, facing the channel, and on the map', () => {
    for (const g of batteryGuns()) {
      expect(batteryOutside(g.x, g.z)).toBeLessThan(0);
      expect(g.y).toBeCloseTo(batteryStand(g.x, g.z)!, 0);
      const l = batteryLocal(g.x, g.z);
      expect(l.z).toBeLessThan(0);
    }
    expect(mapPois(CITY).some((p) => p.id === 'turtle-battery')).toBe(true);
  });
});

describe("Turtle Rocks' battery in the physics", () => {
  let physics: PhysicsWorld;
  beforeAll(async () => {
    await initPhysics();
    physics = new PhysicsWorld(CITY);
  });

  /** Walks a character from `from` toward `to` (battery frame) in small steps; returns where it ended (battery frame). */
  function walk(id: number, from: readonly [number, number], to: readonly [number, number]): { x: number; y: number; z: number } {
    const a = batteryToWorld(from[0], from[1]);
    const b = batteryToWorld(to[0], to[1]);
    physics.addCharacter(id, a.x, batteryStand(a.x, a.z) ?? cayHeight(TURTLE_ROCKS, a.x, a.z), a.z);
    let p = { x: a.x, y: 0, z: a.z };
    for (let step = 0; step < 400 && Math.hypot(b.x - p.x, b.z - p.z) > 0.2; step++) {
      const d = Math.hypot(b.x - p.x, b.z - p.z);
      const v = Math.min(0.12, d) / d;
      p = physics.moveCharacter(id, (b.x - p.x) * v, (b.z - p.z) * v);
    }
    physics.removeCharacter(id);
    const l = batteryLocal(p.x, p.z);
    return { x: l.x, y: p.y, z: l.z };
  }

  it('walks up the battery road onto the apron, standing on it', () => {
    const p = walk(1, [5, 14], [5, 6.5]);
    expect(p.z).toBeLessThan(7);
    expect(p.y).toBeCloseTo(batteryStand(...Object.values(batteryToWorld(5, 6.5)) as [number, number])!, 1);
  });

  it('walks up the bank from the channel side onto the earth cover', () => {
    const p = walk(4, [0, -17], [0, -6]);
    expect(p.z).toBeGreaterThan(-6.6);
    expect(p.y).toBeGreaterThan(BATTERY_BASE_Y + 2.8);
  });

  it("stops a walker at the magazines' front wall", () => {
    const p = walk(2, [5, 6.5], [5, -2]);
    expect(p.z).toBeGreaterThan(3.6);
    expect(p.y).toBeLessThan(BATTERY_BASE_Y + 1.2);
  });

  it("keeps a gunner in the pit behind its parapet", () => {
    const pit = BATTERY_PITS[0]!;
    const p = walk(3, [pit.x, pit.z], [pit.x, -12]);
    expect(p.z).toBeGreaterThan(-4.6);
    expect(p.y).toBeCloseTo(BATTERY_BASE_Y + pit.floor, 0);
  });

  /** Runs a player for `ticks` ticks (battery frame for the start; `moveZ` -1 walks along `yaw`); returns each tick's state. */
  function play(start: SimPlayer, ticks: number, moveZ = 0): PlayerState[] {
    const sim = new Simulation(CITY);
    sim.setPlayer(1, start);
    const out: PlayerState[] = [];
    for (let seq = 1; seq <= ticks; seq++) {
      sim.applyInput(1, { seq, moveX: 0, moveZ, yaw: start.yaw, buttons: 0 }, TICK_DT);
      out.push({ ...sim.players.get(1)! });
    }
    return out;
  }

  it('lands a fall on its gun platform, not through it on the pad underneath (the user fell in and popped back up)', () => {
    const pit = BATTERY_PITS[0]!;
    const w = batteryToWorld(pit.x, pit.z);
    const top = batteryStand(w.x, w.z)!;
    const run = play({ x: w.x, y: top + 3, z: w.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, mode: MoveMode.Fall, move: 0, side: 0 }, 45);
    const landed = run.findIndex((p) => p.mode === undefined);
    expect(landed).toBeGreaterThan(0);
    // Never below the platform on the way down or after.
    for (const p of run) expect(p.y).toBeGreaterThan(top - 0.05);
    expect(run[landed]!.y).toBeCloseTo(top, 1);
  });

  it('drops a walker off the earth cover onto the apron, never into it', () => {
    const roof = batteryToWorld(5, -1);
    // Walking toward the apron (the battery's +z, world -x): off the cover's front edge and down onto the apron.
    const run = play({ x: roof.x, y: batteryStand(roof.x, roof.z)!, z: roof.z, vx: 0, vz: 0, yaw: Math.PI / 2, vehicle: 0 }, 90, -1);
    expect(run.some((p) => p.mode === MoveMode.Fall)).toBe(true);
    for (const p of run) {
      const stand = batteryStand(p.x, p.z);
      if (stand !== undefined) expect(p.y).toBeGreaterThan(stand - 0.05);
    }
    expect(batteryLocal(run.at(-1)!.x, run.at(-1)!.z).z).toBeGreaterThan(6);
  });
});

