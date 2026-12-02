import * as THREE from 'three/webgpu';
import { SAFE_BOX, type Estate } from '@game/shared';

export interface EstateSafeModel {
  group: THREE.Group;
  /** The door: turn its Y rotation to swing it (hinged on the left edge, opens toward the room). */
  door: THREE.Object3D;
  /** Kept for the callers that swung a painting over the old wall safe; there is none now. */
  painting: THREE.Object3D;
  cash: THREE.Object3D[];
}

/**
 * A small free-standing safe: a heavy steel cube on four feet with its back to the wall, a recessed door with raised
 * panel, bolts, two barrel hinges, a combination dial and a handle. Built in its own frame (+Z is the front) and
 * turned to face the room; the group's origin is the middle of its footprint on the floor.
 */
export function buildEstateSafe(estate: Estate, owned: { dispose(): void }[]): EstateSafeModel {
  const palazzo = estate.id === 'palazzo';
  const std = (color: number, roughness: number, metalness = 0) => {
    const m = new THREE.MeshStandardNodeMaterial({ color, roughness, metalness });
    owned.push(m);
    return m;
  };
  const group = new THREE.Group();
  group.name = `estate-safe:${estate.id}`;
  group.position.set(estate.safe.x, 0, estate.safe.z);
  group.rotation.y = estate.safe.facing;
  const { w: W, d: D, h: H } = SAFE_BOX;
  const feet = 0.05;
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material, parent: THREE.Object3D = group) => {
    const g = new THREE.BoxGeometry(w, h, d);
    owned.push(g);
    const mesh = new THREE.Mesh(g, mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };
  const cyl = (r: number, len: number, x: number, y: number, z: number, mat: THREE.Material, axis: 'x' | 'y' | 'z', parent: THREE.Object3D) => {
    const g = new THREE.CylinderGeometry(r, r, len, 20);
    owned.push(g);
    const mesh = new THREE.Mesh(g, mat);
    if (axis === 'z') mesh.rotation.x = Math.PI / 2;
    if (axis === 'x') mesh.rotation.z = Math.PI / 2;
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    parent.add(mesh);
    return mesh;
  };
  const body = std(0x2c2f34, 0.45, 0.8);
  const doorSteel = std(0x40444a, 0.38, 0.85);
  const panel = std(0x34373c, 0.5, 0.8);
  const metal = palazzo ? std(0xc9a55a, 0.28, 0.95) : std(0xc8ccd0, 0.22, 0.95);
  const dark = std(0x111215, 0.7, 0.4);
  const mid = feet + (H - feet) / 2;
  const front = D / 2;
  // The carcass, a top plate overhanging a little, and four feet.
  box(W, H - feet, D - 0.1, 0, mid, -0.05, body);
  box(W + 0.04, 0.04, D + 0.02, 0, H - 0.02, 0, body);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(0.08, feet, 0.08, sx * (W / 2 - 0.07), feet / 2, sz * (D / 2 - 0.07), dark);
  // The frame round the opening, the dark recess, and a shelf with the cash on it.
  const ow = W - 0.16;
  const oh = H - feet - 0.14;
  const oy = feet + 0.05 + oh / 2;
  box(0.08, H - feet - 0.04, 0.1, -(W / 2 - 0.04), mid - 0.02, front - 0.05, body);
  box(0.08, H - feet - 0.04, 0.1, W / 2 - 0.04, mid - 0.02, front - 0.05, body);
  box(ow, 0.05, 0.1, 0, feet + 0.025, front - 0.05, body);
  box(ow, 0.05, 0.1, 0, H - 0.07, front - 0.05, body);
  box(ow, oh, 0.02, 0, oy, front - 0.14, dark);
  box(ow - 0.04, 0.02, 0.3, 0, oy - 0.1, front - 0.3, doorSteel);
  const notes = std(0x6f8f5c, 0.8);
  const cash: THREE.Object3D[] = [];
  for (let i = 0; i < 3; i++) cash.push(box(0.24, 0.07, 0.14, -0.1 + (i % 2) * 0.12, oy - 0.09 + 0.035 + i * 0.075, front - 0.3, notes));
  // The door: hinged on its left edge, a raised panel, corner bolts, the dial and the handle.
  const door = new THREE.Group();
  const hinge = -ow / 2;
  door.position.set(hinge, oy, front - 0.02);
  group.add(door);
  box(ow, oh, 0.07, ow / 2, 0, 0, doorSteel, door);
  box(ow - 0.12, oh - 0.12, 0.02, ow / 2, 0, 0.045, panel, door);
  for (const sx of [0.04, ow - 0.04]) for (const sy of [-oh / 2 + 0.04, oh / 2 - 0.04]) cyl(0.014, 0.02, sx, sy, 0.04, metal, 'z', door);
  cyl(0.075, 0.03, ow / 2 + 0.05, 0.1, 0.07, std(0x15161a, 0.5, 0.6), 'z', door);
  const dial = cyl(0.055, 0.03, ow / 2 + 0.05, 0.1, 0.09, metal, 'z', door);
  box(0.012, 0.045, 0.012, 0, 0.025, 0.017, dark, dial);
  box(0.16, 0.035, 0.035, ow / 2 + 0.05, -0.13, 0.07, metal, door);
  for (const sy of [-oh / 3, oh / 3]) cyl(0.022, 0.1, 0, sy, 0.0, metal, 'y', door);
  return { group, door, painting: new THREE.Group(), cash };
}
