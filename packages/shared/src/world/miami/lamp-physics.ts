import { miamiCellKey, miamiCellOf, tileKey, tileOfCell } from './grid';
import { miamiGroundY, MIAMI_GROUND_FIELD, type MiamiGroundField } from './ground';
import type { MiamiLampRecords } from './lamps-table';
import { boxDistance2, TileResidency, type TileBox } from './residency';
import { MIAMI_LAMP_SPECS, MIAMI_LAMP_TYPES } from './street-lights';
import { MIAMI_TRUNK_RADIUS } from './street-trees';
import type { MiamiTreeRecords } from './trees-table';

/**
 * Real Miami's lamp posts as colliders (#1440): every street light with a post (MIAMI_LAMP_SPECS radius > 0; wall
 * lanterns and strings of lights have none) is a static upright cylinder standing on Miami's ground, as tall as its
 * head. The room's Miami zone adds them a cell at a time once it wakes (Physics.addZonePosts, one key a 64 m cell),
 * nearest the players first, in the 256 m tiles within reach of them (residency.ts), and frees the tiles nobody is near
 * (trim) and everything at sleep (Physics.freeZone). Same pattern as BlockoutColliders (blockout-physics.ts).
 */

/** One post: its base on the ground, its radius and height (m). */
export interface ZonePost {
  x: number;
  y: number;
  z: number;
  radius: number;
  height: number;
}

/** What adds a zone's posts: the physics world (Physics.addZonePosts and its counts). */
export interface ZonePostHost {
  zoneOpen(zone: 'miami'): boolean;
  zoneEpoch(zone: 'miami'): number;
  addZonePosts(zone: 'miami', key: number, posts: readonly ZonePost[]): boolean;
  removeZonePosts(zone: 'miami', key: number): boolean;
  zonePostCount(zone: 'miami'): number;
}

/** A 64 m cell's posts: one key in the physics world. */
interface PostCell {
  /** Its key (grid.ts miamiCellKey). */
  key: number;
  /** Its tile (grid.ts tileKey). */
  tile: number;
  /** Its lamps (record indices) with a post. */
  lamps: number[];
  /** Its posts' plan box. */
  box: TileBox;
}

interface PostCells {
  cells: readonly PostCell[];
  tiles: ReadonlyMap<number, readonly PostCell[]>;
  boxes: ReadonlyMap<number, TileBox>;
  posts: number;
}

/** Each lamp type's post radius (0: no post), by MIAMI_LAMP_TYPES index. */
const RADII = MIAMI_LAMP_TYPES.map((t) => MIAMI_LAMP_SPECS[t].radius);
const HEIGHTS = MIAMI_LAMP_TYPES.map((t) => MIAMI_LAMP_SPECS[t].height);

/**
 * What a PostColliders makes posts from: positions, and each one's radius (0: no post) and height. The lamps' records
 * (lampPostSource) and the street trees' trunks (tree-physics.ts) are two.
 */
export interface PostSource {
  readonly count: number;
  readonly x: Float32Array;
  readonly z: Float32Array;
  radius(i: number): number;
  height(i: number): number;
}

const CELLS = new WeakMap<PostSource, PostCells>();
const LAMP_SOURCES = new WeakMap<MiamiLampRecords, PostSource>();

/** The lamps' posts as a source (one per records, so rooms and wakes share its cells). */
export function lampPostSource(r: MiamiLampRecords): PostSource {
  let s = LAMP_SOURCES.get(r);
  if (!s) {
    s = { count: r.count, x: r.x, z: r.z, radius: (i) => RADII[r.type[i]!] ?? 0, height: (i) => HEIGHTS[r.type[i]!]! };
    LAMP_SOURCES.set(r, s);
  }
  return s;
}

/** The source's posts grouped by cell and tile, and each tile's box (worked out once per source: rooms and wakes share it). */
function cellsOf(r: PostSource): PostCells {
  const known = CELLS.get(r);
  if (known) return known;
  const byKey = new Map<number, PostCell>();
  const tiles = new Map<number, PostCell[]>();
  const boxes = new Map<number, TileBox>();
  let posts = 0;
  for (let i = 0; i < r.count; i++) {
    const radius = r.radius(i);
    if (!(radius > 0)) continue;
    const x = r.x[i]!;
    const z = r.z[i]!;
    const { cx, cz } = miamiCellOf(x, z);
    const key = miamiCellKey(cx, cz);
    let cell = byKey.get(key);
    if (!cell) {
      const t = tileOfCell(cx, cz);
      const tile = tileKey(t.tx, t.tz);
      cell = { key, tile, lamps: [], box: { west: Infinity, east: -Infinity, north: Infinity, south: -Infinity } };
      byKey.set(key, cell);
      (tiles.get(tile) ?? tiles.set(tile, []).get(tile)!).push(cell);
    }
    cell.lamps.push(i);
    cell.box.west = Math.min(cell.box.west, x - radius);
    cell.box.east = Math.max(cell.box.east, x + radius);
    cell.box.north = Math.min(cell.box.north, z - radius);
    cell.box.south = Math.max(cell.box.south, z + radius);
    posts++;
  }
  for (const [tile, list] of tiles) {
    const box = { west: Infinity, east: -Infinity, north: Infinity, south: -Infinity };
    for (const c of list) {
      box.west = Math.min(box.west, c.box.west);
      box.east = Math.max(box.east, c.box.east);
      box.north = Math.min(box.north, c.box.north);
      box.south = Math.max(box.south, c.box.south);
    }
    boxes.set(tile, box);
  }
  const out = { cells: [...byKey.values()], tiles, boxes, posts };
  CELLS.set(r, out);
  return out;
}

/**
 * Adds Miami's lamp posts to an open zone a cell at a time, nearest to the given points first, in the tiles within a
 * reach of them, and frees the tiles that fall out of a wider reach (trim). A tick's work is a fixed count of posts,
 * never the clock; cells within `now` m of a point are added at once (up to `cap` posts). Holds no colliders: the
 * physics world does, and its freeZone frees them; when the zone is opened again this starts over (zoneEpoch). Owned
 * by the room's Miami zone.
 */
export class PostColliders {
  private readonly cells: readonly PostCell[];
  private readonly tiles: ReadonlyMap<number, readonly PostCell[]>;
  private readonly residency: TileResidency;
  /** Every post it can make. */
  readonly postCount: number;
  /** The zone opening the residency describes (Physics.zoneEpoch). */
  private epoch = 0;
  /** Cells of loaded tiles not added yet. */
  private readonly waiting: PostCell[] = [];
  /** build's distances and post list, kept between calls. */
  private scratch = new Float64Array(0);
  private readonly posts: ZonePost[] = [];
  private readonly pool: ZonePost[] = [];

  /**
   * `field`: Miami's ground heights (ground.ts; groundFieldOf the layout's lands), which the posts stand on. `keyShift`:
   * added to each cell's key in the physics world, so two kinds of post in one cell keep separate groups (the lamps 0,
   * the trunks a half).
   */
  constructor(
    private readonly r: PostSource,
    private readonly field: MiamiGroundField | null = MIAMI_GROUND_FIELD,
    private readonly keyShift = 0,
  ) {
    const c = cellsOf(r);
    this.cells = c.cells;
    this.tiles = c.tiles;
    this.postCount = c.posts;
    this.residency = new TileResidency(c.boxes);
  }

  /** How many cells (physics keys) it makes in all. */
  get cellCount(): number {
    return this.cells.length;
  }

  /** Tiles whose posts are loaded (or loading), and how many have any. */
  get tileCounts(): { loaded: number; total: number } {
    return { loaded: this.residency.count, total: this.residency.size };
  }

  /** Whether a tile's posts are loaded (or loading). */
  tileLoaded(key: number): boolean {
    return this.residency.has(key);
  }

  /** Starts over if the zone was closed and opened since (its posts all went with it). */
  private sync(physics: ZonePostHost): boolean {
    const epoch = physics.zoneEpoch('miami');
    if (epoch !== this.epoch) {
      this.epoch = epoch;
      this.residency.clear();
      this.waiting.length = 0;
    }
    return epoch !== 0;
  }

  /** Whether every post of the loaded tiles is in. */
  done(physics: ZonePostHost): boolean {
    this.sync(physics);
    return this.waiting.length === 0;
  }

  /** Cells of loaded tiles still to add. */
  pending(physics: ZonePostHost): number {
    this.sync(physics);
    return this.waiting.length;
  }

  /**
   * Takes the tiles within `reach` m of a point (nearest first), then adds their missing cells, nearest to `points`
   * first, until `budget` posts are spent (a cell that would overrun it waits for the next call, unless it's the call's
   * first), and every missing cell within `now` m of a point, up to `cap` posts in all. Returns the posts added.
   */
  build(physics: ZonePostHost, points: Iterable<{ x: number; z: number }>, budget: number, now = 0, reach = Infinity, cap = Infinity): number {
    if (!this.sync(physics) || !physics.zoneOpen('miami')) return 0;
    const at = [...points];
    for (const tile of this.residency.want(at, Math.max(reach, now))) {
      this.residency.add(tile);
      for (const c of this.tiles.get(tile)!) this.waiting.push(c);
    }
    const waiting = this.waiting;
    const n = waiting.length;
    if (!n) return 0;
    const d = this.scratch.length >= n ? this.scratch : (this.scratch = new Float64Array(n));
    for (let i = 0; i < n; i++) {
      let best = Infinity;
      for (let k = 0; k < at.length; k++) best = Math.min(best, boxDistance2(waiting[i]!.box, at[k]!.x, at[k]!.z));
      d[i] = at.length ? best : 0;
    }
    const now2 = now * now;
    let spent = 0;
    let taken = 0;
    for (;;) {
      let k = -1;
      for (let i = 0; i < n; i++) if (d[i]! < Infinity && (k < 0 || d[i]! < d[k]!)) k = i;
      if (k < 0) break;
      const cell = waiting[k]!;
      const size = cell.lamps.length;
      if (d[k]! >= now2 ? spent + size > budget && (spent > 0 || budget <= 0) : spent >= cap) break;
      d[k] = Infinity;
      taken++;
      if (physics.addZonePosts('miami', cell.key + this.keyShift, this.postsOf(cell))) spent += size;
    }
    if (taken) {
      let kept = 0;
      for (let i = 0; i < n; i++) if (d[i]! < Infinity) waiting[kept++] = waiting[i]!;
      waiting.length = kept;
    }
    return spent;
  }

  /** A cell's posts, standing on the ground (a list reused by the next call: Rapier copies what it needs). */
  private postsOf(cell: PostCell): ZonePost[] {
    const out = this.posts;
    const r = this.r;
    out.length = cell.lamps.length;
    for (let i = 0; i < cell.lamps.length; i++) {
      const l = cell.lamps[i]!;
      const x = r.x[l]!;
      const z = r.z[l]!;
      const p = (out[i] = this.pool[i] ??= { x: 0, y: 0, z: 0, radius: 0, height: 0 });
      p.x = x;
      p.z = z;
      p.y = miamiGroundY(x, z, this.field);
      p.radius = r.radius(l);
      p.height = r.height(l);
    }
    return out;
  }

  /**
   * Frees the loaded tiles whose box is farther than `reach` m from every point, farthest first, at most `tiles` of
   * them. Returns how many it freed.
   */
  trim(physics: ZonePostHost, points: Iterable<{ x: number; z: number }>, reach: number, tiles = Infinity): number {
    if (!this.sync(physics) || !this.residency.count) return 0;
    let freed = 0;
    for (const tile of this.residency.drop(points, reach)) {
      if (freed >= tiles) break;
      this.residency.remove(tile);
      for (const c of this.tiles.get(tile)!) physics.removeZonePosts('miami', c.key + this.keyShift);
      if (this.waiting.length) {
        let kept = 0;
        for (const c of this.waiting) if (c.tile !== tile) this.waiting[kept++] = c;
        this.waiting.length = kept;
      }
      freed++;
    }
    return freed;
  }
}

/** Miami's lamp posts (#1440): the PostColliders over the lamps' records. */
export class LampColliders extends PostColliders {
  constructor(r: MiamiLampRecords, field: MiamiGroundField | null = MIAMI_GROUND_FIELD) {
    super(lampPostSource(r), field, 0);
  }
}

const TREE_SOURCES = new WeakMap<MiamiTreeRecords, PostSource>();

/** The street trees' solid trunks as a source (#1445: only trees flagged solid, those by a carriageway). */
export function trunkPostSource(r: MiamiTreeRecords): PostSource {
  let s = TREE_SOURCES.get(r);
  if (!s) {
    s = { count: r.count, x: r.x, z: r.z, radius: (i) => (r.solid[i] ? MIAMI_TRUNK_RADIUS : 0), height: (i) => Math.max(2, r.height[i]! * 0.85) };
    TREE_SOURCES.set(r, s);
  }
  return s;
}

/**
 * Miami's solid tree trunks (#1445 acceptance 10): a static upright cylinder (radius MIAMI_TRUNK_RADIUS) for each palm
 * or tree within MIAMI_TREE_SOLID_REACH of a carriageway, a 64 m cell's under one physics key (the cell's key plus a
 * half, so they never meet the lamps' group of that cell), built on the Miami zone's wake and freed with it. Park and
 * yard trees are walk-through (docs/miami/approximations.md).
 */
export class TreeColliders extends PostColliders {
  constructor(r: MiamiTreeRecords, field: MiamiGroundField | null = MIAMI_GROUND_FIELD) {
    super(trunkPostSource(r), field, 0.5);
  }
}
