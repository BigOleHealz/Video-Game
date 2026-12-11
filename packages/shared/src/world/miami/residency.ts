/**
 * Which of Miami's 256 m tiles (grid.ts) are loaded round a set of points (docs/miami/ARCHITECTURE.md, F4 #1572): the
 * server's zone (ground, seawalls and buildings round every player and vehicle), the client's prediction world (round
 * its player) and the client's view (round the camera) each keep one. A tile is wanted once any point is within the
 * build reach of its box, and dropped once every point is past the free reach (the build reach plus some slack, so a
 * player on a tile's edge doesn't load and free it over and over). It holds no colliders or meshes: its owner makes
 * and frees them, and tells it (add, remove). Distances are to a tile's box: the union of what it holds (a building
 * owned by the tile can overhang its square). Pure bookkeeping, no clock: what's wanted follows from the points alone.
 */

/**
 * How far past its reach a tile is kept (m): about a tile's width, so someone walking along a tile's edge doesn't load
 * and free it over and over.
 */
export const MIAMI_TILE_SLACK = 256;
/**
 * The server zone's reach (m): the tiles round every player and vehicle in Miami (miami-zone.ts). A fast car's six
 * seconds ahead: the fill keeps ahead of it at its budgets (perf/miami-zone.ts).
 */
export const MIAMI_SERVER_REACH = 600;
/**
 * The client prediction world's reach (m) round its own player (main.ts): only the player and their vehicle are
 * predicted, so the near tiles are all it needs; a car's two seconds, a frame's budget a tile.
 */
export const MIAMI_PREDICT_REACH = 200;
/** The view's reach past the camera's far plane (m): tiles are built this far ahead of coming into sight (miami-view.ts). */
export const MIAMI_VIEW_MARGIN = 300;

/** A tile's reach box (m, world): the union of what it holds. */
export interface TileBox {
  west: number;
  east: number;
  north: number;
  south: number;
}

/** The squared distance (m²) from a point to a box (0 inside it). */
export function boxDistance2(b: TileBox, x: number, z: number): number {
  const dx = Math.max(b.west - x, 0, x - b.east);
  const dz = Math.max(b.north - z, 0, z - b.south);
  return dx * dx + dz * dz;
}

export class TileResidency {
  /** The tiles' keys (grid.ts tileKey), in the order given. */
  readonly keys: readonly number[];
  /** Each tile's box: west, east, north, south, four numbers a tile. */
  private readonly boxes: Float64Array;
  private readonly index = new Map<number, number>();
  /** 1 where a tile is resident. */
  private readonly resident: Uint8Array;
  private residentCount = 0;
  /** Distances and the lists handed back, kept between calls (the server asks every tick). */
  private readonly d2: Float64Array;
  private readonly wanted: number[] = [];
  private readonly dropped: number[] = [];

  constructor(boxes: ReadonlyMap<number, TileBox>) {
    this.keys = [...boxes.keys()];
    this.boxes = new Float64Array(this.keys.length * 4);
    this.keys.forEach((k, i) => {
      const b = boxes.get(k)!;
      this.boxes.set([b.west, b.east, b.north, b.south], i * 4);
      this.index.set(k, i);
    });
    this.resident = new Uint8Array(this.keys.length);
    this.d2 = new Float64Array(this.keys.length);
  }

  /** Tiles it knows. */
  get size(): number {
    return this.keys.length;
  }

  /** Tiles resident now. */
  get count(): number {
    return this.residentCount;
  }

  /** A tile's box (tests and the owner's own nearest-first picks). */
  box(key: number): TileBox | undefined {
    const i = this.index.get(key);
    if (i === undefined) return undefined;
    const b = this.boxes;
    return { west: b[i * 4]!, east: b[i * 4 + 1]!, north: b[i * 4 + 2]!, south: b[i * 4 + 3]! };
  }

  has(key: number): boolean {
    const i = this.index.get(key);
    return i !== undefined && this.resident[i] === 1;
  }

  /** Marks a tile resident (its owner has started making it). False if it was, or isn't a tile. */
  add(key: number): boolean {
    const i = this.index.get(key);
    if (i === undefined || this.resident[i]) return false;
    this.resident[i] = 1;
    this.residentCount++;
    return true;
  }

  /** Marks a tile freed. False if it wasn't resident. */
  remove(key: number): boolean {
    const i = this.index.get(key);
    if (i === undefined || !this.resident[i]) return false;
    this.resident[i] = 0;
    this.residentCount--;
    return true;
  }

  /** Every tile freed (its owner dropped everything at once: the zone's sleep). */
  clear(): void {
    this.resident.fill(0);
    this.residentCount = 0;
  }

  /**
   * Each tile's distance past the reach of the point that comes nearest to having it (negative within reach; Infinity
   * with no points): a point's own reach (`reach`, or `free` for drop) if it gives one, else the call's.
   */
  private measure(points: Iterable<ResidencyPoint>, reach: number, which: 'reach' | 'free'): void {
    const d = this.d2;
    d.fill(Infinity);
    const b = this.boxes;
    for (const p of points) {
      const r = p[which] ?? reach;
      for (let i = 0; i < d.length; i++) {
        const dx = Math.max(b[i * 4]! - p.x, 0, p.x - b[i * 4 + 1]!);
        const dz = Math.max(b[i * 4 + 2]! - p.z, 0, p.z - b[i * 4 + 3]!);
        const e = Math.sqrt(dx * dx + dz * dz) - r;
        if (e < d[i]!) d[i] = e;
      }
    }
  }

  /**
   * The tiles not resident whose box is within `reach` m of a point (or the point's own reach), nearest first. The
   * array is reused by the next call (want or drop): copy it to keep it.
   */
  want(points: Iterable<ResidencyPoint>, reach: number): readonly number[] {
    const out = this.wanted;
    out.length = 0;
    const d = this.d2;
    if (reach === Infinity) d.fill(-Infinity);
    else this.measure(points, reach, 'reach');
    for (let i = 0; i < d.length; i++) if (!this.resident[i] && d[i]! <= 0) out.push(i);
    out.sort((a, b) => d[a]! - d[b]! || a - b);
    for (let k = 0; k < out.length; k++) out[k] = this.keys[out[k]!]!;
    return out;
  }

  /**
   * The resident tiles whose box is farther than `reach` m (or a point's own `free`) from every point (all of them
   * with no points), farthest first. Reused by the next call, as want's.
   */
  drop(points: Iterable<ResidencyPoint>, reach: number): readonly number[] {
    this.measure(points, reach, 'free');
    const out = this.dropped;
    out.length = 0;
    const d = this.d2;
    for (let i = 0; i < d.length; i++) if (this.resident[i] && d[i]! > 0) out.push(i);
    out.sort((a, b) => d[b]! - d[a]! || a - b);
    for (let k = 0; k < out.length; k++) out[k] = this.keys[out[k]!]!;
    return out;
  }
}

/**
 * A point tiles are kept round: a player, a vehicle, a camera. `reach` and `free` (m) give it reaches of its own in
 * place of the caller's (a parked car needs only the ground under it, not a driver's look-ahead).
 */
export interface ResidencyPoint {
  x: number;
  z: number;
  reach?: number;
  free?: number;
}
