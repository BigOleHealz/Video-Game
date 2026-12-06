import { ceilingOver, createRng, flatStyleOf, furnitureOwners, wallPatches, householdOf, tenantOf, venueOf, PARTITION_THICKNESS, type Chunk, type DestructibleBuilding, type Furniture, type WallPatch } from '@game/shared';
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

type Material = 'plaster' | 'tile' | 'metal' | 'paint' | 'concrete';

/** Soup per material and key, appended to as boxes are added. */
/**
 * Interior parts whose name starts with this hold the home furniture that has a model (homeModelled): the box versions,
 * drawn until VenueProps has the models in place (the skin hides them per building, ChunkSkin.setHomeModels).
 */
export const HOME_PART = 'home:';

class Soup {
  readonly parts = new Map<string, Map<number, number[]>>();
  /** Put in front of every material name while drawing (HOME_PART for modelled home furniture). */
  prefix = '';

  private list(material: Material, key: number): number[] {
    const m = this.prefix + material;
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

  /** A single triangle with a colour at each corner (a leaf's dark base shading to a bright tip), counter-clockwise seen from its normal. */
  tri(m: Material, key: number, pts: number[][], n: number[], cols: readonly (readonly number[])[]): void {
    const list = this.list(m, key);
    const [ax, ay, az] = n.map(Math.abs) as [number, number, number];
    for (let i = 0; i < 3; i++) {
      const p = pts[i]!;
      const uv: [number, number] = ay >= ax && ay >= az ? [p[0]!, p[2]!] : ax >= az ? [p[2]! * -Math.sign(n[0]!), p[1]!] : [p[0]! * Math.sign(n[2]!), p[1]!];
      const c = cols[i]!;
      list.push(p[0]!, p[1]!, p[2]!, n[0]!, n[1]!, n[2]!, uv[0], uv[1], c[0]!, c[1]!, c[2]!);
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
  build(): Map<string, ChunkedPart> {
    const out = new Map<string, ChunkedPart>();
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
// Warm whites, sand, a soft sage and blush: the colours of Miami flats. (A lavender grey read cold and dead indoors.)
const WALL_PAINTS = [0xf0e4cf, 0xe3d0b2, 0xdfe0cf, 0xebd3c3, 0xf3ede2, 0xe8dcbf].map(lin);
/** Floors: a stone tile on shop floors, warm wood tones (on the tile's grain) in homes and offices. */
const SHOP_FLOOR = lin(0xcfc8bb);
const WOOD_FLOORS = [0xa77c56, 0x8f6a4b, 0xb98f63].map(lin);
const CEILING = lin(0xe6e1d8);
/** The roof bulkhead over the stairs. */
const BULKHEAD_PAINT = lin(0xe3ddd0);
const SHOP_USES = new Set(['shop', 'workshop', 'stock']);
/** Rooms with a stone or carpet-tile floor rather than planks. */
const TILED_USES = new Set(['office', 'open-office', 'boardroom', 'lobby', 'kitchen']);
/** Tile colours by room in a storey of mixed rooms: grey carpet tiles in offices, pale stone in kitchens. */
const TILE_TINTS: Partial<Record<string, readonly number[]>> = { office: lin(0xa39a8e), 'open-office': lin(0xa39a8e), boardroom: lin(0x857a6e), kitchen: lin(0xe0d6c4) };

function idHash(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return h;
}

/**
 * Builds a set of walk-in buildings' interiors: the street floor, the slabs' floors and ceilings, the roof deck's
 * ceiling, partition faces, and the furniture, each keyed by its chunk. Pure array maths (no GPU), so it can be tested.
 */
/** Which venue pieces are drawn as models (venue-props.ts) instead of boxes in the room soup. */
export interface Modelled {
  chairs: boolean;
  tills: boolean;
  pool: boolean;
  /** The gun store's long guns on its wall and the guns in its display cases (real weapon models, not tiers that keep boxes). */
  guns?: boolean;
  /** The garage's cars (the traffic sedan model on the lift and in the bay; the lift itself stays in the soup). */
  cars?: boolean;
  /** The boat yard's tender on its cradle (a model; the cradle stays in the soup). */
  boats?: boolean;
  /** Low tier: lean foliage (the lobby plant wall in two-triangle leaves, about a fifth of the triangles). */
  lean?: boolean;
  /** Homes', flats' and lobbies' sofas, armchairs, coffee tables, floor plants and double beds as real models (venue-props.ts). */
  homes?: boolean;
}
export const NO_MODELS: Modelled = { chairs: false, tills: false, pool: false };

/**
 * Whether a piece is drawn as a real model where `Modelled.homes` is on (venue-props.ts HOME_MODELS), so the room soup
 * leaves its box out: sofas, armchairs, coffee tables, floor plants and double beds (twin beds and floor mattresses
 * stay boxes: a double bed squeezed to a single reads wrong).
 */
export function homeModelled(f: Pick<Furniture, 'kind' | 'w' | 'h'>): boolean {
  switch (f.kind) {
    case 'sofa':
    case 'armchair':
    case 'coffee-table':
    case 'plant':
      return true;
    case 'bed':
      return f.w >= 1.3 && f.h >= 0.5;
    default:
      return false;
  }
}

export function buildInteriors(buildings: readonly Pick<DestructibleBuilding, 'plan' | 'index'>[], chunks: readonly Chunk[], modelled: Modelled = NO_MODELS): Map<string, ChunkedPart> {
  const soup = new Soup();
  const lean = modelled.lean === true;
  for (const { plan, index } of buildings) {
    const fixed = (storey: number) => fixedKey(index, storey);
    const id = plan.building.id;
    const mine = chunks.filter((c) => c.building === id);
    const h = idHash(id);
    const wall = (storey: number) => WALL_PAINTS[(h + storey * 3) % WALL_PAINTS.length]!;
    const venue = venueOf(id);
    const home = householdOf(id);
    const flats = tenantOf(plan.building) === 'residential' && plan.building.kind !== 'house';
    const floor = (storey: number) => (storey === 0 && (venue || home) ? lin((venue ?? home)!.floor) : storey > 0 && flats && plan.rooms.some((r) => r.storey === storey && r.use !== 'office') ? lin(flatStyleOf(id, storey).floor) : plan.rooms.some((r) => r.storey === storey && SHOP_USES.has(r.use)) ? SHOP_FLOOR : WOOD_FLOORS[(h + storey) % WOOD_FLOORS.length]!);
    // Homes, flats and the other wood floors are laid in planks (Medium and up); shops, offices and venues keep the stone
    // tile (venues lay their own floors over it: walk-in-venues.ts).
    // A slab tile takes the floor of the room over its middle (a flat's office keeps its tile beside the planked living
    // room); the street floor's single quad is planked only if no room on it is a shop, office or lobby.
    const tiled = (r: { use: string }) => SHOP_USES.has(r.use) || TILED_USES.has(r.use);
    const roomAt = (storey: number, x: number, z: number) => plan.rooms.find((r) => r.storey === storey && x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1);
    const floorQuad = (key: number, storey: number, ax0: number, ax1: number, az0: number, az1: number, y: number) => {
      const whole = key === fixed(storey);
      const at = whole ? undefined : roomAt(storey, (ax0 + ax1) / 2, (az0 + az1) / 2);
      const plank = !lean && !(storey === 0 && venue) && ((storey === 0 && home) || (at ? !tiled(at) : !plan.rooms.some((r) => r.storey === storey && tiled(r))));
      if (plank) planks(soup, key, ax0, ax1, az0, az1, y, floor(storey));
      else soup.quad('tile', key, [[ax0, y, az1], [ax1, y, az1], [ax1, y, az0], [ax0, y, az0]], [0, 1, 0], (at && TILE_TINTS[at.use]) || floor(storey));
    };
    // The street floor, just above the ground.
    const { x0, x1, z0, z1 } = plan.inner;
    if (plan.building.kind !== 'cafe') floorQuad(fixed(0), 0, x0, x1, z0, z1, 0.015);
    for (const c of mine) {
      const [cx0, cx1, cy0, cy1, cz0, cz1] = [c.x - c.hx, c.x + c.hx, c.y - c.hy, c.y + c.hy, c.z - c.hz, c.z + c.hz];
      if (c.kind === 'slab' || c.kind === 'roof') {
        if (c.kind === 'slab') {
          // Tiled floor on top, plaster ceiling under.
          floorQuad(c.id, c.storey, cx0, cx1, cz0, cz1, cy1);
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
    // With the shop models (venue-props.ts), the barber's chairs and the tills on a venue's counters are drawn as models.
    const chairs = modelled.chairs && !!venue;
    const tills = modelled.tills && !!venue;
    const pool = modelled.pool && !!venue;
    const guns = modelled.guns === true && !!venue;
    const cars = modelled.cars === true && !!venue;
    const boats = modelled.boats === true && !!venue;
    plan.furniture.forEach((f, i) => {
      if (chairs && f.storey === 0 && f.kind === 'barber-chair') return;
      if (pool && f.storey === 0 && f.kind === 'pool-table') return;
      if (cars && f.storey === 0 && f.kind === 'car-shell') return;
      // With the home models, those pieces' boxes go in their own parts: drawn from afar, hidden once the models load.
      soup.prefix = modelled.homes && homeModelled(f) ? HOME_PART : '';
      // Wall paint is cut along the panels behind it, and string lights along the ceiling tiles over them, so a blast
      // takes off only the part whose wall or ceiling fell (docs/DESTRUCTION.md).
      const split: Split = {};
      if (f.kind === 'lining') split.patches = wallPatches(f, mine);
      if (f.kind === 'string-lights') split.ceiling = (x, z) => ceilingOver(mine, f.storey, x, z);
      furniture(soup, f, owners[i]! < 0 ? fixed(f.storey) : owners[i]!, rng, tills && f.storey === 0, split, modelled.lean === true, guns && f.storey === 0, !(f.storey === 0 && ((cars && f.kind === 'car-lift') || (boats && f.kind === 'rib-boat'))));
      soup.prefix = '';
    });
  }
  return soup.build();
}

/** A plank floor's boards: width across the grain, and the shortest and longest board. */
const PLANK = 0.18;
const PLANK_LEN: readonly [number, number] = [1.4, 3.0];

/** A repeatable 0..1 hash of two integers (plank rows and boards laid in world coordinates). */
function hash2(a: number, b: number): number {
  let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * A wood floor over x0..x1, z0..z1 at height y: boards PLANK wide running along x in staggered lengths, each a little
 * lighter or darker, over a dark underlay that shows in the gaps between rows. Rows and joints are laid on a world grid,
 * so a floor cut into slab chunks (each its own key, to fall with its slab) joins up seamlessly across the cuts.
 */
function planks(soup: Soup, key: number, x0: number, x1: number, z0: number, z1: number, y: number, tint: readonly number[]): void {
  const up = [0, 1, 0];
  soup.quad('paint', key, [[x0, y - 0.002, z1], [x1, y - 0.002, z1], [x1, y - 0.002, z0], [x0, y - 0.002, z0]], up, tint.map((c) => c * 0.25));
  for (let row = Math.floor(z0 / PLANK); row * PLANK < z1 - 1e-6; row++) {
    const za = Math.max(z0, row * PLANK + 0.004);
    const zb = Math.min(z1, (row + 1) * PLANK - 0.004);
    if (zb - za < 0.004) continue;
    // Board joints: each placed by its own row and number (so any span of the floor gives the same joints), the rows'
    // joints staggered by the row's own offset.
    const mean = (PLANK_LEN[0] + PLANK_LEN[1]) / 2;
    const shift = hash2(row, 104729) * mean;
    const joint = (n: number) => n * mean + shift + (hash2(row, n) - 0.5) * (PLANK_LEN[1] - PLANK_LEN[0]) * 0.6;
    for (let n = Math.floor((x0 - shift) / mean) - 1; joint(n) < x1; n++) {
      const bx0 = Math.max(x0, joint(n) + 0.004);
      const bx1 = Math.min(x1, joint(n + 1) - 0.004);
      if (bx1 <= bx0) continue;
      const k = 0.84 + hash2(row * 31 + 5, n) * 0.28;
      soup.quad('paint', key, [[bx0, y, zb], [bx1, y, zb], [bx1, y, za], [bx0, y, za]], up, tint.map((c) => c * k));
    }
  }
}

/** Interior walls run this far into the slab above and the floor below, so no daylight shows at the joint. */
const SEAM = 0.06;

/** Accent colours for the wall prints. */
const ART_ACCENTS = [0xe8b04a, 0xe0735a, 0xf2ede2, 0x2f7f8a, 0x1f2f45, 0xc9d6cf];

const BOTTLES = [0x3e7a3a, 0x7a4a1e, 0xd9c79a, 0x2e4e7a, 0xb8c9c4, 0x8a2a2a, 0xc98a3a];
const PRODUCTS = [0xd94f3d, 0xf2c14e, 0x3d7dd9, 0x5aa65a, 0xf0efe9, 0xe58a3a, 0x8b4fb0, 0x2f2f2f];

type Species = { len: readonly [number, number]; ratio: number; mid: number; fold: number; droop: number; greens: readonly (readonly number[])[] };
const linAll = (hexes: number[]): (readonly number[])[] => hexes.map((x) => hexToLinear(x));
/** The plants of a living wall: broad pothos and philodendron, lime and golden pothos, small silver peperomia, ferns. */
const WALL_SPECIES: Record<'deep' | 'mid' | 'lime' | 'silver' | 'fern' | 'vine', Species> = {
  deep: { len: [0.24, 0.34], ratio: 0.8, mid: 0.38, fold: 0.1, droop: 0.12, greens: linAll([0x1d4a27, 0x24582e, 0x2c6330, 0x1a3f24]) },
  mid: { len: [0.17, 0.26], ratio: 0.78, mid: 0.36, fold: 0.1, droop: 0.12, greens: linAll([0x2f6b2e, 0x3a7d34, 0x3f7a38, 0x2a6a3a]) },
  lime: { len: [0.14, 0.22], ratio: 0.82, mid: 0.36, fold: 0.1, droop: 0.1, greens: linAll([0x8fb43a, 0xa7c445, 0x6e9a2f, 0xc2cf55]) },
  silver: { len: [0.08, 0.13], ratio: 0.95, mid: 0.5, fold: 0.14, droop: 0.05, greens: linAll([0x6f9a6a, 0x82a874, 0x58865a, 0x6c9a5a]) },
  fern: { len: [0.34, 0.5], ratio: 0.22, mid: 0.5, fold: 0.08, droop: 0.32, greens: linAll([0x4d8a3a, 0x5f9c45, 0x3f7a35, 0x6aa84a]) },
  vine: { len: [0.09, 0.14], ratio: 0.85, mid: 0.36, fold: 0.1, droop: 0.12, greens: linAll([0x3a7d34, 0x5a9a38, 0x8fb43a, 0x2f6b2e]) },
};

/**
 * A living wall for a corporate lobby: a dark frame with an irrigation pipe along its top, a stone trough of soil at its
 * foot, and a planted face of folded leaves in vertex colour (each leaf is two triangles meeting at the midrib, dark at
 * the base and bright at the tip, so the faces catch the light at different angles). Back layers are big dark leaves,
 * the front ones smaller and lighter in drifts of lime, silver and deep green, with fern fronds breaking the outline and
 * pothos vines hanging free of the wall. About 5 000 triangles for a 5 m wall, no texture, no extra draw.
 */
function livingWall(soup: Soup, key: number, fr: Frame, w: number, d: number, h: number, seed: number, lean = false): void {
  const rng = createRng(seed);
  const frameCol = lin(0x2a2b2d);
  const steel = lin(0xb8bec2);
  const z0 = -d;
  const bez = 0.06;
  const trough = 0.24;
  const top = h - 0.1;
  const box = (m: Material, x0: number, y0: number, za: number, x1: number, y1: number, zb: number, rgb: readonly number[], skip = '') => soup.box(m, key, fr, x0, y0, za, x1, y1, zb, rgb, skip);
  // The back panel (what shows between leaves is a deep shadow green), the frame and the pipe.
  box('paint', -w, trough, z0, w, h, z0 + 0.02, lin(lean ? 0x2c4f30 : 0x1b3320), 'nz');
  for (const sx of [-1, 1]) box('paint', sx > 0 ? w - bez : -w, trough, z0, sx > 0 ? w : -w + bez, h, z0 + 0.22, frameCol, 'nz');
  box('paint', -w, top, z0, w, h, z0 + 0.26, frameCol, 'nz');
  box('metal', -w + bez, top - 0.035, z0 + 0.14, w - bez, top - 0.01, z0 + 0.17, steel, 'nzpy');
  for (let x = -w + 0.3; x < w - 0.2; x += 0.55) box('metal', x - 0.006, top - 0.07, z0 + 0.145, x + 0.006, top - 0.035, z0 + 0.155, steel, 'nzpy');
  // The trough: stone body, a lighter rim and the soil.
  box('paint', -w, 0, z0, w, trough, z0 + 0.34, lin(0x3b3e40), 'nz');
  box('paint', -w - 0.015, trough - 0.01, z0, w + 0.015, trough + 0.025, z0 + 0.36, lin(0x5a5d5f), 'nz');
  box('paint', -w + 0.03, trough + 0.025, z0 + 0.025, w - 0.03, trough + 0.04, z0 + 0.33, lin(0x2b2118), 'nzny');

  const xMin = -w + bez + 0.04;
  const xMax = w - bez - 0.04;
  const yMin = trough + 0.04;
  const yMax = top - 0.04;
  const out = [0, 0, 1];
  const cross = (a: number[], b: number[]): number[] => [a[1]! * b[2]! - a[2]! * b[1]!, a[2]! * b[0]! - a[0]! * b[2]!, a[0]! * b[1]! - a[1]! * b[0]!];
  const norm = (a: number[]): number[] => {
    const l = Math.hypot(a[0]!, a[1]!, a[2]!) || 1;
    return [a[0]! / l, a[1]! / l, a[2]! / l];
  };
  const scale = (c: readonly number[], k: number): number[] => [c[0]! * k, c[1]! * k, c[2]! * k];
  /** One folded leaf from (x, y, z) toward `ang` in the wall plane, lifted `pitch` radians off the wall. */
  const leaf = (x: number, y: number, z: number, ang: number, pitch: number, sp: Species, len: number, green: readonly number[], lift = 1): void => {
    const cp = Math.cos(pitch);
    const dir = norm([Math.cos(ang) * cp, Math.sin(ang) * cp - sp.droop * 0.5, Math.sin(pitch)]);
    let side = norm(cross(dir, out));
    let nrm = norm(cross(side, dir));
    if (nrm[2]! < 0) {
      nrm = nrm.map((c) => -c);
      side = side.map((c) => -c);
    }
    const roll = (rng.next() - 0.5) * 0.9;
    const [cr, sr] = [Math.cos(roll), Math.sin(roll)];
    const s2 = [side[0]! * cr + nrm[0]! * sr, side[1]! * cr + nrm[1]! * sr, side[2]! * cr + nrm[2]! * sr];
    const n2 = [nrm[0]! * cr - side[0]! * sr, nrm[1]! * cr - side[1]! * sr, nrm[2]! * cr - side[2]! * sr];
    const wid = len * sp.ratio;
    const along = (k: number, across: number, tipDrop = 0): number[] => {
      const o = k * len;
      // The blade bows toward its tip and the edges curl back from the midrib: the outline is round, not a kite.
      const curl = across * across * sp.fold * 2;
      return [
        Math.max(-w + bez, Math.min(w - bez, x + dir[0]! * o + s2[0]! * across - n2[0]! * curl)),
        Math.min(top - 0.01, Math.max(trough + 0.03, y + dir[1]! * o + s2[1]! * across - n2[1]! * curl - sp.droop * len * k * k * 0.4 - tipDrop)),
        z + dir[2]! * o * lift + s2[2]! * across - n2[2]! * curl,
      ];
    };
    const m1 = sp.mid * 0.7;
    const m2 = sp.mid + (1 - sp.mid) * 0.45;
    const b = along(0, 0);
    const mid1 = along(m1, 0);
    const mid2 = along(m2, 0);
    const t = along(1, 0);
    const baseC = scale(green, 0.55);
    const tipC = scale(green, 1.25);
    const midC = scale(green, 0.95);
    for (const sgn of [1, -1]) {
      const shade = 0.85 + rng.next() * 0.3;
      if (lean) {
        // Low tier: a plain folded kite, two triangles a leaf.
        const e = along(sp.mid, sgn * wid * 0.5);
        let pts = [b, e, t];
        let cols = [baseC, scale(green, shade), tipC];
        let n = norm(cross([e[0]! - b[0]!, e[1]! - b[1]!, e[2]! - b[2]!], [t[0]! - b[0]!, t[1]! - b[1]!, t[2]! - b[2]!]));
        if (n[2]! < 0) {
          pts = [b, t, e];
          cols = [baseC, tipC, scale(green, shade)];
          n = n.map((c) => -c);
        }
        soup.tri('paint', key, pts.map((q) => fr.point(q[0]!, q[1]!, q[2]!)), fr.normal(n[0]!, n[1]!, n[2]!), cols);
        continue;
      }
      const l1 = along(m1, sgn * wid * 0.42);
      const l2 = along(m2, sgn * wid * 0.4);
      const edge = along(sp.mid, sgn * wid * 0.5);
      const side3: [number[], number[], number[], readonly number[][]][] = [
        [b, l1, mid1, [baseC, scale(green, shade * 0.9), midC]],
        [mid1, edge, l2, [midC, scale(green, shade), scale(green, shade * 1.1)]],
        [mid1, l2, mid2, [midC, scale(green, shade * 1.1), scale(green, 1.1)]],
        [mid2, l2, t, [scale(green, 1.1), scale(green, shade * 1.15), tipC]],
      ];
      for (const [p0, p1, p2, cols0] of side3) {
        let pts = [p0, p1, p2];
        let cols = cols0;
        let n = norm(cross([p1[0]! - p0[0]!, p1[1]! - p0[1]!, p1[2]! - p0[2]!], [p2[0]! - p0[0]!, p2[1]! - p0[1]!, p2[2]! - p0[2]!]));
        if (n[2]! < 0) {
          pts = [p0, p2, p1];
          cols = [cols0[0]!, cols0[2]!, cols0[1]!];
          n = n.map((c) => -c);
        }
        soup.tri('paint', key, pts.map((q) => fr.point(q[0]!, q[1]!, q[2]!)), fr.normal(n[0]!, n[1]!, n[2]!), cols);
      }
    }
  };
  const between = (a: number, b: number): number => a + rng.next() * (b - a);
  const pick = <T>(list: readonly T[]): T => list[Math.floor(rng.next() * list.length)]!;
  /** Drifts: a smooth field over the wall that picks which plant a spot belongs to. */
  const drift = (x: number, y: number): number => Math.sin(x * 1.9 + y * 0.8) + Math.sin(y * 2.6 - x * 0.7 + 1.3) + Math.sin((x + y) * 1.1 - 2.0);

  // Layers, back to front: big dark leaves first, then mid greens, then the lighter planting.
  const layers = [
    { z: 0.04, spacing: 0.27, pitch: [0.35, 0.8], species: () => WALL_SPECIES.deep },
    { z: 0.1, spacing: 0.23, pitch: [0.5, 1.0], species: () => WALL_SPECIES.mid },
    { z: 0.17, spacing: 0.24, pitch: [0.55, 1.1], species: (f: number) => (f > 0.9 ? WALL_SPECIES.lime : f < -1.0 ? WALL_SPECIES.silver : rng.next() < 0.5 ? WALL_SPECIES.mid : WALL_SPECIES.deep) },
    { z: 0.23, spacing: 0.36, pitch: [0.6, 1.2], species: (f: number) => (f > 0.4 ? WALL_SPECIES.lime : f < -0.6 ? WALL_SPECIES.silver : WALL_SPECIES.mid) },
  ];
  // Low tier: two coarse layers of bigger leaves (about a fifth of the triangles), the dark back panel does the rest.
  const drawn = lean ? [{ ...layers[0]!, spacing: 0.4 }, { ...layers[1]!, spacing: 0.34 }, { ...layers[2]!, spacing: 0.34 }] : layers;
  for (const layer of drawn) {
    for (let y = yMin; y < yMax + layer.spacing * 0.5; y += layer.spacing) {
      for (let x = xMin; x < xMax + layer.spacing * 0.5; x += layer.spacing) {
        const px = Math.min(xMax, Math.max(xMin, x + (rng.next() - 0.5) * layer.spacing));
        const py = Math.min(yMax, Math.max(yMin, y + (rng.next() - 0.5) * layer.spacing));
        const sp = layer.species(drift(px, py));
        const len = between(sp.len[0], sp.len[1]) * (lean ? 1.7 : 1.3);
        // Leaves point mostly downward and out, as they hang off a wall, with a wide scatter.
        const ang = -Math.PI / 2 + (rng.next() + rng.next() - 1) * 2.3;
        leaf(px, py, z0 + layer.z + rng.next() * 0.03, ang, between(layer.pitch[0]!, layer.pitch[1]!), sp, len, pick(sp.greens));
      }
    }
  }
  // Fern fronds in fans, breaking the flat outline.
  const ferns = lean ? Math.max(2, Math.round(w * 0.8)) : Math.max(3, Math.round(w * 1.6));
  for (let i = 0; i < ferns; i++) {
    const fx = between(xMin + 0.2, xMax - 0.2);
    const fy = between(yMin + 0.5, yMax - 0.15);
    const base = -Math.PI / 2 + (rng.next() - 0.5) * 0.6;
    for (let k = lean ? -1 : -2; k <= (lean ? 1 : 2); k++) leaf(fx, fy, z0 + 0.2 + rng.next() * 0.05, base + k * 0.42, between(0.5, 0.9), WALL_SPECIES.fern, between(...WALL_SPECIES.fern.len), pick(WALL_SPECIES.fern.greens));
  }
  // Pothos vines hanging free of the wall from the pipe and from mid-height.
  const vineCol = lin(0x24331f);
  const vines = lean ? Math.max(3, Math.round(w * 1.2)) : Math.max(4, Math.round(w * 2.6));
  for (let i = 0; i < vines; i++) {
    const vx = between(xMin + 0.1, xMax - 0.1);
    const startY = rng.next() < 0.65 ? top - 0.08 : between(yMin + 1.0, yMax - 0.4);
    const length = Math.min(startY - yMin + 0.1, between(0.7, 2.0));
    const vz = z0 + 0.27 + rng.next() * 0.04;
    const sway = (rng.next() - 0.5) * 0.25;
    const at = (t: number): number[] => [vx + sway * t + Math.sin(t * 5 + i) * 0.02, startY - length * t, vz + t * 0.02];
    const SEG = Math.max(4, Math.round(length / 0.1));
    for (let s = 0; s < SEG; s++) {
      const a = at(s / SEG);
      const b = at((s + 1) / SEG);
      const wd = 0.007;
      soup.quad('paint', key, [fr.point(a[0]! - wd, a[1]!, a[2]!), fr.point(a[0]! + wd, a[1]!, a[2]!), fr.point(b[0]! + wd, b[1]!, b[2]!), fr.point(b[0]! - wd, b[1]!, b[2]!)].reverse(), fr.normal(0, 0, 1), vineCol);
      // A leaf on alternate sides at each node, pointing out and down.
      const side = s % 2 === 0 ? 1 : -1;
      if (lean && s % 2 === 1) continue;
      leaf(a[0]!, a[1]!, a[2]! + 0.005, -Math.PI / 2 + side * between(0.7, 1.3), between(0.5, 0.9), WALL_SPECIES.vine, between(...WALL_SPECIES.vine.len) * (1 - 0.4 * (s / SEG)), pick(WALL_SPECIES.vine.greens), 0.8);
    }
  }
}

/** One piece of furniture, from boxes and prisms in its own frame (x across, z out of its front, y up from the floor). */
/** How a piece spread over several chunks is cut: wall patches (a lining), or the ceiling tile over a point (world x, z). */
interface Split {
  patches?: WallPatch[];
  ceiling?: (x: number, z: number) => number;
}

function furniture(soup: Soup, f: Furniture, key: number, rng: { next(): number }, till = false, split: Split = {}, lean = false, guns = false, car = true): void {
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
      // A till on the counter (a model in a venue: venue-props.ts).
      if (!till) box('paint', -w + 0.3, h, -0.15, -w + 0.7, h + 0.25, 0.15, dark, 'ny');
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
    case 'desk': {
      box('paint', -w, h - 0.04, -d, w, h, d, tint);
      for (const sx of [-1, 1]) box('paint', sx > 0 ? w - 0.04 : -w, 0, -d + 0.02, sx > 0 ? w : -w + 0.04, h - 0.04, d - 0.02, tint, 'ny');
      // A modesty panel, a drawer pedestal, the monitor on its stand with a lit screen, a keyboard, a mouse.
      box('paint', -w + 0.04, 0.3, -d + 0.03, w - 0.04, h - 0.04, -d + 0.05, tint, 'ny');
      box('paint', w - 0.46, 0, -d + 0.08, w - 0.06, h - 0.05, d - 0.08, tint, 'ny');
      for (const y of [0.2, 0.42, 0.62]) box('metal', w - 0.32, y, d - 0.08, w - 0.2, y + 0.015, d - 0.07, steel, 'ny');
      box('paint', -0.3, h + 0.08, -d + 0.1, 0.3, h + 0.45, -d + 0.13, dark, 'ny');
      box('paint', -0.28, h + 0.1, -d + 0.13, 0.28, h + 0.43, -d + 0.131, lin(0x2c4a66), 'pzny');
      box('paint', -0.04, h, -d + 0.12, 0.04, h + 0.1, -d + 0.2, dark, 'ny');
      box('paint', -0.12, h, -d + 0.1, 0.12, h + 0.012, -d + 0.26, dark, 'ny');
      box('paint', -0.22, h, -0.02, 0.22, h + 0.02, 0.12, dark, 'ny');
      box('paint', 0.3, h, 0.0, 0.36, h + 0.02, 0.09, dark, 'ny');
      // Papers or a mug, by the building's seed.
      if (rng.next() < 0.6) box('paint', -w + 0.12, h, -0.1, -w + 0.42, h + 0.025, 0.12, WHITE, 'ny');
      if (rng.next() < 0.5) soup.prism('paint', key, fr, -w + 0.55, 0.15, 0.04, h, h + 0.1, lin([0xe9e4d6, 0xc9402e, 0x2f5d8a][Math.floor(rng.next() * 3)]!), 6);
      break;
    }
    case 'office-chair': {
      // A swivel chair: a five-point base on a gas column, a padded seat, a mesh back on a spine, armrests.
      const c = 0.025;
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        const ex = Math.cos(a) * 0.27;
        const ez = Math.sin(a) * 0.27;
        const nx = -Math.sin(a) * c;
        const nz = Math.cos(a) * c;
        soup.quad('metal', key, [fr.point(nx, 0.07, nz), fr.point(ex + nx, 0.05, ez + nz), fr.point(ex - nx, 0.05, ez - nz), fr.point(-nx, 0.07, -nz)], fr.normal(0, 1, 0), dark);
        box('paint', ex - 0.025, 0, ez - 0.025, ex + 0.025, 0.05, ez + 0.025, dark, 'ny');
      }
      soup.prism('metal', key, fr, 0, 0, 0.025, 0.06, 0.42, steel, 5, false);
      box('paint', -0.24, 0.42, -0.22, 0.24, 0.5, 0.24, tint);
      box('paint', -0.035, 0.42, -0.26, 0.035, 0.6, -0.22, dark, 'ny');
      box('paint', -0.22, 0.58, -0.28, 0.22, h, -0.24, tint);
      for (const sx of [-1, 1]) {
        box('paint', sx * 0.24 - 0.015, 0.5, -0.05, sx * 0.24 + 0.015, 0.66, -0.01, dark, 'ny');
        box('paint', sx * 0.24 - 0.03, 0.66, -0.16, sx * 0.24 + 0.03, 0.69, 0.12, dark);
      }
      break;
    }
    case 'whiteboard': {
      // A whiteboard on the wall: an aluminium frame, the white face with a few marker lines, a pen tray along the bottom.
      box('metal', -w, 0, -d, w, h, d - 0.01, steel, 'ny');
      box('paint', -w + 0.03, 0.03, d - 0.01, w - 0.03, h - 0.03, d, lin(0xf6f7f4), 'ny');
      const ink = [0x2f5d8a, 0xc9402e, 0x2a2b2d];
      let y = h - 0.15;
      while (y > 0.2) {
        const x0 = -w + 0.12 + rng.next() * 0.2;
        const len = (w * 2 - 0.4) * (0.25 + rng.next() * 0.55);
        box('paint', x0, y, d, x0 + len, y + 0.012, d + 0.002, lin(ink[Math.floor(rng.next() * ink.length)]!), 'ny');
        y -= 0.09 + rng.next() * 0.1;
      }
      box('metal', -w * 0.7, -0.04, d - 0.02, w * 0.7, -0.01, d + 0.06, steel);
      break;
    }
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
    case 'door-frame': {
      // The bulkhead doorway's steel frame: two jambs and a head round the opening, through the wall's thickness.
      const j = 0.06;
      box('paint', -w, 0, -d, -w + j, h, d, tint, 'ny');
      box('paint', w - j, 0, -d, w, h, d, tint, 'ny');
      box('paint', -w + j, h - j, -d, w - j, h, d, tint, 'pxnx');
      break;
    }
    case 'door-leaf': {
      // A painted steel door standing open against the wall: a kick plate, a lever handle and a closer arm.
      box('paint', -w, 0, -d, w, h, d, tint, 'ny');
      box('paint', -w + 0.04, 0.02, d, w - 0.04, 0.28, d + 0.004, steel, 'ny');
      const hx = -w + 0.09;
      box('paint', hx - 0.02, 1.0, d, hx + 0.02, 1.08, d + 0.03, steel);
      box('paint', hx - 0.02, 1.03, d + 0.03, hx + 0.12, 1.05, d + 0.05, steel);
      box('paint', w - 0.36, h - 0.12, d, w - 0.06, h - 0.06, d + 0.05, dark);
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
    case 'bar-counter': {
      // A panelled bar front with a brass foot rail, a thick top overhanging the guest side, and taps on it.
      box('paint', -w, 0.1, -d, w, h - 0.06, d, tint, 'ny');
      box('paint', -w + 0.04, 0, -d + 0.04, w - 0.04, 0.1, d - 0.04, dark, 'pyny');
      for (let x = -w + 0.6; x < w - 0.3; x += 0.6) box('paint', x - 0.02, 0.18, d, x + 0.02, h - 0.14, d + 0.02, lin(0x4a3220), 'ny');
      box('paint', -w - 0.04, h - 0.06, -d - 0.02, w + 0.04, h, d + 0.12, lin(0x3b2615));
      box('metal', -w, 0.2, d + 0.16, w, 0.25, d + 0.21, lin(0xc9a54a));
      for (let x = -w + 1.2; x < w - 0.8; x += 2.6) {
        box('metal', x - 0.25, h, -0.1, x + 0.25, h + 0.06, 0.0, lin(0xc9a54a), 'ny');
        for (let k = 0; k < 4; k++) box('metal', x - 0.2 + k * 0.13, h + 0.06, -0.06, x - 0.17 + k * 0.13, h + 0.32, -0.03, lin(0xd8d0bc), 'ny');
      }
      break;
    }
    case 'back-bar': {
      // Fridges under a counter, a mirror panel, and two glass shelves of bottles over it.
      box('paint', -w, 0, -d, w, 0.95, d, tint, 'ny');
      box('paint', -w, 0.95, -d, w, 1.0, d + 0.02, lin(0x3b2615));
      for (let x = -w + 0.05; x < w - 0.6; x += 0.9) box('paint', x, 0.12, d, x + 0.85, 0.85, d + 0.01, lin(0x30383c), 'ny');
      box('paint', -w, 1.0, -d, w, h, -d + 0.06, lin(0x9db3b8), 'ny');
      for (const sx of [-1, 1]) box('paint', sx > 0 ? w - 0.06 : -w, 1.0, -d, sx > 0 ? w : -w + 0.06, h, -d + 0.3, tint, 'ny');
      box('paint', -w, h - 0.08, -d, w, h, -d + 0.32, tint);
      for (const y of [1.35, 1.8]) {
        box('paint', -w + 0.06, y - 0.02, -d + 0.06, w - 0.06, y, -d + 0.28, lin(0xd9e4e6));
        let x = -w + 0.1;
        while (x < w - 0.12) {
          const bw = 0.06 + rng.next() * 0.04;
          const bh = 0.22 + rng.next() * 0.12;
          // A round bottle (six sides) with a shoulder and a neck, so a shelf reads as liquor, not books.
          const rgb = lin(BOTTLES[Math.floor(rng.next() * BOTTLES.length)]!);
          const r = bw / 2;
          const cx = x + r;
          const cz = -d + 0.12 + r;
          soup.prism('paint', key, fr, cx, cz, r, y, y + bh * 0.68, rgb, 6);
          soup.prism('paint', key, fr, cx, cz, r * 0.38, y + bh * 0.68, y + bh, rgb, 5);
          x += bw + 0.03 + rng.next() * 0.04;
        }
      }
      break;
    }
    case 'stool': {
      // Kept cheap (the diner's row is in view of the spawn): a seat, a post and a foot ring.
      soup.prism('paint', key, fr, 0, 0, Math.min(w, d) * 0.85, h - 0.07, h, tint, 7);
      soup.prism('metal', key, fr, 0, 0, 0.025, 0, h - 0.07, steel, 3, false);
      soup.prism('metal', key, fr, 0, 0, Math.min(w, d) * 0.7, 0.28, 0.3, steel, 6, false);
      break;
    }
    case 'drink-rail':
      // A wide timber ledge on steel brackets, at elbow height, for drinks looking out.
      box('paint', -w, h - 0.05, -d, w, h, d, tint);
      for (const sx of [-0.8, 0, 0.8]) box('metal', sx * w - 0.03, 0, -d + 0.06, sx * w + 0.03, h - 0.05, -d + 0.12, dark, 'pyny');
      box('metal', -w, 0.25, -d + 0.06, w, 0.29, -d + 0.1, dark);
      break;
    case 'high-top':
      soup.prism('paint', key, fr, 0, 0, Math.min(w, d), h - 0.05, h, tint, 10);
      soup.prism('metal', key, fr, 0, 0, 0.04, 0, h - 0.05, dark, 6, false);
      box('metal', -0.25, 0, -0.25, 0.25, 0.03, 0.25, dark, 'ny');
      break;
    case 'pool-table': {
      // Green baize in a dark timber frame with cushions, on four heavy legs; balls racked at one end.
      box('paint', -w, h - 0.18, -d, w, h - 0.06, d, lin(0x3b2615), 'ny');
      box('paint', -w + 0.12, h - 0.06, -d + 0.12, w - 0.12, h - 0.05, d - 0.12, tint, 'ny');
      for (const sz of [-1, 1]) box('paint', -w, h - 0.06, sz > 0 ? d - 0.12 : -d, w, h, sz > 0 ? d : -d + 0.12, lin(0x3b2615), 'ny');
      for (const sx of [-1, 1]) box('paint', sx > 0 ? w - 0.12 : -w, h - 0.06, -d + 0.12, sx > 0 ? w : -w + 0.12, h, d - 0.12, lin(0x3b2615), 'ny');
      legs(h - 0.18, 0.12, 0.07, lin(0x2c1c10));
      const BALL = [0xf2c14e, 0x3d7dd9, 0xd94f3d, 0x8b4fb0, 0xe58a3a, 0x2f8f4f, 0x7a2f22, 0x111111];
      let k = 0;
      for (let row = 0; row < 4; row++) for (let i = 0; i <= row; i++) {
        const bx = w * 0.45 + row * 0.05;
        const bz = (i - row / 2) * 0.058;
        box('paint', bx - 0.028, h - 0.05, bz - 0.028, bx + 0.028, h + 0.006, bz + 0.028, lin(BALL[k++ % BALL.length]!), 'ny');
      }
      box('paint', -w * 0.5 - 0.028, h - 0.05, -0.028, -w * 0.5 + 0.028, h + 0.006, 0.028, WHITE, 'ny');
      break;
    }
    case 'wall-tv':
      // A flat screen on the wall showing a match: a green pitch with a lighter band.
      box('paint', -w, 0, -d, w, h, d, tint, 'ny');
      box('paint', -w + 0.05, 0.05, d, w - 0.05, h - 0.05, d + 0.005, lin(0x2f7a3a), 'ny');
      box('paint', -w + 0.05, h * 0.42, d + 0.005, w - 0.05, h * 0.58, d + 0.008, lin(0x4a9a4f), 'ny');
      box('paint', -w + 0.1, h - 0.16, d + 0.008, -w + 0.5, h - 0.08, d + 0.01, WHITE, 'ny');
      break;
    case 'string-lights': {
      // Strings of warm bulbs swagged across under the ceiling, from the front to the back.
      const bulb = tint;
      const wire = lin(0x1d1d1d);
      const runs = Math.max(2, Math.round((2 * w) / 2.6));
      // Each span goes with the ceiling tile it hangs from.
      const at = (x: number, z: number): number => {
        if (!split.ceiling) return key;
        const p = fr.point(x, 0, z);
        const k = split.ceiling(p[0]!, p[2]!);
        return k < 0 ? key : k;
      };
      for (let r = 0; r < runs; r++) {
        const x = -w + ((r + 0.5) * 2 * w) / runs;
        const n = Math.max(4, Math.round((2 * d) / 0.7));
        for (let i = 0; i < n; i++) {
          const z0 = -d + (i * 2 * d) / n;
          const z1 = -d + ((i + 1) * 2 * d) / n;
          const sag = (z: number) => -0.35 * (1 - ((z / d) ** 2));
          const zm = (z0 + z1) / 2;
          const k = at(x, zm);
          soup.box('paint', k, fr, x - 0.006, sag(z0) - 0.006, z0, x + 0.006, sag(z0) + 0.006, z1, wire, 'pznz');
          soup.box('paint', k, fr, x - 0.035, sag(zm) - 0.1, zm - 0.035, x + 0.035, sag(zm) - 0.03, zm + 0.035, bulb);
        }
      }
      break;
    }
    case 'lining': {
      // Paint or boards over the inside of an outside wall: a vertex-coloured skin a couple of centimetres proud of it,
      // in a patch per wall panel behind it (each goes with its panel).
      const patches = split.patches?.length ? split.patches : [{ owner: key, u0: -w, u1: w, y0: 0, y1: h }];
      for (const p of patches) {
        soup.box('plaster', p.owner, fr, p.u0, p.y0, -d, p.u1, p.y1, d, tint, 'nzny');
        if (h < 1.5 && p.y1 >= h - 0.01) soup.box('paint', p.owner, fr, p.u0, h - 0.03, -d, p.u1, h + 0.03, d + 0.04, lin(0xd8d2c2), 'nz');
      }
      break;
    }
    case 'surfboard': {
      // A board hung flat on the wall: a pointed nose, a rounded tail, a stringer down the middle.
      const t = 0.03;
      const pts = (k: number): [number, number] => {
        const u = -w + (k / 8) * 2 * w;
        const half = h / 2 * Math.sqrt(Math.max(0, 1 - ((u + w * 0.15) / (w * 1.15)) ** 2));
        return [u, half];
      };
      for (let k = 0; k < 8; k++) {
        const [u0, h0] = pts(k);
        const [u1, h1] = pts(k + 1);
        soup.quad('paint', key, [fr.point(u0, h / 2 - h0, d + t), fr.point(u1, h / 2 - h1, d + t), fr.point(u1, h / 2 + h1, d + t), fr.point(u0, h / 2 + h0, d + t)], fr.normal(0, 0, 1), tint);
      }
      box('paint', -w * 0.95, h / 2 - 0.012, d + t, w * 0.95, h / 2 + 0.012, d + t + 0.004, WHITE, 'ny');
      break;
    }
    case 'life-ring': {
      const r0 = Math.min(w, h / 2);
      for (let i = 0; i < 12; i++) {
        const a0 = (i / 12) * Math.PI * 2;
        const a1 = ((i + 1) / 12) * Math.PI * 2;
        const ring = (a: number, r: number) => fr.point(Math.cos(a) * r, h / 2 + Math.sin(a) * r, d);
        soup.quad('paint', key, [ring(a0, r0), ring(a1, r0), ring(a1, r0 * 0.55), ring(a0, r0 * 0.55)], fr.normal(0, 0, 1), i % 3 === 0 ? WHITE : tint);
      }
      break;
    }
    case 'cooler': {
      // A run of glass-door coolers: a steel body, a lit header, three doors of stocked shelves behind glass frames.
      box('paint', -w, 0, -d, w, h, d, lin(0x3a3d40), 'ny');
      box('paint', -w + 0.02, h - 0.28, d, w - 0.02, h - 0.05, d + 0.01, tint, 'ny');
      const doors = 3;
      const dw = (2 * w - 0.08) / doors;
      for (let i = 0; i < doors; i++) {
        const x0 = -w + 0.04 + i * dw;
        box('paint', x0 + 0.03, 0.1, d, x0 + dw - 0.03, h - 0.32, d + 0.005, lin(0x1d2326), 'ny');
        for (let y = 0.25; y < h - 0.5; y += 0.36) {
          let x = x0 + 0.07;
          while (x < x0 + dw - 0.12) {
            const gw = 0.06 + rng.next() * 0.05;
            box('paint', x, y, d + 0.006, x + gw, y + 0.16 + rng.next() * 0.1, d + 0.008, lin(PRODUCTS[Math.floor(rng.next() * PRODUCTS.length)]!), 'nzny');
            x += gw + 0.025;
          }
        }
        box('metal', x0, 0.08, d + 0.01, x0 + 0.03, h - 0.3, d + 0.03, steel);
        box('metal', x0 + dw - 0.08, 0.9, d + 0.03, x0 + dw - 0.06, 1.4, d + 0.06, steel, 'ny');
      }
      break;
    }
    case 'counter-cage': {
      // A counter with a bulletproof cage over it: steel posts and bars from the top to the ceiling of the cage, a slot
      // at the till, the register and a lottery stand on the top.
      const top = 1.0;
      box('paint', -w, 0.1, -d, w, top - 0.04, d, tint, 'ny');
      box('paint', -w + 0.04, 0, -d + 0.04, w - 0.04, 0.1, d - 0.04, dark, 'pyny');
      box('paint', -w - 0.03, top - 0.04, -d - 0.03, w + 0.03, top, d + 0.06, lin(0x5a5550));
      const metal = lin(0x6b7378);
      for (let x = -w; x <= w + 1e-6; x += (2 * w) / Math.max(4, Math.round(w / 0.12))) {
        if (Math.abs(x) < 0.25) continue;
        box('metal', x - 0.012, top, d - 0.04, x + 0.012, h, d - 0.016, metal, 'pyny');
      }
      box('metal', -w, h - 0.05, d - 0.06, w, h, -d, metal);
      box('metal', -w, top + 0.3, d - 0.05, w, top + 0.34, d - 0.01, metal);
      if (!till) {
        box('paint', -0.18, top, -0.15, 0.18, top + 0.22, 0.12, dark, 'ny');
        box('paint', -0.14, top + 0.22, -0.13, 0.14, top + 0.34, -0.11, lin(0x2a5d3a), 'ny');
      }
      box('paint', w - 0.6, top, -0.1, w - 0.15, top + 0.45, 0.2, lin(0xf2c14e), 'ny');
      for (let i = 0; i < 4; i++) box('paint', w - 0.58 + i * 0.11, top + 0.12, 0.2, w - 0.49 + i * 0.11, top + 0.4, 0.205, lin(PRODUCTS[i * 2]!), 'ny');
      break;
    }
    case 'cig-rack': {
      // Overhead cigarette dispensers behind the clerk: rows of packs in a dark case.
      box('paint', -w, 0, -d, w, h, d, tint);
      for (let y = 0.08; y < h - 0.12; y += 0.2) {
        for (let x = -w + 0.05; x < w - 0.08; x += 0.07) box('paint', x, y, d, x + 0.055, y + 0.14, d + 0.005, lin(rng.next() < 0.5 ? 0xf0efe9 : PRODUCTS[Math.floor(rng.next() * 4)]!), 'nzny');
      }
      break;
    }
    case 'atm':
      box('paint', -w, 0, -d, w, h, d, tint, 'ny');
      box('paint', -w + 0.08, h * 0.62, d, w - 0.08, h * 0.88, d + 0.01, lin(0x4aa3d9), 'ny');
      box('paint', -w + 0.12, h * 0.48, d, w - 0.12, h * 0.56, d + 0.12, lin(0x22303c));
      box('paint', -w, h - 0.12, -d, w, h, d + 0.02, lin(0xd94f3d));
      break;
    case 'hot-counter': {
      // A steel counter with a glass hot case of foil trays, a coffee machine and a stack of cups.
      box('paint', -w, 0.08, -d, w, h, d, tint, 'ny');
      box('paint', -w + 0.05, 0, -d + 0.05, w - 0.05, 0.08, d - 0.05, dark, 'pyny');
      box('metal', -w + 0.1, h, -d + 0.05, -w + 1.4, h + 0.4, d - 0.1, lin(0xc8d4d8));
      for (let i = 0; i < 4; i++) box('paint', -w + 0.18 + i * 0.3, h + 0.05, -0.15, -w + 0.42 + i * 0.3, h + 0.12, 0.2, lin([0xc98a3a, 0x8a5a2a, 0xd9b45a, 0x6b3a2a][i]!), 'ny');
      box('paint', w - 0.9, h, -d + 0.08, w - 0.35, h + 0.62, d - 0.2, dark, 'ny');
      box('paint', w - 0.85, h + 0.3, d - 0.2, w - 0.4, h + 0.5, d - 0.19, lin(0xd94f3d), 'ny');
      soup.prism('paint', key, fr, w - 0.15, 0, 0.05, h, h + 0.4, WHITE, 6);
      break;
    }
    case 'news-rack': {
      // A wire rack of three stepped shelves, each with a few stacks of folded papers: off-white with a coloured masthead.
      const wire = lin(0x2f3336);
      for (const sx of [-1, 1]) box('metal', sx * w - 0.02, 0, -d, sx * w + 0.02, h, -d + 0.04, wire, 'ny');
      const MAST = [0xd94f3d, 0x2f5d8a, 0x1f1f1f, 0xe0a33a];
      for (let i = 0; i < 3; i++) {
        const y = 0.2 + i * 0.32;
        const z0 = -d + 0.04 + (2 - i) * 0.12;
        box('metal', -w, y - 0.02, z0, w, y, z0 + 0.14, wire);
        const n = 3;
        for (let k = 0; k < n; k++) {
          const x0 = -w + 0.05 + k * ((2 * w - 0.1) / n);
          const x1 = x0 + (2 * w - 0.1) / n - 0.05;
          const top = y + 0.04 + rng.next() * 0.05;
          box('paint', x0, y, z0 + 0.01, x1, top, z0 + 0.13, lin(0xe9e6dc), 'ny');
          box('paint', x0, top - 0.012, z0 + 0.01, x1, top + 0.002, z0 + 0.06, lin(MAST[(i * n + k) % MAST.length]!), 'ny');
        }
      }
      break;
    }
    case 'ice-chest':
      box('paint', -w, 0, -d, w, h, d, tint, 'ny');
      box('paint', -w + 0.05, h * 0.35, d, w - 0.05, h * 0.75, d + 0.01, lin(0x3d7dd9), 'ny');
      box('paint', -w - 0.02, h - 0.06, -d - 0.02, w + 0.02, h, d + 0.02, lin(0xdfe8ec));
      break;
    case 'flyers': {
      // Flyers taped up inside the glass, facing out, sparse enough to see in past them.
      let x = -w;
      while (x < w - 0.3) {
        x += 0.15 + rng.next() * 0.6;
        if (x > w - 0.25) break;
        const fw = 0.21 + rng.next() * 0.1;
        const fy = rng.next() * (h - 0.4);
        const c = rng.next() < 0.6 ? [0xf5f0e0, 0xf2e27a, 0xf6c4c4, 0xbde3f0][Math.floor(rng.next() * 4)]! : 0xf5f0e0;
        box('paint', x, fy, -d, x + fw, fy + fw * 1.35, d, lin(c), 'pxnxpyny');
        x += fw;
      }
      break;
    }
    case 'floor-boards': {
      // Planks over the whole floor, laid along the room's width, in staggered lengths and slightly different tones,
      // with a dark gap between rows.
      const plank = 0.16;
      const y = 0.035;
      const up = fr.normal(0, 1, 0);
      for (let z = -d; z < d - 1e-6; z += plank) {
        const z1 = Math.min(d, z + plank - 0.008);
        let x = -w - rng.next() * 1.6;
        while (x < w) {
          const len = 1.2 + rng.next() * 1.4;
          const x0 = Math.max(-w, x);
          const x1 = Math.min(w, x + len - 0.01);
          const k = 0.82 + rng.next() * 0.3;
          if (x1 > x0) soup.quad('paint', key, [fr.point(x0, y, z1), fr.point(x1, y, z1), fr.point(x1, y, z), fr.point(x0, y, z)], up, tint.map((c) => c * k));
          x += len;
        }
        soup.quad('paint', key, [fr.point(-w, y - 0.002, Math.min(d, z + plank)), fr.point(w, y - 0.002, Math.min(d, z + plank)), fr.point(w, y - 0.002, z1), fr.point(-w, y - 0.002, z1)], up, lin(0x2a1d12));
      }
      break;
    }
    case 'floor-tile':
    case 'floor-checker': {
      // Black and white vinyl squares, a little scuffed (each square's tone varies).
      const size = 0.6;
      const y = 0.035;
      const up = fr.normal(0, 1, 0);
      const nx = Math.max(1, Math.round((2 * w) / size));
      const nz = Math.max(1, Math.round((2 * d) / size));
      for (let i = 0; i < nx; i++) {
        for (let k = 0; k < nz; k++) {
          const x0 = -w + (i * 2 * w) / nx;
          const x1 = -w + ((i + 1) * 2 * w) / nx;
          const z0 = -d + (k * 2 * d) / nz;
          const z1 = -d + ((k + 1) * 2 * d) / nz;
          const shade = 0.86 + rng.next() * 0.14;
          const base = f.kind === 'floor-tile' ? tint : (i + k) % 2 ? lin(0x3b342e) : tint;
          soup.quad('paint', key, [fr.point(x0, y, z1), fr.point(x1, y, z1), fr.point(x1, y, z0), fr.point(x0, y, z0)], up, base.map((c) => c * shade));
        }
      }
      break;
    }
    case 'range-wall':
      // A painted block wall between the range and the shop, with a dark sound-deadening band at head height on the range side.
      box('plaster', -w, 0, -d, w, h, d, tint, 'ny');
      box('paint', -w, 1.2, -d - 0.01, w, 2.4, -d, lin(0x2f2c29), 'pzny');
      break;
    case 'gun-wall': {
      // Slatwall with rifles and shotguns hung in two rows, pistols in a row of boxes underneath, a sign band on top.
      box('paint', -w, 0, -d, w, h, d - 0.32, tint, 'ny');
      box('paint', -w, 0, d - 0.32, w, 0.9, d, lin(0x2d2a27), 'ny');
      box('paint', -w, h - 0.3, d - 0.32, w, h, d - 0.2, lin(0x9a2a22), 'ny');
      const gun = lin(0x1d1e20);
      const stock = lin(0x5a3a22);
      // With the weapon models (venue-props.ts) the long guns on the wall are real ones; the pistol boxes stay.
      for (const y of guns ? [] : [1.25, 1.8]) {
        for (let x = -w + 0.25; x < w - 0.2; x += 0.32) {
          const wood = rng.next() < 0.4;
          box('paint', x - 0.03, y - 0.42, d - 0.3, x + 0.03, y - 0.1, d - 0.25, wood ? stock : gun, 'nzny');
          box('paint', x - 0.015, y - 0.1, d - 0.3, x + 0.015, y + 0.4, d - 0.26, gun, 'nzny');
        }
      }
      for (let x = -w + 0.15; x < w - 0.3; x += 0.36) box('paint', x, 0.92, d - 0.3, x + 0.22, 1.04, d - 0.22, gun, 'nzny');
      break;
    }
    case 'display-case': {
      // A glass-topped counter: a dark base, a pale lit floor inside under a glass top (drawn as a light frame), handguns on it.
      box('paint', -w, 0, -d, w, 0.7, d, tint, 'ny');
      box('paint', -w + 0.03, 0.7, -d + 0.03, w - 0.03, 0.72, d - 0.03, lin(0xe8e4da), 'ny');
      const frame = lin(0x2f3336);
      for (const sz of [-1, 1]) box('paint', -w, h - 0.03, sz > 0 ? d - 0.025 : -d, w, h, sz > 0 ? d : -d + 0.025, frame);
      for (const sx of [-1, 1]) box('paint', sx > 0 ? w - 0.025 : -w, 0.7, -d, sx > 0 ? w : -w + 0.025, h, d, frame, 'ny');
      if (!guns) for (let x = -w + 0.25; x < w - 0.2; x += 0.35) box('paint', x - 0.09, 0.72, -0.1, x + 0.09, 0.75, 0.04, lin(0x1d1e20), 'ny');
      break;
    }
    case 'range-booth': {
      // A shooting booth: a ledge at waist height with a divider panel each side and a lane number.
      box('paint', -w, 0.95, -d, w, 1.0, d, tint);
      box('paint', -w + 0.05, 0, -d + 0.05, w - 0.05, 0.95, -d + 0.1, lin(0x3a3632), 'ny');
      for (const sx of [-1, 1]) box('paint', sx > 0 ? w - 0.04 : -w, 0, -d - 0.3, sx > 0 ? w : -w + 0.04, h, d, lin(0x8a847a), 'ny');
      box('paint', -0.08, h - 0.25, d - 0.01, 0.08, h - 0.05, d, lin(0xf2c14e), 'ny');
      break;
    }
    case 'target':
      // A paper silhouette target on a hanging rail.
      box('paint', -w, 0, -0.005, w, h, 0.005, tint);
      box('paint', -w * 0.55, h * 0.12, 0.005, w * 0.55, h * 0.72, 0.008, lin(0x1d1e20), 'ny');
      box('paint', -w * 0.25, h * 0.75, 0.005, w * 0.25, h * 0.92, 0.008, lin(0x1d1e20), 'ny');
      box('paint', -w * 0.12, h * 0.4, 0.008, w * 0.12, h * 0.5, 0.011, lin(0xd94f3d), 'ny');
      box('metal', -0.01, h, -0.01, 0.01, h + 1.6, 0.01, dark, 'ny');
      break;
    case 'kiosk':
      // A blood-pressure kiosk: a seat, an arm cuff and a screen on a white body.
      box('paint', -w, 0, -d, w, 0.45, d, lin(0xf2f4f5), 'ny');
      box('paint', -w, 0.45, -d, w, 0.55, d, tint);
      box('paint', -w, 0.55, -d, w, h, -d + 0.15, lin(0xf2f4f5), 'ny');
      box('paint', -0.2, h - 0.35, -d + 0.15, 0.2, h - 0.08, -d + 0.16, lin(0x4aa3d9), 'ny');
      box('paint', w - 0.18, 0.6, -0.2, w - 0.02, 0.85, 0.15, lin(0x2c3e50));
      break;
    case 'board-rack': {
      // Boards standing on their tails in a timber rack, nose up, leaning back against the wall.
      box('paint', -w, 0, -d, w, 0.12, d, tint, 'ny');
      box('paint', -w, h - 0.1, -d, w, h, -d + 0.15, tint);
      const COL = [0xf2efe6, 0x3d9ad9, 0xf2c14e, 0xd94f3d, 0x5aa65a, 0xf0efe9, 0x2f2f2f, 0xe58a3a];
      let i = 0;
      for (let x = -w + 0.18; x < w - 0.15; x += 0.22) {
        const top = h - 0.15 - rng.next() * 0.5;
        const c = lin(COL[i++ % COL.length]!);
        soup.quad('paint', key, [fr.point(x - 0.12, 0.12, d - 0.1), fr.point(x + 0.12, 0.12, d - 0.1), fr.point(x + 0.1, top - 0.2, -d + 0.2), fr.point(x - 0.1, top - 0.2, -d + 0.2)], fr.normal(0, 0.3, 0.95), c);
        soup.quad('paint', key, [fr.point(x - 0.1, top - 0.2, -d + 0.2), fr.point(x + 0.1, top - 0.2, -d + 0.2), fr.point(x, top, -d + 0.15), fr.point(x, top, -d + 0.15)], fr.normal(0, 0.3, 0.95), c);
      }
      break;
    }
    case 'clothes-rail': {
      // A chrome rail on two uprights with a row of hanging clothes (or wetsuits, in the tint).
      for (const sx of [-1, 1]) box('metal', sx * (w - 0.03) - 0.015, 0, -0.015, sx * (w - 0.03) + 0.015, h, 0.015, steel, 'ny');
      box('metal', -w, h - 0.03, -0.015, w, h, 0.015, steel);
      box('metal', -w, 0, -d, w, 0.03, d, steel, 'ny');
      for (let x = -w + 0.12; x < w - 0.1; x += 0.09) {
        const c = rng.next() < 0.6 ? tint : lin(PRODUCTS[Math.floor(rng.next() * PRODUCTS.length)]!);
        const len = 0.7 + rng.next() * 0.35;
        box('paint', x - 0.02, h - 0.05 - len, -0.22, x + 0.02, h - 0.05, 0.22, c, 'ny');
      }
      break;
    }
    case 'spinner':
      // A rotating sunglasses stand: a post and four faces of little dark lenses.
      soup.prism('metal', key, fr, 0, 0, 0.03, 0, h, steel, 4, false);
      soup.prism('paint', key, fr, 0, 0, w * 0.9, 0, 0.06, tint, 8);
      for (let q = 0; q < 4; q++) {
        const t = new Frame(f.x, f.y, f.z, f.yaw + (q * Math.PI) / 2);
        soup.box('paint', key, t, -0.18, 0.7, 0.05, 0.18, h - 0.1, 0.07, lin(0xe8e4da), 'ny');
        for (let y = 0.8; y < h - 0.2; y += 0.14) for (const x of [-0.09, 0.09]) soup.box('paint', key, t, x - 0.06, y, 0.07, x + 0.06, y + 0.04, 0.085, lin(0x111214), 'ny');
      }
      break;
    case 'slushie': {
      // A counter with a two-barrel slushie machine on it: clear bowls of red and blue ice over a steel base.
      box('paint', -w, 0.08, -d, w, h, d, tint, 'ny');
      box('paint', -w + 0.05, 0, -d + 0.05, w - 0.05, 0.08, d - 0.05, dark, 'pyny');
      box('metal', -0.45, h, -d + 0.1, 0.45, h + 0.22, d - 0.15, steel, 'ny');
      for (const [x, c] of [[-0.22, 0xd94f3d], [0.22, 0x3d7dd9]] as const) soup.prism('paint', key, fr, x, 0, 0.17, h + 0.22, h + 0.62, lin(c), 8);
      soup.prism('paint', key, fr, w - 0.2, 0, 0.05, h, h + 0.35, WHITE, 6);
      break;
    }
    case 'barber-chair': {
      // A hydraulic barber chair: a chrome pump base, a padded seat and back, armrests, a footrest.
      soup.prism('metal', key, fr, 0, 0, 0.28, 0, 0.06, steel, 10);
      soup.prism('metal', key, fr, 0, 0, 0.08, 0.06, 0.45, steel, 8, false);
      box('paint', -w + 0.08, 0.45, -d + 0.1, w - 0.08, 0.6, d - 0.1, tint);
      box('paint', -w + 0.08, 0.6, -d + 0.1, w - 0.08, h, -d + 0.22, tint);
      for (const sx of [-1, 1]) box('metal', sx > 0 ? w - 0.1 : -w, 0.68, -d + 0.15, sx > 0 ? w : -w + 0.1, 0.74, d - 0.1, steel);
      box('metal', -0.2, 0.15, d - 0.05, 0.2, 0.18, d + 0.1, steel);
      break;
    }
    case 'mirror':
      // A station: a mirror on the wall over a narrow counter with bottles and a sterilising jar.
      box('paint', -w, 0, -d, w, h - 0.08, d, lin(0x2d2a27), 'ny');
      box('paint', -w, h - 0.08, -d, w, h, d + 0.02, tint);
      // The glass reads as the room behind it: a cool mid grey with a paler diagonal sheen, not a white sheet.
      box('paint', -w + 0.1, h + 0.2, -d, w - 0.1, h + 1.3, -d + 0.03, lin(0x6c7a80), 'ny');
      soup.quad('paint', key, [fr.point(-w + 0.25, h + 0.2, -d + 0.032), fr.point(-w + 0.55, h + 0.2, -d + 0.032), fr.point(-w + 1.0, h + 1.3, -d + 0.032), fr.point(-w + 0.7, h + 1.3, -d + 0.032)], fr.normal(0, 0, 1), lin(0x8d9ba1));
      box('paint', -w + 0.06, h + 0.14, -d, w - 0.06, h + 0.2, -d + 0.05, lin(0x2d2a27));
      box('paint', -w + 0.06, h + 1.3, -d, w - 0.06, h + 1.36, -d + 0.05, lin(0x2d2a27));
      soup.prism('paint', key, fr, -w + 0.3, 0, 0.06, h, h + 0.22, lin(0x3d9ad9), 8);
      for (let i = 0; i < 4; i++) soup.prism('paint', key, fr, 0.1 + i * 0.12, -0.05, 0.03, h, h + 0.16 + (i % 2) * 0.05, lin(PRODUCTS[i]!), 6);
      break;
    case 'barber-pole': {
      // A striped barber pole: red, white and blue bands.
      const bands = 9;
      for (let i = 0; i < bands; i++) soup.prism('paint', key, fr, 0, 0, Math.min(w, d) * 0.6, 0.1 + (i * (h - 0.25)) / bands, 0.1 + ((i + 1) * (h - 0.25)) / bands, lin([0xd94f3d, 0xf6f6f2, 0x2f5d8a][i % 3]!), 10, false);
      soup.prism('metal', key, fr, 0, 0, Math.min(w, d) * 0.75, 0, 0.1, steel, 10);
      soup.prism('metal', key, fr, 0, 0, Math.min(w, d) * 0.75, h - 0.15, h, steel, 10);
      break;
    }
    case 'pawn-wall': {
      // Pegboard with guitars, TVs stacked on shelves, power tools, a sign band.
      box('paint', -w, 0, -d, w, h, -d + 0.04, lin(0xb89b6e), 'ny');
      box('paint', -w, 0, -d + 0.04, w, 0.9, d, tint, 'ny');
      box('paint', -w, h - 0.25, -d + 0.04, w, h, -d + 0.12, lin(0xd8b44a), 'ny');
      const GUITAR = [0xb5562a, 0x1d1e20, 0xd8b44a, 0x8a2a22, 0xf0efe9];
      let x = -w + 0.4;
      let i = 0;
      while (x < -0.3) {
        const c = lin(GUITAR[i++ % GUITAR.length]!);
        box('paint', x - 0.17, 1.15, -d + 0.05, x + 0.17, 1.55, -d + 0.12, c, 'nzny');
        box('paint', x - 0.13, 1.55, -d + 0.05, x + 0.13, 1.8, -d + 0.12, c, 'nzny');
        box('paint', x - 0.025, 1.8, -d + 0.08, x + 0.025, 2.25, -d + 0.11, lin(0x3a2c20), 'nzny');
        x += 0.42;
      }
      for (const y of [0.9, 1.45]) {
        for (let tx = 0.1; tx < w - 0.5; tx += 0.62) {
          box('paint', tx, y, -d + 0.08, tx + 0.55, y + 0.4, d - 0.05, lin(0x1d1e20), 'ny');
          box('paint', tx + 0.04, y + 0.04, d - 0.05, tx + 0.51, y + 0.36, d - 0.045, lin(0x30383c), 'ny');
        }
        box('paint', 0.05, y - 0.03, -d + 0.04, w, y, d, tint);
      }
      break;
    }
    case 'ice-table': {
      // A steel table heaped with crushed ice, whole fish and fillets laid out on it, price tags in the ice.
      box('metal', -w, 0.75, -d, w, h, d, steel);
      legs(0.75, 0.06, 0.03, steel);
      box('paint', -w + 0.04, h, -d + 0.04, w - 0.04, h + 0.08, d - 0.04, lin(0xf2f6f8), 'ny');
      const FISH = [0xb8c4cc, 0xd9826a, 0xc9b8a0, 0x8a9aa6, 0xe8a088];
      for (let x = -w + 0.18; x < w - 0.2; x += 0.24) {
        for (const z of [-d * 0.5, d * 0.3]) {
          // A whole fish on its side in the ice, laid on the slant like a fishmonger's display: a ridged lozenge with a
          // darker back, a forked tail fin and an eye.
          const c = lin(FISH[Math.floor(rng.next() * FISH.length)]!);
          const back = c.map((v) => v * 0.55);
          const y = h + 0.08;
          const turn = (z > 0 ? 0.55 : -0.55) + (rng.next() - 0.5) * 0.2;
          const [ca, sa] = [Math.cos(turn), Math.sin(turn)];
          const at = (u: number, v: number, dy = 0) => fr.point(x + u * ca + v * sa, y + dy, z - u * sa + v * ca);
          const nose = at(0, 0.17);
          const tail = at(0, -0.13);
          const l = at(-0.06, 0.02);
          const r = at(0.06, 0.02);
          const top = at(0, 0.03, 0.055);
          soup.quad('paint', key, [nose, top, l, l], fr.normal(-0.6 * ca, 0.6, 0.6 * sa), c);
          soup.quad('paint', key, [nose, r, top, top], fr.normal(0.6 * ca, 0.6, -0.6 * sa), back);
          soup.quad('paint', key, [tail, l, top, top], fr.normal(-0.6 * ca, 0.6, 0.6 * sa), c);
          soup.quad('paint', key, [tail, top, r, r], fr.normal(0.6 * ca, 0.6, -0.6 * sa), back);
          soup.quad('paint', key, [tail, at(0.055, -0.22, 0.004), at(0, -0.18, 0.004), at(-0.055, -0.22, 0.004)], fr.normal(0, 1, 0), back);
          soup.quad('paint', key, [at(-0.03, 0.115, 0.026), at(-0.03, 0.135, 0.026), at(-0.01, 0.135, 0.03), at(-0.01, 0.115, 0.03)], fr.normal(-0.5, 0.8, 0), lin(0x111214));
        }
        if (rng.next() < 0.35) box('paint', x - 0.04, h + 0.08, d - 0.1, x + 0.04, h + 0.18, d - 0.09, WHITE, 'ny');
      }
      break;
    }
    case 'chest-freezer':
      box('paint', -w, 0, -d, w, h, d, tint, 'ny');
      box('paint', -w + 0.04, h, -d + 0.04, w - 0.04, h + 0.01, d - 0.04, lin(0xa9c4d0), 'ny');
      box('paint', -0.2, h - 0.12, d, 0.2, h - 0.06, d + 0.03, lin(0x2f3336), 'ny');
      break;
    case 'tackle-wall': {
      // Rods standing in a rack, lures and line on pegboard, a shelf of tackle boxes.
      box('paint', -w, 0, -d, w, h, -d + 0.04, lin(0xb89b6e), 'ny');
      box('paint', -w, 0, -d + 0.04, w, 0.8, d, tint, 'ny');
      for (let x = -w + 0.1; x < -0.1; x += 0.11) box('paint', x - 0.008, 0.8, -d + 0.15, x + 0.008, h - 0.05, -d + 0.17, lin(rng.next() < 0.5 ? 0x1d1e20 : 0x8a6a4a), 'nzny');
      for (let y = 1.0; y < h - 0.2; y += 0.25) for (let x = 0.1; x < w - 0.1; x += 0.14) box('paint', x, y, -d + 0.05, x + 0.07, y + 0.14, -d + 0.08, lin(PRODUCTS[Math.floor(rng.next() * PRODUCTS.length)]!), 'nzny');
      for (let x = -w + 0.05; x < w - 0.35; x += 0.4) box('paint', x, 0.8, -d + 0.1, x + 0.35, 0.95, d - 0.05, lin([0x2f6d9a, 0x5aa65a, 0xe58a3a][Math.floor(rng.next() * 3)]!), 'ny');
      break;
    }
    case 'washer':
    case 'dryer': {
      // Front-loading machines: a white cabinet with a round door window (a dryer stacks two), a control strip on top.
      const units = f.kind === 'dryer' ? 2 : 1;
      const uh = h / units;
      box('paint', -w, 0, -d, w, h, d, tint, 'ny');
      for (let u = 0; u < units; u++) {
        const cy = u * uh + uh * 0.45;
        const r = Math.min(w, uh / 2) * 0.62;
        for (let i = 0; i < 10; i++) {
          const a0 = (i / 10) * Math.PI * 2;
          const a1 = ((i + 1) / 10) * Math.PI * 2;
          const p = (a: number, rr: number) => fr.point(Math.cos(a) * rr, cy + Math.sin(a) * rr, d + 0.012);
          soup.quad('paint', key, [p(a0, r), p(a1, r), p(a1, r * 0.75), p(a0, r * 0.75)], fr.normal(0, 0, 1), lin(0x8d969c));
          soup.quad('paint', key, [fr.point(0, cy, d + 0.008), p(a0, r * 0.75), p(a1, r * 0.75), fr.point(0, cy, d + 0.008)], fr.normal(0, 0, 1), lin(0x30383c));
        }
        box('paint', -w + 0.04, (u + 1) * uh - 0.12, d, w - 0.04, (u + 1) * uh - 0.03, d + 0.01, lin(0x30383c), 'ny');
      }
      break;
    }
    case 'laundry-cart': {
      // A wire laundry cart: a chrome basket on four posts and casters, a hanging rail over it, a few clothes inside.
      const base = 0.18;
      const top = h * 0.62;
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) box('metal', sx * w - (sx > 0 ? 0.03 : 0), 0.06, sz * d - (sz > 0 ? 0.03 : 0), sx * w + (sx < 0 ? 0.03 : 0), h, sz * d + (sz < 0 ? 0.03 : 0), steel, 'ny');
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) box('paint', sx * (w - 0.03) - 0.025, 0, sz * (d - 0.03) - 0.025, sx * (w - 0.03) + 0.025, 0.06, sz * (d - 0.03) + 0.025, dark);
      // The basket: a floor and four sides of wire, drawn as see-through grey bands.
      box('metal', -w, base, -d, w, base + 0.02, d, steel, 'ny');
      for (let y = base + 0.1; y < top; y += 0.11) {
        box('metal', -w, y, -d, w, y + 0.012, -d + 0.012, steel, 'ny');
        box('metal', -w, y, d - 0.012, w, y + 0.012, d, steel, 'ny');
        box('metal', -w, y, -d, -w + 0.012, y + 0.012, d, steel, 'ny');
        box('metal', w - 0.012, y, -d, w, y + 0.012, d, steel, 'ny');
      }
      // The rail across the top, along the cart's length.
      box('metal', -0.012, h - 0.03, -d, 0.012, h, d, steel, 'ny');
      // A heap of laundry in the basket.
      const cloth = [0xe9e4d6, 0x5a7fa8, 0xc9564a, 0x7a8a5a];
      for (let i = 0; i < 3; i++) {
        const c = lin(cloth[Math.floor(rng.next() * cloth.length)]!);
        const x0 = -w + 0.05 + rng.next() * (w - 0.1);
        const z0 = -d + 0.05 + rng.next() * (d - 0.1);
        box('paint', x0, base + 0.02, z0, x0 + w * 0.9, base + 0.12 + rng.next() * 0.18, z0 + d * 0.9, c, 'ny');
      }
      break;
    }
    case 'booth': {
      // A diner booth: a table between two high-backed padded benches, its end to the wall.
      const seat = 0.45;
      for (const sz of [-1, 1]) {
        const z0 = sz > 0 ? d - 0.5 : -d;
        const z1 = sz > 0 ? d : -d + 0.5;
        box('paint', -w, 0.05, z0, w, seat, z1, tint, 'ny');
        const b0 = sz > 0 ? d - 0.14 : -d;
        const b1 = sz > 0 ? d : -d + 0.14;
        box('paint', -w, seat, b0, w, h, b1, tint, 'ny');
        box('paint', -w, 0, z0 + 0.02, w, 0.05, z1 - 0.02, dark, 'pyny');
      }
      box('paint', -w + 0.05, 0.72, -d + 0.52, w - 0.05, 0.76, d - 0.52, lin(0xe9e2d0));
      box('metal', -0.04, 0, -0.04, 0.04, 0.72, 0.04, steel, 'pyny');
      break;
    }
    case 'ventanita': {
      // The walk-up coffee window: a sill counter at the glass with an espresso machine, cups and a little sign.
      box('paint', -w, 0.08, -d, w, h, d, tint, 'ny');
      box('paint', -w - 0.02, h - 0.04, -d, w + 0.02, h, d + 0.04, lin(0xe9e2d0));
      box('metal', -0.35, h, -d + 0.05, 0.35, h + 0.42, d - 0.15, steel, 'ny');
      box('paint', -0.3, h + 0.25, d - 0.15, 0.3, h + 0.38, d - 0.14, lin(0xc9402e), 'ny');
      for (let i = 0; i < 5; i++) soup.prism('paint', key, fr, w - 0.15 - i * 0.09, 0.1, 0.03, h, h + 0.06, WHITE, 6);
      break;
    }
    case 'car-shell':
    case 'car-lift': {
      // A saloon from boxes: a body, a glazed cabin, wheels and lamps. On the lift it rides 1.75 m up on the arms of a
      // two-post lift; on the floor its hood stands open over the engine bay.
      const lift = f.kind === 'car-lift';
      const cw = lift ? Math.min(0.92, w - 0.4) : w;
      const cd = lift ? d - 0.1 : d;
      const y0 = lift ? 1.75 : 0;
      const paint = lift ? lin(0x8a8f94) : tint;
      if (lift) {
        for (const sx of [-1, 1]) {
          box('metal', sx > 0 ? w - 0.26 : -w, 0, -0.16, sx > 0 ? w : -w + 0.26, h, 0.16, tint, 'ny');
          box('metal', sx > 0 ? w - 0.34 : -w, 0, -0.3, sx > 0 ? w : -w + 0.34, 0.03, 0.3, steel, 'ny');
          // Two arms from each post, out under the sills.
          for (const sz of [-1, 1]) box('metal', sx > 0 ? cw - 0.25 : -w + 0.26, y0 - 0.12, sz * cd * 0.55 - 0.05, sx > 0 ? w - 0.26 : -cw + 0.25, y0 - 0.04, sz * cd * 0.55 + 0.05, tint);
        }
        // Oil drained into a pan under it.
        box('paint', -0.35, 0, -0.35, 0.35, 0.12, 0.35, lin(0x30383c), 'ny');
      }
      // With the car models (venue-props.ts), the car on the lift is a model: only the lift is drawn here.
      if (!car) break;
      const glass = lin(0x1d2326);
      box('paint', -cw, y0 + 0.28, -cd, cw, y0 + 0.85, cd, paint, lift ? '' : 'ny');
      box('paint', -cw + 0.12, y0 + 0.85, -cd * 0.45, cw - 0.12, y0 + 1.38, cd * 0.3, paint, 'ny');
      box('paint', -cw + 0.1, y0 + 0.92, -cd * 0.4, cw - 0.1, y0 + 1.32, cd * 0.25, glass, 'pznzpyny');
      box('paint', -cw + 0.22, y0 + 0.92, -cd * 0.45 - 0.01, cw - 0.22, y0 + 1.32, cd * 0.3 + 0.01, glass, 'pxnxpyny');
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) box('paint', sx > 0 ? cw - 0.2 : -cw - 0.01, y0, sz * cd * 0.64 - 0.31, sx > 0 ? cw + 0.01 : -cw + 0.2, y0 + 0.62, sz * cd * 0.64 + 0.31, dark);
        box('paint', sx * (cw - 0.3) - 0.16, y0 + 0.6, cd, sx * (cw - 0.3) + 0.16, y0 + 0.72, cd + 0.01, WHITE, 'ny');
        box('paint', sx * (cw - 0.25) - 0.16, y0 + 0.62, -cd - 0.01, sx * (cw - 0.25) + 0.16, y0 + 0.72, -cd, lin(0xb3241e), 'ny');
      }
      if (!lift) {
        // The engine bay under the open hood, propped up at the windscreen.
        box('paint', -cw + 0.1, y0 + 0.85, cd * 0.34, cw - 0.1, y0 + 0.88, cd - 0.08, dark, 'ny');
        box('metal', -0.35, y0 + 0.88, cd * 0.45, 0.35, y0 + 1.05, cd * 0.8, steel, 'ny');
        const a = fr.point(-cw + 0.05, y0 + 0.86, cd * 0.32);
        const b = fr.point(cw - 0.05, y0 + 0.86, cd * 0.32);
        const c = fr.point(cw - 0.05, y0 + 1.75, cd * 0.5);
        const e = fr.point(-cw + 0.05, y0 + 1.75, cd * 0.5);
        soup.quad('paint', key, [a, b, c, e], fr.normal(0, -0.2, 1), tint);
        soup.quad('paint', key, [b, a, e, c], fr.normal(0, 0.2, -1), tint);
      }
      break;
    }
    case 'tool-chest': {
      // A rolling tool chest: drawers in red steel on casters, a top box with its lid.
      box('paint', -w, 0.08, -d, w, h * 0.66, d, tint, 'ny');
      for (let y = 0.2; y < h * 0.62; y += 0.13) box('metal', -w + 0.05, y, d, w - 0.05, y + 0.015, d + 0.012, steel, 'ny');
      box('paint', -w + 0.03, h * 0.66, -d + 0.04, w - 0.03, h - 0.05, d - 0.04, tint, 'ny');
      box('paint', -w + 0.02, h - 0.05, -d + 0.03, w - 0.02, h, d - 0.03, dark, 'ny');
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) box('paint', sx * (w - 0.06) - 0.04, 0, sz * (d - 0.06) - 0.04, sx * (w - 0.06) + 0.04, 0.08, sz * (d - 0.06) + 0.04, dark, 'ny');
      break;
    }
    case 'tyre-rack': {
      // A steel rack of tyres stood on their treads, two tiers.
      for (const sx of [-1, 1]) box('metal', sx > 0 ? w - 0.05 : -w, 0, -d, sx > 0 ? w : -w + 0.05, h, d, tint, 'ny');
      for (const y of [0.1, h / 2]) {
        box('metal', -w, y - 0.04, -d, w, y, d, tint);
        for (let x = -w + 0.08; x + 0.22 < w - 0.05; x += 0.26) box('paint', x, y, -d + 0.04, x + 0.22, y + Math.min(0.68, h / 2 - 0.15), d - 0.04, lin(0x1c1c1c), 'ny');
      }
      break;
    }
    case 'rib-boat': {
      // A rigid inflatable on a yard cradle: two trestles and keel blocks, a white hull under grey tubes that meet at the
      // bow, a centre console with a windscreen, and an outboard on the transom. The bow is +z.
      for (const sz of [-1, 1]) {
        box('metal', -w * 0.8, 0, sz * d * 0.45 - 0.06, w * 0.8, 0.08, sz * d * 0.45 + 0.06, lin(0x3d7dd9), 'ny');
        for (const sx of [-1, 1]) box('metal', sx * w * 0.55 - 0.05, 0.08, sz * d * 0.45 - 0.05, sx * w * 0.55 + 0.05, 0.62, sz * d * 0.45 + 0.05, lin(0x3d7dd9), 'ny');
        box('paint', -0.15, 0, sz * d * 0.3 - 0.15, 0.15, 0.55, sz * d * 0.3 + 0.15, lin(0x6e5038), 'ny');
      }
      // With the boat model (venue-props.ts) only the cradle is drawn here.
      if (!car) break;
      // The hull: a white block from the transom, narrowing in two steps to the bow; the grey tube a U round it.
      const tube = lin(0x4a4f55);
      const bow = d * 0.45;
      box('paint', -w + 0.25, 0.6, -d + 0.3, w - 0.25, 0.95, bow, tint, 'pz');
      box('paint', -w + 0.5, 0.62, bow, w - 0.5, 0.95, bow + (d - bow) * 0.5, tint, 'pz');
      box('paint', -w + 0.8, 0.66, bow + (d - bow) * 0.5, w - 0.8, 0.95, d - 0.15, tint);
      for (const sx of [-1, 1]) {
        box('paint', sx > 0 ? w - 0.38 : -w, 0.75, -d + 0.1, sx > 0 ? w : -w + 0.38, 1.13, bow, tube);
        box('paint', sx > 0 ? w - 0.62 : -w + 0.24, 0.75, bow, sx > 0 ? w - 0.24 : -w + 0.62, 1.13, bow + (d - bow) * 0.55, tube);
      }
      box('paint', -w + 0.5, 0.78, bow + (d - bow) * 0.55, w - 0.5, 1.13, d, tube);
      box('paint', -w + 0.38, 0.95, -d + 0.3, w - 0.38, 0.97, bow, lin(0x6e5038), 'ny');
      box('paint', -0.35, 0.9, -0.3, 0.35, 1.45, 0.25, tint, 'ny');
      box('paint', -0.33, 1.45, 0.05, 0.33, 1.65, 0.1, lin(0x6a7a80), 'ny');
      box('paint', -0.18, 0.55, -d - 0.35, 0.18, 1.45, -d + 0.05, dark);
      box('paint', -0.22, 1.2, -d - 0.4, 0.22, 1.5, -d + 0.1, lin(0x2a2b2d));
      break;
    }
    case 'outboard': {
      // An outboard motor clamped to a wheeled stand: the cowling, its leg down to the propeller.
      box('metal', -w, 0, -0.05, w, 0.06, 0.05, steel, 'ny');
      box('metal', -0.04, 0, -d, 0.04, 0.06, d, steel, 'ny');
      box('metal', -0.03, 0.06, -d + 0.15, 0.03, h - 0.45, -d + 0.21, steel, 'ny');
      box('metal', -0.25, h - 0.5, -d + 0.1, 0.25, h - 0.45, -d + 0.3, steel);
      box('paint', -0.2, h - 0.45, -d + 0.15, 0.2, h, d - 0.1, tint, 'ny');
      box('paint', -0.05, 0.25, 0.0, 0.05, h - 0.45, 0.14, dark, 'ny');
      box('paint', -0.16, 0.18, -0.02, 0.16, 0.42, 0.04, dark, 'ny');
      break;
    }
    case 'bunk-bed': {
      // A kids' bunk: a painted frame, two mattresses, a guard rail on the top bunk and a ladder at the foot.
      const frame = lin(0xece6d8);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) box('paint', sx * w - (sx > 0 ? 0.06 : 0), 0, sz * d - (sz > 0 ? 0.06 : 0), sx * w + (sx < 0 ? 0.06 : 0), h, sz * d + (sz < 0 ? 0.06 : 0), frame, 'ny');
      for (const y of [0.18, h - 0.55]) {
        box('paint', -w + 0.03, y, -d + 0.03, w - 0.03, y + 0.1, d - 0.03, frame);
        box('paint', -w + 0.05, y + 0.1, -d + 0.06, w - 0.05, y + 0.26, d - 0.06, WHITE, 'ny');
        box('paint', -w + 0.04, y + 0.22, -d + 0.6, w - 0.04, y + 0.29, d - 0.05, tint, 'ny');
        box('paint', -w + 0.15, y + 0.26, -d + 0.1, w - 0.15, y + 0.36, -d + 0.45, WHITE, 'ny');
      }
      box('paint', w - 0.05, h - 0.22, -d + 0.06, w, h - 0.14, d * 0.2, frame);
      for (const z of [d * 0.35, d - 0.1]) box('paint', w - 0.03, 0.3, z - 0.02, w + 0.02, h - 0.2, z + 0.02, frame, 'ny');
      for (let y = 0.45; y < h - 0.3; y += 0.28) box('paint', w - 0.02, y, d * 0.35, w + 0.02, y + 0.03, d - 0.1, frame);
      break;
    }
    case 'beanbag': {
      const r = Math.min(w, d);
      soup.prism('paint', key, fr, 0, 0, r * 0.95, 0, h * 0.5, tint, 10);
      soup.prism('paint', key, fr, 0, 0.05, r * 0.8, h * 0.5, h * 0.8, tint, 10);
      soup.prism('paint', key, fr, 0, -0.1, r * 0.5, h * 0.8, h, tint, 8);
      break;
    }
    case 'toys': {
      // Bricks, a toy truck and a ball scattered on the floor.
      for (let i = 0; i < 9; i++) {
        const x = -w + 0.1 + rng.next() * (2 * w - 0.3);
        const z = -d + 0.1 + rng.next() * (2 * d - 0.3);
        const s = 0.06 + rng.next() * 0.12;
        box('paint', x, 0.01, z, x + s, 0.01 + s * (0.6 + rng.next()), z + s, lin(PRODUCTS[Math.floor(rng.next() * PRODUCTS.length)]!), 'ny');
      }
      box('paint', -0.2, 0.06, -0.1, 0.15, 0.2, 0.1, tint, 'ny');
      box('paint', 0.15, 0.06, -0.1, 0.28, 0.26, 0.1, lin(0xd94f3d), 'ny');
      for (const sx of [-0.12, 0.2]) box('paint', sx - 0.04, 0, -0.12, sx + 0.04, 0.08, 0.12, dark, 'ny');
      soup.prism('paint', key, fr, w * 0.5, d * 0.4, 0.12, 0, 0.24, lin(0xd94f3d), 8);
      break;
    }
    case 'grow-tent': {
      // A black grow tent with its front rolled up: foil inside, plants in pots under a lamp's pink light.
      box('paint', -w, 0, -d, w, h, -d + 0.02, tint, 'ny');
      for (const sx of [-1, 1]) box('paint', sx > 0 ? w - 0.02 : -w, 0, -d, sx > 0 ? w : -w + 0.02, h, d, tint, 'ny');
      box('paint', -w, h - 0.02, -d, w, h, d, tint);
      box('paint', -w, 0, d - 0.02, w, 0.22, d, tint, 'ny');
      box('paint', -w, h - 0.2, d - 0.06, w, h - 0.02, d + 0.05, tint);
      const foil = lin(0xd8dde0);
      box('metal', -w + 0.02, 0.01, -d + 0.02, w - 0.02, h - 0.02, -d + 0.03, foil, 'nzny');
      for (const sx of [-1, 1]) box('metal', sx > 0 ? w - 0.03 : -w + 0.02, 0.01, -d + 0.03, sx > 0 ? w - 0.02 : -w + 0.03, h - 0.02, d - 0.02, foil, 'ny');
      box('paint', -w + 0.03, 0.01, -d + 0.03, w - 0.03, 0.015, d - 0.03, foil, 'ny');
      for (const px of [-w * 0.45, w * 0.45]) for (const pz of [-d * 0.45, d * 0.4]) {
        soup.prism('paint', key, fr, px, pz, 0.14, 0, 0.26, dark, 8);
        soup.prism('paint', key, fr, px, pz, 0.24, 0.26, 0.75, lin(0x3f7a2e), 7);
        soup.prism('paint', key, fr, px, pz, 0.15, 0.75, 1.05, lin(0x5a9a3a), 6);
      }
      box('metal', -w * 0.75, h - 0.42, -d * 0.6, w * 0.75, h - 0.36, d * 0.6, dark, 'ny');
      box('paint', -w * 0.72, h - 0.43, -d * 0.57, w * 0.72, h - 0.42, d * 0.57, lin(0xff9cf0), 'py');
      for (const sx of [-1, 1]) box('metal', sx * w * 0.6 - 0.005, h - 0.36, -0.005, sx * w * 0.6 + 0.005, h - 0.02, 0.005, steel, 'ny');
      break;
    }
    case 'turnstile': {
      // A row of security gates: steel cabinets with glass flaps between them, a card reader on each.
      const n = Math.max(2, Math.round((2 * w) / 0.9));
      const step = (2 * w) / n;
      for (let i = 0; i <= n; i++) {
        const x = -w + i * step;
        box('metal', x - 0.1, 0, -d, x + 0.1, h, d, tint);
        box('paint', x - 0.06, h, -0.12, x + 0.06, h + 0.01, 0.0, lin(0x2a7a4a), 'ny');
        if (i < n) box('paint', x + 0.1, 0.45, -0.01, x + step / 2 - 0.02, h - 0.05, 0.01, lin(0xbfd6dd));
      }
      break;
    }
    case 'key-wall': {
      // The hotel's pigeonholes behind reception: a wood case of small cubbies, a key or a note in some.
      box('paint', -w, 0, -d, w, h, -d + 0.03, tint, 'ny');
      for (const sx of [-1, 1]) box('paint', sx > 0 ? w - 0.04 : -w, 0, -d, sx > 0 ? w : -w + 0.04, h, d, tint, 'ny');
      box('paint', -w, h - 0.05, -d, w, h, d, tint);
      box('paint', -w, 0, -d, w, 0.9, d, tint, 'ny');
      for (let y = 0.9; y < h - 0.1; y += 0.22) {
        box('paint', -w + 0.04, y, -d + 0.03, w - 0.04, y + 0.02, d, tint);
        for (let x = -w + 0.04; x < w - 0.1; x += 0.2) {
          box('paint', x, y + 0.02, -d + 0.03, x + 0.015, y + 0.22, d, tint, 'ny');
          if (rng.next() < 0.35) box('paint', x + 0.06, y + 0.05, d - 0.08, x + 0.12, y + 0.14, d - 0.07, rng.next() < 0.5 ? lin(0xd9b44a) : WHITE, 'nzny');
        }
      }
      break;
    }
    case 'luggage-cart': {
      // A brass bellhop cart: a carpeted base, two uprights and a hanging rail, a couple of suitcases on it.
      box('paint', -w, 0.12, -d, w, 0.2, d, lin(0x8a2a24));
      for (const sz of [-1, 1]) box('metal', -0.03, 0.2, sz * (d - 0.05) - 0.03, 0.03, h, sz * (d - 0.05) + 0.03, tint, 'ny');
      box('metal', -0.03, h - 0.06, -d + 0.02, 0.03, h, d - 0.02, tint);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) box('paint', sx * (w - 0.08) - 0.04, 0, sz * (d - 0.1) - 0.04, sx * (w - 0.08) + 0.04, 0.12, sz * (d - 0.1) + 0.04, dark, 'ny');
      box('paint', -w + 0.08, 0.2, -d + 0.1, w - 0.08, 0.75, -0.05, lin(0x2f4f6e), 'ny');
      box('paint', -w + 0.12, 0.2, 0.05, w - 0.12, 0.55, d - 0.12, lin(0x6e4a32), 'ny');
      break;
    }
    case 'plant-wall':
      livingWall(soup, key, fr, w, d, h, Math.round(f.x * 131 + f.z * 977 + f.yaw * 17), lean);
      break;
    case 'mailbox-wall': {
      // A bank of brass-doored mailboxes with a parcel locker under them.
      box('paint', -w, 0, -d, w, h, d, tint, 'ny');
      for (let y = 0.9; y < h - 0.12; y += 0.16) {
        for (let x = -w + 0.05; x < w - 0.18; x += 0.2) box('paint', x, y, d, x + 0.17, y + 0.13, d + 0.01, lin(0xb8944a), 'ny');
      }
      for (let x = -w + 0.05; x < w - 0.4; x += 0.45) box('paint', x, 0.1, d, x + 0.42, 0.8, d + 0.01, lin(0x8d969c), 'ny');
      break;
    }
    case 'bike-rack': {
      // A steel hoop rack with a couple of bikes leaning in.
      box('metal', -w, 0, -0.03, w, 0.04, 0.03, steel, 'ny');
      for (let x = -w + 0.2; x < w - 0.1; x += 0.5) {
        box('metal', x - 0.02, 0, -0.03, x + 0.02, 0.75, 0.03, steel, 'ny');
        box('metal', x - 0.02, 0.73, -0.03, x + 0.3, 0.77, 0.03, steel);
        box('metal', x + 0.28, 0, -0.03, x + 0.32, 0.75, 0.03, steel, 'ny');
      }
      for (const x of [-w * 0.45, w * 0.3]) {
        const frame = lin(rng.next() < 0.5 ? 0xd94f3d : 0x3d7dd9);
        for (const sz of [-1, 1]) soup.prism('paint', key, fr, x, sz * 0.5, 0.03, 0, 0.66, dark, 4);
        box('paint', x - 0.02, 0.33, -0.5, x + 0.02, 0.37, 0.5, frame);
        box('paint', x - 0.02, 0.37, -0.1, x + 0.02, 0.8, -0.06, frame, 'ny');
        box('paint', x - 0.08, 0.8, -0.18, x + 0.08, 0.84, 0.0, dark);
        for (const sz of [-1, 1]) box('paint', x - 0.015, 0.02, sz * 0.5 - 0.33, x + 0.015, 0.66, sz * 0.5 + 0.33, dark, 'pyny');
      }
      break;
    }
    case 'parcels': {
      // A pile of delivery boxes waiting for their owners.
      let y = 0;
      for (let i = 0; i < 6; i++) {
        const bw = 0.25 + rng.next() * 0.25;
        const bd = 0.2 + rng.next() * 0.2;
        const bh = 0.15 + rng.next() * 0.2;
        const x = -w + bw + rng.next() * Math.max(0.01, 2 * w - 2 * bw);
        const z = -d + bd + rng.next() * Math.max(0.01, 2 * d - 2 * bd);
        y = i % 3 === 0 ? 0 : y;
        box('paint', x - bw / 2, y, z - bd / 2, x + bw / 2, y + bh, z + bd / 2, tint.map((c) => c * (0.85 + rng.next() * 0.2)), y === 0 ? 'ny' : '');
        y += bh;
      }
      break;
    }
    case 'cubicle': {
      // A call-centre cubicle: fabric screens on three sides, a desk inside with a monitor and a headset, a chair.
      const t = 0.05;
      box('paint', -w, 0, -d, w, h, -d + t, tint, 'ny');
      for (const sx of [-1, 1]) box('paint', sx > 0 ? w - t : -w, 0, -d + t, sx > 0 ? w : -w + t, h, d * 0.3, tint, 'ny');
      box('metal', -w, h - 0.02, -d, w, h, -d + t, steel, 'ny');
      box('paint', -w + t, 0.72, -d + t, w - t, 0.75, -d + 0.7, lin(0xd8d2c2));
      box('paint', -0.25, 0.8, -d + 0.12, 0.25, 1.12, -d + 0.15, dark, 'ny');
      box('paint', -0.03, 0.75, -d + 0.13, 0.03, 0.8, -d + 0.2, dark, 'ny');
      box('paint', -0.2, 0.43, -0.1, 0.2, 0.47, 0.3, lin(0x2c2f33));
      box('paint', -0.2, 0.47, 0.26, 0.2, 0.95, 0.3, lin(0x2c2f33), 'ny');
      box('metal', -0.02, 0, 0.08, 0.02, 0.43, 0.12, steel, 'pyny');
      break;
    }
    case 'boardroom-table': {
      // A long dark table with leather chairs down both sides and one at each end.
      box('paint', -w, h - 0.05, -d, w, h, d, tint);
      for (const sx of [-0.7, 0.7]) box('paint', sx * w - 0.12, 0, -d * 0.5, sx * w + 0.12, h - 0.05, d * 0.5, tint, 'pyny');
      const chair = lin(0x1d1e20);
      const seat = (x: number, z: number, back: number) => {
        box('paint', x - 0.25, 0.42, z - 0.25, x + 0.25, 0.5, z + 0.25, chair);
        box('paint', x - 0.25, 0.5, back > 0 ? z + 0.2 : z - 0.25, x + 0.25, 1.05, back > 0 ? z + 0.25 : z - 0.2, chair, 'ny');
        box('metal', x - 0.03, 0, z - 0.03, x + 0.03, 0.42, z + 0.03, steel, 'pyny');
      };
      for (let x = -w + 0.5; x <= w - 0.5 + 1e-6; x += (2 * w - 1) / Math.max(1, Math.round((2 * w - 1) / 0.8))) {
        seat(x, -d - 0.35, -1);
        seat(x, d + 0.35, 1);
      }
      break;
    }
    case 'wall-art': {
      // A framed print: a thin frame (black, white or oak), a white mat, and an abstract coastal composition on the
      // canvas: a wash of the picture's colour with a horizon band and a few blocks of its neighbours in the palette.
      const frames = [0x1d1d1f, 0xf2efe8, 0x9a7350];
      const frame = lin(frames[Math.floor(rng.next() * frames.length)]!);
      const fw = 0.035;
      box('paint', -w, 0, -d, w, h, d, frame);
      const mat = 0.06 + rng.next() * 0.05;
      box('paint', -w + fw, fw, d, w - fw, h - fw, d + 0.003, lin(0xf4f1ea), 'nz');
      const [x0, x1, y0, y1] = [-w + fw + mat, w - fw - mat, fw + mat, h - fw - mat];
      const z = d + 0.006;
      const base = tint;
      const quad = (ax: number, ay: number, bx: number, by: number, rgb: readonly number[], dz = 0) =>
        soup.quad('paint', key, [fr.point(ax, ay, z + dz), fr.point(bx, ay, z + dz), fr.point(bx, by, z + dz), fr.point(ax, by, z + dz)], fr.normal(0, 0, 1), rgb);
      quad(x0, y0, x1, y1, base.map((c) => c * 0.9 + 0.08));
      const style = Math.floor(rng.next() * 3);
      const accent = lin(ART_ACCENTS[Math.floor(rng.next() * ART_ACCENTS.length)]!);
      const deep = base.map((c) => c * 0.45);
      if (style === 0) {
        // Sea and sky: a horizon a third up, a darker sea under it, a sun disc as a small square.
        const hy = y0 + (y1 - y0) * (0.3 + rng.next() * 0.15);
        quad(x0, y0, x1, hy, deep, 0.001);
        const s = (x1 - x0) * 0.12;
        const sx = x0 + (x1 - x0) * (0.2 + rng.next() * 0.6);
        quad(sx - s / 2, hy + s * 0.8, sx + s / 2, hy + s * 1.8, accent, 0.001);
      } else if (style === 1) {
        // Colour field: two or three stacked blocks.
        const n = 2 + Math.floor(rng.next() * 2);
        for (let i = 0; i < n; i++) {
          const ya = y0 + ((y1 - y0) * i) / n + 0.02;
          const yb = y0 + ((y1 - y0) * (i + 1)) / n - 0.02;
          quad(x0 + 0.03, ya, x1 - 0.03, yb, i % 2 ? accent : deep, 0.001);
        }
      } else {
        // Abstract shapes: a big block and two small ones off-centre.
        const bw = (x1 - x0) * (0.4 + rng.next() * 0.2);
        const bx = x0 + (x1 - x0 - bw) * rng.next();
        quad(bx, y0 + (y1 - y0) * 0.15, bx + bw, y0 + (y1 - y0) * 0.75, deep, 0.001);
        const sw = (x1 - x0) * 0.18;
        const sx = x0 + (x1 - x0 - sw) * rng.next();
        quad(sx, y0 + (y1 - y0) * 0.55, sx + sw, y0 + (y1 - y0) * 0.9, accent, 0.002);
      }
      break;
    }
    case 'flush-light':
      // A round flush ceiling light: a white metal rim against the ceiling and a frosted dome under it.
      soup.prism('paint', key, fr, 0, 0, w, h * 0.65, h, lin(0xe9e6df), 12, false);
      soup.prism('paint', key, fr, 0, 0, w * 0.86, 0, h * 0.65, lin(0xfffaf0), 12, false);
      soup.quad('paint', key, [fr.point(-w * 0.6, 0, w * 0.6), fr.point(-w * 0.6, 0, -w * 0.6), fr.point(w * 0.6, 0, -w * 0.6), fr.point(w * 0.6, 0, w * 0.6)], fr.normal(0, -1, 0), lin(0xffffff));
      break;
    case 'ceiling-light':
      // A fluorescent strip: a white diffuser on a metal housing.
      box('metal', -w, h * 0.5, -d, w, h, d, steel, 'py');
      box('paint', -w + 0.03, 0, -d + 0.03, w - 0.03, h * 0.5, d - 0.03, lin(0xffffff), 'py');
      break;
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
