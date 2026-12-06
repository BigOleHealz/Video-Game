import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics, PhysicsWorld } from '../physics';
import { seabedY, WATER_LEVEL } from '../water';
import { CITY } from './city';
import { GLADE_DOCK } from './glades';
import { BOARDWALK, boardwalkPoints, gladeWorksStand, gladeWorksStatics, STATION, TOWER, towerPlatform } from './glades-station';

beforeAll(() => initPhysics());

/** Walks a character toward each point in turn; returns where it got to. */
function walk(physics: PhysicsWorld, id: number, pts: readonly (readonly [number, number])[]): { x: number; y: number; z: number } {
  let p = { x: pts[0]![0], y: 0, z: pts[0]![1] };
  for (let i = 1; i < pts.length; i++) {
    const [tx, tz] = pts[i]!;
    for (let step = 0; step < 6000 && Math.hypot(tx - p.x, tz - p.z) > 0.3; step++) {
      const d = Math.hypot(tx - p.x, tz - p.z);
      const v = Math.min(0.15, d) / d;
      p = physics.moveCharacter(id, (tx - p.x) * v, (tz - p.z) * v);
    }
  }
  return p;
}

describe('Sawgrass Island visitor works', () => {
  it('puts the dock out to boat depth', () => {
    expect(CITY.lands).toContain(GLADE_DOCK);
    const head = WATER_LEVEL - seabedY(CITY.lands, (GLADE_DOCK.west + GLADE_DOCK.east) / 2, GLADE_DOCK.south - 1);
    expect(head).toBeGreaterThan(1.2);
  });

  it('carries a walker from the station down the dock and round the boardwalk loop', () => {
    const physics = new PhysicsWorld(CITY);
    // From the station's porch, down its steps.
    const porchZ = STATION.z + STATION.hz + 1;
    physics.addCharacter(1, STATION.x, MOUND_FLOOR(), porchZ);
    const steps = walk(physics, 1, [[STATION.x, porchZ], [STATION.x, porchZ + 5]]);
    expect(steps.z).toBeGreaterThan(porchZ + 4.5);
    expect(steps.y).toBeGreaterThan(3);
    // Down to the dock's head.
    const dx = (GLADE_DOCK.west + GLADE_DOCK.east) / 2;
    const dock = walk(physics, 1, [[steps.x, steps.z], [dx, GLADE_DOCK.north + 2], [dx, GLADE_DOCK.south - 1]]);
    expect(Math.abs(dock.z - (GLADE_DOCK.south - 1))).toBeLessThan(0.4);
    expect(Math.abs(dock.y)).toBeLessThan(0.05);
    // Back up and along the boardwalk, leg by leg, to the tower.
    const pts = boardwalkPoints();
    const start = pts[0]!;
    walk(physics, 1, [[dock.x, dock.z], [dx, GLADE_DOCK.north + 2], [start[0], start[1]]]);
    let p = { x: start[0], y: 0, z: start[1] };
    // Round the whole loop (through the tower's ground floor at its far end) and back onto the mound.
    for (let k = 1; k < pts.length; k++) {
      p = walk(physics, 1, [[p.x, p.z], pts[k]!]);
      expect(Math.hypot(p.x - pts[k]![0], p.z - pts[k]![1])).toBeLessThan(0.4);
      if (k < pts.length - 1) expect(Math.abs(p.y - BOARDWALK.top)).toBeLessThan(0.05);
    }
    expect(p.y).toBeGreaterThan(2);
    physics.removeCharacter(1);
  });

  it('has a tower a walker climbs, flight by flight, to the platform', () => {
    const physics = new PhysicsWorld(CITY);
    const { x, z, half, landing: L } = TOWER;
    const [e, w, n, s] = [x + half - L / 2, x - half + L / 2, z - half + L / 2, z + half - L / 2];
    physics.addCharacter(1, x, BOARDWALK.top, z + half + 2);
    const top = walk(physics, 1, [[x, z + half + 2], [e, s], [e, n], [w, n], [w, s], [e, s], [e, z]]);
    expect(Math.abs(top.z - z)).toBeLessThan(0.4);
    expect(Math.abs(top.y - towerPlatform())).toBeLessThan(0.05);
    // And all the way back down.
    const down = walk(physics, 1, [[top.x, top.z], [e, s], [w, s], [w, n], [e, n], [e, s], [x, z + half + 2]]);
    expect(Math.abs(down.y - BOARDWALK.top)).toBeLessThan(0.05);
    physics.removeCharacter(1);
  });

  it('keeps waders from walking under the boardwalk', () => {
    const physics = new PhysicsWorld(CITY);
    // The leg from (1815, -1250) to (1840, -1400) crosses z -1300 at x ~1823.3.
    const bed = seabedY(CITY.lands, 1835, -1300);
    expect(WATER_LEVEL - bed).toBeLessThan(1.25);
    physics.addCharacter(1, 1835, bed, -1300);
    const p = walk(physics, 1, [[1835, -1300], [1810, -1300]]);
    expect(p.x).toBeGreaterThan(1823.3);
    // And a stand on the deck needs the feet near it.
    expect(gladeWorksStand(1823.3, -1300, bed)).toBeUndefined();
    expect(gladeWorksStand(1823.3, -1300, BOARDWALK.top)).toBe(BOARDWALK.top);
    physics.removeCharacter(1);
  });

  it('builds the same solids every time', () => {
    expect(gladeWorksStatics()).toEqual(gladeWorksStatics());
  });
});

function MOUND_FLOOR(): number {
  return gladeWorksStand(STATION.x, STATION.z + STATION.hz + 1, undefined)!;
}
