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
const TRIM_MOST = 1.2;

/** Interior tones (sRGB), in the family of the kit's rooms (kit/interior.ts) and the debris' core (destruction-view.ts). */
const PLASTERS = [0xe1d6c2, 0xd9cab0, 0xd6d7c6, 0xddc8b9, 0xe2dccf, 0xd8cdb2].map((c) => new THREE.Color(c));
const FLOOR = new THREE.Color(0x8f8b84);
const PAD = new THREE.Color(0x85817a);
const CEILING = new THREE.Color(0xcfcabf);
const BROKEN = new THREE.Color(0x6f695f);

export interface PolyMesh {
  position: Float32Array;
  normal: Float32Array;
  color: Float32Array;
  /** Every triangle: the floor on the ground first (`pad`), then chunk by chunk. */
  index: Uint32Array;
  /** How many of `index`'s entries are the floor on the ground (drawn whatever stands). */
  pad: number;
  /**
   * Per chunk (by id - first), three entries: where its run starts in `index`, where its broken edges start (the
   * faces before them are drawn whenever it stands, these only beside a fallen piece), and where its run ends.
   */
  runs: Uint32Array;
  /** Where each of the outside faces' triangles starts in `index` (the faces that are the massing's: tests and the debug readout). */
  outside: Uint32Array;
}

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

/** Grows the mesh's arrays. */
class Soup {
  readonly pos: number[] = [];
  readonly nrm: number[] = [];
  readonly col: number[] = [];
  readonly idx: number[] = [];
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
    for (let i = 1; i + 1 < n; i++) {
      if (outside) this.outside.push(this.idx.length);
      if (ccw) this.idx.push(v0, v0 + i, v0 + i + 1);
      else this.idx.push(v0, v0 + i + 1, v0 + i);
    }
  }
}

function cellKey(ix: number, iy: number, iz: number): number {
  return (ix + 65536) * 17179869184 + (iy + 65536) * 131072 + (iz + 65536);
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

/** A building's wall tone, as its massing has it. */
export function polyTone(d: MiamiBlockout, b: number): THREE.Color {
  let tallest = 0;
  for (let p = d.buildingPrism[b]!; p < d.buildingPrism[b + 1]!; p++) tallest = Math.max(tallest, d.prismTop[p]!);
  return massingTone(d.ids[b]!, tallest);
}

/** How many chunks polyMeshBuild cuts between yields. */
const SLICE = 60;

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
  const runs = new Uint32Array(chunks.length * 3);

  // The floor on the ground: every prism that stands on it, as one flat face each (what a ground-floor room shows
  // where the land's paving would be).
  for (const p of prisms) {
    if (p.raised) continue;
    const cap = prismCap(p.rings);
    const v0 = soup.pos.length / 3;
    for (const [x, z] of cap.ring) {
      soup.pos.push(x, base + PAD_Y, z);
      soup.nrm.push(0, 1, 0);
      soup.col.push(PAD.r, PAD.g, PAD.b);
    }
    for (let t = 0; t < cap.tris.length; t += 3) soup.idx.push(v0 + cap.tris[t]!, v0 + cap.tris[t + 1]!, v0 + cap.tris[t + 2]!);
  }
  const pad = soup.idx.length;
  yield;

  /** A broken edge's colour: dark concrete, each piece its own shade. */
  const broken = (id: number, k: number): number[] => {
    const s = 0.82 + (((id * 7 + k * 13) % 10) / 10) * 0.3;
    return [BROKEN.r * s, BROKEN.g * s, BROKEN.b * s];
  };

  for (let i = 0; i < chunks.length; i++) {
    if (i > 0 && i % SLICE === 0) yield;
    const c = chunks[i]!;
    runs[i * 3] = soup.idx.length;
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
      const trim = (end: -1 | 1): number => {
        let h = c.hx;
        for (let t = 0; t < TRIM_MOST && h > 0.1; t += TRIM_STEP, h -= TRIM_STEP) {
          const [px, pz] = at(end * h, inner);
          if (inSolid(prism, px, pz)) break;
        }
        return end * h;
      };
      const [e0, e1] = [trim(-1), trim(1)];
      const [i0x, i0z] = at(e0 - LAP, inner);
      const [i1x, i1z] = at(e1 + LAP, inner);
      soup.face([i0x, y0 - LAP, i0z, i1x, y0 - LAP, i1z, i1x, y1 + LAP, i1z, i0x, y1 + LAP, i0z], -sin, 0, -cos, plaster);
      runs[i * 3 + 1] = soup.idx.length;
      // Its broken edges: top, bottom and both ends, between the outer face and the inner one.
      const [q0x, q0z] = at(-c.hx + WALL_INSET, c.hz);
      const [q1x, q1z] = at(c.hx - WALL_INSET, c.hz);
      const [r0x, r0z] = at(e0 + WALL_INSET, inner);
      const [r1x, r1z] = at(e1 - WALL_INSET, inner);
      const [t0, t1] = [y0 + WALL_INSET, y1 - WALL_INSET];
      soup.face([q0x, t1, q0z, q1x, t1, q1z, r1x, t1, r1z, r0x, t1, r0z], 0, 1, 0, broken(c.id, 0));
      if (!grounded) soup.face([q0x, t0, q0z, q1x, t0, q1z, r1x, t0, r1z, r0x, t0, r0z], 0, -1, 0, broken(c.id, 1));
      soup.face([q0x, lo, q0z, r0x, lo, r0z, r0x, y1, r0z, q0x, y1, q0z], -cos, 0, sin, broken(c.id, 2));
      soup.face([q1x, lo, q1z, r1x, lo, r1z, r1x, y1, r1z, q1x, y1, q1z], cos, 0, -sin, broken(c.id, 3));
    } else if (c.kind === 'partition') {
      // Its two broad faces (plaster), then its edges.
      const along = c.hx >= c.hz;
      const [hl, ht] = along ? [c.hx, c.hz] : [c.hz, c.hx];
      /** A point `l` along the panel and `t` across it. */
      const pt = (l: number, t: number): [number, number] => (along ? at(l, t) : at(t, l));
      const [nx, nz] = along ? [sin, cos] : [cos, -sin];
      for (const side of [1, -1]) {
        const [p0x, p0z] = pt(-hl - LAP, side * (ht - INSET));
        const [p1x, p1z] = pt(hl + LAP, side * (ht - INSET));
        soup.face([p0x, y0 - PANEL_LAP, p0z, p1x, y0 - PANEL_LAP, p1z, p1x, y1 + PANEL_LAP, p1z, p0x, y1 + PANEL_LAP, p0z], side * nx, 0, side * nz, panel);
      }
      runs[i * 3 + 1] = soup.idx.length;
      const [lx, lz] = along ? [cos, -sin] : [sin, cos];
      for (const end of [1, -1]) {
        const [p0x, p0z] = pt(end * (hl - INSET), -ht);
        const [p1x, p1z] = pt(end * (hl - INSET), ht);
        soup.face([p0x, y0, p0z, p1x, y0, p1z, p1x, y1, p1z, p0x, y1, p0z], end * lx, 0, end * lz, broken(c.id, end + 1));
      }
      const [p0x, p0z] = pt(-hl, -ht);
      const [p1x, p1z] = pt(hl, -ht);
      const [p2x, p2z] = pt(hl, ht);
      const [p3x, p3z] = pt(-hl, ht);
      soup.face([p0x, y1 - INSET, p0z, p1x, y1 - INSET, p1z, p2x, y1 - INSET, p2z, p3x, y1 - INSET, p3z], 0, 1, 0, broken(c.id, 4));
    } else {
      // A floor or roof tile: its exact shape (its box, or its convex pieces), top and underside, then its sides.
      const shapes: (readonly (readonly [number, number])[])[] = c.pieces ? [...c.pieces] : [[at(-c.hx, -c.hz), at(c.hx, -c.hz), at(c.hx, c.hz), at(-c.hx, c.hz)]];
      const isRoof = c.kind === 'roof';
      // The underside of a part raised off the ground is outside (the massing draws it in the roof's shade).
      let [ux, uz] = [0, 0];
      for (const [x, z] of shapes[0]!) [ux, uz] = [ux + x / shapes[0]!.length, uz + z / shapes[0]!.length];
      const under = prisms.some((p) => p.raised && Math.abs(p.bottom - (y0 - base)) < 0.005 && inSolid(p, ux, uz));
      for (const shape of shapes) {
        const top: number[] = [];
        const bottom: number[] = [];
        let [mx, mz] = [0, 0];
        for (const [x, z] of shape) [mx, mz] = [mx + x / shape.length, mz + z / shape.length];
        for (const [x, z] of shape) {
          if (isRoof) top.push(...soup.weld(x, y1, z));
          else {
            // (A floor's top runs a hair past its edges, away from its middle.)
            const far = Math.hypot(x - mx, z - mz) || 1;
            top.push(x + ((x - mx) / far) * LAP, y1 - INSET, z + ((z - mz) / far) * LAP);
          }
          if (under) bottom.push(...soup.weld(x, y0, z));
          else {
            const far = Math.hypot(x - mx, z - mz) || 1;
            bottom.push(x + ((x - mx) / far) * LAP, y0 + INSET, z + ((z - mz) / far) * LAP);
          }
        }
        soup.face(top, 0, 1, 0, isRoof ? roof : floor, isRoof);
        soup.face(bottom, 0, -1, 0, under ? roof : ceiling, under);
      }
      runs[i * 3 + 1] = soup.idx.length;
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
          const [ix, iz] = [-nx * INSET, -nz * INSET];
          soup.face([ax + ix, y0, az + iz, bx + ix, y0, bz + iz, bx + ix, y1, bz + iz, ax + ix, y1, az + iz], nx, 0, nz, broken(c.id, k++));
        }
      }
    }
    runs[i * 3 + 2] = soup.idx.length;
  }
  return { position: Float32Array.from(soup.pos), normal: Float32Array.from(soup.nrm), color: Float32Array.from(soup.col), index: Uint32Array.from(soup.idx), pad, runs, outside: Uint32Array.from(soup.outside) };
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
 * Writes what is drawn of a cut building to the front of `out`: the floor on the ground, each standing chunk's faces,
 * and its broken edges where `edges` says so. Returns how many indices to draw.
 */
export function polyVisible(mesh: PolyMesh, alive: (i: number) => boolean, edges: Uint8Array, out: Uint32Array): number {
  out.set(mesh.index.subarray(0, mesh.pad));
  let o = mesh.pad;
  const n = mesh.runs.length / 3;
  for (let i = 0; i < n; i++) {
    if (!alive(i)) continue;
    const start = mesh.runs[i * 3]!;
    const end = edges[i] ? mesh.runs[i * 3 + 2]! : mesh.runs[i * 3 + 1]!;
    out.set(mesh.index.subarray(start, end), o);
    o += end - start;
  }
  return o;
}

/** Writes every face of the chunks `has` names (by id - first) to the front of `out`: a falling block. Returns how many indices. */
export function polyBlock(mesh: PolyMesh, has: (i: number) => boolean, out: Uint32Array): number {
  let o = 0;
  const n = mesh.runs.length / 3;
  for (let i = 0; i < n; i++) {
    if (!has(i)) continue;
    const [start, end] = [mesh.runs[i * 3]!, mesh.runs[i * 3 + 2]!];
    out.set(mesh.index.subarray(start, end), o);
    o += end - start;
  }
  return o;
}
