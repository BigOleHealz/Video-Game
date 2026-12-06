import type { Doorway, Furniture, FurnitureKind, PlanRect } from './walk-in';
import type { Facing, Venue } from './world/venues';

/**
 * The furniture of each venue's street floor (venues.ts), laid out by hand per template rather than packed against the
 * walls like an ordinary room (walk-in.ts furnish). Templates work in the room's own frame: `a` runs along the front
 * wall from one end, `d` is depth in from the front wall's inner face. Pure: the same building gives the same plan.
 *
 * The planner's rules hold here too (walk-in-venues.test.ts checks them): doors stay clear, tall pieces stand on back
 * walls, nothing much over a sill stands against street glass, so a shot-out front window can still be climbed through.
 */

export interface VenueRoom {
  /** The room inside the exterior walls. */
  room: PlanRect;
  floor: number;
  ceiling: number;
  doors: readonly Doorway[];
  /** Floor kept clear: the stairwell's shaft and the floor in front of its landing. */
  blocked?: readonly PlanRect[];
}

type Toward = 'front' | 'back' | 'left' | 'right';

/** A piece's plan footprint. */
export function footprint(f: Furniture): PlanRect {
  const turned = Math.abs(Math.sin(f.yaw)) > 0.5;
  const hw = (turned ? f.d : f.w) / 2;
  const hd = (turned ? f.w : f.d) / 2;
  return { x0: f.x - hw, x1: f.x + hw, z0: f.z - hd, z1: f.z + hd };
}
const overlaps = (a: PlanRect, b: PlanRect): boolean => a.x0 < b.x1 && b.x0 < a.x1 && a.z0 < b.z1 && b.z0 < a.z1;

/** The room seen from its front: maps (a, d) to the world, and builds furniture standing in it. */
export class VenueFrame {
  readonly length: number;
  readonly depth: number;
  readonly out: Furniture[] = [];
  private readonly n: [number, number];

  constructor(readonly r: VenueRoom, readonly front: Facing) {
    const { room } = r;
    const ew = front === 'e' || front === 'w';
    this.length = ew ? room.z1 - room.z0 : room.x1 - room.x0;
    this.depth = ew ? room.x1 - room.x0 : room.z1 - room.z0;
    this.n = ({ n: [0, -1], e: [1, 0], s: [0, 1], w: [-1, 0] } as const)[front] as [number, number];
  }

  /** World (x, z) of a point `a` along the front and `d` in from it. */
  at(a: number, d: number): [number, number] {
    const { room } = this.r;
    switch (this.front) {
      case 'e': return [room.x1 - d, room.z0 + a];
      case 'w': return [room.x0 + d, room.z1 - a];
      case 'n': return [room.x1 - a, room.z0 + d];
      case 's': return [room.x0 + a, room.z1 - d];
    }
  }

  /** The yaw that turns a piece's front (+z) toward `t`. Left is toward a = 0. */
  yaw(t: Toward): number {
    const [nx, nz] = this.n;
    // +a in the world: the front's outward normal turned a quarter (see `at`).
    const [ax, az] = ({ e: [0, 1], w: [0, -1], n: [-1, 0], s: [1, 0] } as const)[this.front];
    const [x, z] = t === 'front' ? [nx, nz] : t === 'back' ? [-nx, -nz] : t === 'right' ? [ax, az] : [-ax, -az];
    return Math.atan2(x, z);
  }

  /**
   * A piece centred at (a, d), `w` wide across its own front and `dep` deep, facing `t`. Facing the front or the back,
   * its width runs along `a`; facing left or right, along `d`.
   */
  put(kind: FurnitureKind, a: number, d: number, w: number, dep: number, h: number, t: Toward, tint: number, solid = true, y = 0): Furniture | null {
    const [x, z] = this.at(a, d);
    const f: Furniture = { kind, x, y: this.r.floor + y, z, yaw: this.yaw(t), w, d: dep, h, storey: 0, solid, tint };
    // A template is written once for buildings of different shapes: a piece that would land in the stairwell, or a
    // solid one in front of a street door, is left out rather than moved.
    const r = footprint(f);
    const skin = kind === 'lining' || kind.startsWith('floor-');
    if (!skin && (this.r.blocked ?? []).some((b) => overlaps(b, r))) return null;
    if (solid && this.r.doors.some((q) => !q.bay && overlaps({ x0: q.x0 - 0.9, x1: q.x1 + 0.9, z0: q.z0 - 0.9, z1: q.z1 + 0.9 }, r))) return null;
    this.out.push(f);
    return f;
  }

  /** (a, d) of a world point: the inverse of `at`. */
  localOf(x: number, z: number): [number, number] {
    const { room } = this.r;
    switch (this.front) {
      case 'e': return [z - room.z0, room.x1 - x];
      case 'w': return [room.z1 - z, x - room.x0];
      case 'n': return [room.x1 - x, z - room.z0];
      case 's': return [x - room.x0, room.z1 - z];
    }
  }

  /** Whether the stairwell stands in the half of the room toward a = 0. */
  stairLeft(): boolean | null {
    const s = this.r.blocked?.[0];
    if (!s) return null;
    return this.localOf((s.x0 + s.x1) / 2, (s.z0 + s.z1) / 2)[0] < this.length / 2;
  }

  /** The doorways in the front wall, as spans of `a`. */
  doorSpans(): [number, number][] {
    const ew = this.front === 'e' || this.front === 'w';
    const { room } = this.r;
    const onFront = (d: Doorway): boolean => (ew ? Math.abs((this.front === 'e' ? room.x1 : room.x0) - (d.x0 + d.x1) / 2) < 0.4 : Math.abs((this.front === 's' ? room.z1 : room.z0) - (d.z0 + d.z1) / 2) < 0.4);
    const within = (d: Doorway): boolean => (ew ? (d.z0 + d.z1) / 2 > room.z0 && (d.z0 + d.z1) / 2 < room.z1 : (d.x0 + d.x1) / 2 > room.x0 && (d.x0 + d.x1) / 2 < room.x1);
    return this.r.doors.filter((d) => onFront(d) && within(d)).map((d) => {
      const p = this.local(ew ? d.z0 : d.x0);
      const q = this.local(ew ? d.z1 : d.x1);
      return [Math.min(p, q), Math.max(p, q)] as [number, number];
    });
  }

  /** `a` of a world point along the front (`along` is z on an east or west front, x otherwise). */
  private local(along: number): number {
    const { room } = this.r;
    switch (this.front) {
      case 'e': return along - room.z0;
      case 'w': return room.z1 - along;
      case 'n': return room.x1 - along;
      case 's': return along - room.x0;
    }
  }
}

/** Furnishes a venue's street floor. */
export function venueFurniture(venue: Venue, r: VenueRoom): Furniture[] {
  switch (venue.kind) {
    case 'beach-bar': return beachBar(new VenueFrame(r, venue.openFront ?? 'e'));
    case 'bodega': return bodega(new VenueFrame(r, venue.front ?? 's'));
    case 'gun-store': return gunStore(new VenueFrame(r, venue.front ?? 's'));
    case 'pharmacy': return pharmacy(new VenueFrame(r, venue.front ?? 's'));
    case 'surf-shop': return surfShop(new VenueFrame(r, venue.front ?? 's'));
    case 'mini-mart': return miniMart(new VenueFrame(r, venue.front ?? 's'));
    case 'barber': return barber(new VenueFrame(r, venue.front ?? 's'));
    case 'pawn': return pawn(new VenueFrame(r, venue.front ?? 's'));
    case 'fish-market': return fishMarket(new VenueFrame(r, venue.front ?? 's'));
    case 'auto-repair': return autoRepair(new VenueFrame(r, venue.front ?? 's'));
    case 'boat-yard': return boatYard(new VenueFrame(r, venue.front ?? 's'));
    case 'laundromat': return laundromat(new VenueFrame(r, venue.front ?? 's'));
    case 'diner': return diner(new VenueFrame(r, venue.front ?? 's'));
  }
}

const TURQUOISE = 0x5fb3ad;
const BOARD_WHITE = 0xe9e4d6;
const BAR_WOOD = 0x6b4a2e;

/**
 * The beach bar: its open front (roll-up bays) faces the avenue and the sand. A drink rail with stools looking out runs
 * along the open bays, leaving two to walk in through; the bar counter runs along the back wall with the back bar
 * behind it and the TVs over that; high-tops and a pool table in between; string lights under the ceiling; turquoise
 * boards on the back wall and a white beadboard dado along the side wall; surfboards and a life ring for decoration.
 */
function beachBar(f: VenueFrame): Furniture[] {
  const { length: A, depth: D } = f;
  const ceiling = f.r.ceiling - f.r.floor;
  // The open bays: the front wall's doorways, each a module wide. Two stay clear to walk in through.
  // Boards underfoot, over the shell's tiles.
  f.put('floor-boards', A / 2, D / 2, A, D, 0.01, 'front', 0xa8642c, false);
  const bays = f.doorSpans().sort((p, q) => p[0] - q[0]);
  const entries = new Set(bays.length >= 4 ? [1, bays.length - 2] : [0]);
  bays.forEach(([a0, a1], i) => {
    if (entries.has(i)) return;
    const w = a1 - a0 - 0.2;
    const mid = (a0 + a1) / 2;
    f.put('drink-rail', mid, 0.22, w, 0.36, 1.08, 'back', BAR_WOOD);
    const n = Math.max(1, Math.floor(w / 0.8));
    for (let k = 0; k < n; k++) f.put('stool', mid + (k - (n - 1) / 2) * (w / n), 0.85, 0.4, 0.4, 0.78, 'front', 0x2d2a27, false);
  });
  // The back bar against the back wall, and the counter in front of it with a lane for the bartender.
  const barFrom = Math.min(3.2, A * 0.18);
  const barTo = A - Math.min(3.0, A * 0.17);
  f.put('back-bar', (barFrom + barTo) / 2, D - 0.28, barTo - barFrom - 0.4, 0.55, 2.3, 'front', BAR_WOOD);
  const counterFrom = barFrom + 0.6;
  f.put('bar-counter', (counterFrom + barTo) / 2, D - 2.25, barTo - counterFrom, 0.75, 1.1, 'front', BAR_WOOD);
  for (let a = counterFrom + 0.45; a <= barTo - 0.4; a += 0.85) f.put('stool', a, D - 3.05, 0.42, 0.42, 0.78, 'back', 0x7a2f22, false);
  // TVs over the back bar, and the bar's wall dressing above them.
  for (const t of [0.28, 0.72]) f.put('wall-tv', barFrom + (barTo - barFrom) * t, D - 0.06, 1.4, 0.08, 0.8, 'front', 0x111214, false, 2.75);
  f.put('lining', A / 2, D - 0.012, A, 0.02, ceiling, 'front', TURQUOISE, false);
  f.put('surfboard', A * 0.36, D - 0.05, 2.4, 0.06, 0.55, 'front', 0xe8b04a, false, 3.95);
  f.put('surfboard', A * 0.64, D - 0.05, 2.2, 0.06, 0.5, 'front', 0xd8574a, false, 4.65);
  // A white beadboard dado along the side wall at a = A (under its windows), with a life ring on it.
  f.put('lining', A - 0.012, D / 2, D, 0.02, 0.95, 'left', BOARD_WHITE, false);
  f.put('life-ring', A - 0.04, D * 0.5, 0.7, 0.08, 0.7, 'left', 0xe24a33, false, 3.4);
  // The pool table toward the side wall, high-tops nearer the front. An 8 ft bar table: 2.6 x 1.45 m outside, a playing
  // surface of about 2.2 x 1.1 m, with 2 m or more of cue room round it.
  f.put('pool-table', A - 3.6, D * 0.48, 2.6, 1.45, 0.8, 'front', 0x1f6b45);
  for (const [a, d] of [[A * 0.22, D * 0.42], [A * 0.42, D * 0.58], [A * 0.5, D * 0.3]] as const) {
    f.put('high-top', a, d, 0.7, 0.7, 1.05, 'front', BAR_WOOD);
    f.put('stool', a - 0.62, d, 0.4, 0.4, 0.75, 'right', 0x2d2a27, false);
    f.put('stool', a + 0.62, d, 0.4, 0.4, 0.75, 'left', 0x2d2a27, false);
  }
  f.put('plant', A - 0.5, D - 0.5, 0.6, 0.6, 1.5, 'front', 0x4f7a3c, false);
  f.put('string-lights', A / 2, D / 2, A - 0.4, D - 0.6, 0.1, 'front', 0xffd89a, false, ceiling - 0.55);
  return f.out;
}

/**
 * The corner bodega: glass-door coolers along the back wall, four short snack aisles looking at them, the counter by
 * the corner door with a cage over it (cigarettes hanging overhead behind the clerk, lottery and the register on it),
 * an ATM at an aisle end, a hot-food and coffee counter along the side glass, a newspaper rack and an ice chest by the
 * front windows with flyers taped up over them, and bright strip lights.
 */
function bodega(f: VenueFrame): Furniture[] {
  const { length: A, depth: D } = f;
  const ceiling = f.r.ceiling - f.r.floor;
  const fronts = f.doorSpans().sort((p, q) => p[0] - q[0]);
  // A worn black-and-white checker vinyl floor.
  f.put('floor-checker', A / 2, D / 2, A, D, 0.01, 'front', 0xf2e6c8, false);
  // Coolers along the back wall, clear of a side door near it.
  const coolTo = A - 1.6;
  const units = Math.floor((coolTo - 0.3) / 1.9);
  for (let i = 0; i < units; i++) f.put('cooler', 0.3 + 0.95 + i * 1.9, D - 0.42, 1.88, 0.8, 2.2, 'front', [0x2f6d9a, 0x2f6d9a, 0xb33a2e, 0x3f8f5a][i % 4]!);
  // The counter along the far side wall (a = A) between its doors, the clerk behind it, the cage over it.
  const cageA = A - 1.4;
  const c0 = D * 0.36;
  const c1 = D * 0.69;
  f.put('counter-cage', cageA, (c0 + c1) / 2, c1 - c0, 0.65, 2.25, 'left', 0xb8462f);
  f.put('cig-rack', A - 0.2, (c0 + c1) / 2, c1 - c0 - 0.4, 0.3, 0.9, 'left', 0x3b3a38, false, 2.15);
  // Snack aisles running back toward the coolers, short enough to see over.
  const aisles = [2.5, 4.9, 7.3, 9.6].filter((a) => a < cageA - 2.4);
  aisles.forEach((a, i) => {
    const d0 = i === aisles.length - 1 ? D * 0.5 : D * 0.39;
    const d1 = D - 2.6;
    f.put('shelf-double', a, (d0 + d1) / 2, d1 - d0, 0.9, 1.45, 'left', 0xd8dde0);
    // The last aisle's front end carries the ATM.
    if (i === aisles.length - 1) f.put('atm', a, d0 - 0.33, 0.75, 0.62, 1.6, 'front', 0x2c3e50);
  });
  // Hot food and coffee along the closed side glass (a = 0), low, so the windows over it can still be climbed through.
  f.put('hot-counter', 0.36, D * 0.33, D * 0.32, 0.7, 0.95, 'right', 0x9a9690);
  // By the front glass, clear of its doors: the newspaper rack and the ice chest, and flyers on the glass.
  const clear = (a0: number, a1: number) => fronts.every(([p, q]) => a1 < p - 1.4 || a0 > q + 1.4);
  const spots = [5.2, 6.6, 7.9, 9.3].filter((a) => clear(a - 0.6, a + 0.6));
  if (spots[0] !== undefined) f.put('news-rack', spots[0], 0.25, 1.1, 0.45, 1.05, 'back', 0x3b6e3b);
  if (spots.at(-1) !== undefined && spots.length > 1) f.put('ice-chest', spots.at(-1)!, 0.4, 1.2, 0.72, 0.88, 'back', 0xeef3f6);
  let a = 0.4;
  for (const [p, q] of [...fronts, [A, A] as [number, number]]) {
    if (p - a > 1.6) f.put('flyers', (a + p) / 2, 0.03, p - a - 1.2, 0.01, 1.5, 'back', 0xf5f0e0, false, 0.75);
    a = q;
  }
  // Strip lights the length of the shop.
  for (const t of [0.25, 0.5, 0.75]) f.put('ceiling-light', A * t, D / 2, D - 1.4, 0.3, 0.06, 'left', 0xfffbf0, false, ceiling - 0.08);
  f.put('lining', A / 2, D - 0.012, A, 0.02, ceiling, 'front', 0xe8d9b5, false);
  return f.out;
}

/** Strip lights the length of the room, every few metres across it. */
function stripLights(f: VenueFrame, rows: number, tint = 0xfffbf0): void {
  const ceiling = f.r.ceiling - f.r.floor;
  for (let i = 0; i < rows; i++) f.put('ceiling-light', f.length * ((i + 0.5) / rows), f.depth / 2, f.depth - 1.4, 0.3, 0.06, 'left', tint, false, ceiling - 0.08);
}

/**
 * The gun store: a three-lane range down one side behind a solid wall, the gun wall on the shop side of it, a run of
 * glass display counters in front of that with the clerk's lane between, an ammo gondola, and a lobby by the range door.
 */
function gunStore(f: VenueFrame): Furniture[] {
  const { length: A, depth: D } = f;
  const ceiling = f.r.ceiling - f.r.floor;
  const range = Math.min(4.6, A * 0.32);
  // The range goes down the side away from the stairwell. Written for a range at a = 0; `m` mirrors it.
  const flip = f.stairLeft() === true;
  const m = (a: number): number => (flip ? A - a : a);
  const toShop: 'left' | 'right' = flip ? 'left' : 'right';
  const toRange: 'left' | 'right' = flip ? 'right' : 'left';
  // The wall between the range and the shop, open at the front end for the range's way in.
  f.put('range-wall', m(range + 0.15), (2.4 + D) / 2, D - 2.4, 0.3, ceiling, toShop, 0x6e6a64);
  // Three lanes: booths near the front, targets at the back, a dark backstop on the back wall.
  const lanes = 3;
  for (let i = 0; i < lanes; i++) {
    const a = m((range / lanes) * (i + 0.5));
    f.put('range-booth', a, 3.2, range / lanes - 0.06, 0.55, 1.75, 'front', 0x5a5550);
    f.put('target', a, D - 0.9, 0.5, 0.05, 1.1, 'front', 0xf0ede4, false, 0.9);
  }
  f.put('lining', m(range / 2), D - 0.012, range, 0.02, ceiling, 'front', 0x3a3632, false);
  f.put('lining', m(0.012), D / 2, D, 0.02, 1.1, toShop, 0x4a4540, false);
  // The gun wall against the range wall, facing the shop, and the display cases in front of it.
  const g0 = 3.0;
  const g1 = Math.min(D - 4.2, 12.5);
  f.put('gun-wall', m(range + 0.5), (g0 + g1) / 2, g1 - g0, 0.4, 2.6, toShop, 0x4a3a2c);
  const cases = Math.floor((g1 - g0 - 0.6) / 2.1);
  for (let i = 0; i < cases; i++) f.put('display-case', m(range + 2.05), g0 + 0.4 + 1.05 + i * 2.1, 2.0, 0.6, 1.0, toShop, 0x3a3d40);
  // An ammo gondola out in the shop, and a plant by the front windows.
  f.put('shelf-double', m(Math.min(A - 2.6, range + 6.6)), D * 0.42, 4.0, 0.9, 1.4, toRange, 0x8d969c);
  f.put('plant', m(A - 0.6), 0.8, 0.6, 0.6, 1.5, 'front', 0x4f7a3c, false);
  f.put('floor-tile', A / 2, D / 2, A, D, 0.01, 'front', 0xa8a196, false);
  stripLights(f, 4);
  return f.out;
}

/**
 * The pharmacy: the pharmacy counter at the back with tall shelves behind it, bright low aisles toward it, a photo
 * counter along a side wall, a blood-pressure kiosk near the front, a white tile floor and a lot of light.
 */
function pharmacy(f: VenueFrame): Furniture[] {
  const { length: A, depth: D } = f;
  const ceiling = f.r.ceiling - f.r.floor;
  for (let a = 1.3; a + 1.8 <= Math.min(A, 7.2); a += 1.85) f.put('shelf', a + 0.9, D - 0.3, 1.8, 0.5, 2.2, 'front', 0xf2f4f5);
  f.put('counter', 3.9, D - 1.9, 4.8, 0.7, 1.05, 'front', 0x2b8a4a);
  for (const a of [3.0, 5.4, 7.8, 10.2].filter((x) => x < A - 2.2)) f.put('shelf-double', a, D * 0.46, D * 0.4, 0.9, 1.5, 'left', 0xf2f4f5);
  f.put('counter', 0.4, D * 0.5, 4.0, 0.7, 1.0, 'right', 0xdfe6ea);
  f.put('kiosk', A * 0.55, 2.4, 0.7, 0.7, 1.3, 'right', 0x2f6d9a);
  f.put('plant', A - 0.6, 1.0, 0.6, 0.6, 1.4, 'front', 0x4f7a3c, false);
  f.put('lining', A / 2, D - 0.012, A, 0.02, ceiling, 'front', 0xdcebe4, false);
  f.put('floor-tile', A / 2, D / 2, A, D, 0.01, 'front', 0xf6f3ea, false);
  stripLights(f, 4);
  return f.out;
}

/**
 * The surf shop: a rack of boards along the back wall with more boards hung over it, clothes and wetsuit rails out on
 * the floor, a sunglasses spinner, the till counter on a side wall, a workbench for waxing, timber floor.
 */
function surfShop(f: VenueFrame): Furniture[] {
  const { length: A, depth: D } = f;
  const ceiling = f.r.ceiling - f.r.floor;
  f.put('floor-boards', A / 2, D / 2, A, D, 0.01, 'front', 0xc0884e, false);
  f.put('lining', A / 2, D - 0.012, A, 0.02, ceiling, 'front', 0xf0c9a0, false);
  const r0 = A * 0.5;
  const r1 = A - 0.9;
  f.put('board-rack', (r0 + r1) / 2, D - 0.4, r1 - r0, 0.7, 2.4, 'front', 0x6e5038);
  for (const [t, c, y] of [[0.3, 0x3d9ad9, 2.95], [0.7, 0xf2c14e, 3.0]] as const) f.put('surfboard', r0 + (r1 - r0) * t, D - 0.05, 2.0, 0.06, 0.45, 'front', c, false, y);
  for (const [a, d, c] of [[A * 0.35, D * 0.42, 0x2d2d33], [A * 0.62, D * 0.42, 0xd94f3d], [A * 0.62, D * 0.62, 0x3d7dd9], [A * 0.35, D * 0.62, 0x2d2d33]] as const) f.put('clothes-rail', a, d, 1.8, 0.6, 1.6, 'front', c);
  f.put('spinner', A * 0.82, D * 0.25, 0.5, 0.5, 1.7, 'front', 0x2f3336);
  f.put('counter', A - 1.3, D * 0.52, 2.4, 0.7, 1.0, 'left', 0x6e5038);
  f.put('bench', 0.45, D * 0.4, 2.0, 0.75, 0.95, 'right', 0x5f6b73);
  stripLights(f, 3, 0xfff1d8);
  return f.out;
}

/** Pelican Fuel's shop: coolers along the back, a clean till counter by the door, two aisles, a slushie machine. */
function miniMart(f: VenueFrame): Furniture[] {
  const { length: A, depth: D } = f;
  const units = Math.floor((A - 0.6) / 1.9);
  for (let i = 0; i < units; i++) f.put('cooler', 0.3 + 0.95 + i * 1.9, D - 0.42, 1.88, 0.8, 2.2, 'front', [0x1f5fa8, 0x1f5fa8, 0xd94f3d][i % 3]!);
  f.put('counter', 1.4, D * 0.38, 2.6, 0.65, 1.0, 'right', 0x1f5fa8);
  f.put('cig-rack', 0.2, D * 0.38, 2.2, 0.3, 0.8, 'right', 0x3b3a38, false, 2.1);
  for (const a of [A * 0.45, A * 0.7]) f.put('shelf-double', a, D * 0.52, D * 0.34, 0.9, 1.4, 'left', 0xe6e8ea);
  f.put('slushie', A - 0.45, D * 0.62, 1.4, 0.65, 1.0, 'left', 0xdfe6ea);
  f.put('floor-tile', A / 2, D / 2, A, D, 0.01, 'front', 0xe8e2d4, false);
  stripLights(f, 2);
  return f.out;
}

/** The barber: two chairs facing mirrors on the back wall, a waiting bench, a pole by the door, a checker floor. */
function barber(f: VenueFrame): Furniture[] {
  const { length: A, depth: D } = f;
  f.put('floor-checker', A / 2, D / 2, A, D, 0.01, 'front', 0xf2ece0, false);
  const chairs = Math.min(3, Math.max(1, Math.floor((A - 3) / 2.2)));
  for (let i = 0; i < chairs; i++) {
    const a = 1.6 + i * 2.2;
    f.put('mirror', a, D - 0.25, 1.4, 0.45, 1.0, 'front', 0xe9e6dc);
    f.put('barber-chair', a, D - 1.55, 0.7, 0.8, 1.1, 'back', 0x9a2a22);
  }
  f.put('bench', A - 0.45, D * 0.45, 1.8, 0.5, 0.48, 'left', 0x6e5038);
  // Framed prints over the waiting bench on the side wall.
  for (const [t, c] of [[0.3, 0x2f6d9a], [0.6, 0xb5562a]] as const) f.put('wall-art', A - 0.025, D * t, 0.85, 0.04, 0.62, 'left', c, false, 1.3);
  f.put('barber-pole', 0.35, 0.35, 0.25, 0.25, 1.1, 'back', 0xd94f3d, false);
  f.put('plant', A - 0.45, D - 0.45, 0.5, 0.5, 1.2, 'front', 0x4f7a3c, false);
  f.put('lining', A / 2, D - 0.012, A, 0.02, f.r.ceiling - f.r.floor, 'front', 0x2f4f6e, false);
  stripLights(f, 2, 0xfff6e8);
  return f.out;
}

/** The pawn shop: guitars, TVs and tools on the back wall, glass cases in front with the clerk between, a cage at the till. */
function pawn(f: VenueFrame): Furniture[] {
  const { length: A, depth: D } = f;
  f.put('floor-tile', A / 2, D / 2, A, D, 0.01, 'front', 0xb3a58f, false);
  f.put('pawn-wall', A / 2 - 0.6, D - 0.3, A - 2.6, 0.55, 2.6, 'front', 0x5a4330);
  const cases = Math.max(1, Math.floor((A - 3.2) / 2.1));
  for (let i = 0; i < cases; i++) f.put('display-case', 1.2 + 1.05 + i * 2.1, D - 2.25, 2.0, 0.6, 1.0, 'front', 0x3a3d40);
  // The till in a bulletproof cage on the window side, clear of the street door, and a steel rack of tools and stereos
  // against the side wall.
  f.put('counter-cage', A - 1.4, D * 0.38, Math.min(1.6, D * 0.3), 0.65, 2.25, 'left', 0x5a4330);
  f.put('shelf', 0.3, D * 0.42, Math.min(2.2, D * 0.45), 0.5, 1.9, 'right', 0x6b6f72);
  f.put('lining', A / 2, D - 0.012, A, 0.02, f.r.ceiling - f.r.floor, 'front', 0x6b5a48, false);
  stripLights(f, 2);
  return f.out;
}

/** The fish market: iced display tables with the fishmonger behind, chest freezers and the rod and tackle wall at the back. */
function fishMarket(f: VenueFrame): Furniture[] {
  const { length: A, depth: D } = f;
  f.put('floor-tile', A / 2, D / 2, A, D, 0.01, 'front', 0xb4b2ac, false);
  const t0 = 1.2;
  const t1 = A - 1.6;
  const tables = Math.max(1, Math.round((t1 - t0) / 4.2));
  const step = (t1 - t0) / tables;
  for (let i = 0; i < tables; i++) f.put('ice-table', t0 + step * (i + 0.5), D * 0.42, step - 1.1, 0.9, 0.9, 'front', 0x9aa3a8);
  f.put('tackle-wall', A * 0.3, D - 0.25, A * 0.45, 0.45, 2.3, 'front', 0x6e5038);
  for (let i = 0; i < 3; i++) f.put('chest-freezer', A * 0.62 + i * 1.6, D - 0.45, 1.5, 0.75, 0.9, 'front', 0xeef3f6);
  f.put('lining', A / 2, D - 0.012, A, 0.02, 1.4, 'front', 0xdfe9ec, false);
  // The day's prices on a board over the freezers.
  f.put('whiteboard', A * 0.62 + 1.6, D - 0.04, 1.8, 0.04, 0.9, 'front', 0xf6f7f4, false, 1.55);
  stripLights(f, 3);
  return f.out;
}

/**
 * The laundromat: a wall of stacked dryers along the back, a double row of washers back to back down the middle,
 * folding tables at the island's ends, plastic chairs along the front windows (clear of the doors), wire laundry carts
 * in the aisles, a change machine and a soda cooler.
 */
function laundromat(f: VenueFrame): Furniture[] {
  const { length: A, depth: D } = f;
  f.put('floor-tile', A / 2, D / 2, A, D, 0.01, 'front', 0xe8e4da, false);
  const end = f.stairLeft() === false ? A * 0.62 : A - 1.0;
  const start = f.stairLeft() === true ? A * 0.38 : 1.0;
  // The dryer wall.
  const dryers = Math.floor((end - start) / 0.75);
  const d0 = start + (end - start - dryers * 0.75) / 2;
  for (let i = 0; i < dryers; i++) f.put('dryer', d0 + 0.375 + i * 0.75, D - 0.38, 0.72, 0.7, 1.9, 'front', 0xeeeeea);
  // The washer island, a 1.9 m aisle from the dryers, its two rows back to back.
  const mid = D - 0.73 - 1.9 - 0.67;
  const from = start + 1.6;
  const to = end - 1.6;
  const washers = Math.max(0, Math.floor((to - from) / 0.72));
  const w0 = (from + to) / 2 - (washers * 0.72) / 2;
  for (let i = 0; i < washers; i++) {
    const a = w0 + 0.36 + i * 0.72;
    f.put('washer', a, mid + 0.34, 0.68, 0.66, 0.95, 'back', 0xf4f4f2);
    f.put('washer', a, mid - 0.34, 0.68, 0.66, 0.95, 'front', 0xf4f4f2);
  }
  // Folding tables at the island's ends.
  if (washers) for (const a of [w0 - 0.55, w0 + washers * 0.72 + 0.55]) f.put('dining', a, mid, 1.5, 0.75, 0.9, 'left', 0xd8dde0);
  // Plastic chairs along the front windows, clear of the doors.
  const doors = f.doorSpans();
  for (let a = start + 0.4; a <= end - 0.4; a += 0.62) {
    if (doors.some(([p, q]) => a > p - 0.8 && a < q + 0.8)) continue;
    f.put('chair', a, 0.42, 0.45, 0.45, 0.85, 'back', 0x3d7dd9, false);
  }
  // Carts in the aisles, a change machine and a soda cooler by the side wall.
  for (const [a, d] of [[from + 0.4, D - 1.55], [(from + to) / 2 + 1.1, D - 1.6], [to - 0.6, mid - 1.25]] as const) f.put('laundry-cart', a, d, 0.55, 0.75, 0.95, 'left', 0xc7ccd0, false);
  f.put('atm', start + 0.35, D * 0.5, 0.6, 0.5, 1.5, 'right', 0x8a969c);
  f.put('cooler', end - 0.4, D * 0.45, 1.0, 0.7, 1.9, 'left', 0xd8352a);
  stripLights(f, 3);
  return f.out;
}

/**
 * The Cuban diner: a counter with stools in front of a back counter of coffee machines and a pastry case, booths along
 * the side and front windows, a walk-up window (the ventanita) at the side wall nearest the avenue, terracotta tile.
 */
function diner(f: VenueFrame): Furniture[] {
  const { length: A, depth: D } = f;
  // No tile grid: the street floor is already terracotta (venues.ts), and the diner is in view of the spawn.
  f.put('hot-counter', A * 0.45, D - 0.4, A * 0.55, 0.7, 0.95, 'front', 0xe9e2d0);
  f.put('bar-counter', A * 0.45, D - 2.3, A * 0.5, 0.7, 1.05, 'front', 0x2f7f73);
  for (let a = A * 0.2 + 0.45; a <= A * 0.7 - 0.4; a += 0.8) f.put('stool', a, D - 3.05, 0.42, 0.42, 0.75, 'back', 0xc9402e, false);
  // Booths along the side window at a = 0 and along the front, each a table between two benches.
  for (let d = 1.6; d + 1.6 < D - 3.2; d += 2.0) f.put('booth', 0.85, d + 0.8, 1.7, 1.5, 1.1, 'right', 0x9a2a22);
  for (let a = 3.0; a + 1.8 < A - 3.0; a += 2.0) f.put('booth', a + 0.85, 0.8, 1.7, 1.5, 1.1, 'back', 0x9a2a22);
  f.put('display-case', A * 0.8, D - 2.3, 1.6, 0.6, 1.0, 'front', 0xe9e2d0);
  f.put('ventanita', A - 0.35, D * 0.55, 1.6, 0.6, 1.05, 'left', 0x2f7f73);
  f.put('lining', A / 2, D - 0.012, A, 0.02, f.r.ceiling - f.r.floor, 'front', 0xf2d8a8, false);
  stripLights(f, 3, 0xfff1d8);
  return f.out;
}

/**
 * The auto repair shop: two bays behind the roll-up doors, a car up on a two-post lift and another with its hood open,
 * tool chests and a workbench along the back wall, a tyre rack, oil drums, and a parts counter by the side door.
 */
function autoRepair(f: VenueFrame): Furniture[] {
  const { length: A, depth: D } = f;
  f.put('floor-tile', A / 2, D / 2, A, D, 0.01, 'front', 0xb59c78, false);
  const bay = Math.min(4.3, D - 2.0);
  f.put('car-shell', A * 0.27, D / 2, 1.85, bay, 1.45, 'front', 0x8a2a24);
  f.put('car-lift', A * 0.55, D / 2, 2.9, bay + 0.2, 3.0, 'front', 0xc9402e);
  f.put('tool-chest', A * 0.12, D - 0.3, 1.0, 0.5, 1.05, 'front', 0xb3392f);
  f.put('bench', A * 0.27, D - 0.4, 2.0, 0.75, 0.95, 'front', 0x5f6b73);
  f.put('tool-chest', A * 0.4, D - 0.3, 1.0, 0.5, 1.05, 'front', 0x2d4f7a);
  f.put('tyre-rack', A * 0.76, D - 0.35, 2.0, 0.6, 2.0, 'front', 0x3a3d40);
  f.put('drums', A - 0.75, D - 0.45, 1.3, 0.65, 0.9, 'front', 0x2f5d8a);
  f.put('tyres', A * 0.69, 1.3, 0.75, 0.75, 1.0, 'front', 0x1e1e1e);
  f.put('counter', A * 0.835, D * 0.37, 2.0, 0.7, 1.0, 'front', 0x6e5038);
  f.put('chair', A * 0.835, D * 0.37 + 0.8, 0.5, 0.5, 0.95, 'front', 0x2c2f33, false);
  f.put('lining', A / 2, D - 0.012, A, 0.02, 1.2, 'front', 0xd8d2c2, false);
  stripLights(f, 2);
  return f.out;
}

/** The boat yard: a RIB up on a cradle down the middle, outboards on stands, a workbench, fuel drums and a life ring. */
function boatYard(f: VenueFrame): Furniture[] {
  const { length: A, depth: D } = f;
  f.put('floor-tile', A / 2, D / 2, A, D, 0.01, 'front', 0xa89a84, false);
  f.put('rib-boat', A * 0.45, D * 0.46, 2.3, Math.min(5.6, A - 3.4), 1.7, 'right', 0xe9e4d6);
  f.put('outboard', A * 0.2, D - 0.4, 0.9, 0.7, 1.5, 'front', 0x2a2b2d);
  f.put('outboard', A * 0.36, D - 0.4, 0.9, 0.7, 1.5, 'front', 0xe9e4d6);
  f.put('bench', A * 0.62, D - 0.4, 2.0, 0.75, 0.95, 'front', 0x5f6b73);
  f.put('cabinet', A * 0.88, D - 0.3, 1.0, 0.5, 1.8, 'front', 0x1f4f7a);
  f.put('shelf', 0.25, D * 0.35, 1.8, 0.45, 1.9, 'right', 0x9aa3a8);
  f.put('drums', 0.35, D * 0.72, 1.3, 0.65, 0.9, 'right', 0xd94f3d);
  f.put('life-ring', A - 0.05, D * 0.45, 0.75, 0.1, 0.75, 'left', 0xe0562b, false, 1.4);
  f.put('lining', A / 2, D - 0.012, A, 0.02, 1.2, 'front', 0xcfd8dc, false);
  stripLights(f, 2);
  return f.out;
}
