import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics, PhysicsWorld } from '../../physics';
import { polygonDistance, polygonInside } from '../block';
import { CITY_WITH_BASE } from '../military';
import { MIAMI_BLOCKOUT_DATA } from './blockout-data';
import { decodeBlockout } from './blockout';
import { BlockoutColliders } from './blockout-physics';
import { shippedHeroParts } from './hero-solids';
import { COAST_PIECES } from './coast-data';
import { COAST_LANDINGS } from './crossings-data';
import { miamiToWorld } from './frame';
import { MIAMI_TILE, tileKey } from './grid';
import { provideMiamiCoast } from './coast-provide';
import { boxDistance2, MIAMI_PREDICT_REACH, MIAMI_TILE_SLACK, TileResidency, type TileBox } from './residency';

/** Miami's outlined lands (its coast, once provided). */
const LANDS = CITY_WITH_BASE.lands.filter((l) => l.zone === 'miami' && l.outline);

beforeAll(async () => {
  await initPhysics();
  provideMiamiCoast(COAST_PIECES, COAST_LANDINGS);
});

/** A tile's square as its box. */
const square = (tx: number, tz: number): TileBox => ({ west: tx * MIAMI_TILE, east: (tx + 1) * MIAMI_TILE, north: tz * MIAMI_TILE, south: (tz + 1) * MIAMI_TILE });

/**
 * Ocean Drive to Brickell over the MacArthur Causeway and back (packet-local, through miamiToWorld so it follows
 * MIAMI_ORIGIN): up Ocean Drive, west along 5th Street, over the causeway past Watson Island, down Biscayne Boulevard
 * and Brickell Avenue, and home the same way.
 */
const ROUTE = [
  [80, -335],
  [185, 40],
  [-300, 40],
  [-1200, 80],
  [-2600, 120],
  [-4300, 60],
  [-5350, 0],
  [-5500, 400],
  [-5800, 800],
].map(([x, z]) => miamiToWorld(x!, z!));

/** Points along the route there and back, `step` m apart. */
function drive(step: number): { x: number; z: number }[] {
  const legs = [...ROUTE, ...ROUTE.slice(0, -1).reverse()];
  const out: { x: number; z: number }[] = [];
  for (let i = 0; i + 1 < legs.length; i++) {
    const [a, b] = [legs[i]!, legs[i + 1]!];
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / step));
    for (let k = 0; k < n; k++) out.push({ x: a.x + ((b.x - a.x) * k) / n, z: a.z + ((b.z - a.z) * k) / n });
  }
  return out;
}

describe("Miami's tile residency (residency.ts, F4 #1572)", () => {
  it('wants the tiles within reach nearest first, keeps them to the free reach, and drops the rest farthest first', () => {
    const boxes = new Map<number, TileBox>();
    for (let tx = 0; tx < 10; tx++) for (let tz = 0; tz < 10; tz++) boxes.set(tileKey(tx, tz), square(tx, tz));
    const r = new TileResidency(boxes);
    expect(r.size).toBe(100);
    const at = [{ x: 2.5 * MIAMI_TILE, z: 2.5 * MIAMI_TILE }];
    const want = [...r.want(at, 300)];
    // Its own tile first, then the eight round it, then the next ring's within 300 m of the point.
    expect(want[0]).toBe(tileKey(2, 2));
    for (let i = 1; i < want.length; i++) expect(boxDistance2(r.box(want[i]!)!, at[0]!.x, at[0]!.z)).toBeGreaterThanOrEqual(boxDistance2(r.box(want[i - 1]!)!, at[0]!.x, at[0]!.z));
    for (const k of want) expect(Math.sqrt(boxDistance2(r.box(k)!, at[0]!.x, at[0]!.z))).toBeLessThanOrEqual(300);
    // Its own tile and the eight round it (the next ring is 1.5 tiles off).
    expect(want.length).toBe(9);
    for (const k of want) r.add(k);
    expect(r.count).toBe(9);
    expect(r.want(at, 300)).toEqual([]);
    // A tile along: nothing dropped within the free reach, the far column past it.
    const moved = [{ x: 3.5 * MIAMI_TILE, z: 2.5 * MIAMI_TILE }];
    expect(r.drop(moved, 300 + MIAMI_TILE_SLACK)).toEqual([]);
    const far = [{ x: 9.5 * MIAMI_TILE, z: 2.5 * MIAMI_TILE }];
    const dropped = [...r.drop(far, 300)];
    expect(dropped.length).toBe(9);
    // Farthest first.
    for (let i = 1; i < dropped.length; i++) expect(boxDistance2(r.box(dropped[i]!)!, far[0]!.x, far[0]!.z)).toBeLessThanOrEqual(boxDistance2(r.box(dropped[i - 1]!)!, far[0]!.x, far[0]!.z));
    for (const k of dropped) expect(r.remove(k)).toBe(true);
    expect(r.count).toBe(0);
    // No points: nothing wanted within a reach, everything with none (buildZone), everything dropped.
    expect(r.want([], 1000)).toEqual([]);
    expect(r.want([], Infinity).length).toBe(100);
  });

  it("holds only tiles within the free reach the whole way, Ocean Drive to Brickell and back, ground and buildings, the server's and the prediction's reach alike", () => {
    const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
    for (const [reach, budget] of [
      [600, { ground: 20, triangles: 150 }],
      [MIAMI_PREDICT_REACH, { ground: 80, triangles: 600 }],
    ] as const) {
      const physics = new PhysicsWorld(CITY_WITH_BASE);
      const idle = physics.colliderCount;
      const buildings = new BlockoutColliders(d, shippedHeroParts());
      physics.openZone('miami');
      const free = reach + MIAMI_TILE_SLACK;
      let most = 0;
      let landChecks = 0;
      // A car at about 60 m/s: 2 m a tick.
      const path = drive(2);
      path.forEach((p, i) => {
        physics.fillZone('miami', [p], budget.ground, 40, reach);
        buildings.build(physics, [p], budget.triangles, 40, reach);
        physics.trimZone('miami', [p], free, 2);
        buildings.trim(physics, [p], free, 2);
        for (const t of [...physics.zoneLoadedTiles('miami'), ...buildings.loadedTiles()]) {
          expect(Math.sqrt(boxDistance2(t.box, p.x, p.z)), `tile ${t.key} at step ${i}`).toBeLessThanOrEqual(free + 2 * 2);
        }
        most = Math.max(most, physics.zoneTiles('miami').loaded);
        // The ground under the car is in (on land, away from a coast): there's ground, or a roof, under it.
        if (i % 25 === 0 && LANDS.some((l) => polygonInside(l.outline!, p.x, p.z) && Math.abs(polygonDistance(l.outline!, p.x, p.z)) > 2)) {
          expect(physics.standingAt(p.x, p.z).feet ?? -99, `ground at step ${i}`).toBeGreaterThan(-0.05);
          landChecks++;
        }
      });
      expect(landChecks).toBeGreaterThan(20);
      // A fraction of the zone at any one time.
      expect(most).toBeLessThan(physics.zoneTiles('miami').total / 3);
      // Back at the start, far from Brickell: Brickell's tiles are gone, and the colliders come back to the start's alone.
      const brickell = ROUTE.at(-1)!;
      for (const t of [...physics.zoneLoadedTiles('miami'), ...buildings.loadedTiles()]) expect(Math.sqrt(boxDistance2(t.box, brickell.x, brickell.z))).toBeGreaterThan(free);
      // Freed tiles release every collider: away from everything, the count returns to the idle world's.
      const away = { x: ROUTE[0]!.x + 20_000, z: ROUTE[0]!.z };
      while (physics.trimZone('miami', [away], free, 2) + buildings.trim(physics, [away], free, 2));
      expect(physics.zoneTiles('miami').loaded).toBe(0);
      expect(physics.zoneMeshCount('miami')).toBe(0);
      expect(physics.zoneBuilt('miami')).toBe(0);
      expect(physics.colliderCount).toBe(idle);
      // And the zone's sleep still frees everything at once.
      physics.fillZone('miami', [ROUTE[0]!], Infinity, 0, reach);
      buildings.build(physics, [ROUTE[0]!], Infinity, 0, reach);
      expect(physics.colliderCount).toBeGreaterThan(idle);
      physics.freeZone('miami');
      expect(physics.colliderCount).toBe(idle);
      // Opened again, the buildings start over (zoneEpoch): nothing stale is thought loaded.
      physics.openZone('miami');
      expect(buildings.pending(physics)).toBe(0);
      expect(buildings.tileCounts.loaded).toBe(0);
      expect(buildings.build(physics, [ROUTE[0]!], Infinity, 0, reach)).toBeGreaterThan(0);
      physics.dispose();
    }
  }, 120_000);

  it("splits every building's collider into parts under the triangle budget, between its blocks", () => {
    const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
    const buildings = new BlockoutColliders(d, shippedHeroParts());
    const physics = new PhysicsWorld(CITY_WITH_BASE);
    physics.openZone('miami');
    // A budget of 150: a tick never takes more than one part past it (the biggest single block is ~320 triangles).
    let worst = 0;
    for (let spent = buildings.build(physics, [ROUTE[0]!], 150, 0, 400); spent; spent = buildings.build(physics, [ROUTE[0]!], 150, 0, 400)) worst = Math.max(worst, spent);
    expect(worst).toBeLessThan(400);
    physics.dispose();
  }, 60_000);
});
