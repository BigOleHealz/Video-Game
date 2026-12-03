import * as THREE from 'three/webgpu';
import { float, mix, mx_noise_float, normalWorld, positionWorld, smoothstep, vec3 } from 'three/tsl';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { createRng, wallRocks, type WallRock } from '@game/shared';
import { causticLight, throughWater } from './water-light';

/** Rocks are drawn only within this far (m) of the camera (the murk hides them well before). */
const DRAW_RANGE = 85;
/** Nearer than this (m) rocks are drawn in full detail; past it in the coarse shape. */
const NEAR = 28;
/** The camera moves this far (m) before the drawn set is picked again. */
const REPICK = 8;

/**
 * A weathered boulder: a sphere pushed out in a few broad seeded lobes and dented by smaller ones (a smooth function of
 * direction, so both levels of detail have the same shape), flattened on its underside, with smooth normals.
 * `detail` 2 is about 320 triangles, 1 about 80.
 */
export function rockGeometry(seed = 7, detail = 2): THREE.BufferGeometry {
  const rng = createRng(seed);
  const lobes: { d: THREE.Vector3; a: number; p: number }[] = [];
  for (let i = 0; i < 18; i++) {
    const d = new THREE.Vector3(rng.next() - 0.5, rng.next() - 0.5, rng.next() - 0.5).normalize();
    // Broad bulges first, then smaller dents and knobs.
    lobes.push({ d, a: i < 4 ? 0.18 + rng.next() * 0.22 : (rng.next() - 0.6) * (i < 10 ? 0.24 : 0.14), p: i < 4 ? 2 + rng.next() * 2 : i < 10 ? 6 + rng.next() * 10 : 18 + rng.next() * 30 });
  }
  let g: THREE.BufferGeometry = new THREE.IcosahedronGeometry(0.5, detail);
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  g = mergeVertices(g);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const dir = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    dir.fromBufferAttribute(pos, i).normalize();
    let k = 0.78;
    for (const l of lobes) k += l.a * Math.max(0, dir.dot(l.d)) ** l.p;
    const x = dir.x * 0.5 * k;
    const y = dir.y * 0.5 * k;
    const z = dir.z * 0.5 * k;
    // Settled: the underside squashed nearly flat where it beds into the sand.
    pos.setXYZ(i, x, y < -0.15 ? -0.15 + (y + 0.15) * 0.3 : y, z);
  }
  g.computeVertexNormals();
  return g;
}

/** Lumps in two shapes, so neighbouring rocks don't look cast from one mould. */
const SHAPES = [7, 23];
/** Full-detail rocks per shape at most. */
const NEAR_CAP = 220;

/**
 * The seabed's rocks (the drop-off's wall and the outcrops on the open floor), drawn as an instanced mesh per shape of
 * the ones near the camera (picked again as it moves), in a pale limestone mottled darker in the cracks and
 * green-brown with algae on top, lit through the water like the sand.
 */
export class DropOffRocks {
  readonly group = new THREE.Group();
  private readonly meshes: THREE.InstancedMesh[];
  private readonly rocks: WallRock[];
  private readonly matrices: THREE.Matrix4[];
  private readonly material: THREE.MeshStandardNodeMaterial;
  private last = new THREE.Vector2(Infinity, Infinity);
  /** Rocks drawn at the last pick (for tests and the debug hook). */
  drawn = 0;

  constructor(rocks: WallRock[] = wallRocks(), capacity = 1600) {
    this.rocks = rocks;
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    this.matrices = rocks.map((r) => new THREE.Matrix4().compose(new THREE.Vector3(r.x, r.y, r.z), q.setFromEuler(e.set(r.tilt, r.yaw, r.tilt * 0.6, 'YXZ')), new THREE.Vector3(r.sx, r.sy, r.sz)));
    this.material = rockMaterial();
    const per = Math.ceil(Math.min(capacity, rocks.length) / SHAPES.length);
    // Per shape: the full-detail lump (few: only the near ones) and the coarse one.
    this.meshes = SHAPES.flatMap((seed, i) =>
      [2, 1].map((detail) => {
        const mesh = new THREE.InstancedMesh(rockGeometry(seed, detail), this.material, detail === 2 ? Math.min(per, NEAR_CAP) : per);
        mesh.name = `seabed rocks ${i} lod${2 - detail}`;
        mesh.count = 0;
        // The set changes as the camera moves; the bound would have to follow it.
        mesh.frustumCulled = false;
        this.group.add(mesh);
        return mesh;
      }),
    );
    this.group.name = 'seabed rocks';
  }

  /** Picks the rocks within DRAW_RANGE of (x, z), nearest first if there are more than the meshes hold. */
  update(x: number, z: number): void {
    if (Math.hypot(x - this.last.x, z - this.last.y) < REPICK) return;
    this.last.set(x, z);
    const range = DRAW_RANGE + REPICK;
    const near: [number, number][] = [];
    for (let i = 0; i < this.rocks.length; i++) {
      const r = this.rocks[i]!;
      const dx = r.x - x;
      const dz = r.z - z;
      if (Math.abs(dx) > range || Math.abs(dz) > range) continue;
      const d = Math.hypot(dx, dz);
      // Pebbles and rubble only close by: past 40 m the murk has them anyway.
      if (d < range && (d < 40 || Math.max(r.sx, r.sy) > 0.6)) near.push([d, i]);
    }
    near.sort((a, b) => a[0] - b[0]);
    const counts = this.meshes.map(() => 0);
    let drawn = 0;
    for (const [d, i] of near) {
      // Shape by the rock's index; full detail when near and there's room, else the coarse lump.
      const shape = (i % SHAPES.length) * 2;
      const k = d < NEAR && counts[shape]! < this.meshes[shape]!.instanceMatrix.count ? shape : shape + 1;
      if (counts[k]! >= this.meshes[k]!.instanceMatrix.count) continue;
      this.meshes[k]!.setMatrixAt(counts[k]!++, this.matrices[i]!);
      drawn++;
    }
    this.meshes.forEach((m, k) => {
      m.count = counts[k]!;
      m.instanceMatrix.needsUpdate = true;
    });
    this.drawn = drawn;
  }

  dispose(): void {
    for (const m of this.meshes) {
      m.geometry.dispose();
      m.dispose();
    }
    this.material.dispose();
    this.group.clear();
  }
}

function rockMaterial(): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.92, metalness: 0 });
  const p = positionWorld;
  // Weathered limestone: mottled at two scales, with dark pitting in the cracks.
  const mottle = mx_noise_float(p.mul(0.35)).mul(0.5).add(mx_noise_float(p.mul(1.7)).mul(0.25));
  const pits = smoothstep(0.35, 0.6, mx_noise_float(p.mul(3.1)).abs());
  // Rock to rock (tens of metres apart) the stone varies: pale coral limestone, a warmer tan, a cold dark grey.
  const kind = mx_noise_float(p.mul(0.045).add(3.7));
  const pale = mix(vec3(0.34, 0.32, 0.27), vec3(0.37, 0.31, 0.22), smoothstep(-0.1, 0.4, kind));
  const light = mix(pale, vec3(0.22, 0.23, 0.22), smoothstep(-0.15, -0.5, kind));
  const stone = mix(light, light.mul(0.45), mottle.add(0.5).clamp(0, 1)).mul(float(1).sub(pits.mul(0.45)));
  // Algae and encrusting growth on the faces that look up.
  const up = smoothstep(0.35, 0.85, normalWorld.y);
  const turf = smoothstep(0.1, 0.5, mx_noise_float(p.mul(4.3).add(2)));
  const growth = mix(vec3(0.24, 0.27, 0.15), vec3(0.32, 0.25, 0.17), smoothstep(-0.2, 0.3, mx_noise_float(p.mul(0.6).add(11)))).mul(float(1).sub(turf.mul(0.4)));
  // Patches of crusting coralline algae (rose and mauve) and orange encrusting sponge, here and there on any face.
  const crust = smoothstep(0.22, 0.38, mx_noise_float(p.mul(1.3).add(5.3)));
  const crustColor = mix(vec3(0.42, 0.22, 0.27), vec3(0.45, 0.26, 0.1), smoothstep(-0.2, 0.2, mx_noise_float(p.mul(0.2).add(17))));
  // Undersides and overhangs in shade (the light comes down), darkest where the rock meets the sand.
  const shade = smoothstep(-0.7, 0.4, normalWorld.y).mul(0.55).add(0.45);
  const color = mix(mix(stone, growth, up.mul(0.85)), crustColor, crust.mul(0.85)).mul(shade);
  m.colorNode = throughWater(color);
  m.emissiveNode = causticLight(1.2).mul(color).mul(up.mul(0.7).add(0.3));
  return m;
}
