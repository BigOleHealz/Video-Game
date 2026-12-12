import * as THREE from 'three/webgpu';
import { blockDrop, type SkinTopple } from './kit/kit-view';
import { TICK_HZ, toppleAngle, toppleBlockOf, toppleHinge, toppleLandTicks, toppleMoveOf, type ToppleBlock, buildingTint, chunkLumps, createRng, ownDrawn, polyOfChunk, LUMP_GRAVITY, LUMP_SPLIT, WATER_LEVEL, rubbleBox, rubbleHull, RUBBLE_HEIGHT, type Chunk, type DestructibleBuilding, type Destruction, type RubbleBox } from '@game/shared';

/** The server's, so a lump is where the server has it when it lands on someone. */
const GRAVITY = LUMP_GRAVITY;
/** Debris that has moved less than this for SETTLE seconds stops simulating. */
const REST_SPEED = 0.25;
const SETTLE = 0.6;
/** How fast a piece on the ground tips over onto a broad face (per second). */
const TIP_RATE = 6;
/** The broken concrete and brick inside a wall (sRGB), which a share of each wall's lumps show instead of its paint. */
const CORE = 0xb3aa9b;
/** That share. */
const CORE_SHARE = 0.55;
/** A wall's painted lumps are its paint dulled toward the core by this much: dust and the broken edges (pale paint read as ice). */
const PAINT_DULL = 0.35;
/** A Miami polygon building's painted lumps and heap faces are duller still: its massing's pale cool tone, lit by the sky alone in a hole's shade, read as ice. */
const POLY_PAINT_DULL = 0.6;

function linear(hex: number): THREE.Color {
  return new THREE.Color().setHex(hex, THREE.SRGBColorSpace);
}

/**
 * A lump of broken masonry, 1 m across: a box with its corners knocked off and its faces dented at random, faceted
 * (flat normals) so the breaks catch the light. One shape for every piece; their sizes, turns and the stucco's UVs make
 * each look its own.
 */
export function brokenBlock(seed = 4127): THREE.BufferGeometry {
  const rng = createRng(seed);
  const box = new THREE.BoxGeometry(1, 1, 1, 3, 3, 3);
  const pos = box.getAttribute('position') as THREE.BufferAttribute;
  // Shared corners and edges move together (the box's faces have their own copies), so the lump stays closed.
  const moved = new Map<string, [number, number, number]>();
  for (let i = 0; i < pos.count; i++) {
    const p = [pos.getX(i), pos.getY(i), pos.getZ(i)];
    const key = p.map((v) => v.toFixed(3)).join(',');
    let to = moved.get(key);
    if (!to) {
      const outer = p.filter((v) => Math.abs(v) > 0.49).length;
      // Corners knocked well in, edges chipped, face middles dented or bulged a little.
      const pull = outer === 3 ? 0.18 + rng.next() * 0.2 : outer === 2 ? 0.04 + rng.next() * 0.16 : -0.06 + rng.next() * 0.16;
      const len = Math.hypot(p[0]!, p[1]!, p[2]!) || 1;
      to = p.map((v) => v - (v / len) * pull * Math.sqrt(outer) * 0.5 + (rng.next() - 0.5) * 0.09) as [number, number, number];
      moved.set(key, to);
    }
    pos.setXYZ(i, to[0], to[1], to[2]);
  }
  const g = box.toNonIndexed();
  box.dispose();
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

interface Piece {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  quat: THREE.Quaternion;
  spin: THREE.Vector3;
  half: THREE.Vector3;
  still: number;
  asleep: boolean;
  born: number;
  /** The building it broke off (its rebuild clears it away). */
  building: string;
  /** Broke off one of Miami's polygon buildings (cleared away when they are taken out: forgetPoly). */
  poly?: true;
  /** Linear: its building's paint, or the concrete inside. */
  color: THREE.Color;
}

/** Kit geometry drawn over the chunks (kit/kit-view.ts ChunkSkin, one per streaming cell). */
export interface Skin {
  refresh(): void;
  /** Draws building `index`'s chunks `ids`, which fell together, as one falling block (ChunkSkin.fall); false if it can't. */
  fall?(index: number, ids: ReadonlySet<number>, seed: number, topple?: SkinTopple): boolean;
  /** Moves a falling block on. */
  step?(dt: number): void;
}

/** This many chunks of one building falling together (a storey failing) drop as one block, not a burst of debris. */
const BLOCK_MIN = 60;
/** A falling block's pieces below this height (m) shatter at once; the rest break up at its foot as it sinks. */
const BLOCK_SPILL = 4;

export interface Mover {
  x: number;
  z: number;
  vx: number;
  vz: number;
}

/** Whether a standing chunk gets a plain box without the kit: the shell (walls and roofs) only, the outside a player sees. */
export function plainBox(c: Pick<Chunk, 'kind'>): boolean {
  return c.kind === 'wall' || c.kind === 'roof';
}

/**
 * Draws destructible buildings chunk by chunk, and turns each chunk that falls into a few
 * pieces of client-only debris. Debris is seeded by chunk id, so every client sees the same
 * tumble, but it is never synced and nothing in the simulation collides with it.
 */
export class DestructionView {
  readonly group = new THREE.Group();
  private intact: THREE.InstancedMesh;
  private debris: THREE.InstancedMesh;
  private geometry = new THREE.BoxGeometry(1, 1, 1);
  private chunkGeometry = brokenBlock();
  private material = new THREE.MeshStandardNodeMaterial({ color: 0xb9b2a6, roughness: 0.85 });
  /** Debris is white, coloured per lump (instanceColor): its building's paint, or the concrete inside. */
  private debrisMaterial = new THREE.MeshStandardNodeMaterial({ color: 0xffffff, roughness: 0.85 });
  /** Each building's paint, linear. */
  private tints = new Map<string, THREE.Color>();
  private core = linear(CORE);
  /** The broken concrete inside a Miami polygon building's walls (its heaps' HEAP_CONCRETE), linear. */
  private polyCore = linear(HEAP_CONCRETE);
  private pieces: Piece[] = [];
  /** The heaps fallen chunks leave, the same shapes the simulation collides with. */
  private rubble: THREE.Mesh;
  private heaps: (RubbleBox & { building: string; poly?: true; tint?: THREE.Color; drawn?: HeapMesh })[] = [];
  /**
   * The heaps of Miami's polygon buildings, once the owner gives a vertex-coloured material (usePolyRubble): low lumpy
   * heaps of broken concrete in the building's own tone, turned with it, not the kit's pale tiled slab.
   */
  private polyRubble: THREE.Mesh | null = null;
  private heapKeys = new Set<string>();
  private heapsDirty = false;
  private cursor = 0;
  private clock = 0;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private tipAxis = new THREE.Vector3();
  private tipUp = new THREE.Vector3();
  private tipNone = new THREE.Quaternion();
  private skins = new Set<Skin>();
  /** Falling blocks' pieces still to break up at their foot, lowest first, and when each block started down. */
  private sinking: { start: number; chunks: Chunk[] }[] = [];
  /** Toppling blocks (topple.ts): the pieces to burst along the strip where each lands, and the tick it lands. */
  private toppling: { index: number; building: DestructibleBuilding; block: ToppleBlock; stop: number; lands: number; chunks: Chunk[] }[] = [];
  /**
   * Set by the owner: a Miami polygon building's wall tone (sRGB hex), its massing's (miami-blockout-view.ts, in the
   * lazy Miami chunk): what its debris is painted, where a kit building's comes from the kit's paint table.
   */
  polyTint: ((building: DestructibleBuilding) => number) | null = null;
  /** The room's tick now (fractional), for a toppling block's angle; without it, the view's own clock. */
  tickNow: (() => number) | null = null;
  /** Set by the owner: a toppling block came down (its dust). */
  onToppleLand: ((index: number) => void) | null = null;

  /** Set by the owner: told, once per batch, where chunks just fell (never the rubble already there when the view first updates). */
  /** Set by the owner: is (x, y, z) over open bay with nothing under it? Debris thrown there splashes in instead of hovering at street level. */
  overWater: ((x: number, y: number, z: number) => boolean) | null = null;
  onSplash: ((x: number, z: number) => void) | null = null;
  onFall: ((at: { x: number; y: number; z: number }, chunks: number) => void) | null = null;
  private seenFirst = false;
  /** The mansions and the café: their views draw their chunks, so they get no plain box even without the kit (a box per chunk cost CI a quarter of its frame rate). */
  private houses = new Set<string>();
  /** Each chunk's instance in `intact`, or -1 for one drawn without a plain box. */
  private slots: Int32Array;
  /**
   * One box per building while none of its chunks has fallen, in place of its chunks' boxes: a tower's hundreds of
   * stacked wall boxes cost CI's software renderer far more to fill than its outside does.
   */
  private shells: THREE.InstancedMesh;
  private wholes = new Map<string, { slot: number; whole: boolean; chunks: Chunk[]; center: THREE.Vector3; size: THREE.Vector3 }>();

  constructor(private destruction: Destruction, private capacity: number) {
    const chunks = destruction.chunks;
    for (const b of destruction.buildings) if (ownDrawn(b)) this.houses.add(b.id);
    // Only the chunks that get a plain box take an instance: an instance scaled to nothing still costs its triangles.
    this.slots = new Int32Array(chunks.length).fill(-1);
    let boxes = 0;
    const lo = new Map<string, THREE.Vector3>();
    const hi = new Map<string, THREE.Vector3>();
    for (const c of chunks) {
      if (!plainBox(c) || this.houses.has(c.building)) continue;
      this.slots[c.id] = boxes++;
      const w = this.wholes.get(c.building) ?? { slot: this.wholes.size, whole: true, chunks: [], center: new THREE.Vector3(), size: new THREE.Vector3() };
      this.wholes.set(c.building, w);
      w.chunks.push(c);
      const a = lo.get(c.building) ?? new THREE.Vector3(Infinity, Infinity, Infinity);
      const b = hi.get(c.building) ?? new THREE.Vector3(-Infinity, -Infinity, -Infinity);
      a.min(new THREE.Vector3(c.x - c.hx, c.y - c.hy, c.z - c.hz));
      b.max(new THREE.Vector3(c.x + c.hx, c.y + c.hy, c.z + c.hz));
      lo.set(c.building, a);
      hi.set(c.building, b);
    }
    for (const [id, w] of this.wholes) {
      w.center.addVectors(lo.get(id)!, hi.get(id)!).multiplyScalar(0.5);
      w.size.subVectors(hi.get(id)!, lo.get(id)!);
    }
    this.intact = new THREE.InstancedMesh(this.geometry, this.material, Math.max(1, boxes));
    this.intact.count = boxes;
    this.intact.castShadow = this.intact.receiveShadow = true;
    this.shells = new THREE.InstancedMesh(this.geometry, this.material, Math.max(1, this.wholes.size));
    this.shells.count = this.wholes.size;
    this.shells.castShadow = this.shells.receiveShadow = true;
    for (const w of this.wholes.values()) this.place(this.shells, w.slot, w.center, this.q.identity(), w.size);
    for (const c of chunks) this.placeIntact(c);
    for (const b of destruction.buildings) this.tints.set(b.id, linear(buildingTint(b.footprint)));
    this.debris = new THREE.InstancedMesh(this.chunkGeometry, this.debrisMaterial, Math.max(1, capacity));
    this.debris.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, capacity) * 3).fill(1), 3);
    this.debris.count = 0;
    this.debris.castShadow = this.debris.receiveShadow = true;
    this.debris.frustumCulled = false;
    this.rubble = new THREE.Mesh(new THREE.BufferGeometry(), this.material);
    this.rubble.receiveShadow = true;
    this.rubble.visible = false;
    this.group.add(this.intact, this.debris, this.rubble, this.shells);
  }

  /** Draws the chunks with kit geometry instead of plain boxes (the skins come and go with their cells); debris and rubble take kit materials (debris's white, tinted per lump). */
  useKit(debris: THREE.Material, rubble: THREE.Material): void {
    this.intact.visible = false;
    this.shells.visible = false;
    this.debris.material = debris;
    this.rubble.material = rubble;
  }

  /**
   * Draws the heaps of Miami's polygon buildings in a mesh of their own on `material` (white, vertex-coloured: the
   * mounds' debris stucco), one draw while any lies. The material stays its owner's.
   */
  usePolyRubble(material: THREE.Material): void {
    if (this.polyRubble) return;
    this.polyRubble = new THREE.Mesh(new THREE.BufferGeometry(), material);
    this.polyRubble.name = 'poly-rubble';
    this.polyRubble.receiveShadow = true;
    this.polyRubble.visible = false;
    this.group.add(this.polyRubble);
    this.heapsDirty = true;
  }

  addSkin(skin: Skin): void {
    this.skins.add(skin);
    skin.refresh();
  }

  removeSkin(skin: Skin): void {
    this.skins.delete(skin);
  }

  /**
   * A building stood up again (its rebuild): its chunks are back in the destruction state already. `remap` moves the
   * read cursor to the same place in the shortened destruction log. Its rubble and its debris go (nobody is near enough
   * to see it: rebuilds.ts), so no lump is left lying inside its rooms or through its walls.
   */
  restore(building: string, ids: readonly number[], remap: (cursor: number) => number): void {
    this.cursor = remap(this.cursor);
    const pieces = this.pieces.length;
    this.pieces = this.pieces.filter((p) => p.building !== building);
    for (const sink of this.sinking) sink.chunks = sink.chunks.filter((c) => c.building !== building);
    this.toppling = this.toppling.filter((t) => t.building.id !== building);
    this.tipping.delete(building);
    if (this.pieces.length !== pieces) {
      this.debris.count = this.pieces.length;
      this.placeDebris();
    }
    const before = this.heaps.length;
    this.heaps = this.heaps.filter((h) => {
      if (h.building !== building) return true;
      this.heapKeys.delete(`${h.x},${h.y},${h.z},${h.hx},${h.hz}`);
      return false;
    });
    if (this.heaps.length !== before) this.heapsDirty = true;
    for (const id of ids) {
      // (A Miami polygon building is freed as it is stood up: its chunks are gone, and they never had a box.)
      const c = this.destruction.chunk(id);
      if (c) this.placeIntact(c);
    }
    // Whole again: back to one box.
    const w = this.wholes.get(building);
    if (w && !w.whole && w.chunks.every((c) => this.destruction.isAlive(c.id))) {
      w.whole = true;
      this.place(this.shells, w.slot, w.center, this.q.identity(), w.size);
      this.shells.instanceMatrix.needsUpdate = true;
      for (const c of w.chunks) this.placeIntact(c);
    }
    this.intact.instanceMatrix.needsUpdate = true;
    for (const skin of this.skins) skin.refresh();
  }

  get debrisCount(): number {
    return this.pieces.length;
  }

  /**
   * Takes in everything that fell since the last frame as old damage: its rubble heaps laid, no debris thrown, no
   * falling block and nothing told to `onFall`. For chunks that were down all along and are only now known here (Miami's
   * polygon buildings kept aside while the client had no blockout: Simulation.setMiamiPoly's return).
   */
  absorb(): void {
    const order = this.destruction.order;
    if (this.cursor >= order.length) return;
    for (; this.cursor < order.length; this.cursor++) {
      const c = this.destruction.chunk(order[this.cursor]!)!;
      this.open(c.building);
      // (A toppled block's pieces lie in its field, not where they stood.)
      if (this.destruction.toppled(c.id)) this.setIntact(c.id, new THREE.Vector3(c.x, c.y, c.z), this.q.identity(), this.zero);
      else this.heap(c);
    }
    this.intact.instanceMatrix.needsUpdate = true;
    for (const skin of this.skins) skin.refresh();
  }

  /**
   * Miami's polygon buildings were taken out of the destruction state (Simulation.setMiamiPoly(null): the client left
   * Miami, what was down kept aside): their fallen ids left the destruction log, so the read cursor moves to its place
   * in the shortened one, and their debris, heaps and falling blocks go. `before`: the log as it was (a copy).
   */
  forgetPoly(before: readonly number[]): void {
    let kept = 0;
    for (let i = 0; i < Math.min(this.cursor, before.length); i++) if (polyOfChunk(before[i]!) < 0) kept++;
    this.cursor = kept;
    const pieces = this.pieces.length;
    this.pieces = this.pieces.filter((p) => !p.poly);
    for (const sink of this.sinking) sink.chunks = sink.chunks.filter((c) => polyOfChunk(c.id) < 0);
    for (const t of this.toppling) if (t.building.poly) this.tipping.delete(t.building.id);
    this.toppling = this.toppling.filter((t) => !t.building.poly);
    if (this.pieces.length !== pieces) {
      this.debris.count = this.pieces.length;
      this.placeDebris();
    }
    const before2 = this.heaps.length;
    this.heaps = this.heaps.filter((h) => {
      if (!h.poly) return true;
      this.heapKeys.delete(`${h.x},${h.y},${h.z},${h.hx},${h.hz}`);
      return false;
    });
    if (this.heaps.length !== before2) this.heapsDirty = true;
    for (const skin of this.skins) skin.refresh();
  }

  /** Picks up chunks that fell since the last frame (predicted or from the server) and moves the debris. */
  update(dt: number, movers: readonly Mover[]): void {
    this.clock += dt;
    const first = !this.seenFirst;
    this.seenFirst = true;
    const order = this.destruction.order;
    if (this.cursor < order.length) {
      const fresh: { x: number; y: number; z: number; chunks: number }[] = [];
      // A building's chunks falling together in their hundreds (a storey failing) drop as one block (Skin.fall), its
      // pieces breaking up at its foot as it sinks into the ground; joiners catching up see only the result.
      const blocks = new Set<number>();
      if (!first) {
        const per = new Map<number, Set<number>>();
        for (let i = this.cursor; i < order.length; i++) {
          const b = this.destruction.buildingOf(order[i]!);
          if (ownDrawn(b)) continue;
          let set = per.get(b.index);
          if (!set) per.set(b.index, (set = new Set()));
          set.add(order[i]!);
        }
        for (const [index, ids] of per) {
          const t = this.destruction.topples.get(index);
          if (t && [...ids].some((id) => this.destruction.toppled(id))) {
            this.topple(index, ids);
            continue;
          }
          if (ids.size < BLOCK_MIN) continue;
          let taken = false;
          for (const skin of this.skins) if (!taken && skin.fall?.(index, ids, ids.size * 31 + index)) taken = true;
          if (!taken) continue;
          blocks.add(index);
          const fallers = [...ids].map((id) => this.destruction.chunk(id)!).filter((c) => c.y - c.hy >= BLOCK_SPILL);
          // Not every piece spills a burst of its own: enough to keep the pool busy at the foot for the whole fall.
          const every = Math.max(1, Math.ceil(fallers.length / Math.max(8, this.capacity / 3)));
          this.sinking.push({ start: this.clock, chunks: fallers.filter((_, i) => i % every === 0).sort((p, q) => p.y - q.y) });
        }
      }
      for (; this.cursor < order.length; this.cursor++) {
        const c = this.destruction.chunk(order[this.cursor]!)!;
        this.open(c.building);
        if (this.destruction.toppled(c.id)) {
          // Tipping over with its block (or, where no skin draws it, burst where it stood): its rubble is the field.
          if (!this.tipping.has(c.building)) this.shatter(c, movers, false);
          else this.setIntact(c.id, new THREE.Vector3(c.x, c.y, c.z), this.q.identity(), new THREE.Vector3(0, 0, 0));
        } else if (blocks.has(this.destruction.buildingOf(c.id).index) && c.y - c.hy >= BLOCK_SPILL) this.heap(c);
        else this.shatter(c, movers);
        const near = fresh.find((f) => Math.hypot(f.x - c.x, f.z - c.z) < 8);
        if (near) near.chunks++;
        else fresh.push({ x: c.x, y: c.y, z: c.z, chunks: 1 });
      }
      if (!first) for (const f of fresh) this.onFall?.(f, f.chunks);
      this.intact.instanceMatrix.needsUpdate = true;
      for (const skin of this.skins) skin.refresh();
    }
    for (const skin of this.skins) skin.step?.(dt);
    if (this.toppling.length) {
      const now = this.now();
      this.toppling = this.toppling.filter((t) => {
        if (now < t.lands) return true;
        // Down: its pieces burst along the strip it came down on, at street level or on what it hit.
        const theta = (t.stop * Math.PI) / 180;
        for (const c of t.chunks) {
          const at = toppleMoveOf(t.building, t.block, theta, c.x, c.y, c.z);
          this.shatter({ ...c, x: at.x, y: Math.max(at.y, Math.min(c.hx, c.hy, c.hz) + 0.2), z: at.z }, movers, false);
        }
        this.tipping.delete(t.building.id);
        this.onToppleLand?.(t.index);
        return false;
      });
    }
    this.sinking = this.sinking.filter((s) => {
      const drop = blockDrop(this.clock - s.start);
      // Pieces whose foot has sunk to the ground break up there, at street level.
      while (s.chunks.length && s.chunks[0]!.y - s.chunks[0]!.hy - drop < 0.5) {
        const c = s.chunks.shift()!;
        this.shatter({ ...c, y: c.hy + 0.2 }, movers, false);
      }
      return s.chunks.length > 0;
    });
    if (this.heapsDirty) this.rebuildRubble();
    if (this.pieces.length === 0) return;
    // Two substeps keep fast pieces from sinking through the ground at low frame rates.
    const h = Math.min(dt, 0.1) / 2;
    for (let s = 0; s < 2; s++) for (const p of this.pieces) if (!p.asleep) this.integrate(p, h);
    this.debris.count = this.pieces.length;
    this.placeDebris();
  }

  /**
   * A standing chunk's plain box, or none for a mansion's chunk or an inside one. Floors and partitions stand inside the
   * walls and roof, where a plain box can't be seen. Since towers were cut into chunks storey by storey (#659) they were
   * nearly half the boxes, and drawing them made CI's software-rendered frame 50% slower at the spawn.
   */
  private placeIntact(c: Chunk): void {
    if (this.wholes.get(c.building)?.whole) return this.setIntact(c.id, this.zero, this.q.identity(), this.zero);
    this.setIntact(c.id, new THREE.Vector3(c.x, c.y, c.z), this.q.identity(), new THREE.Vector3(c.hx * 2, c.hy * 2, c.hz * 2));
  }

  /** Buildings (by id) whose block a skin is drawing tipping over now. */
  private tipping = new Set<string>();

  /** The tick now: the room's, or the view's own clock in ticks. */
  private now(): number {
    return this.tickNow ? this.tickNow() : this.clock * TICK_HZ;
  }

  /** Building `index`'s block started to topple: a skin draws it tipping over, and its pieces burst where it lands. */
  private topple(index: number, ids: ReadonlySet<number>): void {
    const t = this.destruction.topples.get(index)!;
    const b = this.destruction.building(index)!;
    // (In the building's own frame for a Miami polygon building: its hinge and the way it falls are turned into the world.)
    const block = toppleBlockOf(b, t.storey, t.dir);
    const hinge = toppleHinge(b, block);
    // Its start in the view's ticks: the room's when known, else now.
    const start = this.tickNow ? t.start : this.now();
    const lands = start + toppleLandTicks(block.height, t.stop);
    const motion: SkinTopple = {
      x: hinge.x,
      y: hinge.y,
      z: hinge.z,
      dir: t.dir,
      ax: hinge.ax,
      az: hinge.az,
      angle: () => toppleAngle(block.height, this.now() - start, t.stop),
      done: () => this.now() >= lands,
    };
    let taken = false;
    for (const skin of this.skins) if (!taken && skin.fall?.(index, ids, t.seed, motion)) taken = true;
    if (taken) this.tipping.add(b.id);
    const pieces = [...ids].map((id) => this.destruction.chunk(id)!).filter((c) => this.destruction.toppled(c.id));
    const every = Math.max(1, Math.ceil(pieces.length / Math.max(8, this.capacity / 2)));
    this.toppling.push({ index, building: b, block, stop: t.stop, lands, chunks: pieces.filter((_, i) => i % every === 0) });
  }

  /** A chunk's building's paint (a lazy district's building's worked out on its first debris). */
  private tintOf(c: Chunk): THREE.Color {
    let t = this.tints.get(c.building);
    if (!t) {
      const b = this.destruction.chunk(c.id) === c ? this.destruction.buildingOf(c.id) : undefined;
      // (A Miami polygon building has no kit paint: its massing's tone, or the bare core until the Miami chunk gives it.)
      t = !b ? this.core : b.poly ? (this.polyTint ? linear(this.polyTint(b)) : this.core) : linear(buildingTint(b.footprint));
      this.tints.set(c.building, t);
    }
    return t;
  }

    /** A fallen chunk's plain box goes, and its rubble heap is laid. */
  private heap(c: Chunk): void {
    this.setIntact(c.id, new THREE.Vector3(c.x, c.y, c.z), this.q.identity(), new THREE.Vector3(0, 0, 0));
    const heap = rubbleBox(c);
    const key = `${heap.x},${heap.y},${heap.z},${heap.hx},${heap.hz}`;
    if (!this.heapKeys.has(key)) {
      this.heapKeys.add(key);
      this.heaps.push({ ...heap, building: c.building, ...(polyOfChunk(c.id) >= 0 && { poly: true as const, tint: this.tintOf(c) }) });
      this.heapsDirty = true;
    }
  }

  private shatter(c: Chunk, movers: readonly Mover[], heap = true): void {
    if (heap) this.heap(c);
    if (this.capacity === 0) return;
    // The same lumps the server follows down (shared chunkLumps): the one that lands on someone here is the one that
    // killed them there. Low splits big panels a little coarser (three each way, not four) to spare its smaller pool.
    // (A Miami polygon building's lumps are the darker broken concrete its heaps are, HEAP_CONCRETE: the kit's pale core
    // on a plain pale massing in the sun read as blocks of ice.)
    const core = polyOfChunk(c.id) >= 0 ? this.polyCore : this.core;
    const tint = this.tintOf(c).clone().lerp(core, polyOfChunk(c.id) >= 0 ? POLY_PAINT_DULL : PAINT_DULL).multiplyScalar(0.85);
    // Slabs and roofs are concrete through; a wall's or partition's lumps show its paint, some their broken core.
    const painted = c.kind === 'wall' || c.kind === 'partition';
    let n = 0;
    for (const l of chunkLumps(c, movers, this.capacity >= 200 ? LUMP_SPLIT : 3)) {
      const coreShow = !painted || ((c.id * 7 + n++ * 13) % 10) / 10 < CORE_SHARE;
      this.add({
        color: coreShow ? core : tint,
        pos: new THREE.Vector3(l.x, l.y, l.z),
        vel: new THREE.Vector3(l.vx, l.vy, l.vz),
        quat: new THREE.Quaternion().setFromEuler(new THREE.Euler(l.rx, l.ry, l.rz)),
        spin: new THREE.Vector3(l.sx, l.sy, l.sz),
        half: new THREE.Vector3(l.hx, l.hy, l.hz),
        still: 0,
        asleep: false,
        born: this.clock,
        building: c.building,
        ...(polyOfChunk(c.id) >= 0 && { poly: true as const }),
      });
    }
  }

  private add(piece: Piece): void {
    if (this.pieces.length < this.capacity) {
      this.pieces.push(piece);
      return;
    }
    // Pool full: recycle the oldest piece.
    let oldest = 0;
    for (let i = 1; i < this.pieces.length; i++) if (this.pieces[i]!.born < this.pieces[oldest]!.born) oldest = i;
    this.pieces[oldest] = piece;
  }

  private integrate(p: Piece, h: number): void {
    p.vel.y -= GRAVITY * h;
    p.pos.addScaledVector(p.vel, h);
    const angle = p.spin.length() * h;
    if (angle > 1e-6) p.quat.premultiply(this.q.setFromAxisAngle(p.spin.clone().normalize(), angle)).normalize();
    // Lowest point of the rotated box.
    const e = new THREE.Matrix4().makeRotationFromQuaternion(p.quat).elements;
    // (A little under the box's: the lump's corners are knocked off, so it settles lower than its box would.)
    const reach = (Math.abs(e[1]!) * p.half.x + Math.abs(e[5]!) * p.half.y + Math.abs(e[9]!) * p.half.z) * 0.9;
    const floor = reach + this.floorAt(p.pos.x, p.pos.y - reach, p.pos.z);
    if (p.pos.y < floor && p.vel.y < 0 && this.overWater?.(p.pos.x, p.pos.y, p.pos.z)) {
      // Into the bay: it keeps falling, and goes under with a splash.
      if (p.pos.y < WATER_LEVEL) {
        this.onSplash?.(p.pos.x, p.pos.z);
        p.half.set(0, 0, 0);
        p.asleep = true;
      }
      return;
    }
    if (p.pos.y < floor) {
      p.pos.y = floor;
      if (p.vel.y < 0) p.vel.y *= -0.2;
      p.vel.x *= 0.55;
      p.vel.z *= 0.55;
      p.spin.multiplyScalar(0.6);
      // On the ground it tips over onto a broad face: a slab of wall doesn't come to rest standing on its edge.
      this.tipOver(p, Math.min(1, h * TIP_RATE));
    }
    const moving = p.vel.length() + p.spin.length() * 0.3;
    p.still = moving < REST_SPEED ? p.still + h : 0;
    if (p.still > SETTLE && p.pos.y <= floor + 0.01) {
      p.asleep = true;
      this.tipOver(p, 1);
      p.pos.y = this.restHeight(p);
    }
  }

  /** Turns piece `p` by `t` (0..1) of the way to lying on its broadest face (its thinnest axis upright), keeping its heading. */
  private tipOver(p: Piece, t: number): void {
    const e = this.m.makeRotationFromQuaternion(p.quat).elements;
    const k = p.half.x <= p.half.y && p.half.x <= p.half.z ? 0 : p.half.y <= p.half.z ? 1 : 2;
    const axis = this.tipAxis.set(e[k * 4]!, e[k * 4 + 1]!, e[k * 4 + 2]!);
    const up = this.tipUp.set(0, axis.y < 0 ? -1 : 1, 0);
    const turn = this.q.setFromUnitVectors(axis, up);
    if (t < 1) turn.slerp(this.tipNone, 1 - t);
    p.quat.premultiply(turn).normalize();
  }

  /** Where piece `p` rests on what's under it, as it is turned now. */
  private restHeight(p: Piece): number {
    const e = this.m.makeRotationFromQuaternion(p.quat).elements;
    const reach = (Math.abs(e[1]!) * p.half.x + Math.abs(e[5]!) * p.half.y + Math.abs(e[9]!) * p.half.z) * 0.9;
    return reach + this.floorAt(p.pos.x, p.pos.y - reach, p.pos.z);
  }

  /**
   * What a piece whose bottom is at height y lands on at (x, z): the ground, and the rubble heaps' sloped sides, flat on top.
   */
  private floorAt(x: number, y: number, z: number): number {
    let top = 0;
    for (const r of this.heaps) {
      if (y < r.y - 0.4) continue;
      // (A Miami polygon building's heap is turned with its chunk: the point in the heap's own turn.)
      let [lx, lz] = [x - r.x, z - r.z];
      if (r.yaw) [lx, lz] = [lx * Math.cos(r.yaw) - lz * Math.sin(r.yaw), lx * Math.sin(r.yaw) + lz * Math.cos(r.yaw)];
      const inset = Math.min(r.hx - Math.abs(lx), r.hz - Math.abs(lz));
      if (inset > 0) top = Math.max(top, r.y + Math.min(RUBBLE_HEIGHT, (RUBBLE_HEIGHT * inset) / (r.hx - rubbleHull(r)[18]!)));
    }
    return top;
  }

  /**
   * The heaps' meshes, rebuilt at most once a frame when heaps came or went (`heapsDirty`): the kit's in one, the
   * polygon buildings' in the other. Each polygon heap's own triangles are made once and kept with it (`drawn`); the
   * rebuild only joins them. The first heaps laid are lumpy (`lumpyHeap`) until HEAP_TRIANGLES is reached; the rest are
   * the plain hull the kit draws, in broken concrete and the building's tone (`plainHeap`). A heap keeps what it was
   * drawn as while it lies.
   */
  private rebuildRubble(): void {
    this.heapsDirty = false;
    // Faces of the eight-corner heap: four sloped sides and the top (the base is never seen).
    const faces = [[0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7], [4, 5, 6, 7]];
    const positions: number[] = [];
    const lumpy = this.polyRubble !== null;
    for (const r of this.heaps) {
      if (lumpy && r.poly) continue;
      const v = rubbleHull(r);
      // Turned with its chunk (RubbleBox.yaw, a three.js turn about +Y): local +x is world (cos, 0, -sin).
      const [cos, sin] = r.yaw ? [Math.cos(r.yaw), Math.sin(r.yaw)] : [1, 0];
      const at = (i: number): number[] => [v[i * 3]! * cos + v[i * 3 + 2]! * sin + r.x, v[i * 3 + 1]! + r.y, -v[i * 3]! * sin + v[i * 3 + 2]! * cos + r.z];
      for (const [a, b, c, d] of faces) positions.push(...at(a!), ...at(c!), ...at(b!), ...at(a!), ...at(d!), ...at(c!));
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    // Planar UVs in metres, for the kit's tiled concrete.
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(positions.filter((_, i) => i % 3 !== 1).map((v, i) => (i % 2 ? -v : v)), 2));
    geometry.computeVertexNormals();
    this.rubble.geometry.dispose();
    this.rubble.geometry = geometry;
    this.rubble.visible = positions.length > 0;
    if (!this.polyRubble) return;
    let lumps = 0;
    let vertices = 0;
    for (const r of this.heaps) {
      if (!r.poly) continue;
      if (!r.drawn) {
        const tint = r.tint ?? this.core;
        const fits = lumps + lumpyTriangles(r) <= HEAP_TRIANGLES;
        r.drawn = heapMesh(r, tint, fits);
      }
      if (r.drawn.lumpy) lumps += r.drawn.position.length / 9;
      vertices += r.drawn.position.length / 3;
    }
    const position = new Float32Array(vertices * 3);
    const normal = new Float32Array(vertices * 3);
    const uv = new Float32Array(vertices * 2);
    const color = new Float32Array(vertices * 3);
    let at = 0;
    for (const r of this.heaps) {
      if (!r.poly || !r.drawn) continue;
      position.set(r.drawn.position, at * 3);
      normal.set(r.drawn.normal, at * 3);
      uv.set(r.drawn.uv, at * 2);
      color.set(r.drawn.color, at * 3);
      at += r.drawn.position.length / 3;
    }
    const heaps = new THREE.BufferGeometry();
    heaps.setAttribute('position', new THREE.BufferAttribute(position, 3));
    heaps.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
    heaps.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    heaps.setAttribute('color', new THREE.BufferAttribute(color, 3));
    this.polyRubble.geometry.dispose();
    this.polyRubble.geometry = heaps;
    this.polyRubble.visible = vertices > 0;
  }

  /** The heaps lying now (tests, the debug readout): the kit's, the polygon buildings', how many of those are lumpy, and their triangles. */
  get heapCounts(): { kit: number; poly: number; lumpy: number; polyTriangles: number } {
    let [kit, poly, lumpy, polyTriangles] = [0, 0, 0, 0];
    for (const r of this.heaps) {
      if (!r.poly) kit++;
      else {
        poly++;
        if (r.drawn?.lumpy) lumpy++;
        polyTriangles += (r.drawn?.position.length ?? 0) / 9;
      }
    }
    return { kit, poly, lumpy, polyTriangles };
  }

  private placeDebris(): void {
    this.pieces.forEach((p, i) => {
      this.place(this.debris, i, p.pos, p.quat, p.half.clone().multiplyScalar(2));
      this.debris.setColorAt(i, p.color);
    });
    this.debris.instanceMatrix.needsUpdate = true;
    if (this.debris.instanceColor) this.debris.instanceColor.needsUpdate = true;
  }

  private zero = new THREE.Vector3();

  /** A chunk of `building` fell: it is drawn chunk by chunk from now on, its standing ones in their own boxes. */
  private open(building: string): void {
    const w = this.wholes.get(building);
    if (!w?.whole) return;
    w.whole = false;
    this.place(this.shells, w.slot, w.center, this.q.identity(), this.zero);
    this.shells.instanceMatrix.needsUpdate = true;
    for (const c of w.chunks) if (this.destruction.isAlive(c.id)) this.placeIntact(c);
  }

  /** Whether standing chunk `id` is drawn as a plain box now: in its building's one box, or its own. */
  drawsBox(id: number): boolean {
    const slot = this.slots[id] ?? -1;
    if (slot < 0) return false;
    if (this.wholes.get(this.destruction.chunk(id)!.building)?.whole) return true;
    this.intact.getMatrixAt(slot, this.m);
    return this.m.getMaxScaleOnAxis() > 0;
  }

  /** Sets chunk `id`'s plain box, if it has one. */
  private setIntact(id: number, pos: THREE.Vector3, quat: THREE.Quaternion, size: THREE.Vector3): void {
    const slot = this.slots[id] ?? -1;
    if (slot >= 0) this.place(this.intact, slot, pos, quat, size);
  }

  private place(mesh: THREE.InstancedMesh, i: number, pos: THREE.Vector3, quat: THREE.Quaternion, size: THREE.Vector3): void {
    mesh.setMatrixAt(i, this.m.compose(pos, quat, size));
  }

  dispose(): void {
    this.geometry.dispose();
    this.chunkGeometry.dispose();
    this.material.dispose();
    this.debrisMaterial.dispose();
    this.intact.dispose();
    this.shells.dispose();
    this.debris.dispose();
    this.polyRubble?.geometry.dispose();
    this.rubble.geometry.dispose();
  }
}

/**
 * The lumpy heaps' triangles at most, over every polygon building's heaps lying at once: past it a heap is the plain
 * hull (10 triangles). A block of 14 buildings bombarded flat (2,478 chunks) leaves 1,251 heaps, which all lumpy were
 * 131,664 triangles; this keeps Low's frame safe (its whole scene is about 160,000).
 */
export const HEAP_TRIANGLES = 30_000;

/** A polygon heap's own triangles, flat arrays (non-indexed), kept with it while it lies. */
interface HeapMesh {
  position: Float32Array;
  normal: Float32Array;
  uv: Float32Array;
  color: Float32Array;
  lumpy: boolean;
}

/** A polygon heap's triangles, lumpy or the plain hull, with flat normals. */
function heapMesh(r: RubbleBox, tint: THREE.Color, lumpy: boolean): HeapMesh {
  const pos: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  if (lumpy) lumpyHeap(r, tint, pos, uv, col);
  else plainHeap(r, tint, pos, uv, col);
  const normal = new Float32Array(pos.length);
  for (let i = 0; i < pos.length; i += 9) {
    const [ax, ay, az] = [pos[i + 3]! - pos[i]!, pos[i + 4]! - pos[i + 1]!, pos[i + 5]! - pos[i + 2]!];
    const [bx, by, bz] = [pos[i + 6]! - pos[i]!, pos[i + 7]! - pos[i + 1]!, pos[i + 8]! - pos[i + 2]!];
    let [nx, ny, nz] = [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
    const n = Math.hypot(nx, ny, nz) || 1;
    [nx, ny, nz] = [nx / n, ny / n, nz / n];
    for (let k = 0; k < 9; k += 3) normal.set([nx, ny, nz], i + k);
  }
  return { position: new Float32Array(pos), normal, uv: new Float32Array(uv), color: new Float32Array(col), lumpy };
}

/** How many triangles `lumpyHeap` makes of a heap (its grid and its broken pieces), without making them. */
export function lumpyTriangles(r: RubbleBox): number {
  const nx = Math.max(3, Math.min(12, Math.round((2 * r.hx) / HEAP_STEP)));
  const nz = Math.max(3, Math.min(12, Math.round((2 * r.hz) / HEAP_STEP)));
  const pieces = Math.max(1, Math.min(4, Math.round(r.hx * r.hz * 1.6)));
  return nx * nz * 2 + pieces * 12;
}

/**
 * A polygon building's heap past HEAP_TRIANGLES: the plain hull the kit draws (rubbleHull, the collision's shape),
 * turned with it, each face broken concrete with a little of the building's tone (linear `tint`), the top lightest.
 */
export function plainHeap(r: RubbleBox, tint: THREE.Color, pos: number[], uv: number[], col: number[]): void {
  const v = rubbleHull(r);
  const [cos, sin] = r.yaw ? [Math.cos(r.yaw), Math.sin(r.yaw)] : [1, 0];
  const at = (i: number): number[] => [v[i * 3]! * cos + v[i * 3 + 2]! * sin + r.x, v[i * 3 + 1]! + r.y, -v[i * 3]! * sin + v[i * 3 + 2]! * cos + r.z];
  const tone = new THREE.Color().setHex(HEAP_CONCRETE, THREE.SRGBColorSpace).lerp(tint, 0.15);
  // Four sloped sides and the top, wound outward (as the kit's), the sides a little darker.
  const faces = [[0, 1, 5, 4, 0.8], [1, 2, 6, 5, 0.8], [2, 3, 7, 6, 0.8], [3, 0, 4, 7, 0.8], [4, 5, 6, 7, 1]];
  for (const [a, b, c, d, lit] of faces) {
    for (const p of [at(a!), at(c!), at(b!), at(a!), at(d!), at(c!)]) {
      pos.push(p[0]!, p[1]!, p[2]!);
      uv.push((p[0]! + p[1]! * 0.7) / 2.5, (p[2]! + p[1]! * 0.7) / 2.5);
      col.push(tone.r * lit!, tone.g * lit!, tone.b * lit!);
    }
  }
}

/** How far a polygon building's drawn heap wanders above and below its collision's flat top (m). */
const HEAP_LUMPS = 0.1;
/** Broken concrete (sRGB), warm: what most of such a heap is, the rest the building's own tone. (A neutral grey, lit by the sky alone in shade, rendered blue.) */
const HEAP_CONCRETE = 0x8e7a68;
/** The heap's grid is about this fine (m), so its faces are rubble-sized, not four ramps. */
const HEAP_STEP = 0.42;

/**
 * A Miami polygon building's rubble heap: a low lumpy grid over its collision shape (rubbleHull: sloped sides, a flat
 * top) with a few broken slabs half sunk in it, turned with it, each face its own shade of broken concrete or of the
 * building's tone (linear `tint`). Seeded by where it lies, so every client draws the same heap. Appends to flat
 * position, uv and colour lists.
 */
export function lumpyHeap(r: RubbleBox, tint: THREE.Color, pos: number[], uv: number[], col: number[]): void {
  const rng = createRng((Math.round(r.x * 8) * 73856093) ^ (Math.round(r.z * 8) * 19349663) ^ Math.round(r.hx * 100));
  const hull = rubbleHull(r);
  const slope = r.hx - hull[15]!;
  const [cos, sin] = r.yaw ? [Math.cos(r.yaw), Math.sin(r.yaw)] : [1, 0];
  /** A point of the heap's own turn in the world. */
  const world = (x: number, y: number, z: number): number[] => [x * cos + z * sin + r.x, y + r.y, -x * sin + z * cos + r.z];
  const concrete = new THREE.Color().setHex(HEAP_CONCRETE, THREE.SRGBColorSpace);
  const paint = tint.clone().lerp(concrete, POLY_PAINT_DULL);
  const shade = (painted: number): number[] => {
    const k = 0.5 + rng.next() * 0.45;
    const warm = rng.next() < 0.25 ? 1.1 : 1;
    const base = rng.next() < painted ? paint : concrete;
    return [base.r * k * warm, base.g * k, (base.b * k) / warm];
  };
  const tri = (a: number[], b: number[], c: number[], s: number[]): void => {
    for (const p of [a, b, c]) {
      pos.push(p[0]!, p[1]!, p[2]!);
      uv.push((p[0]! + p[1]! * 0.7) / 2.5, (p[2]! + p[1]! * 0.7) / 2.5);
      col.push(s[0]!, s[1]!, s[2]!);
    }
  };
  const nx = Math.max(3, Math.min(12, Math.round((2 * r.hx) / HEAP_STEP)));
  const nz = Math.max(3, Math.min(12, Math.round((2 * r.hz) / HEAP_STEP)));
  const grid: number[][][] = [];
  for (let i = 0; i <= nx; i++) {
    const row: number[][] = [];
    for (let k = 0; k <= nz; k++) {
      let x = -r.hx + (2 * r.hx * i) / nx;
      let z = -r.hz + (2 * r.hz * k) / nz;
      const rim = i === 0 || k === 0 || i === nx || k === nz;
      let y = -0.04;
      if (rim) {
        // The foot wanders in and out a little (its corners pulled in), so it isn't ruler-straight.
        const wob = rng.next() * 0.2;
        const corner = (i === 0 || i === nx) && (k === 0 || k === nz);
        if (i === 0 || i === nx) x += (i === 0 ? 1 : -1) * (corner ? 0.16 : wob);
        if (k === 0 || k === nz) z += (k === 0 ? 1 : -1) * (corner ? 0.16 : wob);
      } else {
        // Inside: off its place on the grid, and up and down about the collision's height there.
        x += (rng.next() - 0.5) * HEAP_STEP * 0.5;
        z += (rng.next() - 0.5) * HEAP_STEP * 0.5;
        const inset = Math.min(r.hx - Math.abs(x), r.hz - Math.abs(z));
        y = Math.max(0.03, RUBBLE_HEIGHT * Math.min(1, inset / slope) + (rng.next() - 0.45) * 2 * HEAP_LUMPS);
      }
      row.push(world(x, y, z));
    }
    grid.push(row);
  }
  for (let i = 0; i < nx; i++) {
    for (let k = 0; k < nz; k++) {
      const [a, b, c, d] = [grid[i]![k]!, grid[i]![k + 1]!, grid[i + 1]![k + 1]!, grid[i + 1]![k]!];
      // (The diagonal one way or the other, so the facets don't all lean alike.)
      if (rng.next() < 0.5) {
        tri(a, b, c, shade(0.3));
        tri(a, c, d, shade(0.3));
      } else {
        tri(a, b, d, shade(0.3));
        tri(b, c, d, shade(0.3));
      }
    }
  }
  // A few broken pieces of wall and slab, tilted, half sunk in it.
  const pieces = Math.max(1, Math.min(4, Math.round(r.hx * r.hz * 1.6)));
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const v = new THREE.Vector3();
  const mat = new THREE.Matrix4();
  for (let n = 0; n < pieces; n++) {
    const sx = Math.min(r.hx, 0.3 + rng.next() * 0.5);
    const sy = 0.07 + rng.next() * 0.1;
    const sz = Math.min(r.hz, 0.22 + rng.next() * 0.35);
    const fx = (rng.next() * 2 - 1) * Math.max(0, r.hx - slope - sx * 0.4);
    const fz = (rng.next() * 2 - 1) * Math.max(0, r.hz - slope - sz * 0.4);
    e.set((rng.next() - 0.5) * 0.9, rng.next() * Math.PI, (rng.next() - 0.5) * 0.9);
    mat.compose(v.set(fx, RUBBLE_HEIGHT * 0.75, fz), q.setFromEuler(e), new THREE.Vector3(sx, sy, sz));
    const s = shade(0.7);
    const corners = HEAP_BOX.map(([x, y, z]) => {
      v.set(x!, y!, z!).applyMatrix4(mat);
      return world(v.x, Math.max(-0.04, v.y), v.z);
    });
    for (const [a, b, c, d, lit] of HEAP_BOX_FACES) {
      const f = s.map((ch) => ch * lit!);
      tri(corners[a!]!, corners[b!]!, corners[c!]!, f);
      tri(corners[a!]!, corners[c!]!, corners[d!]!, f);
    }
  }
}

/** A unit box's corners, and its faces (outward winding) with how light each is drawn (the top catches the dust). */
const HEAP_BOX = [[-0.5, -0.5, -0.5], [0.5, -0.5, -0.5], [0.5, -0.5, 0.5], [-0.5, -0.5, 0.5], [-0.5, 0.5, -0.5], [0.5, 0.5, -0.5], [0.5, 0.5, 0.5], [-0.5, 0.5, 0.5]];
const HEAP_BOX_FACES = [[4, 7, 6, 5, 1.1], [0, 1, 2, 3, 0.8], [0, 4, 5, 1, 0.92], [1, 5, 6, 2, 0.92], [2, 6, 7, 3, 0.92], [3, 7, 4, 0, 0.92]];
