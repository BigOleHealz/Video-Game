import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BOARD_END_Z, BOARD_TIP, DIVE_HEIGHT, DIVE_SPRING_TICKS, DIVE_TOWER, DivePhase, LADDER_FOOT, LADDER_REACH, MoveMode, TICK_DT, WATER_LEVEL } from '@game/shared';
import type { DivePose } from './locomotion';

/** A player's place in the high-dive, for the clips; null when they aren't on it. */
export function divePose(p: { mode?: number; side?: number; move?: number; y: number }): DivePose | null {
  if (p.mode !== MoveMode.Dive) return null;
  return { phase: p.side ?? DivePhase.Climb, seconds: (p.move ?? 0) * TICK_DT, spring: DIVE_SPRING_TICKS * TICK_DT, wet: p.y < WATER_LEVEL };
}

/** What the high-dive tells the player: climb at the ladder, jump at the end of the board. Pure, for tests. */
export function divePrompt(p: { x: number; z: number; y: number; mode?: number; side?: number }, onFoot: boolean, touch: boolean): string | null {
  if (!onFoot) return null;
  if (p.mode === MoveMode.Dive) return p.side === DivePhase.Ready ? (touch ? 'Tap JUMP, or push forward, to jump' : 'Space, E or forward to jump') : null;
  if (p.mode || p.y > 0.5 || Math.hypot(p.x - LADDER_FOOT.x, p.z - LADDER_FOOT.z) > LADDER_REACH) return null;
  return touch ? 'Tap CLIMB for the high-dive' : 'Press E to climb the high-dive';
}

const std = (color: number, roughness: number, metalness = 0): THREE.MeshStandardNodeMaterial => new THREE.MeshStandardNodeMaterial({ color, roughness, metalness });
const box = (w: number, h: number, d: number, x: number, y: number, z: number): THREE.BufferGeometry => new THREE.BoxGeometry(w, h, d).translate(x, y, z);

/**
 * The East Quay high-dive: a white steel frame on four legs (matching the server's collision box), a ladder
 * up its south face, a railed deck at DIVE_HEIGHT and a board out over the water. Placeholder dressing in the
 * same spirit as the fuel pumps; three draws, built once.
 */
export class DiveView {
  readonly group = new THREE.Group();
  private readonly materials: THREE.Material[] = [];
  private readonly reach: number;

  /** Hidden past `drawDistance` (plus its own height), so it costs nothing from the far side of the bay. */
  constructor(shadows: boolean, drawDistance: number) {
    this.reach = drawDistance + DIVE_HEIGHT;
    this.group.name = 'high-dive';
    const { x, z, hx, hz } = DIVE_TOWER;
    const steel: THREE.BufferGeometry[] = [];
    const deck: THREE.BufferGeometry[] = [];
    const board: THREE.BufferGeometry[] = [];
    const leg = 0.14;
    const H = DIVE_HEIGHT;
    // Legs at the corners, braced every 1.5 m with rails on all four faces.
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) steel.push(box(leg, H, leg, x + sx * (hx - leg / 2), H / 2, z + sz * (hz - leg / 2)));
    for (let y = 1.5; y < H - 0.2; y += 1.5) {
      for (const sz of [-1, 1]) steel.push(box(hx * 2, 0.08, 0.08, x, y, z + sz * (hz - 0.04)));
      for (const sx of [-1, 1]) steel.push(box(0.08, 0.08, hz * 2, x + sx * (hx - 0.04), y, z));
    }
    // The ladder on the south face: two stiles and a rung every 0.3 m, standing just proud of the frame.
    const lz = z + hz + 0.06;
    for (const sx of [-1, 1]) steel.push(box(0.05, H + 1.0, 0.05, x + sx * 0.25, (H + 1.0) / 2, lz));
    for (let y = 0.3; y < H; y += 0.3) steel.push(box(0.5, 0.035, 0.035, x, y, lz));
    // The deck over the frame, railed on three sides (open to the board on the north).
    deck.push(box(hx * 2 + 0.2, 0.12, hz * 2 + 0.2, x, H - 0.06, z));
    const rail = 1.05;
    for (const sx of [-1, 1]) {
      steel.push(box(0.05, rail, 0.05, x + sx * (hx + 0.08), H + rail / 2, z - hz));
      steel.push(box(0.05, 0.05, hz * 2 + 0.2, x + sx * (hx + 0.08), H + rail, z));
      steel.push(box(0.05, 0.05, hz * 2 + 0.2, x + sx * (hx + 0.08), H + rail / 2, z));
    }
    // The south rail has the ladder's gap in it.
    for (const sx of [-1, 1]) steel.push(box(hx - 0.3, 0.05, 0.05, x + sx * (0.3 + (hx - 0.3) / 2 + 0.04), H + rail, z + hz + 0.08));
    // The board: from the deck's north edge out past the tip, with a short pedestal under its root.
    const from = z - hz;
    const length = from - BOARD_END_Z;
    board.push(box(0.6, 0.08, length, BOARD_TIP.x, H - 0.04, from - length / 2));
    steel.push(box(0.5, 0.25, 0.4, x, H - 0.2, from - 0.2));
    const parts: [THREE.BufferGeometry[], THREE.Material][] = [
      [steel, std(0xe8e9e6, 0.5, 0.3)],
      [deck, std(0x8d8e88, 0.9)],
      [board, std(0x2f6fa8, 0.6)],
    ];
    for (const [geos, mat] of parts) {
      const merged = mergeGeometries(geos, false)!;
      for (const g of geos) g.dispose();
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = shadows;
      mesh.receiveShadow = true;
      this.group.add(mesh);
      this.materials.push(mat);
    }
  }

  update(camera: THREE.Vector3): void {
    this.group.visible = Math.hypot(camera.x - DIVE_TOWER.x, camera.z - DIVE_TOWER.z) < this.reach;
  }

  dispose(): void {
    this.group.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    for (const m of this.materials) m.dispose();
    this.group.removeFromParent();
  }
}
