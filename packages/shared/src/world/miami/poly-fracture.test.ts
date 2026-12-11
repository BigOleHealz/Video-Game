import { describe, expect, it } from 'vitest';
import type { Chunk } from '../../destruction';
import { createRng } from '../../rng';
import { storeyFloor } from '../../topple';
import { OUTER_WALL, PARTITION_THICKNESS, SLAB_THICKNESS } from '../../walk-in';
import { MIAMI_BLOCKOUT_DATA } from './blockout-data';
import { decodeBlockout, ringArea2 } from './blockout';
import { blockoutPrisms, POLY_LADDER, POLY_MAX_CHUNKS, POLY_PARTITION, POLY_SLAB, POLY_WALL, polyFracture, type PolyFracture, type PolyFrame, type PolyPrism } from './poly-fracture';

type Pt = readonly [number, number];
type Ring = readonly Pt[];

/** The cost report's wall clock (nothing simulated reads it: the lint rule against it is for the simulation). */
const clock = (globalThis as unknown as { performance: { now(): number } }).performance;

const RAD = Math.PI / 180;

/** A ring turned by `yaw` (a turn about +Y) and moved to (x, z). */
const placed = (ring: Ring, yaw: number, x: number, z: number): Pt[] => ring.map(([u, v]) => [x + u * Math.cos(yaw) + v * Math.sin(yaw), z - u * Math.sin(yaw) + v * Math.cos(yaw)]);
const box = (w: number, d: number, cu = 0, cv = 0): Pt[] => [[cu - w / 2, cv - d / 2], [cu + w / 2, cv - d / 2], [cu + w / 2, cv + d / 2], [cu - w / 2, cv + d / 2]];
const areaOf = (ring: Ring): number => Math.abs(ringArea2(ring)) / 2;
const solidArea = (rings: readonly Ring[]): number => areaOf(rings[0]!) - rings.slice(1).reduce((s, r) => s + areaOf(r), 0);
const lengthOf = (ring: Ring): number => ring.reduce((s, p, i) => s + Math.hypot(ring[(i + 1) % ring.length]![0] - p[0], ring[(i + 1) % ring.length]![1] - p[1]), 0);

const toFrame = (f: PolyFrame, x: number, z: number): Pt => [(x - f.ox) * f.cos - (z - f.oz) * f.sin, (x - f.ox) * f.sin + (z - f.oz) * f.cos];
const toWorld = (f: PolyFrame, u: number, v: number): Pt => [f.ox + u * f.cos + v * f.sin, f.oz - u * f.sin + v * f.cos];

const inRing = (ring: Ring, x: number, z: number): boolean => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [a, b] = [ring[i]!, ring[j]!];
    if (a[1] > z !== b[1] > z && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
};
const toSegment = (x: number, z: number, a: Pt, b: Pt): number => {
  const [ex, ez] = [b[0] - a[0], b[1] - a[1]];
  const t = Math.max(0, Math.min(1, ((x - a[0]) * ex + (z - a[1]) * ez) / (ex * ex + ez * ez || 1)));
  return Math.hypot(a[0] + ex * t - x, a[1] + ez * t - z);
};
/** How far inside the solid (outline less holes) a point is: negative outside. */
const depth = (rings: readonly Ring[], x: number, z: number): number => {
  let d = Infinity;
  for (const ring of rings) for (let i = 0; i < ring.length; i++) d = Math.min(d, toSegment(x, z, ring[i]!, ring[(i + 1) % ring.length]!));
  const inside = inRing(rings[0]!, x, z) && !rings.slice(1).some((h) => inRing(h, x, z));
  return inside ? d : -d;
};

/** A chunk's four corners in plan, in the world: its own turn about +Y puts local x along (cos, -sin) and local z along (sin, cos). */
const corners = (c: Chunk): Pt[] => {
  const [cos, sin] = [Math.cos(c.yaw ?? 0), Math.sin(c.yaw ?? 0)];
  return ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([i, k]) => [c.x + i * c.hx * cos + k * c.hz * sin, c.z - i * c.hx * sin + k * c.hz * cos]);
};

/** Whether a chunk's box holds a point, in plan. */
const holds = (c: Chunk, x: number, z: number): boolean => {
  const [cos, sin] = [Math.cos(c.yaw ?? 0), Math.sin(c.yaw ?? 0)];
  return Math.abs((x - c.x) * cos - (z - c.z) * sin) <= c.hx + 1e-3 && Math.abs((x - c.x) * sin + (z - c.z) * cos) <= c.hz + 1e-3;
};

/** The gap between two convex polygons in plan (0 when they overlap). */
const gap = (a: Ring, b: Ring): number => {
  const apart = (p: Ring, q: Ring): boolean =>
    p.some((v, i) => {
      const w = p[(i + 1) % p.length]!;
      const [nx, nz] = [w[1] - v[1], v[0] - w[0]];
      const side = (r: Ring): [number, number] => r.reduce<[number, number]>(([lo, hi], t) => [Math.min(lo, t[0] * nx + t[1] * nz), Math.max(hi, t[0] * nx + t[1] * nz)], [Infinity, -Infinity]);
      const [p0, p1] = side(p);
      const [q0, q1] = side(q);
      return p1 < q0 || q1 < p0;
    });
  if (!apart(a, b) && !apart(b, a)) return 0;
  let d = Infinity;
  for (const [p, q] of [[a, b], [b, a]] as const) for (const v of p) for (let i = 0; i < q.length; i++) d = Math.min(d, toSegment(v[0], v[1], q[i]!, q[(i + 1) % q.length]!));
  return d;
};

/** destruction.ts `touching`, with its 0.05 m. */
const touching = (a: Chunk, b: Chunk, touch = 0.05): boolean => Math.abs(a.x - b.x) <= a.hx + b.hx + touch && Math.abs(a.y - b.y) <= a.hy + b.hy + touch && Math.abs(a.z - b.z) <= a.hz + b.hz + touch;

/** How many of `rule`'s chunks reach no footed chunk through touching boxes (a sweep along u instead of all pairs). */
function unheld(rule: readonly Chunk[]): number {
  const n = rule.length;
  const order = rule.map((_, i) => i).sort((p, q) => rule[p]!.x - rule[p]!.hx - (rule[q]!.x - rule[q]!.hx));
  const next: number[][] = rule.map(() => []);
  for (let a = 0; a < n; a++) {
    const ca = rule[order[a]!]!;
    for (let k = a + 1; k < n; k++) {
      const cb = rule[order[k]!]!;
      if (cb.x - cb.hx > ca.x + ca.hx + 0.05) break;
      if (!touching(ca, cb)) continue;
      next[order[a]!]!.push(order[k]!);
      next[order[k]!]!.push(order[a]!);
    }
  }
  const held = new Uint8Array(n);
  const queue: number[] = [];
  rule.forEach((c, i) => {
    if (!c.footed) return;
    held[i] = 1;
    queue.push(i);
  });
  while (queue.length) {
    for (const k of next[queue.pop()!]!) {
      if (held[k]) continue;
      held[k] = 1;
      queue.push(k);
    }
  }
  return n - held.reduce((s, v) => s + v, 0);
}

/** A tile's plan area: its pieces', or its box's. */
const tileArea = (f: PolyFracture, i: number): number => (f.pieces[i] ? f.pieces[i].reduce((s, q) => s + areaOf(q), 0) : 4 * f.chunks[i]!.hx * f.chunks[i]!.hz);
/** Tiles' total area by level: kind and the height of their top, from the base. */
function levels(f: PolyFracture): Map<string, number> {
  const out = new Map<string, number>();
  f.rule.forEach((c, i) => {
    if (c.kind !== 'slab' && c.kind !== 'roof') return;
    const key = `${c.kind}@${(c.y + c.hy).toFixed(2)}`;
    out.set(key, (out.get(key) ?? 0) + tileArea(f, i));
  });
  return out;
}

/** What every fracture must hold, whatever the building. */
function wellFormed(f: PolyFracture, firstId: number, baseY = 0): void {
  expect(f.rule.length).toBe(f.chunks.length);
  expect(f.wallLength.length).toBe(f.chunks.length);
  expect(f.wallSide.length).toBe(f.chunks.length);
  expect(f.pieces.length).toBe(f.chunks.length);
  f.chunks.forEach((c, i) => {
    const r = f.rule[i]!;
    if (c.id !== firstId + i || r.id !== c.id || r.kind !== c.kind || r.storey !== c.storey || r.footed !== c.footed || r.yaw !== undefined) throw new Error(`chunk ${i}: ids, kinds and storeys must match`);
    for (const v of [c.x, c.y, c.z, c.hx, c.hy, c.hz, c.yaw, r.x, r.y, r.z, r.hx, r.hy, r.hz]) if (!Number.isFinite(v)) throw new Error(`chunk ${i}: not finite`);
    if (!(c.hx > 0 && c.hy > 0 && c.hz > 0 && r.hx > 0 && r.hy > 0 && r.hz > 0)) throw new Error(`chunk ${i}: an empty box`);
    if (Math.abs(c.y - baseY - r.y) > 0.0011 || c.hy !== r.hy) throw new Error(`chunk ${i}: heights differ`);
    // Footed means standing at the base, and nothing else does.
    if ((r.y - r.hy <= 0.05) !== (c.footed === true)) throw new Error(`chunk ${i}: footed`);
    if (c.storey < 0 || c.storey > f.storeys.floors) throw new Error(`chunk ${i}: storey ${c.storey}`);
    if ((c.kind === 'wall') !== f.wallLength[i]! > 0 || (c.kind === 'wall') !== f.wallSide[i]! < 4) throw new Error(`chunk ${i}: wall length or side`);
    if (f.pieces[i] && c.kind !== 'slab' && c.kind !== 'roof') throw new Error(`chunk ${i}: only tiles have pieces`);
  });
}

describe("real Miami's polygon buildings cut into chunks (docs/miami/ARCHITECTURE.md §9, F6)", () => {
  it("matches the kit's thicknesses", () => {
    expect(POLY_WALL).toBe(OUTER_WALL);
    expect(POLY_SLAB).toBe(SLAB_THICKNESS);
    expect(POLY_PARTITION).toBe(PARTITION_THICKNESS);
  });

  it('cuts a rectangle turned 37 degrees along its own walls', () => {
    const outline = placed(box(12, 20), 37 * RAD, 1234.5, -987.3);
    const prisms: PolyPrism[] = [{ bottom: 0, top: 7, rings: [outline] }];
    const f = polyFracture(prisms, { building: 'rect', firstId: 4000, baseY: 2.5 });
    wellFormed(f, 4000, 2.5);
    // Its frame is its own turn (mod a quarter turn), and goes there and back.
    expect(Math.abs(f.frame.yaw - 37 * RAD)).toBeLessThan(1e-3);
    expect(f.frame.cos).toBeCloseTo(Math.cos(f.frame.yaw), 12);
    expect(f.frame.sin).toBeCloseTo(Math.sin(f.frame.yaw), 12);
    const [x, z] = toWorld(f.frame, 3.25, -7.5);
    const [u, v] = toFrame(f.frame, x, z);
    expect(u).toBeCloseTo(3.25, 9);
    expect(v).toBeCloseTo(-7.5, 9);
    expect(f.footprint.w).toBeCloseTo(12, 1);
    expect(f.footprint.d).toBeCloseTo(20, 1);
    expect(f.footprint.h).toBe(7);
    // Two bands of 3.5 m.
    expect(f.storeys).toEqual({ ground: 3.5, floors: 1, floorHeight: 3.5, parapet: 0, roof: 7 });
    expect(f.bandStoreys).toBe(1);
    expect(f.cell).toBe(3.5);
    expect(f.tower).toBe(false);

    // Walls: the whole perimeter on each band, every piece inside the outline with its outer face on it.
    for (const storey of [0, 1]) {
      let length = 0;
      f.chunks.forEach((c, i) => {
        if (c.kind === 'wall' && c.storey === storey) length += f.wallLength[i]!;
      });
      expect(Math.abs(length - 64)).toBeLessThan(0.64);
    }
    const sides = [0, 0, 0, 0];
    f.chunks.forEach((c, i) => {
      if (c.kind !== 'wall') return;
      expect(c.hz).toBeCloseTo(POLY_WALL / 2, 6);
      expect(f.wallLength[i]!).toBeCloseTo(2 * c.hx, 2);
      for (const [px, pz] of corners(c)) {
        const d = depth([outline], px, pz);
        // (To the millimetre the corners are rounded to, each way.)
        expect(d).toBeGreaterThan(-0.002);
        expect(d).toBeLessThan(0.31);
      }
      // Local +z is the wall's outward normal, and its side says which way that is in the frame.
      const [nx, nz] = [Math.sin(c.yaw!), Math.cos(c.yaw!)];
      expect(depth([outline], c.x + nx * 0.3, c.z + nz * 0.3)).toBeLessThan(0);
      const [nu, nv] = [nx * f.frame.cos - nz * f.frame.sin, nx * f.frame.sin + nz * f.frame.cos];
      expect([nu, -nu, nv, -nv][f.wallSide[i]!]!).toBeCloseTo(1, 6);
      if (c.storey === 0) sides[f.wallSide[i]!]! += f.wallLength[i]!;
    });
    expect(sides.map((s) => Math.round(s))).toEqual([20, 20, 12, 12]);

    // Tiles: the whole footprint on the upper floor and on the roof, all plain boxes at the frame's turn.
    const tiles = levels(f);
    expect([...tiles.keys()].sort()).toEqual(['roof@7.00', 'slab@3.50']);
    for (const area of tiles.values()) expect(Math.abs(area - 240)).toBeLessThan(2.4);
    f.chunks.forEach((c, i) => {
      if (c.kind === 'wall') return;
      expect(c.yaw).toBe(f.frame.yaw);
      expect(f.pieces[i]).toBeUndefined();
      expect(c.hy * 2).toBeCloseTo(c.kind === 'partition' ? 3.5 - POLY_SLAB : POLY_SLAB, 6);
    });
    expect(f.chunks.some((c) => c.kind === 'partition')).toBe(true);

    // The rules' boxes are the same pieces on the frame's axes: each world box, turned back, fills its rule box.
    f.chunks.forEach((c, i) => {
      const r = f.rule[i]!;
      const back = corners(c).map(([px, pz]) => toFrame(f.frame, px, pz));
      expect(Math.min(...back.map((p) => p[0]))).toBeCloseTo(r.x - r.hx, 2);
      expect(Math.max(...back.map((p) => p[0]))).toBeCloseTo(r.x + r.hx, 2);
      expect(Math.min(...back.map((p) => p[1]))).toBeCloseTo(r.z - r.hz, 2);
      expect(Math.max(...back.map((p) => p[1]))).toBeCloseTo(r.z + r.hz, 2);
    });
    // ...so what touches in the frame is together in the world.
    let pairs = 0;
    for (let a = 0; a < f.rule.length; a++) {
      for (let b = a + 1; b < f.rule.length; b++) {
        if (!touching(f.rule[a]!, f.rule[b]!)) continue;
        pairs++;
        const [ca, cb] = [f.chunks[a]!, f.chunks[b]!];
        const dy = Math.max(0, Math.abs(ca.y - cb.y) - ca.hy - cb.hy);
        if (Math.hypot(gap(corners(ca), corners(cb)), dy) > 0.4) throw new Error(`chunks ${a} and ${b} touch in the frame but are apart in the world`);
      }
    }
    expect(pairs).toBeGreaterThan(f.rule.length);
    expect(unheld(f.rule)).toBe(0);

    // The same again, bit for bit.
    expect(polyFracture(prisms, { building: 'rect', firstId: 4000, baseY: 2.5 })).toEqual(f);
    // And the same cut whatever the base's height.
    const low = polyFracture(prisms, { building: 'rect', firstId: 4000 });
    expect(low.rule).toEqual(f.rule);
    expect(low.chunks.map((c) => c.y)).toEqual(f.rule.map((c) => c.y));
  });

  it('turns to exactly the right frame without trigonometry', () => {
    // On the world's axes: no turn at all.
    const flat = polyFracture([{ bottom: 0, top: 4, rings: [box(10, 6, 50, 20)] }], { building: 'a', firstId: 0 });
    expect(flat.frame).toEqual({ ox: 50, oz: 20, yaw: 0, cos: 1, sin: 0 });
    for (const c of flat.chunks) expect([0, Math.PI / 2, -Math.PI / 2, Math.PI]).toContain(c.yaw);
    // Clockwise or counter-clockwise, the same cut.
    const back = polyFracture([{ bottom: 0, top: 4, rings: [[...box(10, 6, 50, 20)].reverse()] }], { building: 'a', firstId: 0 });
    expect(back.rule.length).toBe(flat.rule.length);
    expect(levels(back)).toEqual(levels(flat));
    // On the diagonals: 45 degrees, not -45, whatever the rounding.
    const diamond = polyFracture([{ bottom: 0, top: 4, rings: [placed(box(10, 6), 45 * RAD, 0, 0)] }], { building: 'a', firstId: 0 });
    expect(diamond.frame.yaw).toBeCloseTo(Math.PI / 4, 12);
    // A turn past 45 degrees is the same frame a quarter turn back.
    const steep = polyFracture([{ bottom: 0, top: 4, rings: [placed(box(10, 6), 70 * RAD, 0, 0)] }], { building: 'a', firstId: 0 });
    expect(steep.frame.yaw).toBeCloseTo(-20 * RAD, 4);
    expect(steep.footprint.w).toBeCloseTo(6, 1);
    expect(steep.footprint.d).toBeCloseTo(10, 1);
  });

  it('straightens walls the decimetre data leaves a little off, and boxes a jog under the grid', () => {
    // A turned rectangle on the blockout's decimetre lattice: every tile is still a plain box.
    const rough = placed(box(14, 9), 37 * RAD, 300, 400).map(([x, z]): Pt => [Math.round(x * 10) / 10, Math.round(z * 10) / 10]);
    const f = polyFracture([{ bottom: 0, top: 3.4, rings: [rough] }], { building: 'r', firstId: 0 });
    wellFormed(f, 0);
    expect(f.pieces.every((p) => p === undefined)).toBe(true);
    expect(Math.abs(levels(f).get('roof@3.40')! - areaOf(rough))).toBeLessThan(0.02 * areaOf(rough));
    // A 0.5 m jog in one wall: closer to the next line than lines come, so its cells are narrower boxes, not polygons.
    const jog: Pt[] = [[0, 0], [14, 0], [14, 9], [7, 9], [7, 8.5], [0, 8.5]];
    const g = polyFracture([{ bottom: 0, top: 3.4, rings: [jog] }], { building: 'j', firstId: 0 });
    wellFormed(g, 0);
    expect(g.pieces.every((p) => p === undefined)).toBe(true);
    expect(levels(g).get('roof@3.40')!).toBeCloseTo(areaOf(jog), 3);
  });

  it('tiles an L and a courtyard without covering the hole', () => {
    const ell: Pt[] = [[0, 0], [18, 0], [18, 8], [8, 8], [8, 20], [0, 20]];
    const yard = [box(30, 30), box(10, 10)];
    // The corner posts at the inside corners (the L's one, the courtyard's four), 0.15 m into the solid each way.
    const posts = { ell: [[7.85, 7.85]], yard: [[5.15, 5.15], [-5.15, 5.15], [5.15, -5.15], [-5.15, -5.15]] } as const;
    for (const [name, rings, yaw] of [['ell', [ell], 0], ['ell', [ell], 37 * RAD], ['yard', yard, 0], ['yard', yard, -20 * RAD]] as const) {
      const world = rings.map((r) => placed(r, yaw, -640, 2210));
      const f = polyFracture([{ bottom: 0, top: 10.2, rings: world }], { building: name, firstId: 7 });
      wellFormed(f, 7);
      expect(f.storeys.floors).toBe(2);
      const want = solidArea(world);
      const tiles = levels(f);
      expect([...tiles.keys()].sort()).toEqual(['roof@10.20', 'slab@3.40', 'slab@6.80']);
      for (const area of tiles.values()) expect(Math.abs(area - want)).toBeLessThan(0.01 * want);
      f.chunks.forEach((c, i) => {
        if (c.kind === 'wall') {
          // A wall piece lies in the solid, its outer face on an edge (the courtyard's walls face the courtyard).
          for (const [px, pz] of corners(c)) expect(depth(world, px, pz)).toBeGreaterThan(-0.002);
          expect(depth(world, c.x + Math.sin(c.yaw!) * 0.3, c.z + Math.cos(c.yaw!) * 0.3)).toBeLessThan(0);
          return;
        }
        expect(f.pieces[i]).toBeUndefined();
        expect(depth(world, c.x, c.z)).toBeGreaterThan(c.kind === 'partition' ? 0.3 : 0);
      });
      // An inside corner is closed: both its walls run on through the corner post.
      for (const [px, pz] of placed(posts[name], yaw, -640, 2210)) expect(f.chunks.filter((c) => c.kind === 'wall' && c.storey === 0 && holds(c, px, pz)).length).toBe(2);
      // The whole length of wall, the courtyard's included, on every band.
      const length = world.reduce((s, r) => s + lengthOf(r), 0);
      for (let storey = 0; storey <= 2; storey++) {
        const got = f.chunks.reduce((s, c, i) => s + (c.kind === 'wall' && c.storey === storey ? f.wallLength[i]! : 0), 0);
        expect(Math.abs(got - length)).toBeLessThan(0.01 * length);
      }
      expect(f.chunks.some((c) => c.kind === 'partition')).toBe(true);
      expect(unheld(f.rule)).toBe(0);
    }
  });

  it('clips the cells a diagonal or curved wall crosses to their exact shape', () => {
    const triangle: Pt[] = [[0, 0], [22, 0], [0, 15]];
    const round: Pt[] = Array.from({ length: 24 }, (_, i): Pt => [12 * Math.cos((i * Math.PI) / 12), 12 * Math.sin((i * Math.PI) / 12)]);
    for (const [name, ring, yaw] of [['triangle', triangle, 0], ['triangle', triangle, 37 * RAD], ['round', round, 0], ['round', round, 10 * RAD]] as const) {
      const world = placed(ring, yaw, 900, -1500);
      const f = polyFracture([{ bottom: 0, top: 6.8, rings: [world] }], { building: name, firstId: 0 });
      wellFormed(f, 0);
      const want = areaOf(world);
      for (const area of levels(f).values()) expect(Math.abs(area - want)).toBeLessThan(0.01 * want);
      let shaped = 0;
      f.chunks.forEach((c, i) => {
        const shape = f.pieces[i];
        if (c.kind !== 'roof') return;
        if (!shape) {
          // A plain tile is wholly inside.
          for (const [px, pz] of corners(c)) expect(depth([world], px, pz)).toBeGreaterThan(-0.11);
          return;
        }
        shaped++;
        const r = f.rule[i]!;
        for (const piece of shape) {
          expect(piece.length).toBeGreaterThanOrEqual(3);
          // Counter-clockwise seen from above: (b - a) x (c - a) points up, which is a negative area in (x, z).
          expect(ringArea2(piece)).toBeLessThan(0);
          piece.forEach((p, k) => {
            const [q, s] = [piece[(k + 1) % piece.length]!, piece[(k + 2) % piece.length]!];
            // Convex: never a turn the other way.
            expect((q[0] - p[0]) * (s[1] - p[1]) - (q[1] - p[1]) * (s[0] - p[0])).toBeLessThan(1e-3);
            // Inside the outline (to the 0.1 m the snap may move a corner) and inside its chunk's box.
            expect(depth([world], p[0], p[1])).toBeGreaterThan(-0.11);
            const [u, v] = toFrame(f.frame, p[0], p[1]);
            expect(Math.abs(u - r.x)).toBeLessThan(r.hx + 0.003);
            expect(Math.abs(v - r.z)).toBeLessThan(r.hz + 0.003);
          });
        }
      });
      expect(shaped).toBeGreaterThan(name === 'round' ? 12 : 6);
      // The round tower's walls: one piece an edge (each shorter than a cell), on all four sides.
      if (name === 'round') {
        expect(f.chunks.filter((c) => c.kind === 'wall' && c.storey === 0).length).toBe(24);
        expect(new Set(f.wallSide.filter((s) => s < 4)).size).toBe(4);
      }
      const length = f.chunks.reduce((s, c, i) => s + (c.kind === 'wall' && c.storey === 0 ? f.wallLength[i]! : 0), 0);
      expect(Math.abs(length - lengthOf(world))).toBeLessThan(0.01 * lengthOf(world));
      // A diagonal wall's rule box is its turned box's bounds in the frame.
      f.chunks.forEach((c, i) => {
        if (c.kind !== 'wall') return;
        const back = corners(c).map(([px, pz]) => toFrame(f.frame, px, pz));
        expect(Math.max(...back.map((p) => p[0])) - Math.min(...back.map((p) => p[0]))).toBeCloseTo(2 * f.rule[i]!.hx, 2);
        expect(Math.max(...back.map((p) => p[1])) - Math.min(...back.map((p) => p[1]))).toBeCloseTo(2 * f.rule[i]!.hz, 2);
        // In the solid, bar the corners sharper than a right angle, where a piece's inner end reaches past by its thickness at most.
        for (const [px, pz] of corners(c)) expect(depth([world], px, pz)).toBeGreaterThan(name === 'round' ? -0.11 : -POLY_WALL - 0.01);
      });
      expect(unheld(f.rule)).toBe(0);
    }
  });

  it('stacks a tower on its podium and floors a prism that starts in the air', () => {
    const podium = box(30, 30);
    const tower = box(12, 12, -3, 2);
    // A wing off the tower's east wall, from 10 m up.
    const wing = box(6, 8, 6, 2);
    const prisms: PolyPrism[] = [
      { bottom: 0, top: 7, rings: [placed(podium, 30 * RAD, 100, 100)] },
      { bottom: 7, top: 34, rings: [placed(tower, 30 * RAD, 100, 100)] },
      { bottom: 10, top: 17, rings: [placed(wing, 30 * RAD, 100, 100)] },
    ];
    const f = polyFracture(prisms, { building: 'stack', firstId: 0, baseY: 1.2 });
    wellFormed(f, 0, 1.2);
    // Ten bands of 3.4 m: a tower by the storey rule.
    expect(f.storeys.floors).toBe(9);
    expect(f.storeys.ground).toBeCloseTo(3.4, 9);
    expect(f.storeys.roof).toBe(34);
    expect(f.tower).toBe(true);
    expect(f.footprint.h).toBe(34);
    const floor = (s: number): number => storeyFloor(f.storeys, s);
    f.rule.forEach((c) => {
      const foot = c.y - c.hy;
      const top = c.y + c.hy;
      // Everything is in its band, give or take the end of a prism that joined the band beside it (under a metre).
      expect(foot).toBeGreaterThan(floor(c.storey) - 1.001);
      expect(top).toBeLessThan(floor(c.storey + 1) + 1.001);
      // A band's own floor has its top at the band's floor; a prism's floor in the air has its foot at the prism's bottom.
      if (c.kind === 'slab' && Math.abs(foot - 7) > 0.002 && Math.abs(foot - 10) > 0.002) expect(top).toBeCloseTo(floor(c.storey), 3);
    });
    const tiles = levels(f);
    // The podium: one upper floor and its roof at 7 m (its top 0.2 m into band 2 joins band 1).
    expect(tiles.get('slab@3.40')).toBeCloseTo(900, 0);
    expect(tiles.get('roof@7.00')).toBeCloseTo(900, 0);
    expect(f.rule.filter((c) => c.kind === 'roof' && Math.abs(c.y + c.hy - 7) < 0.01).every((c) => c.storey === 1)).toBe(true);
    // The tower: a floor at its bottom, on the podium's roof, then a floor a band up to its roof.
    expect(tiles.get('slab@7.30')).toBeCloseTo(144, 0);
    expect(tiles.get('slab@10.20')).toBeCloseTo(144, 0);
    expect(tiles.get('roof@34.00')).toBeCloseTo(144, 0);
    // The wing: a floor at its bottom (10 m, in the band that starts at 6.8 m), one at 13.6 m, a roof at 17 m.
    expect(tiles.get('slab@10.30')).toBeCloseTo(48, 0);
    expect(tiles.get('slab@13.60')).toBeCloseTo(144 + 48, 0);
    expect(tiles.get('roof@17.00')).toBeCloseTo(48, 0);
    // Only what stands at the base is footed: the podium's street-floor walls and partitions.
    const footed = f.rule.filter((c) => c.footed);
    expect(footed.length).toBeGreaterThan(20);
    expect(footed.every((c) => c.storey === 0 && c.kind !== 'slab' && c.kind !== 'roof')).toBe(true);
    // The tower's street-level walls don't exist: its lowest pieces start at 7 m.
    const overTower = f.rule.filter((c) => c.y + c.hy > 7.31);
    expect(Math.min(...overTower.map((c) => c.y - c.hy))).toBeGreaterThanOrEqual(6.999);
    // All of it stands on the podium.
    expect(unheld(f.rule)).toBe(0);
    // ...and a prism with nothing under or beside it doesn't (a data fact the caller has to deal with, not hidden).
    const adrift = polyFracture([prisms[0]!, { bottom: 12, top: 19, rings: [placed(box(6, 6, 40, 0), 30 * RAD, 100, 100)] }], { building: 'adrift', firstId: 0 });
    wellFormed(adrift, 0);
    expect(unheld(adrift.rule)).toBe(adrift.rule.filter((c) => c.y - c.hy > 11.9).length);
    expect(unheld(adrift.rule)).toBeGreaterThan(10);
  });

  it('keeps the biggest buildings under the chunk limit with wider cells and taller bands', () => {
    const big = polyFracture([{ bottom: 0, top: 200, rings: [placed(box(60, 60), 12 * RAD, 0, 0)] }], { building: 'big', firstId: 0 });
    wellFormed(big, 0);
    expect(big.chunks.length).toBeLessThanOrEqual(POLY_MAX_CHUNKS);
    expect(big.chunks.length).toBeGreaterThan(300);
    expect(big.over).toBe(false);
    expect(big.bare).toBe(false);
    expect(big.tower).toBe(true);
    expect(big.cell).toBeGreaterThan(3.5);
    expect(big.bandStoreys).toBeGreaterThanOrEqual(2);
    expect(big.bandStoreys).toBeLessThanOrEqual(4);
    expect(POLY_LADDER.some(([cell, per]) => cell === big.cell && per === big.bandStoreys)).toBe(true);
    // 59 real storeys in bands of bandStoreys, all the same height up to the roof.
    const bands = big.storeys.floors + 1;
    expect(bands).toBe(Math.ceil(59 / big.bandStoreys));
    expect(storeyFloor(big.storeys, bands)).toBeCloseTo(200, 9);
    expect(big.storeys.roof).toBe(200);
    expect(unheld(big.rule)).toBe(0);
    // No tile is wider than the cell, and every band has its whole wall.
    for (const c of big.rule) if (c.kind === 'roof' || c.kind === 'slab') expect(Math.max(c.hx, c.hz) * 2).toBeLessThanOrEqual(big.cell + 0.001);
    for (let s = 0; s < bands; s++) expect(big.chunks.reduce((sum, c, i) => sum + (c.kind === 'wall' && c.storey === s ? big.wallLength[i]! : 0), 0)).toBeCloseTo(240, 0);

    const shed = polyFracture([{ bottom: 0, top: 3, rings: [box(6, 4)] }], { building: 'shed', firstId: 0 });
    wellFormed(shed, 0);
    expect(shed.storeys).toEqual({ ground: 3, floors: 0, floorHeight: 3, parapet: 0, roof: 3 });
    expect(shed.tower).toBe(false);
    expect(shed.bandStoreys).toBe(1);
    expect(shed.cell).toBe(3.5);
    expect(shed.chunks.every((c) => c.storey === 0)).toBe(true);
    expect(shed.chunks.filter((c) => c.kind === 'slab').length).toBe(0);
    expect(shed.chunks.filter((c) => c.kind === 'roof').length).toBe(4);
    expect(shed.chunks.filter((c) => c.kind === 'wall').length).toBe(8);

    // A limit nothing fits: the partitions go first, then the coarsest cut is given as it is, and says so.
    const tight = polyFracture([{ bottom: 0, top: 200, rings: [box(60, 60)] }], { building: 'big', firstId: 0, maxChunks: 20 });
    wellFormed(tight, 0);
    expect(tight.over).toBe(true);
    expect(tight.bare).toBe(true);
    expect(tight.cell).toBe(POLY_LADDER[POLY_LADDER.length - 1]![0]);
    expect(tight.chunks.some((c) => c.kind === 'partition')).toBe(false);
    // A limit only the frame fits at the coarsest cut: that cut, without its partitions.
    const wide: PolyPrism[] = [{ bottom: 0, top: 6.8, rings: [box(400, 400)] }];
    const whole = polyFracture(wide, { building: 'w', firstId: 0, maxChunks: 5000 });
    expect(whole.chunks.some((c) => c.kind === 'partition')).toBe(true);
    expect(whole.bare).toBe(false);
    const coarsest = polyFracture(wide, { building: 'w', firstId: 0, maxChunks: 100_000 });
    expect(coarsest.cell).toBe(3.5);
    const lean = polyFracture(wide, { building: 'w', firstId: 0, maxChunks: 50 });
    expect(lean.bare).toBe(true);
    expect(lean.over).toBe(false);
    expect(lean.chunks.length).toBeLessThanOrEqual(50);
    expect(lean.chunks.length).toBeGreaterThan(40);
  });

  it('never throws on a broken building', () => {
    const none = polyFracture([], { building: 'none', firstId: 3 });
    expect(none.chunks).toEqual([]);
    expect(none.rule).toEqual([]);
    expect(none.wallLength.length).toBe(0);
    expect(Number.isFinite(none.storeys.ground)).toBe(true);
    const broken: PolyPrism[] = [
      { bottom: 0, top: 5, rings: [[[0, 0], [4, 0]]] },
      { bottom: 0, top: 5, rings: [[[0, 0], [4, 0], [8, 0]]] },
      { bottom: 0, top: 5, rings: [[[0, 0], [4, 0], [NaN, 3]]] },
      { bottom: 5, top: 5, rings: [box(5, 5)] },
      { bottom: 0, top: NaN, rings: [box(5, 5)] },
      { bottom: 0, top: 5, rings: [] },
      { bottom: 0, top: 5, rings: [[[0, 0], [0, 0], [0, 0], [0, 0]]] },
    ];
    expect(polyFracture(broken, { building: 'broken', firstId: 3 }).chunks).toEqual([]);
    // A good prism among them is cut as if alone; a hole of no area is no hole; a bow tie and a doubled point don't stop it.
    const good: PolyPrism = { bottom: 0, top: 5, rings: [box(8, 8), [[1, 1], [1, 1], [1, 1]], [[0, 0], [2, 0]]] };
    const mixed = polyFracture([...broken, good], { building: 'mixed', firstId: 3 });
    wellFormed(mixed, 3);
    expect(mixed.rule).toEqual(polyFracture([{ bottom: 0, top: 5, rings: [box(8, 8)] }], { building: 'mixed', firstId: 3 }).rule);
    for (const ring of [[[0, 0], [10, 10], [10, 0], [0, 10]], [[0, 0], [10, 0], [10, 0], [10, 10], [5, 10.00001], [0, 10]], [[0, 0], [0.3, 0], [0.3, 0.3], [0, 0.3]]] as Pt[][]) {
      wellFormed(polyFracture([{ bottom: 0, top: 9, rings: [ring] }], { building: 'odd', firstId: 0 }), 0);
    }
  });

  it('cuts whatever it is given: ragged stars whole, scribbles without throwing', () => {
    const rng = createRng(1574);
    let stars = 0;
    for (let k = 0; k < 600; k++) {
      const kind = k % 3;
      const prisms: PolyPrism[] = [];
      for (let p = rng.int(1, 4); p > 0; p--) {
        const n = rng.int(3, 34);
        const size = 2 + rng.next() * 80;
        const [cx, cz] = [rng.next() * 2000 - 1000, rng.next() * 2000 - 1000];
        const ring: Pt[] = [];
        for (let i = 0; i < n; i++) {
          const a = (i / n) * Math.PI * 2;
          const r = size * (0.4 + rng.next() * 0.6);
          // A star (a simple polygon); a scribble crossing itself; a scribble on a 3 m lattice (doubled and in-line points).
          if (kind === 0) ring.push([cx + r * Math.cos(a), cz + r * Math.sin(a)]);
          else if (kind === 1) ring.push([cx + (rng.next() - 0.5) * size, cz + (rng.next() - 0.5) * size]);
          else ring.push([cx + Math.round(((rng.next() - 0.5) * size) / 3) * 3, cz + Math.round(((rng.next() - 0.5) * size) / 3) * 3]);
        }
        const rings: Pt[][] = [ring];
        if (rng.next() < 0.3) rings.push(box(size * 0.2, size * 0.2, cx, cz));
        const bottom = rng.next() < 0.6 ? 0 : rng.next() * 40;
        prisms.push({ bottom, top: bottom + 0.05 + rng.next() * rng.next() * 300, rings });
      }
      const f = polyFracture(prisms, { building: 'any', firstId: k, maxChunks: k % 5 ? 1000 : 50 });
      try {
        // (Not `footed`: a scribble's prisms may all start in the air.)
        expect(f.rule.length).toBe(f.chunks.length);
        for (const c of [...f.chunks, ...f.rule]) {
          if (![c.x, c.y, c.z, c.hx, c.hy, c.hz].every((v) => Number.isFinite(v)) || !(Math.min(c.hx, c.hy, c.hz) > 0)) throw new Error(`chunk ${c.id}: not a box`);
        }
        if (kind !== 0 || prisms.length > 1 || prisms[0]!.rings.length > 1) continue;
        stars++;
        const want = areaOf(prisms[0]!.rings[0]!);
        let roof = 0;
        for (const [key, area] of levels(f)) if (key.startsWith('roof')) roof += area;
        // (A star's thin points are slivers under the tile size: up to a few per cent of it.)
        expect(Math.abs(roof - want)).toBeLessThan(0.05 * want);
      } catch (e) {
        throw new Error(`case ${k}: ${String(e)}`, { cause: e });
      }
    }
    expect(stars).toBeGreaterThan(30);
  });

  const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
  const prismCount = (b: number): number => d.buildingPrism[b + 1]! - d.buildingPrism[b]!;

  it('cuts every real building: none throws, none past the limit but the one megablock, every floor whole', () => {
    const n = d.ids.length;
    expect(n).toBeGreaterThan(7000);
    // Warm, so the slowest building is the slowest and not the first.
    for (let b = 0; b < 200; b++) polyFracture(blockoutPrisms(d, b), { building: d.ids[b]!, firstId: 0 });
    const counts: number[] = [];
    const over: string[] = [];
    const bare: string[] = [];
    let total = 0;
    let time = 0;
    let slowest = 0;
    let slowestId = '';
    let tiles = 0;
    let shaped = 0;
    for (let b = 0; b < n; b++) {
      const prisms = blockoutPrisms(d, b);
      const t0 = clock.now();
      const f = polyFracture(prisms, { building: d.ids[b]!, firstId: b * 65536 });
      const dt = clock.now() - t0;
      time += dt;
      if (dt > slowest) [slowest, slowestId] = [dt, d.ids[b]!];
      try {
        wellFormed(f, b * 65536);
        // Local ids fit the 16 bits a polygon building has (ARCHITECTURE.md §5).
        expect(f.chunks.length).toBeGreaterThan(4);
        expect(f.chunks.length).toBeLessThan(65536);
        expect(f.storeys.roof).toBeCloseTo(Math.max(...prisms.map((p) => p.top)), 6);
        // Every floor and roof covers its prism: the roofs together all the prisms, and (one prism) each floor all of it.
        const want = prisms.reduce((s, p) => s + solidArea(p.rings), 0);
        let roofs = 0;
        for (const [key, area] of levels(f)) {
          if (key.startsWith('roof')) roofs += area;
          else if (prisms.length === 1) expect(Math.abs(area - want)).toBeLessThan(0.03 * want);
          else expect(area).toBeLessThan(1.03 * want);
        }
        expect(Math.abs(roofs - want)).toBeLessThan(0.03 * want);
        // Its walls: the whole outline on the street floor of a building of one prism.
        if (prisms.length === 1) {
          const length = prisms[0]!.rings.reduce((s, r) => s + lengthOf(r), 0);
          const got = f.chunks.reduce((s, c, i) => s + (c.kind === 'wall' && c.storey === 0 ? f.wallLength[i]! : 0), 0);
          expect(Math.abs(got - length)).toBeLessThan(0.05 * length + 0.5);
        }
      } catch (e) {
        throw new Error(`${d.ids[b]} (building ${b}): ${String(e)}`, { cause: e });
      }
      counts.push(f.chunks.length);
      total += f.chunks.length;
      if (f.over) over.push(d.ids[b]!);
      if (f.bare) bare.push(d.ids[b]!);
      f.chunks.forEach((c, i) => {
        if (c.kind !== 'roof') return;
        tiles++;
        if (f.pieces[i]) shaped++;
      });
    }
    counts.sort((a, b) => a - b);
    // Measured (Node 22, 2026-12-11): mean 228 chunks, p50 120, p90 690, p99 964, max 1,017; 1.4 to 1.6 s for all 7,837
    // (0.2 ms each; a typical low-rise 0.03 ms), the slowest about 9 ms (ot-w468023505: three curved prisms, 163 corners);
    // 12% of tiles are clipped shapes. The bounds leave room for a slow runner, not for a regression.
    expect(total / n).toBeGreaterThan(150);
    expect(total / n).toBeLessThan(300);
    expect(counts[n >> 1]!).toBeGreaterThan(60);
    expect(counts[n >> 1]!).toBeLessThan(200);
    expect(counts[Math.floor(n * 0.99)]!).toBeLessThanOrEqual(POLY_MAX_CHUNKS);
    // The last resort: one megablock (13 prisms, 67 x 465 m, 153 m tall) is 1,017 pieces at the coarsest cut, no partitions.
    expect(over).toEqual(['dt-w583609776']);
    expect(bare).toEqual(['dt-w583609776']);
    expect(counts[n - 1]!).toBeLessThan(1.05 * POLY_MAX_CHUNKS);
    expect(shaped / tiles).toBeLessThan(0.2);
    expect(time).toBeLessThan(15_000);
    expect(slowest, slowestId).toBeLessThan(1_000);
  });

  it('leaves nothing of a real building hanging: every chunk reaches the ground through touching boxes', () => {
    // Every building of several prisms (towers on podiums, bridges between towers), and every 75th of the rest.
    const sample: number[] = [];
    for (let b = 0; b < d.ids.length; b++) if (prismCount(b) > 1 || b % 75 === 0) sample.push(b);
    expect(sample.length).toBeGreaterThanOrEqual(200);
    expect(sample.filter((b) => prismCount(b) > 1).length).toBeGreaterThan(90);
    const hanging: string[] = [];
    for (const b of sample) {
      const f = polyFracture(blockoutPrisms(d, b), { building: d.ids[b]!, firstId: 0 });
      expect(f.rule.some((c) => c.footed)).toBe(true);
      const loose = unheld(f.rule);
      if (loose) hanging.push(`${d.ids[b]}: ${loose} of ${f.rule.length}`);
    }
    expect(hanging).toEqual([]);
  });
});
