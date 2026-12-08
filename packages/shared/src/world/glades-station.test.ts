import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics, PhysicsWorld } from '../physics';
import { AIRBOAT, createBoat, stepBoat, VehicleModel } from '../boat';
import { TICK_DT } from '../constants';
import { seabedY, WATER_LEVEL } from '../water';
import { CITY } from './city';
import { GLADE_DOCK } from './glades';
import { BOARDWALK, BOARDWALK_SPAN, BOARDWALK_SPANS, boardwalkDeckTop, boardwalkLegs, boardwalkPoints, boardwalkTop, gladeCoveEdge, gladeWorksStand, gladeWorksStatics, nearGladeWorks, STATION, TOWER, towerPlatform } from './glades-station';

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

  // #1074: the loop fenced the prairie inside it off from boats.
  describe('raised spans where boats cross the loop', () => {
    const legs = boardwalkLegs();
    /** A point `along` leg `leg` and `across` it (positive to the leg's right, looking along it). */
    const at = (leg: number, along: number, across: number): [number, number] => {
      const l = legs[leg]!;
      return [l.ax + l.dx * along - l.dz * across, l.az + l.dz * along + l.dx * across];
    };
    /** The yaw that heads a boat straight across leg `leg`, from its right to its left (forward is (-sin yaw, -cos yaw)). */
    const across = (leg: number): number => {
      const l = legs[leg]!;
      return Math.atan2(-l.dz, l.dx);
    };
    /** Drives an airboat flat out across leg `leg` at `along`, from 30 m off its right side; how far across it got. */
    const cross = (physics: PhysicsWorld, id: number, leg: number, along: number): number => {
      const [x, z] = at(leg, along, 30);
      const v = createBoat(id, x, z, across(leg), VehicleModel.Airboat);
      physics.addBox(id, AIRBOAT, x, z, v.yaw, AIRBOAT.centre);
      for (let i = 0; i < Math.round(8 / TICK_DT); i++) stepBoat(v, { throttle: 1, steer: 0 }, TICK_DT, physics);
      const l = legs[leg]!;
      return -((v.x - l.ax) * -l.dz + (v.z - l.az) * l.dx);
    };

    it('lifts the deck clear of an airboat over open water, up ramps a walker can climb', () => {
      expect(BOARDWALK_SPAN.top - BOARDWALK_SPAN.depth - WATER_LEVEL).toBeGreaterThan(AIRBOAT.airDraft + 0.3);
      for (const { leg, along } of BOARDWALK_SPANS) {
        const l = legs[leg]!;
        expect(boardwalkDeckTop(leg, along)).toBeCloseTo(BOARDWALK_SPAN.top, 6);
        // Level at both ends of the leg (its corners), never steeper than 1 in 12, and no step anywhere.
        expect(boardwalkDeckTop(leg, 2)).toBe(BOARDWALK.top);
        expect(boardwalkDeckTop(leg, l.len - 2)).toBe(BOARDWALK.top);
        for (let s = 0; s < l.len; s += 0.25) expect(Math.abs(boardwalkDeckTop(leg, s + 0.25) - boardwalkDeckTop(leg, s))).toBeLessThan(0.25 / 12 + 1e-6);
        // The walk stands on it; a swimmer under the span is under it.
        const [x, z] = at(leg, along, 0);
        expect(boardwalkTop(x, z)).toBeCloseTo(BOARDWALK_SPAN.top, 6);
        expect(gladeWorksStand(x, z, BOARDWALK_SPAN.top)).toBeCloseTo(BOARDWALK_SPAN.top, 6);
        expect(gladeWorksStand(x, z, WATER_LEVEL)).toBeUndefined();
      }
    });

    it('lets an airboat through under each span, and stops it at the rest of the loop', () => {
      const physics = new PhysicsWorld(CITY);
      BOARDWALK_SPANS.forEach(({ leg, along }, i) => {
        expect(cross(physics, 10 + i, leg, along)).toBeGreaterThan(20);
        // Away from the span the walk is solid to the bed: she stops on its right side.
        expect(cross(physics, 20 + i, leg, along - 50)).toBeLessThan(-AIRBOAT.halfWidth);
      });
    });

    it('carries a walker up over each span and down again', () => {
      const physics = new PhysicsWorld(CITY);
      for (const { leg } of BOARDWALK_SPANS) {
        const l = legs[leg]!;
        const [x0, z0] = at(leg, 3, 0);
        physics.addCharacter(1, x0, BOARDWALK.top, z0);
        let peak = -Infinity;
        let p = { x: x0, y: BOARDWALK.top, z: z0 };
        for (let s = 5; s <= l.len - 3; s += 2) {
          p = walk(physics, 1, [[p.x, p.z], at(leg, s, 0)]);
          // Never off the deck's line: the rails up the ramps hold it.
          expect(Math.abs(p.y - boardwalkDeckTop(leg, s))).toBeLessThan(0.05);
          peak = Math.max(peak, p.y);
          const [tx, tz] = at(leg, s, 0);
          expect(Math.hypot(p.x - tx, p.z - tz)).toBeLessThan(0.4);
        }
        expect(peak).toBeCloseTo(BOARDWALK_SPAN.top, 1);
        expect(p.y).toBeCloseTo(BOARDWALK.top, 4);
        physics.removeCharacter(1);
      }
    });
  });

  it('builds the same solids every time', () => {
    expect(gladeWorksStatics()).toEqual(gladeWorksStatics());
  });
});

function MOUND_FLOOR(): number {
  return gladeWorksStand(STATION.x, STATION.z + STATION.hz + 1, undefined)!;
}

describe("the ranger station dock's cove", () => {
  it('clears the berths and the water off the end, with a wandering edge, and stops at the mound', () => {
    // The berths either side of the dock and the turning water off its end are inside.
    for (const [x, z] of [[GLADE_DOCK.west - 4, -1031], [GLADE_DOCK.east + 4, -1031], [(GLADE_DOCK.west + GLADE_DOCK.east) / 2, GLADE_DOCK.south + 6]] as const) expect(gladeCoveEdge(x, z)).toBeLessThan(-3);
    // Well out in the mangroves, and north of the dock's root (the mound), it's outside.
    expect(gladeCoveEdge(GLADE_DOCK.east + 25, -1031)).toBeGreaterThan(0);
    expect(gladeCoveEdge((GLADE_DOCK.west + GLADE_DOCK.east) / 2, GLADE_DOCK.north - 3)).toBeGreaterThan(0);
    // Its reach out from the dock's side changes along the dock: not a ruled box.
    const reach = [-1043, -1036, -1029, -1022].map((z) => {
      let x = GLADE_DOCK.east;
      while (gladeCoveEdge(x, z) < 0) x += 0.1;
      return x - GLADE_DOCK.east;
    });
    expect(Math.max(...reach) - Math.min(...reach)).toBeGreaterThan(1.5);
    expect(nearGladeWorks(GLADE_DOCK.east + 4, -1031, 0)).toBe(true);
  });
});
