import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BUILDING_LADDER_HALF, BUILDING_LADDER_RAILS, BUILDING_RUNG_PITCH, type BuildingLadder } from '@game/shared';
import { paint } from './rental-shack-view';
import { WALL_RUNGS_OUT, wallRungs } from './ladder-pose';

/**
 * The ladders up buildings' walls (shared world/building-ladders.ts): two galvanised rails standing off the wall on
 * brackets, rungs every BUILDING_RUNG_PITCH, and the rails going on past the roof's edge as handholds, curving over
 * onto it. One mesh for them all (one draw), each ladder hidden past the draw distance with the group.
 */
const STEEL = 0x9ea4a8;
const BRACKET = 0x5d6266;
/** Warm-up frames drawn before the distance check, so the soak's GPU count sees the mesh uploaded. */
const WARM_FRAMES = 3;

const solid = (g: THREE.BufferGeometry, color: number): THREE.BufferGeometry => paint(g.index ? g.toNonIndexed() : g, color);

/** One ladder's parts, built facing +x (out from a wall at x 0) and turned onto its wall. */
export function ladderParts(l: BuildingLadder): THREE.BufferGeometry[] {
  const parts: THREE.BufferGeometry[] = [];
  const h = l.top - l.foot;
  const out = WALL_RUNGS_OUT;
  const half = BUILDING_LADDER_HALF;
  const add = (g: THREE.BufferGeometry, color: number) => parts.push(solid(g, color));
  for (const s of [-1, 1]) {
    // The rail, up past the edge, and over onto the roof.
    add(new THREE.BoxGeometry(0.05, h + BUILDING_LADDER_RAILS, 0.06).translate(out, (h + BUILDING_LADDER_RAILS) / 2, s * half), STEEL);
    add(new THREE.BoxGeometry(out + 0.35, 0.05, 0.06).translate((out - 0.35) / 2, h + BUILDING_LADDER_RAILS, s * half), STEEL);
    // Brackets back to the wall every 3 m.
    for (let y = 1.5; y < h; y += 3) add(new THREE.BoxGeometry(out, 0.06, 0.06).translate(out / 2, y, s * half), BRACKET);
  }
  for (let i = 1; i <= wallRungs(l); i++) add(new THREE.BoxGeometry(0.035, 0.035, half * 2).translate(out, i * BUILDING_RUNG_PITCH, 0), STEEL);
  const yaw = Math.atan2(l.nz, l.nx);
  for (const p of parts) p.rotateY(-yaw).translate(l.x, l.foot, l.z);
  return parts;
}

export class BuildingLaddersView {
  readonly group = new THREE.Group();
  private readonly material = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.6 });
  private warm = WARM_FRAMES;

  constructor(private readonly ladders: readonly BuildingLadder[], private readonly drawDistance: number) {
    this.group.name = 'building-ladders';
    const parts = ladders.flatMap(ladderParts);
    if (parts.length) {
      const mesh = new THREE.Mesh(mergeGeometries(parts, false)!, this.material);
      mesh.name = 'building-ladders';
      this.group.add(mesh);
    }
    for (const p of parts) p.dispose();
  }

  update(camera: THREE.Vector3): void {
    if (this.warm > 0) {
      this.warm--;
      this.group.visible = true;
      return;
    }
    this.group.visible = this.ladders.some((l) => Math.hypot(camera.x - l.x, camera.z - l.z) < this.drawDistance);
  }

  dispose(): void {
    this.group.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    this.material.dispose();
    this.group.removeFromParent();
  }
}
