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
}

type Toward = 'front' | 'back' | 'left' | 'right';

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
  put(kind: FurnitureKind, a: number, d: number, w: number, dep: number, h: number, t: Toward, tint: number, solid = true, y = 0): Furniture {
    const [x, z] = this.at(a, d);
    const f: Furniture = { kind, x, y: this.r.floor + y, z, yaw: this.yaw(t), w, d: dep, h, storey: 0, solid, tint };
    this.out.push(f);
    return f;
  }

  /** The doorways in the front wall, as spans of `a`. */
  doorSpans(): [number, number][] {
    const ew = this.front === 'e' || this.front === 'w';
    const { room } = this.r;
    const onFront = (d: Doorway): boolean => (ew ? Math.abs((this.front === 'e' ? room.x1 : room.x0) - (d.x0 + d.x1) / 2) < 0.4 : Math.abs((this.front === 's' ? room.z1 : room.z0) - (d.z0 + d.z1) / 2) < 0.4);
    return this.r.doors.filter(onFront).map((d) => {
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
    case 'bodega': return bodega(new VenueFrame(r, 's'));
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
  // The pool table toward the side wall, high-tops nearer the front.
  f.put('pool-table', A - 3.6, D * 0.48, 2.5, 1.4, 0.8, 'front', 0x1f6b45);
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
