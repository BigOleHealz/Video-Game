import * as THREE from 'three/webgpu';
import { WATER_LEVEL, weaponBit, type WeaponPickup } from '@game/shared';

/** Something that builds a weapon's meshes (the Weapons cache), so pickups share geometry with the guns in hand. */
export interface WeaponModels {
  model(weapon: number): THREE.Group;
}

interface Item {
  root: THREE.Group;
  weapon: number;
  /** The weapon's meshes: empty until a weapon that loads from a file (the carbine, the shotgun) has arrived. */
  model: THREE.Group;
}

/**
 * Weapons lying on the ground. Each lies on its side on the pavement, with a faint pulsing ring
 * round it so it can be found at a glance (and at night). Everything is shared: one ring geometry
 * and material, the weapons' own geometry.
 */
export class PickupsView {
  readonly group = new THREE.Group();
  private items = new Map<number, Item>();
  private ring = new THREE.RingGeometry(0.55, 0.7, 40).rotateX(-Math.PI / 2);
  private ringMaterial = new THREE.MeshBasicNodeMaterial({ color: 0xffe3a8, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending });
  private time = 0;

  /** A weapon that arrived under the surface (lost over the bay): where it went in. */
  onSplash: ((x: number, z: number) => void) | null = null;

  constructor(private models: WeaponModels) {
    this.group.name = 'weapon-pickups';
  }

  /**
   * Matches the drawn set to the server's list. Weapons the player already carries (`owned`, the snapshot's bit set) aren't
   * drawn: walking over one does nothing, and a launcher lying there that you can't take reads as a bug.
   */
  sync(pickups: readonly WeaponPickup[], owned = 0): void {
    const live = new Set<number>();
    for (const k of pickups) {
      if (owned & weaponBit(k.weapon)) continue;
      live.add(k.id);
      let item = this.items.get(k.id);
      if (item && item.weapon !== k.weapon) {
        this.drop(k.id);
        item = undefined;
      }
      if (!item) {
        const root = new THREE.Group();
        const model = this.models.model(k.weapon);
        // On its side, a little off the kerb line, at a rest angle that varies by pickup.
        model.rotation.set(0, 0, Math.PI / 2);
        model.position.y = 0.04;
        const holder = new THREE.Group();
        holder.rotation.y = (k.id * 2.399) % (Math.PI * 2);
        holder.add(model);
        const ring = new THREE.Mesh(this.ring, this.ringMaterial);
        ring.position.y = 0.02;
        ring.renderOrder = 1;
        root.add(holder, ring);
        this.group.add(root);
        item = { root, weapon: k.weapon, model };
        this.items.set(k.id, item);
        if (k.y < WATER_LEVEL) this.onSplash?.(k.x, k.z);
      }
      if (item.model.children.length === 0) {
        // The gun model may not have loaded yet (no children): add() with nothing logs an error every snapshot.
        const parts = this.models.model(k.weapon).children;
        if (parts.length) item.model.add(...parts);
      }
      item.root.position.set(k.x, k.y, k.z);
    }
    for (const id of [...this.items.keys()]) if (!live.has(id)) this.drop(id);
  }

  update(dt: number): void {
    this.time += dt;
    // One shared material: pulse it as a whole.
    this.ringMaterial.opacity = 0.22 + 0.16 * (0.5 + 0.5 * Math.sin(this.time * 3));
  }

  /** Pickup weapon ids, for tests. */
  get ids(): number[] {
    return [...this.items.keys()];
  }

  private drop(id: number): void {
    const item = this.items.get(id);
    if (!item) return;
    this.group.remove(item.root);
    this.items.delete(id);
  }

  dispose(): void {
    for (const id of [...this.items.keys()]) this.drop(id);
    this.ring.dispose();
    this.ringMaterial.dispose();
  }
}
