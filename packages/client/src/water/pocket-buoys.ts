import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { POCKET_ZONE, WATER_LEVEL } from '@game/shared';

/** Metres between buoys along the fence. */
const SPACING = 10;
/** Drawn only while the camera is this close (m) to the fence: from the south promenade and the water round it, not the spawn. */
const SHOW_WITHIN = 70;

/**
 * The line of marker buoys round the pocket rooms' zone in the bay south of the mainland (shared POCKET_ZONE): an
 * invisible wall stands there, so the sea shows where it ends. Orange floats strung on a rope at the waterline, merged
 * into one mesh (one draw call) and drawn only near.
 */
export class PocketBuoys {
  readonly mesh: THREE.Mesh;
  private readonly material = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.6, metalness: 0 });

  constructor() {
    const { west, east, north, south } = POCKET_ZONE;
    const corners: [number, number][] = [
      [west, north],
      [east, north],
      [east, south],
      [west, south],
    ];
    const floats: THREE.BufferGeometry[] = [];
    const ropes: THREE.BufferGeometry[] = [];
    const y = WATER_LEVEL;
    for (let c = 0; c < 4; c++) {
      const [x0, z0] = corners[c]!;
      const [x1, z1] = corners[(c + 1) % 4]!;
      const length = Math.hypot(x1 - x0, z1 - z0);
      const n = Math.max(1, Math.round(length / SPACING));
      for (let i = 0; i < n; i++) {
        const t = i / n;
        // A round float riding a little proud of the water, with a short pole and cap on every fourth for height.
        const x = x0 + (x1 - x0) * t;
        const z = z0 + (z1 - z0) * t;
        floats.push(new THREE.SphereGeometry(0.32, 8, 5).scale(1, 0.85, 1).translate(x, y + 0.1, z));
        if (i % 4 === 0) {
          floats.push(new THREE.CylinderGeometry(0.035, 0.035, 0.9, 5, 1, true).translate(x, y + 0.65, z));
          floats.push(new THREE.ConeGeometry(0.14, 0.26, 6).translate(x, y + 1.2, z));
        }
      }
      // The rope between them, along the side, just above the water.
      const rope = new THREE.CylinderGeometry(0.025, 0.025, length, 4, 1, true).rotateZ(Math.PI / 2);
      rope.rotateY(-Math.atan2(z1 - z0, x1 - x0));
      ropes.push(rope.translate((x0 + x1) / 2, y + 0.06, (z0 + z1) / 2));
    }
    this.mesh = new THREE.Mesh(merge([...tint(floats, FLOAT), ...tint(ropes, ROPE)]), this.material);
    this.mesh.name = 'pocket zone buoys';
    this.mesh.visible = false;
  }

  /** Shows the buoys while the camera is near the fence. */
  update(x: number, z: number): void {
    const { west, east, north, south } = POCKET_ZONE;
    const d = Math.hypot(Math.max(west - x, 0, x - east), Math.max(north - z, 0, z - south));
    this.mesh.visible = d < SHOW_WITHIN;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}

/** Float orange and rope off-white (linear). */
const FLOAT = new THREE.Color(0xe8681c);
const ROPE = new THREE.Color(0xd9d2bd);

/** Non-indexed copies of `parts` with only positions, normals and one colour. */
function tint(parts: THREE.BufferGeometry[], color: THREE.Color): THREE.BufferGeometry[] {
  return parts.map((p) => {
    const g = p.index ? p.toNonIndexed() : p;
    if (g !== p) p.dispose();
    for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
    const n = g.attributes.position!.count;
    const c = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.set([color.r, color.g, color.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    return g;
  });
}

function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const g = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  return g;
}
