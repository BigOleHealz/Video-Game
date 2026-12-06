import type { Placement } from './plan';

/** One material's slice of a kit piece, as loaded from the kit glTF (float, indexed). */
export interface PiecePart {
  position: Float32Array;
  normal: Float32Array;
  uv: Float32Array;
  index: ArrayLike<number>;
}

export type KitPieces = Map<string, Map<string, PiecePart>>;

/** Merged geometry for one material. `color` is the stucco or awning tint; on glass its red channel is the night glow, green and blue the vertex's place up and across its pane. */
export interface MergedPart {
  position: Float32Array;
  normal: Float32Array;
  uv: Float32Array;
  color: Float32Array;
  index: Uint32Array;
}

/** Materials whose vertex colour carries a per-placement value (window glow, or a signal's phase group) instead of a tint. */
const GLASS = new Set(['glass', 'shopglass', 'signal-red', 'signal-amber', 'signal-green']);

/** Glass whose vertex colour also carries the vertex's place in its pane (green up, blue across). */
const PANE_GLASS = new Set(['glass', 'shopglass']);

/** A piece part's extent in its own x and y (a window module's pane), with a floor on the size so a sliver can't divide by 0. */
export function paneBounds(part: PiecePart): { x0: number; y0: number; w: number; h: number } {
  let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (let k = 0; k < part.position.length; k += 3) {
    const x = part.position[k]!, y = part.position[k + 1]!;
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  return { x0, y0, w: Math.max(x1 - x0, 1e-3), h: Math.max(y1 - y0, 1e-3) };
}

function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

export function hexToLinear(hex: number): [number, number, number] {
  return [srgbToLinear(((hex >> 16) & 255) / 255), srgbToLinear(((hex >> 8) & 255) / 255), srgbToLinear((hex & 255) / 255)];
}

function vertexColor(material: string, piece: string, p: Placement): [number, number, number] {
  if (GLASS.has(material)) return [p.lit, p.lit, p.lit];
  if (material === 'stucco') return hexToLinear(p.tint);
  if (material === 'metal' && (piece === 'awning' || piece === 'traffic-signal')) return hexToLinear(p.accent);
  return [1, 1, 1];
}

/**
 * Bakes placements into one merged geometry per material. Positions are rotated about +Y,
 * stretched and moved; normals take the inverse stretch so lighting stays right on stretched pieces.
 */
export function assemble(kit: KitPieces, placements: readonly Placement[]): Map<string, MergedPart> {
  const sizes = new Map<string, { verts: number; idx: number }>();
  for (const p of placements) {
    const piece = kit.get(p.piece);
    if (!piece) throw new Error(`kit has no piece "${p.piece}"`);
    for (const [m, part] of piece) {
      const s = sizes.get(m) ?? { verts: 0, idx: 0 };
      s.verts += part.position.length / 3;
      s.idx += part.index.length;
      sizes.set(m, s);
    }
  }
  const out = new Map<string, MergedPart>();
  const cursor = new Map<string, { v: number; i: number }>();
  for (const [m, s] of sizes) {
    out.set(m, { position: new Float32Array(s.verts * 3), normal: new Float32Array(s.verts * 3), uv: new Float32Array(s.verts * 2), color: new Float32Array(s.verts * 3), index: new Uint32Array(s.idx) });
    cursor.set(m, { v: 0, i: 0 });
  }
  for (const p of placements) {
    const cos = Math.cos(p.yaw);
    const sin = Math.sin(p.yaw);
    for (const [m, part] of kit.get(p.piece)!) {
      const dst = out.get(m)!;
      const c = cursor.get(m)!;
      const [r, g, b] = vertexColor(m, p.piece, p);
      const count = part.position.length / 3;
      // Window glass carries where each vertex sits in its pane (green: up the pane, blue: across it), so the night
      // glow can light a room from its ceiling and draw curtains, instead of filling the pane with one flat tone.
      const pane = PANE_GLASS.has(m) ? paneBounds(part) : null;
      for (let k = 0; k < count; k++) {
        const lx = part.position[k * 3]! * p.sx;
        const ly = part.position[k * 3 + 1]! * p.sy;
        const lz = part.position[k * 3 + 2]! * p.sz;
        const o = (c.v + k) * 3;
        // Rotation about +Y by yaw: local +X -> (cos, 0, -sin), local +Z -> (sin, 0, cos).
        dst.position[o] = p.x + lx * cos + lz * sin;
        dst.position[o + 1] = p.y + ly;
        dst.position[o + 2] = p.z - lx * sin + lz * cos;
        let nx = part.normal[k * 3]! / p.sx;
        let ny = part.normal[k * 3 + 1]! / p.sy;
        let nz = part.normal[k * 3 + 2]! / p.sz;
        const len = Math.hypot(nx, ny, nz) || 1;
        nx /= len;
        ny /= len;
        nz /= len;
        dst.normal[o] = nx * cos + nz * sin;
        dst.normal[o + 1] = ny;
        dst.normal[o + 2] = -nx * sin + nz * cos;
        dst.uv[(c.v + k) * 2] = part.uv[k * 2]! + p.u;
        dst.uv[(c.v + k) * 2 + 1] = part.uv[k * 2 + 1]! + p.v;
        dst.color[o] = r;
        dst.color[o + 1] = pane ? (part.position[k * 3 + 1]! - pane.y0) / pane.h : g;
        dst.color[o + 2] = pane ? (part.position[k * 3]! - pane.x0) / pane.w : b;
      }
      for (let k = 0; k < part.index.length; k++) dst.index[c.i + k] = part.index[k]! + c.v;
      c.v += count;
      c.i += part.index.length;
    }
  }
  return out;
}

export function triangleCount(parts: Map<string, MergedPart>): number {
  let n = 0;
  for (const p of parts.values()) n += p.index.length / 3;
  return n;
}
