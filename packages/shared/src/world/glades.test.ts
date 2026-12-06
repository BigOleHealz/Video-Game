import { beforeAll, describe, expect, it } from 'vitest';
import { TICK_DT } from '../constants';
import type { InputCommand } from '../input';
import { MoveMode } from '../movement';
import { initPhysics } from '../physics';
import { Simulation } from '../sim';
import { SWIM_DRAFT } from '../swim';
import { beachGround, deepSeabedY, inBay, seabedY, WATER_LEVEL } from '../water';
import { CAYS, cayOutline } from './cays';
import { CITY } from './city';
import { GLADE_BOX, GLADE_STEP, GLADE_WADE_DEPTH, gladeField, gladesBedY, gladeWadeY, gladeZoneAt, GladeZone, SAWGRASS_DRAG, sawgrassDrag } from './glades-bank';
import { GLADE_CREEKS, GLADE_ENTRY, GLADE_LAGOON, GLADE_SLOUGHS, type GladeChannel } from './glades-data';
import { GLADE_COAST_POINTS, GLADE_HAMMOCK_LANDS, GLADE_HAMMOCKS, GLADE_MOUND_LAND, GLADES_LANDS, gladeThickets, MOUND_TOP } from './glades';
import { polygonDistance } from './block';

beforeAll(() => initPhysics());

const depth = (x: number, z: number) => WATER_LEVEL - gladesBedY(x, z);

/** Points every `step` metres along a channel's middle, skipping `trim` metres at each end (where it meets the sea or another channel). */
function along(c: GladeChannel, step = 4, trim = 0): [number, number][] {
  const out: [number, number][] = [];
  const p = c.points;
  let total = 0;
  for (let k = 0; k + 3 < p.length; k += 2) total += Math.hypot(p[k + 2]! - p[k]!, p[k + 3]! - p[k + 1]!);
  let s = 0;
  for (let k = 0; k + 3 < p.length; k += 2) {
    const len = Math.hypot(p[k + 2]! - p[k]!, p[k + 3]! - p[k + 1]!);
    for (let t = 0; t < len; t += step) {
      if (s + t >= trim && s + t <= total - trim) out.push([p[k]! + ((p[k + 2]! - p[k]!) * t) / len, p[k + 1]! + ((p[k + 3]! - p[k + 1]!) * t) / len]);
    }
    s += len;
  }
  return out;
}

describe('Sawgrass Island: geography', () => {
  it('builds its bed once, as a constant of the world', () => {
    const f = gladeField();
    expect(gladeField()).toBe(f);
    expect(f.heights.length).toBe(f.nx * f.nz);
    expect(gladesBedY(GLADE_BOX.west - 1, -2000)).toBe(-Infinity);
  });

  it('stands where the owner drew it: about 450 m north of the keys and 1 km north of the highway', () => {
    const xs = GLADE_COAST_POINTS.map((p) => p[0]);
    const zs = GLADE_COAST_POINTS.map((p) => p[1]);
    expect(Math.min(...xs)).toBeGreaterThan(780);
    expect(Math.max(...xs)).toBeLessThanOrEqual(2235);
    expect(Math.max(...zs)).toBeLessThan(-960);
    expect(Math.min(...zs)).toBeGreaterThan(-3000);
    const keysNorth = Math.min(...CAYS.flatMap((c) => cayOutline(c).map((p) => p[1])));
    expect(Math.max(...zs) - keysNorth).toBeLessThan(-400);
    expect(Math.max(...zs)).toBeLessThan(-9 - 900);
  });

  it('keeps the cruise channel its full depth and width beside it', () => {
    // 15 m under reserved low water (the water level less a metre), from 50 m outside the channel.
    for (let z = GLADE_BOX.north; z <= GLADE_BOX.south; z += 10) {
      for (let x = 2350; x <= GLADE_BOX.east; x += 5) expect(deepSeabedY(x, z), `${x},${z}`).toBeLessThan(WATER_LEVEL - 1 - 15);
    }
    // And the flat in front of the east coast stops 100 m short of it.
    for (let z = -2990; z <= -980; z += 10) expect(depth(2300, z), `2300,${z}`).toBeGreaterThan(2);
  });

  it('is nearly all water: the prairie a hand\'s breadth deep, the sloughs deeper, the creeks and lagoon swum', () => {
    const f = gladeField();
    const counts = new Map<number, number[]>();
    for (let j = 0; j < f.nz; j += 3) {
      for (let i = 0; i < f.nx; i += 3) {
        const k = j * f.nx + i;
        const z = f.zones[k]!;
        if (!counts.has(z)) counts.set(z, []);
        counts.get(z)!.push(WATER_LEVEL - f.heights[k]! / 100);
      }
    }
    const pct = (a: number[], q: number) => [...a].sort((p, r) => p - r)[Math.floor(a.length * q)]!;
    const grass = counts.get(GladeZone.Sawgrass)!;
    expect(pct(grass, 0.05)).toBeGreaterThanOrEqual(0.02);
    expect(pct(grass, 0.95)).toBeLessThan(0.48);
    const mangrove = counts.get(GladeZone.Mangrove)!;
    expect(pct(mangrove, 0.5)).toBeGreaterThan(0.2);
    expect(pct(mangrove, 0.5)).toBeLessThan(0.65);
    // The sloughs 0.5 to 1 m along their middles.
    for (const c of GLADE_SLOUGHS) for (const [x, z] of along(c, 6, 25)) expect(depth(x, z), `${c.id} ${x},${z}`).toBeGreaterThan(0.45);
    // The creeks at least 1.4 m all along (where they cross a deeper slough or the lagoon, deeper still).
    for (const c of GLADE_CREEKS) for (const [x, z] of along(c, 3, 5)) expect(depth(x, z), `${c.id} ${x},${z}`).toBeGreaterThan(1.35);
    // The entry channel and the station basin dredged to 2.5 m.
    for (const [x, z] of along(GLADE_ENTRY, 3)) expect(depth(x, z), `${x},${z}`).toBeGreaterThan(2.3);
    // The lagoon swum in its middle.
    expect(depth(1550, -1300)).toBeGreaterThan(SWIM_DRAFT);
    expect(GLADE_LAGOON.length).toBeGreaterThan(100);
  });

  it('has no ledge anywhere a hull or a wader goes: slopes no steeper than the keys\' bank (1 in 3)', () => {
    const f = gladeField();
    let worst = 0;
    for (let j = 1; j < f.nz; j++) {
      for (let i = 1; i < f.nx; i++) {
        const k = j * f.nx + i;
        const h = f.heights[k]! / 100;
        // Only in the shallows a hull can reach (the flats' outer fall into the deep is the bank's, like the keys'), and
        // short of the cruise channel's dredged edge.
        if (h < WATER_LEVEL - 3 || GLADE_BOX.west + i * GLADE_STEP > 2280) continue;
        worst = Math.max(worst, Math.abs(h - f.heights[k - 1]! / 100), Math.abs(h - f.heights[k - f.nx]! / 100));
      }
    }
    // The marsh, flats and sloughs are near level; the steepest are the deep creeks' banks.
    expect(worst / GLADE_STEP).toBeLessThan(0.3);
  });

  it('lets every boat reach the station basin and shallow hulls the lagoon, by water deep enough for their keels', () => {
    const f = gladeField();
    const at = (x: number, z: number) => [Math.round((x - GLADE_BOX.west) / GLADE_STEP), Math.round((z - GLADE_BOX.north) / GLADE_STEP)] as const;
    const reach = (keel: number, from: readonly [number, number], to: readonly [number, number]): boolean => {
      const ok = (k: number) => WATER_LEVEL - f.heights[k]! / 100 > keel + 0.15;
      const seen = new Uint8Array(f.nx * f.nz);
      const queue = [from[1] * f.nx + from[0]];
      seen[queue[0]!] = 1;
      const goal = to[1] * f.nx + to[0];
      while (queue.length) {
        const k = queue.pop()!;
        if (k === goal) return true;
        const i = k % f.nx;
        for (const n of [k - 1, k + 1, k - f.nx, k + f.nx]) {
          if (n < 0 || n >= seen.length || seen[n] || Math.abs((n % f.nx) - i) > 1 || !ok(n)) continue;
          seen[n] = 1;
          queue.push(n);
        }
      }
      return false;
    };
    const sea = at(1760, -720);
    const basin = at(1790, -1010);
    // The Paloma (keel 0.78) up the entry channel to the station.
    expect(reach(0.78, sea, basin)).toBe(true);
    // A jet ski (0.25) on up the station creek to the lagoon; a RIB too.
    expect(reach(0.25, basin, at(1550, -1300))).toBe(true);
    expect(reach(0.5, basin, at(1550, -1300))).toBe(true);
  });

  it('marks the sawgrass, the mangrove belt, the swamps and the open water', () => {
    expect(gladeZoneAt(1600, -1800)).toBe(GladeZone.Sawgrass);
    expect(gladeZoneAt(1550, -1300)).toBe(GladeZone.Water);
    expect(gladeZoneAt(1760, -800)).toBe(GladeZone.Flat);
    // A cypress dome's middle.
    expect(gladeZoneAt(1200, -1950)).toBe(GladeZone.Water);
    expect(gladeZoneAt(1200, -1920)).toBe(GladeZone.Cypress);
  });
});

describe('Sawgrass Island: land', () => {
  it('has its hammocks and the shell mound as isle lands in the city, after the keys', () => {
    for (const l of GLADES_LANDS) expect(CITY.lands).toContain(l);
    expect(CITY.lands.indexOf(GLADES_LANDS[0]!)).toBeGreaterThan(Math.max(...CAYS.map((c) => CITY.lands.findIndex((l) => l.name === c.name))));
    expect(GLADE_HAMMOCKS.length).toBe(10);
    const gumbo = GLADE_HAMMOCK_LANDS.find((l) => l.name === 'Gumbo Limbo Hammock')!;
    expect(gumbo.east - gumbo.west).toBeGreaterThan(55);
    expect(gumbo.south - gumbo.north).toBeGreaterThan(160);
  });

  it('heads its hammocks north and trails them south (the water\'s flow), low over the marsh', () => {
    for (const h of GLADE_HAMMOCKS) {
      const land = GLADE_HAMMOCK_LANDS[GLADE_HAMMOCKS.indexOf(h)]!;
      const width = (z: number) => {
        let w = 0;
        for (let x = land.west; x <= land.east; x += 1) if (polygonDistance(land.outline!, x, z) < 0) w++;
        return w;
      };
      // A quarter of the way down from the head is broader than a quarter of the way up from the tail.
      expect(width(h.z - h.length / 4), h.name).toBeGreaterThan(width(h.z + h.length / 4));
      // At most about a metre over the coast (two over the water).
      for (let k = 0; k < 40; k++) {
        const x = land.west + ((land.east - land.west) * ((k * 0.37) % 1));
        const z = land.north + ((land.south - land.north) * ((k * 0.61) % 1));
        expect(land.relief!(x, z)).toBeLessThan(1.1);
      }
    }
    expect(GLADE_MOUND_LAND.relief!((GLADE_MOUND_LAND.west + GLADE_MOUND_LAND.east) / 2, (GLADE_MOUND_LAND.north + GLADE_MOUND_LAND.south) / 2)).toBeCloseTo(MOUND_TOP, 0);
  });

  it('runs a hammock\'s beach down into the marsh, not under it', () => {
    const l = GLADE_HAMMOCK_LANDS.find((k) => k.name === 'Gumbo Limbo Hammock')!;
    // Off its east side, out past the beach's slope: the marsh's own bed, not the beach's drop into a hole.
    const x = l.east + 20;
    const z = (l.north + l.south) / 2;
    expect(seabedY(CITY.lands, x, z)).toBeCloseTo(gladesBedY(x, z), 6);
    expect(seabedY(CITY.lands, x, z)).toBeGreaterThan(WATER_LEVEL - 1.2);
  });

  it('stays inside the sea\'s bounds', () => {
    for (const l of GLADES_LANDS) expect(inBay(l.west, l.north, 300) && inBay(l.east, l.south, 300), l.name).toBe(true);
  });
});

describe('Sawgrass Island: wading and the thicket', () => {
  // yaw 0: moveX +1 is east, moveZ -1 is north.
  const go = (moveX: number, moveZ: number): Omit<InputCommand, 'seq'> => ({ moveX, moveZ, yaw: 0, buttons: 0 });

  function world(x: number, z: number) {
    const sim = new Simulation(CITY);
    const y = beachGround(sim.physics.lands, x, z) ?? 0;
    sim.setPlayer(1, { x, y, z, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
    let seq = 0;
    const run = (input: Omit<InputCommand, 'seq'>, ticks: number, each?: () => void) => {
      for (let i = 0; i < ticks; i++) {
        sim.applyInput(1, { seq: ++seq, ...input }, TICK_DT);
        each?.();
      }
      return sim.players.get(1)!;
    };
    return { sim, run };
  }

  it('agrees with the swim on how deep a walker wades', () => {
    expect(GLADE_WADE_DEPTH).toBe(SWIM_DRAFT);
    expect(gladeWadeY(1600, -1800)).toBeDefined();
    expect(gladeWadeY(1550, -1300)).toBeUndefined();
  });

  it('wades a walker across the sawgrass on its bed, slowly, never dropping them into a swim', () => {
    const { sim, run } = world(1600, -1800);
    let lowest = Infinity;
    const p = run(go(1, 0), 30 * 4, () => {
      const q = sim.players.get(1)!;
      expect(q.mode ?? MoveMode.Walk).toBe(MoveMode.Walk);
      lowest = Math.min(lowest, q.y - gladesBedY(q.x, q.z));
    });
    // Feet on the bed, under the water.
    expect(Math.abs(p.y - gladesBedY(p.x, p.z))).toBeLessThan(0.12);
    expect(p.y).toBeLessThan(WATER_LEVEL);
    expect(lowest).toBeGreaterThan(-0.12);
    // Moving, but slower than on dry land.
    const walked = p.x - 1600;
    expect(walked).toBeGreaterThan(5);
    sim.dispose();
    const dry = world(2, 30);
    const q = dry.run(go(1, 0), 30 * 4);
    expect(walked).toBeLessThan(q.x - 2);
    // The sawgrass holds them back to about 60% of a dry walk (owner's call), not just the water's drag.
    expect(gladeZoneAt(1600, -1800)).toBe(GladeZone.Sawgrass);
    expect(walked).toBeLessThan((q.x - 2) * 0.7);
    expect(walked).toBeGreaterThan((q.x - 2) * 0.45);
    dry.sim.dispose();
  });

  it('drags only on the sawgrass at marsh level', () => {
    expect(sawgrassDrag(1600, -1800, WATER_LEVEL - 0.2)).toBe(SAWGRASS_DRAG);
    // Up on a boardwalk or a hammock: walking as usual.
    expect(sawgrassDrag(1600, -1800, WATER_LEVEL + 1)).toBe(1);
    // Open water, the city.
    expect(sawgrassDrag(1550, -1300, WATER_LEVEL - 0.5)).toBe(1);
    expect(sawgrassDrag(0, 0, 0)).toBe(1);
  });

  it('starts a wader swimming where the lagoon gets deep', () => {
    // From 15 m north of the lagoon's north shore, south into it.
    let north = 0;
    for (let k = 0; k < GLADE_LAGOON.length; k += 2) if (Math.abs(GLADE_LAGOON[k]! - 1550) < 15) north = Math.min(north, GLADE_LAGOON[k + 1]!);
    const { sim, run } = world(1550, north - 15);
    expect(sim.players.get(1)!.mode ?? MoveMode.Walk).toBe(MoveMode.Walk);
    let swam = false;
    run(go(0, 1), 30 * 30, () => {
      const q = sim.players.get(1)!;
      if (q.mode === MoveMode.Swim && !swam) {
        swam = true;
        // Where the bed is about a swimmer's draft down.
        expect(WATER_LEVEL - gladesBedY(q.x, q.z)).toBeGreaterThan(SWIM_DRAFT - 0.2);
      }
    });
    expect(swam).toBe(true);
    sim.dispose();
  });

  it('stops a wader at the mangrove thicket, but not a bullet', () => {
    // Out on the flat west of the coast, walking east into it.
    const z = -1720;
    const coastX = Math.min(...GLADE_COAST_POINTS.filter((p) => Math.abs(p[1] - z) < 6).map((p) => p[0]));
    const start = coastX - 25;
    expect(depth(start, z)).toBeLessThan(GLADE_WADE_DEPTH);
    const { sim, run } = world(start, z);
    const p = run(go(1, 0), 30 * 12);
    expect(p.x).toBeLessThan(coastX + 1);
    expect(p.x).toBeGreaterThan(start + 10);
    // A shot along the same line passes through the foliage.
    const hit = sim.physics.raycast(start, 0.6, z, 1, 0, 0, 60);
    expect(hit === null || hit.t > 40).toBe(true);
    sim.dispose();
  });

  it('opens the thicket at every creek mouth and the entry channel', () => {
    const t = gladeThickets();
    expect(t.length).toBeGreaterThan(300);
    for (const c of [...GLADE_CREEKS, GLADE_ENTRY]) {
      const [x, z] = [c.points[0]!, c.points[1]!];
      // Somewhere along the creek's first stretch, from the sea in, no wall stands across it.
      for (const b of t) {
        const d = Math.hypot(b.x - x, b.z - z);
        if (d > 40) continue;
        const [dx, dz] = [Math.cos(b.yaw), -Math.sin(b.yaw)];
        // Distance from the creek's mouth to the wall's line, along its length.
        const along = (x - b.x) * dx + (z - b.z) * dz;
        const across = Math.abs(-(x - b.x) * dz + (z - b.z) * dx);
        expect(Math.abs(along) > b.hx || across > 3, `${c.id} wall at ${b.x.toFixed(0)},${b.z.toFixed(0)}`).toBe(true);
      }
    }
  });
});
