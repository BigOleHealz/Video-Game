import * as THREE from 'three/webgpu';
import { createRng, moundHull, type Destruction, type Mound } from '@game/shared';

/** What a collapse shows the camera: dust over the fallen floors, the camera shaken by how near it was. */
export interface CollapseFx {
  /** `floor`: what the building's fallen part stands on (a tower's upper floors don't come down to the street). */
  dust(x0: number, x1: number, z0: number, z1: number, top: number, floor: number): void;
}

/** Pieces of broken wall and slab strewn over a mound, per square metre of it (capped per mound). */
const PIECES_PER_M2 = 0.4;
const MAX_PIECES = 110;
/** How far the drawn heap's top wanders above and below the collision's flat top (m): a heap, not a plinth. */
const LUMPS = 0.4;

/**
 * Collapsed buildings: the rubble mound their fallen floors leave (the same shape the server collides cars against,
 * destruction.ts moundOf, drawn lumpy and strewn with broken pieces), and a cloud of dust as the floors come down.
 * One mesh per collapsed building, built when its mound changes and freed when it rebuilds or the world goes.
 */
export class CollapseView {
  readonly group = new THREE.Group();
  private meshes = new Map<number, { key: string; mesh: THREE.Mesh }>();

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
      // Dust when floors come down (a slab or the roof), over where the fallen pieces stood.
      const chunks = list.map((id) => this.destruction.chunks[id]!);
      if (!chunks.some((c) => c.kind === 'slab' || c.kind === 'roof')) continue;
      let [x0, x1, z0, z1, top] = [Infinity, -Infinity, Infinity, -Infinity, 0];
      for (const c of chunks) {
        x0 = Math.min(x0, c.x - c.hx);
        x1 = Math.max(x1, c.x + c.hx);
        z0 = Math.min(z0, c.z - c.hz);
        z1 = Math.max(z1, c.z + c.hz);
        top = Math.max(top, c.y + c.hy);
      }
      const floor = this.destruction.buildings[index]!.ground;
      this.fx.dust(x0, x1, z0, z1, top - floor, floor);
    }
  }

  /** A building stood up again: its mound goes. */
  restore(index: number): void {
    this.sync(index);
  }

  /** Builds, rebuilds or drops building `index`'s mound mesh to match its mound now. */
  private sync(index: number): void {
    const b = this.destruction.buildings[index];
    if (!b) return;
    const m = this.destruction.mound(b);
    const key = m ? `${m.x},${m.y},${m.z},${m.hx},${m.hz},${m.h}` : '';
    const had = this.meshes.get(index);
    if ((had?.key ?? '') === key) return;
    if (had) {
      this.group.remove(had.mesh);
      had.mesh.geometry.dispose();
      this.meshes.delete(index);
    }
    if (!m) return;
    const mesh = new THREE.Mesh(moundGeometry(m, index), this.material);
    mesh.name = `mound:${b.id}`;
    // The geometry stands on y 0; a tower's mound sits on its first destructible floor.
    mesh.position.y = m.y;
    mesh.receiveShadow = true;
    this.group.add(mesh);
    this.meshes.set(index, { key, mesh });
  }

  get count(): number {
    return this.meshes.size;
  }

  dispose(): void {
    for (const { mesh } of this.meshes.values()) mesh.geometry.dispose();
    this.meshes.clear();
    this.group.clear();
  }
}

/**
 * The drawn mound: the collision hull's foot and top (moundHull), its top broken into a lumpy grid, plus broken
 * pieces of wall and slab strewn over it. Seeded by the building, so every client draws the same heap. Planar UVs
 * on the debris material's stucco.
 */
export function moundGeometry(m: Mound, seed: number): THREE.BufferGeometry {
  const rng = createRng(seed * 7919 + 17);
  const pos: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  /** Each face its own shade of broken plaster, brick dust and concrete, so the heap reads as rubble, not a plinth. */
  const shade = (): number[] => {
    const k = 0.55 + rng.next() * 0.45;
    const warm = rng.next() < 0.25 ? 1.12 : 1;
    return [k * warm, k, k / warm];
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
  const hull = moundHull(m);
  const corner = (i: number): number[] => [hull[i * 3]! + m.x, hull[i * 3 + 1]!, hull[i * 3 + 2]! + m.z];
  // The top: a grid whose inner points wander up and down; its rim stays on the hull's top edge.
  const nx = Math.max(2, Math.min(16, Math.round(m.hx * 1.5)));
  const nz = Math.max(2, Math.min(16, Math.round(m.hz * 1.5)));
  const grid: number[][][] = [];
  for (let i = 0; i <= nx; i++) {
    const row: number[][] = [];
    for (let k = 0; k <= nz; k++) {
      const rim = i === 0 || k === 0 || i === nx || k === nz;
      const x = m.x - m.hx + (2 * m.hx * i) / nx;
      const z = m.z - m.hz + (2 * m.hz * k) / nz;
      row.push([x, m.h + (rim ? 0 : (rng.next() - 0.35) * 2 * LUMPS), z]);
    }
    grid.push(row);
  }
  for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) quad(grid[i]![k]!, grid[i]![k + 1]!, grid[i + 1]![k + 1]!, grid[i + 1]![k]!);
  // The sides, from the foot to the top's edge (corners 0-3 the foot, 4-7 the top, counter-clockwise from -x -z).
  for (let s = 0; s < 4; s++) {
    const a = s;
    const b = (s + 1) % 4;
    quad(corner(b), corner(a), corner(a + 4), corner(b + 4));
  }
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
    const s = shade();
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
