import * as THREE from 'three/webgpu';
import { float, mix, mx_noise_float, normalWorld, positionWorld, smoothstep, vec3 } from 'three/tsl';
import { createRng, wallRocks, type WallRock } from '@game/shared';
import { causticLight, throughWater } from './water-light';

/** Rocks are drawn only within this far (m) of the camera (the murk hides them well before). */
const DRAW_RANGE = 85;
/** The camera moves this far (m) before the drawn set is picked again. */
const REPICK = 8;

/** A lumpy rock: an icosahedron pushed in and out by seeded noise, then flattened a little on its underside. */
export function rockGeometry(seed = 7): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(0.5, 1);
  const rng = createRng(seed);
  const pos = g.attributes.position as THREE.BufferAttribute;
  // Merge coincident vertices' displacement so the faces stay closed: one offset per distinct position.
  const bumps = new Map<string, number>();
  for (let i = 0; i < pos.count; i++) {
    const key = `${pos.getX(i).toFixed(4)},${pos.getY(i).toFixed(4)},${pos.getZ(i).toFixed(4)}`;
    let k = bumps.get(key);
    if (k === undefined) bumps.set(key, (k = 0.62 + rng.next() * 0.7));
    const y = pos.getY(i);
    pos.setXYZ(i, pos.getX(i) * k, (y < -0.2 ? -0.2 + (y + 0.2) * 0.4 : y) * k, pos.getZ(i) * k);
  }
  g.deleteAttribute('uv');
  g.computeVertexNormals();
  return g;
}

/**
 * The drop-off's rocks, drawn as one instanced mesh of the ones near the camera (picked again as it moves), in a
 * pale limestone mottled darker in the cracks and green-brown with algae on top, lit through the water like the sand.
 */
export class DropOffRocks {
  readonly mesh: THREE.InstancedMesh;
  private readonly rocks: WallRock[];
  private readonly matrices: THREE.Matrix4[];
  private readonly material: THREE.MeshStandardNodeMaterial;
  private last = new THREE.Vector2(Infinity, Infinity);

  constructor(rocks: WallRock[] = wallRocks(), capacity = 1200) {
    this.rocks = rocks;
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    this.matrices = rocks.map((r) => new THREE.Matrix4().compose(new THREE.Vector3(r.x, r.y, r.z), q.setFromEuler(e.set(r.tilt, r.yaw, r.tilt * 0.6, 'YXZ')), new THREE.Vector3(r.sx, r.sy, r.sz)));
    this.material = rockMaterial();
    this.mesh = new THREE.InstancedMesh(rockGeometry(), this.material, Math.min(capacity, rocks.length));
    this.mesh.name = 'drop-off rocks';
    this.mesh.count = 0;
    // The set changes as the camera moves; the bound would have to follow it.
    this.mesh.frustumCulled = false;
  }

  /** Picks the rocks within DRAW_RANGE of (x, z), nearest first if there are more than the mesh holds. */
  update(x: number, z: number): void {
    if (Math.hypot(x - this.last.x, z - this.last.y) < REPICK) return;
    this.last.set(x, z);
    const range = DRAW_RANGE + REPICK;
    const near: [number, number][] = [];
    for (let i = 0; i < this.rocks.length; i++) {
      const r = this.rocks[i]!;
      const d = Math.hypot(r.x - x, r.z - z);
      if (d < range) near.push([d, i]);
    }
    const cap = this.mesh.instanceMatrix.count;
    if (near.length > cap) near.sort((a, b) => a[0] - b[0]);
    const n = Math.min(cap, near.length);
    for (let k = 0; k < n; k++) this.mesh.setMatrixAt(k, this.matrices[near[k]![1]]!);
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
    this.mesh.dispose();
  }
}

function rockMaterial(): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.92, metalness: 0 });
  const p = positionWorld;
  // Weathered limestone: mottled at two scales, with dark pitting in the cracks.
  const mottle = mx_noise_float(p.mul(0.35)).mul(0.5).add(mx_noise_float(p.mul(1.7)).mul(0.25));
  const pits = smoothstep(0.35, 0.6, mx_noise_float(p.mul(3.1)).abs());
  const stone = mix(vec3(0.34, 0.32, 0.27), vec3(0.2, 0.2, 0.17), mottle.add(0.5).clamp(0, 1)).mul(float(1).sub(pits.mul(0.35)));
  // Algae and encrusting growth on the faces that look up.
  const up = smoothstep(0.35, 0.85, normalWorld.y);
  const growth = mix(vec3(0.24, 0.27, 0.15), vec3(0.32, 0.25, 0.17), smoothstep(-0.2, 0.3, mx_noise_float(p.mul(0.6).add(11))));
  const color = mix(stone, growth, up.mul(0.85));
  m.colorNode = throughWater(color);
  m.emissiveNode = causticLight(1.2).mul(color).mul(up.mul(0.7).add(0.3));
  return m;
}
