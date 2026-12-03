import * as THREE from 'three/webgpu';
import { clamp, float, instancedBufferAttribute, mx_noise_float, positionWorld, smoothstep } from 'three/tsl';
import { FIRE_FULL_TICKS, FIRE_OUT_TICKS, type Destruction, type FireCells } from '@game/shared';

/** Soot shells drawn at most (every chunk of the burnt rooms, the city's worst case and some). */
const MAX_SHELLS = 6000;
/** How far (m) a shell stands off its chunk's faces. */
const OFF = 0.02;
/** Soot at its blackest, 0..1 of covering. */
const MOST = 0.85;

/**
 * Soot on burnt rooms: each standing chunk of a room that has burnt (or burns past catching) gets a shell a hair
 * bigger than it, dark and patchy (world-space noise, so neighbouring panels' stains run on), blackening as the room's
 * fire dies down, inside and out (its windows go dark). One instanced draw for the whole city, only while anything is sooted; no lights. A chunk
 * that falls takes its shell with it; a rebuild clears them.
 */
export class SootView {
  readonly mesh: THREE.InstancedMesh;
  private geometry = new THREE.BoxGeometry(1, 1, 1);
  private material: THREE.MeshBasicNodeMaterial;
  private amount = new THREE.InstancedBufferAttribute(new Float32Array(MAX_SHELLS), 1).setUsage(THREE.DynamicDrawUsage);
  private m = new THREE.Matrix4();
  private p = new THREE.Vector3();
  private s = new THREE.Vector3();
  private q = new THREE.Quaternion();
  private key = '';

  constructor(
    private readonly cells: FireCells,
    private readonly destruction: Pick<Destruction, 'chunks' | 'isAlive'>,
  ) {
    const amount = instancedBufferAttribute(this.amount, 'float' as const) as unknown as ReturnType<typeof float>;
    // Patchy: big blotches with finer grain, heaviest low on a wall and over the openings is left to the noise.
    const n1 = mx_noise_float(positionWorld.mul(0.45)).mul(0.5).add(0.5);
    const n2 = mx_noise_float(positionWorld.mul(2.1).add(7)).mul(0.5).add(0.5);
    const patch = smoothstep(0.25, 0.75, n1.mul(0.7).add(n2.mul(0.3)));
    this.material = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, color: 0x0d0b09 });
    this.material.opacityNode = clamp(amount.mul(patch.mul(0.4).add(0.6)), 0, 1).mul(MOST);
    this.mesh = new THREE.InstancedMesh(this.geometry, this.material, MAX_SHELLS);
    this.mesh.name = 'soot';
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  }

  /**
   * Lays the shells for the rooms lit at these ticks (`lit`) and the burnt-out ones (`burnt`) as of `tick`. Cheap to
   * call often: it rebuilds only when something changed (a room's soot stepping on, a chunk falling).
   */
  update(lit: ReadonlyMap<number, number>, burnt: ReadonlySet<number>, tick: number, fallen: number): void {
    const rooms: [number, number][] = [];
    for (const [cell, at] of lit) {
      // From when the room's fire starts dying (so the blaze shows through the windows) to burnt out.
      const soot = Math.min(1, Math.max(0, (tick - at - FIRE_FULL_TICKS) / (FIRE_OUT_TICKS - FIRE_FULL_TICKS)));
      // In twentieths: the shells are laid again only when a room darkens a step.
      if (soot > 0) rooms.push([cell, Math.round(soot * 20) / 20]);
    }
    for (const cell of burnt) rooms.push([cell, 1]);
    const key = `${fallen}|${rooms.map((r) => `${r[0]}:${r[1]}`).join(',')}`;
    if (key === this.key) return;
    this.key = key;
    let n = 0;
    for (const [cell, soot] of rooms) {
      for (const id of this.cells.cells[cell]!.chunks) {
        if (n >= MAX_SHELLS) break;
        if (!this.destruction.isAlive(id)) continue;
        const c = this.destruction.chunks[id]!;
        this.m.compose(this.p.set(c.x, c.y, c.z), this.q, this.s.set(2 * c.hx + 2 * OFF, 2 * c.hy + 2 * OFF, 2 * c.hz + 2 * OFF));
        this.mesh.setMatrixAt(n, this.m);
        this.amount.setX(n, soot);
        n++;
      }
    }
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    if (!n) return;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.amount.needsUpdate = true;
  }

  /** How many shells are laid. */
  get count(): number {
    return this.mesh.count;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.dispose();
    this.geometry.dispose();
    this.material.dispose();
  }
}
