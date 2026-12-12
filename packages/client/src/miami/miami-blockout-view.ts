import * as THREE from 'three/webgpu';
import { blockoutTileBoxes } from '@game/shared/miami-blockout-physics';
import { groundPieces } from '@game/shared/miami-ground';
import { blockoutTiles, boxDistance2, groundFieldTouches, isMiamiHero, MASSING_FOOT, miamiBaseY, MIAMI_GROUND_FIELD, MIAMI_TILE_SLACK, prismCap, prismRings, squareIndex, tileKey, TileResidency, type MiamiBlockout, type MiamiGroundField, type TileBox } from '@game/shared';

/**
 * Real Miami's blockout (docs/MIAMI-ISLAND.md, MI3, "every building as plain solid massing at its height"): the streets
 * as ribbons at their widths (asphalt; footways and paths as paving), the parks' grass and the beaches' sand from the
 * land use, and every building as a plain prism with a flat roof: a stucco, cream or concrete tone by id (cooler greys for
 * towers), its roof darker and its walls darker at the foot, its sky light cut (MASSING_AO) so it doesn't fade into the haze.
 * Built in tiles over several frames, nearest the camera first (update), so crossing into range doesn't freeze a
 * frame: flat things merged per FLAT_TILES square and material, buildings per Miami tile (grid.ts: each building in
 * its shipped owner's tile, as its collider is), one draw each. Only the tiles within a reach of the camera are kept
 * (residency.ts, F4 #1572: the far plane and a margin; past it the far proxy, miami-far.ts, draws them), freed again
 * once the camera is a tile's width further off.
 * A hero building (heroes.ts) gets no massing here: its own view draws it (its collider stays).
 */

/** The flat layers' square (grid.ts squareIndex: tiles a side): streets, grass and sand are few triangles, so bigger squares keep their draws down. */
const FLAT_TILES = 2;
/** Heights over Miami's ground (m, world/miami/ground.ts), lowest first; the materials' polygon offsets do the rest at range. */
const GRASS_Y = 0.02;
const SAND_Y = 0.025;
const PAVING_Y = 0.035;
const ASPHALT_Y = 0.05;
/** A street's mitre at a sharp turn is capped at this many half-widths. */
const MITRE_CAP = 2.5;
/** How long (ms) update may spend building tiles a frame (at least one tile is built). */
const BUILD_BUDGET = 3;

export interface BlockoutMaterials {
  asphalt: THREE.Material;
  paving: THREE.Material;
  grass: THREE.Material;
  /** The shore material (vertex color and `wet`). */
  sand: THREE.Material;
  massing: THREE.Material;
}

/**
 * Wall tones by a hash of the building's id: warm stuccos, creams and concrete greys for the town, and for a tower (its
 * top over TOWER_M) cooler, darker glass-and-concrete greys, so a skyline doesn't read as one pale block in the haze.
 */
const TONES = [0xb3a996, 0xa9a397, 0xbcb3a2, 0x9f9a91, 0xa7a092, 0xb6ae9f, 0x969189, 0xaea18c, 0x9ba0a1, 0xc0b8a8].map((c) => new THREE.Color(c));
const TOWER_TONES = [0x8e979c, 0x99a1a4, 0x878f93, 0xa1a6a6, 0x93999a, 0x8a9094].map((c) => new THREE.Color(c));
const TOWER_M = 60;
/** Roofs a shade darker than their walls (the sun lights them far more), and walls darker at the foot (street shade). */
export const ROOF_SHADE = 0.78;
const FOOT_SHADE = 0.74;
/** Height (m) over which a wall comes up from FOOT_SHADE to its full tone. */
const FOOT_FADE = 14;

/**
 * How much of the sky's light the massing takes (its material's ambient occlusion). Fully open, a flat colour lit by the
 * bright sky went its pale grey from a few hundred metres (grazing sheen and fill), and the blockout read as fog.
 */
export const MASSING_AO = 0.6;

/** A building's wall tone (shared with the far proxy, miami-far.ts, so the two meet at the far plane). */
export function massingTone(id: string, top: number): THREE.Color {
  const tones = top >= TOWER_M ? TOWER_TONES : TONES;
  return tones[hash(id) % tones.length]!;
}

/** A wall's shade at height y: darker at the foot. */
export function wallShade(y: number): number {
  return FOOT_SHADE + (1 - FOOT_SHADE) * Math.min(1, Math.max(0, y) / FOOT_FADE);
}

function hash(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** A tile (buildings) or square (flat layers) the view builds and frees as one. */
interface Unit {
  box: TileBox;
  build(): void;
}

/** Flat squares' keys are tileKey(sx, sz) offset by this, so they never meet a building tile's in one map. */
const FLAT_KEY = 2 ** 33;

/** Grows a mesh's arrays (positions, normals, uvs or colours, indices). */
class Arrays {
  readonly pos: number[] = [];
  readonly nrm: number[] = [];
  readonly uv: number[] = [];
  readonly col: number[] = [];
  readonly wet: number[] = [];
  readonly idx: number[] = [];
  get vertices(): number {
    return this.pos.length / 3;
  }
  geometry(kind: 'uv' | 'color' | 'shore'): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    if (kind !== 'color') g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    if (kind !== 'uv') g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    if (kind === 'shore') g.setAttribute('wet', new THREE.Float32BufferAttribute(this.wet, 1));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}

export class MiamiBlockoutView {
  readonly group = new THREE.Group();
  /** Each built unit's meshes (to free it whole). */
  private readonly built = new Map<number, THREE.Mesh[]>();
  /** The units' builds, by key. */
  private readonly units = new Map<number, Unit>();
  /** Which units are wanted (built or queued) round the camera. */
  private readonly residency: TileResidency;
  /** Units wanted and not built yet. */
  private readonly queue: number[] = [];
  /** Heroes skipped in each built unit (their massing is drawn by their own views). */
  private readonly unitHeroes = new Map<number, number>();
  /** The unit being built now (add() files its meshes under it). */
  private building = 0;
  /** The buildings massed together, by tile (grid.ts tileKey; tests check it against the colliders'). */
  readonly massingTiles: ReadonlyMap<number, readonly number[]>;
  /** What's drawn now (tests and the debug readout). */
  readonly counts = { buildings: 0, heroesSkipped: 0, streets: 0, grass: 0, sand: 0, tiles: 0, triangles: 0 };
  /**
   * Buildings left out of their tile's massing (setCut): cut into chunks and drawn by their own mesh
   * (miami-poly-view.ts, F6 #1574). Kept apart from the tiles' residency: a tile built later is built without them.
   */
  private readonly cut = new Set<number>();
  /** Each building's tile (the key of massingTiles). */
  private readonly tileOf: Float64Array;
  /**
   * Each built tile's massing: its mesh, each building's run in its index ([start, count], recorded as the tile is
   * merged), and a copy of the whole index made at its first cut-out, to put a building's triangles back from.
   */
  private readonly massed = new Map<number, { mesh: THREE.Mesh; runs: Map<number, readonly [number, number]>; whole: ArrayLike<number> | null }>();

  constructor(
    private readonly d: MiamiBlockout,
    private readonly materials: BlockoutMaterials,
    /** Miami's ground heights (ground.ts): what the buildings, streets and parks stand on. */
    private readonly field: MiamiGroundField | null = MIAMI_GROUND_FIELD,
  ) {
    this.group.name = 'miami-blockout';
    const boxes = new Map<number, TileBox>();
    // Buildings, by their tile (the same grouping and boxes as their colliders: blockout-physics.ts).
    this.massingTiles = blockoutTiles(d);
    // (Tile keys run past 32 bits: grid.ts tileKey.)
    this.tileOf = new Float64Array(d.ids.length).fill(-1);
    const tileBoxes = blockoutTileBoxes(d);
    for (const [key, buildings] of this.massingTiles) {
      for (const b of buildings) this.tileOf[b] = key;
      boxes.set(key, tileBoxes.get(key)!);
      this.units.set(key, { box: tileBoxes.get(key)!, build: () => this.massing(buildings) });
    }
    // Streets (each segment to the square of its middle) and land use (each polygon to its first vertex's), by flat
    // square, its box what it holds (a park or a street can run past the square's edge).
    const flat = new Map<number, { segments: [number, number][]; uses: number[]; box: TileBox }>();
    const at = (x: number, z: number) => {
      const key = FLAT_KEY + tileKey(squareIndex(x, FLAT_TILES), squareIndex(z, FLAT_TILES));
      return flat.get(key) ?? flat.set(key, { segments: [], uses: [], box: { west: Infinity, east: -Infinity, north: Infinity, south: -Infinity } }).get(key)!;
    };
    const grow = (b: TileBox, x: number, z: number) => {
      b.west = Math.min(b.west, x);
      b.east = Math.max(b.east, x);
      b.north = Math.min(b.north, z);
      b.south = Math.max(b.south, z);
    };
    for (let s = 0; s < d.streetKind.length; s++) {
      for (let p = d.streetStart[s]!; p + 1 < d.streetStart[s + 1]!; p++) {
        const sq = at((d.streetXz[p * 2]! + d.streetXz[p * 2 + 2]!) / 2, (d.streetXz[p * 2 + 1]! + d.streetXz[p * 2 + 3]!) / 2);
        sq.segments.push([s, p]);
        grow(sq.box, d.streetXz[p * 2]!, d.streetXz[p * 2 + 1]!);
        grow(sq.box, d.streetXz[p * 2 + 2]!, d.streetXz[p * 2 + 3]!);
      }
    }
    for (let u = 0; u < d.useKind.length; u++) {
      const v = d.useRingStart[d.useRing[u]!]!;
      const sq = at(d.useXz[v * 2]!, d.useXz[v * 2 + 1]!);
      sq.uses.push(u);
      for (let k = d.useRingStart[d.useRing[u]!]!; k < d.useRingStart[d.useRing[u]! + 1]!; k++) grow(sq.box, d.useXz[k * 2]!, d.useXz[k * 2 + 1]!);
    }
    this.counts.streets = d.streetKind.length;
    for (const [key, sq] of flat) {
      boxes.set(key, sq.box);
      this.units.set(key, { box: sq.box, build: () => this.flat(sq.segments, sq.uses) });
    }
    this.residency = new TileResidency(boxes);
  }

  /** Units wanted and not built yet. */
  get pending(): number {
    return this.queue.length;
  }

  /** Units (building tiles and flat squares) it has in all. */
  get size(): number {
    return this.units.size;
  }

  /** Units built now. */
  get loaded(): number {
    return this.built.size;
  }

  /** Whether a unit (a building tile's key) is built. */
  has(key: number): boolean {
    return this.built.has(key);
  }

  /**
   * Takes the units within `reach` m of (x, z), frees those past `free` m, and builds the wanted ones nearest first for
   * up to `budget` ms (at least one).
   */
  update(x: number, z: number, budget = BUILD_BUDGET, reach = Infinity, free = reach + MIAMI_TILE_SLACK): void {
    const at = [{ x, z }];
    for (const key of this.residency.drop(at, free)) this.free(key);
    const wanted = this.residency.want(at, reach);
    if (wanted.length) {
      for (const key of wanted) {
        this.residency.add(key);
        this.queue.push(key);
      }
    }
    if (!this.queue.length) return;
    // Nearest first (the camera moves: sorted again each frame there's work, a few hundred at most).
    this.queue.sort((a, b) => boxDistance2(this.units.get(b)!.box, x, z) - boxDistance2(this.units.get(a)!.box, x, z));
    const start = performance.now();
    do this.buildUnit(this.queue.pop()!);
    while (this.queue.length && performance.now() - start < budget);
  }

  /** Builds every unit now (tests, and the draw gate's whole-Miami view). */
  buildAll(): void {
    for (const key of this.residency.want([], Infinity)) {
      this.residency.add(key);
      this.queue.push(key);
    }
    while (this.queue.length) this.buildUnit(this.queue.pop()!);
  }

  private buildUnit(key: number): void {
    this.building = key;
    this.built.set(key, []);
    this.units.get(key)!.build();
  }

  /** Frees a unit: its meshes and their geometry, and its counts. */
  private free(key: number): void {
    this.residency.remove(key);
    const q = this.queue.indexOf(key);
    if (q >= 0) this.queue.splice(q, 1);
    const meshes = this.built.get(key);
    if (!meshes) return;
    for (const m of meshes) {
      m.removeFromParent();
      this.counts.tiles--;
      this.counts.triangles -= m.geometry.index!.count / 3;
      this.counts.buildings -= (m.userData.buildings as number | undefined) ?? 0;
      m.geometry.dispose();
    }
    this.counts.heroesSkipped -= this.unitHeroes.get(key) ?? 0;
    this.unitHeroes.delete(key);
    this.built.delete(key);
    this.massed.delete(key);
  }

  /**
   * Leaves building `b` (its blockout index) out of its tile's massing, or puts it back: a building cut into chunks is
   * drawn by its own mesh until its rebuild. The tile's geometry is not rebuilt: the building's triangles in the
   * tile's index become empty ones (three equal indices, which draw nothing) and come back from a copy, in the frame
   * of the call. A tile that isn't built is built without the buildings left out.
   */
  setCut(b: number, cut: boolean): void {
    if (cut === this.cut.has(b)) return;
    if (cut) this.cut.add(b);
    else this.cut.delete(b);
    const tile = this.massed.get(this.tileOf[b] ?? -1);
    const run = tile?.runs.get(b);
    if (!tile || !run) return;
    const index = tile.mesh.geometry.index!;
    const live = index.array as Uint16Array | Uint32Array;
    tile.whole ??= live.slice();
    if (cut) live.fill(0, run[0], run[0] + run[1]);
    else for (let i = run[0]; i < run[0] + run[1]; i++) live[i] = tile.whole[i]!;
    index.needsUpdate = true;
  }

  /** Building `b`'s run in its tile's index ([start, count]) while its tile is built (tests). */
  massingRun(b: number): readonly [number, number] | undefined {
    return this.massed.get(this.tileOf[b] ?? -1)?.runs.get(b);
  }

  /** Whether building `b` is left out of the massing (setCut). */
  isCut(b: number): boolean {
    return this.cut.has(b);
  }

  /** How many buildings are left out of the massing (tests and the debug readout). */
  get cutCount(): number {
    return this.cut.size;
  }

  /** Building `b`'s triangles drawn in its tile's massing now (tests): 0 when it is left out or its tile isn't built. */
  massingTriangles(b: number): number {
    const tile = this.massed.get(this.tileOf[b] ?? -1);
    const run = tile?.runs.get(b);
    if (!tile || !run) return 0;
    const live = tile.mesh.geometry.index!.array;
    let n = 0;
    for (let i = run[0]; i < run[0] + run[1]; i += 3) if (live[i] !== live[i + 1] || live[i + 1] !== live[i + 2]) n++;
    return n;
  }

  private add(g: THREE.BufferGeometry, material: THREE.Material, name: string, shadows: boolean): THREE.Mesh | null {
    if (!g.index?.count) {
      g.dispose();
      return null;
    }
    const mesh = new THREE.Mesh(g, material);
    mesh.name = name;
    mesh.receiveShadow = true;
    mesh.castShadow = shadows;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    this.group.add(mesh);
    this.built.get(this.building)!.push(mesh);
    this.counts.tiles++;
    this.counts.triangles += g.index.count / 3;
    return mesh;
  }

  /** One tile's buildings: walls (flat-shaded, four vertices an edge), roofs, and the underside of a raised part. */
  private massing(buildings: readonly number[]): void {
    const d = this.d;
    const a = new Arrays();
    const colour = new THREE.Color();
    let [massed, heroes] = [0, 0];
    const runs = new Map<number, readonly [number, number]>();
    for (const b of buildings) {
      const id = d.ids[b]!;
      if (isMiamiHero(id)) {
        heroes++;
        continue;
      }
      massed++;
      const first = a.idx.length;
      let tallest = 0;
      for (let p = d.buildingPrism[b]!; p < d.buildingPrism[b + 1]!; p++) tallest = Math.max(tallest, d.prismTop[p]!);
      const tone = massingTone(id, tallest);
      // Its base on Miami's ground (ground.ts miamiBaseY): the prisms' heights are over it, as its collider's are.
      const base = miamiBaseY(d, b, this.field);
      for (let p = d.buildingPrism[b]!; p < d.buildingPrism[b + 1]!; p++) {
        const raised = d.prismBottom[p]! > 0;
        const above = raised ? d.prismBottom[p]! : MASSING_FOOT;
        const bottom = base + above;
        const top = base + d.prismTop[p]!;
        const rings = prismRings(d, p);
        // Each ring's walls, facing out (the outline counter-clockwise, holes clockwise, as prismCap winds them).
        const cap = prismCap(rings);
        const foot = colour.copy(tone).multiplyScalar(wallShade(above)).toArray();
        const head = colour.copy(tone).multiplyScalar(wallShade(d.prismTop[p]!)).toArray();
        rings.forEach((ring, k) => {
          let area = 0;
          for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) area += ring[j]![0] * ring[i]![1] - ring[i]![0] * ring[j]![1];
          // Outward: right of the walk for a ring wound counter-clockwise (x right, z up); holes the other way.
          const sign = (area > 0) === (k === 0) ? 1 : -1;
          for (let i = 0; i < ring.length; i++) {
            const [x0, z0] = ring[i]!;
            const [x1, z1] = ring[(i + 1) % ring.length]!;
            const len = Math.hypot(x1 - x0, z1 - z0);
            if (len < 1e-3) continue;
            const [nx, nz] = [(sign * (z1 - z0)) / len, (sign * -(x1 - x0)) / len];
            const v0 = a.vertices;
            a.pos.push(x0, bottom, z0, x1, bottom, z1, x1, top, z1, x0, top, z0);
            for (let q = 0; q < 4; q++) a.nrm.push(nx, 0, nz);
            a.col.push(...foot, ...foot, ...head, ...head);
            // Front face towards the normal: (v0, v2, v1) faces (dz, 0, -dx).
            if (sign > 0) a.idx.push(v0, v0 + 2, v0 + 1, v0, v0 + 3, v0 + 2);
            else a.idx.push(v0, v0 + 1, v0 + 2, v0, v0 + 2, v0 + 3);
          }
        });
        colour.copy(tone).multiplyScalar(ROOF_SHADE);
        for (const [y, up] of raised ? ([[top, 1], [bottom, -1]] as const) : ([[top, 1]] as const)) {
          const v0 = a.vertices;
          for (const [x, z] of cap.ring) {
            a.pos.push(x, y, z);
            a.nrm.push(0, up, 0);
            a.col.push(colour.r, colour.g, colour.b);
          }
          for (let t = 0; t < cap.tris.length; t += 3) {
            if (up > 0) a.idx.push(v0 + cap.tris[t]!, v0 + cap.tris[t + 1]!, v0 + cap.tris[t + 2]!);
            else a.idx.push(v0 + cap.tris[t]!, v0 + cap.tris[t + 2]!, v0 + cap.tris[t + 1]!);
          }
        }
      }
      runs.set(b, [first, a.idx.length - first]);
    }
    // (The tile's counts are kept by unit, so freeing it takes them off: free.)
    const mesh = this.add(a.geometry('color'), this.materials.massing, 'miami-massing', true);
    this.counts.heroesSkipped += heroes;
    if (heroes) this.unitHeroes.set(this.building, heroes);
    if (mesh) {
      this.counts.buildings += massed;
      mesh.userData.buildings = massed;
      mesh.userData.tile = this.building;
      const tile = { mesh, runs, whole: null as ArrayLike<number> | null };
      this.massed.set(this.building, tile);
      // The buildings cut into chunks while this tile was out (or before it was first built) stay out of it.
      const index = mesh.geometry.index!.array as Uint16Array | Uint32Array;
      for (const b of buildings) {
        const run = this.cut.has(b) ? runs.get(b) : undefined;
        if (!run) continue;
        tile.whole ??= index.slice();
        index.fill(0, run[0], run[0] + run[1]);
      }
    }
  }

  /** One flat tile: its street segments (asphalt, paving) and its land use (grass, sand). */
  private flat(segments: readonly [number, number][], uses: readonly number[]): void {
    const d = this.d;
    const roads = new Arrays();
    const paths = new Arrays();
    for (const [s, p] of segments) {
      const w = d.streetWidth[s]! / 2;
      const first = d.streetStart[s]!;
      const last = d.streetStart[s + 1]! - 1;
      const out = d.streetKind[s] === 0 ? roads : paths;
      const y = d.streetKind[s] === 0 ? ASPHALT_Y : PAVING_Y;
      const [l0x, l0z] = offset(d.streetXz, p, first, last, w);
      const [l1x, l1z] = offset(d.streetXz, p + 1, first, last, w);
      const [ax, az, bx, bz] = [d.streetXz[p * 2]!, d.streetXz[p * 2 + 1]!, d.streetXz[p * 2 + 2]!, d.streetXz[p * 2 + 3]!];
      const quad: [number, number][] = [[ax + l0x, az + l0z], [ax - l0x, az - l0z], [bx - l1x, bz - l1z], [bx + l1x, bz + l1z]];
      if (this.onField(quad)) {
        // Over height data: its two triangles laid on the ground, cut along the samples.
        const [q0, q1, q2, q3] = quad as [[number, number], [number, number], [number, number], [number, number]];
        this.onGround(out, [q0, q1, q2], y, false);
        this.onGround(out, [q0, q2, q3], y, false);
        continue;
      }
      const v0 = out.vertices;
      out.pos.push(ax + l0x, y, az + l0z, ax - l0x, y, az - l0z, bx - l1x, y, bz - l1z, bx + l1x, y, bz + l1z);
      out.uv.push(ax + l0x, -(az + l0z), ax - l0x, -(az - l0z), bx - l1x, -(bz - l1z), bx + l1x, -(bz + l1z));
      for (let q = 0; q < 4; q++) out.nrm.push(0, 1, 0);
      upFacing(out, v0);
    }
    const grass = new Arrays();
    const sand = new Arrays();
    for (const u of uses) {
      const isSand = d.useKind[u] === 1;
      const out = isSand ? sand : grass;
      const y = isSand ? SAND_Y : GRASS_Y;
      const rings: THREE.Vector2[][] = [];
      for (let k = d.useRing[u]!; k < d.useRing[u + 1]!; k++) {
        const ring: THREE.Vector2[] = [];
        for (let v = d.useRingStart[k]!; v < d.useRingStart[k + 1]!; v++) ring.push(new THREE.Vector2(d.useXz[v * 2]!, d.useXz[v * 2 + 1]!));
        rings.push(ring);
      }
      const tris = THREE.ShapeUtils.triangulateShape(rings[0]!, rings.slice(1));
      const flat = rings.flat();
      if (this.onField(flat.map((v) => [v.x, v.y]))) {
        // Over height data: each triangle laid on the ground, cut along the samples.
        for (const t of tris) this.onGround(out, [t[0]!, t[1]!, t[2]!].map((i) => [flat[i]!.x, flat[i]!.y] as [number, number]), y, isSand);
        this.counts[isSand ? 'sand' : 'grass']++;
        continue;
      }
      const v0 = out.vertices;
      for (const v of rings.flat()) {
        out.pos.push(v.x, y, v.y);
        out.nrm.push(0, 1, 0);
        out.uv.push(v.x, -v.y);
        if (isSand) {
          out.col.push(1.0 * 0.98, 0.88 * 0.98, 0.7 * 0.98);
          out.wet.push(0);
        }
      }
      for (const t of tris) {
        const [pi, pj, pk] = [v0 + t[0]!, v0 + t[1]!, v0 + t[2]!];
        // Up-facing: (pj - pi) x (pk - pi) has +y when the turn is clockwise with x right and z up.
        const [xi, zi, xj, zj, xk, zk] = [out.pos[pi * 3]!, out.pos[pi * 3 + 2]!, out.pos[pj * 3]!, out.pos[pj * 3 + 2]!, out.pos[pk * 3]!, out.pos[pk * 3 + 2]!];
        const cy = (zj - zi) * (xk - xi) - (xj - xi) * (zk - zi);
        if (cy >= 0) out.idx.push(pi, pj, pk);
        else out.idx.push(pi, pk, pj);
      }
      this.counts[isSand ? 'sand' : 'grass']++;
    }
    this.add(roads.geometry('uv'), this.materials.asphalt, 'miami-streets', false);
    this.add(paths.geometry('uv'), this.materials.paving, 'miami-paths', false);
    this.add(grass.geometry('uv'), this.materials.grass, 'miami-grass', false);
    this.add(sand.geometry('shore'), this.materials.sand, 'miami-sand', false);
  }

  /** Whether any of the field's height data lies under these points' box. */
  private onField(pts: readonly (readonly [number, number])[]): boolean {
    if (!this.field) return false;
    let [w, e, n, s] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const [x, z] of pts) [w, e, n, s] = [Math.min(w, x), Math.max(e, x), Math.min(n, z), Math.max(s, z)];
    return groundFieldTouches(this.field, w, e, n, s);
  }

  /** A flat triangle laid on Miami's ground `lift` m up, cut along its height samples, facing up (sand: shore attributes). */
  private onGround(out: Arrays, tri: readonly (readonly [number, number])[], lift: number, sand: boolean): void {
    groundPieces(this.field, tri, (pts, ys) => {
      const v0 = out.vertices;
      pts.forEach(([x, z], k) => {
        out.pos.push(x, ys[k]! + lift, z);
        out.nrm.push(0, 1, 0);
        out.uv.push(x, -z);
        if (sand) {
          out.col.push(1.0 * 0.98, 0.88 * 0.98, 0.7 * 0.98);
          out.wet.push(0);
        }
      });
      // Up-facing: (b - a) x (c - a) has +y when the turn is clockwise with x right and z up.
      const [a, b, c] = [pts[0]!, pts[1]!, pts[2]!];
      const up = (b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]) >= 0;
      for (let k = 1; k + 1 < pts.length; k++) out.idx.push(v0, up ? v0 + k : v0 + k + 1, up ? v0 + k + 1 : v0 + k);
    });
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const meshes of this.built.values()) for (const m of meshes) m.geometry.dispose();
    this.built.clear();
    this.massed.clear();
    this.cut.clear();
    this.unitHeroes.clear();
    this.queue.length = 0;
    this.residency.clear();
  }
}

/** The left offset (x, z) of a street's point p (of points first..last): its segments' normal, mitred where it bends. */
function offset(xz: Float64Array, p: number, first: number, last: number, w: number): [number, number] {
  const dir = (a: number, b: number): [number, number] => {
    const [dx, dz] = [xz[b * 2]! - xz[a * 2]!, xz[b * 2 + 1]! - xz[a * 2 + 1]!];
    const len = Math.hypot(dx, dz) || 1;
    return [dx / len, dz / len];
  };
  const before = p > first ? dir(p - 1, p) : null;
  const after = p < last ? dir(p, p + 1) : null;
  const [ux, uz] = before && after ? [before[0] + after[0], before[1] + after[1]] : (before ?? after)!;
  const len = Math.hypot(ux, uz);
  if (len < 1e-6) {
    const [bx, bz] = before!;
    return [-bz * w, bx * w];
  }
  // The left of the walk (x right, z down the map: (-dz, dx)), stretched to keep the width through the bend.
  const [nx, nz] = [-uz / len, ux / len];
  const ref = (before ?? after)!;
  const cos = Math.abs(nx * -ref[1] + nz * ref[0]);
  const k = Math.min(MITRE_CAP, 1 / Math.max(cos, 1e-3));
  return [nx * w * k, nz * w * k];
}

/** Winds the quad just added (four vertices from v0) to face up. */
function upFacing(a: Arrays, v0: number): void {
  const P = a.pos;
  const [x0, z0, x1, z1, x2, z2] = [P[v0 * 3]!, P[v0 * 3 + 2]!, P[v0 * 3 + 3]!, P[v0 * 3 + 5]!, P[v0 * 3 + 6]!, P[v0 * 3 + 8]!];
  const cy = (z1 - z0) * (x2 - x0) - (x1 - x0) * (z2 - z0);
  if (cy >= 0) a.idx.push(v0, v0 + 1, v0 + 2, v0, v0 + 2, v0 + 3);
  else a.idx.push(v0, v0 + 2, v0 + 1, v0, v0 + 3, v0 + 2);
}
