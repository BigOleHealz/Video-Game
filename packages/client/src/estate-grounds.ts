import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { COPING, ESTATE_GROUNDS, PIER_HEIGHT, PIER_SIZE, POOL_HEIGHT, TOPIARY_POT, type Rect } from '@game/shared';

const std = (color: number, roughness: number, metalness = 0, emissive = 0x000000, emissiveIntensity = 1): THREE.MeshStandardNodeMaterial =>
  new THREE.MeshStandardNodeMaterial({ color, roughness, metalness, emissive, emissiveIntensity });

const box = (w: number, h: number, d: number, x: number, y: number, z: number): THREE.BufferGeometry => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
/** A flat slab over a rect, `y` its top. */
const slab = ([w, n, e, s]: Rect, y: number, thick = 0.02): THREE.BufferGeometry => box(e - w, thick, s - n, (w + e) / 2, y - thick / 2, (n + s) / 2);

/**
 * A clipped hedge: a box with its top edges rounded off by a second, slightly narrower box above, so the silhouette
 * reads as trimmed foliage rather than a wall.
 */
function hedge(rect: Rect, height: number): THREE.BufferGeometry[] {
  const [w, n, e, s] = rect;
  const cx = (w + e) / 2;
  const cz = (n + s) / 2;
  const sx = e - w;
  const sz = s - n;
  const inset = 0.08;
  return [box(sx, height - 0.12, sz, cx, (height - 0.12) / 2, cz), box(Math.max(0.1, sx - inset * 2), 0.12, Math.max(0.1, sz - inset * 2), cx, height - 0.06, cz)];
}

/**
 * Lantern Point's estate grounds (ESTATE_GROUNDS in shared): lawns, paved drives and walks, clipped hedges, stone gate
 * piers with lamps, pools with stone coping, and bay topiary in terracotta pots. Collision matches GROUNDS_STATICS.
 * Built once with the world: seven draws.
 */
export class EstateGroundsView {
  readonly group = new THREE.Group();
  private readonly materials: THREE.Material[] = [];

  constructor(shadows: boolean) {
    this.group.name = 'estate-grounds';
    const g = ESTATE_GROUNDS;
    const lawn: THREE.BufferGeometry[] = [];
    const paving: THREE.BufferGeometry[] = [];
    const foliage: THREE.BufferGeometry[] = [];
    const stone: THREE.BufferGeometry[] = [];
    const terracotta: THREE.BufferGeometry[] = [];
    const lamps: THREE.BufferGeometry[] = [];
    const water: THREE.BufferGeometry[] = [];

    for (const r of g.lawns) lawn.push(slab(r, 0.03));
    for (const r of g.paths) paving.push(slab(r, 0.045));
    for (const h of g.hedges) foliage.push(...hedge(h.rect, h.height));
    for (const p of g.piers) {
      // A limestone shaft on a plinth, a cornice cap, and a lantern on top.
      stone.push(box(PIER_SIZE + 0.12, 0.3, PIER_SIZE + 0.12, p.x, 0.15, p.z));
      stone.push(box(PIER_SIZE, PIER_HEIGHT - 0.5, PIER_SIZE, p.x, 0.3 + (PIER_HEIGHT - 0.5) / 2, p.z));
      stone.push(box(PIER_SIZE + 0.16, 0.2, PIER_SIZE + 0.16, p.x, PIER_HEIGHT - 0.1, p.z));
      lamps.push(new THREE.SphereGeometry(0.2, 12, 8).translate(p.x, PIER_HEIGHT + 0.22, p.z));
    }
    for (const { rect } of g.pools) {
      const [w, n, e, s] = rect;
      // The coping: four stone kerbs round the water, standing POOL_HEIGHT above the lawn.
      stone.push(box(e - w, POOL_HEIGHT, COPING, (w + e) / 2, POOL_HEIGHT / 2, n + COPING / 2));
      stone.push(box(e - w, POOL_HEIGHT, COPING, (w + e) / 2, POOL_HEIGHT / 2, s - COPING / 2));
      stone.push(box(COPING, POOL_HEIGHT, s - n - COPING * 2, w + COPING / 2, POOL_HEIGHT / 2, (n + s) / 2));
      stone.push(box(COPING, POOL_HEIGHT, s - n - COPING * 2, e - COPING / 2, POOL_HEIGHT / 2, (n + s) / 2));
      // The water sits a hand's width below the coping's top.
      water.push(new THREE.PlaneGeometry(e - w - COPING * 2, s - n - COPING * 2).rotateX(-Math.PI / 2).translate((w + e) / 2, POOL_HEIGHT - 0.08, (n + s) / 2));
    }
    for (const t of g.topiary) {
      // A tapered pot, then a clipped cone of bay on a short stem.
      terracotta.push(new THREE.CylinderGeometry(TOPIARY_POT.half, TOPIARY_POT.half * 0.75, TOPIARY_POT.height, 14).translate(t.x, TOPIARY_POT.height / 2, t.z));
      foliage.push(new THREE.ConeGeometry(0.42, 1.5, 12).translate(t.x, TOPIARY_POT.height + 0.95, t.z));
    }

    const parts: [THREE.BufferGeometry[], THREE.Material, boolean][] = [
      [lawn, std(0x4f7a35, 0.95), false],
      [paving, std(0xd8cdb4, 0.85), false],
      [foliage, std(0x2f5a2a, 0.9), true],
      [stone, std(0xe3d9c2, 0.7), true],
      [terracotta, std(0xb5603a, 0.85), true],
      [lamps, std(0xfff1cc, 0.4, 0, 0xffd27a, 1.4), false],
      [water, new THREE.MeshStandardNodeMaterial({ color: 0x3fa7c9, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.88 }), false],
    ];
    for (const [geos, mat, casts] of parts) {
      if (!geos.length) continue;
      const merged = mergeGeometries(geos, false)!;
      for (const geo of geos) geo.dispose();
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = shadows && casts;
      mesh.receiveShadow = true;
      this.group.add(mesh);
      this.materials.push(mat);
    }
  }

  dispose(): void {
    this.group.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    for (const m of this.materials) m.dispose();
    this.group.removeFromParent();
  }
}
