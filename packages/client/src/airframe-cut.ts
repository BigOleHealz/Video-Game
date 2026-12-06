/**
 * Cutting an aircraft model into its moving parts at load time: the main and tail rotors of a helicopter (the source
 * models have them merged into the body), and the F-35B's landing gear. Pure functions over triangle positions in the
 * source model's own units and frame, so they're testable and the preview tool can run them too.
 */

/** A rotor: a disc of triangles about `hub`, perpendicular to `axis` ('y' main rotors, 'x' or 'z' tail rotors). */
export interface RotorCut {
  hub: readonly [number, number, number];
  axis: 'x' | 'y' | 'z';
  /** Disc radius, and how far either side of the disc's plane (along the axis) a triangle may reach. */
  radius: number;
  band: number;
  /** Triangles within this radius of the axis must also be wholly on the far side of `hubFloor` along it (the hub, not the cowling under it). */
  core?: number;
  hubFloor?: number;
  /** For a tail rotor beside the fin: the triangle's side of the fin (the offset along the axis must have this sign). */
  side?: 1 | -1;
  /** Skip triangles wholly inside this box (a patch of fin skin the disc overlaps). */
  exclude?: BoxCut;
}

/** A box of triangles to pull out as one part (wheels and legs), in model units. */
export interface BoxCut {
  min: readonly [number, number, number];
  max: readonly [number, number, number];
}

const AXES = { x: 0, y: 1, z: 2 } as const;

/** Whether all three corners of triangle `t` (in a flat position array) lie in the rotor's disc. */
function inRotor(pos: ArrayLike<number>, t: number, cut: RotorCut): boolean {
  if (cut.exclude && inBox(pos, t, cut.exclude)) return false;
  const a = AXES[cut.axis];
  for (let k = 0; k < 3; k++) {
    const i = (t * 3 + k) * 3;
    const off = [pos[i]! - cut.hub[0], pos[i + 1]! - cut.hub[1], pos[i + 2]! - cut.hub[2]];
    const along = off[a]!;
    if (Math.abs(along) > cut.band) return false;
    if (cut.side && along * cut.side < 0) return false;
    let r2 = 0;
    for (let c = 0; c < 3; c++) if (c !== a) r2 += off[c]! * off[c]!;
    if (r2 > cut.radius * cut.radius) return false;
    if (cut.core !== undefined && r2 < cut.core * cut.core && along < (cut.hubFloor ?? -Infinity)) return false;
  }
  return true;
}

function inBox(pos: ArrayLike<number>, t: number, box: BoxCut): boolean {
  for (let k = 0; k < 3; k++) {
    const i = (t * 3 + k) * 3;
    for (let c = 0; c < 3; c++) if (pos[i + c]! < box.min[c]! || pos[i + c]! > box.max[c]!) return false;
  }
  return true;
}

/** The label of a triangle that is removed from the model altogether. */
export const STRIPPED = 255;

/**
 * Labels each triangle of a non-indexed position array: 0 the body, 1 + i the i-th rotor of `rotors`, then
 * 1 + rotors.length + j the j-th box of `boxes`. The first part that takes a triangle keeps it. Triangles inside a `strip`
 * box get STRIPPED and belong to no part (the Apache's radar dome, which the owner doesn't want).
 */
export function labelTriangles(pos: ArrayLike<number>, rotors: readonly RotorCut[], boxes: readonly BoxCut[] = [], strip: readonly BoxCut[] = []): Uint8Array {
  const n = Math.floor(pos.length / 9);
  const out = new Uint8Array(n);
  for (let t = 0; t < n; t++) {
    let label = 0;
    // Triangles wholly inside a strip box are dropped (label STRIPPED), before any part can take them.
    for (let s = 0; s < strip.length && !label; s++) if (inBox(pos, t, strip[s]!)) label = STRIPPED;
    for (let r = 0; r < rotors.length && !label; r++) if (inRotor(pos, t, rotors[r]!)) label = 1 + r;
    for (let b = 0; b < boxes.length && !label; b++) if (inBox(pos, t, boxes[b]!)) label = 1 + rotors.length + b;
    out[t] = label;
  }
  return out;
}

/** Share of the gear cycle the legs take to fold; the doors close over the rest (and open first coming down). */
const LEGS_SHARE = 0.72;

/**
 * Where the gear is in its cycle, from `stow` (0 down and locked .. 1 stowed): the legs fold over the first part of
 * it, then the doors swing shut. Run backwards the doors open first and the legs come down through them. Pure.
 */
export function gearPhase(stow: number): { legs: number; doors: number } {
  const s = Math.max(0, Math.min(1, stow));
  return { legs: Math.min(1, s / LEGS_SHARE), doors: Math.max(0, (s - LEGS_SHARE) / (1 - LEGS_SHARE)) };
}

/** Moves every triangle wholly inside a slide's box by its offset (a flat, non-indexed position array). */
export function slideTriangles(pos: Float32Array, slides: readonly { cut: BoxCut; by: readonly [number, number, number] }[]): void {
  const n = Math.floor(pos.length / 9);
  for (let t = 0; t < n; t++) {
    for (const { cut, by } of slides) {
      let inside = true;
      for (let k = 0; k < 9 && inside; k++) {
        const v = pos[t * 9 + k]!;
        const c = k % 3;
        if (v < cut.min[c]! || v > cut.max[c]!) inside = false;
      }
      if (!inside) continue;
      for (let k = 0; k < 9; k++) pos[t * 9 + k] = pos[t * 9 + k]! + by[k % 3]!;
      break;
    }
  }
}

/**
 * For a model whose gear comes from a finer LOD than its body: strips (in place) every triangle of `labels` that belongs
 * to the other source. In the body's own LOD the gear and door labels [gearFrom, gearTo) go; in the fine LOD everything
 * else does.
 */
export function splitGearSource(labels: Uint8Array, gearFrom: number, gearTo: number, fine: boolean): void {
  for (let t = 0; t < labels.length; t++) {
    const l = labels[t]!;
    if (l !== STRIPPED && (l >= gearFrom && l < gearTo) !== fine) labels[t] = STRIPPED;
  }
}
