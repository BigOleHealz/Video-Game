import { beforeAll, describe, expect, it } from 'vitest';
import { AIRSPACE_MARGIN } from './aircraft';
import { CROSSING_LANDS } from './world/isla-larga';
import { CAY_LANDS } from './world/cays';
import { NORTH_POINT_ISLE, NORTH_POINT_LANDS } from './world/north-point';
import { GLADE_COAST_POINTS, GLADE_DOCK, GLADES_LANDS } from './world/glades';
import { CASINO_STATICS } from './casino/geometry';
import { TOWER_STATICS } from './towers/geometry';
import { TICK_DT } from './constants';
import type { InputCommand } from './input';
import { openWater } from './marine';
import { Buttons } from './movement';
import { initPhysics } from './physics';
import { REEF_SITES, waterClarity, WRECKS } from './reefs';
import { Simulation } from './sim';
import { startSwimming, SWIM_DRAFT, swimFloor } from './swim';
import { rockTopY, SOLID_ROCK, wallRocks } from './drop-off-rocks';
import {
  BAY_BOUNDS,
  DEEP_DEPTH,
  GLADE_ANNEX,
  seaWalls,
  SEA_BOUNDS,
  DEEP_WRECK_SITE,
  deepSeabedY,
  FLOOR_DEPTH,
  inBay,
  LAND_REACH,
  offshoreDrop,
  outsideShelf,
  POCKET_ZONE,
  seabedY,
  SHELF_BOUNDS,
  WATER_LEVEL,
} from './water';
import { CITY_WITH_BASE } from './world/military';
import { STRIP_LANDS } from './world/the-strip';
import { CAYO_PILAR_LANDS } from './world/cayo-pilar';
import { MIAMI_CHANNEL, MIAMI_ORIGIN, MIAMI_SEA } from './world/miami/frame';
import { MIAMI_LANDS } from './world/miami/lands';

beforeAll(() => initPhysics());

const lands = CITY_WITH_BASE.lands;
const inside = (b: { west: number; east: number; north: number; south: number }, x: number, z: number, pad = 0) => x >= b.west + pad && x <= b.east - pad && z >= b.north + pad && z <= b.south - pad;

describe('the open sea past the islands', () => {
  it('keeps every land well inside the plateau, so past it no shore shapes the seabed', () => {
    // (The crossing's islands, the airport, Cayo Pilar and Isla Larga, stand out in the deep on their own shelves: below. The tropical
    // keys stand on their own bank, cay-bank.ts, Sawgrass Island's hammocks on its marsh, glades-bank.ts, and North Point
    // on its flats, north-point-bank.ts, with the Strip south of it on the same island's shelf.)
    // Real Miami, far north, stands on its own bay's bank (world/miami/bank.ts).
    for (const l of lands.filter((k) => !CROSSING_LANDS.includes(k) && !CAYO_PILAR_LANDS.includes(k) && !CAY_LANDS.includes(k) && !GLADES_LANDS.includes(k) && k !== GLADE_DOCK && !NORTH_POINT_LANDS.includes(k) && !STRIP_LANDS.includes(k) && !MIAMI_LANDS.includes(k))) {
      expect(inside(SHELF_BOUNDS, l.west, l.north, LAND_REACH + 10), `${l.west},${l.north}`).toBe(true);
      expect(inside(SHELF_BOUNDS, l.east, l.south, LAND_REACH + 10), `${l.east},${l.south}`).toBe(true);
    }
  });

  it('slopes from the bay floor over a drop-off into deep water, smoothly and only ever down', () => {
    expect(offshoreDrop(0)).toBe(0);
    let last = WATER_LEVEL - FLOOR_DEPTH;
    for (let o = 0; o <= 1200; o += 0.5) {
      // Along z 60: south of the keys' bank (cay-bank.ts), which rises out of the deep further north.
      const y = deepSeabedY(SHELF_BOUNDS.east + o, 60);
      expect(y).toBeLessThanOrEqual(last + 1e-9);
      // A reef wall stepped into ledges and cliffs (reef-wall.test.ts), but never sheer: the wall mesh's rows stay close enough.
      expect(last - y).toBeLessThan(0.5 * Math.tan((82 * Math.PI) / 180));
      last = y;
    }
    // Deep past the wall, and deepest far out.
    expect(WATER_LEVEL - deepSeabedY(SHELF_BOUNDS.east + 80, 60)).toBeGreaterThan(40);
    expect(WATER_LEVEL - last).toBeCloseTo(DEEP_DEPTH, 3);
    // seabedY carries on into it: on the plateau's open floor it's the bay floor, out at sea the deep.
    expect(seabedY(lands, 230, -560)).toBeCloseTo(WATER_LEVEL - FLOOR_DEPTH, 9);
    // (North of Cayo Pilar, clear of its beach and the headland Fort Boomer will stand on.)
    expect(seabedY(lands, 600, -330)).toBe(deepSeabedY(600, -330));
    expect(seabedY(lands, 600, -330)).toBeLessThan(WATER_LEVEL - 45);
  });

  it('runs out to about the airspace edge on every side', () => {
    // (Sawgrass Island and North Point have their own annex to the sea: below. North Point sets the east wall.)
    // (Miami, past the channel north, has its own sea: below.)
    const city = lands.filter((l) => !MIAMI_LANDS.includes(l));
    const bay = city.filter((l) => !GLADES_LANDS.includes(l) && l !== GLADE_DOCK && !NORTH_POINT_LANDS.includes(l) && !STRIP_LANDS.includes(l));
    const [w, e, n, s] = [Math.min(...bay.map((l) => l.west)), Math.max(...bay.map((l) => l.east)), Math.min(...bay.map((l) => l.north)), Math.max(...city.map((l) => l.south))];
    const east = Math.max(e, ...NORTH_POINT_LANDS.map((l) => l.east));
    for (const [edge, land] of [[BAY_BOUNDS.west, w], [BAY_BOUNDS.east, east], [BAY_BOUNDS.north, n]] as const) {
      expect(Math.abs(Math.abs(edge - land) - AIRSPACE_MARGIN)).toBeLessThan(50);
    }
    // The south wall stands closer: the far keys south of the airport island are just beyond it (regions.ts).
    expect(BAY_BOUNDS.south - s).toBeGreaterThan(60);
    expect(BAY_BOUNDS.south - s).toBeLessThan(AIRSPACE_MARGIN);
    expect(inBay(-500, -780)).toBe(true);
    expect(inBay(420, 400)).toBe(true);
    expect(inBay(BAY_BOUNDS.east + 1, 0)).toBe(false);
  });

  it('takes in Sawgrass Island, the cruise channel and North Point in an annex, its north wall about the airspace margin past their coasts', () => {
    const coastNorth = Math.min(...GLADE_COAST_POINTS.map((p) => p[1]));
    expect(Math.abs(coastNorth - GLADE_ANNEX.north - AIRSPACE_MARGIN)).toBeLessThan(50);
    expect(Math.abs(NORTH_POINT_ISLE.north - GLADE_ANNEX.north - AIRSPACE_MARGIN)).toBeLessThan(50);
    // Its west wall stays 90 m and more off Northgate (far scenery, x <= 452), and its east wall is the bay's, past North Point.
    expect(GLADE_ANNEX.west - 452).toBeGreaterThanOrEqual(90);
    expect(GLADE_ANNEX.east).toBe(BAY_BOUNDS.east);
    expect(inBay(1500, -2000)).toBe(true);
    expect(inBay(2500, -3000)).toBe(true);
    expect(inBay(5200, -2700)).toBe(true);
    // Across the seam at the bay's old north wall, the sea erodes evenly.
    expect(inBay(1500, -810, 100)).toBe(true);
    expect(inBay(400, -1000)).toBe(false);
    expect(inBay(BAY_BOUNDS.east + 10, -1500)).toBe(false);
    // Its north wall is open: the channel to the Miami sea carries on from it (docs/MIAMI-ISLAND.md), as wide as the annex.
    expect(inBay(1500, -3310)).toBe(true);
    expect(inBay(GLADE_ANNEX.west - 10, -3310)).toBe(false);
    // The walls run round the union's outline: closed (every corner joins exactly two walls) and as long as its perimeter.
    const walls = seaWalls();
    const corners = new Map<string, number>();
    for (const w of walls) for (const k of [`${w.x0},${w.z0}`, `${w.x1},${w.z1}`]) corners.set(k, (corners.get(k) ?? 0) + 1);
    for (const [k, n] of corners) expect(n, k).toBe(2);
    const perimeter = walls.reduce((t, w) => t + Math.hypot(w.x1 - w.x0, w.z1 - w.z0), 0);
    // The L of the bay and the annex, then the channel and the Miami sea hung off the annex's north wall (east walls in line).
    expect(MIAMI_CHANNEL.east - MIAMI_CHANNEL.west).toBe(GLADE_ANNEX.east - GLADE_ANNEX.west);
    const [bw, bh, ah] = [BAY_BOUNDS.east - BAY_BOUNDS.west, BAY_BOUNDS.south - BAY_BOUNDS.north, BAY_BOUNDS.north - GLADE_ANNEX.north];
    const miami = 2 * (MIAMI_SEA.east - MIAMI_SEA.west) + 2 * (MIAMI_SEA.south - MIAMI_SEA.north) + 2 * (MIAMI_CHANNEL.south - MIAMI_CHANNEL.north) - 2 * (MIAMI_CHANNEL.east - MIAMI_CHANNEL.west);
    expect(perimeter).toBeCloseTo(2 * bw + 2 * bh + 2 * ah + miami, 6);
    // Every wall faces away from the sea: a step out across it leaves the bounds.
    for (const w of walls) {
      const [mx, mz] = [(w.x0 + w.x1) / 2, (w.z0 + w.z1) / 2];
      expect(inBay(mx - w.nx * 5, mz - w.nz * 5)).toBe(true);
      expect(inBay(mx + w.nx * 5, mz + w.nz * 5)).toBe(false);
    }
  });

  it('opens north through a channel into the Miami sea, with no wall inside any of its rectangles (docs/MIAMI-ISLAND.md)', () => {
    for (const w of seaWalls()) {
      for (const b of SEA_BOUNDS) {
        // A wall's middle is never strictly inside another rectangle.
        const [mx, mz] = [(w.x0 + w.x1) / 2, (w.z0 + w.z1) / 2];
        expect(mx > b.west && mx < b.east && mz > b.north && mz < b.south, `${mx},${mz}`).toBe(false);
      }
    }
    // Swim from the bay up past Sawgrass Island, through the channel, to South Beach and on to Brickell.
    const O = MIAMI_ORIGIN;
    expect(inBay(2000, -500)).toBe(true);
    expect(inBay(2000, -3000)).toBe(true);
    expect(inBay(2000, -4000)).toBe(true);
    expect(inBay(O.x - 1500, O.z - 1100)).toBe(true);
    expect(inBay(O.x - 5500, O.z + 1900)).toBe(true);
    // West of the channel, the Northgate backdrop (x <= 452) stays outside, and the bay's south wall is whole again: the
    // airport island's water is the bay's and nothing is open south of it.
    expect(inBay(300, -4000)).toBe(false);
    expect(MIAMI_CHANNEL.west - 452).toBeGreaterThanOrEqual(90);
    expect(inBay(2000, BAY_BOUNDS.south + 10)).toBe(false);
    for (const b of SEA_BOUNDS) expect(b.south).toBeLessThanOrEqual(BAY_BOUNDS.south);
    // Every Miami land is inside the Miami sea (the mainland runs out to its west, north and south walls: MI3).
    for (const l of MIAMI_LANDS) expect(inside(MIAMI_SEA, l.west, l.north, 0) && inside(MIAMI_SEA, l.east, l.south, 0), l.name).toBe(true);
    // Biscayne Bay is a shallow flat (2 to 4 m), not the open sea's 59 m, and the Atlantic off the beach deepens slowly.
    for (const [x, z] of [[O.x - 3000, O.z - 100], [O.x - 5000, O.z - 1100], [O.x - 1500, O.z + 2400]] as const) {
      const depth = WATER_LEVEL - seabedY(lands, x, z);
      expect(depth, `${x},${z}`).toBeGreaterThan(1.5);
      expect(depth, `${x},${z}`).toBeLessThan(4.5);
    }
    const off = WATER_LEVEL - seabedY(lands, O.x + 800, O.z - 1100);
    expect(off).toBeGreaterThan(4);
    expect(off).toBeLessThan(13);
    // South in the channel it falls to the open sea's deep.
    expect(WATER_LEVEL - seabedY(lands, 3000, MIAMI_CHANNEL.north + 800)).toBeGreaterThan(40);
  });

  it('fences off the pocket rooms south of the mainland, over the plateau\'s floor', () => {
    for (const b of [...CASINO_STATICS, ...TOWER_STATICS].filter((s) => s.z > 100)) {
      expect(inside(POCKET_ZONE, b.x - b.hx, b.z - b.hz, 3) && inside(POCKET_ZONE, b.x + b.hx, b.z + b.hz, 3)).toBe(true);
    }
    expect(inside(SHELF_BOUNDS, POCKET_ZONE.west, POCKET_ZONE.north, 20) && inside(SHELF_BOUNDS, POCKET_ZONE.east, POCKET_ZONE.south, 20)).toBe(true);
    // The floor under the rooms stays the bay floor (props and seats there query it).
    for (let x = POCKET_ZONE.west; x <= POCKET_ZONE.east; x += 8) expect(seabedY(lands, x, POCKET_ZONE.south)).toBeCloseTo(WATER_LEVEL - FLOOR_DEPTH, 9);
    expect(inBay(0, 170)).toBe(false);
    expect(openWater(lands, 0, 170, 2)).toBe(false);
    expect(openWater(lands, 0, 300, 2)).toBe(true);
  });

  it('keeps a deep, clear spot for a big wreck, away from the reefs', () => {
    const { x, z, radius } = DEEP_WRECK_SITE;
    expect(outsideShelf(x, z)).toBeGreaterThan(80);
    for (let a = 0; a < Math.PI * 2; a += 0.5) {
      const depth = WATER_LEVEL - seabedY(lands, x + Math.cos(a) * radius, z + Math.sin(a) * radius);
      expect(depth).toBeGreaterThan(35);
    }
    expect(openWater(lands, x, z, 40, radius)).toBe(true);
    for (const s of [...REEF_SITES, ...WRECKS]) expect(Math.hypot(s.x - x, s.z - z)).toBeGreaterThan(radius + 100);
    // Open ocean water there: blue and clear.
    expect(waterClarity(x, z)).toBe(1);
  });

  it('walls the sea off from the deep floor up, so nobody slips under the edge', () => {
    const sim = new Simulation(CITY_WITH_BASE);
    const y = WATER_LEVEL - DEEP_DEPTH + 1;
    // Low along the deep floor toward the east edge, and toward the pocket fence from the south.
    expect(sim.physics.raycast(BAY_BOUNDS.east - 20, y, 0, 1, 0, 0, 40)?.t).toBeLessThan(25);
    expect(sim.physics.raycast(0, WATER_LEVEL - FLOOR_DEPTH + 0.5, POCKET_ZONE.south + 20, 0, 0, -1, 40)?.t).toBeLessThan(25);
    sim.dispose();
  });

  it('lets a swimmer far offshore dive to the deep floor and stop just above it', () => {
    const sim = new Simulation(CITY_WITH_BASE);
    // Beside the shipwreck's spot, clear of it.
    const x = DEEP_WRECK_SITE.x + DEEP_WRECK_SITE.radius + 20;
    const z = DEEP_WRECK_SITE.z;
    sim.setPlayer(1, { x, y: WATER_LEVEL, z, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
    const p = sim.players.get(1)!;
    startSwimming(p, x, z);
    p.scuba = true;
    let seq = 0;
    const still: Omit<InputCommand, 'seq'> = { moveX: 0, moveZ: 0, yaw: 0, buttons: Buttons.Dive };
    for (let i = 0; i < 30 * 60; i++) sim.applyInput(1, { seq: ++seq, ...still }, TICK_DT);
    const q = sim.players.get(1)!;
    const floor = seabedY(lands, q.x, q.z);
    expect(floor).toBeLessThan(WATER_LEVEL - 35);
    expect(q.y + SWIM_DRAFT).toBeGreaterThan(floor);
    expect(q.y + SWIM_DRAFT).toBeLessThan(floor + 0.5);
    sim.dispose();
  });
});

describe('rocks on the drop-off', () => {
  // The tallest solid rock along the north side, where a swimmer can come at it from out at sea.
  const rock = wallRocks()
    .filter((r) => Math.max(r.sx, r.sz) >= SOLID_ROCK && r.z < SHELF_BOUNDS.north - 15 && r.x > -200 && r.x < 100)
    .sort((a, b) => rockTopY(lands, b.x, b.z) - deepSeabedY(b.x, b.z) - (rockTopY(lands, a.x, a.z) - deepSeabedY(a.x, a.z)))[0]!;

  function diver(x: number, y: number, z: number) {
    const sim = new Simulation(CITY_WITH_BASE);
    sim.setPlayer(1, { x, y: WATER_LEVEL, z, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
    const p = sim.players.get(1)!;
    startSwimming(p, x, z);
    p.scuba = true;
    p.y = y;
    let seq = 0;
    const run = (input: Omit<InputCommand, 'seq'>, ticks: number) => {
      for (let i = 0; i < ticks; i++) sim.applyInput(1, { seq: ++seq, ...input }, TICK_DT);
      return sim.players.get(1)!;
    };
    return { sim, run };
  }

  it('stand under a swimmer: diving onto one stops on its top', () => {
    const top = rockTopY(lands, rock.x, rock.z);
    expect(top).toBeGreaterThan(deepSeabedY(rock.x, rock.z) + 0.5);
    const { sim, run } = diver(rock.x, WATER_LEVEL - 2, rock.z);
    const p = run({ moveX: 0, moveZ: 0, yaw: 0, buttons: Buttons.Dive }, 30 * 40);
    // Feet on the rock.
    expect(p.y).toBeGreaterThan(top);
    expect(p.y).toBeLessThan(top + 0.1);
    expect(swimFloor(lands, p.x, p.z)).toBe(top);
    sim.dispose();
  });

  it('stop a swimmer coming at one low from the open sea, who can then rise and swim over it', () => {
    // Out from the rock (north, past the wall), low enough that the rock stands well above the swimmer.
    const top = rockTopY(lands, rock.x, rock.z);
    const start = { x: rock.x, z: rock.z - 25 };
    const y = Math.max(top - 2.5, deepSeabedY(start.x, start.z) - 0.5);
    const { sim, run } = diver(start.x, y, start.z);
    // Swim south at it, holding depth: never into the rock's box.
    const south: Omit<InputCommand, 'seq'> = { moveX: 0, moveZ: 1, yaw: 0, buttons: 0 };
    let p = run(south, 30 * 12);
    expect(rockTopY(lands, p.x, p.z)).toBeLessThan(p.y + 0.5);
    expect(p.z).toBeLessThan(rock.z);
    // Rise and carry on: over it.
    run({ ...south, buttons: Buttons.Rise }, 30 * 3);
    p = run(south, 30 * 12);
    expect(p.z).toBeGreaterThan(rock.z);
    sim.dispose();
  });

  it('stop a diver at a cliff in the reef wall rather than popping them up it, and let them rise over it', () => {
    // A cliff on the north wall: the seabed a metre further in stands well over the ledge at its foot.
    let cliff: { x: number; z: number; top: number } | undefined;
    for (let x = -150; x < 100 && !cliff; x += 1.7) {
      for (let o = 14; o < 34; o += 0.25) {
        const lower = deepSeabedY(x, SHELF_BOUNDS.north - o - 1.2);
        const upper = deepSeabedY(x, SHELF_BOUNDS.north - o);
        if (upper - lower > 2.5) {
          cliff = { x, z: SHELF_BOUNDS.north - o - 1.2, top: upper };
          break;
        }
      }
    }
    expect(cliff).toBeDefined();
    const { x, z, top } = cliff!;
    const start = { x, z: z - 1.5 };
    const { sim, run } = diver(start.x, seabedY(lands, start.x, start.z) + 0.1, start.z);
    // Swim south, into the cliff, holding depth: the diver stays at its foot, never lifted by more than a stroke a tick.
    const south: Omit<InputCommand, 'seq'> = { moveX: 0, moveZ: 1, yaw: 0, buttons: 0 };
    let last = sim.players.get(1)!.y;
    for (let i = 0; i < 30 * 3; i++) {
      const p = run(south, 1);
      expect(p.y - last).toBeLessThan(0.4);
      last = p.y;
    }
    let p = sim.players.get(1)!;
    expect(p.y).toBeLessThan(top - 1);
    expect(p.z).toBeLessThan(z + 1.2);
    // Rise and carry on: up over the cliff and onto the ledge above.
    run({ ...south, buttons: Buttons.Rise }, 30 * 3);
    p = run(south, 30 * 4);
    expect(p.z).toBeGreaterThan(z + 1.2);
    sim.dispose();
  });
});
