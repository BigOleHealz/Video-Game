import * as THREE from 'three/webgpu';
import { buildingTint, createRng, type DestructibleBuilding, type Destruction, type Mound } from '@game/shared';

/** What a collapse shows the camera: dust over the fallen floors, the camera shaken by how near it was. */
export interface CollapseFx {
  /** `floor`: what the building's fallen part stands on (a tower's upper floors don't come down to the street). */
  dust(x0: number, x1: number, z0: number, z1: number, top: number, floor: number): void;
  /** A heap smouldering at vent `key` (x, y, z), at `strength` (0..1; 0 once it is out). Every frame while it smoulders. */
  smoulder(key: number, x: number, y: number, z: number, strength: number, dt: number): void;
}

/** A collapsed building's heap smokes for this long after its floors came down (s), thinning over the last SMOULDER_FADE. */
export const SMOULDER_SECONDS = 150;
const SMOULDER_FADE = 60;
/** Vents per heap: the thin smoke columns rising out of it, by its size. */
const MAX_VENTS = 3;

/** How hard a heap smoulders `t` s after its floors came down (0..1): at full for a while, then thinning out. */
export function smoulderStrength(t: number): number {
  if (t < 0 || t >= SMOULDER_SECONDS) return 0;
  return Math.min(1, (SMOULDER_SECONDS - t) / SMOULDER_FADE);
}

/** Where a heap smokes from: up to MAX_VENTS points on its top (seeded by the building, so every client agrees). */
export function smoulderVents(m: Mound, seed: number): [number, number, number][] {
  const rng = createRng(seed * 104729 + 3);
  const n = Math.max(1, Math.min(MAX_VENTS, Math.round((m.hx * m.hz) / 25)));
  const vents: [number, number, number][] = [];
  // (A Miami polygon building's heap is turned with its frame: Mound.yaw, local +x world (cos, 0, -sin).)
  const [cos, sin] = m.yaw ? [Math.cos(m.yaw), Math.sin(m.yaw)] : [1, 0];
  for (let i = 0; i < n; i++) {
    const [lx, lz] = [(rng.next() * 2 - 1) * m.hx * 0.8, (rng.next() * 2 - 1) * m.hz * 0.8];
    vents.push([m.x + lx * cos + lz * sin, m.y + m.h, m.z - lx * sin + lz * cos]);
  }
  return vents;
}

/** Pieces of broken wall and slab strewn over a mound, per square metre of it (capped per mound). */
const PIECES_PER_M2 = 0.4;
const MAX_PIECES = 110;
/** How far the drawn heap's top wanders above and below the collision's flat top (m): a heap, not a plinth. */
const LUMPS = 0.4;
/** The heap's concrete and brick dust (sRGB); the material is white and the vertex colours carry it. */
export const MOUND_CONCRETE = 0x8e867a;
/** Shares of the heap's faces, and of the pieces strewn over it, that are the building's painted walls. */
const PAINTED_FACES = 0.3;
const PAINTED_PIECES = 0.7;

/**
 * Collapsed buildings: the rubble mound their fallen floors leave (the same shape the server collides cars against,
 * destruction.ts moundOf, drawn lumpy and strewn with broken pieces), and a cloud of dust as the floors come down.
 * One mesh per collapsed building, built when its mound changes and freed when it rebuilds or the world goes.
 */
export class CollapseView {
  readonly group = new THREE.Group();
  private meshes = new Map<number, { key: string; mesh: THREE.Mesh }>();
  /** Heaps smouldering after a collapse seen live: how long ago their floors came down (s). */
  private smoulders = new Map<number, number>();
  /**
   * Set by the owner: a Miami polygon building's wall tone (sRGB hex), its massing's (the lazy Miami chunk has the
   * table): what its heap's painted pieces take, where a kit building's come from the kit's paint table.
   */
  polyTint: ((building: DestructibleBuilding) => number) | null = null;

  private tintOf(b: DestructibleBuilding): number {
    return b.poly ? (this.polyTint?.(b) ?? MOUND_CONCRETE) : buildingTint(b.footprint);
  }

  constructor(
    private destruction: Destruction,
    private material: THREE.Material,
    private fx: CollapseFx,
  ) {
    this.group.name = 'collapse';
  }

  /** Chunks fell. `live`: as it happens (dust); false while catching a joiner up on old damage (mounds only). */
  fell(ids: readonly number[], live: boolean): void {
    const byBuilding = new Map<number, number[]>();
    for (const id of ids) {
      const b = this.destruction.buildingOf(id);
      let list = byBuilding.get(b.index);
      if (!list) byBuilding.set(b.index, (list = []));
      list.push(id);
    }
    for (const [index, list] of byBuilding) {
      this.sync(index);
      if (!live) continue;
      // Dust when floors come down (a slab or the roof), over where the fallen pieces stood (a toppling block's dust
      // comes where it lands: landed).
      const chunks = list.filter((id) => !this.destruction.toppled(id)).map((id) => this.destruction.chunk(id)!);
      if (!chunks.some((c) => c.kind === 'slab' || c.kind === 'roof')) continue;
      let [x0, x1, z0, z1, top] = [Infinity, -Infinity, Infinity, -Infinity, 0];
      for (const c of chunks) {
        // (A turned piece's box in the world: a Miami polygon building's.)
        const [cos, sin] = c.yaw ? [Math.abs(Math.cos(c.yaw)), Math.abs(Math.sin(c.yaw))] : [1, 0];
        const [ex, ez] = [c.hx * cos + c.hz * sin, c.hx * sin + c.hz * cos];
        x0 = Math.min(x0, c.x - ex);
        x1 = Math.max(x1, c.x + ex);
        z0 = Math.min(z0, c.z - ez);
        z1 = Math.max(z1, c.z + ez);
        top = Math.max(top, c.y + c.hy);
      }
      this.fx.dust(x0, x1, z0, z1, top, 0);
      // Floors coming down again restart the smoke; it only rises from a heap.
      if (this.meshes.has(index)) this.smoulders.set(index, 0);
    }
  }

  /** A building stood up again: its mound goes, and its smoke. */
  restore(index: number): void {
    this.sync(index);
    this.syncField(index);
    this.stopSmoulder(index);
  }

  /** Buildings taken out of the destruction state (Miami's polygon buildings, the client leaving Miami): their mounds, fields and smoke go. */
  forget(which: (index: number) => boolean): void {
    for (const index of new Set([...this.meshes.keys(), ...this.fields.keys(), ...this.smoulders.keys()])) if (which(index)) this.restore(index);
  }

  /**
   * A toppled building's block came down (Destruction.landTopple): its debris field is drawn, and, `live`, a cloud of
   * dust rolls up along it.
   */
  landed(index: number, live: boolean): void {
    const m = this.syncField(index);
    if (!m || !live) return;
    // (The field's box in the world: a Miami polygon building's lies turned, along its own frame.)
    const [cos, sin] = m.yaw ? [Math.abs(Math.cos(m.yaw)), Math.abs(Math.sin(m.yaw))] : [1, 0];
    const [ex, ez] = [(m.hx + m.spread) * cos + (m.hz + m.spread) * sin, (m.hx + m.spread) * sin + (m.hz + m.spread) * cos];
    this.fx.dust(m.x - ex, m.x + ex, m.z - ez, m.z + ez, m.h + 6, 0);
  }

  /** Toppled buildings' debris fields, by building index. */
  private fields = new Map<number, { key: string; mesh: THREE.Mesh }>();

  private syncField(index: number): Mound | null {
    // (A Miami polygon building is freed as it is stood up: no building, no field.)
    const b = this.destruction.building(index);
    const m = b ? this.destruction.field(b) : null;
    const key = m ? `${m.x},${m.z},${m.hx},${m.hz},${m.h},${m.yaw ?? 0}` : '';
    const had = this.fields.get(index);
    if ((had?.key ?? '') === key) return m;
    if (had) {
      this.group.remove(had.mesh);
      had.mesh.geometry.dispose();
      this.fields.delete(index);
    }
    if (!m || !b) return null;
    const mesh = placedMound(m, index + 1000, this.tintOf(b), this.material);
    mesh.name = `field:${b.id}`;
    mesh.receiveShadow = true;
    this.group.add(mesh);
    this.fields.set(index, { key, mesh });
    return m;
  }

  /** Per frame: the heaps' smoke. */
  update(dt: number): void {
    for (const [index, t] of this.smoulders) {
      const b = this.destruction.building(index);
      const m = b && this.destruction.mound(b);
      const strength = smoulderStrength(t + dt);
      if (!m || strength <= 0) {
        this.stopSmoulder(index);
        continue;
      }
      this.smoulders.set(index, t + dt);
      const vents = smoulderVents(m, index);
      for (let v = 0; v < vents.length; v++) this.fx.smoulder(index * MAX_VENTS + v, vents[v]![0], vents[v]![1], vents[v]![2], strength, dt);
    }
  }

  private stopSmoulder(index: number): void {
    if (!this.smoulders.delete(index)) return;
    for (let v = 0; v < MAX_VENTS; v++) this.fx.smoulder(index * MAX_VENTS + v, 0, 0, 0, 0, 0);
  }

  /** How many heaps are smoking (debug, tests). */
  get smouldering(): number {
    return this.smoulders.size;
  }

  /** Builds, rebuilds or drops building `index`'s mound mesh to match its mound now. */
  private sync(index: number): void {
    // (A Miami polygon building is freed as it is stood up: no building, no mound.)
    const b = this.destruction.building(index);
    const m = b ? this.destruction.mound(b) : null;
    const key = m ? `${m.x},${m.y},${m.z},${m.hx},${m.hz},${m.h},${m.yaw ?? 0}` : '';
    const had = this.meshes.get(index);
    if ((had?.key ?? '') === key) return;
    if (had) {
      this.group.remove(had.mesh);
      had.mesh.geometry.dispose();
      this.meshes.delete(index);
    }
    if (!m || !b) return;
    const mesh = placedMound(m, index, this.tintOf(b), this.material);
    mesh.name = `mound:${b.id}`;
    // The geometry stands on y 0; a tower's mound sits on its first destructible floor.
    mesh.position.y = m.y;
    mesh.receiveShadow = true;
    this.group.add(mesh);
    this.meshes.set(index, { key, mesh });
  }

  get count(): number {
    return this.meshes.size + this.fields.size;
  }

  dispose(): void {
    for (const { mesh } of this.meshes.values()) mesh.geometry.dispose();
    for (const { mesh } of this.fields.values()) mesh.geometry.dispose();
    this.meshes.clear();
    this.fields.clear();
    this.smoulders.clear();
    this.group.clear();
  }
}

/**
 * A mound's mesh where the mound lies: its geometry in the world for one on the world's axes, as ever; for a turned one
 * (Mound.yaw: a Miami polygon building's heap or debris field, along the building's own frame) the same geometry made
 * about its own middle, and the mesh put there and turned.
 */
function placedMound(m: Mound, seed: number, tint: number, material: THREE.Material): THREE.Mesh {
  if (!m.yaw) return new THREE.Mesh(moundGeometry(m, seed, tint), material);
  const mesh = new THREE.Mesh(moundGeometry({ ...m, x: 0, z: 0 }, seed, tint), material);
  mesh.position.set(m.x, 0, m.z);
  mesh.rotation.y = m.yaw;
  return mesh;
}

/**
 * The drawn mound: the collision hull's shape (moundHull) as one lumpy grid from its foot to its top, plus broken
 * pieces of wall and slab strewn over it. Seeded by the building, so every client draws the same heap. Planar UVs
 * on the debris material's stucco.
 */
export function moundGeometry(m: Mound, seed: number, tint = MOUND_CONCRETE): THREE.BufferGeometry {
  const rng = createRng(seed * 7919 + 17);
  const pos: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const concrete = new THREE.Color().setHex(MOUND_CONCRETE, THREE.SRGBColorSpace);
  // The building's paint, dulled by dust: its broken walls in the heap.
  const paint = new THREE.Color().setHex(tint, THREE.SRGBColorSpace).lerp(concrete, 0.35);
  /**
   * Each face its own shade of broken plaster, brick dust and concrete, so the heap reads as rubble, not a plinth; a
   * share (`painted`, 0..1) of them pieces of the building's painted walls.
   */
  const shade = (painted = PAINTED_FACES): number[] => {
    const k = 0.55 + rng.next() * 0.45;
    const warm = rng.next() < 0.25 ? 1.12 : 1;
    const c = rng.next() < painted ? paint : concrete;
    return [c.r * k * warm, c.g * k, (c.b * k) / warm];
  };
  const tri = (a: number[], b: number[], c: number[]): void => {
    const s = shade();
    for (const p of [a, b, c]) {
      pos.push(p[0]!, p[1]!, p[2]!);
      uv.push((p[0]! + p[1]! * 0.7) / 2.5, (p[2]! + p[1]! * 0.7) / 2.5);
      col.push(s[0]!, s[1]!, s[2]!);
    }
  };
  const quad = (a: number[], b: number[], c: number[], d: number[]): void => {
    tri(a, b, c);
    tri(a, c, d);
  };
  // One lumpy grid over the whole heap, its foot to its top: heights follow the collision hull (flat top, sloped sides),
  // and every inner point wanders up and down, so the sides are rubble too and not four smooth ramps. The rim stays on
  // the ground (just under it, so no gap shows), wandering in and out a little so the foot isn't ruler-straight.
  const bx = m.hx + m.spread;
  const bz = m.hz + m.spread;
  const nx = Math.max(4, Math.min(28, Math.round(bx * 1.3)));
  const nz = Math.max(4, Math.min(28, Math.round(bz * 1.3)));
  const heightAt = (x: number, z: number): number => m.h * Math.max(0, Math.min(1, (bx - Math.abs(x - m.x)) / m.spread, (bz - Math.abs(z - m.z)) / m.spread));
  const grid: number[][][] = [];
  for (let i = 0; i <= nx; i++) {
    const row: number[][] = [];
    for (let k = 0; k <= nz; k++) {
      const rim = i === 0 || k === 0 || i === nx || k === nz;
      let x = m.x - bx + (2 * bx * i) / nx;
      let z = m.z - bz + (2 * bz * k) / nz;
      if (rim) {
        // In and out along the outline (corners stay put).
        const wob = (rng.next() - 0.5) * 0.6;
        if ((i === 0 || i === nx) && k !== 0 && k !== nz) x += i === 0 ? wob : -wob;
        if ((k === 0 || k === nz) && i !== 0 && i !== nx) z += k === 0 ? wob : -wob;
        row.push([x, -0.05, z]);
        continue;
      }
      const y = heightAt(x, z);
      // Lumps grow with the height (a low toe is gravel, the heap's body big pieces).
      row.push([x, Math.max(0.02, y + (rng.next() - 0.35) * 2 * LUMPS * Math.min(1, (2 * y) / m.h)), z]);
    }
    grid.push(row);
  }
  for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) quad(grid[i]![k]!, grid[i]![k + 1]!, grid[i + 1]![k + 1]!, grid[i + 1]![k]!);
  // Broken pieces strewn over it: tilted slabs of wall and floor half sunk in the heap.
  const area = (2 * m.hx + m.spread) * (2 * m.hz + m.spread);
  const pieces = Math.min(MAX_PIECES, Math.round(area * PIECES_PER_M2));
  const box = new THREE.BoxGeometry(1, 1, 1).toNonIndexed();
  const bp = box.getAttribute('position') as THREE.BufferAttribute;
  const bu = box.getAttribute('uv') as THREE.BufferAttribute;
  const mat = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const v = new THREE.Vector3();
  for (let n = 0; n < pieces; n++) {
    // Anywhere over the top or the upper slopes; its height follows the hull there.
    const fx = (rng.next() * 2 - 1) * (m.hx + m.spread * 0.6);
    const fz = (rng.next() * 2 - 1) * (m.hz + m.spread * 0.6);
    const out = Math.max(0, Math.abs(fx) - m.hx, Math.abs(fz) - m.hz);
    const y = m.h * Math.max(0, 1 - out / m.spread);
    const sx = 0.5 + rng.next() * 1.4;
    const sy = 0.15 + rng.next() * 0.25;
    const sz = 0.4 + rng.next() * 1.1;
    e.set((rng.next() - 0.5) * 1.2, rng.next() * Math.PI, (rng.next() - 0.5) * 1.2);
    mat.compose(v.set(m.x + fx, y, m.z + fz), q.setFromEuler(e), new THREE.Vector3(sx, sy, sz));
    // Strewn pieces are mostly broken wall, so mostly painted.
    const s = shade(PAINTED_PIECES);
    for (let i = 0; i < bp.count; i++) {
      v.fromBufferAttribute(bp, i).applyMatrix4(mat);
      pos.push(v.x, v.y, v.z);
      uv.push(bu.getX(i) * sx * 0.4 + n * 0.37, bu.getY(i) * sz * 0.4);
      // Lit faces a touch lighter than the undersides: a cheap stand-in for the dust settled on top.
      const top = Math.floor(i / 6) === 2 ? 1.1 : 0.9;
      col.push(s[0]! * top, s[1]! * top, s[2]! * top);
    }
  }
  box.dispose();
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}
