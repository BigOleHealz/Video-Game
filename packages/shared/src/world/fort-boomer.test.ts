import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics, PhysicsWorld } from '../physics';
import { Simulation, type SimPlayer as PlayerState } from '../sim';
import { TICK_DT } from '../constants';
import { MoveMode } from '../movement';
import { SWIM_DRAFT } from '../swim';
import { carGround, polygonDistance, poolAt, poolFloorAt, poolSurfaceAt, type BlockLayout } from '../index';
import { basinGround, basinInner, basinReach, insideLand, offsetPolygon } from './block';
import { CITY } from './city';
import { CITY_WITH_BASE } from './military';
import { CAYO_PILAR as FORT_ISLAND, CAYO_PILAR_OUTLINE as FORT_ISLAND_OUTLINE, FORT_ROAD } from './cayo-pilar';
import { CAUSEWAY_WIDTH, FORT_APOTHEM, FORT_CENTRE, FORT_FLANK, FORT_FLANK_AT, FORT_GATE, FORT_GATE_SIDE, FORT_HALF_SIDE, FORT_HEIGHT, FORT_MOAT, FORT_PARAPET, FORT_SALIENT, FORT_WALKWAY, FORT_SIDES, FORT_WALL, fortBastion, fortPoint, fortPolygon, fortSide, fortStatics, fortTrace, MOAT_SURFACE, CASEMATE, CASEMATE_LANDING, CASEMATE_SIDES, casemateParts } from './fort-boomer';
import { CUL_DE_SAC_RADIUS } from './block';

beforeAll(() => initPhysics());

const C = FORT_CENTRE;
const island = (): BlockLayout => ({
  bounds: { west: FORT_ISLAND.west, east: FORT_ISLAND.east, north: FORT_ISLAND.north, south: FORT_ISLAND.south },
  lands: [FORT_ISLAND],
  roads: [],
  sidewalk: 3,
  buildings: [],
  spawn: { x: C.x, z: C.z, yaw: 0 },
  vehicles: [],
  lamps: [],
});

describe('Fort Boomer', () => {
  it('is a regular pentagon, a point to the north and a side (with the gate) facing south', () => {
    const corners = fortPolygon(FORT_APOTHEM);
    expect(corners).toHaveLength(5);
    const sides = corners.map(([x, z], i) => Math.hypot(corners[(i + 1) % 5]![0] - x, corners[(i + 1) % 5]![1] - z));
    for (const s of sides) expect(s).toBeCloseTo(2 * FORT_HALF_SIDE, 6);
    expect(Math.min(...corners.map((p) => p[1]))).toBeCloseTo(C.z - FORT_APOTHEM / Math.cos(Math.PI / 5), 6);
    const gate = fortPoint(FORT_GATE_SIDE, 0, FORT_APOTHEM);
    expect(gate.x).toBeCloseTo(C.x, 6);
    expect(gate.z).toBeCloseTo(C.z + FORT_APOTHEM, 6);
  });

  it('is a star fort: a bastion on every corner, its flanks square to the curtains and its salient out on the corner', () => {
    const trace = fortTrace();
    expect(trace).toHaveLength(5 * FORT_SIDES);
    const corners = fortPolygon(FORT_APOTHEM);
    for (let k = 0; k < FORT_SIDES; k++) {
      const [p1, f1, s, f2, p2] = fortBastion(k);
      // The salient: FORT_SALIENT out, on the line from the middle through the curtains' corner.
      expect(Math.hypot(s![0] - C.x, s![1] - C.z)).toBeCloseTo(FORT_SALIENT, 6);
      const near = corners.reduce((a, c) => (Math.hypot(c[0] - s![0], c[1] - s![1]) < Math.hypot(a[0] - s![0], a[1] - s![1]) ? c : a));
      const cross = (near[0] - C.x) * (s![1] - C.z) - (near[1] - C.z) * (s![0] - C.x);
      expect(Math.abs(cross)).toBeLessThan(1e-6);
      // Flanks FORT_FLANK long, square to their curtains (their feet on the curtains' faces).
      for (const [foot, end] of [[p1!, f1!], [p2!, f2!]] as const) {
        expect(Math.hypot(end[0] - foot[0], end[1] - foot[1])).toBeCloseTo(FORT_FLANK, 6);
        expect(basinReach(FORT_MOAT, foot[0], foot[1])).toBeCloseTo(FORT_APOTHEM, 6);
      }
      // The point is sharp: less than a right angle between the faces, and wider than 60 degrees.
      const [ax, az, bx, bz] = [f1![0] - s![0], f1![1] - s![1], f2![0] - s![0], f2![1] - s![1]];
      const angle = Math.acos((ax * bx + az * bz) / Math.hypot(ax, az) / Math.hypot(bx, bz));
      expect(angle).toBeGreaterThan(Math.PI / 3);
      expect(angle).toBeLessThan(Math.PI / 2);
    }
    // The curtain left between two bastions takes the gate and the guns: 12 m and more.
    expect(2 * FORT_FLANK_AT).toBeGreaterThan(12);
    // The moat's scarp: the trace moved out by the berm everywhere, and room for water out to the counterscarp.
    const scarp = basinInner(FORT_MOAT);
    for (const [x, z] of scarp) {
      expect(polygonDistance(trace, x, z)).toBeGreaterThan(2.5 - 1e-6);
      expect(FORT_MOAT.outer - basinReach(FORT_MOAT, x, z)).toBeGreaterThan(1.5);
    }
  });

  it('moves a polygon out square to its sides, either way round', () => {
    const square: [number, number][] = [[0, 0], [4, 0], [4, 4], [0, 4]];
    for (const poly of [square, [...square].reverse()]) {
      const out = offsetPolygon(poly, 1);
      for (const [x, z] of out) expect([Math.abs(x - 2), Math.abs(z - 2)]).toEqual([3, 3]);
      for (const [x, z] of offsetPolygon(poly, -1)) expect([Math.abs(x - 2), Math.abs(z - 2)]).toEqual([1, 1]);
    }
  });

  it('stands with its moat inside the island, clear of the beach and the road', () => {
    for (const [x, z] of fortPolygon(FORT_MOAT.outer)) expect(-polygonDistance(FORT_ISLAND_OUTLINE, x, z), `${x},${z}`).toBeGreaterThan(3);
    // The turning circle's pavement stops short of the moat's edge.
    const circle = { x: FORT_ROAD.at, z: FORT_ROAD.from + CUL_DE_SAC_RADIUS };
    expect(circle.z - CUL_DE_SAC_RADIUS - CITY.sidewalk - (C.z + FORT_MOAT.outer)).toBeGreaterThan(2);
    // The causeway runs from the circle to the gate, as wide as the arch and more.
    expect(CAUSEWAY_WIDTH).toBeGreaterThan(FORT_GATE.width);
    expect(Math.abs(circle.x - C.x)).toBeLessThan(CUL_DE_SAC_RADIUS - CAUSEWAY_WIDTH / 2);
  });

  it('closes every side with a wall, and opens only the gate', () => {
    const physics = new PhysicsWorld(island());
    const walls = fortStatics();
    // The gate's curtain in three, the casemates in the others, a parapet a curtain, and a parapet along each bastion's flanks and faces.
    const casemates = CASEMATE_SIDES.reduce((n, k) => n + casemateParts(k).length, 0);
    expect(walls).toHaveLength(3 + casemates + FORT_SIDES + 4 * FORT_SIDES);
    const parapets = walls.filter((b) => Math.abs(b.y + b.hy - FORT_HEIGHT) < 1e-6 && Math.abs(b.hz - FORT_PARAPET / 2) < 1e-6);
    expect(parapets).toHaveLength(5 * FORT_SIDES);
    expect(parapets.filter((b) => Math.abs(b.hx - FORT_FLANK_AT) < 1e-6)).toHaveLength(FORT_SIDES);
    expect(walls.filter((b) => Math.abs(b.y + b.hy - FORT_WALKWAY) < 1e-6 && Math.abs(b.hz - FORT_WALL / 2) < 1e-6)).toHaveLength(3);
    // Walking out from the parade ground, each way round: stopped at every wall but the gate's arch.
    let id = 1;
    for (let k = 0; k < FORT_SIDES; k++) {
      for (const along of [-FORT_HALF_SIDE * 0.6, 0, FORT_HALF_SIDE * 0.6]) {
        const from = fortPoint(k, along * 0.5, 6);
        const to = fortPoint(k, along, FORT_APOTHEM + 2);
        physics.addCharacter(id, from.x, 0, from.z);
        let end = { x: from.x, z: from.z };
        for (let i = 0; i < 160; i++) {
          const [dx, dz] = [to.x - end.x, to.z - end.z];
          const d = Math.hypot(dx, dz);
          if (d < 0.1) break;
          end = physics.moveCharacter(id, (dx / d) * Math.min(d, 0.25), (dz / d) * Math.min(d, 0.25));
        }
        const out = basinReach({ ...FORT_MOAT }, end.x, end.z);
        const through = k === FORT_GATE_SIDE && along === 0;
        expect(out > FORT_APOTHEM, `side ${k} at ${along.toFixed(1)}`).toBe(through);
        physics.removeCharacter(id++);
      }
    }
  });

  it('stops a walker at every bastion: its point, its faces and its flanks', () => {
    const physics = new PhysicsWorld(island());
    const trace = fortTrace();
    let id = 50;
    const walk = (from: { x: number; z: number }, to: { x: number; z: number }) => {
      physics.addCharacter(id, from.x, 0, from.z);
      let end = { x: from.x, z: from.z };
      for (let i = 0; i < 160; i++) {
        const [dx, dz] = [to.x - end.x, to.z - end.z];
        const d = Math.hypot(dx, dz);
        if (d < 0.1) break;
        end = physics.moveCharacter(id, (dx / d) * Math.min(d, 0.25), (dz / d) * Math.min(d, 0.25));
      }
      physics.removeCharacter(id++);
      return end;
    };
    for (let k = 0; k < FORT_SIDES; k++) {
      const [, f1, s, f2] = fortBastion(k);
      // On the berm off the point and off the middle of each face, walking square at the wall to 3 m inside it.
      const mid = [(f1![0] + f2![0] + s![0]) / 3, (f1![1] + f2![1] + s![1]) / 3] as const;
      // A face's normal, either way (turned outward below).
      const square = (p: readonly [number, number], q: readonly [number, number]): [number, number] => {
        const n = Math.hypot(q[0] - p[0], q[1] - p[1]);
        return [(q[1] - p[1]) / n, -(q[0] - p[0]) / n];
      };
      const toPoint: [number, number] = [(s![0] - C.x) / FORT_SALIENT, (s![1] - C.z) / FORT_SALIENT];
      const offs: [readonly [number, number], [number, number]][] = [
        [s!, toPoint],
        [[(f1![0] + s![0]) / 2, (f1![1] + s![1]) / 2], square(f1!, s!)],
        [[(f2![0] + s![0]) / 2, (f2![1] + s![1]) / 2], square(f2!, s!)],
      ];
      for (const [[x, z], [ox, oz]] of offs) {
        // Outward: away from the bastion's middle.
        const sign = (x - mid[0]) * ox + (z - mid[1]) * oz > 0 ? 1 : -1;
        const end = walk({ x: x + sign * ox * 1.8, z: z + sign * oz * 1.8 }, { x: x - sign * ox * 3, z: z - sign * oz * 3 });
        expect(polygonDistance(trace, end.x, end.z), `bastion ${k} at ${x.toFixed(1)},${z.toFixed(1)}`).toBeGreaterThan(0);
      }
      // In the angle between the curtain and the flank, walking along the curtain into the flank.
      const from = fortPoint(k, FORT_FLANK_AT - 2.5, FORT_APOTHEM + 1.2);
      const end = walk(from, fortPoint(k, FORT_HALF_SIDE + 4, FORT_APOTHEM + 1.2));
      expect(polygonDistance(trace, end.x, end.z), `flank ${k}`).toBeGreaterThan(0);
    }
  });

  it('rings the walls with a moat cut into the ground, in carGround and the collider alike, with the causeway dry', () => {
    const physics = new PhysicsWorld(island());
    const mid = (FORT_MOAT.inner + FORT_MOAT.outer) / 2;
    let id = 100;
    for (let k = 0; k < FORT_SIDES; k++) {
      for (const out of [FORT_MOAT.inner - 1, FORT_MOAT.inner + 1, mid, FORT_MOAT.outer - 1.5, FORT_MOAT.outer + 1]) {
        const p = fortPoint(k, FORT_HALF_SIDE * 0.4, out);
        const want = basinGround(FORT_MOAT, p.x, p.z) ?? 0;
        expect(carGround(CITY.lands, p.x, p.z).y).toBeCloseTo(want, 6);
        expect(physics.floorAt(p.x, p.z)).toBeCloseTo(want, 6);
        physics.addCharacter(id, p.x, 4, p.z);
        const drop = physics.groundBelow(id, 30)!;
        expect(Math.abs(4 - drop - want), `${k} ${out}`).toBeLessThan(0.25);
        physics.removeCharacter(id++);
      }
      // The floor is under water, deep enough to swim: in front of the curtain (the gate's has the causeway there) and
      // round the bastion's point, where the moat is narrowest.
      const p = fortPoint(k, 0, mid);
      if (k !== FORT_GATE_SIDE) {
        expect(basinGround(FORT_MOAT, p.x, p.z)).toBe(FORT_MOAT.floor);
        expect(poolSurfaceAt(p.x, p.z)).toBe(MOAT_SURFACE);
        expect(MOAT_SURFACE - poolFloorAt(p.x, p.z)).toBeGreaterThan(1.8);
      }
      const s = fortBastion(k)[2]!;
      const [ux, uz] = [(s[0] - C.x) / FORT_SALIENT, (s[1] - C.z) / FORT_SALIENT];
      let deepest = 0;
      for (let r = FORT_SALIENT; r < FORT_MOAT.outer / Math.cos(Math.PI / FORT_SIDES); r += 0.05) deepest = Math.min(deepest, basinGround(FORT_MOAT, C.x + ux * r, C.z + uz * r) ?? 0);
      expect(MOAT_SURFACE - deepest, `bastion ${k}`).toBeGreaterThan(1.8);
    }
    // The causeway: street level the whole way over, and no water on it.
    for (let z = C.z + FORT_MOAT.inner; z <= C.z + FORT_MOAT.outer; z += 0.5) {
      for (const x of [C.x - CAUSEWAY_WIDTH / 2 + 0.2, C.x, C.x + CAUSEWAY_WIDTH / 2 - 0.2]) {
        expect(carGround(CITY.lands, x, z).y).toBe(0);
        expect(poolAt(x, z)).toBeUndefined();
      }
    }
    // The banks' tops are dry, the parade ground too.
    expect(poolAt(C.x, C.z)).toBeUndefined();
    const lip = fortPoint(0, 0, FORT_MOAT.inner + 0.5);
    expect(poolAt(lip.x, lip.z)).toBeUndefined();
  });

  it('wades in off the outer bank and swims, then swims back and walks out up it', () => {
    const sim = new Simulation(CITY);
    // On the grass outside the moat's east side (side 1), facing in toward the fort.
    const a = fortSide(1);
    const start = fortPoint(1, 0, FORT_MOAT.outer + 2);
    const inward = Math.atan2(Math.sin(a), -Math.cos(a)); // yaw facing -normal: atan2(-dx, -dz) of (-sin a, cos a)
    sim.setPlayer(1, { x: start.x, y: 0, z: start.z, vx: 0, vz: 0, yaw: inward, vehicle: 0 });
    let seq = 0;
    const run = (yaw: number, ticks: number, until: (p: PlayerState) => boolean): PlayerState => {
      let p = sim.players.get(1)!;
      for (let i = 0; i < ticks && !until(p); i++) {
        sim.applyInput(1, { seq: ++seq, moveX: 0, moveZ: -1, yaw, buttons: 0 }, TICK_DT);
        p = sim.players.get(1)!;
      }
      return p;
    };
    let me = run(inward, 30 * 10, (p) => p.mode === MoveMode.Swim);
    expect(me.mode).toBe(MoveMode.Swim);
    expect(basinGround(FORT_MOAT, me.x, me.z)).toBeDefined();
    expect(me.y).toBeCloseTo(MOAT_SURFACE - SWIM_DRAFT, 2);
    // On across to the inner bank: standing, and up onto the berm under the wall.
    me = run(inward, 30 * 15, (p) => p.mode !== MoveMode.Swim);
    expect(me.mode).not.toBe(MoveMode.Swim);
    me = run(inward, 30 * 3, () => false);
    expect(basinReach(FORT_MOAT, me.x, me.z)).toBeLessThan(FORT_MOAT.inner);
    expect(me.y).toBeGreaterThan(-0.05);
    sim.dispose();
  });

  describe('casemates', () => {
    /** Walks a character from `from` through each point in turn, 0.2 m a step; where it ends, its feet's height too. */
    const walkPath = (physics: PhysicsWorld, id: number, from: { x: number; y: number; z: number }, points: { x: number; z: number }[]) => {
      physics.addCharacter(id, from.x, from.y, from.z);
      let end = { x: from.x, y: from.y, z: from.z };
      for (const to of points) {
        for (let i = 0; i < 200; i++) {
          const [dx, dz] = [to.x - end.x, to.z - end.z];
          const d = Math.hypot(dx, dz);
          if (d < 0.1) break;
          end = physics.moveCharacter(id, (dx / d) * Math.min(d, 0.2), (dz / d) * Math.min(d, 0.2));
        }
      }
      physics.removeCharacter(id);
      return end;
    };
    const lane = CASEMATE.back - CASEMATE.lane / 2;

    it('keeps the rooms clear of every other wall, the bastions included', () => {
      const physics = new PhysicsWorld(island());
      // Walking the length of each tier along the middle of the rooms and along the stair's lane at the ground floor.
      for (const k of CASEMATE_SIDES) {
        for (const out of [FORT_APOTHEM - FORT_WALL + 1.6, CASEMATE.back - CASEMATE.lane - 0.6]) {
          const from = fortPoint(k, -CASEMATE.half + 0.5, out);
          const to = fortPoint(k, CASEMATE.half - 0.5, out);
          for (const y of [0, CASEMATE.floor]) {
            const end = walkPath(physics, 300 + k, { ...from, y }, [to]);
            expect(Math.hypot(end.x - to.x, end.z - to.z), `side ${k} at ${out} on ${y}`).toBeLessThan(0.15);
            expect(end.y).toBeCloseTo(y, 1);
          }
        }
      }
    });

    it('climbs from the parade ground through an arch to the second floor, and on up to the guns on the walkway', () => {
      const physics = new PhysicsWorld(island());
      for (const k of CASEMATE_SIDES) {
        const yard = fortPoint(k, -3.7, FORT_APOTHEM - FORT_WALL - 3);
        // In through the first arch, back to the stair's foot, up the lower flight onto the landing.
        const landing = walkPath(physics, 400 + k, { ...yard, y: 0 }, [fortPoint(k, -3.7, lane - 1), fortPoint(k, -CASEMATE.half + 0.4, lane - 1), fortPoint(k, -CASEMATE.half + 0.4, lane), fortPoint(k, (CASEMATE_LANDING.from + CASEMATE_LANDING.to) / 2, lane)]);
        expect(landing.y, `side ${k}: the landing`).toBeCloseTo(CASEMATE.floor, 1);
        // Up the upper flight to its head, then off it onto the walkway's flags, between the guns' embrasures.
        const deck = walkPath(physics, 410 + k, landing, [fortPoint(k, CASEMATE.half - 0.3, lane), fortPoint(k, CASEMATE.half - 0.3, FORT_APOTHEM - FORT_WALL + 1), fortPoint(k, 0, FORT_APOTHEM - FORT_WALL + 1)]);
        expect(deck.y, `side ${k}: the walkway`).toBeCloseTo(FORT_WALKWAY, 1);
      }
    });

    it("stops a walker at the second floor's breastwork and at the wells' rails, so nobody walks off an edge", () => {
      const physics = new PhysicsWorld(island());
      for (const k of CASEMATE_SIDES) {
        // On the second floor, walking out of the middle arch toward the parade ground.
        const room = fortPoint(k, 0, FORT_APOTHEM - FORT_WALL + 2);
        const end = walkPath(physics, 500 + k, { ...room, y: CASEMATE.floor }, [fortPoint(k, 0, FORT_APOTHEM - FORT_WALL - 2)]);
        expect(basinReach({ ...FORT_MOAT }, end.x, end.z), `side ${k}: breastwork`).toBeGreaterThan(FORT_APOTHEM - FORT_WALL);
        // On the second floor beside the stairwell, walking square at it.
        const well = walkPath(physics, 510 + k, { ...fortPoint(k, -3, CASEMATE.back - CASEMATE.lane - 1.5), y: CASEMATE.floor }, [fortPoint(k, -3, lane)]);
        expect(basinReach({ ...FORT_MOAT }, well.x, well.z), `side ${k}: stairwell`).toBeLessThan(CASEMATE.back - CASEMATE.lane);
        // On the walkway beside the roof's well, walking square at it.
        const roof = walkPath(physics, 520 + k, { ...fortPoint(k, 2.5, CASEMATE.back - CASEMATE.lane - 1.5), y: FORT_WALKWAY }, [fortPoint(k, 2.5, lane)]);
        expect(basinReach({ ...FORT_MOAT }, roof.x, roof.z), `side ${k}: roof well`).toBeLessThan(CASEMATE.back - CASEMATE.lane);
        // On the walkway along the stair's lane, walking along it into the well's end.
        const end2 = walkPath(physics, 530 + k, { ...fortPoint(k, CASEMATE_LANDING.to - 2, lane), y: FORT_WALKWAY }, [fortPoint(k, CASEMATE.half - 0.5, lane)]);
        const a = fortSide(k);
        const along = (end2.x - C.x) * Math.cos(a) + (end2.z - C.z) * Math.sin(a);
        expect(along, `side ${k}: roof well's end`).toBeLessThan(CASEMATE_LANDING.to);
      }
    });
  });

  it("is in every room, inside Cayo Pilar's headland", () => {
    expect(CITY_WITH_BASE.lands.find((l) => l.basin === FORT_MOAT)).toBe(FORT_ISLAND);
    expect(insideLand(FORT_ISLAND, C.x, C.z)).toBe(true);
  });
});
