import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CHEETAH, TRUCK_BAGS } from '@game/shared';
import { ARMORED_PAINT } from './car-styles';

/**
 * The cash truck's armoured cargo box, built over the pickup's bed (the cab is the pickup's model, drawn by its own
 * fleet: car-styles ARMORED_STYLE). Plain boxes in the fitted car frame (forward -Z, road at y = 0): side walls with
 * rubbing strips, a roof with a rail, a front bulkhead above the cab, the dark hold inside, two rear doors on hinges and
 * the bags on the floor. An amber bar on the roof is emissive only: no light (the fixed light pool must not change).
 * One truck at most, so it's a handful of draws, and only while a truck is out.
 */

const HALF_W = CHEETAH.halfWidth - 0.02;
/**
 * The box's walls run from behind the front doors to the tail, from the bed floor up past the cab roof. The hold inside
 * starts behind the pickup's cab (its back window reaches z 0.69) and has a raised deck over the bed's rails and
 * tailgate (up to y 1.16), so no part of the pickup shows inside when the doors are open.
 */
const FRONT = 0.1;
const HOLD_FRONT = 0.72;
const BACK = CHEETAH.halfLength + 0.02;
const FLOOR = 0.66;
const DECK = 1.2;
const TOP = 2.3;
const WALL = 0.05;
const DOOR_W = HALF_W - 0.01;
const DOOR_H = TOP - DECK - 0.1;
const DOOR_T = 0.05;
/** How far the blown doors swing out (rad), and how fast. */
const OPEN_ANGLE = 1.95;
const OPEN_RATE = 9;

function box(w: number, h: number, d: number, x: number, y: number, z: number): THREE.BufferGeometry {
  return new THREE.BoxGeometry(w, h, d).translate(x, y, z);
}

export class ArmoredTruckView {
  readonly group = new THREE.Group();
  private readonly steel = new THREE.MeshStandardNodeMaterial({ color: ARMORED_PAINT, metalness: 0.55, roughness: 0.42 });
  private readonly trim = new THREE.MeshStandardNodeMaterial({ color: 0x1b1e21, metalness: 0.4, roughness: 0.6 });
  private readonly hold = new THREE.MeshStandardNodeMaterial({ color: 0x15171a, roughness: 0.95, side: THREE.BackSide });
  private readonly amber = new THREE.MeshStandardNodeMaterial({ color: 0x3a2400, emissive: 0xffa21a, emissiveIntensity: 2.2, roughness: 0.4 });
  private readonly bagMat = new THREE.MeshStandardNodeMaterial({ color: 0x23262a, roughness: 0.9 });
  private readonly shell: THREE.BufferGeometry;
  private readonly trimGeo: THREE.BufferGeometry;
  private readonly holdGeo: THREE.BufferGeometry;
  private readonly doorGeo: THREE.BufferGeometry;
  private readonly beaconGeo: THREE.BufferGeometry;
  private readonly bagGeo = new THREE.CapsuleGeometry(0.15, 0.34, 4, 10).rotateZ(Math.PI / 2).scale(1, 0.85, 0.8);
  private readonly left: THREE.Group;
  private readonly right: THREE.Group;
  private readonly bags: THREE.InstancedMesh;
  private readonly m = new THREE.Matrix4();
  private open = 0;
  private wantOpen = false;

  constructor() {
    const len = BACK - FRONT;
    const mid = (FRONT + BACK) / 2;
    const h = TOP - FLOOR;
    const cy = (FLOOR + TOP) / 2;
    const holdLen = BACK - HOLD_FRONT;
    const holdMid = (HOLD_FRONT + BACK) / 2;
    const holdH = TOP - DECK;
    const holdY = (DECK + TOP) / 2;
    // Walls, roof, the bulkhead over the cab, the hold's deck and the panel under the doors that hides the tailgate: an
    // open-backed box, so the hold shows when the doors go.
    this.shell = mergeGeometries([
      box(WALL, h, len, -HALF_W + WALL / 2, cy, mid),
      box(WALL, h, len, HALF_W - WALL / 2, cy, mid),
      box(HALF_W * 2, WALL, len, 0, TOP - WALL / 2, mid),
      box(HALF_W * 2, h, WALL, 0, cy, FRONT + WALL / 2),
      box(HALF_W * 2, WALL, holdLen, 0, DECK - WALL / 2, holdMid),
      box(HALF_W * 2, DECK - FLOOR, WALL, 0, (FLOOR + DECK) / 2, BACK - WALL / 2),
      // The door frame's posts and header at the tail.
      box(0.06, holdH, 0.08, -HALF_W + 0.03, holdY, BACK - 0.04),
      box(0.06, holdH, 0.08, HALF_W - 0.03, holdY, BACK - 0.04),
      box(HALF_W * 2, 0.08, 0.08, 0, TOP - 0.04, BACK - 0.04),
    ])!;
    // Dark rubbing strips down both sides, the roof rail, the rear step and the hinges: one draw in the trim colour.
    const strips: THREE.BufferGeometry[] = [];
    for (const y of [FLOOR + 0.34, DECK + 0.45]) for (const side of [-1, 1]) strips.push(box(0.03, 0.07, len - 0.1, side * (HALF_W + 0.012), y, mid));
    for (const side of [-1, 1]) strips.push(box(0.04, 0.04, len - 0.2, side * (HALF_W - 0.1), TOP + 0.02, mid));
    strips.push(box(HALF_W * 2 - 0.1, 0.06, 0.24, 0, FLOOR - 0.12, BACK + 0.1));
    for (const y of [DECK + 0.25, TOP - 0.3]) for (const side of [-1, 1]) strips.push(box(0.05, 0.12, 0.06, side * (HALF_W - 0.01), y, BACK + 0.03));
    this.trimGeo = mergeGeometries(strips)!;
    this.holdGeo = box(HALF_W * 2 - WALL * 2 - 0.01, holdH - WALL - 0.01, holdLen - 0.04, 0, holdY - 0.005, holdMid + 0.01);
    // A door hangs from its hinge at the origin and reaches across toward the middle (+X for the left one).
    const door: THREE.BufferGeometry[] = [
      box(DOOR_W, DOOR_H, DOOR_T, DOOR_W / 2, 0, DOOR_T / 2),
      // A raised panel and a handle on the outside.
      box(DOOR_W - 0.16, DOOR_H * 0.38, 0.015, DOOR_W / 2, DOOR_H * 0.2, DOOR_T + 0.007),
      box(DOOR_W - 0.16, DOOR_H * 0.38, 0.015, DOOR_W / 2, -DOOR_H * 0.24, DOOR_T + 0.007),
    ];
    this.doorGeo = mergeGeometries(door)!;
    this.beaconGeo = new THREE.CapsuleGeometry(0.05, 0.36, 3, 8).rotateZ(Math.PI / 2).translate(0, TOP + 0.07, FRONT + 0.22);
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, shadow = true): THREE.Mesh => {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = shadow;
      mesh.receiveShadow = shadow;
      this.group.add(mesh);
      return mesh;
    };
    add(this.shell, this.steel);
    add(this.trimGeo, this.trim);
    add(this.holdGeo, this.hold, false);
    add(this.beaconGeo, this.amber, false);
    const hinge = (side: number): THREE.Group => {
      const g = new THREE.Group();
      g.position.set(side * HALF_W, DECK + 0.03 + DOOR_H / 2, BACK);
      const mesh = new THREE.Mesh(this.doorGeo, this.steel);
      mesh.castShadow = true;
      // The right door is the left one mirrored: it reaches across toward -X.
      if (side > 0) mesh.scale.x = -1;
      g.add(mesh);
      this.group.add(g);
      return g;
    };
    this.left = hinge(-1);
    this.right = hinge(1);
    this.bags = new THREE.InstancedMesh(this.bagGeo, this.bagMat, TRUCK_BAGS);
    this.bags.count = 0;
    this.bags.castShadow = true;
    this.bags.frustumCulled = false;
    this.group.add(this.bags);
    this.group.matrixAutoUpdate = false;
    this.group.visible = false;
    this.group.name = 'armored-truck';
  }

  /** How open the doors are drawn (0 shut, 1 blown wide), for tests. */
  get doors(): number {
    return this.open;
  }

  /**
   * Each frame: the truck's body matrix (from the car fleet, so the box rides the cab exactly), or null while no truck is
   * drawn; whether its doors are blown; and how many bags are left in the hold.
   */
  update(body: THREE.Matrix4 | null, doorsOpen: boolean, bags: number, dt: number): void {
    this.group.visible = !!body;
    if (!body) {
      this.open = 0;
      this.wantOpen = false;
      return;
    }
    // A new run (doors shut again) snaps them shut; a breach swings them out fast, as the blast throws them.
    if (!doorsOpen) this.open = 0;
    this.wantOpen = doorsOpen;
    if (this.wantOpen && this.open < 1) this.open = Math.min(1, this.open + dt * OPEN_RATE * (1.2 - this.open));
    const swing = this.open * OPEN_ANGLE;
    this.left.rotation.y = -swing;
    this.right.rotation.y = swing;
    this.group.matrix.copy(body);
    this.group.matrixWorldNeedsUpdate = true;
    const n = Math.max(0, Math.min(TRUCK_BAGS, bags));
    for (let i = 0; i < n; i++) {
      // Two rows across the floor, front to back, a little askew.
      const x = (i % 2 ? 0.32 : -0.32) + ((i * 37) % 7) * 0.01;
      const z = HOLD_FRONT + 0.3 + Math.floor(i / 2) * 0.55;
      this.m.makeRotationY(0.15 * ((i % 3) - 1)).setPosition(x, DECK + 0.13, z);
      this.bags.setMatrixAt(i, this.m);
    }
    this.bags.count = n;
    this.bags.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.group.removeFromParent();
    this.bags.dispose();
    for (const g of [this.shell, this.trimGeo, this.holdGeo, this.doorGeo, this.beaconGeo, this.bagGeo]) g.dispose();
    for (const m of [this.steel, this.trim, this.hold, this.amber, this.bagMat]) m.dispose();
  }
}
