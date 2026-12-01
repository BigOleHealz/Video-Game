import { beforeAll, describe, expect, it } from 'vitest';
import { TICK_DT } from './constants';
import { initPhysics } from './physics';
import { Simulation } from './sim';
import { VehicleModel } from './boat';
import { TANK } from './armor';
import { carSpec, createVehicle, type VehicleState } from './vehicle';
import { CITY } from './world/city';
import { CASA_WALLS } from './estates/casa-luma';
import { MARE_WALLS } from './estates/palazzo-mare';
import { PANEL_LENGTH, TANK_WALL_KEEP, WALL_BLAST_MAX, WALL_STRENGTH, WallField, wallBlastReach, wallBreak, wallPanels } from './breakable-walls';

beforeAll(() => initPhysics());

/** A car on the middle street at x, heading south (+Z) into Casa Luma's street wall (z -429) at `speed`. */
function atCasaWall(sim: Simulation, x: number, speed: number, extra: Partial<VehicleState> = {}): VehicleState {
  const v = { ...createVehicle(1, x, -436, Math.PI), ...extra };
  v.speed = speed;
  sim.setVehicle(v);
  return sim.vehicles.get(1)!;
}

const drive = (sim: Simulation, v: VehicleState, ticks: number, throttle = 0) => {
  for (let i = 0; i < ticks; i++) sim.driveAI(v, { throttle, steer: 0 }, TICK_DT);
};

describe('breakable walls', () => {
  it('cut each run into panels about two metres long that cover it end to end, ids in order', () => {
    const panels = wallPanels(CASA_WALLS);
    expect(panels.map((p) => p.id)).toEqual(panels.map((_, i) => i));
    CASA_WALLS.forEach((r, i) => {
      const own = panels.filter((p) => p.run === i);
      if (r.pier) {
        // A pier is one panel.
        expect(own).toHaveLength(1);
        return;
      }
      expect(own[0]!.from).toBeCloseTo(r.from, 6);
      expect(own.at(-1)!.to).toBeCloseTo(r.to, 6);
      for (const p of own) {
        expect(p.to - p.from).toBeGreaterThan(PANEL_LENGTH * 0.66);
        expect(p.to - p.from).toBeLessThan(PANEL_LENGTH * 1.5);
        expect(p.hy * 2).toBeCloseTo(r.height, 6);
      }
    });
  });

  it('break by momentum: a heavy vehicle needs less speed than a light one, and the tank goes through at a crawl', () => {
    const s = WALL_STRENGTH.garden;
    // A 1500 kg sedan: held at 40 km/h, through at 45.
    expect(wallBreak(s, 1500, 11.1, false)).toBeNull();
    expect(wallBreak(s, 1500, 12.5, false)).not.toBeNull();
    // A 1900 kg pickup gets through at 36 km/h, where the 1100 kg compact doesn't.
    expect(wallBreak(s, 1900, 10, false)).not.toBeNull();
    expect(wallBreak(s, 1100, 10, false)).toBeNull();
    // Just through nearly stops it; far harder barely slows it.
    const just = wallBreak(s, 1500, s / 1500 + 0.01, false)!;
    const hard = wallBreak(s, 1500, (4 * s) / 1500, false)!;
    expect(just).toBeLessThan(0.35);
    expect(hard).toBeGreaterThan(0.8);
    // The palazzo's wall is stronger than the garden wall.
    expect(wallBreak(WALL_STRENGTH.estate, 1500, 16.7, false)).toBeNull();
    expect(wallBreak(s, 60000, 0.5, true)).toBe(TANK_WALL_KEEP);
    expect(wallBreak(s, 60000, 0.1, true)).toBeNull();
  });

  it('a car hitting Casa Luma\'s wall fast enough smashes through a car-wide hole, slowed and damaged', () => {
    const sim = new Simulation(CITY);
    const crashes: number[] = [];
    sim.onCrash = (_v, incoming) => crashes.push(incoming);
    const broken: number[][] = [];
    sim.onWallBreak = (ids) => broken.push([...ids]);
    const speed = (2.2 * WALL_STRENGTH.garden) / carSpec(createVehicle(1, 0, 0, 0)).mass;
    const v = atCasaWall(sim, -45, speed);
    drive(sim, v, 20);
    // The wall, then the hedge behind it.
    expect(broken.map((ids) => sim.walls.runs[sim.walls.panels[ids[0]!]!.run]!.surface)).toEqual(['travertine', 'hedge']);
    // The panel it hit and whatever else its bumper spanned: one or two panels, never the whole run.
    expect(broken[0]!.length).toBeGreaterThanOrEqual(1);
    expect(broken[0]!.length).toBeLessThanOrEqual(2);
    for (const id of broken[0]!) expect(sim.walls.isStanding(id)).toBe(false);
    // Through and across the lawn, slower than it came.
    expect(v.z).toBeGreaterThan(-424);
    expect(Math.abs(v.speed)).toBeLessThan(speed * 0.8);
    expect(Math.abs(v.speed)).toBeGreaterThan(speed * 0.3);
    // It hurt, in proportion to what the wall took out of it.
    expect(crashes.length).toBeGreaterThan(0);
    expect(Math.max(...crashes)).toBeGreaterThan(speed * 0.2);
    // The blocks go on along the car's path.
    const hit = sim.walls.broken.get(broken[0]![0]!)!;
    expect(hit.vz).toBeGreaterThan(5);
  });

  it('a car too slow for the wall just crashes into it and stops', () => {
    const sim = new Simulation(CITY);
    const broken: number[] = [];
    sim.onWallBreak = (ids) => broken.push(...ids);
    const speed = (0.8 * WALL_STRENGTH.garden) / carSpec(createVehicle(1, 0, 0, 0)).mass;
    const v = atCasaWall(sim, -45, speed);
    drive(sim, v, 40);
    expect(broken).toEqual([]);
    expect(sim.walls.broken.size).toBe(0);
    expect(v.z).toBeLessThan(-429);
  });

  it('the tank drives through the wall at a walking pace', () => {
    const sim = new Simulation(CITY);
    const tank = atCasaWall(sim, -45, 0, { model: VehicleModel.Tank, turret: 0, gun: 0 });
    let top = 0;
    for (let i = 0; i < 300 && sim.walls.broken.size === 0; i++) {
      sim.driveAI(tank, { throttle: 0.12, steer: 0 }, TICK_DT);
      top = Math.max(top, Math.abs(tank.speed));
    }
    expect(sim.walls.broken.size).toBeGreaterThan(0);
    expect(top).toBeLessThan(3);
    // A tank-wide hole, not the run: every panel down overlaps the hull's width.
    for (const id of sim.walls.broken.keys()) {
      const p = sim.walls.panels[id]!;
      expect(p.to).toBeGreaterThan(-45 - TANK.halfWidth);
      expect(p.from).toBeLessThan(-45 + TANK.halfWidth);
    }
    drive(sim, tank, 240, 0.12);
    expect(tank.z).toBeGreaterThan(-427);
  });

  it('Palazzo Mare\'s coral wall holds a car that would break the garden wall', () => {
    const sim = new Simulation(CITY);
    const mass = carSpec(createVehicle(1, 0, 0, 0)).mass;
    const speed = (1.1 * WALL_STRENGTH.garden) / mass;
    expect(speed * mass).toBeLessThan(WALL_STRENGTH.estate);
    // North (-Z) up the middle street into the palazzo's wall (z -445.6), between its piers.
    const v = createVehicle(1, 13.2, -438, 0);
    v.speed = speed;
    sim.setVehicle(v);
    const car = sim.vehicles.get(1)!;
    drive(sim, car, 40);
    expect(sim.walls.broken.size).toBe(0);
    expect(car.z).toBeGreaterThan(-445.6);
    expect(MARE_WALLS.every((r) => r.strength === (r.pier ? WALL_STRENGTH.pier : WALL_STRENGTH.estate))).toBe(true);
  });

  it('a broken panel lets things through until it stands again', () => {
    const sim = new Simulation(CITY);
    const casaRun = sim.walls.runs.findIndex((r) => r.owner === 'casa' && r.surface === 'travertine');
    const panel = sim.walls.panels.find((p) => p.run === casaRun && p.from < -45 && p.to > -45)!;
    const before = sim.physics.sweepBox(99, -45, -436, Math.PI, 0, 0);
    expect(before).toBeNull();
    // A car-wide hole: the panel and the one beside it that the car overlaps.
    const hole = [panel.id, ...sim.walls.besides(panel.id, -45, 1)];
    for (const id of hole) {
      sim.walls.break(id, { at: 0, vx: 0, vz: 0 });
      sim.physics.setWallStanding(id, false);
    }
    // Slow: at 9 m/s it gets through the hole and pushes through the hedge, which a car always does.
    const v = atCasaWall(sim, -45, 9);
    drive(sim, v, 60);
    expect(v.z).toBeGreaterThan(-426);
    for (const id of hole) expect(sim.restoreWall(id)).toBe(true);
    expect(sim.walls.isStanding(panel.id)).toBe(true);
    // Standing again, it stops a car as slow as that.
    const again = atCasaWall(sim, -45, 9);
    drive(sim, again, 60);
    expect(again.z).toBeLessThan(-429);
  });

  it('a client keeps a break it predicted until the server confirms it, and takes the server\'s breaks and rebuilds', () => {
    const field = new WallField(CASA_WALLS);
    field.break(3, { at: 100, vx: 1, vz: 0 });
    // The server hasn't heard of it yet: kept within the grace.
    expect(field.applyServer([], 105, 30)).toEqual({ down: [], up: [] });
    // Long after, the server never broke it: it stands again.
    expect(field.applyServer([], 200, 30)).toEqual({ down: [], up: [3] });
    expect(field.applyServer([{ id: 5, at: 210, vx: 0, vz: 2 }], 215, 30)).toEqual({ down: [5], up: [] });
    expect(field.lastHit(field.panels[5]!.run)).toBe(210);
    expect(field.applyServer([], 300, 30)).toEqual({ down: [], up: [5] });
  });

  it('every pier of both mansions is a breakable panel (one at the palazzo\'s corner), and both gates have their two', () => {
    const casa = CASA_WALLS.filter((r) => r.pier);
    const mare = MARE_WALLS.filter((r) => r.pier);
    expect(casa).toHaveLength(2);
    // Eleven along the street, ten up the avenue (the corner one counted once), and the two tall gate piers.
    expect(mare).toHaveLength(23);
    expect(mare.filter((r) => r.finial)).toHaveLength(2);
    const corners = mare.filter((r) => !r.alongX).map((r) => (r.from + r.to) / 2);
    expect(corners.every((z) => z < -445.6 - 1)).toBe(true);
  });

  it('a blast reaches further into weaker walls and with more power, and opens a hole about three panels wide', () => {
    expect(wallBlastReach(WALL_STRENGTH.garden, 1.5)).toBeGreaterThan(wallBlastReach(WALL_STRENGTH.garden, 1));
    expect(wallBlastReach(WALL_STRENGTH.estate, 1)).toBeLessThan(wallBlastReach(WALL_STRENGTH.garden, 1));
    expect(wallBlastReach(WALL_STRENGTH.hedge, 1.5)).toBe(WALL_BLAST_MAX);
    const sim = new Simulation(CITY);
    // An RPG going off just short of Casa Luma's street wall (its north face at z -429), mid-lot.
    const broke = sim.blastWalls(-45, 1, -429.3, 1);
    const wall = broke.filter((id) => sim.walls.runs[sim.walls.panels[id]!.run]!.surface === 'travertine');
    expect(wall.length).toBeGreaterThanOrEqual(2);
    expect(wall.length).toBeLessThanOrEqual(3);
    for (const id of broke) {
      expect(sim.walls.isStanding(id)).toBe(false);
      // Blown into the grounds, away from the blast.
      expect(sim.walls.broken.get(id)!.vz).toBeGreaterThan(0);
    }
    // Far along the run, untouched.
    expect(broke.every((id) => Math.abs(sim.walls.panels[id]!.x + 45) < 6)).toBe(true);
    // Through the gap now: a ray at bumper height passes where the wall stood.
    expect(sim.physics.raycast(-45, 0.6, -431, 0, 0, 1, 2.5)).toBeNull();
    // A second blast on the same spot breaks nothing new there.
    expect(sim.blastWalls(-45, 1, -429.3, 1).filter((id) => wall.includes(id))).toEqual([]);
  });

  it('a tank shell at a palazzo pier topples it and the wall either side of it', () => {
    const sim = new Simulation(CITY);
    const pier = sim.walls.panels.find((p) => sim.walls.runs[p.run]!.pier && Math.abs(p.x - 14.5) < 0.1)!;
    // On the street side of it, at chest height.
    const broke = sim.blastWalls(pier.x, 1.3, pier.z + pier.hz + 0.25, 1.5);
    expect(broke).toContain(pier.id);
    expect(broke.filter((id) => sim.walls.runs[sim.walls.panels[id]!.run]!.surface === 'coral' && !sim.walls.runs[sim.walls.panels[id]!.run]!.pier).length).toBeGreaterThanOrEqual(2);
    // The next pier along (5.9 m off) stands.
    const next = sim.walls.panels.find((p) => sim.walls.runs[p.run]!.pier && Math.abs(p.x - 20.4) < 0.1)!;
    expect(sim.walls.isStanding(next.id)).toBe(true);
  });

  it('the tank rams a palazzo pier down; a car that breaks the wall bounces off it', () => {
    const pierAt = (sim: Simulation) => sim.walls.panels.find((p) => sim.walls.runs[p.run]!.pier && Math.abs(p.x - 14.5) < 0.1)!;
    const sim = new Simulation(CITY);
    // North (-Z) up the middle street square onto the pier.
    const tank = { ...createVehicle(1, 14.5, -440, 0), model: VehicleModel.Tank, turret: 0, gun: 0 };
    sim.setVehicle(tank);
    const t = sim.vehicles.get(1)!;
    for (let i = 0; i < 300 && sim.walls.isStanding(pierAt(sim).id); i++) sim.driveAI(t, { throttle: 0.15, steer: 0 }, TICK_DT);
    expect(sim.walls.isStanding(pierAt(sim).id)).toBe(false);

    const sim2 = new Simulation(CITY);
    const mass = carSpec(createVehicle(1, 0, 0, 0)).mass;
    const v = createVehicle(1, 14.5, -438, 0);
    v.speed = (1.1 * WALL_STRENGTH.estate) / mass;
    expect(v.speed * mass).toBeLessThan(WALL_STRENGTH.pier);
    sim2.setVehicle(v);
    drive(sim2, sim2.vehicles.get(1)!, 40);
    expect(sim2.walls.isStanding(pierAt(sim2).id)).toBe(true);
  });
});
