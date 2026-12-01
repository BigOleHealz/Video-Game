import * as THREE from 'three/webgpu';
import { BARS } from '@game/shared';

/**
 * The drink in hand while someone is served (the snapshot's drinking flag): a tumbler of whisky that slides along the
 * counter into their right hand, then follows the hand up to the mouth while the drinking clip plays. It is placed in
 * the world each frame from the hand bone (so no bone-scale surprises) and leans toward the head when the hand is raised.
 * At most one small group per person drinking, made on demand and dropped when they are done.
 */

/** Seconds the glass takes to slide from the counter to the hand. */
const SLIDE = 0.7;
/** Where in the hand it sits: a little out from the wrist, up. */
const IN_HAND = 0.09;

interface Glass {
  group: THREE.Group;
  from: THREE.Vector3;
  t: number;
  avatar: THREE.Object3D;
}

const v = { hand: new THREE.Vector3(), head: new THREE.Vector3(), lean: new THREE.Vector3(), up: new THREE.Vector3(0, 1, 0), at: new THREE.Vector3(), q: new THREE.Quaternion() };

export class DrinkView {
  private readonly glasses = new Map<number, Glass>();
  private readonly tumbler = new THREE.CylinderGeometry(0.036, 0.028, 0.11, 14, 1, true);
  private readonly base = new THREE.CylinderGeometry(0.028, 0.028, 0.012, 14).translate(0, -0.055, 0);
  private readonly liquid = new THREE.CylinderGeometry(0.032, 0.0275, 0.062, 14).translate(0, -0.022, 0);
  private readonly glass = new THREE.MeshStandardNodeMaterial({ color: 0xdfeef2, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.4, side: THREE.DoubleSide, depthWrite: false });
  private readonly whisky = new THREE.MeshStandardNodeMaterial({ color: 0xc9781c, roughness: 0.2, metalness: 0 });

  constructor(private readonly parent: THREE.Object3D) {}

  /** Who has a glass now, for tests. */
  get holders(): number {
    return this.glasses.size;
  }

  /** Each frame after the clips run: show `avatar`'s glass while `drinking`, take it away otherwise. */
  update(id: number, avatar: THREE.Object3D, drinking: boolean, dt: number): void {
    let g = this.glasses.get(id);
    if (g && (!drinking || g.avatar !== avatar)) {
      this.remove(id);
      g = undefined;
    }
    if (!drinking) return;
    const hand = avatar.getObjectByName('Bip01_R_Hand');
    const head = avatar.getObjectByName('Bip01_Head');
    if (!hand || !head || !avatar.visible) return;
    avatar.updateMatrixWorld(true);
    hand.getWorldPosition(v.hand);
    head.getWorldPosition(v.head);
    if (!g) {
      // Served: the glass starts on the nearest bar's counter.
      const bar = BARS.reduce((best, b) => (Math.hypot(b.counter.x - v.hand.x, b.counter.z - v.hand.z) < Math.hypot(best.counter.x - v.hand.x, best.counter.z - v.hand.z) ? b : best));
      const group = new THREE.Group();
      group.add(new THREE.Mesh(this.tumbler, this.glass), new THREE.Mesh(this.base, this.glass), new THREE.Mesh(this.liquid, this.whisky));
      group.scale.setScalar(1.3);
      this.parent.add(group);
      g = { group, from: new THREE.Vector3(bar.counter.x, bar.counter.y + 0.055, bar.counter.z), t: 0, avatar };
      this.glasses.set(id, g);
    }
    g.t += dt;
    // In the hand: a little above it, and leaning toward the head as the hand comes up.
    const raise = Math.max(0, Math.min(1, (v.hand.y - (avatar.position.y + 1.1)) / 0.35));
    v.lean.set(v.head.x - v.hand.x, 0, v.head.z - v.hand.z);
    if (v.lean.lengthSq() > 1e-6) v.lean.normalize();
    const tilt = raise * 1.0;
    v.at.copy(v.hand);
    v.at.y += IN_HAND * Math.cos(tilt);
    v.at.addScaledVector(v.lean, IN_HAND * Math.sin(tilt));
    const k = Math.min(1, g.t / SLIDE);
    const ease = k * k * (3 - 2 * k);
    g.group.position.copy(g.from).lerp(v.at, ease);
    v.lean.multiplyScalar(Math.sin(tilt)).y = Math.cos(tilt);
    g.group.quaternion.copy(v.q.setFromUnitVectors(v.up, v.lean.normalize()));
  }

  remove(id: number): void {
    const g = this.glasses.get(id);
    if (!g) return;
    g.group.removeFromParent();
    this.glasses.delete(id);
  }

  dispose(): void {
    for (const id of [...this.glasses.keys()]) this.remove(id);
    for (const geo of [this.tumbler, this.base, this.liquid]) geo.dispose();
    this.glass.dispose();
    this.whisky.dispose();
  }
}
