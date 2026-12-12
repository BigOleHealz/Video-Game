import * as THREE from 'three/webgpu';
import { MASSING_FOOT, prismCap, prismRings, type Chunk, type DestructibleBuilding, type MiamiBlockout } from '@game/shared';
import { massingTone, ROOF_SHADE, wallShade } from './miami-blockout-view';

/**
 * One of real Miami's buildings once it is cut into chunks (docs/miami/ARCHITECTURE.md §9, F6 #1574), as one mesh's
 * arrays: every chunk's faces, chunk by chunk, so a fallen chunk's triangles are left out of what is drawn.
 *
 * From outside, with nothing down, it is its massing (miami-blockout-view.ts): each wall piece's outer face lies on the
 * outline with the massing's tone and its shade by height, runs down to the massing's foot under the ground, and each
 * roof tile's top is the roof's shade at the roof's height. Everything else is what a hole shows: the walls' inner
 * faces (plaster), the floors' tops (concrete) and undersides (ceilings), the partitions, a floor on the ground, and
 * the broken edges of whatever stands beside a fallen piece (dark concrete).
 *
 * Three vertex buffers (position, normal, colour), drawn with the massing's own material.
 */

/** A face that isn't the outside is drawn this far inside its piece (m): hidden while the piece beside it stands, and never in the plane of a face of another colour. */
const INSET = 0.01;
/** A wall's top, bottom and ends are drawn this far inside it (m): under the floor tile that lies over the wall's top. */
const WALL_INSET = 0.03;
/** Inner faces run this far (m) past their piece's edges, so two pieces side by side leave no crack between them. */
const LAP = 0.004;
/** A partition's faces run this far (m) into the floor under it and the ceiling over it (both drawn INSET inside their tiles). */
const PANEL_LAP = 0.03;
/** The floor on the ground stands this far (m) over the building's base. */
const PAD_Y = 0.08;
/** Outside faces' corners within this (m) of each other are one point (the chunks' boxes are to the millimetre). */
const WELD = 0.004;
const WELD_CELL = 0.008;
/** How far (m) a wall's inner face is drawn back from an end that would stand outside the outline (a corner sharper than a right angle), a step at a time. */
const TRIM_STEP = 0.05;
/** The floor on the ground stops this far inside the massing's outline (m): inside the walls' thickness wherever the fracture's straightened outline lies (up to 0.1 m either side of the massing's). */
const PAD_INSET = 0.17;
/** A point this far in front of an outer face's plane or nearer (m) is taken to be the building's, wrongly outside; further out it is another part's. */
const OUTER_REACH = 0.08;
const TRIM_MOST = 1.2;

/**
 * Interior tones (sRGB): a room's own albedo, about 40% for its walls, 34% for its floors and 31% for its ceilings
 * (linear), warm, so a hole reads as a dim room behind a sunlit wall and not as a pale box lit from within (the first
 * screenshots' plasters were 70 to 75%). Each is darkened further where it lies deep in the building (`occlusion`).
 */
export const PLASTERS = [0xb4a894, 0xb0a690, 0xaeaa9c, 0xb3a39a, 0xb2ab9e, 0xaca28c].map((c) => new THREE.Color(c));
export const FLOOR = new THREE.Color(0xa89c88);
const PAD = new THREE.Color(0x9a968e);
export const CEILING = new THREE.Color(0x9b968d);
/** Broken concrete: the edges of a hole, seen from outside in the sun. */
const BROKEN = new THREE.Color(0x9c8b78);
/**
 * The light a room gets, baked into its faces' colours (`occlusion`). The material lights every face with the whole open
 * sky (its image light, blue), as it lights a facade; a room sees the sky only through its openings, and what light it
 * has is bounced off its own floor and walls, warmer and dimmer. So an interior face takes ROOM_LIGHT of it at the
 * outline, less deeper in (down to DEEP_LIGHT of that, from DEEP_FROM to DEEP_AT m in), tinted warm by which way it
 * faces (a floor sees most of the sky), and its walls darker toward their tops (HEAD_DARK). Measured on Low and Medium
 * screenshots: without it a blown-open room rendered paler and bluer than the shaded facade round it.
 */
const ROOM_LIGHT = 0.55;
const DEEP_LIGHT = 0.5;
const DEEP_FROM = 0.6;
const DEEP_AT = 10;
const HEAD_DARK = 0.16;
export const WALL_TINT = [1, 0.68, 0.48] as const;
export const FLOOR_TINT = [1, 0.5, 0.28] as const;
export const CEILING_TINT = [1, 0.72, 0.56] as const;
/**
 * The floor on the ground, which has no corners inside the building to darken: as a floor halfway in. Under a floor or
 * roof that still stands it is in shade, lit by the sky alone, and takes a floor's warm tint (PAD_SHADE: barely tinted,
 * it rendered a saturated blue there, like water). Once nothing stands over it, it is the slab left in the sun where a
 * building fell, concrete grey and barely tinted (PAD_SUN: a floor's warm tint there read terracotta). MiamiPolyView
 * repaints its vertices (the mesh's first `padVertices`) when the last floor over it comes down or stands again.
 */
const PAD_LIGHT = 0.75;
const PAD_SHADE = FLOOR_TINT;
const PAD_SUN = [1, 0.9, 0.8] as const;

/** The ground floor's colour (linear): `open` to the sky, or under a floor or roof that stands. */
export function padColour(open: boolean): [number, number, number] {
  const tint = open ? PAD_SUN : PAD_SHADE;
  return [PAD.r * PAD_LIGHT * ROOM_LIGHT * tint[0], PAD.g * PAD_LIGHT * ROOM_LIGHT * tint[1], PAD.b * PAD_LIGHT * ROOM_LIGHT * tint[2]];
}

export interface PolyMesh {
  position: Float32Array;
  normal: Float32Array;
  color: Float32Array;
  /**
   * Every triangle, the outer shell first: chunk by chunk, what can be seen from outside (the outer faces, the roof,
   * the walls' inner faces behind a hole, and the walls', roofs' and floors' broken edges), up to `shell`; then the
   * interior: the floor on the ground (`pad` entries) and chunk by chunk the floors' tops, the ceilings, the partitions
   * and their edges. Far off only the shell is drawn (MiamiPolyView: SHELL_FROM).
   */
  index: Uint32Array;
  /** Where the interior starts in `index`. */
  shell: number;
  /** How many of the interior's first entries are the floor on the ground (drawn whatever stands). */
  pad: number;
  /** How many of the first vertices are that floor's (MiamiPolyView repaints them: padColour). */
  padVertices: number;
  /**
   * Per chunk (by id - first), RUN entries, twice: where its run of the shell starts in `index`, where its broken
   * edges start there (the faces before them are drawn whenever it stands, these only beside a fallen piece) and where
   * the run ends; then the same for its run of the interior.
   */
  runs: Uint32Array;
  /** Where each of the outside faces' triangles starts in `index` (the faces that are the massing's: tests and the debug readout). */
  outside: Uint32Array;
  /**
   * The broken edges, face by face, FACE entries each: where it starts and ends in `index`, then up to FACE - 2 of the
   * chunks it lies against (by id - first; -1 pads). It is drawn while its own chunk stands and one of those is down.
   * A first neighbour of FACE_LOOSE: it lies against none (a panel's free end), and is drawn when anything beside its
   * chunk is down (brokenEdges).
   */
  faces: Int32Array;
  /** Per chunk, and one past the last: where its faces start in `faces` (in faces, not entries). */
  faceRuns: Uint32Array;
}

/** Entries per face in PolyMesh.faces. */
export const FACE = 8;
/** Entries per chunk in PolyMesh.runs. */
export const RUN = 6;
/** PolyMesh.faces: a face that lies against no other chunk. */
export const FACE_LOOSE = -2;

function hash(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return h >>> 0;
}

type Ring = [number, number][];

interface Prism {
  /** Heights over the building's base: its bottom as the massing draws it (the foot, for one on the ground), its real bottom and its top. */
  above: number;
  bottom: number;
  top: number;
  raised: boolean;
  rings: Ring[];
  /** Each ring's sign: +1 when its outward normal is on the right of the walk (the massing's `sign`). */
  signs: number[];
  /** Its walls' shade at the foot and at the top (the massing's two vertex colours). */
  foot: number;
  head: number;
}

function inRing(ring: Ring, x: number, z: number): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!;
    const b = ring[j]!;
    if (a[1] > z !== b[1] > z && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

/** Whether (x, z) is in a prism's solid: inside its outline, outside its holes. */
function inSolid(p: Prism, x: number, z: number): boolean {
  for (let r = 0; r < p.rings.length; r++) if (inRing(p.rings[r]!, x, z) !== (r === 0)) return false;
  return true;
}

/** How far (m) a point with outward normal (nx, nz) is from the nearest of a prism's walls facing that way (Infinity: none does). */
function wallDistance(p: Prism, x: number, z: number, nx: number, nz: number): number {
  let best = Infinity;
  for (let r = 0; r < p.rings.length; r++) {
    const ring = p.rings[r]!;
    const sign = p.signs[r]!;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!;
      const b = ring[(i + 1) % ring.length]!;
      const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
      const l2 = dx * dx + dz * dz;
      if (l2 < 1e-6) continue;
      const len = Math.sqrt(l2);
      // The edge's outward normal, as the massing has it.
      if (((sign * dz) / len) * nx + ((sign * -dx) / len) * nz < 0.7) continue;
      const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l2));
      const d = Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t);
      if (d < best) best = d;
    }
  }
  return best;
}

/** Which of a building's chunks hold a point: their boxes (each in its own turn), found through bins over the building's own bounds. */
class Finder {
  /** A bin's side (m). */
  private static readonly BIN = 4;
  private readonly bins: number[][] = [];
  private readonly x0: number;
  private readonly z0: number;
  private readonly nx: number;
  private readonly nz: number;

  constructor(private readonly chunks: readonly Chunk[]) {
    const reach = chunks.map((c) => {
      const [cos, sin] = [Math.abs(Math.cos(c.yaw ?? 0)), Math.abs(Math.sin(c.yaw ?? 0))];
      return [c.hx * cos + c.hz * sin + 0.01, c.hx * sin + c.hz * cos + 0.01] as const;
    });
    let [x0, z0, x1, z1] = [Infinity, Infinity, -Infinity, -Infinity];
    chunks.forEach((c, i) => {
      [x0, x1] = [Math.min(x0, c.x - reach[i]![0]), Math.max(x1, c.x + reach[i]![0])];
      [z0, z1] = [Math.min(z0, c.z - reach[i]![1]), Math.max(z1, c.z + reach[i]![1])];
    });
    [this.x0, this.z0] = [chunks.length ? x0 : 0, chunks.length ? z0 : 0];
    this.nx = chunks.length ? this.bin(x1 - x0) + 1 : 0;
    this.nz = chunks.length ? this.bin(z1 - z0) + 1 : 0;
    for (let i = 0; i < this.nx * this.nz; i++) this.bins.push([]);
    chunks.forEach((c, i) => {
      const [ex, ez] = reach[i]!;
      for (let ix = this.bin(c.x - ex - x0); ix <= this.bin(c.x + ex - x0); ix++) {
        for (let iz = this.bin(c.z - ez - z0); iz <= this.bin(c.z + ez - z0); iz++) this.bins[ix * this.nz + iz]!.push(i);
      }
    });
  }

  private bin(v: number): number {
    return Math.floor(v / Finder.BIN);
  }

  /** Adds to `out` every chunk but `self` that holds (x, y, z) and isn't in it yet. */
  at(x: number, y: number, z: number, self: number, out: number[]): void {
    const [ix, iz] = [this.bin(x - this.x0), this.bin(z - this.z0)];
    if (ix < 0 || iz < 0 || ix >= this.nx || iz >= this.nz) return;
    const list = this.bins[ix * this.nz + iz]!;
    for (const i of list) {
      if (i === self || out.includes(i)) continue;
      const c = this.chunks[i]!;
      if (Math.abs(y - c.y) > c.hy + 0.001) continue;
      const [dx, dz] = [x - c.x, z - c.z];
      if (c.yaw === undefined) {
        if (Math.abs(dx) <= c.hx + 0.001 && Math.abs(dz) <= c.hz + 0.001) out.push(i);
        continue;
      }
      const [cos, sin] = [Math.cos(c.yaw), Math.sin(c.yaw)];
      if (Math.abs(dx * cos - dz * sin) <= c.hx + 0.001 && Math.abs(dx * sin + dz * cos) <= c.hz + 0.001) out.push(i);
    }
  }
}

/** How far past a broken edge's face (m), and how far short of it, a chunk must reach to count as lying against it. */
const PROBE_OUT = 0.1;
const PROBE_IN = 0.05;

/**
 * The outer faces of a cut building's wall pieces, as the mesh draws them (the fracture's own outline, not the
 * massing's): what keeps everything else behind them. A face of another colour that ends in an outer face's plane,
 * or a hair in front of it, shows through it as a dotted line.
 */
class Outer {
  /** Per wall piece: one end (x, z), the way along it (unit), its length, its outward normal, its bottom and top. */
  private readonly segs: number[] = [];

  add(x: number, z: number, ux: number, uz: number, length: number, nx: number, nz: number, y0: number, y1: number): void {
    this.segs.push(x, z, ux, uz, length, nx, nz, y0, y1);
  }

  /**
   * (x, z), between heights y0 and y1, moved back until it is at least `margin` behind every outer face it stood in
   * the plane of (or within OUTER_REACH in front of). Most points come back unmoved.
   */
  settle(x: number, z: number, y0: number, y1: number, margin: number): [number, number] {
    const s = this.segs;
    for (let pass = 0; pass < 3; pass++) {
      let moved = false;
      for (let i = 0; i < s.length; i += 9) {
        if (s[i + 8]! <= y0 + 0.01 || s[i + 7]! >= y1 - 0.01) continue;
        const [dx, dz] = [x - s[i]!, z - s[i + 1]!];
        const t = dx * s[i + 2]! + dz * s[i + 3]!;
        if (t < -0.02 || t > s[i + 4]! + 0.02) continue;
        const off = dx * s[i + 5]! + dz * s[i + 6]!;
        if (off <= -margin || off > OUTER_REACH) continue;
        x -= s[i + 5]! * (off + margin);
        z -= s[i + 6]! * (off + margin);
        moved = true;
      }
      if (!moved) break;
    }
    return [x, z];
  }

  /** Whether (x, z) is already there: `margin` behind every outer face near it. */
  clear(x: number, z: number, y0: number, y1: number, margin: number): boolean {
    const [sx, sz] = this.settle(x, z, y0, y1, margin);
    return sx === x && sz === z;
  }
}

/** A ring drawn in by `by` m (each corner along its mitre, no further than three times that): `sign` as Prism.signs. */
function inset(ring: Ring, sign: number, by: number): Ring {
  const n = ring.length;
  const out: Ring = [];
  for (let i = 0; i < n; i++) {
    const [a, b, c] = [ring[(i + n - 1) % n]!, ring[i]!, ring[(i + 1) % n]!];
    const [l1, l2] = [Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, Math.hypot(c[0] - b[0], c[1] - b[1]) || 1];
    // Each edge's inward normal (the massing's outward one, turned round).
    const [n1x, n1z, n2x, n2z] = [(-sign * (b[1] - a[1])) / l1, (sign * (b[0] - a[0])) / l1, (-sign * (c[1] - b[1])) / l2, (sign * (c[0] - b[0])) / l2];
    const k = Math.min(3, 1 / Math.max(0.05, 1 + n1x * n2x + n1z * n2z));
    out.push([b[0] + (n1x + n2x) * k * by, b[1] + (n1z + n2z) * k * by]);
  }
  return out;
}

/** Grows the mesh's arrays. */
class Soup {
  readonly pos: number[] = [];
  readonly nrm: number[] = [];
  readonly col: number[] = [];
  /** The shell's triangles, and the interior's (PolyMesh.index). */
  readonly idx: number[] = [];
  readonly inner: number[] = [];
  /** Where `face` puts its triangles. */
  into: number[] = this.idx;
  /** Where each outside triangle starts in `idx`. */
  readonly outside: number[] = [];
  /** Outside faces' corners, by cell, for the weld. */
  private readonly welds = new Map<number, number[]>();

  constructor(private readonly ox: number, private readonly oy: number, private readonly oz: number) {}

  /** The point already at (x, y, z) to within WELD, or this one (kept for the next). */
  weld(x: number, y: number, z: number): [number, number, number] {
    const [fx, fy, fz] = [(x - this.ox) / WELD_CELL, (y - this.oy) / WELD_CELL, (z - this.oz) / WELD_CELL];
    const [ix, iy, iz] = [Math.floor(fx), Math.floor(fy), Math.floor(fz)];
    // The cell and its neighbour on the nearer side, each way.
    const [sx, sy, sz] = [fx - ix < 0.5 ? -1 : 1, fy - iy < 0.5 ? -1 : 1, fz - iz < 0.5 ? -1 : 1];
    for (let k = 0; k < 8; k++) {
      const list = this.welds.get(cellKey(ix + (k & 1 ? sx : 0), iy + (k & 2 ? sy : 0), iz + (k & 4 ? sz : 0)));
      if (!list) continue;
      for (let i = 0; i < list.length; i += 3) {
        if (Math.abs(list[i]! - x) <= WELD && Math.abs(list[i + 1]! - y) <= WELD && Math.abs(list[i + 2]! - z) <= WELD) return [list[i]!, list[i + 1]!, list[i + 2]!];
      }
    }
    const key = cellKey(ix, iy, iz);
    const list = this.welds.get(key);
    if (list) list.push(x, y, z);
    else this.welds.set(key, [x, y, z]);
    return [x, y, z];
  }

  /**
   * A flat convex face: its corners (flat xyz, either way round), its normal and a colour per corner (flat rgb) or one
   * for all. Wound to face its normal.
   */
  face(pts: readonly number[], nx: number, ny: number, nz: number, colours: readonly number[], outside = false): void {
    const n = pts.length / 3;
    const v0 = this.pos.length / 3;
    for (let i = 0; i < n; i++) {
      this.pos.push(pts[i * 3]!, pts[i * 3 + 1]!, pts[i * 3 + 2]!);
      this.nrm.push(nx, ny, nz);
      const c = colours.length === 3 ? 0 : i * 3;
      this.col.push(colours[c]!, colours[c + 1]!, colours[c + 2]!);
    }
    // Newell's normal against the one given: which way round the corners go.
    let [ax, ay, az] = [0, 0, 0];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const [x0, y0, z0, x1, y1, z1] = [pts[i * 3]!, pts[i * 3 + 1]!, pts[i * 3 + 2]!, pts[j * 3]!, pts[j * 3 + 1]!, pts[j * 3 + 2]!];
      ax += (y0 - y1) * (z0 + z1);
      ay += (z0 - z1) * (x0 + x1);
      az += (x0 - x1) * (y0 + y1);
    }
    const ccw = ax * nx + ay * ny + az * nz >= 0;
    const into = this.into;
    for (let i = 1; i + 1 < n; i++) {
      if (outside) this.outside.push(into.length);
      if (ccw) into.push(v0, v0 + i, v0 + i + 1);
      else into.push(v0, v0 + i + 1, v0 + i);
    }
  }
}

/** A weld cell's key: three whole numbers within `WELD_HALF` of zero, each in its own 17 bits. */
const WELD_HALF = 2 ** 16;
const WELD_SPAN = 2 ** 17;
function cellKey(ix: number, iy: number, iz: number): number {
  return (ix + WELD_HALF) * WELD_SPAN * WELD_SPAN + (iy + WELD_HALF) * WELD_SPAN + (iz + WELD_HALF);
}

/** A building's prisms as the massing draws them (heights over its base). */
function prismsOf(d: MiamiBlockout, b: number): Prism[] {
  const out: Prism[] = [];
  for (let p = d.buildingPrism[b]!; p < d.buildingPrism[b + 1]!; p++) {
    const raised = d.prismBottom[p]! > 0;
    const above = raised ? d.prismBottom[p]! : MASSING_FOOT;
    const rings = prismRings(d, p);
    const signs = rings.map((ring, k) => {
      let area = 0;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) area += ring[j]![0] * ring[i]![1] - ring[i]![0] * ring[j]![1];
      return (area > 0) === (k === 0) ? 1 : -1;
    });
    out.push({ above, bottom: Math.max(0, d.prismBottom[p]!), top: d.prismTop[p]!, raised, rings, signs, foot: wallShade(above), head: wallShade(d.prismTop[p]!) });
  }
  return out;
}

/**
 * The light an interior face takes at a point, baked into its colour (no light, texture or shader of its own; see
 * ROOM_LIGHT): a room's light comes in through its outer walls, so a point deep in the building (by its distance from
 * the nearest wall of its prism's outline) has less; a wall's inner face darkens toward its top (`head`, 0 at the foot
 * to 1 at the top); `tint` by which way the face looks. Returns `colour` (flat rgb) so lit.
 */
export function occlusion(prisms: readonly { bottom: number; top: number; rings: readonly (readonly (readonly [number, number])[])[] }[], base: number): (colour: readonly number[], x: number, y: number, z: number, head: number, tint?: readonly number[]) => number[] {
  // Every outline edge: its ends, and the heights over the base it stands between.
  const segs: number[] = [];
  for (const p of prisms) {
    for (const ring of p.rings) {
      for (let i = 0; i < ring.length; i++) {
        const [a, b] = [ring[i]!, ring[(i + 1) % ring.length]!];
        segs.push(a[0], a[1], b[0], b[1], p.bottom, p.top);
      }
    }
  }
  const depth = (x: number, h: number, z: number, any: boolean): number => {
    let best = Infinity;
    for (let i = 0; i < segs.length; i += 6) {
      if (!any && (h < segs[i + 4]! - 0.5 || h > segs[i + 5]! + 0.5)) continue;
      const [ax, az, dx, dz] = [segs[i]!, segs[i + 1]!, segs[i + 2]! - segs[i]!, segs[i + 3]! - segs[i + 1]!];
      const l2 = dx * dx + dz * dz;
      const t = l2 > 1e-9 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
      best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
    }
    return best;
  };
  return (colour, x, y, z, head, tint = WALL_TINT) => {
    let d = depth(x, y - base, z, false);
    if (d === Infinity) d = depth(x, y - base, z, true);
    const t = Math.max(0, Math.min(1, (d - DEEP_FROM) / (DEEP_AT - DEEP_FROM)));
    const k = ROOM_LIGHT * (1 - (1 - DEEP_LIGHT) * t * t * (3 - 2 * t)) * (1 - HEAD_DARK * head);
    return [colour[0]! * k * tint[0]!, colour[1]! * k * tint[1]!, colour[2]! * k * tint[2]!];
  };
}

/** A building's wall tone, as its massing has it. */
export function polyTone(d: MiamiBlockout, b: number): THREE.Color {
  let tallest = 0;
  for (let p = d.buildingPrism[b]!; p < d.buildingPrism[b + 1]!; p++) tallest = Math.max(tallest, d.prismTop[p]!);
  return massingTone(d.ids[b]!, tallest);
}

/** How many chunks polyMeshBuild cuts between yields. */
export const SLICE = 24;

/**
 * Builds a cut building's mesh arrays, a slice of chunks at a time (each `yield` is a place to stop for the frame).
 * `chunks`: the building's, in id order (Destruction.chunk(first + i)). `base`: the height its chunks stand on (ground.ts
 * miamiBaseY with the field its source was made with).
 */
export function* polyMeshBuild(d: MiamiBlockout, building: DestructibleBuilding, chunks: readonly Chunk[], base: number): Generator<void, PolyMesh> {
  const b = building.poly!.b;
  const frame = building.poly!.frame;
  const prisms = prismsOf(d, b);
  const tone = polyTone(d, b);
  const roof = [tone.r * ROOF_SHADE, tone.g * ROOF_SHADE, tone.b * ROOF_SHADE];
  const seed = hash(building.id);
  const plaster = PLASTERS[seed % PLASTERS.length]!.toArray();
  const panel = PLASTERS[(seed >>> 3) % PLASTERS.length]!.clone().multiplyScalar(0.94).toArray();
  const floor = FLOOR.toArray();
  const ceiling = CEILING.toArray();
  const soup = new Soup(frame.ox, base, frame.oz);
  const runs = new Uint32Array(chunks.length * RUN);
  const lit = occlusion(prisms, base);

  // The floor on the ground: every prism that stands on it, as one flat face each (what a ground-floor room shows
  // where the land's paving would be).
  const roofed = padColour(false);
  for (const p of prisms) {
    if (p.raised) continue;
    // (Drawn in from the outline, into the walls' thickness: the fracture's outline is not quite the massing's.)
    const cap = prismCap(p.rings.map((ring, r) => inset(ring, p.signs[r]!, PAD_INSET)));
    const v0 = soup.pos.length / 3;
    for (const [x, z] of cap.ring) {
      soup.pos.push(x, base + PAD_Y, z);
      soup.nrm.push(0, 1, 0);
      soup.col.push(...roofed);
    }
    for (let t = 0; t < cap.tris.length; t += 3) soup.inner.push(v0 + cap.tris[t]!, v0 + cap.tris[t + 1]!, v0 + cap.tris[t + 2]!);
  }
  const pad = soup.inner.length;
  const padVertices = soup.pos.length / 3;
  yield;

  /** A broken edge's colour: dark concrete, each piece its own shade. */
  const broken = (id: number, k: number): number[] => {
    const s = 0.82 + (((id * 7 + k * 13) % 10) / 10) * 0.3;
    return [BROKEN.r * s, BROKEN.g * s, BROKEN.b * s];
  };

  const finder = new Finder(chunks);
  const faceLog: number[] = [];
  /** Which of faceLog's faces are the interior's (their places are moved past the shell at the end). */
  const faceInner: boolean[] = [];
  const faceRuns = new Uint32Array(chunks.length + 1);
  /**
   * One broken edge of chunk `i`: `draw` adds its face, `probes` (flat xyz) are points just past it and just short of
   * it, and the chunks that hold one are the ones it lies against. `loose`: what it is when it lies against none
   * (true: drawn beside any fall; false: never, a face nothing can uncover).
   */
  const edge = (i: number, probes: readonly number[], draw: () => void, loose = true): void => {
    const against: number[] = [];
    for (let k = 0; k < probes.length; k += 3) finder.at(probes[k]!, probes[k + 1]!, probes[k + 2]!, i, against);
    if (!against.length && !loose) return;
    const start = soup.into.length;
    draw();
    faceInner.push(soup.into === soup.inner);
    faceLog.push(start, soup.into.length);
    for (let k = 0; k < FACE - 2; k++) faceLog.push(against.length ? (against[k] ?? -1) : k === 0 ? FACE_LOOSE : -1);
  };
  const outer = new Outer();
  for (const c of chunks) {
    if (c.kind !== 'wall') continue;
    const [cos, sin] = [Math.cos(c.yaw ?? 0), Math.sin(c.yaw ?? 0)];
    outer.add(c.x - c.hx * cos + c.hz * sin, c.z + c.hx * sin + c.hz * cos, cos, -sin, 2 * c.hx, sin, cos, c.y - c.hy, c.y + c.hy);
  }

  for (let i = 0; i < chunks.length; i++) {
    if (i > 0 && i % SLICE === 0) yield;
    const c = chunks[i]!;
    const r = i * RUN;
    runs[r] = soup.idx.length;
    runs[r + 3] = soup.inner.length;
    faceRuns[i] = faceLog.length / FACE;
    soup.into = soup.idx;
    const yaw = c.yaw ?? 0;
    const [cos, sin] = [Math.cos(yaw), Math.sin(yaw)];
    /** A point of the chunk's own turn (lx along it, lz across) in the world. */
    const at = (lx: number, lz: number): [number, number] => [c.x + lx * cos + lz * sin, c.z - lx * sin + lz * cos];
    const [y0, y1] = [c.y - c.hy, c.y + c.hy];
    if (c.kind === 'wall') {
      // Its prism: the one whose wall, facing the same way, its outer face lies on (a tower on a podium: by height first).
      const [mx, mz] = at(0, c.hz);
      let prism: Prism | undefined;
      let best = Infinity;
      for (const p of prisms) {
        if (y0 - base < p.bottom - 0.02 || y1 - base > p.top + 0.02) continue;
        const dist = wallDistance(p, mx, mz, sin, cos);
        if (dist < best) [best, prism] = [dist, p];
      }
      // (None by height, a prism the fracture joined to its neighbour's band: the nearest wall of any.)
      if (!prism) {
        for (const p of prisms) {
          const dist = wallDistance(p, mx, mz, sin, cos);
          if (dist < best) [best, prism] = [dist, p];
        }
      }
      prism ??= prisms[0]!;
      // The outer face, on the outline: down to the massing's foot under a wall that stands on the ground.
      const grounded = !prism.raised && y0 - base <= 0.05;
      const lo = grounded ? base + MASSING_FOOT : y0;
      const shade = (y: number): number => prism.foot + ((prism.head - prism.foot) * (y - base - prism.above)) / (prism.top - prism.above);
      const [sl, sh] = [shade(lo), shade(y1)];
      const [o0x, o0z] = at(-c.hx, c.hz);
      const [o1x, o1z] = at(c.hx, c.hz);
      const a0 = soup.weld(o0x, lo, o0z);
      const a1 = soup.weld(o1x, lo, o1z);
      const a2 = soup.weld(o1x, y1, o1z);
      const a3 = soup.weld(o0x, y1, o0z);
      soup.face([...a0, ...a1, ...a2, ...a3], sin, 0, cos, [tone.r * sl, tone.g * sl, tone.b * sl, tone.r * sl, tone.g * sl, tone.b * sl, tone.r * sh, tone.g * sh, tone.b * sh, tone.r * sh, tone.g * sh, tone.b * sh], true);
      // The inner face (plaster), drawn back from an end that would stand outside the outline.
      const inner = -c.hz + INSET;
      // (A step short of the next wall's outer face at a corner, not in it: its last millimetres would show through.)
      const trim = (end: -1 | 1): number => {
        let h = c.hx;
        for (let t = 0; t < TRIM_MOST && h > 0.1; t += TRIM_STEP, h -= TRIM_STEP) {
          const [px, pz] = at(end * (h + TRIM_STEP), inner);
          const [qx, qz] = at(end * h, inner);
          if (outer.clear(px, pz, y0, y1, 0.02) && inSolid(prism, qx, qz)) break;
        }
        return end * h;
      };
      const [e0, e1] = [trim(-1), trim(1)];
      const [i0x, i0z] = at(e0 - LAP, inner);
      const [i1x, i1z] = at(e1 + LAP, inner);
      // (It laps over the rows above and below, but never through the roof or a raised part's underside.)
      const j1 = y1 - base >= prism.top - 0.02 ? y1 - INSET : y1 + LAP;
      const j0 = prism.raised && y0 - base <= prism.bottom + 0.02 ? y0 + INSET : y0 - LAP;
      // (In the shell: it is what a hole shows from afar, a dim wall behind, not the sky through the building.)
      soup.face([i0x, j0, i0z, i1x, j0, i1z, i1x, j1, i1z, i0x, j1, i0z], -sin, 0, -cos, [...lit(plaster, i0x, j0, i0z, 0), ...lit(plaster, i1x, j0, i1z, 0), ...lit(plaster, i1x, j1, i1z, 1), ...lit(plaster, i0x, j1, i0z, 1)]);
      runs[r + 1] = soup.idx.length;
      // Its broken edges: top, bottom and both ends, between the outer face and the inner one.
      // (Every edge of them a hair inside the wall's two faces and its top: an edge lying in a face's plane shows
      // through it as a dotted line, on a standing wall's seams as much as round a hole.)
      const [q0x, q0z] = at(-c.hx + WALL_INSET, c.hz - INSET);
      const [q1x, q1z] = at(c.hx - WALL_INSET, c.hz - INSET);
      const [r0x, r0z] = at(e0 + WALL_INSET, inner + INSET);
      const [r1x, r1z] = at(e1 - WALL_INSET, inner + INSET);
      const [t0, t1] = [y0 + WALL_INSET, y1 - WALL_INSET];
      const [s0, s1] = [grounded ? lo : y0 + INSET, y1 - INSET];
      // (What each lies against: the wall over it or the roof it carries, the wall or the floor under it, the next
      // wall along or the one round the corner.)
      const [h0x, h0z] = at(-c.hx / 2, 0);
      const [h1x, h1z] = at(c.hx / 2, 0);
      const over = (y: number): number[] => [h0x, y, h0z, h1x, y, h1z];
      edge(i, [...over(y1 + PROBE_OUT), ...over(y1 - PROBE_IN)], () => soup.face([q0x, t1, q0z, q1x, t1, q1z, r1x, t1, r1z, r0x, t1, r0z], 0, 1, 0, broken(c.id, 0)));
      if (!grounded) edge(i, [...over(y0 - PROBE_OUT), ...over(y0 + PROBE_IN)], () => soup.face([q0x, t0, q0z, q1x, t0, q1z, r1x, t0, r1z, r0x, t0, r0z], 0, -1, 0, broken(c.id, 1)));
      const beside = (end: -1 | 1): number[] => {
        const [ox, oz] = at(end * (c.hx + PROBE_OUT), 0);
        const [ix, iz] = at(end * (c.hx - PROBE_IN), 0);
        return [ox, c.y, oz, ix, c.y, iz];
      };
      edge(i, beside(-1), () => soup.face([q0x, s0, q0z, r0x, s0, r0z, r0x, s1, r0z, q0x, s1, q0z], -cos, 0, sin, broken(c.id, 2)));
      edge(i, beside(1), () => soup.face([q1x, s0, q1z, r1x, s0, r1z, r1x, s1, r1z, q1x, s1, q1z], cos, 0, -sin, broken(c.id, 3)));
    } else if (c.kind === 'partition') {
      // Its two broad faces (plaster), then its edges.
      const along = c.hx >= c.hz;
      const [hl, ht] = along ? [c.hx, c.hz] : [c.hz, c.hx];
      /** A point `l` along the panel and `t` across it. */
      const pt = (l: number, t: number): [number, number] => (along ? at(l, t) : at(t, l));
      const [nx, nz] = along ? [sin, cos] : [cos, -sin];
      // All of it the interior's.
      runs[r + 1] = soup.idx.length;
      soup.into = soup.inner;
      for (const side of [1, -1]) {
        // (A panel runs out to the outline through the wall's thickness: its faces stop a hair inside the outer face.)
        const [p0x, p0z] = outer.settle(...pt(-hl - LAP, side * (ht - INSET)), y0, y1, INSET);
        const [p1x, p1z] = outer.settle(...pt(hl + LAP, side * (ht - INSET)), y0, y1, INSET);
        const [b0, b1] = [y0 - PANEL_LAP, y1 + PANEL_LAP];
        soup.face([p0x, b0, p0z, p1x, b0, p1z, p1x, b1, p1z, p0x, b1, p0z], side * nx, 0, side * nz, [...lit(panel, p0x, b0, p0z, 0), ...lit(panel, p1x, b0, p1z, 0), ...lit(panel, p1x, b1, p1z, 1), ...lit(panel, p0x, b1, p0z, 1)]);
      }
      runs[r + 4] = soup.inner.length;
      const [lx, lz] = along ? [cos, -sin] : [sin, cos];
      // (Inside its two broad faces by a hair, like a wall's.)
      const hw = Math.max(0.01, ht - 2 * INSET);
      for (const end of [1, -1]) {
        const [p0x, p0z] = pt(end * (hl - 2 * INSET), -hw);
        const [p1x, p1z] = pt(end * (hl - 2 * INSET), hw);
        const [ox, oz] = pt(end * (hl + PROBE_OUT), 0);
        const [nx2, nz2] = pt(end * (hl - PROBE_IN), 0);
        edge(i, [ox, c.y, oz, nx2, c.y, nz2], () => soup.face([p0x, y0, p0z, p1x, y0, p1z, p1x, y1, p1z, p0x, y1, p0z], end * lx, 0, end * lz, broken(c.id, end + 1)));
      }
      const [p0x, p0z] = pt(-hl + 2 * INSET, -hw);
      const [p1x, p1z] = pt(hl - 2 * INSET, -hw);
      const [p2x, p2z] = pt(hl - 2 * INSET, hw);
      const [p3x, p3z] = pt(-hl + 2 * INSET, hw);
      const [m0x, m0z] = pt(-hl / 2, 0);
      const [m1x, m1z] = pt(hl / 2, 0);
      edge(i, [m0x, y1 + PROBE_OUT, m0z, m1x, y1 + PROBE_OUT, m1z], () => soup.face([p0x, y1 - INSET, p0z, p1x, y1 - INSET, p1z, p2x, y1 - INSET, p2z, p3x, y1 - INSET, p3z], 0, 1, 0, broken(c.id, 4)));
    } else {
      // A floor or roof tile: its exact shape (its box, or its convex pieces), top and underside, then its sides.
      const shapes: (readonly (readonly [number, number])[])[] = c.pieces ? [...c.pieces] : [[at(-c.hx, -c.hz), at(c.hx, -c.hz), at(c.hx, c.hz), at(-c.hx, c.hz)]];
      const isRoof = c.kind === 'roof';
      // The underside of a part raised off the ground is outside (the massing draws it in the roof's shade).
      let [ux, uz] = [0, 0];
      for (const [x, z] of shapes[0]!) [ux, uz] = [ux + x / shapes[0]!.length, uz + z / shapes[0]!.length];
      const under = prisms.some((p) => p.raised && Math.abs(p.bottom - (y0 - base)) < 0.005 && inSolid(p, ux, uz));
      // (Its top and underside: a roof's top and a raised part's underside are the shell, a floor's top and a ceiling the interior's.)
      const topInto = isRoof ? soup.idx : soup.inner;
      const bottomInto = under ? soup.idx : soup.inner;
      const topCol: number[] = [];
      const bottomCol: number[] = [];
      for (const shape of shapes) {
        const top: number[] = [];
        const bottom: number[] = [];
        topCol.length = bottomCol.length = 0;
        let [mx, mz] = [0, 0];
        for (const [x, z] of shape) [mx, mz] = [mx + x / shape.length, mz + z / shape.length];
        for (const [x, z] of shape) {
          // (A floor's top and a ceiling run a hair past their edges, away from the piece's middle, to lap over the
          // next piece; a corner on the outline is drawn in behind the wall's outer face instead.)
          const far = Math.hypot(x - mx, z - mz) || 1;
          const [lx, lz] = isRoof && under ? [x, z] : outer.settle(x + ((x - mx) / far) * LAP, z + ((z - mz) / far) * LAP, y0, y1, INSET);
          if (isRoof) top.push(...soup.weld(x, y1, z));
          else top.push(lx, y1 - INSET, lz);
          if (under) bottom.push(...soup.weld(x, y0, z));
          else bottom.push(lx, y0 + INSET, lz);
          topCol.push(...(isRoof ? roof : lit(floor, lx, y1, lz, 0, FLOOR_TINT)));
          bottomCol.push(...(under ? roof : lit(ceiling, lx, y0, lz, 0, CEILING_TINT)));
        }
        soup.into = topInto;
        soup.face(top, 0, 1, 0, topCol, isRoof);
        soup.into = bottomInto;
        soup.face(bottom, 0, -1, 0, bottomCol, under);
      }
      soup.into = soup.idx;
      runs[r + 1] = soup.idx.length;
      runs[r + 4] = soup.inner.length;
      let k = 0;
      for (const shape of shapes) {
        let [mx, mz] = [0, 0];
        for (const [x, z] of shape) [mx, mz] = [mx + x / shape.length, mz + z / shape.length];
        for (let e = 0; e < shape.length; e++) {
          const [ax, az] = shape[e]!;
          const [bx, bz] = shape[(e + 1) % shape.length]!;
          const len = Math.hypot(bx - ax, bz - az);
          if (len < 1e-3) continue;
          // Facing away from the piece's middle, a hair inside it.
          let [nx, nz] = [(bz - az) / len, -(bx - ax) / len];
          if (nx * ((ax + bx) / 2 - mx) + nz * ((az + bz) / 2 - mz) < 0) [nx, nz] = [-nx, -nz];
          // (From its underside's face to its top's, and behind the walls' outer faces at its ends.)
          const [b0, b1] = [y0 + INSET, y1 - INSET];
          const [sax, saz] = outer.settle(ax - nx * INSET, az - nz * INSET, y0, y1, INSET);
          const [sbx, sbz] = outer.settle(bx - nx * INSET, bz - nz * INSET, y0, y1, INSET);
          // What it lies against: the tile beside it, or the wall it runs under. (None: an edge between two pieces of
          // the one tile, which nothing uncovers.)
          const probes: number[] = [];
          for (const f of [0.25, 0.75]) {
            const [px, pz] = [ax + (bx - ax) * f, az + (bz - az) * f];
            probes.push(px + nx * PROBE_OUT, c.y, pz + nz * PROBE_OUT, px - nx * PROBE_IN, c.y, pz - nz * PROBE_IN);
          }
          const shade = broken(c.id, k++);
          edge(i, probes, () => soup.face([sax, b0, saz, sbx, b0, sbz, sbx, b1, sbz, sax, b1, saz], nx, 0, nz, shade), shapes.length === 1);
        }
      }
    }
    if (c.kind === 'wall') runs[r + 4] = soup.inner.length;
    runs[r + 2] = soup.idx.length;
    runs[r + 5] = soup.inner.length;
  }
  faceRuns[chunks.length] = faceLog.length / FACE;
  // The interior goes after the shell.
  const shell = soup.idx.length;
  const index = new Uint32Array(shell + soup.inner.length);
  index.set(soup.idx);
  index.set(soup.inner, shell);
  for (let i = 0; i < chunks.length; i++) for (let k = 3; k < RUN; k++) runs[i * RUN + k] = runs[i * RUN + k]! + shell;
  faceInner.forEach((inner, f) => {
    if (!inner) return;
    faceLog[f * FACE] = faceLog[f * FACE]! + shell;
    faceLog[f * FACE + 1] = faceLog[f * FACE + 1]! + shell;
  });
  return { position: Float32Array.from(soup.pos), normal: Float32Array.from(soup.nrm), color: Float32Array.from(soup.col), index, shell, pad, padVertices, runs, outside: Uint32Array.from(soup.outside), faces: Int32Array.from(faceLog), faceRuns };
}

/** polyMeshBuild in one go (tests, and a fall that can't wait for the frames). */
export function polyMesh(d: MiamiBlockout, building: DestructibleBuilding, chunks: readonly Chunk[], base: number): PolyMesh {
  const job = polyMeshBuild(d, building, chunks, base);
  for (;;) {
    const r = job.next();
    if (r.done) return r.value;
  }
}

/**
 * Which of a building's standing chunks show their broken edges: the ones a fallen chunk is beside, by the cells of
 * their boxes in the building's own frame (`rule`: the same chunks as axis-aligned boxes there). A cell is the
 * fracture's (`cell` across, `band` up), so "beside" is a piece or so too generous, never too mean.
 */
export function brokenEdges(rule: readonly Chunk[], alive: (i: number) => boolean, cell: number, band: number): Uint8Array {
  const out = new Uint8Array(rule.length);
  const fallen = new Set<number>();
  const PAD_M = 0.15;
  const key = (ix: number, iy: number, iz: number): number => (ix + 2048) * 16777216 + (iy + 2048) * 4096 + (iz + 2048);
  const span = (c: Chunk): [number, number, number, number, number, number] => [
    Math.floor((c.x - c.hx - PAD_M) / cell), Math.floor((c.x + c.hx + PAD_M) / cell),
    Math.floor((c.y - c.hy - PAD_M) / band), Math.floor((c.y + c.hy + PAD_M) / band),
    Math.floor((c.z - c.hz - PAD_M) / cell), Math.floor((c.z + c.hz + PAD_M) / cell),
  ];
  for (let i = 0; i < rule.length; i++) {
    if (alive(i)) continue;
    const [x0, x1, y0, y1, z0, z1] = span(rule[i]!);
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) fallen.add(key(x, y, z));
  }
  if (!fallen.size) return out;
  for (let i = 0; i < rule.length; i++) {
    if (!alive(i)) continue;
    const [x0, x1, y0, y1, z0, z1] = span(rule[i]!);
    for (let x = x0; x <= x1 && !out[i]; x++) for (let y = y0; y <= y1 && !out[i]; y++) for (let z = z0; z <= z1; z++) {
      if (fallen.has(key(x, y, z))) {
        out[i] = 1;
        break;
      }
    }
  }
  return out;
}

/**
 * Writes what is drawn of a cut building to the front of `out`, the shell first: each standing chunk's shell faces
 * and its shell's broken edges that a fallen chunk has uncovered (PolyMesh.faces; `edges`, from brokenEdges, decides
 * the few that lie against nothing); then the interior: the floor on the ground and each standing chunk's interior
 * faces and uncovered edges. Returns how many indices to draw in all (`count`) and how many of them are the shell
 * (the prefix drawn from afar).
 */
export function polyVisible(mesh: PolyMesh, alive: (i: number) => boolean, edges: Uint8Array, out: Uint32Array): { count: number; shell: number } {
  const n = mesh.runs.length / RUN;
  let o = 0;
  const part = (i: number, r: number): void => {
    const [start, mid, end] = [mesh.runs[i * RUN + r]!, mesh.runs[i * RUN + r + 1]!, mesh.runs[i * RUN + r + 2]!];
    out.set(mesh.index.subarray(start, mid), o);
    o += mid - start;
    // Its broken edges in this part: each where a chunk it lies against is down.
    for (let f = mesh.faceRuns[i]! * FACE; f < mesh.faceRuns[i + 1]! * FACE; f += FACE) {
      const [a, b] = [mesh.faces[f]!, mesh.faces[f + 1]!];
      if (a < mid || a >= end) continue;
      let show = mesh.faces[f + 2] === FACE_LOOSE && edges[i] === 1;
      for (let k = 2; k < FACE && !show; k++) {
        const against = mesh.faces[f + k]!;
        if (against < 0) break;
        show = !alive(against);
      }
      if (!show) continue;
      out.set(mesh.index.subarray(a, b), o);
      o += b - a;
    }
  };
  for (let i = 0; i < n; i++) if (alive(i)) part(i, 0);
  const shell = o;
  out.set(mesh.index.subarray(mesh.shell, mesh.shell + mesh.pad), o);
  o += mesh.pad;
  for (let i = 0; i < n; i++) if (alive(i)) part(i, 3);
  return { count: o, shell };
}

/** Writes every face of the chunks `has` names (by id - first) to the front of `out`: a falling block. Returns how many indices. */
export function polyBlock(mesh: PolyMesh, has: (i: number) => boolean, out: Uint32Array): number {
  let o = 0;
  const n = mesh.runs.length / RUN;
  for (let i = 0; i < n; i++) {
    if (!has(i)) continue;
    for (const r of [0, 3]) {
      const [start, end] = [mesh.runs[i * RUN + r]!, mesh.runs[i * RUN + r + 2]!];
      out.set(mesh.index.subarray(start, end), o);
      o += end - start;
    }
  }
  return o;
}
