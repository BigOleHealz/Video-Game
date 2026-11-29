import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Pose } from '@game/shared';

const POLE_HEIGHT = 7;
const ARM = 1.6;
/** Candela at full night. Tuned by eye against the AgX exposure in world.ts. */
const LAMP_CANDELA = 450;

/**
 * Street lamps: instanced posts and heads, plus a small fixed pool of real spot lights that
 * follows the camera at night. The pool never changes size, so shaders don't recompile when
 * lights move between lamps.
 */
export class StreetLights {
  readonly group = new THREE.Group();
  private posts: THREE.InstancedMesh;
  private heads: THREE.InstancedMesh;
  private headMaterial: THREE.MeshStandardNodeMaterial;
  private pool: THREE.SpotLight[] = [];
  /** World position of each lamp's bulb. */
  private bulbs: THREE.Vector3[];
  private night = 0;

  constructor(lamps: Pose[], poolSize: number, castShadows: boolean) {
    const pole = new THREE.CylinderGeometry(0.07, 0.1, POLE_HEIGHT, 8).translate(0, POLE_HEIGHT / 2, 0);
    const arm = new THREE.BoxGeometry(0.08, 0.08, ARM).translate(0, POLE_HEIGHT - 0.1, -ARM / 2);
    const postGeometry = mergeGeometries([pole, arm])!;
    pole.dispose();
    arm.dispose();
    const headGeometry = new THREE.BoxGeometry(0.35, 0.12, 0.6).translate(0, POLE_HEIGHT - 0.2, -ARM + 0.1);
    const postMaterial = new THREE.MeshStandardNodeMaterial({ color: 0x4a4d50, roughness: 0.5, metalness: 0.8 });
    this.headMaterial = new THREE.MeshStandardNodeMaterial({ color: 0x222222, roughness: 0.4, emissive: 0xffc48a, emissiveIntensity: 0 });
    this.posts = new THREE.InstancedMesh(postGeometry, postMaterial, lamps.length);
    this.heads = new THREE.InstancedMesh(headGeometry, this.headMaterial, lamps.length);
    this.posts.castShadow = castShadows;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const one = new THREE.Vector3(1, 1, 1);
    this.bulbs = lamps.map((lamp, i) => {
      q.setFromAxisAngle(up, lamp.yaw);
      m.compose(new THREE.Vector3(lamp.x, 0, lamp.z), q, one);
      this.posts.setMatrixAt(i, m);
      this.heads.setMatrixAt(i, m);
      return new THREE.Vector3(0, POLE_HEIGHT - 0.3, -ARM + 0.1).applyQuaternion(q).add(new THREE.Vector3(lamp.x, 0, lamp.z));
    });
    this.group.add(this.posts, this.heads);

    for (let i = 0; i < Math.min(poolSize, lamps.length); i++) {
      const light = new THREE.SpotLight(0xffc48a, 0, 30, 1.1, 1, 2);
      light.castShadow = false;
      light.visible = false;
      this.group.add(light, light.target);
      this.pool.push(light);
    }
  }

  /** night: 0 by day, 1 at full dark. Lamps fade in at dusk. */
  setNight(night: number): void {
    this.night = night;
    this.headMaterial.emissiveIntensity = 6 * night;
  }

  /** Moves the light pool onto the lamps nearest the camera. Cheap; call every frame. */
  update(focus: THREE.Vector3): void {
    const intensity = LAMP_CANDELA * this.night;
    // By day the pool is switched off entirely, so shaders don't pay for it. That costs one
    // shader rebuild at dusk and dawn, which is cheaper than four idle lights all day.
    const on = intensity > 0;
    for (const light of this.pool) light.visible = on;
    if (!on) return;
    const order = this.bulbs
      .map((b, i) => ({ i, d: (b.x - focus.x) ** 2 + (b.z - focus.z) ** 2 }))
      .sort((a, b) => a.d - b.d);
    // The first lamp outside the pool sets the edge; pool lights fade out as they near it, so handoffs don't pop.
    const edge = Math.sqrt(order[this.pool.length]?.d ?? Infinity);
    this.pool.forEach((light, k) => {
      const { i, d } = order[k]!;
      const bulb = this.bulbs[i]!;
      light.position.copy(bulb);
      light.target.position.set(bulb.x, 0, bulb.z);
      light.intensity = intensity * Math.min(1, Math.max(0, (edge - Math.sqrt(d)) / 8));
    });
  }

  dispose(): void {
    this.posts.geometry.dispose();
    (this.posts.material as THREE.Material).dispose();
    this.heads.geometry.dispose();
    this.headMaterial.dispose();
    this.posts.dispose();
    this.heads.dispose();
    for (const light of this.pool) light.dispose();
  }
}
