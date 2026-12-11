import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics, PhysicsWorld, zonePieces } from '../../physics';
import { carGround } from '../../water';
import { triangulate } from '../triangulate';
import { CITY_WITH_BASE } from '../military';
import { insideLand, type BlockLayout, type Land } from '../block';
import { MIAMI_BLOCKOUT_DATA } from './blockout-data';
import { blockoutBuildingAt, blockoutTiles, decodeBlockout, MASSING_FOOT } from './blockout';
import { blockoutTileMesh } from './blockout-physics';
import { miamiToWorld } from './frame';
import { MIAMI_TILE, tileAt, tileKey } from './grid';
import { groundFieldOf, groundMesh, miamiBaseY, miamiGroundY, MIAMI_GROUND_DATUM, MIAMI_GROUND_FIELD, type MiamiGroundField } from './ground';
import { clipToBox, groundPieces, makeGroundField } from './ground-mesh';

beforeAll(() => initPhysics());

const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
/** Ocean Drive at 8th Street (packet-local 80, -335). */
const OCEAN_DRIVE = miamiToWorld(80, -335);
const STEP = 4;
const N = MIAMI_TILE / STEP;
const TOP = 2;

/** A test field on one tile: a 2 m rise and fall across it west to east (0 at both edges, 2 m down its middle). */
function tentField(tx: number, tz: number): MiamiGroundField {
  const h = new Float32Array((N + 1) * (N + 1));
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) h[j * (N + 1) + i] = TOP * (1 - Math.abs((2 * i) / N - 1));
  return makeGroundField(STEP, new Map([[tileKey(tx, tz), h]]));
}
/** The tent's true height (it is linear across every sample cell, so the field is exact). */
const tent = (x0: number, x: number) => TOP * (1 - Math.abs((2 * (x - x0)) / MIAMI_TILE - 1));

const tile = tileAt(OCEAN_DRIVE.x, OCEAN_DRIVE.z);
const [X0, Z0] = [tile.tx * MIAMI_TILE, tile.tz * MIAMI_TILE];
const field = tentField(tile.tx, tile.tz);
/** The world with Miami's lands on the test field. */
const raised: BlockLayout = { ...CITY_WITH_BASE, lands: CITY_WITH_BASE.lands.map((l) => (l.zone ? { ...l, groundField: field } : l)) };
const miamiLands = (lands: readonly Land[]) => lands.filter((l) => l.zone === 'miami');
/** Points across the tile on Miami's land and out of every building (with room for a walker). */
const open: { x: number; z: number }[] = [];
for (let i = 1; i < 16; i++) {
  for (let j = 1; j < 16; j++) {
    const [x, z] = [X0 + (i * MIAMI_TILE) / 16 + 0.37, Z0 + (j * MIAMI_TILE) / 16 + 0.21];
    if (miamiLands(raised.lands).some((l) => l.kind !== 'bridge' && insideLand(l, x, z)) && blockoutBuildingAt(d, x, z, 2) < 0) open.push({ x, z });
  }
}

describe("Miami's one ground height (F3 #1571, docs/miami/ARCHITECTURE.md section 3)", () => {
  it('is the datum with no field, and the field bilinear where it has a tile', () => {
    expect(MIAMI_GROUND_FIELD).toBeNull();
    expect(MIAMI_GROUND_DATUM).toBe(0);
    expect(miamiGroundY(OCEAN_DRIVE.x, OCEAN_DRIVE.z)).toBe(0);
    expect(groundFieldOf(CITY_WITH_BASE.lands)).toBeNull();
    expect(groundFieldOf(raised.lands)).toBe(field);
    for (let k = 0; k <= 50; k++) {
      const x = X0 + (k * MIAMI_TILE) / 50 - (k === 50 ? 1e-9 : 0);
      expect(miamiGroundY(x, Z0 + 100, field)).toBeCloseTo(tent(X0, x), 5);
    }
    // Off its tile: the datum.
    expect(miamiGroundY(X0 - 1, Z0 + 10, field)).toBe(0);
    expect(miamiGroundY(X0 + 10, Z0 + MIAMI_TILE + 1, field)).toBe(0);
    // A bilinear patch: a saddle's middle is the mean of its corners.
    const h = new Float32Array((N + 1) * (N + 1));
    h[1] = 4;
    h[N + 1] = 2;
    const saddle = makeGroundField(STEP, new Map([[tileKey(0, 0), h]]));
    expect(miamiGroundY(STEP / 2, STEP / 2, saddle)).toBeCloseTo(1.5, 6);
    expect(() => makeGroundField(3, saddle.tiles)).toThrow();
    expect(() => makeGroundField(STEP, new Map([[0, new Float32Array(9)]]))).toThrow();
  });

  it('cuts flat ground along the samples only where the field has a tile, keeping the winding', () => {
    const tri: [number, number][] = [[X0 - 30, Z0 + 10], [X0 + 50, Z0 + 10], [X0 + 10, Z0 + 60]];
    const pieces: { pts: readonly (readonly [number, number])[]; ys: readonly number[] }[] = [];
    groundPieces(field, tri, (pts, ys) => pieces.push({ pts, ys }));
    let area = 0;
    const signed = (p: readonly (readonly [number, number])[]) => p.reduce((s, a, i) => s + a[0] * p[(i + 1) % p.length]![1] - p[(i + 1) % p.length]![0] * a[1], 0) / 2;
    for (const { pts, ys } of pieces) {
      expect(Math.sign(signed(pts))).toBe(Math.sign(signed(tri)));
      area += signed(pts);
      pts.forEach(([x], k) => expect(ys[k]).toBeCloseTo(x < X0 ? 0 : tent(X0, x), 5));
    }
    expect(area).toBeCloseTo(signed(tri), 3);
    // The part west of the tile is one piece at the datum; the rest is in 4 m cells.
    expect(pieces.filter((p) => p.ys.every((y) => y === 0) && p.pts.some(([x]) => x < X0 - 1))).toHaveLength(1);
    expect(pieces.length).toBeGreaterThan(50);
    // No field: the polygon as it is, at the datum.
    const whole: number[][] = [];
    groundPieces(null, tri, (pts, ys) => whole.push([...pts.flat(), ...ys]));
    expect(whole).toEqual([[...tri.flat(), 0, 0, 0]]);
    expect(clipToBox(tri, X0, X0 + 4, Z0 + 10, Z0 + 14).length).toBeGreaterThanOrEqual(3);
  });

  it('with no field, leaves the ground colliders and the building colliders exactly as they were', () => {
    for (const piece of zonePieces(CITY_WITH_BASE.lands, 'miami')) {
      if (!piece.ground) continue;
      const land = miamiLands(CITY_WITH_BASE.lands).find((l) => l.outline && l.outline.length * 3 === piece.ground!.vertices.length && (l.west + l.east) / 2 === piece.ground!.x)!;
      expect(land).toBeDefined();
      // The same triangles (triangulate's own array) and the ring at y 0, as before F3.
      expect(piece.ground.indices).toBe(triangulate(land.outline!));
      land.outline!.forEach(([x, z], i) => {
        expect(piece.ground!.vertices[i * 3]).toBe(Math.fround(x - piece.ground!.x));
        expect(Object.is(piece.ground!.vertices[i * 3 + 1], 0)).toBe(true);
        expect(piece.ground!.vertices[i * 3 + 2]).toBe(Math.fround(z - piece.ground!.z));
      });
    }
    // Every building's collider vertex at one of its prisms' own heights (bottom, top, or the foot below the ground).
    for (const [key, buildings] of blockoutTiles(d)) {
      const mesh = blockoutTileMesh(d, key, buildings);
      const heights = new Set<number>([MASSING_FOOT]);
      for (const b of buildings) for (let p = d.buildingPrism[b]!; p < d.buildingPrism[b + 1]!; p++) heights.add(Math.fround(d.prismTop[p]!)).add(Math.fround(d.prismBottom[p]!));
      for (let v = 1; v < mesh.vertices.length; v += 3) expect(heights.has(mesh.vertices[v]!)).toBe(true);
      expect(blockoutTileMesh(d, key, buildings, undefined, null).vertices).toEqual(mesh.vertices);
    }
    for (let b = 0; b < d.ids.length; b += 97) expect(miamiBaseY(d, b)).toBe(0);
  });

  it('moves the car ground, the walker ground, the zone ground collider and the building bases together on a test field', () => {
    expect(open.length).toBeGreaterThan(40);
    const physics = new PhysicsWorld(raised);
    physics.buildZone('miami');
    for (const { x, z } of open) {
      const want = tent(X0, x);
      expect(miamiGroundY(x, z, field)).toBeCloseTo(want, 5);
      // Cars and aircraft (water.ts carGround and the physics world's), walkers' floor, and the ground collider's top.
      expect(carGround(raised.lands, x, z).y).toBeCloseTo(want, 2);
      expect(physics.carGround(x, z).y).toBeCloseTo(want, 2);
      expect(physics.floorAt(x, z)).toBeCloseTo(want, 2);
      expect(Math.abs(physics.standingAt(x, z).feet! - want)).toBeLessThan(0.05);
    }
    // A walker going east over the rise stays on it.
    const start = open.find((p) => p.x - X0 < 60)!;
    physics.addCharacter(1, start.x, tent(X0, start.x), start.z);
    let walked = start.x;
    for (let k = 0; k < 120; k++) {
      const p = physics.moveCharacter(1, 0.25, 0);
      if (blockoutBuildingAt(d, p.x, p.z, 1) >= 0 || !miamiLands(raised.lands).some((l) => insideLand(l, p.x + 1, p.z))) break;
      // Its feet on the slope (moveCharacter gives the feet's height).
      expect(Math.abs(p.y - tent(X0, p.x)), `at ${p.x - X0}`).toBeLessThan(0.05);
      walked = p.x;
    }
    expect(walked - start.x).toBeGreaterThan(5);
    // The ground collider's vertices in the tile: on the field.
    let checked = 0;
    for (const piece of zonePieces(raised.lands, 'miami')) {
      const g = piece.ground;
      if (!g) continue;
      for (let v = 0; v < g.vertices.length; v += 3) {
        const [x, y, z] = [g.vertices[v]! + g.x, g.vertices[v + 1]!, g.vertices[v + 2]! + g.z];
        // (On the tile's edge, a vertex may be the neighbour's, at the datum: the test field steps there north and south.)
        const e = 0.01;
        if (x < X0 + e || x > X0 + MIAMI_TILE - e || z < Z0 + e || z > Z0 + MIAMI_TILE - e) {
          if (x < X0 - e || x > X0 + MIAMI_TILE + e || z < Z0 - e || z > Z0 + MIAMI_TILE + e) expect(y).toBe(0);
          continue;
        }
        expect(Math.abs(y - tent(X0, x)), `${x - X0} ${z - Z0} ${y} ${g.x} ${g.z}`).toBeLessThan(0.05);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(1000);
    // Every building of the tile: its base the lowest ground under its corners, its collider's foot MASSING_FOOT under that.
    const buildings = blockoutTiles(d).get(tileKey(tile.tx, tile.tz))!;
    const mesh = blockoutTileMesh(d, tileKey(tile.tx, tile.tz), buildings, undefined, field);
    let lowest = Infinity;
    let raisedBases = 0;
    for (const b of buildings) {
      const base = miamiBaseY(d, b, field);
      let min = Infinity;
      for (let p = d.buildingPrism[b]!; p < d.buildingPrism[b + 1]!; p++) {
        const k = d.prismRing[p]!;
        for (let v = d.ringStart[k]!; v < d.ringStart[k + 1]!; v++) min = Math.min(min, miamiGroundY(d.xz[v * 2]!, d.xz[v * 2 + 1]!, field));
      }
      expect(base).toBeCloseTo(min, 6);
      if (base > 0.5) raisedBases++;
      lowest = Math.min(lowest, base);
    }
    expect(raisedBases).toBeGreaterThan(3);
    let meshLowest = Infinity;
    for (let v = 1; v < mesh.vertices.length; v += 3) meshLowest = Math.min(meshLowest, mesh.vertices[v]!);
    expect(meshLowest).toBeCloseTo(lowest + MASSING_FOOT, 4);
    physics.freeZone('miami');
  });

  it('builds a ground mesh on the field that matches a direct sample at every vertex', () => {
    const ring: [number, number][] = [[X0 + 20, Z0 + 20], [X0 + 200, Z0 + 30], [X0 + 120, Z0 + 220]];
    const m = groundMesh(field, ring, [0, 1, 2], X0, Z0);
    expect(m.indices.length % 3).toBe(0);
    for (let v = 0; v < m.vertices.length; v += 3) expect(m.vertices[v + 1]).toBeCloseTo(tent(X0, m.vertices[v]! + X0), 4);
    const flat = groundMesh(null, ring, Uint32Array.of(0, 1, 2), X0, Z0);
    expect([...flat.vertices]).toEqual([20, 0, 20, 200, 0, 30, 120, 0, 220]);
  });
});
