import * as THREE from 'three/webgpu';

/**
 * The heist bag on a robber's back, for every carrier the bank reports (yourself included), so a getaway reads at a
 * glance. One small mesh per carrier, parented to their avatar; at most a handful exist at once.
 */
export class HeistBags {
  private body = new THREE.CapsuleGeometry(0.13, 0.26, 4, 10).rotateZ(Math.PI / 2).scale(1, 1, 0.75);
  private mat = new THREE.MeshStandardNodeMaterial({ color: 0x23262a, roughness: 0.9 });
  private bags = new Map<number, THREE.Mesh>();

  /** `carriers` is the bank's list; `avatar(id)` is the drawn person, or undefined when they aren't drawn. */
  sync(carriers: readonly { id: number }[], avatar: (id: number) => THREE.Object3D | undefined): void {
    const keep = new Set<number>();
    for (const c of carriers) {
      const parent = avatar(c.id);
      if (!parent) continue;
      keep.add(c.id);
      let bag = this.bags.get(c.id);
      if (!bag) {
        bag = new THREE.Mesh(this.body, this.mat);
        bag.castShadow = true;
        // On the back, between the shoulders. The avatar faces -Z, so its back is +Z.
        bag.position.set(0, 1.15, 0.17);
        this.bags.set(c.id, bag);
      }
      if (bag.parent !== parent) parent.add(bag);
    }
    for (const [id, bag] of this.bags) {
      if (keep.has(id)) continue;
      bag.removeFromParent();
      this.bags.delete(id);
    }
  }

  get count(): number {
    return this.bags.size;
  }

  dispose(): void {
    for (const bag of this.bags.values()) bag.removeFromParent();
    this.bags.clear();
    this.body.dispose();
    this.mat.dispose();
  }
}
