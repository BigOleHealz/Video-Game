import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TRUCK_BAGS, TRUCK_DOOR_BACK } from '@game/shared';

/**
 * The cash truck's rear doors, its hold and the bags in it. The truck itself is its own model, drawn by its car fleet
 * (car-styles ARMORED_STYLE); that model has its rear doors taken out (tools/assets, see CREDITS.md) so these can swing
 * open when the doors are blown. Plain boxes in the fitted car frame (forward -Z, road at y = 0), measured off the
 * fitted model's door opening. One truck at most, so it's a handful of draws, and only while a truck is out.
 */

/** The door opening in the model's back: half its width, its sill and head, and the face it's cut in (shared TRUCK_DOOR_BACK). */
const OPEN_HALF_W = 0.672;
const SILL = 0.93;
const HEAD = 2.28;
const FACE = TRUCK_DOOR_BACK;
/** The hold: inside the box's walls, from the bulkhead behind the cab to the doors. */
const HOLD_HALF_W = 0.98;
const HOLD_FRONT = -0.15;
const HOLD_TOP = 2.36;
/** Each leaf covers half the opening and laps its edges a little, so no seam of light shows round it. */
const LAP = 0.025;
const DOOR_W = OPEN_HALF_W + LAP;
const DOOR_H = HEAD - SILL + LAP * 2;
const DOOR_T = 0.06;
/** How far the blown doors swing out (rad), and how fast. */
const OPEN_ANGLE = 1.95;
const OPEN_RATE = 9;

function box(w: number, h: number, d: number, x: number, y: number, z: number): THREE.BufferGeometry {
  return new THREE.BoxGeometry(w, h, d).translate(x, y, z);
}

export class ArmoredTruckView {
  readonly group = new THREE.Group();
  /** The body's silver, matched to the repainted model's panels in daylight. */
  private readonly steel = new THREE.MeshStandardNodeMaterial({ color: 0xc4c1ba, metalness: 0.3, roughness: 0.38 });
  private readonly trim = new THREE.MeshStandardNodeMaterial({ color: 0x1d2024, metalness: 0.4, roughness: 0.55 });
  private readonly glass = new THREE.MeshStandardNodeMaterial({ color: 0x10161c, metalness: 0.1, roughness: 0.08 });
  private readonly hold = new THREE.MeshStandardNodeMaterial({ color: 0x24272b, roughness: 0.92, side: THREE.BackSide });
  private readonly bagMat = new THREE.MeshStandardNodeMaterial({ color: 0x3a4a63, roughness: 0.88 });
  private readonly sealMat = new THREE.MeshStandardNodeMaterial({ color: 0xd8b04a, metalness: 0.6, roughness: 0.4 });
  private readonly doorGeo: THREE.BufferGeometry;
  private readonly doorTrimGeo: THREE.BufferGeometry;
  private readonly doorGlassGeo: THREE.BufferGeometry;
  private readonly holdGeo: THREE.BufferGeometry;
  private readonly bagGeo = new THREE.CapsuleGeometry(0.17, 0.36, 4, 10).rotateZ(Math.PI / 2).scale(1, 0.85, 0.8);
  private readonly sealGeo = new THREE.BoxGeometry(0.07, 0.05, 0.05);
  private readonly left: THREE.Group;
  private readonly right: THREE.Group;
  private readonly bags: THREE.InstancedMesh;
  private readonly seals: THREE.InstancedMesh;
  private readonly m = new THREE.Matrix4();
  private open = 0;

  constructor() {
    // A leaf hangs from its hinge at the origin (the opening's outer edge, on the door's inner face) and reaches across
    // toward the middle (+X for the left one), its outer face toward the back (+Z).
    const cx = DOOR_W / 2;
    this.doorGeo = mergeGeometries([
      // The leaf, with the window's frame cut round a slot high up: below, beside and above the glass.
      box(DOOR_W, DOOR_H * 0.6, DOOR_T, cx, -DOOR_H * 0.2, DOOR_T / 2),
      box(DOOR_W, DOOR_H * 0.2, DOOR_T, cx, DOOR_H * 0.4, DOOR_T / 2),
      box(0.14, DOOR_H * 0.2, DOOR_T, 0.07, DOOR_H * 0.2, DOOR_T / 2),
      box(DOOR_W - 0.44, DOOR_H * 0.2, DOOR_T, DOOR_W - (DOOR_W - 0.44) / 2, DOOR_H * 0.2, DOOR_T / 2),
      // A raised armour panel low on the outside.
      box(DOOR_W - 0.14, DOOR_H * 0.34, 0.012, cx, -DOOR_H * 0.26, DOOR_T + 0.006),
    ])!;
    // Hinges on the outer edge, the lock bar and the handle at the meeting edge: one draw in the trim colour.
    const trims: THREE.BufferGeometry[] = [];
    for (const y of [-DOOR_H * 0.36, DOOR_H * 0.02, DOOR_H * 0.38]) trims.push(box(0.05, 0.13, 0.05, 0.0, y, DOOR_T + 0.02));
    trims.push(box(0.035, DOOR_H * 0.92, 0.03, DOOR_W - 0.05, 0, DOOR_T + 0.015));
    trims.push(box(0.04, 0.16, 0.05, DOOR_W - 0.13, -0.05, DOOR_T + 0.03));
    // The inside of the leaf: bare steel ribs, seen when it's swung open.
    trims.push(box(DOOR_W - 0.08, 0.05, 0.03, cx, -DOOR_H * 0.3, -0.015), box(DOOR_W - 0.08, 0.05, 0.03, cx, DOOR_H * 0.05, -0.015));
    this.doorTrimGeo = mergeGeometries(trims)!;
    // The small barred window: dark glass in the slot, with a bar across it.
    this.doorGlassGeo = box(0.3, DOOR_H * 0.2, DOOR_T * 0.4, 0.14 + 0.15, DOOR_H * 0.2, DOOR_T * 0.5);
    this.holdGeo = box(HOLD_HALF_W * 2, HOLD_TOP - SILL, FACE - HOLD_FRONT - 0.01, 0, (SILL + HOLD_TOP) / 2, (HOLD_FRONT + FACE - 0.01) / 2);
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, shadow = true): THREE.Mesh => {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = shadow;
      mesh.receiveShadow = shadow;
      this.group.add(mesh);
      return mesh;
    };
    add(this.holdGeo, this.hold, false);
    const hinge = (side: number): THREE.Group => {
      const g = new THREE.Group();
      g.position.set(side * (OPEN_HALF_W + LAP), (SILL + HEAD) / 2, FACE);
      const leaf = new THREE.Group();
      // The right door is the left one mirrored: it reaches across toward -X.
      if (side > 0) leaf.scale.x = -1;
      for (const [geo, mat] of [[this.doorGeo, this.steel], [this.doorTrimGeo, this.trim], [this.doorGlassGeo, this.glass]] as const) {
        const mesh = new THREE.Mesh(geo, mat);
        mesh.castShadow = true;
        leaf.add(mesh);
      }
      g.add(leaf);
      this.group.add(g);
      return g;
    };
    this.left = hinge(-1);
    this.right = hinge(1);
    this.bags = new THREE.InstancedMesh(this.bagGeo, this.bagMat, TRUCK_BAGS);
    this.seals = new THREE.InstancedMesh(this.sealGeo, this.sealMat, TRUCK_BAGS);
    for (const mesh of [this.bags, this.seals]) {
      mesh.count = 0;
      mesh.frustumCulled = false;
      this.group.add(mesh);
    }
    this.bags.castShadow = true;
    this.group.matrixAutoUpdate = false;
    this.group.visible = false;
    this.group.name = 'armored-truck';
  }

  /** How open the doors are drawn (0 shut, 1 blown wide), for tests. */
  get doors(): number {
    return this.open;
  }

  /**
   * Each frame: the truck's body matrix (from the car fleet, so the doors ride the body exactly), or null while no truck
   * is drawn; whether its doors are blown; and how many bags are left in the hold.
   */
  update(body: THREE.Matrix4 | null, doorsOpen: boolean, bags: number, dt: number): void {
    this.group.visible = !!body;
    if (!body) {
      this.open = 0;
      return;
    }
    // A new run (doors shut again) snaps them shut; a breach swings them out fast, as the blast throws them.
    if (!doorsOpen) this.open = 0;
    else if (this.open < 1) this.open = Math.min(1, this.open + dt * OPEN_RATE * (1.2 - this.open));
    const swing = this.open * OPEN_ANGLE;
    this.left.rotation.y = -swing;
    this.right.rotation.y = swing;
    this.group.matrix.copy(body);
    this.group.matrixWorldNeedsUpdate = true;
    const n = Math.max(0, Math.min(TRUCK_BAGS, bags));
    for (let i = 0; i < n; i++) {
      // Two rows across the floor toward the doors, a little askew, each with its brass seal on top.
      const x = (i % 2 ? 0.36 : -0.36) + ((i * 37) % 7) * 0.01;
      const z = FACE - 0.45 - Math.floor(i / 2) * 0.6;
      const turn = 0.15 * ((i % 3) - 1);
      this.m.makeRotationY(turn).setPosition(x, SILL + 0.15, z);
      this.bags.setMatrixAt(i, this.m);
      this.m.makeRotationY(turn).setPosition(x, SILL + 0.3, z);
      this.seals.setMatrixAt(i, this.m);
    }
    this.bags.count = n;
    this.seals.count = n;
    this.bags.instanceMatrix.needsUpdate = true;
    this.seals.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.group.removeFromParent();
    this.bags.dispose();
    this.seals.dispose();
    for (const g of [this.doorGeo, this.doorTrimGeo, this.doorGlassGeo, this.holdGeo, this.bagGeo, this.sealGeo]) g.dispose();
    for (const m of [this.steel, this.trim, this.glass, this.hold, this.bagMat, this.sealMat]) m.dispose();
  }
}
