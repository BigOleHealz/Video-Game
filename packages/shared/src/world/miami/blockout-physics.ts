import { blockoutTiles, MASSING_FOOT, MIAMI_TILE, prismCap, prismRings, tileOf, type MiamiBlockout } from './blockout';

/**
 * Real Miami's buildings as colliders (docs/MIAMI-ISLAND.md, MI3: every building solid): one static triangle mesh per
 * MIAMI_TILE tile holding its buildings' walls, roofs and (for a part that starts above the ground) undersides, relative
 * to the tile's centre. The room's Miami zone adds every tile when it wakes (Physics.addZoneMesh) and freeZone frees
 * them; the client's prediction world adds them a few a frame, nearest first, once its lazy data is in.
 */

export interface ZoneMesh {
  /** Tile key (blockout.ts tileKey). */
  key: number;
  /** Where the vertices are measured from (the tile's centre, at y 0). */
  x: number;
  z: number;
  vertices: Float32Array;
  indices: Uint32Array;
}

/** The collider mesh of one tile's buildings (every prism, heroes too: they're drawn by their own views, but solid). */
export function blockoutTileMesh(d: MiamiBlockout, key: number, buildings: readonly number[]): ZoneMesh {
  const { tx, tz } = tileOf(key);
  const [ox, oz] = [(tx + 0.5) * MIAMI_TILE, (tz + 0.5) * MIAMI_TILE];
  const pos: number[] = [];
  const idx: number[] = [];
  for (const b of buildings) {
    for (let p = d.buildingPrism[b]!; p < d.buildingPrism[b + 1]!; p++) {
      const bottom = d.prismBottom[p]! > 0 ? d.prismBottom[p]! : MASSING_FOOT;
      const top = d.prismTop[p]!;
      const rings = prismRings(d, p);
      // Walls: each ring's vertices at the bottom and the top, two triangles an edge.
      for (const ring of rings) {
        const n = ring.length;
        const v0 = pos.length / 3;
        for (const [x, z] of ring) pos.push(x - ox, bottom, z - oz, x - ox, top, z - oz);
        for (let i = 0; i < n; i++) {
          const j = (i + 1) % n;
          const [a, b2, c, e] = [v0 + i * 2, v0 + i * 2 + 1, v0 + j * 2, v0 + j * 2 + 1];
          idx.push(a, c, b2, b2, c, e);
        }
      }
      // The roof (and an underside where the prism floats above the ground: a bridge between towers, an overhang).
      const cap = prismCap(rings);
      const levels = d.prismBottom[p]! > 0 ? [top, bottom] : [top];
      for (const y of levels) {
        const v0 = pos.length / 3;
        for (const [x, z] of cap.ring) pos.push(x - ox, y, z - oz);
        for (let t = 0; t < cap.tris.length; t++) idx.push(v0 + cap.tris[t]!);
      }
    }
  }
  return { key, x: ox, z: oz, vertices: Float32Array.from(pos), indices: Uint32Array.from(idx) };
}

/** Every tile's collider mesh (the server's zone builds them all when it wakes). */
export function blockoutMeshes(d: MiamiBlockout): ZoneMesh[] {
  return [...blockoutTiles(d)].map(([key, buildings]) => blockoutTileMesh(d, key, buildings));
}

/** What adds a zone's meshes: the physics world (Physics.addZoneMesh and its counts). */
export interface ZoneMeshHost {
  zoneBuilt(zone: 'miami'): number;
  addZoneMesh(zone: 'miami', mesh: ZoneMesh): boolean;
  hasZoneMesh(zone: 'miami', key: number): boolean;
  zoneMeshCount(zone: 'miami'): number;
}

/**
 * Adds Miami's building tiles to a built zone a few at a time, nearest to the given points first: all of them at once
 * cost about 170 ms (making the meshes and Rapier's trees), a stall no tick or frame can take. Tiles within `now`
 * metres of a point are added at once whatever the count (a fast aircraft, a place link's start). Holds no colliders:
 * the physics world does, and its freeZone frees them; after that this starts over. Owned by the room's zone (server)
 * or the world session (client prediction).
 */
export class BlockoutColliders {
  private readonly tiles: Map<number, number[]>;
  private readonly centres: { key: number; x: number; z: number }[];

  constructor(private readonly d: MiamiBlockout) {
    this.tiles = blockoutTiles(d);
    this.centres = [...this.tiles.keys()].map((key) => {
      const { tx, tz } = tileOf(key);
      return { key, x: (tx + 0.5) * MIAMI_TILE, z: (tz + 0.5) * MIAMI_TILE };
    });
  }

  /** How many tiles there are. */
  get tileCount(): number {
    return this.tiles.size;
  }

  /** Whether every tile is in. */
  done(physics: ZoneMeshHost): boolean {
    return physics.zoneMeshCount('miami') >= this.tiles.size;
  }

  /** Adds up to `count` missing tiles, nearest to `points` first, and every missing tile within `now` m of one. Returns how many. */
  build(physics: ZoneMeshHost, points: Iterable<{ x: number; z: number }>, count: number, now = 0): number {
    if (!physics.zoneBuilt('miami') || this.done(physics)) return 0;
    const at = [...points];
    // A tile's distance: from the point to the tile's square (0 inside it).
    const h = MIAMI_TILE / 2;
    const dist = (c: { x: number; z: number }) => at.reduce((m, p) => Math.min(m, Math.hypot(Math.max(0, Math.abs(p.x - c.x) - h), Math.max(0, Math.abs(p.z - c.z) - h))), Infinity);
    const missing = this.centres.filter((c) => !physics.hasZoneMesh('miami', c.key)).map((c) => ({ key: c.key, d: dist(c) }));
    missing.sort((a, b) => a.d - b.d || a.key - b.key);
    let made = 0;
    for (const m of missing) {
      if (made >= count && m.d > now) break;
      if (physics.addZoneMesh('miami', blockoutTileMesh(this.d, m.key, this.tiles.get(m.key)!))) made++;
    }
    return made;
  }
}
