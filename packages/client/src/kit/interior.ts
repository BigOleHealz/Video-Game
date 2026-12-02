import { createRng, furnitureOwners, INNER_DOOR_HEIGHT, PARTITION_THICKNESS, SLAB_THICKNESS, type Chunk, type DestructibleBuilding, type Furniture, type PlanRect } from '@game/shared';
import { hexToLinear } from './assemble';
import { VERTEX_STRIDE, type ChunkedPart } from './chunk-skin';

/**
 * The inside of the walk-in buildings, as triangle soup keyed by the chunk each surface belongs to, in the same layout
 * as the chunk-cut kit shell (kit-view.ts ChunkSkin), so falling chunks drop their floors, ceilings, partitions and the
 * furniture standing on them through the same index compaction. A negative key (fixedKey) is one storey of a building
 * that never falls: a low-rise building's street floor, or a tower's lobby, lower floors and the floor its destructible
 * part stands on, with what stands on them. It hides only with the building's rooms.
 *
 * Surfaces use kit materials that are already loaded: plaster walls and ceilings, tile floors, tinted metal, and an
 * untextured `paint` material for furniture (vertex colour), so the interiors cost no texture memory or downloads.
 */

/** Storey slots per building in a fixed key. */
const SLOTS = 64;
/** The key for a building's surfaces on storey `storey` that never fall. */
export const fixedKey = (building: number, storey: number): number => -1 - (building * SLOTS + storey);
/** A fixed key's building index and storey. */
export const fixedOf = (key: number): { building: number; storey: number } => ({ building: Math.floor((-1 - key) / SLOTS), storey: (-1 - key) % SLOTS });

/** A plan rectangle less an opening inside it, as up to four strips. */
function less(r: PlanRect, hole: PlanRect | null): PlanRect[] {
  if (!hole) return [r];
  return [
    { x0: r.x0, x1: r.x1, z0: r.z0, z1: hole.z0 },
    { x0: r.x0, x1: r.x1, z0: hole.z1, z1: r.z1 },
    { x0: r.x0, x1: hole.x0, z0: hole.z0, z1: hole.z1 },
    { x0: hole.x1, x1: r.x1, z0: hole.z0, z1: hole.z1 },
  ].filter((q) => q.x1 - q.x0 > 0.01 && q.z1 - q.z0 > 0.01);
}

type Material = 'plaster' | 'tile' | 'metal' | 'paint' | 'concrete';

/** Soup per material and key, appended to as boxes are added. */
class Soup {
  readonly parts = new Map<Material, Map<number, number[]>>();

  private list(m: Material, key: number): number[] {
    let byKey = this.parts.get(m);
    if (!byKey) this.parts.set(m, (byKey = new Map()));
    let list = byKey.get(key);
    if (!list) byKey.set(key, (list = []));
    return list;
  }

  /** A planar quad, corners counter-clockwise seen from the side its normal faces. */
  quad(m: Material, key: number, pts: number[][], n: number[], rgb: readonly number[]): void {
    const list = this.list(m, key);
    const [ax, ay, az] = n.map(Math.abs) as [number, number, number];
    const uv = (p: number[]): [number, number] => (ay >= ax && ay >= az ? [p[0]!, p[2]!] : ax >= az ? [p[2]! * -Math.sign(n[0]!), p[1]!] : [p[0]! * Math.sign(n[2]!), p[1]!]);
    for (const i of [0, 1, 2, 0, 2, 3]) {
      const p = pts[i]!;
      list.push(p[0]!, p[1]!, p[2]!, n[0]!, n[1]!, n[2]!, ...uv(p), rgb[0]!, rgb[1]!, rgb[2]!);
    }
  }

  /**
   * An axis-aligned box in a local frame (x across, y up, z out of the front), placed at (ox, oy, oz) and turned by
   * `yaw` (a quarter turn multiple). `skip` drops faces that never show.
   */
  box(m: Material, key: number, frame: Frame, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, rgb: readonly number[], skip = ''): void {
    const p = (x: number, y: number, z: number): number[] => frame.point(x, y, z);
    const n = (x: number, y: number, z: number): number[] => frame.normal(x, y, z);
    if (!skip.includes('pz')) this.quad(m, key, [p(x0, y0, z1), p(x1, y0, z1), p(x1, y1, z1), p(x0, y1, z1)], n(0, 0, 1), rgb);
    if (!skip.includes('nz')) this.quad(m, key, [p(x1, y0, z0), p(x0, y0, z0), p(x0, y1, z0), p(x1, y1, z0)], n(0, 0, -1), rgb);
    if (!skip.includes('px')) this.quad(m, key, [p(x1, y0, z1), p(x1, y0, z0), p(x1, y1, z0), p(x1, y1, z1)], n(1, 0, 0), rgb);
    if (!skip.includes('nx')) this.quad(m, key, [p(x0, y0, z0), p(x0, y0, z1), p(x0, y1, z1), p(x0, y1, z0)], n(-1, 0, 0), rgb);
    if (!skip.includes('py')) this.quad(m, key, [p(x0, y1, z1), p(x1, y1, z1), p(x1, y1, z0), p(x0, y1, z0)], n(0, 1, 0), rgb);
    if (!skip.includes('ny')) this.quad(m, key, [p(x0, y0, z0), p(x1, y0, z0), p(x1, y0, z1), p(x0, y0, z1)], n(0, -1, 0), rgb);
  }

  /** An upright prism of `sides` faces (a drum, a tyre, a pot), radius r, from y0 to y1, centred at (cx, cz) in the frame. */
  prism(m: Material, key: number, frame: Frame, cx: number, cz: number, r: number, y0: number, y1: number, rgb: readonly number[], sides = 8, top = true): void {
    for (let i = 0; i < sides; i++) {
      const a0 = (i / sides) * Math.PI * 2;
      const a1 = ((i + 1) / sides) * Math.PI * 2;
      const [x0, z0, x1, z1] = [cx + Math.cos(a0) * r, cz + Math.sin(a0) * r, cx + Math.cos(a1) * r, cz + Math.sin(a1) * r];
      const am = (a0 + a1) / 2;
      this.quad(m, key, [frame.point(x1, y0, z1), frame.point(x0, y0, z0), frame.point(x0, y1, z0), frame.point(x1, y1, z1)], frame.normal(Math.cos(am), 0, Math.sin(am)), rgb);
      if (top) {
        const list = this.list(m, key);
        const n = frame.normal(0, 1, 0);
        for (const q of [frame.point(cx, y1, cz), frame.point(x1, y1, z1), frame.point(x0, y1, z0)]) list.push(q[0]!, q[1]!, q[2]!, n[0]!, n[1]!, n[2]!, q[0]!, q[2]!, rgb[0]!, rgb[1]!, rgb[2]!);
      }
    }
  }

  /** Per material, the soup sorted by key with each key's triangle range: what ChunkSkin draws. */
  build(): Map<Material, ChunkedPart> {
    const out = new Map<Material, ChunkedPart>();
    for (const [m, byKey] of this.parts) {
      const keys = [...byKey.keys()].sort((a, b) => a - b);
      const total = keys.reduce((n, k) => n + byKey.get(k)!.length, 0);
      const vertices = new Float32Array(total);
      const start: number[] = [];
      const count: number[] = [];
      let o = 0;
      for (const k of keys) {
        const list = byKey.get(k)!;
        vertices.set(list, o);
        start.push(o / VERTEX_STRIDE / 3);
        count.push(list.length / VERTEX_STRIDE / 3);
        o += list.length;
      }
      out.set(m, { vertices, keys, start, count });
    }
    return out;
  }
}

/** A local frame: origin, and a quarter-turn yaw about +y (local x → (cos, -sin), local z → (sin, cos)). */
class Frame {
  private c: number;
  private s: number;
  constructor(private ox: number, private oy: number, private oz: number, yaw: number) {
    this.c = Math.round(Math.cos(yaw));
    this.s = Math.round(Math.sin(yaw));
  }
  point(x: number, y: number, z: number): number[] {
    return [this.ox + x * this.c + z * this.s, this.oy + y, this.oz - x * this.s + z * this.c];
  }
  normal(x: number, y: number, z: number): number[] {
    return [x * this.c + z * this.s, y, -x * this.s + z * this.c];
  }
}

const WORLD = new Frame(0, 0, 0, 0);
const WHITE = [1, 1, 1] as const;
const lin = (hex: number): readonly number[] => hexToLinear(hex);

/** Room wall paints (warm whites, sand, sage, blush, lilac), one per building storey: bare white read as an unfinished model. */
const WALL_PAINTS = [0xf0e4cf, 0xe3d0b2, 0xd5ddd0, 0xebd3c3, 0xd9d2e3, 0xe8dcbf].map(lin);
/** Floors: a stone tile on shop floors, warm wood tones (on the tile's grain) in homes and offices. */
const SHOP_FLOOR = lin(0xcfc8bb);
const WOOD_FLOORS = [0xa77c56, 0x8f6a4b, 0xb98f63].map(lin);
const CEILING = lin(0xe6e1d8);
/** The roof bulkhead over the stairs. */
const BULKHEAD_PAINT = lin(0xe3ddd0);
const SHOP_USES = new Set(['shop', 'workshop', 'stock']);

function idHash(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return h;
}

/**
 * Builds a set of walk-in buildings' interiors: the street floor, the slabs' floors and ceilings, the roof deck's
 * ceiling, partition faces, and the furniture, each keyed by its chunk. Pure array maths (no GPU), so it can be tested.
 */
export function buildInteriors(buildings: readonly Pick<DestructibleBuilding, 'plan' | 'index'>[], chunks: readonly Chunk[]): Map<Material, ChunkedPart> {
  const soup = new Soup();
  for (const { plan, index } of buildings) {
    const fixed = (storey: number) => fixedKey(index, storey);
    const id = plan.building.id;
    const mine = chunks.filter((c) => c.building === id);
    const h = idHash(id);
    const wall = (storey: number) => WALL_PAINTS[(h + storey * 3) % WALL_PAINTS.length]!;
    const floor = (storey: number) => (plan.rooms.some((r) => r.storey === storey && SHOP_USES.has(r.use)) ? SHOP_FLOOR : WOOD_FLOORS[(h + storey) % WOOD_FLOORS.length]!);
    // The street floor, just above the ground.
    const { x0, x1, z0, z1 } = plan.inner;
    if (plan.building.kind !== 'cafe') soup.quad('tile', fixed(0), [[x0, 0.015, z1], [x1, 0.015, z1], [x1, 0.015, z0], [x0, 0.015, z0]], [0, 1, 0], floor(0));
    // A tower's fixed slabs: under each storey above the lobby, up to the floor its destructible storeys stand on. The
    // top is that storey's floor; the plaster under it is the ceiling of the storey below.
    const hole = plan.stairwell?.hole ?? null;
    for (let f = 1; f <= plan.base; f++) {
      const top = plan.levels[f]!.floor;
      const under = top - SLAB_THICKNESS;
      for (const q of less(plan.inner, hole)) {
        soup.quad('tile', fixed(f), [[q.x0, top, q.z1], [q.x1, top, q.z1], [q.x1, top, q.z0], [q.x0, top, q.z0]], [0, 1, 0], floor(f));
        soup.quad('plaster', fixed(f - 1), [[q.x0, under, q.z0], [q.x1, under, q.z0], [q.x1, under, q.z1], [q.x0, under, q.z1]], [0, -1, 0], CEILING);
      }
      if (hole) {
        // The opening's edges.
        soup.quad('plaster', fixed(f - 1), [[hole.x0, under, hole.z0], [hole.x0, under, hole.z1], [hole.x0, top, hole.z1], [hole.x0, top, hole.z0]], [1, 0, 0], CEILING);
        soup.quad('plaster', fixed(f - 1), [[hole.x1, under, hole.z1], [hole.x1, under, hole.z0], [hole.x1, top, hole.z0], [hole.x1, top, hole.z1]], [-1, 0, 0], CEILING);
        soup.quad('plaster', fixed(f - 1), [[hole.x1, under, hole.z0], [hole.x0, under, hole.z0], [hole.x0, top, hole.z0], [hole.x1, top, hole.z0]], [0, 0, 1], CEILING);
        soup.quad('plaster', fixed(f - 1), [[hole.x0, under, hole.z1], [hole.x1, under, hole.z1], [hole.x1, top, hole.z1], [hole.x0, top, hole.z1]], [0, 0, -1], CEILING);
      }
    }
    // A tower's fixed partitions, below its destructible storeys (fracture cuts only the ones above).
    for (const p of plan.partitions) {
      if (p.storey >= plan.base) continue;
      const { floor: fy, ceiling } = plan.levels[p.storey]!;
      const half = PARTITION_THICKNESS / 2;
      const t = half + 0.012;
      const skirt = lin(0xe9e4da);
      const panel = (a: number, c: number, y0: number, y1: number): void => {
        if (c - a < 0.02) return;
        const [bx0, bx1, bz0, bz1] = p.axis === 'x' ? [a, c, p.at - half, p.at + half] : [p.at - half, p.at + half, a, c];
        soup.box('plaster', fixed(p.storey), WORLD, bx0, y0 - SEAM, bz0, bx1, y1 + SEAM, bz1, wall(p.storey), 'pyny');
        if (y0 > fy + 0.05) return;
        if (p.axis === 'x') soup.box('paint', fixed(p.storey), WORLD, a, fy, p.at - t, c, fy + 0.1, p.at + t, skirt, 'pxnxny');
        else soup.box('paint', fixed(p.storey), WORLD, p.at - t, fy, a, p.at + t, fy + 0.1, c, skirt, 'pznzny');
      };
      if (!p.door) panel(p.from, p.to, fy, ceiling);
      else {
        panel(p.from, p.door[0], fy, ceiling);
        panel(p.door[0], p.door[1], fy + INNER_DOOR_HEIGHT, ceiling);
        panel(p.door[1], p.to, fy, ceiling);
      }
    }
    for (const c of mine) {
      const [cx0, cx1, cy0, cy1, cz0, cz1] = [c.x - c.hx, c.x + c.hx, c.y - c.hy, c.y + c.hy, c.z - c.hz, c.z + c.hz];
      if (c.kind === 'slab' || c.kind === 'roof') {
        if (c.kind === 'slab') {
          // Tiled floor on top, plaster ceiling under.
          soup.quad('tile', c.id, [[cx0, cy1, cz1], [cx1, cy1, cz1], [cx1, cy1, cz0], [cx0, cy1, cz0]], [0, 1, 0], floor(c.storey));
        }
        soup.quad('plaster', c.id, [[cx0, cy0, cz0], [cx1, cy0, cz0], [cx1, cy0, cz1], [cx0, cy0, cz1]], [0, -1, 0], CEILING);
        // Its edge round the stairwell's opening.
        const o = plan.stairwell?.hole;
        if (o) {
          const along = (a0: number, a1: number, b0: number, b1: number) => a0 < b1 - 0.01 && b0 < a1 - 0.01;
          const zIn = along(cz0, cz1, o.z0, o.z1);
          const xIn = along(cx0, cx1, o.x0, o.x1);
          if (zIn && Math.abs(cx1 - o.x0) < 0.01) soup.quad('plaster', c.id, [[cx1, cy0, cz1], [cx1, cy0, cz0], [cx1, cy1, cz0], [cx1, cy1, cz1]], [1, 0, 0], CEILING);
          if (zIn && Math.abs(cx0 - o.x1) < 0.01) soup.quad('plaster', c.id, [[cx0, cy0, cz0], [cx0, cy0, cz1], [cx0, cy1, cz1], [cx0, cy1, cz0]], [-1, 0, 0], CEILING);
          if (xIn && Math.abs(cz1 - o.z0) < 0.01) soup.quad('plaster', c.id, [[cx0, cy0, cz1], [cx1, cy0, cz1], [cx1, cy1, cz1], [cx0, cy1, cz1]], [0, 0, 1], CEILING);
          if (xIn && Math.abs(cz0 - o.z1) < 0.01) soup.quad('plaster', c.id, [[cx1, cy0, cz0], [cx0, cy0, cz0], [cx0, cy1, cz0], [cx1, cy1, cz0]], [0, 0, -1], CEILING);
        }
      } else if (c.kind === 'partition') {
        const roofTop = plan.storeys.roof;
        if (c.y - c.hy > roofTop + 2) {
          // The bulkhead's cap: plaster under and round the edge, a concrete deck on top.
          soup.box('plaster', c.id, WORLD, cx0, cy0, cz0, cx1, cy1, cz1, BULKHEAD_PAINT, 'py');
          soup.box('concrete', c.id, WORLD, cx0, cy0, cz0, cx1, cy1, cz1, lin(0x9c9a95), 'pznzpxnxny');
        } else if (c.y - c.hy >= roofTop - 0.01) {
          // A bulkhead wall on the roof: plaster all round.
          soup.box('plaster', c.id, WORLD, cx0, cy0, cz0, cx1, cy1, cz1, BULKHEAD_PAINT, 'ny');
        } else {
          // Plaster all round (the top and bottom meet a slab); a skirting along the foot of each face.
          soup.box('plaster', c.id, WORLD, cx0, cy0 - SEAM, cz0, cx1, cy1 + SEAM, cz1, wall(c.storey), 'pyny');
          const t = PARTITION_THICKNESS / 2 + 0.012;
          const skirt = lin(0xe9e4da);
          if (c.y - c.hy < plan.levels[c.storey]!.floor + 0.05) {
            if (c.hx > c.hz) soup.box('paint', c.id, WORLD, cx0, cy0, c.z - t, cx1, cy0 + 0.1, c.z + t, skirt, 'pxnxny');
            else soup.box('paint', c.id, WORLD, c.x - t, cy0, cz0, c.x + t, cy0 + 0.1, cz1, skirt, 'pznzny');
          }
        }
      }
    }
    const owners = furnitureOwners(plan, mine);
    const rng = createRng(plan.building.x * 7919 + plan.building.z * 104729);
    plan.furniture.forEach((f, i) => furniture(soup, f, owners[i]! < 0 ? fixed(f.storey) : owners[i]!, rng));
  }
  return soup.build();
}

/** Interior walls run this far into the slab above and the floor below, so no daylight shows at the joint. */
const SEAM = 0.06;

const PRODUCTS = [0xd94f3d, 0xf2c14e, 0x3d7dd9, 0x5aa65a, 0xf0efe9, 0xe58a3a, 0x8b4fb0, 0x2f2f2f];

/** One piece of furniture, from boxes and prisms in its own frame (x across, z out of its front, y up from the floor). */
function furniture(soup: Soup, f: Furniture, key: number, rng: { next(): number }): void {
  const fr = new Frame(f.x, f.y, f.z, f.yaw);
  const [w, d, h] = [f.w / 2, f.d / 2, f.h];
  const tint = lin(f.tint);
  const dark = lin(0x2a2b2d);
  const steel = lin(0xb8bec2);
  const box = (m: Material, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, rgb: readonly number[], skip = '') => soup.box(m, key, fr, x0, y0, z0, x1, y1, z1, rgb, skip);
  const legs = (top: number, inset: number, size: number, rgb: readonly number[]) => {
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) box('paint', sx * (w - inset) - size, 0, sz * (d - inset) - size, sx * (w - inset) + size, top, sz * (d - inset) + size, rgb, 'pyny');
  };
  const goods = (y: number, depth: number, z0: number, front: 'pz' | 'nz', top: boolean) => {
    // A row of boxed and bottled goods along a shelf. Only the face to the aisle (and the top of the highest row) can be
    // seen: the shelf above covers the tops, the neighbours the sides and the upright the back.
    const skip = ['px', 'nx', 'pz', 'nz', 'py', 'ny'].filter((face) => face !== front && !(top && face === 'py')).join('');
    let x = -w + 0.06;
    while (x < w - 0.12) {
      const gw = 0.1 + rng.next() * 0.16;
      const gh = 0.12 + rng.next() * 0.22;
      if (x + gw > w - 0.04) break;
      if (rng.next() > 0.12) box('paint', x, y, z0, x + gw, y + gh, z0 + depth * (0.6 + rng.next() * 0.35), lin(PRODUCTS[Math.floor(rng.next() * PRODUCTS.length)]!), skip);
      x += gw + 0.02;
    }
  };
  switch (f.kind) {
    case 'counter':
      box('paint', -w, 0.1, -d, w, h - 0.05, d, tint, 'ny');
      box('paint', -w + 0.04, 0, -d + 0.04, w - 0.04, 0.1, d - 0.04, dark, 'pyny');
      box('paint', -w - 0.03, h - 0.05, -d - 0.03, w + 0.03, h, d + 0.03, dark);
      // A till on the counter.
      box('paint', -w + 0.3, h, -0.15, -w + 0.7, h + 0.25, 0.15, dark, 'ny');
      break;
    case 'shelf': {
      box('paint', -w, 0, -d, w, h, -d + 0.03, steel, 'ny');
      for (const sx of [-1, 1]) box('paint', sx * w - (sx > 0 ? 0.04 : 0), 0, -d, sx * w + (sx < 0 ? 0.04 : 0), h, d, steel, 'ny');
      const levels = 5;
      for (let i = 0; i < levels; i++) {
        const y = 0.12 + (i * (h - 0.25)) / (levels - 1);
        box('paint', -w + 0.04, y - 0.025, -d + 0.03, w - 0.04, y, d, steel);
        if (i < levels - 1) goods(y, d * 2 - 0.08, -d + 0.05, 'pz', i === levels - 2);
      }
      break;
    }
    case 'shelf-double': {
      box('paint', -0.015, 0, -d + 0.05, 0.015, h, d - 0.05, steel, 'ny');
      box('paint', -w, 0, -0.015, w, h, 0.015, steel, 'ny');
      for (const sx of [-1, 1]) box('paint', sx * w - (sx > 0 ? 0.04 : 0), 0, -d, sx * w + (sx < 0 ? 0.04 : 0), h, d, steel, 'ny');
      for (let i = 0; i < 4; i++) {
        const y = 0.12 + (i * (h - 0.3)) / 3;
        box('paint', -w + 0.04, y - 0.025, -d, w - 0.04, y, d, steel);
        if (i < 3) {
          goods(y, d - 0.06, 0.03, 'pz', i === 2);
          goods(y, d - 0.06, -d + 0.03, 'nz', i === 2);
        }
      }
      break;
    }
    case 'pallet': {
      box('paint', -w, 0, -d, w, 0.14, d, lin(0x9c7b52), 'ny');
      const stacks = Math.max(1, Math.round((h - 0.14) / 0.35));
      for (let i = 0; i < stacks; i++) {
        const y = 0.14 + i * ((h - 0.14) / stacks);
        const inset = 0.02 + rng.next() * 0.04;
        box('paint', -w + inset, y, -d + inset, w - inset, y + (h - 0.14) / stacks - 0.01, d - inset, tint, 'ny');
      }
      break;
    }
    case 'bench':
      box('paint', -w, h - 0.06, -d, w, h, d, lin(0x8b6a4a));
      legs(h - 0.06, 0.06, 0.035, dark);
      box('paint', -w + 0.08, 0.15, -d + 0.08, w - 0.08, 0.18, d - 0.08, tint);
      // A vice at one end and a toolbox at the other.
      box('paint', w - 0.35, h, d - 0.25, w - 0.1, h + 0.16, d - 0.02, lin(0x2d4f7a), 'ny');
      box('paint', -w + 0.1, h, -0.15, -w + 0.6, h + 0.22, 0.15, lin(0xb3392f), 'ny');
      break;
    case 'cabinet': {
      box('paint', -w, 0.06, -d, w, h, d, tint, 'ny');
      box('paint', -w + 0.03, 0, -d + 0.03, w - 0.03, 0.06, d - 0.03, dark, 'pyny');
      for (let y = 0.2; y < h - 0.1; y += 0.22) box('paint', -w + 0.08, y, d, w - 0.08, y + 0.025, d + 0.02, steel, 'ny');
      break;
    }
    case 'drums':
      for (const sx of [-1, 1]) soup.prism('paint', key, fr, sx * (w / 2), 0, Math.min(w / 2, d) - 0.02, 0, h, tint, 10);
      break;
    case 'tyres':
      for (let i = 0; i < 4; i++) soup.prism('paint', key, fr, 0, 0, Math.min(w, d) - 0.02, i * (h / 4), (i + 1) * (h / 4) - 0.02, tint, 12);
      break;
    case 'sofa': {
      const seat = 0.42;
      box('paint', -w, 0.08, -d, w, seat, d, tint, 'ny');
      box('paint', -w, 0, -d + 0.05, w, 0.08, d - 0.05, dark, 'pyny');
      box('paint', -w, seat, -d, w, h, -d + 0.22, tint, 'ny');
      for (const sx of [-1, 1]) box('paint', sx > 0 ? w - 0.2 : -w, seat, -d + 0.22, sx > 0 ? w : -w + 0.2, seat + 0.2, d, tint, 'ny');
      // Seat cushions.
      const n = 3;
      const span = (2 * w - 0.4) / n;
      for (let i = 0; i < n; i++) box('paint', -w + 0.2 + i * span + 0.01, seat, -d + 0.22, -w + 0.2 + (i + 1) * span - 0.01, seat + 0.1, d - 0.02, tint, 'ny');
      break;
    }
    case 'armchair': {
      const seat = 0.42;
      box('paint', -w, 0.08, -d, w, seat, d, tint, 'ny');
      box('paint', -w, seat, -d, w, h, -d + 0.2, tint, 'ny');
      for (const sx of [-1, 1]) box('paint', sx > 0 ? w - 0.17 : -w, seat, -d + 0.2, sx > 0 ? w : -w + 0.17, seat + 0.2, d, tint, 'ny');
      box('paint', -w + 0.17, seat, -d + 0.2, w - 0.17, seat + 0.1, d - 0.02, tint, 'ny');
      break;
    }
    case 'tv':
      box('paint', -w, 0, -d, w, h, d, tint, 'ny');
      box('paint', -w + 0.15, h, -0.04, w - 0.15, h + 0.75, 0.0, dark, 'ny');
      box('paint', -0.15, h, -0.12, 0.15, h + 0.03, 0.08, dark, 'ny');
      break;
    case 'coffee-table':
    case 'dining':
      box('paint', -w, h - 0.04, -d, w, h, d, tint);
      legs(h - 0.04, 0.06, 0.03, tint);
      break;
    case 'chair':
      box('paint', -w, 0.43, -d, w, 0.47, d, tint);
      box('paint', -w, 0.47, -d, w, h, -d + 0.04, tint);
      legs(0.43, 0.03, 0.018, tint);
      break;
    case 'rug':
      soup.quad('paint', key, [fr.point(-w, 0.02, d), fr.point(w, 0.02, d), fr.point(w, 0.02, -d), fr.point(-w, 0.02, -d)], [0, 1, 0], tint);
      break;
    case 'kitchen':
      box('paint', -w, 0.1, -d, w, h - 0.04, d, tint, 'ny');
      box('paint', -w + 0.02, 0, -d, w - 0.02, 0.1, d - 0.05, dark, 'pyny');
      box('paint', -w - 0.01, h - 0.04, -d, w + 0.01, h, d + 0.02, lin(0x3b3a38));
      // Doors, a sink and a hob.
      for (let x = -w + 0.6; x < w - 0.1; x += 0.6) box('paint', x - 0.006, 0.14, d, x + 0.006, h - 0.08, d + 0.005, lin(0x9a968c), 'ny');
      box('paint', -w + 0.3, h, -0.22, -w + 0.9, h + 0.005, 0.2, steel, 'ny');
      box('paint', w - 0.9, h, -0.22, w - 0.3, h + 0.008, 0.2, dark, 'ny');
      box('tile', -w, h, -d, w, h + 0.55, -d + 0.01, WHITE, 'ny');
      break;
    case 'fridge':
      box('paint', -w, 0, -d, w, h, d, tint, 'ny');
      box('paint', -w + 0.04, h * 0.62, d, w - 0.04, h * 0.62 + 0.01, d + 0.01, steel, 'ny');
      box('paint', w - 0.12, h * 0.68, d, w - 0.09, h * 0.88, d + 0.04, steel, 'ny');
      break;
    case 'bed': {
      const head = -d;
      box('paint', -w, 0, head + 0.06, w, 0.3, d, lin(0x6e5038), 'ny');
      box('paint', -w + 0.03, 0.3, head + 0.08, w - 0.03, h - 0.04, d - 0.03, lin(0xf2efe9), 'ny');
      // Duvet over the foot two thirds, pillows at the head.
      box('paint', -w - 0.01, h - 0.08, head + 0.7, w + 0.01, h, d + 0.01, tint, 'ny');
      box('paint', -w - 0.01, 0.38, d - 0.005, w + 0.01, h - 0.08, d + 0.01, tint, 'ny');
      for (const sx of [-1, 1]) box('paint', sx * 0.38 - 0.3, h - 0.04, head + 0.15, sx * 0.38 + 0.3, h + 0.1, head + 0.55, lin(0xffffff), 'ny');
      box('paint', -w, 0, head, w, 1.05, head + 0.06, lin(0x6e5038), 'ny');
      break;
    }
    case 'nightstand':
      box('paint', -w, 0, -d, w, h, d, tint, 'ny');
      box('paint', -w + 0.03, h * 0.55, d, w - 0.03, h * 0.55 + 0.01, d + 0.005, lin(0x3a2c20), 'ny');
      soup.prism('paint', key, fr, 0, 0, 0.07, h, h + 0.3, lin(0xe8dcc0), 8);
      break;
    case 'wardrobe':
      box('paint', -w, 0, -d, w, h, d, tint, 'ny');
      box('paint', -0.006, 0.05, d, 0.006, h - 0.05, d + 0.005, lin(0x3a2c20), 'ny');
      for (const sx of [-1, 1]) box('paint', sx * 0.06 - 0.01, h * 0.45, d, sx * 0.06 + 0.01, h * 0.6, d + 0.03, steel, 'ny');
      break;
    case 'desk':
      box('paint', -w, h - 0.04, -d, w, h, d, tint);
      for (const sx of [-1, 1]) box('paint', sx > 0 ? w - 0.04 : -w, 0, -d + 0.02, sx > 0 ? w : -w + 0.04, h - 0.04, d - 0.02, tint, 'ny');
      box('paint', -0.3, h + 0.08, -d + 0.1, 0.3, h + 0.45, -d + 0.13, dark, 'ny');
      box('paint', -0.04, h, -d + 0.12, 0.04, h + 0.1, -d + 0.2, dark, 'ny');
      box('paint', -0.22, h, -0.02, 0.22, h + 0.02, 0.12, dark, 'ny');
      break;
    case 'filing':
      box('paint', -w, 0, -d, w, h, d, tint, 'ny');
      for (let y = h / 4; y < h - 0.05; y += h / 4) box('paint', -w + 0.03, y - 0.008, d, w - 0.03, y + 0.008, d + 0.005, dark, 'ny');
      break;
    case 'stair':
      // Stone treads and landings: the walking face in tile, plaster under (seen from the flight below).
      soup.quad('tile', key, [fr.point(-w, h, d), fr.point(w, h, d), fr.point(w, h, -d), fr.point(-w, h, -d)], [0, 1, 0], tint);
      box('paint', -w, 0, -d, w, h, d, lin(0xd9d3c8), 'pyny');
      if (f.y > 0.01) box('plaster', -w, 0, -d, w, 0.001, d, CEILING, 'pznzpxnxpy');
      break;
    case 'stair-rail': {
      // Bars in a thin frame, floor to floor: the stairs show through it from the room.
      const long = w >= d;
      const [a, c] = long ? [w, d] : [d, w];
      const bar = 0.012;
      const n = Math.max(2, Math.round((a * 2) / 0.26));
      const metal = lin(0x4f565b);
      const bx = (a0: number, a1: number, y0: number, y1: number): void => {
        // A bar's ends are inside the frame rails above and below it.
        const ends = y0 > 0.01 && y1 < h - 0.01 ? 'pyny' : '';
        if (long) box('paint', a0, y0, -c, a1, y1, c, metal, ends);
        else box('paint', -c, y0, a0, c, y1, a1, metal, ends);
      };
      for (let i = 0; i <= n; i++) {
        const t = -a + bar + (i * (2 * a - 2 * bar)) / n;
        bx(t - bar, t + bar, 0.08, h - 0.06);
      }
      bx(-a, a, 0, 0.08);
      bx(-a, a, h - 0.06, h);
      // A handrail at 0.95 m above the floor, thicker than the bars.
      if (long) box('paint', -a, 0.92, -c - 0.015, a, 0.98, c + 0.015, lin(0x8a6a4a));
      else box('paint', -c - 0.015, 0.92, -a, c + 0.015, 0.98, a, lin(0x8a6a4a));
      break;
    }
    case 'stair-sign': {
      // An exit-style sign: a green panel with a white stair-and-arrow pictogram, hung from the ceiling on two rods,
      // lettering-free (it reads from across the room) and double sided.
      const green = lin(0x14a152);
      const white = lin(0xf6f6f2);
      const top = h - 0.25;
      const bottom = top - 0.5;
      for (const sx of [-1, 1]) box('paint', sx * (w - 0.1) - 0.012, top, -0.012, sx * (w - 0.1) + 0.012, h, 0.012, dark, 'pyny');
      box('paint', -w, bottom, -0.03, w, top, 0.03, green);
      for (const side of [1, -1]) {
        // A rising stair of four steps and an arrow beside it, on both faces.
        const z0 = side * 0.031;
        const z1 = side * 0.034;
        const lo = Math.min(z0, z1);
        const hi = Math.max(z0, z1);
        // The pictogram is a few millimetres proud of the panel: only its outer face shows.
        const only = ['px', 'nx', 'pz', 'nz', 'py', 'ny'].filter((face) => face !== (side > 0 ? 'pz' : 'nz')).join('');
        for (let i = 0; i < 4; i++) {
          const x0 = -w + 0.12 + i * 0.1;
          box('paint', x0, bottom + 0.08, lo, x0 + 0.1, bottom + 0.14 + i * 0.07, hi, white, only);
        }
        const ax = w - 0.3;
        box('paint', ax - 0.018, bottom + 0.08, lo, ax + 0.018, bottom + 0.28, hi, white, only);
        // The arrowhead, a triangle facing out of this side.
        const pts = [fr.point(ax - 0.11, bottom + 0.27, z1), fr.point(ax + 0.11, bottom + 0.27, z1), fr.point(ax, bottom + 0.42, z1)];
        const pts4 = side > 0 ? [pts[0]!, pts[1]!, pts[2]!, pts[2]!] : [pts[1]!, pts[0]!, pts[2]!, pts[2]!];
        soup.quad('paint', key, pts4, fr.normal(0, 0, side), white);
      }
      break;
    }
    case 'plant': {
      // A fiddle-leaf fig: a tapered ceramic pot, soil, a thin trunk and a spiral of broad kite leaves, drawn double
      // sided in vertex colour. About 80 triangles, so it reads as a plant across the room without costing a texture.
      const r = Math.min(w, d);
      const pot = rng.next() < 0.5 ? lin(0xd8d2c6) : lin(0x3d4044);
      const potTop = 0.3;
      const rb = r * 0.5;
      const rt = r * 0.72;
      for (let i = 0; i < 8; i++) {
        const a0 = (i / 8) * Math.PI * 2;
        const a1 = ((i + 1) / 8) * Math.PI * 2;
        const am = (a0 + a1) / 2;
        soup.quad('paint', key, [fr.point(Math.cos(a1) * rb, 0, Math.sin(a1) * rb), fr.point(Math.cos(a0) * rb, 0, Math.sin(a0) * rb), fr.point(Math.cos(a0) * rt, potTop, Math.sin(a0) * rt), fr.point(Math.cos(a1) * rt, potTop, Math.sin(a1) * rt)], fr.normal(Math.cos(am) * 0.95, 0.3, Math.sin(am) * 0.95), pot);
      }
      const soil = lin(0x3a2b20);
      const lid = fr.normal(0, 1, 0);
      for (let i = 0; i < 8; i++) {
        const a0 = (i / 8) * Math.PI * 2;
        const a1 = ((i + 1) / 8) * Math.PI * 2;
        soup.quad('paint', key, [fr.point(0, potTop - 0.02, 0), fr.point(Math.cos(a1) * rt, potTop - 0.02, Math.sin(a1) * rt), fr.point(Math.cos(a0) * rt, potTop - 0.02, Math.sin(a0) * rt), fr.point(0, potTop - 0.02, 0)], lid, soil);
      }
      const trunkTop = h * 0.78;
      const bark = lin(0x6b5640);
      soup.prism('paint', key, fr, 0, 0, 0.02, potTop - 0.02, trunkTop, bark, 3, false);
      const leaf = lin(f.tint);
      const LEAVES = 14;
      for (let i = 0; i < LEAVES; i++) {
        const t = i / (LEAVES - 1);
        const y = 0.5 + t * (h - 0.5 - 0.12);
        const yaw = i * 2.399 + rng.next() * 0.5;
        const pitch = 0.5 + (1 - t) * -0.2 + t * 0.55;
        const len = (0.46 - t * 0.14) * (r / 0.25 > 1.4 ? 1.25 : 1);
        const wid = len * 0.52;
        const shade = 0.78 + rng.next() * 0.4;
        const rgb = [leaf[0]! * shade, leaf[1]! * shade, leaf[2]! * shade];
        const cp = Math.cos(pitch);
        const dir = [Math.cos(yaw) * cp, Math.sin(pitch), Math.sin(yaw) * cp];
        const side = [-Math.sin(yaw), 0, Math.cos(yaw)];
        const stem = r * 0.06 * (1 - t);
        const base = [Math.cos(yaw) * stem, y, Math.sin(yaw) * stem];
        const at = (k: number, sk: number, lift = 0): number[] => [base[0]! + dir[0]! * len * k + side[0]! * wid * sk, base[1]! + dir[1]! * len * k + lift, base[2]! + dir[2]! * len * k + side[2]! * wid * sk];
        const pts = [at(0, 0), at(0.5, 0.5, 0.015), at(1, 0, -0.04), at(0.5, -0.5, 0.015)];
        const u = [pts[1]![0]! - pts[0]![0]!, pts[1]![1]! - pts[0]![1]!, pts[1]![2]! - pts[0]![2]!];
        const v = [pts[2]![0]! - pts[0]![0]!, pts[2]![1]! - pts[0]![1]!, pts[2]![2]! - pts[0]![2]!];
        let n = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
        const nl = Math.hypot(n[0]!, n[1]!, n[2]!) || 1;
        n = n.map((c) => c / nl);
        const wp = pts.map((q) => fr.point(q[0]!, q[1]!, q[2]!));
        const wn = fr.normal(n[0]!, n[1]!, n[2]!);
        soup.quad('paint', key, wp, wn, rgb);
        soup.quad('paint', key, [wp[0]!, wp[3]!, wp[2]!, wp[1]!], wn.map((c) => -c), rgb.map((c) => c * 0.85));
      }
      break;
    }
  }
}
