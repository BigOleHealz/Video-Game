import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { AIRPORT_BUSES, CAR_BAY, CAR_PARK, GARDEN_BED, gardenHedge, SHUTTLE_BUS, TERMINAL_PLANTERS } from '@game/shared';
import { paint } from './rental-shack-view';

/**
 * The airport's car park and planting (shared world/airport-car-park.ts has the plan and colliders): white bay lines
 * and a yellow-boxed bus lane where the two shuttle buses stand, a garden bed of lawn, shrubs and flowers inside a clipped
 * hedge, and the planters by the terminal's entrance. The parked cars and the buses are the room's own vehicles, drawn
 * with the rest (the buses by armor-view.ts). One mesh with vertex colours (one draw), hidden past the draw distance.
 */
const LINE = 0xe9e9e4;
const YELLOW = 0xe2b62a;
const HEDGE = 0x2f5a2a;
const LAWN = 0x4f8a3c;
const SHRUB = 0x3a6f31;
const SOIL = 0x4a3526;
const PLANTER = 0xb8b4aa;
const FLOWERS = [0xd9486a, 0xf0c33c, 0xe8e4f0, 0xb04ad0] as const;

const solid = (g: THREE.BufferGeometry, color: number): THREE.BufferGeometry => paint(g.index ? g.toNonIndexed() : g, color);
const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, color: number): THREE.BufferGeometry =>
  solid(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), color);

/** Every drawn part of the car park and planting (non-indexed, vertex-coloured), to merge into one mesh. */
export function carParkParts(): THREE.BufferGeometry[] {
  const P = CAR_PARK;
  const out: THREE.BufferGeometry[] = [];
  const y = 0.035;
  // Bay lines: one between each pair of bays and a line across their heads.
  for (let i = 0; i <= CAR_BAY.count; i++) {
    const x = P.west + 1 + CAR_BAY.width * i;
    out.push(box(x - 0.06, x + 0.06, 0.02, y, P.north + 0.3, P.north + 0.3 + CAR_BAY.depth, LINE));
  }
  out.push(box(P.west + 1, P.west + 1 + CAR_BAY.width * CAR_BAY.count, 0.02, y, P.north + 0.24, P.north + 0.36, LINE));
  // The bus lane: a yellow box round the two stands.
  const b0 = AIRPORT_BUSES[0]!;
  const b1 = AIRPORT_BUSES[AIRPORT_BUSES.length - 1]!;
  const [lw, le, ln, ls] = [b0.x - SHUTTLE_BUS.length / 2 - 0.6, b1.x + SHUTTLE_BUS.length / 2 + 0.6, b0.z - SHUTTLE_BUS.width / 2 - 0.35, b0.z + SHUTTLE_BUS.width / 2 + 0.3];
  out.push(box(lw, le, 0.02, y, ln - 0.07, ln + 0.07, YELLOW), box(lw, le, 0.02, y, ls - 0.07, ls + 0.07, YELLOW));
  out.push(box(lw - 0.07, lw + 0.07, 0.02, y, ln, ls, YELLOW), box(le - 0.07, le + 0.07, 0.02, y, ln, ls, YELLOW));
  // The garden: lawn inside the hedge, a soil bed of flowers down the middle, and shrubs in the corners.
  const g = GARDEN_BED;
  out.push(box(g.west, g.east, 0, 0.06, g.north, g.south, LAWN));
  for (const h of gardenHedge()) out.push(box(h.x - h.hx, h.x + h.hx, 0, h.y + h.hy, h.z - h.hz, h.z + h.hz, HEDGE));
  const [gx, gz] = [(g.west + g.east) / 2, (g.north + g.south) / 2];
  out.push(box(gx - 2.6, gx + 2.6, 0.06, 0.16, gz - 1.5, gz + 1.5, SOIL));
  for (let i = 0; i < 28; i++) {
    const fx = gx - 2.3 + (i % 7) * 0.77;
    const fz = gz - 1.2 + Math.floor(i / 7) * 0.8;
    out.push(solid(new THREE.SphereGeometry(0.2, 6, 4).scale(1, 0.7, 1).translate(fx, 0.3, fz), FLOWERS[(i * 3 + Math.floor(i / 7)) % FLOWERS.length]!));
  }
  for (const [sx, sz, r] of [[g.west + 2, g.north + 2, 0.9], [g.east - 2, g.north + 2, 1.1], [g.west + 2, g.south - 2, 1.0], [g.east - 2, g.south - 2, 0.85], [gx, g.north + 1.8, 0.7], [gx, g.south - 1.8, 0.75]] as const) {
    out.push(solid(new THREE.SphereGeometry(r, 9, 6).scale(1, 0.85, 1).translate(sx, r * 0.75, sz), SHRUB));
  }
  // The terminal's planters: a concrete trough of soil with a row of clipped shrubs and flowers between.
  for (const p of TERMINAL_PLANTERS) {
    out.push(box(p.x0, p.x1, 0, p.top, p.z0, p.z1, PLANTER), box(p.x0 + 0.08, p.x1 - 0.08, p.top, p.top + 0.03, p.z0 + 0.08, p.z1 - 0.08, SOIL));
    const px = (p.x0 + p.x1) / 2;
    for (let i = 0; i < 5; i++) {
      const pz = p.z0 + 0.6 + i * ((p.z1 - p.z0 - 1.2) / 4);
      out.push(solid(new THREE.SphereGeometry(0.42, 8, 6).translate(px, p.top + 0.36, pz), i % 2 ? SHRUB : HEDGE));
      if (i < 4) out.push(solid(new THREE.SphereGeometry(0.16, 6, 4).translate(px, p.top + 0.16, pz + (p.z1 - p.z0 - 1.2) / 8), FLOWERS[i % FLOWERS.length]!));
    }
  }
  return out;
}

export class AirportCarParkView {
  readonly group = new THREE.Group();
  private readonly material = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.05 });
  private readonly reach: number;

  /** Hidden past `drawDistance` from the block. */
  constructor(shadows: boolean, drawDistance: number) {
    this.reach = drawDistance;
    this.group.name = 'airport-car-park';
    const parts = carParkParts();
    const mesh = new THREE.Mesh(mergeGeometries(parts, false)!, this.material);
    for (const p of parts) p.dispose();
    mesh.name = 'car-park';
    mesh.castShadow = shadows;
    mesh.receiveShadow = true;
    this.group.add(mesh);
  }

  update(camera: THREE.Vector3): void {
    const dx = Math.max(CAR_PARK.west - 20 - camera.x, 0, camera.x - CAR_PARK.east);
    const dz = Math.max(CAR_PARK.north - camera.z, 0, camera.z - CAR_PARK.south);
    this.group.visible = Math.hypot(dx, dz) < this.reach;
  }

  dispose(): void {
    this.group.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    this.material.dispose();
    this.group.removeFromParent();
  }
}
