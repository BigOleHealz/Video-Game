import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { AIRPORT_TOWER, airportTowerStatics, SHAFT_DOOR, TOWER_HATCH, towerStair, type StaticBox } from '@game/shared';
import { paint } from './rental-shack-view';
import { sortParts, surfaceMeshes, type AirportSurfaces } from './airport-surfaces';

/**
 * The airport's control tower (shared world/airport-tower.ts has the plan and colliders): a concrete shaft on a base
 * building, an eight-sided glazed cab leaning out over a walkway ring, and a roof with a radar dome, a mast and its
 * red obstruction light. Inside, a stair winds up the hollow shaft to a hatch in the cab's floor. One mesh with vertex
 * colours (one draw), hidden past the draw distance.
 */
const CONCRETE = 0xcfd0cb;
const CONCRETE_DARK = 0xa9aba6;
const GLASS = 0x1e3a44;
const FRAME = 0x2a2e31;
const WHITE = 0xf0f0ec;
const RED = 0xd23a2e;

const solid = (g: THREE.BufferGeometry, color: number): THREE.BufferGeometry => paint(g.index ? g.toNonIndexed() : g, color);
const box = (w: number, h: number, d: number, x: number, y: number, z: number, color: number): THREE.BufferGeometry => solid(new THREE.BoxGeometry(w, h, d).translate(x, y, z), color);

/** The cab's floor: an octagon `r` to its corners, flat at y 0 round the tower's centre, open over the hatch. */
function cabFloor(r: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4 + Math.PI / 8;
    if (i === 0) shape.moveTo(r * Math.cos(a), r * Math.sin(a));
    else shape.lineTo(r * Math.cos(a), r * Math.sin(a));
  }
  shape.closePath();
  // Drawn in x and -z (the shape's y), then laid flat.
  const h = TOWER_HATCH;
  const hole = new THREE.Path();
  hole.moveTo(h.x0, -h.z0);
  hole.lineTo(h.x0, -h.z1);
  hole.lineTo(h.x1, -h.z1);
  hole.lineTo(h.x1, -h.z0);
  hole.closePath();
  shape.holes.push(hole);
  return new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2);
}

/** A collider drawn as it stands. */
const solidBox = (b: StaticBox, color: number): THREE.BufferGeometry => box(b.hx * 2, b.hy * 2, b.hz * 2, b.x, b.y, b.z, color);

/**
 * A band round a box's four outside faces (its walls are hollow now, so a band can't be one box through them): `h`
 * high at `y`, standing `out` proud.
 */
function band(hx: number, hz: number, x: number, y: number, z: number, h: number, out: number, color: number): THREE.BufferGeometry[] {
  return [
    box(hx * 2 + out * 2, h, out, x, y, z - hz - out / 2, color),
    box(hx * 2 + out * 2, h, out, x, y, z + hz + out / 2, color),
    box(out, h, hz * 2, x - hx - out / 2, y, z, color),
    box(out, h, hz * 2, x + hx + out / 2, y, z, color),
  ];
}

/** The tower's drawn parts (non-indexed, vertex-coloured), to merge into one mesh. */
export function towerParts(): THREE.BufferGeometry[] {
  const t = AIRPORT_TOWER;
  const out: THREE.BufferGeometry[] = [];
  const statics = airportTowerStatics();
  const [baseShell, shaftWalls, rails, core] = [statics.slice(0, 10), statics.slice(10, 16), statics.slice(20, 22), statics[31]!];
  // The base building: concrete walls and roof round its door, a dark window band round it above the door's head, a
  // parapet round the roof's edge, and a frame round the door on the south side.
  for (const b of baseShell) out.push(solidBox(b, CONCRETE));
  out.push(...band(t.baseX, t.baseZ, t.x, 3.6, t.z, 1.0, 0.04, GLASS));
  out.push(...band(t.baseX - 0.15, t.baseZ - 0.15, t.x, t.baseTop + 0.2, t.z, 0.4, 0.3, CONCRETE_DARK));
  const doorFrame = (x0: number, x1: number, z: number) => {
    out.push(box(0.12, t.doorHead + 0.12, 0.08, x0 - 0.06, (t.doorHead + 0.12) / 2, z, FRAME), box(0.12, t.doorHead + 0.12, 0.08, x1 + 0.06, (t.doorHead + 0.12) / 2, z, FRAME));
    out.push(box(x1 - x0 + 0.24, 0.12, 0.08, (x0 + x1) / 2, t.doorHead + 0.06, z, FRAME));
  };
  doorFrame(t.x + t.baseDoorX - t.baseDoorWidth / 2, t.x + t.baseDoorX + t.baseDoorWidth / 2, t.z + t.baseZ + 0.04);
  doorFrame(t.x + SHAFT_DOOR.x0, t.x + SHAFT_DOOR.x1, t.z + t.shaft + 0.04);
  // The shaft: board-marked concrete walls, a rib down each corner, a slit window up the south face and a band every
  // five metres.
  for (const b of shaftWalls) out.push(solidBox(b, CONCRETE));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) out.push(box(0.9, t.shaftTop - t.baseTop, 0.9, t.x + sx * (t.shaft - 0.3), (t.baseTop + t.shaftTop) / 2, t.z + sz * (t.shaft - 0.3), CONCRETE_DARK));
  out.push(box(1.0, t.shaftTop - t.baseTop - 4, 0.08, t.x, (t.baseTop + t.shaftTop) / 2, t.z + t.shaft + 0.04, GLASS));
  for (let y = t.baseTop + 5; y < t.shaftTop - 2; y += 5) out.push(...band(t.shaft, t.shaft, t.x, y, t.z, 0.25, 0.05, CONCRETE_DARK));
  // Inside: the core and the stair winding round it, its treads with a pale nosing, and the rail round the hatch.
  out.push(solidBox(core, CONCRETE_DARK));
  for (const step of towerStair()) {
    out.push(solidBox(step, step.landing ? CONCRETE_DARK : CONCRETE));
    if (!step.landing) out.push(box(step.hx * 2 + 0.01, 0.02, step.hz * 2 + 0.01, step.x, step.top + 0.005, step.z, WHITE));
  }
  for (const r of rails) out.push(solidBox(r, FRAME));
  // The cab: a walkway ring with a rail, eight leaning panes between frames, and a roof oversailing them.
  const ring = t.cab + 0.9;
  const eight = (r: number) => r / Math.cos(Math.PI / 8);
  out.push(solid(new THREE.CylinderGeometry(eight(ring), eight(t.shaft + 1), 1.2, 8, 1, true).rotateY(Math.PI / 8).translate(t.x, t.shaftTop - 0.6, t.z), CONCRETE_DARK));
  out.push(solid(cabFloor(eight(ring)).translate(t.x, t.shaftTop, t.z), CONCRETE_DARK));
  out.push(solid(new THREE.TorusGeometry(eight(ring) - 0.1, 0.05, 6, 8).rotateX(Math.PI / 2).rotateY(Math.PI / 8).translate(t.x, t.shaftTop + 1.05, t.z), FRAME));
  const glassH = t.cabTop - 0.6 - (t.shaftTop + 0.9);
  out.push(solid(new THREE.CylinderGeometry(eight(t.cab), eight(t.cab - 1.1), 0.9, 8, 1, true).rotateY(Math.PI / 8).translate(t.x, t.shaftTop + 0.45, t.z), WHITE));
  out.push(solid(new THREE.CylinderGeometry(eight(t.cab + 0.5), eight(t.cab - 1.1), glassH, 8, 1, true).rotateY(Math.PI / 8).translate(t.x, t.shaftTop + 0.9 + glassH / 2, t.z), GLASS));
  for (let i = 0; i < 8; i++) {
    const a = Math.PI / 8 + (i * Math.PI) / 4;
    const lean = Math.atan2(1.6, glassH);
    const post = new THREE.BoxGeometry(0.22, Math.hypot(glassH, 1.6) + 0.1, 0.22).rotateZ(-lean).translate(eight(t.cab - 0.3), t.shaftTop + 0.9 + glassH / 2, 0).rotateY(-a).translate(t.x, 0, t.z);
    out.push(solid(post, WHITE));
  }
  out.push(solid(new THREE.CylinderGeometry(eight(t.cab + 0.9), eight(t.cab + 0.9), 0.6, 8).rotateY(Math.PI / 8).translate(t.x, t.cabTop - 0.3, t.z), WHITE));
  // On the roof: a radar dome, the mast in red and white bands, and its obstruction light.
  out.push(solid(new THREE.SphereGeometry(1.3, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2).translate(t.x - 2.6, t.cabTop, t.z - 1.5), WHITE));
  const mast = t.mastTop - t.cabTop;
  for (let i = 0; i < 4; i++) out.push(solid(new THREE.CylinderGeometry(0.12, 0.16, mast / 4, 8).translate(t.x + 2, t.cabTop + (i + 0.5) * (mast / 4), t.z + 1), i % 2 ? WHITE : RED));
  out.push(solid(new THREE.SphereGeometry(0.28, 8, 6).translate(t.x + 2, t.mastTop + 0.2, t.z + 1), RED));
  return out;
}

export class AirportTowerView {
  readonly group = new THREE.Group();
  private readonly material = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.1, side: THREE.DoubleSide });
  private readonly reach: number;

  /** Hidden past `drawDistance` (plus its own height, as it stands over everything round it). */
  constructor(shadows: boolean, drawDistance: number, surfaces?: AirportSurfaces) {
    this.reach = drawDistance + AIRPORT_TOWER.mastTop;
    this.group.name = 'airport-tower';
    const parts = towerParts();
    if (surfaces) {
      // Board-marked concrete for the shaft and base, the kit's glass round the cab (airport-surfaces.ts).
      const sorted = sortParts(parts, [['concrete', [CONCRETE, CONCRETE_DARK], true], ['glass', [GLASS], false]]);
      for (const m of surfaceMeshes(sorted, { concrete: surfaces.concrete, glass: surfaces.glass }, this.material, 'control-tower', shadows)) this.group.add(m);
      return;
    }
    const mesh = new THREE.Mesh(mergeGeometries(parts, false)!, this.material);
    for (const p of parts) p.dispose();
    mesh.name = 'control-tower';
    mesh.castShadow = shadows;
    mesh.receiveShadow = true;
    this.group.add(mesh);
  }

  update(camera: THREE.Vector3): void {
    this.group.visible = Math.hypot(camera.x - AIRPORT_TOWER.x, camera.z - AIRPORT_TOWER.z) < this.reach;
  }

  dispose(): void {
    this.group.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    this.material.dispose();
    this.group.removeFromParent();
  }
}
