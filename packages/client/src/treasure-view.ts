import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TreasureKind, type Treasure } from '@game/shared';

const box = (w: number, h: number, d: number, x: number, y: number, z: number): THREE.BufferGeometry => new THREE.BoxGeometry(w, h, d).translate(x, y, z);

/** Geometry for each kind, split by material: wood, brass and gold. A chest's lid is cracked open so the gold shows. */
function parts(kind: number): { wood: THREE.BufferGeometry[]; brass: THREE.BufferGeometry[]; gold: THREE.BufferGeometry[]; black: THREE.BufferGeometry[] } {
  const wood: THREE.BufferGeometry[] = [];
  const brass: THREE.BufferGeometry[] = [];
  const gold: THREE.BufferGeometry[] = [];
  const black: THREE.BufferGeometry[] = [];
  if (kind === TreasureKind.CaveStash) {
    // The smuggler's stash: a big strapped crate, cracked open on bundled gold, with a hard gun case laid beside it.
    const [w, h, d] = [1.0, 0.55, 0.7];
    wood.push(box(w, h, d, 0, h / 2, 0));
    wood.push(new THREE.BoxGeometry(w, 0.08, d).translate(0, 0.04, d / 2).rotateX(-0.75).translate(0, h, -d / 2));
    for (const x of [-w * 0.36, 0, w * 0.36]) brass.push(box(0.05, h + 0.01, d + 0.01, x, h / 2, 0));
    gold.push(box(w * 0.88, 0.07, d * 0.82, 0, h + 0.02, 0));
    gold.push(box(0.26, 0.08, 0.12, 0.62, 0.04, 0.3), box(0.26, 0.08, 0.12, 0.7, 0.04, 0.48), box(0.12, 0.08, 0.26, 0.66, 0.12, 0.39));
    black.push(box(1.15, 0.14, 0.38, -0.05, 0.07, 0.62));
    brass.push(box(0.06, 0.04, 0.03, -0.35, 0.1, 0.82), box(0.06, 0.04, 0.03, 0.25, 0.1, 0.82));
    return { wood, brass, gold, black };
  }
  if (kind === TreasureKind.ScavengerCache) {
    // A scavenger's cache in the Sunbreak Caves: an old ammunition crate pushed against the wall, its lid off and leant
    // beside it, cash and coins inside, a black dry-bag and a hurricane lantern by it.
    const [w, h, d] = [0.8, 0.42, 0.46];
    wood.push(box(w, h, d, 0, h / 2, 0));
    wood.push(new THREE.BoxGeometry(w, 0.05, d).rotateX(1.2).translate(0, 0.2, -d / 2 - 0.16));
    for (const x of [-w * 0.4, w * 0.4]) brass.push(box(0.05, 0.06, d + 0.02, x, h * 0.75, 0));
    gold.push(box(w * 0.86, 0.06, d * 0.8, 0, h - 0.02, 0));
    black.push(new THREE.CylinderGeometry(0.16, 0.18, 0.5, 10).translate(0.62, 0.25, 0.08));
    brass.push(new THREE.CylinderGeometry(0.07, 0.08, 0.22, 8).translate(-0.6, 0.11, 0.12), new THREE.TorusGeometry(0.06, 0.008, 4, 10).translate(-0.6, 0.27, 0.12));
    return { wood, brass, gold, black };
  }
  if (kind === TreasureKind.CaveFind) {
    // A diver's lost dry-bag, burst open on coins.
    black.push(new THREE.CylinderGeometry(0.13, 0.15, 0.42, 10).rotateZ(Math.PI / 2).translate(0, 0.14, 0));
    gold.push(box(0.3, 0.04, 0.2, 0.3, 0.02, 0.06));
    return { wood, brass, gold, black };
  }
  if (kind === TreasureKind.Gold) {
    // A stack of three ingots, the top one across the others.
    gold.push(box(0.26, 0.08, 0.12, -0.07, 0.04, 0), box(0.26, 0.08, 0.12, 0.07, 0.04, 0.0));
    gold.push(box(0.12, 0.08, 0.26, 0, 0.12, 0));
    return { wood, brass, gold, black };
  }
  const [w, h, d] = kind === TreasureKind.Jewels ? [0.34, 0.18, 0.24] : [0.62, 0.34, 0.42];
  wood.push(box(w, h, d, 0, h / 2, 0));
  // Lid hinged at the back, tipped open about 35°.
  const lid = new THREE.BoxGeometry(w, h * 0.32, d).translate(0, h * 0.16, d / 2).rotateX(-0.6).translate(0, h, -d / 2);
  wood.push(lid);
  // Brass bands round the body and a lock plate.
  for (const x of [-w * 0.32, w * 0.32]) brass.push(box(0.04, h + 0.01, d + 0.01, x, h / 2, 0));
  brass.push(box(0.08, 0.1, 0.02, 0, h * 0.7, d / 2 + 0.01));
  // What's inside, heaped just above the rim.
  gold.push(box(w * 0.86, 0.05, d * 0.8, 0, h + 0.01, 0));
  return { wood, brass, gold, black };
}

/**
 * The reef's treasure: an open chest of coins, a small jewellery box, or a stack of gold bars on the seabed,
 * each with a slow golden glint so a diver can pick it out of the murk. Geometry and materials are shared
 * by every cache of a kind; the server's list is matched each snapshot.
 */
export class TreasureView {
  readonly group = new THREE.Group();
  private readonly kinds: THREE.Group[] = [];
  private readonly items = new Map<number, THREE.Object3D>();
  private readonly materials: THREE.Material[];
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly glint: THREE.MeshStandardNodeMaterial;
  private time = 0;

  constructor() {
    this.group.name = 'reef-treasure';
    const wood = new THREE.MeshStandardNodeMaterial({ color: 0x5a3a22, roughness: 0.85 });
    const brass = new THREE.MeshStandardNodeMaterial({ color: 0xb08a3e, roughness: 0.45, metalness: 0.8 });
    this.glint = new THREE.MeshStandardNodeMaterial({ color: 0xf2c14e, roughness: 0.25, metalness: 1, emissive: 0xffc94a, emissiveIntensity: 0.4 });
    const black = new THREE.MeshStandardNodeMaterial({ color: 0x1c1d20, roughness: 0.6 });
    this.materials = [wood, brass, this.glint, black];
    for (const kind of [TreasureKind.Coins, TreasureKind.Jewels, TreasureKind.Gold, TreasureKind.CaveStash, TreasureKind.CaveFind, TreasureKind.ScavengerCache]) {
      const g = new THREE.Group();
      const p = parts(kind);
      for (const [geos, mat] of [[p.wood, wood], [p.brass, brass], [p.gold, this.glint], [p.black, black]] as const) {
        if (!geos.length) continue;
        const merged = mergeGeometries(geos, false)!;
        for (const geo of geos) geo.dispose();
        this.geometries.push(merged);
        g.add(new THREE.Mesh(merged, mat));
      }
      this.kinds.push(g);
    }
  }

  /** The cache ids drawn now, for tests. */
  get ids(): number[] {
    return [...this.items.keys()];
  }

  /** Matches the drawn caches to the server's list. */
  sync(treasures: readonly Treasure[]): void {
    const live = new Set<number>();
    for (const t of treasures) {
      live.add(t.id);
      if (this.items.has(t.id)) continue;
      const item = this.kinds[t.kind]?.clone() ?? this.kinds[0]!.clone();
      item.position.set(t.x, t.y, t.z);
      // Settled at an angle of its own, the same on every client.
      item.rotation.y = ((t.id * 2.399) % (Math.PI * 2)) - Math.PI;
      this.group.add(item);
      this.items.set(t.id, item);
    }
    for (const [id, item] of this.items) {
      if (live.has(id)) continue;
      item.removeFromParent();
      this.items.delete(id);
    }
  }

  update(dt: number): void {
    this.time += dt;
    // A slow glint, catching the light every few seconds.
    this.glint.emissiveIntensity = 0.35 + 0.45 * Math.max(0, Math.sin(this.time * 1.7)) ** 6;
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    this.items.clear();
  }
}
