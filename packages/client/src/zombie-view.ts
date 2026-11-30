import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ZOMBIE_ZONE } from '@game/shared';

/** Metres from the marker inside which it is drawn. */
const VISIBLE_WITHIN = 160;

/**
 * Zombie Survival's start marker: a green ring on the road and a tall column of light at the plaza crossing, so
 * the place reads from down the street. One merged mesh, one draw call, built once and never moved.
 */
export class ZombieView {
  readonly group = new THREE.Group();
  private readonly geometry: THREE.BufferGeometry;
  private readonly material: THREE.MeshBasicNodeMaterial;

  constructor() {
    this.group.name = 'zombie-survival';
    const ring = new THREE.RingGeometry(ZOMBIE_ZONE.radius - 1.1, ZOMBIE_ZONE.radius, 40).rotateX(-Math.PI / 2).translate(0, 0.2, 0);
    const column = new THREE.CylinderGeometry(0.3, 0.3, 12, 10).translate(0, 6, 0);
    this.geometry = mergeGeometries([ring, column])!;
    ring.dispose();
    column.dispose();
    this.material = new THREE.MeshBasicNodeMaterial({ color: 0x7ddc3c, transparent: true, opacity: 0.7, depthWrite: false, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(this.geometry, this.material);
    mesh.position.set(ZOMBIE_ZONE.x, 0, ZOMBIE_ZONE.z);
    this.group.add(mesh);
  }

  /** The marker is only drawn within sight of it, so it costs a draw call only near Harbor Key's plaza. */
  update(x: number, z: number): void {
    this.group.visible = Math.hypot(x - ZOMBIE_ZONE.x, z - ZOMBIE_ZONE.z) < VISIBLE_WITHIN;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    this.group.removeFromParent();
  }
}
