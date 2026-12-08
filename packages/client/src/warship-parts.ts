import * as THREE from 'three/webgpu';
import { MK45_MOUNT, MK45_TRUNNION } from '@game/shared';

/**
 * Moving parts cut out of a merged ship model: the model comes as one mesh per material, so the 5-inch mount and its
 * barrel are cut out of it by box (every triangle wholly inside) into meshes of their own, hung from pivots that turn.
 * The cut runs once per loaded LOD; its clones carry the pivots (found by name) and marine.ts turns them each frame.
 *
 * Boxes and pivots are in the model's frame: the keel at y 0, so a hull-frame height (over the waterline) plus the keel.
 */
export interface CarvedPart {
  name: string;
  /** The part this one hangs from (its pivot moves with it), if any. */
  parent?: string;
  min: readonly [number, number, number];
  max: readonly [number, number, number];
  pivot: readonly [number, number, number];
}

const KEEL = 9.4;
const lift = (p: readonly [number, number, number]): [number, number, number] => [p[0], p[1] + KEEL, p[2]];

/** The destroyer's Mk 45: the gunhouse on its traverse, and the barrel on its trunnions (warship-guns.ts). */
export const MK45_MOUNT_PART = 'mk45';
export const MK45_BARREL_PART = 'mk45-barrel';
export const PHALANX_PART = 'phalanx';
/** The Phalanx's base on the hangar roof (hull frame), and the traverse its model was built at (its barrels aft). */
const PHALANX_BASE: readonly [number, number, number] = [0.45, 10.2, 27.4];
export const PHALANX_MODEL_TRAVERSE = Math.PI;
/** The 25 mm Mk 38s on the main deck's edges (their own material in the model): each turns on its base, built pointing outboard. */
export const MK38_PORT_PART = 'mk38-port';
export const MK38_STARBOARD_PART = 'mk38-starboard';
export const MK38_PORT_MODEL_TRAVERSE = Math.PI / 2;
export const MK38_STARBOARD_MODEL_TRAVERSE = -Math.PI / 2;
export const DESTROYER_PARTS: readonly CarvedPart[] = [
  // The barrel first: its root sits inside the gunhouse's box.
  { name: MK45_BARREL_PART, parent: MK45_MOUNT_PART, min: [-0.75, 9.0 + KEEL, -53.6], max: [0.05, 10.8 + KEEL, -47.8], pivot: lift(MK45_TRUNNION) },
  { name: MK45_MOUNT_PART, min: [-2.0, 7.25 + KEEL, -48.1], max: [1.3, 10.6 + KEEL, -44.0], pivot: lift(MK45_MOUNT) },
  // The Phalanx on the hangar roof, whole (its own material in the model), turning on its base.
  { name: PHALANX_PART, min: [-0.75, 10.1 + KEEL, 26.1], max: [1.65, 13.9 + KEEL, 30.0], pivot: lift(PHALANX_BASE) },
  // The 25 mm mounts above their fixed base plates (hull y 5.2 to 5.45), measured from the model.
  { name: MK38_PORT_PART, min: [-10.8, 5.48 + KEEL, 1.1], max: [-7.35, 6.95 + KEEL, 2.8], pivot: lift([-8.2, 5.45, 2.06]) },
  { name: MK38_STARBOARD_PART, min: [7.05, 5.48 + KEEL, 2.45], max: [10.2, 6.95 + KEEL, 4.1], pivot: lift([7.75, 5.45, 3.19]) },
];

const inside = (p: THREE.Vector3, part: CarvedPart): boolean =>
  p.x >= part.min[0] && p.x <= part.max[0] && p.y >= part.min[1] && p.y <= part.max[1] && p.z >= part.min[2] && p.z <= part.max[2];

/**
 * Cuts `parts` out of every mesh under `root` (in place: each touched mesh gets a geometry of its own, so the asset
 * library's copy is never changed). Returns the triangles cut into each part, by name.
 */
export function carveParts(root: THREE.Object3D, parts: readonly CarvedPart[]): Record<string, number> {
  root.updateMatrixWorld(true);
  const toRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const pivots = new Map<string, THREE.Group>();
  const counts: Record<string, number> = {};
  for (const part of parts) {
    const g = new THREE.Group();
    g.name = part.name;
    pivots.set(part.name, g);
    counts[part.name] = 0;
  }
  // Each pivot hangs from its parent's, placed relative to it; the top ones from the root.
  for (const part of parts) {
    const g = pivots.get(part.name)!;
    const parent = part.parent ? parts.find((p) => p.name === part.parent) : undefined;
    const base = parent ? parent.pivot : [0, 0, 0];
    g.position.set(part.pivot[0] - base[0]!, part.pivot[1] - base[1]!, part.pivot[2] - base[2]!);
    (parent ? pivots.get(parent.name)! : root).add(g);
  }
  const meshes: THREE.Mesh[] = [];
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh && !pivots.has(o.parent?.name ?? '')) meshes.push(o as THREE.Mesh);
  });
  const rel = new THREE.Matrix4();
  const normalMatrix = new THREE.Matrix3();
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  for (const mesh of meshes) {
    const src = mesh.geometry;
    const pos = src.getAttribute('position') as THREE.BufferAttribute | undefined;
    if (!pos) continue;
    rel.multiplyMatrices(toRoot, mesh.matrixWorld);
    normalMatrix.getNormalMatrix(rel);
    const index = src.index ? Array.from(src.index.array) : Array.from({ length: pos.count }, (_, i) => i);
    const kept: number[] = [];
    const cut = new Map<string, number[]>();
    for (let t = 0; t < index.length; t += 3) {
      const [i0, i1, i2] = [index[t]!, index[t + 1]!, index[t + 2]!];
      a.fromBufferAttribute(pos, i0).applyMatrix4(rel);
      b.fromBufferAttribute(pos, i1).applyMatrix4(rel);
      c.fromBufferAttribute(pos, i2).applyMatrix4(rel);
      const part = parts.find((p) => inside(a, p) && inside(b, p) && inside(c, p));
      if (!part) {
        kept.push(i0, i1, i2);
        continue;
      }
      let list = cut.get(part.name);
      if (!list) cut.set(part.name, (list = []));
      list.push(i0, i1, i2);
    }
    if (!cut.size) continue;
    // The rest of the hull keeps its own copy of the geometry, without the cut triangles.
    const rest = src.clone();
    rest.setIndex(kept);
    mesh.geometry = rest;
    for (const [name, tris] of cut) {
      const part = parts.find((p) => p.name === name)!;
      counts[name]! += tris.length / 3;
      // The part's own vertices, carried into the root's frame and then its pivot's.
      const used = [...new Set(tris)];
      const remap = new Map(used.map((v, i) => [v, i]));
      const g = new THREE.BufferGeometry();
      for (const key of Object.keys(src.attributes)) {
        const attr = src.getAttribute(key) as THREE.BufferAttribute;
        const out = new Float32Array(used.length * attr.itemSize);
        used.forEach((v, i) => {
          for (let k = 0; k < attr.itemSize; k++) out[i * attr.itemSize + k] = attr.getComponent(v, k);
        });
        g.setAttribute(key, new THREE.BufferAttribute(out, attr.itemSize, attr.normalized));
      }
      const gp = g.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < gp.count; i++) {
        a.fromBufferAttribute(gp, i).applyMatrix4(rel);
        gp.setXYZ(i, a.x - part.pivot[0], a.y - part.pivot[1], a.z - part.pivot[2]);
      }
      const gn = g.getAttribute('normal') as THREE.BufferAttribute | undefined;
      if (gn) for (let i = 0; i < gn.count; i++) {
        a.fromBufferAttribute(gn, i).applyMatrix3(normalMatrix).normalize();
        gn.setXYZ(i, a.x, a.y, a.z);
      }
      g.setIndex(tris.map((v) => remap.get(v)!));
      g.computeBoundingSphere();
      const piece = new THREE.Mesh(g, mesh.material);
      piece.name = `${name}-${mesh.name}`;
      piece.castShadow = mesh.castShadow;
      piece.receiveShadow = mesh.receiveShadow;
      pivots.get(name)!.add(piece);
    }
  }
  return counts;
}

/** The destroyer's Mk 45 as a model of its own (tools/assets/src/destroyer-mk45.ts: the gun's material, at full detail). */
export const MK45_ASSET = 'destroyer-mk45';
/** The gun's own material in her model: the triangles each LOD's carved gun swaps for the full-detail model's. */
export const MK45_MATERIAL = 'Mat_1';
/** The two gun parts, to carve the full-detail gun model with. */
export const MK45_PARTS: readonly CarvedPart[] = DESTROYER_PARTS.filter((p) => p.name === MK45_MOUNT_PART || p.name === MK45_BARREL_PART);

const materialName = (mesh: THREE.Mesh): string => (Array.isArray(mesh.material) ? mesh.material[0]?.name : mesh.material.name) ?? '';

/**
 * Swaps the gun-material pieces carved out of one of her LODs for the full-detail gun's (`gun`, carved with MK45_PARTS).
 * Her simplified LODs keep a few triangles of the barrel or none (Low draws LOD1 even alongside), so each LOD gets
 * the same gun as LOD0: about 400 triangles. The LOD's own pieces are freed; the gun's geometry is shared.
 * Returns how many pieces it hung.
 */
export function swapInGun(root: THREE.Object3D, gun: THREE.Object3D): number {
  let hung = 0;
  for (const name of [MK45_MOUNT_PART, MK45_BARREL_PART]) {
    const pivot = root.getObjectByName(name);
    const from = gun.getObjectByName(name);
    if (!pivot || !from) continue;
    for (const c of [...pivot.children]) {
      const mesh = c as THREE.Mesh;
      if (!mesh.isMesh || materialName(mesh) !== MK45_MATERIAL) continue;
      pivot.remove(mesh);
      mesh.geometry.dispose();
    }
    for (const c of from.children) {
      const mesh = c as THREE.Mesh;
      if (!mesh.isMesh || materialName(mesh) !== MK45_MATERIAL) continue;
      const piece = mesh.clone();
      piece.name = `${name}-gun-${mesh.name}`;
      pivot.add(piece);
      hung++;
    }
  }
  return hung;
}

/** The pivots of a carved model's clone, to turn: the 5-inch's traverse and its barrel's elevation. */
export interface ShipParts {
  mount: THREE.Object3D | null;
  barrel: THREE.Object3D | null;
  phalanx: THREE.Object3D | null;
  mk38Port: THREE.Object3D | null;
  mk38Starboard: THREE.Object3D | null;
}

export function shipParts(clone: THREE.Object3D): ShipParts {
  return { mount: clone.getObjectByName(MK45_MOUNT_PART) ?? null, barrel: clone.getObjectByName(MK45_BARREL_PART) ?? null, phalanx: clone.getObjectByName(PHALANX_PART) ?? null, mk38Port: clone.getObjectByName(MK38_PORT_PART) ?? null, mk38Starboard: clone.getObjectByName(MK38_STARBOARD_PART) ?? null };
}

/** A fire on her deck: metres aft of her middle (negative forward), across from the centreline, and how hard it burns. */
export interface ShipFire {
  along: number;
  across: number;
  heat: number;
}

/** Where each zone's fire burns on deck (hull frame): the foredeck, amidships by the funnels, the flight deck. */
const ZONE_FIRES: readonly (readonly [number, number])[] = [[-52, 2], [4, -3], [58, 1.5]];

/**
 * The fires on the destroyer's deck for her flooding (warship-damage.ts: bow, midships, stern, 0..255): one in each zone
 * that has taken real damage, burning harder the worse it is, and one more amidships once she's going down. Never more
 * than four (docs/PLAN.md caps her deck fires at four emitters).
 */
export function shipFires(flood: readonly number[] | undefined, sinking: boolean, out: ShipFire[] = []): ShipFire[] {
  out.length = 0;
  for (let zone = 0; zone < 3; zone++) {
    const f = (flood?.[zone] ?? 0) / 255;
    if (f < 0.15 && !sinking) continue;
    const [along, across] = ZONE_FIRES[zone]!;
    out.push({ along, across, heat: sinking ? 1 : Math.min(1, 0.35 + f) });
  }
  if (sinking) out.push({ along: -20, across: 4, heat: 0.8 });
  return out.slice(0, 4);
}
