import * as THREE from 'three/webgpu';

const MAX = 64;
const LIFE = 0.12;

/** Bullet tracers: short-lived bright streaks in one LineSegments draw call, faded by vertex colour. */
export class Tracers {
  readonly mesh: THREE.LineSegments;
  private positions = new Float32Array(MAX * 6);
  private colors = new Float32Array(MAX * 6);
  private age = new Float32Array(MAX).fill(LIFE);
  private next = 0;
  private geometry = new THREE.BufferGeometry();
  private material = new THREE.LineBasicNodeMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });

  constructor() {
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('color', new THREE.BufferAttribute(this.colors, 3).setUsage(THREE.DynamicDrawUsage));
    this.mesh = new THREE.LineSegments(this.geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.name = 'tracers';
  }

  /** A streak from `from` to `to`. The first metre is skipped so it reads as leaving the muzzle, not the face. */
  add(from: readonly number[], to: readonly number[]): void {
    const i = this.next;
    this.next = (this.next + 1) % MAX;
    const d = Math.hypot(to[0]! - from[0]!, to[1]! - from[1]!, to[2]! - from[2]!) || 1;
    const k = Math.min(1, 1 / d);
    for (let a = 0; a < 3; a++) {
      this.positions[i * 6 + a] = from[a]! + (to[a]! - from[a]!) * k;
      this.positions[i * 6 + 3 + a] = to[a]!;
    }
    this.age[i] = 0;
  }

  update(dt: number): void {
    for (let i = 0; i < MAX; i++) {
      this.age[i] = Math.min(LIFE, this.age[i]! + dt);
      const f = 1 - this.age[i]! / LIFE;
      // Warm white, brighter at the far end so the streak points where it went.
      this.colors.set([f * 0.6, f * 0.5, f * 0.3, f, f * 0.9, f * 0.7], i * 6);
    }
    this.geometry.attributes.position!.needsUpdate = true;
    this.geometry.attributes.color!.needsUpdate = true;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
