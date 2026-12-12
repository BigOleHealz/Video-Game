import { describe, expect, it } from 'vitest';
import { BLAST_CHUNK_RADIUS } from './combat';
import { buildingSlot, chunkSlot, Destruction, footprintPoint, frameToWorld, MOUND_MIN, POLY_INDEX, POLY_SLOT, polyFirstId, polyOfChunk, polyOfIndex, STOREY_HOLD, worldToFrame, type Chunk, type DestructibleBuilding } from './destruction';
import { HIMARS_REACH } from './himars';
import { TOPPLE_SOFT, toppleStop, type ToppleDir } from './topple';
import { toppleBlockOf, toppleHinge, toppleMoveOf, toppleObstacles, toppleSpots } from './topple-obstacles';
import { MAINLAND } from './world/mainland';
import { MIAMI_BLOCKOUT_DATA } from './world/miami/blockout-data';
import { decodeBlockout } from './world/miami/blockout';
import { miamiToWorld } from './world/miami/frame';
import { polySource } from './world/miami/poly-source';

/**
 * Real Miami's polygon buildings in `Destruction` (F6 #1574, docs/miami/ARCHITECTURE.md section 9): cut lazily one
 * building at a time, found exactly whatever way they are turned, standing and falling by the core city's rules.
 * Everything here runs on the real blockout.
 */
const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
const source = polySource(d);

/** One HIMARS rocket's reach into chunks (server combat.ts himarsBurst: BLAST_CHUNK_RADIUS * HIMARS_REACH = 4.48 m). */
const HIMARS = BLAST_CHUNK_RADIUS * HIMARS_REACH;
/** ...and its delay fuse through a roof: two more bursts, a storey (3.4 m) apart (combat.ts HIMARS_PENETRATION, PENETRATION_STOREY). */
const PENETRATION = [3.4, 6.8];

/** Real buildings of different shapes (ids are OSM's, stable across data rebuilds). */
const TURNED = 'bk-w640369108'; // a rectangle 22.8 x 14.3 m, two storeys, standing 37 degrees to the axes
const ELL = 'bk-w640367989'; // an L, two storeys, 37 degrees
const YARD = 'sb-r6458674'; // a square round a courtyard, two storeys
const DIAGONAL = 'ot-w435807518'; // seven corners, two diagonal walls
const TOWER = 'bk-w294683622'; // 11.4 x 25.5 m, 30 m tall (nine bands), 37 degrees
const PODIUM = 'dt-w648127394'; // two towers to 108.7 m on a podium to 36.7 m (three prisms)
const SMASHER = 'sb-w255437882'; // a 46.8 m tower with a 6 m building in the way of a fall toward +v
const LEANER = 'sb-w436040891'; // a 49.6 m tower with one of 29 m in the way of a fall toward +u

const at = (id: string): number => {
  const b = d.ids.indexOf(id);
  if (b < 0) throw new Error(`no building ${id}`);
  return b;
};
const fresh = (): Destruction => {
  const dest = new Destruction(MAINLAND);
  dest.setPolySource(source);
  return dest;
};
const cut = (dest: Destruction, id: string): DestructibleBuilding => dest.ensureBuilding(POLY_INDEX + at(id))!;
const standing = (dest: Destruction, b: DestructibleBuilding): Chunk[] => dest.chunksOf(b).filter((c) => dest.isAlive(c.id));
/** The chunk's box in its building's frame (the rules' box). */
const rule = (b: DestructibleBuilding, c: Chunk): Chunk => b.poly!.rule[c.id - b.first]!;
/** A world point a little outside the middle of each of a building's four frame sides (+u, -u, +v, -v). */
const outside = (b: DestructibleBuilding, by: number): { x: number; z: number }[] => {
  const f = b.footprint;
  return [[f.x + f.w / 2 + by, f.z], [f.x - f.w / 2 - by, f.z], [f.x, f.z + f.d / 2 + by], [f.x, f.z - f.d / 2 - by]].map(([u, v]) => frameToWorld(b.poly!.frame, u!, v!));
};
/** Distance from a point to a chunk's own turned box (the long way round: its yaw's cosine and sine in the world). */
function boxDistance(c: Chunk, x: number, y: number, z: number): number {
  const [cos, sin] = [Math.cos(c.yaw!), Math.sin(c.yaw!)];
  const lx = (x - c.x) * cos - (z - c.z) * sin;
  const lz = (x - c.x) * sin + (z - c.z) * cos;
  return Math.hypot(Math.max(0, Math.abs(lx) - c.hx), Math.max(0, Math.abs(y - c.y) - c.hy), Math.max(0, Math.abs(lz) - c.hz));
}
/**
 * A band's wall pieces from the `dir` side inward until a little over half its wall length is gone (56%): that side
 * and the near ends of the two beside it, the far side whole. What the kit's tower tests call half a storey knocked out.
 */
const halfBand = (b: DestructibleBuilding, dest: Destruction, storey: number, dir: ToppleDir): number[] => {
  const sign = dir === 0 || dir === 2 ? 1 : -1;
  const along = (c: Chunk): number => (dir < 2 ? rule(b, c).x : rule(b, c).z) * sign;
  const walls = dest.chunksOf(b).filter((c) => c.kind === 'wall' && c.storey === storey).sort((p, q) => along(q) - along(p) || p.id - q.id);
  const length = (c: Chunk): number => b.poly!.wallLength[c.id - b.first]!;
  const total = walls.reduce((n, c) => n + length(c), 0);
  const out: number[] = [];
  let gone = 0;
  for (const c of walls) {
    if (gone > 0.56 * total) break;
    gone += length(c);
    out.push(c.id);
  }
  return out;
};
/** About `part` of a band's wall pieces, spread evenly all round. */
const evenBand = (b: DestructibleBuilding, dest: Destruction, storey: number, part: number): number[] => {
  const f = b.footprint;
  const walls = dest.chunksOf(b).filter((c) => c.kind === 'wall' && c.storey === storey).sort((p, q) => Math.atan2(rule(b, p).z - f.z, rule(b, p).x - f.x) - Math.atan2(rule(b, q).z - f.z, rule(b, q).x - f.x));
  return walls.filter((_, i) => Math.floor((i + 1) * part) > Math.floor(i * part)).map((c) => c.id);
};

describe('polygon buildings are cut lazily, one at a time', () => {
  it('holds nothing of Miami until something hits it, and leaves the core city as it was', () => {
    const plain = new Destruction(MAINLAND);
    const dest = fresh();
    expect(dest.polys).toBe(source);
    expect(dest.polyBuilt()).toEqual([]);
    expect(dest.loadedChunks).toBe(plain.loadedChunks);
    expect(dest.chunks).toEqual(plain.chunks);
    expect(dest.buildings.map((b) => b.id)).toEqual(plain.buildings.map((b) => b.id));
    expect(dest.polyCounts).toEqual({ tables: 0, chunks: 0, deferred: 0, empty: 0, wallSlack: 0, wallFeet: 0, towerWalls: 0, unders: 0, neighbours: 0 });
    // A blast in open ground (the middle of Lummus Park) cuts nothing.
    const park = miamiToWorld(150, -335);
    expect(source.near(park.x, park.z, 20)).toEqual([]);
    expect(dest.near(park.x, 1, park.z, HIMARS)).toEqual([]);
    expect(dest.polyWakes).toBe(0);
    // Nor one in the core city.
    const cafe = plain.buildings.find((b) => b.id === 'cafe')!;
    expect(dest.near(cafe.footprint.x, 1, cafe.footprint.z, 6)).toEqual(plain.near(cafe.footprint.x, 1, cafe.footprint.z, 6));
    expect(dest.polyWakes).toBe(0);
  });

  it('cuts the one building a blast beside it reaches, with ids and an index by the scheme, and tells onPolyWake first', () => {
    const b = at(TURNED);
    const probe = cut(fresh(), TURNED);
    // A side of it with no other building within the blast.
    const spot = outside(probe, 1).find((p) => source.near(p.x, p.z, HIMARS).length === 1)!;
    expect(spot).toBeDefined();
    const dest = fresh();
    const woken: { building: DestructibleBuilding; whole: boolean }[] = [];
    dest.onPolyWake = (building) => woken.push({ building, whole: dest.chunksOf(building).every((c) => dest.isAlive(c.id)) });
    const hit = dest.near(spot.x, 1.5, spot.z, HIMARS);
    expect(dest.polyWakes).toBe(1);
    expect(woken).toHaveLength(1);
    expect(woken[0]!.whole).toBe(true);
    const building = dest.polyBuilt()[0]!;
    expect(dest.polyBuilt()).toEqual([building]);
    expect(woken[0]!.building).toBe(building);
    expect(building.id).toBe(TURNED);
    expect(building.index).toBe(POLY_INDEX + b);
    expect(building.first).toBe((POLY_SLOT + b) * 65536);
    expect(building.first).toBe(polyFirstId(b));
    expect(POLY_SLOT).toBe(64);
    expect(POLY_INDEX).toBe(65536);
    expect(chunkSlot(building.first + building.count - 1)).toBe(POLY_SLOT + b);
    expect(buildingSlot(building.index)).toBe(POLY_SLOT + b);
    expect(polyOfIndex(building.index)).toBe(b);
    expect(polyOfChunk(building.first + 3)).toBe(b);
    expect(polyOfIndex(5)).toBe(-1);
    expect(polyOfChunk(63 * 65536 + 9)).toBe(-1);
    expect(dest.building(building.index)).toBe(building);
    expect([...dest.loadedBuildings()].at(-1)).toBe(building);
    expect(building.poly!.b).toBe(b);
    expect(building.fixtures).toEqual([]);
    expect(building.house ?? building.bespoke).toBeUndefined();
    const chunks = dest.chunksOf(building);
    expect(chunks.length).toBe(building.count);
    chunks.forEach((c, i) => {
      expect(c.id).toBe(building.first + i);
      expect(dest.chunk(c.id)).toBe(c);
      expect(dest.buildingOf(c.id)).toBe(building);
      expect(c.building).toBe(TURNED);
      expect(c.yaw).toBeDefined();
    });
    // What the blast reached is this building's, in id order.
    expect(hit.length).toBeGreaterThan(8);
    expect(hit.every((id) => dest.buildingOf(id) === building)).toBe(true);
    expect([...hit].sort((p, q) => p - q)).toEqual(hit);
    // A second blast there cuts nothing more.
    dest.near(spot.x, 1.5, spot.z, HIMARS);
    expect(dest.polyWakes).toBe(1);
    // The last building's ids stay inside 32 bits.
    expect(polyFirstId(source.count - 1) + 65535).toBeLessThan(2 ** 32);
  });

  it('does not cut a building a blast passes high over, or one that may not be destroyed', () => {
    const dest = fresh();
    const probe = cut(fresh(), TURNED);
    const mid = frameToWorld(probe.poly!.frame, probe.footprint.x, probe.footprint.z);
    expect(dest.near(mid.x, probe.footprint.h + HIMARS + 0.5, mid.z, HIMARS)).toEqual([]);
    expect(dest.polyWakes).toBe(0);
    expect(dest.near(mid.x, probe.footprint.h + HIMARS - 0.5, mid.z, HIMARS).length).toBeGreaterThan(0);
    expect(dest.polyWakes).toBe(1);
    // A source whose flag for it is off (a hero): never cut, by a blast, a chunk id or an index.
    const flags = Uint8Array.from(d.destructible);
    flags[at(TURNED)] = 0;
    const heroes = new Destruction(MAINLAND);
    heroes.setPolySource(polySource({ ...d, destructible: flags }));
    expect(heroes.near(mid.x, 1.5, mid.z, HIMARS).every((id) => polyOfChunk(id) !== at(TURNED))).toBe(true);
    expect(heroes.ensureBuilding(POLY_INDEX + at(TURNED))).toBeUndefined();
    expect(heroes.apply([polyFirstId(at(TURNED)) + 4])).toEqual([]);
    expect(heroes.polyCounts.deferred).toBe(0);
  });

  it('finds exactly the chunks within a radius of a point, for a building turned 37 degrees and one with diagonal walls', () => {
    for (const id of [TURNED, TOWER, DIAGONAL]) {
      const dest = fresh();
      const b = cut(dest, id);
      const chunks = dest.chunksOf(b);
      if (id !== DIAGONAL) expect(Math.abs((b.poly!.frame.yaw * 180) / Math.PI)).toBeGreaterThan(35);
      else expect(chunks.some((c, i) => c.kind === 'wall' && Math.abs(rule(b, c).hx - c.hx) > 0.01 && Math.abs(rule(b, c).hx - c.hz) > 0.01 && i >= 0)).toBe(true);
      const f = b.footprint;
      let found = 0;
      for (let k = 0; k < 240; k++) {
        // Points in and round the building, at heights through it, radii from a bumper's to a shell's.
        const u = f.x + f.w * (((k * 37) % 29) / 22 - 0.65);
        const v = f.z + f.d * (((k * 53) % 31) / 24 - 0.65);
        const y = (f.h + 4) * (((k * 17) % 13) / 12) - 1;
        const r = [0.6, 1.4, 3.2, HIMARS, 9][k % 5]!;
        const p = frameToWorld(b.poly!.frame, u, v);
        // (A neighbour the query reaches is cut too: its chunks come after, by id. This building's are checked here.)
        const all = dest.near(p.x, y, p.z, r);
        expect([...all].sort((p2, q) => p2 - q)).toEqual(all);
        const got = all.filter((c) => dest.buildingOf(c) === b);
        // (To the millimetre: a chunk's world centre and its box in the frame are each on a 1 mm lattice.)
        const sure = chunks.filter((c) => boxDistance(c, p.x, y, p.z) <= r - 0.002).map((c) => c.id);
        const maybe = new Set(chunks.filter((c) => boxDistance(c, p.x, y, p.z) <= r + 0.002).map((c) => c.id));
        expect(got.every((c) => maybe.has(c)), `${id} point ${k}`).toBe(true);
        expect(sure.every((c) => got.includes(c)), `${id} point ${k}`).toBe(true);
        found += got.length;
      }
      expect(found).toBeGreaterThan(1500);
      // Fallen chunks are not found.
      const mid = frameToWorld(b.poly!.frame, f.x, f.z);
      const first = dest.near(mid.x, 1, mid.z, 30);
      dest.apply(first.slice(0, 20));
      expect(dest.near(mid.x, 1, mid.z, 30)).toEqual(first.slice(20));
    }
  });

  it('finds chunks of the core city and of several polygon buildings in one query, by id', () => {
    const dest = fresh();
    const a = cut(dest, TOWER);
    const mid = frameToWorld(a.poly!.frame, a.footprint.x, a.footprint.z);
    const hit = dest.near(mid.x, 2, mid.z, 60);
    const owners = new Set(hit.map((id) => dest.buildingOf(id).index));
    expect(owners.size).toBeGreaterThan(2);
    expect([...hit].sort((p, q) => p - q)).toEqual(hit);
    expect(new Set(hit).size).toBe(hit.length);
  });
});

describe("polygon buildings stand and fall by the core city's rules", () => {
  it('one HIMARS rocket at a facade blows a hole and leaves most of the building standing, whatever its shape', () => {
    for (const id of [TURNED, ELL, YARD, DIAGONAL, TOWER, PODIUM]) {
      const probe = cut(fresh(), id);
      for (const [k, spot] of outside(probe, 0.5).entries()) {
        for (const y of [1.5, probe.plan.storeys.ground + 1]) {
          const dest = fresh();
          const hit = dest.near(spot.x, y, spot.z, HIMARS);
          const fallen = dest.destroy(hit);
          const b = dest.building(probe.index);
          // (The middle of an L's long side can be clear of it.)
          if (!b) continue;
          const mine = fallen.filter((c) => dest.buildingOf(c) === b);
          expect(mine.length, `${id} side ${k} y ${y}`).toBeLessThan(0.3 * b.count);
          expect(dest.topples.size).toBe(0);
          // No band failed: nothing came down that the blast didn't reach or that wasn't left hanging beside the hole.
          if (b.plan.tower) {
            expect(mine.length, `${id} side ${k}`).toBeLessThanOrEqual(hit.length + 6);
            expect(standing(dest, b).filter((c) => c.kind === 'roof').length).toBe(dest.chunksOf(b).filter((c) => c.kind === 'roof').length);
          }
          expect(dest.mound(b)).toBeNull();
        }
      }
    }
  });

  it('one HIMARS rocket through a roof guts the storeys under it and no more', () => {
    for (const id of [TURNED, YARD, TOWER]) {
      const dest = fresh();
      const b = cut(dest, id);
      const tile = dest.chunksOf(b).find((c) => c.kind === 'roof')!;
      const bursts = [0, ...PENETRATION].map((down) => tile.y - down).filter((y, i) => i === 0 || y >= 1);
      let fallen = 0;
      for (const y of bursts) fallen += dest.destroy(dest.near(tile.x, y, tile.z, HIMARS)).length;
      expect(fallen).toBeGreaterThan(4);
      expect(fallen, id).toBeLessThan(0.45 * b.count);
      expect(dest.topples.size).toBe(0);
    }
  });

  it("knocking out a low-rise's ground walls all round brings every wall down; what stands on the ground gone, the whole building", () => {
    for (const id of [TURNED, ELL, YARD, DIAGONAL]) {
      const dest = fresh();
      const b = cut(dest, id);
      expect(b.plan.tower).toBe(false);
      const chunks = dest.chunksOf(b);
      const walls = chunks.filter((c) => c.kind === 'wall');
      const ground = walls.filter((c) => c.footed);
      expect(ground.length).toBeLessThan(walls.length);
      // All but one corner's piece: the rest of the ground walls and every wall over them go (none hangs off the
      // floor tile under it: hangingWalls), bar what stands on and beside that one piece.
      dest.destroy(ground.slice(1).map((c) => c.id));
      expect(standing(dest, b).filter((c) => c.kind === 'wall').length, id).toBeLessThanOrEqual(6);
      dest.destroy([ground[0]!.id]);
      expect(standing(dest, b).filter((c) => c.kind === 'wall'), id).toEqual([]);
      // The floors stand on their partitions, as a kit low-rise's do; those gone too, everything is down.
      dest.destroy(chunks.filter((c) => c.footed).map((c) => c.id));
      expect(standing(dest, b), id).toEqual([]);
      expect(dest.downIn(b)).toBe(b.count);
      const m = dest.mound(b)!;
      expect(m.h).toBeGreaterThanOrEqual(MOUND_MIN);
      expect(m.yaw).toBe(b.poly!.frame.yaw);
      // The heap lies over the footprint: its centre is the frame's, in the world.
      const centre = footprintPoint(b, m.x, m.z);
      expect(Math.abs(centre.x - b.footprint.x)).toBeLessThan(b.footprint.w / 2);
      expect(Math.abs(centre.z - b.footprint.z)).toBeLessThan(b.footprint.d / 2);
    }
  });

  it('one wall piece gone leaves the rest of a low-rise standing, and a hole in a floor is only a hole', () => {
    const dest = fresh();
    const b = cut(dest, TURNED);
    const wall = dest.chunksOf(b).find((c) => c.kind === 'wall' && c.footed)!;
    expect(dest.destroy([wall.id]).length).toBeLessThanOrEqual(2);
    const slab = dest.chunksOf(b).find((c) => c.kind === 'slab')!;
    expect(dest.destroy([slab.id])).toEqual([slab.id]);
  });

  it("a tower's band holds while over half its walls stand; worn down evenly past half it drops straight to the street", () => {
    for (const id of [TOWER, PODIUM]) {
      const dest = fresh();
      const b = cut(dest, id);
      expect(b.plan.tower).toBe(true);
      const some = evenBand(b, dest, 0, STOREY_HOLD - 0.12);
      const fell = dest.destroy(some);
      expect(fell.every((c) => dest.chunk(c)!.storey === 0), id).toBe(true);
      expect(dest.mound(b)).toBeNull();
      dest.destroy(evenBand(b, dest, 0, STOREY_HOLD + 0.12).filter((c) => dest.isAlive(c)));
      expect(dest.topples.size, id).toBe(0);
      expect(standing(dest, b), id).toEqual([]);
      const m = dest.mound(b)!;
      expect(m.h).toBeGreaterThan(3);
      expect(m.yaw).toBe(b.poly!.frame.yaw);
    }
  });

  it('a high band failing drops only what is over it onto its floor', () => {
    const dest = fresh();
    const b = cut(dest, TOWER);
    const storey = b.plan.storeys.floors - 1;
    dest.destroy(evenBand(b, dest, storey, 0.62));
    const alive = standing(dest, b);
    expect(alive.some((c) => c.storey > storey)).toBe(false);
    expect(alive.some((c) => c.storey === storey && c.kind === 'slab')).toBe(true);
    expect(alive.filter((c) => c.storey < storey).length).toBe(dest.chunksOf(b).filter((c) => c.storey < storey).length);
  });

  it("one side of a tower's base band knocked out topples it toward that side: along that side's outward normal in the world", () => {
    for (const id of [TOWER, PODIUM]) {
      for (const dir of [0, 1, 2, 3] as ToppleDir[]) {
        const dest = fresh();
        const b = cut(dest, id);
        const chunks = dest.chunksOf(b);
        dest.destroy(halfBand(b, dest, 0, dir));
        const t = dest.topples.get(b.index)!;
        expect(t, `${id} dir ${dir}`).toMatchObject({ building: b.index, storey: 0, dir });
        expect(dest.takeTopples()).toEqual([b.index]);
        // Its whole block is down at once and leaves no heap over the footprint (it went sideways).
        expect(standing(dest, b).every((c) => c.storey === 0)).toBe(true);
        expect(dest.mound(b)).toBeNull();
        expect(dest.field(b)).toBeNull();
        // The fall's direction in the world is the outward normal of the walls on that side, as their own turn has
        // it (a wall piece's local +z is its outward normal: world (sin yaw, cos yaw)), within a degree.
        const side = chunks.filter((c, i) => c.kind === 'wall' && c.storey === 0 && b.poly!.wallSide[i] === dir);
        expect(side.length).toBeGreaterThan(1);
        const block = toppleBlockOf(b, t.storey, t.dir);
        const hinge = toppleHinge(b, block);
        expect(Math.hypot(hinge.ax, hinge.az)).toBeCloseTo(1, 9);
        expect(hinge.yaw).toBe(b.poly!.frame.yaw);
        for (const c of side) {
          const [nx, nz] = [Math.sin(c.yaw!), Math.cos(c.yaw!)];
          const off = (Math.acos(Math.min(1, nx * hinge.ax + nz * hinge.az)) * 180) / Math.PI;
          expect(off, `${id} dir ${dir}`).toBeLessThan(1);
        }
        // ...and it points away from the building, from a hinge on that side's wall line.
        const mid = frameToWorld(b.poly!.frame, b.footprint.x, b.footprint.z);
        const out = (hinge.x - mid.x) * hinge.ax + (hinge.z - mid.z) * hinge.az;
        expect(out).toBeCloseTo((dir < 2 ? b.footprint.w : b.footprint.d) / 2, 6);
        // Its landing spots run out from the hinge along that direction, across no wider than the building.
        const { stop } = toppleStop(block, []);
        expect(stop).toBe(90);
        const spots = toppleSpots(b, block, stop);
        const along = spots.map((s) => (s.x - hinge.x) * hinge.ax + (s.z - hinge.z) * hinge.az);
        const across = spots.map((s) => Math.abs((s.x - hinge.x) * hinge.az - (s.z - hinge.z) * hinge.ax));
        expect(Math.max(...along)).toBeGreaterThan(block.height - 1);
        expect(Math.min(...along)).toBeGreaterThan(-1);
        expect(Math.max(...across)).toBeLessThanOrEqual((block.v1 - block.v0) / 2 + 1e-6);
        // A point on top of the block comes down along it too (the client's falling block).
        const top = toppleMoveOf(b, block, Math.PI / 2, hinge.x, block.y0 + block.height, hinge.z);
        expect((top.x - hinge.x) * hinge.ax + (top.z - hinge.z) * hinge.az).toBeCloseTo(block.height, 6);
        expect(top.y).toBeCloseTo(block.y0, 6);
        // Landed, its debris field lies along the fall, turned with the frame.
        dest.setTopple({ ...t, stop }, true);
        const field = dest.field(b)!;
        expect(field.yaw).toBe(b.poly!.frame.yaw);
        const reach = (field.x - hinge.x) * hinge.ax + (field.z - hinge.z) * hinge.az;
        expect(reach).toBeGreaterThan(block.height / 4);
        expect(Math.abs((field.x - hinge.x) * hinge.az - (field.z - hinge.z) * hinge.ax)).toBeLessThan(0.05);
        // A toppled tower's stump only drops.
        dest.destroy(standing(dest, b).filter((c) => c.kind === 'wall').map((c) => c.id));
        expect(dest.takeTopples()).toEqual([]);
      }
    }
  });

  it("gives a topple the Miami buildings round it as obstacles: a low destructible one is smashed through, and breaking where it lands cuts it", () => {
    const dest = fresh();
    const b = cut(dest, SMASHER);
    dest.destroy(halfBand(b, dest, 0, 2));
    const t = dest.topples.get(b.index)!;
    expect(t).toMatchObject({ storey: 0, dir: 2 });
    const block = toppleBlockOf(b, t.storey, t.dir);
    const soft = block.y0 + TOPPLE_SOFT * block.height;
    const { obstacles, owners } = toppleObstacles(dest, MAINLAND.buildings, b.index, soft);
    expect(obstacles.length).toBeGreaterThanOrEqual(3);
    expect(owners).not.toContain(b.index);
    // Every obstacle is a Miami building near it, by its polygon index, as tall as its roof (none is cut yet).
    owners.forEach((owner, i) => {
      expect(owner).toBeGreaterThanOrEqual(POLY_INDEX);
      expect(dest.building(owner)).toBeUndefined();
      expect(obstacles[i]!.top).toBe(source.top[owner - POLY_INDEX]);
      expect(!!obstacles[i]!.soft).toBe(obstacles[i]!.top < soft);
      // Its box holds its outline, in the toppler's frame.
      for (const [x, z] of source.prisms(owner - POLY_INDEX)[0]!.rings[0]!) {
        const p = worldToFrame(b.poly!.frame, x, z);
        expect(p.x).toBeGreaterThanOrEqual(obstacles[i]!.x0 - 1e-9);
        expect(p.x).toBeLessThanOrEqual(obstacles[i]!.x1 + 1e-9);
        expect(p.z).toBeGreaterThanOrEqual(obstacles[i]!.z0 - 1e-9);
        expect(p.z).toBeLessThanOrEqual(obstacles[i]!.z1 + 1e-9);
      }
    });
    const { stop, through } = toppleStop(block, obstacles);
    expect(through.length).toBeGreaterThan(0);
    const low = owners[through[0]!.index]!;
    expect(obstacles[through[0]!.index]!.soft).toBe(true);
    // The server's smash: the landing spots a little past first contact, broken through `near`, which cuts the neighbour.
    const spots = toppleSpots(b, block, Math.min(stop, through[0]!.deg + 8));
    const hit = new Set<number>();
    for (const s of spots) for (const id of dest.near(s.x, s.y, s.z, s.r)) if (dest.buildingOf(id).index === low) hit.add(id);
    expect(dest.building(low)).toBeDefined();
    expect(hit.size).toBeGreaterThan(0);
    const fallen = dest.destroy([...hit].sort((p, q) => p - q));
    expect(fallen.length).toBeGreaterThanOrEqual(hit.size);
    // Now it is cut, its obstacle is as tall as what still stands of it; flattened, it is no obstacle at all.
    const again = toppleObstacles(dest, [], b.index, soft);
    const k = again.owners.indexOf(low);
    expect(k).toBeGreaterThanOrEqual(0);
    expect(again.obstacles[k]!.top).toBe(Math.max(...standing(dest, dest.building(low)!).map((c) => c.y + c.hy)));
    dest.apply(dest.chunksOf(dest.building(low)!).map((c) => c.id));
    expect(toppleObstacles(dest, [], b.index, soft).owners).not.toContain(low);
    // The other way a taller neighbour stops it: it leans there (a hard obstacle, not soft).
    const lean = fresh();
    const b2 = cut(lean, LEANER);
    const block2 = toppleBlockOf(b2, 0, 0);
    const all = toppleObstacles(lean, [], b2.index, block2.y0 + TOPPLE_SOFT * block2.height);
    const r = toppleStop(block2, all.obstacles);
    expect(r.hit).toBeGreaterThanOrEqual(0);
    expect(r.stop).toBeLessThan(90);
    expect(all.obstacles[r.hit]!.soft).toBeUndefined();
    expect(all.owners[r.hit]).toBeGreaterThanOrEqual(POLY_INDEX);
  });

  it('keeps kit topples as they were: a kit toppler never looks at the polygon source', () => {
    const plain = new Destruction(MAINLAND);
    const dest = fresh();
    const tower = plain.buildings.find((b) => b.plan.tower)!;
    expect(toppleObstacles(dest, MAINLAND.buildings, tower.index, 20)).toEqual(toppleObstacles(plain, MAINLAND.buildings, tower.index, 20));
    const block = toppleBlockOf(tower, 0, 0);
    expect(toppleSpots(tower, block, 90).length).toBeGreaterThan(1);
    expect(toppleHinge(tower, block)).toEqual({ x: tower.footprint.x + tower.footprint.w / 2, y: 0, z: tower.footprint.z, ax: 1, az: 0, yaw: 0 });
    expect(footprintPoint(tower, 3, -4)).toEqual({ x: 3, z: -4 });
  });
});

describe('polygon chunk ids with and without a source', () => {
  /** A few blasts on three buildings, one of them brought down. */
  const battle = (dest: Destruction): void => {
    for (const id of [TURNED, YARD, TOWER]) {
      const b = cut(dest, id);
      for (const spot of outside(b, 0.5).slice(0, 2)) dest.destroy(dest.near(spot.x, 1.5, spot.z, HIMARS));
    }
    const tower = dest.building(POLY_INDEX + at(TOWER))!;
    dest.destroy(halfBand(tower, dest, 0, 1));
  };
  const state = (dest: Destruction): Record<string, number[]> => Object.fromEntries(dest.polyBuilt().map((b) => [b.id, dest.chunksOf(b).filter((c) => !dest.isAlive(c.id)).map((c) => c.id)]).sort());

  it('two instances fed the same blasts agree chunk for chunk', () => {
    const [a, b] = [fresh(), fresh()];
    battle(a);
    battle(b);
    expect(a.order.length).toBeGreaterThan(300);
    expect(b.order).toEqual(a.order);
    expect(state(b)).toEqual(state(a));
    expect([...b.topples]).toEqual([...a.topples]);
    for (const building of a.polyBuilt()) expect(b.chunksOf(b.building(building.index)!)).toEqual(a.chunksOf(building));
  });

  it('a client given the server\'s fallen ids cuts the same buildings and ends in the same state', () => {
    const server = fresh();
    battle(server);
    const client = fresh();
    const woken: string[] = [];
    client.onPolyWake = (b) => woken.push(b.id);
    for (const [index, t] of server.topples) client.setTopple({ building: index, storey: t.storey, dir: t.dir, seed: t.seed, start: t.start, stop: t.stop });
    expect(client.apply(server.order)).toEqual(server.order);
    expect(woken.sort()).toEqual([TURNED, YARD, TOWER].sort());
    expect(state(client)).toEqual(state(server));
    expect(client.apply(server.order)).toEqual([]);
  });

  it('without a source the ids are kept aside and applied when one is set; a rebuild that comes first drops them', () => {
    const server = fresh();
    battle(server);
    const far = new Destruction(MAINLAND);
    for (const [index, t] of server.topples) far.setTopple({ building: index, storey: t.storey, dir: t.dir, seed: t.seed, start: t.start, stop: t.stop });
    expect(far.apply(server.order)).toEqual([]);
    expect(far.order).toEqual([]);
    expect(far.polyBuilt()).toEqual([]);
    expect(far.polyCounts.deferred).toBe(3);
    expect(far.building(POLY_INDEX + at(TOWER))).toBeUndefined();
    // Told twice (a baseline, then the stream): kept once.
    far.apply(server.order.slice(0, 50));
    // One of them is rebuilt on the server before this client comes near.
    const rebuilt = POLY_INDEX + at(YARD);
    expect(far.restore(rebuilt).ids).toEqual([]);
    expect(far.polyCounts.deferred).toBe(2);
    server.restore(rebuilt);
    server.freePoly(rebuilt);
    // The blockout loads: the rest are cut and applied.
    const woken: string[] = [];
    far.onPolyWake = (b) => woken.push(b.id);
    const applied = far.setPolySource(source);
    expect(woken.sort()).toEqual([TURNED, TOWER].sort());
    expect([...applied].sort((p, q) => p - q)).toEqual([...server.order].sort((p, q) => p - q));
    expect(state(far)).toEqual(state(server));
    expect(far.polyCounts.deferred).toBe(0);
    expect(far.topples.get(POLY_INDEX + at(TOWER))).toMatchObject({ dir: 1 });
    // Walking back out of range: the tables go, the holes are kept, and come back the same.
    far.setPolySource(null);
    expect(far.polyBuilt()).toEqual([]);
    expect(far.order).toEqual([]);
    expect(far.polyCounts).toMatchObject({ tables: 0, chunks: 0, deferred: 2, wallSlack: 0, wallFeet: 0, towerWalls: 0, unders: 0 });
    far.setPolySource(source);
    expect(state(far)).toEqual(state(server));
    // A rebuild of the toppled tower while far away forgets its topple too.
    far.setPolySource(null);
    far.restore(POLY_INDEX + at(TOWER));
    expect(far.topples.size).toBe(0);
    far.setPolySource(source);
    expect(far.polyBuilt().map((b) => b.id)).toEqual([TURNED]);
  });
});

describe('a polygon building freed or rebuilt leaves nothing behind', () => {
  it('frees only a building standing whole with no topple, and forgets every table worked out for it', () => {
    const dest = fresh();
    const low = cut(dest, TURNED);
    const tower = cut(dest, TOWER);
    // Damage both, so the rules' tables exist (neighbours, wall reach, wall feet, storey walls).
    const spot = outside(low, 0.5)[0]!;
    dest.destroy(dest.near(spot.x, 1.5, spot.z, HIMARS));
    dest.destroy(halfBand(tower, dest, 0, 0));
    expect(dest.polyCounts).toMatchObject({ tables: 2, wallSlack: 1, wallFeet: 1, towerWalls: 1 });
    expect(dest.polyCounts.neighbours).toBeGreaterThan(0);
    expect(dest.freePoly(low.index)).toBeNull();
    expect(dest.freePoly(tower.index)).toBeNull();
    const before = dest.order.length;
    const { ids, remap } = dest.restore(low.index);
    expect(ids.length).toBeGreaterThan(0);
    expect(remap(before)).toBe(dest.order.length);
    expect(dest.order.some((id) => polyOfChunk(id) === at(TURNED))).toBe(false);
    expect(dest.freePoly(low.index)).toBe(low);
    expect(dest.building(low.index)).toBeUndefined();
    expect(dest.chunk(low.first)).toBeUndefined();
    expect(dest.isAlive(low.first)).toBe(false);
    // The toppled tower: restored, its topple is forgotten and it can go.
    expect(dest.topples.has(tower.index)).toBe(true);
    dest.restore(tower.index);
    expect(dest.topples.size).toBe(0);
    expect(dest.freePoly(tower.index)).toBe(tower);
    expect(dest.order).toEqual([]);
    expect(dest.polyCounts).toEqual({ tables: 0, chunks: 0, deferred: 0, empty: 0, wallSlack: 0, wallFeet: 0, towerWalls: 0, unders: 0, neighbours: 0 });
    expect(dest.polyBuilt()).toEqual([]);
    expect(dest.freePoly(tower.index)).toBeNull();
    expect(dest.freePoly(3)).toBeNull();
    // Cut again at its next hit, the same chunks as before.
    const again = cut(dest, TURNED);
    expect(again).not.toBe(low);
    expect(dest.chunksOf(again).map((c) => c.id)).toEqual(Array.from({ length: low.count }, (_, i) => low.first + i));
    expect(dest.polyWakes).toBe(3);
  });
});
