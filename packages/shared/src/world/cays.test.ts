import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics, PhysicsWorld } from '../physics';
import { BAY_BOUNDS, BEACH_REACH, onLandOrWall, seabedY, WATER_LEVEL } from '../water';
import { insideLand, polygonDistance, shoreEdges } from './block';
import { CITY } from './city';
import { CHANNEL, CROSSING_Z, HIGHWAY_WIDTH } from '../index';
import { INTERCHANGE_RAMP_VIADUCTS } from './airport-interchange';
import { CAY_FLATS, cayBankY, CAY_BANK_BOUNDS } from './cay-bank';
import { CAY_ISLES, CAY_LANDINGS, CAY_MAX_HEIGHT, CAYS, cayGround, cayHeight, cayInland, cayNaturalHeight, cayOutline, landingLand, trailLength, TURTLE_ROCKS, type CayDef } from './cays';
import { MANGROVE_OVERLOOK, mangroveCores } from './mangrove-key';
import { turtleStoneBoxes } from './turtle-rocks';
import { batteryStand } from './turtle-battery';
import { SUNBREAK_FLOOR_LOW } from './sunbreak';

beforeAll(() => initPhysics());

const lands = CITY.lands;
const depth = (x: number, z: number) => WATER_LEVEL - seabedY(lands, x, z);

/** Points round a key's shallow-water edge: out from its coast to where the beach meets the bank. */
function shallowEdge(c: CayDef): [number, number][] {
  const o = cayOutline(c);
  const out: [number, number][] = [];
  for (let i = 0; i < o.length; i += 2) {
    const [ax, az] = o[i]!;
    const [bx, bz] = o[(i + 1) % o.length]!;
    const len = Math.hypot(bx - ax, bz - az) || 1;
    // Outward normal of a counter-clockwise outline in x/z (z south): right of the edge.
    out.push([ax + ((bz - az) / len) * BEACH_REACH, az - ((bx - ax) / len) * BEACH_REACH]);
  }
  return out;
}

/** Shallows that aren't round a coast: the snorkel reef's edge. */
const flatEdges = CAY_FLATS.map((f) => Array.from({ length: 48 }, (_, i): [number, number] => [f.x + Math.cos((i / 48) * Math.PI * 2) * (f.r + f.fall * 0.5), f.z + Math.sin((i / 48) * Math.PI * 2) * (f.r + f.fall * 0.5)]));

const minGap = (a: readonly (readonly [number, number])[], b: readonly (readonly [number, number])[]) => {
  let best = Infinity;
  for (const p of a) for (const q of b) best = Math.min(best, Math.hypot(p[0] - q[0], p[1] - q[1]));
  return best;
};

describe('the tropical keys', () => {
  it('run west to east (Palm Cay, Mangrove Key, Turtle Rocks), north of the highway and west of the cruise channel, inside the sea', () => {
    expect(CAYS.map((c) => c.name)).toEqual(['Palm Cay', 'Mangrove Key', 'Turtle Rocks']);
    const centres = CAY_ISLES.map((l) => (l.west + l.east) / 2);
    expect([...centres].sort((a, b) => a - b)).toEqual(centres);
    const highwayNorth = CROSSING_Z - HIGHWAY_WIDTH / 2;
    for (const c of CAYS) {
      const shallows = [...shallowEdge(c), ...cayOutline(c)];
      for (const [x, z] of shallows) {
        // 90 m of open water off the highway's deck; 75 m off the channel's reserved edge; inside the bay's walls.
        expect(highwayNorth - z, `${c.id} ${x} ${z}`).toBeGreaterThan(90);
        expect(CHANNEL.west - x, `${c.id} ${x} ${z}`).toBeGreaterThan(75);
        expect(x > BAY_BOUNDS.west + 100 && x < BAY_BOUNDS.east - 100 && z > BAY_BOUNDS.north + 100 && z < BAY_BOUNDS.south - 100).toBe(true);
      }
    }
    for (const e of flatEdges.flat()) expect(CHANNEL.west - e[0]).toBeGreaterThan(75);
    // The bank stops short of the channel too: its box ends west of it, and 75 m short of it the bank has fallen
    // below the channel's 15 m.
    expect(CAY_BANK_BOUNDS.east).toBeLessThan(CHANNEL.west);
    for (let z = CAY_BANK_BOUNDS.north; z <= CAY_BANK_BOUNDS.south; z += 5) expect(cayBankY(CHANNEL.west - 75, z)).toBeLessThan(WATER_LEVEL - 15);
  });

  it('keep 120 m of open water between neighbours, and 90 m from the airport interchange', () => {
    const edges = CAYS.map((c) => shallowEdge(c));
    // The snorkel reef counts with Turtle Rocks.
    edges[2]!.push(...flatEdges.flat());
    expect(minGap(edges[0]!, edges[1]!)).toBeGreaterThan(120);
    expect(minGap(edges[1]!, edges[2]!)).toBeGreaterThan(120);
    const ramps = INTERCHANGE_RAMP_VIADUCTS.flatMap((v) => v.points.map((p): [number, number] => [p.x, p.z]));
    for (const e of edges) expect(minGap(e, ramps)).toBeGreaterThan(90 + 10);
  });

  it('keep the cruise channel at least 15 m deep beside the keys, and stand on a bank 7 to 11 m down between them', () => {
    for (let x = CHANNEL.west; x <= CHANNEL.east; x += 10) for (let z = -800; z <= -40; z += 10) expect(depth(x, z)).toBeGreaterThan(15);
    // Open water between the keys: boat depth, on the bank.
    for (const [x, z] of [[1480, -330], [1960, -320], [1500, -540], [1700, -580], [2000, -200]] as const) {
      expect(depth(x, z), `${x} ${z}`).toBeGreaterThan(6);
      expect(depth(x, z), `${x} ${z}`).toBeLessThan(12.5);
    }
    // The bank is the highest of the open seabed and the shelves near the keys: no trough where the shelf meets it.
    expect(cayBankY(1500, -330)).toBeCloseTo(seabedY(lands, 1500, -330), 6);
  });

  it('are low keys: at the street level at the coast, never above about 4 m, and agree with water.ts and the collider', () => {
    const physics = new PhysicsWorld(CITY);
    let id = 1;
    for (let k = 0; k < CAYS.length; k++) {
      const c = CAYS[k]!;
      const land = CAY_ISLES[k]!;
      let top = 0;
      for (let x = land.west; x <= land.east; x += 7) {
        for (let z = land.north; z <= land.south; z += 7) {
          const h = cayHeight(c, x, z);
          // (Down to a cave's floor where one lies open to the sky: the Sunbreak Caves' cuts, at most a wade deep.)
          expect(h).toBeGreaterThanOrEqual(h === cayNaturalHeight(c, x, z) ? 0 : SUNBREAK_FLOOR_LOW - 0.15);
          expect(h).toBeLessThanOrEqual(CAY_MAX_HEIGHT);
          top = Math.max(top, h);
          if (!insideLand(land, x, z)) continue;
          // The seabed (boats run aground on it) is the ground inside the coast too.
          expect(seabedY(lands, x, z)).toBeCloseTo(h, 6);
          if ((x + z) % 3 !== 0) continue;
          // (Not on one of Turtle Rocks' boulders, which stand over the ground: turtle-rocks.test.ts.)
          if (c === TURTLE_ROCKS && turtleStoneBoxes().some((b) => Math.hypot(x - b.x, z - b.z) < Math.hypot(b.hx, b.hz) + 0.5)) continue;
          // (Nor on its battery or the bank round it, which are ground over the key's own: turtle-battery.test.ts.)
          if (c === TURTLE_ROCKS && batteryStand(x, z) !== undefined) continue;
          // (Not on a red mangrove's trunk collider or Mangrove Key's overlook: mangrove-key.test.ts.)
          if (mangroveCores(c).some((t) => Math.hypot(t.x - x, t.z - z) < t.radius + 0.6)) continue;
          const o = MANGROVE_OVERLOOK;
          if (c.fringe === 'mangrove' && x > o.west - 1 && x < o.east + 1 && z > o.north - 1 && z < o.south + 4) continue;
          physics.addCharacter(id, x, 8, z);
          const drop = physics.groundBelow(id, 20)!;
          expect(Math.abs(8 - drop - h), `${c.id} ${x} ${z}`).toBeLessThan(0.3);
          physics.removeCharacter(id++);
        }
      }
      // Low, but not flat: each rises a couple of metres and more somewhere.
      expect(top).toBeGreaterThan(2);
      for (const [x, z] of cayOutline(c).filter((_, i) => i % 11 === 0)) expect(cayHeight(c, x, z)).toBeLessThan(0.05);
    }
  });

  it("each has a marked landing in water at least 1.5 m deep, with room to turn off its head and nothing in the way", () => {
    for (const c of CAYS) {
      const jetty = landingLand(c);
      expect(CAY_LANDINGS.some((l) => l.name === jetty.name)).toBe(true);
      // The head (the jetty runs west on every key) and the water round it.
      const [hx, hz] = [jetty.west, (jetty.north + jetty.south) / 2];
      expect(depth(hx - 1.5, hz), c.id).toBeGreaterThan(1.5);
      // Alongside the outer half of the jetty, where a boat lies to it.
      for (let x = jetty.west; x < jetty.west + (jetty.east - jetty.west) * 0.4; x += 2) for (const side of [-1, 1]) expect(depth(x, hz + side * 4), `${c.id} ${x}`).toBeGreaterThan(1.5);
      // A turning circle 22 m across beyond the head: open water at least 1.5 m deep, no land.
      for (let a = 0; a < Math.PI * 2; a += Math.PI / 12) {
        for (const r of [0, 6, 11]) {
          const [x, z] = [hx - 14 + Math.cos(a) * r, hz + Math.sin(a) * r];
          expect(depth(x, z), `${c.id} ${x} ${z}`).toBeGreaterThan(1.5);
          expect(onLandOrWall(lands, x, z)).toBe(false);
        }
      }
      // The jetty's root comes ashore level with the ground: no step up off its end.
      expect(cayHeight(c, jetty.east - 0.5, hz)).toBeLessThan(0.15);
    }
  });

  it('give each a walking route of the right length that is dry, on the key, and gentle enough to walk both ways', () => {
    const want: Record<string, [number, number]> = { 'palm-loop': [400, 550], 'mangrove-loop': [250, 350], 'turtle-circuit': [100, 160] };
    for (const c of CAYS) {
      for (const t of c.trails) {
        if (want[t.id]) {
          expect(trailLength(t), t.id).toBeGreaterThan(want[t.id]![0]);
          expect(trailLength(t), t.id).toBeLessThan(want[t.id]![1]);
        }
        if (t.kind === 'loop') expect(t.points[0]).toEqual(t.points[t.points.length - 1]);
        // Loops start and end at the landing.
        if (t.kind === 'loop') expect(Math.hypot(t.points[0]![0] - c.landing.x, t.points[0]![1] - c.landing.z)).toBeLessThan(4);
        const wade = t.id === 'mangrove-wade';
        for (let i = 1; i < t.points.length; i++) {
          const [ax, az] = t.points[i - 1]!;
          const [bx, bz] = t.points[i]!;
          const len = Math.hypot(bx - ax, bz - az);
          for (let s = 0; s < len; s += 1) {
            const [x, z] = [ax + ((bx - ax) * s) / len, az + ((bz - az) * s) / len];
            const [x2, z2] = [ax + ((bx - ax) * (s + 1)) / len, az + ((bz - az) * (s + 1)) / len];
            if (wade && cayInland(c, x, z) <= 0) {
              // The wade crosses the inlet's head: never deeper than the knees.
              expect(depth(x, z), `${x} ${z}`).toBeLessThan(0.7);
              continue;
            }
            expect(cayInland(c, x, z), `${t.id} ${x} ${z}`).toBeGreaterThan(0);
            const slope = Math.atan2(Math.abs(cayHeight(c, x2, z2) - cayHeight(c, x, z)), 1);
            expect(slope, `${t.id} ${x} ${z}`).toBeLessThan((18 * Math.PI) / 180);
          }
        }
      }
    }
  });

  it('can be walked: a walker follows every route both ways on the collider without being stopped', () => {
    const physics = new PhysicsWorld(CITY);
    let id = 100;
    for (const c of CAYS) {
      for (const t of c.trails.filter((k) => k.id !== 'mangrove-wade')) {
        for (const pts of [t.points, [...t.points].reverse()]) {
          const [sx, sz] = pts[0]!;
          physics.addCharacter(id, sx, cayHeight(c, sx, sz) + 0.05, sz);
          let p = { x: sx, y: 0, z: sz };
          for (let i = 1; i < pts.length; i++) {
            const [tx, tz] = pts[i]!;
            for (let step = 0; step < 4000 && Math.hypot(tx - p.x, tz - p.z) > 0.4; step++) {
              const d = Math.hypot(tx - p.x, tz - p.z);
              const v = Math.min(0.2, d) / d;
              p = physics.moveCharacter(id, (tx - p.x) * v, (tz - p.z) * v);
            }
            expect(Math.hypot(tx - p.x, tz - p.z), `${t.id} to ${tx} ${tz}`).toBeLessThan(0.5);
            expect(Math.abs(p.y - cayHeight(c, p.x, p.z)), `${t.id} at ${tx} ${tz}`).toBeLessThan(0.35);
          }
          physics.removeCharacter(id++);
        }
      }
    }
  });

  it('have no seawall standing on them where a jetty comes ashore', () => {
    for (const e of shoreEdges(lands)) {
      for (const isle of CAY_ISLES) {
        const mid = (e.from + e.to) / 2;
        const [x, z] = e.axis === 'x' ? [mid, e.at + e.out * 0.3] : [e.at + e.out * 0.3, mid];
        expect(polygonDistance(isle.outline!, x, z) > 0, `${e.axis} ${e.at} ${e.from}..${e.to}`).toBe(true);
      }
    }
  });
});

describe('the keys’ ground with its inland distance capped', () => {
  it('is exactly the ground worked out from the full distance, everywhere on and round every key', () => {
    for (const c of CAYS) {
      const o = cayOutline(c);
      const [w, e] = [Math.min(...o.map((p) => p[0])) - 20, Math.max(...o.map((p) => p[0])) + 20];
      const [n, s] = [Math.min(...o.map((p) => p[1])) - 20, Math.max(...o.map((p) => p[1])) + 20];
      let inland = 0;
      for (let x = w; x <= e; x += 3.7)
        for (let z = n; z <= s; z += 3.7) {
          const full = cayInland(c, x, z);
          if (full > 40) inland++;
          expect(cayHeight(c, x, z), `${c.name} ${x} ${z}`).toBe(cayGround(c, x, z, full));
        }
      // The test reaches deep inland, where the cap cuts the search short.
      expect(inland, c.name).toBeGreaterThan(0);
    }
  });
});

describe('isle ground with the beach distance capped', () => {
  it('is exactly the beach profile of the full distance, round every far island and key', async () => {
    const { beachProfile, distanceOut, isleGroundY } = await import('../water');
    const { gladesBedY } = await import('./glades-bank');
    const { northPointBankY } = await import('./north-point-bank');
    const { CITY_WITH_BASE } = await import('./military');
    const { basinGround } = await import('./block');
    const lands = CITY_WITH_BASE.lands.filter((q) => q.outline);
    expect(lands.length).toBeGreaterThan(3);
    for (const l of lands) {
      for (let x = l.west - 60; x <= l.east + 60; x += 9.1)
        for (let z = l.north - 60; z <= l.south + 60; z += 9.1) {
          const o = distanceOut(l, x, z);
          // (A moat let into an isle, Fort Boomer's on Cayo Pilar, is its own ground.)
          const moat = l.basin && basinGround(l.basin, x, z);
          const want = moat ?? (o > 0 || !l.relief ? Math.max(beachProfile(o), gladesBedY(x, z), northPointBankY(x, z)) : l.relief(x, z));
          expect(isleGroundY(l, x, z), `${l.name} ${x} ${z}`).toBe(want);
        }
    }
  });
});
