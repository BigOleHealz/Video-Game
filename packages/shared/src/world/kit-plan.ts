import { createRng } from '../rng';
import type { BlockLayout, Footprint } from './block';
import { FACING_SIDE, venueOf } from './venues';

/**
 * Turns a building footprint from the layout into kit piece placements. Pure and deterministic
 * (seeded by building id), so every client builds the same city, and testable without a GPU.
 * The grid numbers mirror tools/assets/src/kit.ts.
 */
export const MODULE = 3;
export const FLOOR = 3.5;
export const GROUND = 4.5;
export const PARAPET = 1.2;
const MIN_FLOOR = 3.1;
const MAX_FLOOR = 3.9;

export type Style = 'cafe' | 'deco' | 'balcony' | 'glass' | 'shops' | 'hotel' | 'bank' | 'club' | 'casino' | 'garage' | 'house';

export interface Placement {
  piece: string;
  /** Where the piece's origin lands, and its rotation about +Y (local +X turns to the facade direction). */
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Per-axis stretch so the grid fits the footprint exactly (always close to 1). */
  sx: number;
  sy: number;
  sz: number;
  /** Added to the piece's metre UVs so textures run on across modules and floors. */
  u: number;
  v: number;
  /** sRGB hex tints: stucco takes `tint`, awnings take `accent`. */
  tint: number;
  accent: number;
  /** 0 = dark at night, otherwise how bright this window glows. */
  lit: number;
  /** Interior dressing, which is never part of a destruction chunk. */
  interior?: boolean;
}

/**
 * Walk-in doorways: the open variants of the kit's door pieces (no door leaf, just the frame), used on destructible
 * buildings, which are walk-in. The opening in the piece's own frame (x along the facade from the module start, y up,
 * before the placement's stretch). Mirrors tools/assets/src/kit.ts.
 */
export const DOOR_OPENINGS: Readonly<Record<string, { x0: number; x1: number; top: number }>> = {
  'ground-storefront-door-open': { x0: 0.2, x1: 1.3, top: 3.2 },
  'ground-door-open': { x0: 0.8, x1: 2.2, top: 2.7 },
  // A venue's open front (venues.ts openFront): a bay the width of the module under a rolled-up shutter.
  'ground-rollup-open': { x0: 0.2, x1: 2.8, top: 3.4 },
};

/** Miami Beach deco pastels. */
const PASTELS = [0xf4c9c4, 0xc3e5d8, 0xf6dcb4, 0xf3eee2, 0xc8ddef, 0xf3e5a8, 0xe6d5ec];
const ACCENTS = [0x2f7f73, 0xd2574a, 0x26476e, 0xe0a33a];

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** The look of each landmark kind; ordinary buildings pick by height and a hash of their id. */
export function styleFor(b: Footprint): Style {
  switch (b.kind) {
    case 'cafe':
      return 'cafe';
    case 'bank':
      return 'bank';
    case 'club':
      return 'club';
    case 'casino':
      return 'casino';
    case 'garage':
      return 'garage';
    case 'storefront':
      return 'shops';
    case 'apartments':
      return 'balcony';
    case 'house':
      // A home, not a shop: a front door between punched windows, no storefront glass or awnings.
      return 'house';
    case 'hero':
      // One hero tower is a Deco hotel, the rest are glass; the hotel is the one with a name that says so. On
      // Lantern Point, Palazzo Mare is limestone with bronze trim and Casa Luma (with its wings) modern glass, until
      // the estates get facades of their own.
      if (b.id === 'estate-palazzo-mare') return 'bank';
      return b.name?.startsWith('Hotel') ? 'hotel' : 'glass';
    case 'tower':
      return b.h >= 26 ? 'glass' : (['deco', 'balcony'] as const)[hash(b.id) % 2]!;
  }
  return b.h <= 10 ? 'shops' : (['deco', 'balcony', 'deco'] as const)[hash(b.id) % 3]!;
}

/** Fixed colours for the landmarks (sRGB stucco tint, accent for awnings and trim metal). */
const LANDMARK: Partial<Record<Style, { tint: number; accent: number; lit: number }>> = {
  cafe: { tint: 0xf4c9c4, accent: 0x2f7f73, lit: 0.4 },
  glass: { tint: 0xe9e6df, accent: 0x2b2d2f, lit: 0.55 },
  hotel: { tint: 0xf3eee2, accent: 0x2f7f73, lit: 0.5 },
  // Limestone-coloured stucco, bronze trim.
  bank: { tint: 0xe6dfcc, accent: 0x6b4f2a, lit: 0.25 },
  // Black lacquer box: the neon does the talking (client club-lucero.ts).
  club: { tint: 0x1e1a22, accent: 0x0d0b10, lit: 0 },
  // Gold-washed Art Deco with teal trim.
  // Cream travertine with brass trim.
  casino: { tint: 0xeadcb8, accent: 0x9a6b1f, lit: 0.7 },
  garage: { tint: 0xd8d3c6, accent: 0x7a2b22, lit: 0.2 },
};

export interface Side {
  /** Facade start corner, direction along it, outward normal. */
  ox: number;
  oz: number;
  dx: number;
  dz: number;
  length: number;
  street: boolean;
}

/** The four facades, each running so that direction x up = outward normal (a proper rotation). */
export function sides(b: Footprint, layout: BlockLayout): Side[] {
  const [x0, x1, z0, z1] = [b.x - b.w / 2, b.x + b.w / 2, b.z - b.d / 2, b.z + b.d / 2];
  const faces = (nx: number, nz: number): boolean =>
    b.front ? b.front === (nz < 0 ? 'n' : nz > 0 ? 's' : nx > 0 ? 'e' : 'w') : layout.roads.some((r) => {
      // A road that fronts only what it runs past (Cayo Pilar's streets) doesn't turn faces far along its line into fronts.
      if (r.frontsAlong) {
        const [lo, hi] = r.axis === 'ns' ? [z0, z1] : [x0, x1];
        if (Math.max(r.from, r.to) < lo - 16 || Math.min(r.from, r.to) > hi + 16) return false;
      }
      if (nx !== 0 && r.axis === 'ns') return nx > 0 ? r.at > x1 && r.at - x1 < 16 : r.at < x0 && x0 - r.at < 16;
      if (nz !== 0 && r.axis === 'ew') return nz > 0 ? r.at > z1 && r.at - z1 < 16 : r.at < z0 && z0 - r.at < 16;
      return false;
    });
  return [
    { ox: x1, oz: z0, dx: -1, dz: 0, length: b.w, street: faces(0, -1) },
    { ox: x1, oz: z1, dx: 0, dz: -1, length: b.d, street: faces(1, 0) },
    { ox: x0, oz: z1, dx: 1, dz: 0, length: b.w, street: faces(0, 1) },
    { ox: x0, oz: z0, dx: 0, dz: 1, length: b.d, street: faces(-1, 0) },
  ];
}

export interface Storeys {
  ground: number;
  floors: number;
  floorHeight: number;
  parapet: number;
  roof: number;
}

/** The ground floor may grow this tall (taller on single-storey buildings), and the parapet may vary by this much, to soak up the remainder. */
const MAX_GROUND = 6;
const MAX_GROUND_SINGLE = 6.8;
const MIN_PARAPET = 0.9;
const MAX_PARAPET = 1.7;

/**
 * Splits a roof height into a ground floor, upper floors on the grid, and a parapet. Floor heights
 * stay within 3.1 to 3.9 m; whatever the floors can't take goes first to a taller ground floor
 * (lobbies run high anyway), then to the parapet, so no height gets a giant parapet.
 */
export function storeys(h: number): Storeys {
  const minGround = Math.min(GROUND, h - 1);
  let best: Storeys | undefined;
  let bestCost = Infinity;
  for (let floors = 0; floors * MIN_FLOOR <= h; floors++) {
    const maxGround = floors ? MAX_GROUND : MAX_GROUND_SINGLE;
    for (let k = 0; minGround + k * 0.05 <= maxGround + 1e-9; k++) {
      const ground = minGround + k * 0.05;
      const floorHeight = floors ? Math.min(MAX_FLOOR, Math.max(MIN_FLOOR, (h - ground - PARAPET) / floors)) : FLOOR;
      const upper = floors * floorHeight;
      const parapet = h - upper - ground;
      if (parapet < 0.3) continue;
      const off = parapet < MIN_PARAPET ? MIN_PARAPET - parapet : parapet > MAX_PARAPET ? parapet - MAX_PARAPET : 0;
      const cost = off * 100 + Math.abs(parapet - PARAPET) * 0.5 + (ground - minGround) + floors * Math.abs(floorHeight - FLOOR) * 0.3;
      if (cost < bestCost) {
        bestCost = cost;
        best = { ground, floors, floorHeight, parapet, roof: ground + upper };
      }
    }
  }
  return best ?? { ground: minGround, floors: 0, floorHeight: FLOOR, parapet: h - minGround, roof: minGround };
}

/**
 * A tower, apartment block or hero tower that is a walk-in: its street floor is one open lobby with a door per street
 * front, it is drawn whole in the merged kit city until it is first damaged, and its partitions are light walls that
 * hold nothing up (its facade carries the floors). It breaks all the way down to the street like any walk-in (owner's
 * rule since 2026-12-03; it used to lose its upper floors only).
 */
export function towerWalkIn(b: Footprint, s: Storeys = storeys(b.h)): boolean {
  return !!b.destructible && (b.kind === 'tower' || b.kind === 'hero' || b.kind === 'apartments') && s.floors >= 4;
}

/** A building's stucco colour (sRGB hex): what its walls are painted, and so the colour of the rubble they leave. */
export function buildingTint(b: Footprint): number {
  return LANDMARK[styleFor(b)]?.tint ?? PASTELS[hash(b.id) % PASTELS.length]!;
}

const PLANNED = new WeakMap<BlockLayout, WeakMap<Footprint, readonly Placement[]>>();

/**
 * A building's kit pieces with nothing kept clear, planned once per layout: the walk-in plan's doorways and balcony
 * doors, the balconies' fixtures and the glass all read the same plan, and each used to plan it again (most of a room's
 * opening time went to repeats). Read only: anything that changes pieces plans its own with planBuilding.
 */
export function plannedPieces(b: Footprint, layout: BlockLayout): readonly Placement[] {
  let byBuilding = PLANNED.get(layout);
  if (!byBuilding) PLANNED.set(layout, (byBuilding = new WeakMap()));
  let pieces = byBuilding.get(b);
  if (!pieces) byBuilding.set(b, (pieces = planBuilding(b, layout)));
  return pieces;
}

export function planBuilding(b: Footprint, layout: BlockLayout, keepClear: readonly { x0: number; x1: number; z0: number; z1: number }[] = []): Placement[] {
  const style = styleFor(b);
  const rng = createRng(hash(b.id));
  const fixed = LANDMARK[style];
  const tint = buildingTint(b);
  const accent = fixed?.accent ?? ACCENTS[hash(b.id + 'a') % ACCENTS.length]!;
  const s = storeys(b.h);
  const out: Placement[] = [];
  const litChance = fixed?.lit ?? 0.4;
  const lit = () => (rng.next() < litChance ? 0.55 + rng.next() * 0.45 : 0);
  /** Styles with Deco fins up the middle of their street fronts, and those with stepped parapets. */
  const finned = style === 'deco' || style === 'hotel' || style === 'casino';
  const stepped = style === 'deco' || style === 'shops' || style === 'cafe' || style === 'bank';

  const faces = sides(b, layout);
  const venue = b.destructible ? venueOf(b.id) : null;
  const fallbackDoor = faces.some((f) => f.street) ? null : faces.reduce((a, f) => (f.length > a.length ? f : a));
  for (const side of faces) {
    const yaw = Math.atan2(-side.dz, side.dx);
    const n = Math.max(1, Math.round(side.length / MODULE));
    const sx = side.length / n / MODULE;
    const put = (piece: string, i: number, y: number, sy: number, extra?: Partial<Placement>, along = i * MODULE * sx) => {
      // Built whole, then `extra` laid over it: the same keys in the same order as spreading, without the spreads' cost.
      const p: Placement = { piece, x: side.ox + side.dx * along, y, z: side.oz + side.dz * along, yaw, sx, sy, sz: 1, u: i * MODULE, v: y, tint, accent, lit: 0 };
      if (extra) Object.assign(p, extra);
      out.push(p);
    };
    const mid = Math.floor(n / 2);

    // Ground floor.
    const gsy = s.ground / GROUND;
    for (let i = 0; i < n; i++) {
      let piece: string;
      let shade: 'awning' | 'canopy' | undefined;
      if (!side.street) {
        piece = style === 'garage' && i % 2 === 0 ? 'ground-garage-door' : i % 2 ? (style === 'house' ? 'ground-window-house' : 'ground-window') : 'ground-wall';
      } else {
        switch (style) {
          case 'cafe':
            piece = i === 0 ? 'ground-storefront-door' : 'ground-storefront';
            shade = 'awning';
            break;
          case 'shops':
            piece = i % 3 === 1 ? 'ground-storefront-door' : 'ground-storefront';
            shade = 'awning';
            break;
          case 'glass':
          case 'deco':
            piece = i % 3 === 1 ? 'ground-storefront-door' : 'ground-storefront';
            break;
          case 'hotel':
            // A glazed lobby with the entrance under a canopy in the middle.
            piece = i === mid ? 'ground-storefront-door' : 'ground-storefront';
            if (Math.abs(i - mid) <= 1) shade = 'canopy';
            break;
          case 'casino':
            // Glass the whole way along, under one continuous porte-cochère canopy.
            piece = i % 3 === 1 ? 'ground-storefront-door' : 'ground-storefront';
            // The resort tower's porte-cochere is the forecourt's bronze fan canopy, not a flat slab.
            if (b.h < 60) shade = 'canopy';
            break;
          case 'bank':
            piece = i === mid ? 'ground-door' : 'ground-window';
            break;
          case 'club':
            // Blank walls and one guarded door.
            piece = i === mid ? 'ground-door' : 'ground-wall';
            break;
          case 'garage':
            piece = i === 0 ? 'ground-storefront-door' : i === 1 ? 'ground-storefront' : 'ground-garage-door';
            break;
          case 'house':
            // A home's front: the front door in the middle, house windows either side.
            piece = i === mid ? 'ground-door' : 'ground-window-house';
            break;
          default:
            piece = i === mid ? 'ground-door' : 'ground-window';
        }
      }
      // A walk-in building's doors stand open (a tower's too: its lobby is walk-in);
      // one with no street front still gets a door, in the middle of its longest side.
      const walkIn = !!b.destructible;
      // A tower's lobby has one way in per street front, in the middle, leaving its corners for the stairwell.
      if (walkIn && side.street && towerWalkIn(b, s)) {
        if (i !== mid && piece === 'ground-storefront-door') piece = 'ground-storefront';
        if (i !== mid && piece === 'ground-door') piece = 'ground-window';
        if (i === mid && piece === 'ground-storefront') piece = 'ground-storefront-door';
        if (i === mid && piece === 'ground-window') piece = 'ground-door';
      }
      if (walkIn && (piece === 'ground-storefront-door' || piece === 'ground-door')) piece += '-open';
      if (walkIn && side === fallbackDoor && i === mid) piece = 'ground-door-open';
      // A venue's street front: open bays under roll-up shutters, or a side with no doors.
      const sideIndex = faces.indexOf(side);
      if (venue?.openFront && FACING_SIDE[venue.openFront] === sideIndex) {
        piece = 'ground-rollup-open';
        shade = undefined;
      }
      const closed = venue?.closed?.find((c) => FACING_SIDE[c.side] === sideIndex);
      // A closed back wall still faces a street: punched windows between plain bays, like a side street's, not a blank slab.
      if (closed) piece = closed.as === 'glass' ? 'ground-storefront' : i % 2 ? 'ground-window' : 'ground-wall';
      put(piece, i, 0, gsy, { lit: piece === 'ground-wall' || piece === 'ground-garage-door' ? 0 : lit() });
      if (shade === 'awning' && piece.startsWith('ground-storefront')) put('awning', i, 3.45 * gsy, 1);
      if (shade === 'canopy') put('canopy', i, 3.3 * gsy, 1);
      if (style === 'bank' && i > 0) put('pilaster', i, 0, gsy * (GROUND / FLOOR));
      // The porte-cochère stands on columns.
      if (style === 'casino' && side.street && b.h >= 60 && i > 0 && i % 2 === 0) put('pilaster', i, 0, gsy * (GROUND / FLOOR));
    }
    put('corner-ground', 0, 0, gsy, {}, 0);
    for (let i = 0; i < n; i++) put('band', i, s.ground, 1);

    // Upper floors.
    const fsy = s.floorHeight / FLOOR;
    const fin = finned && (side.street || (style === 'casino' && b.h >= 60)) && n >= 3;
    for (let f = 0; f < s.floors; f++) {
      const y = s.ground + f * s.floorHeight;
      const top = f === s.floors - 1;
      for (let i = 0; i < n; i++) {
        let piece: string;
        switch (style) {
          case 'glass':
            piece = 'wall-curtain';
            break;
          case 'balcony':
            piece = i % 2 === 1 ? 'wall-balcony' : 'wall-window';
            break;
          case 'shops':
          case 'garage':
            piece = 'wall-window-wide';
            break;
          case 'bank':
            piece = 'wall-window';
            break;
          case 'club':
            piece = i % 2 === 1 ? 'wall-porthole' : 'wall-plain';
            break;
          case 'hotel':
            // Balconies on the end bays, eyebrowed windows between, the top floor ringed in portholes.
            if (fin && i === mid) piece = 'wall-plain';
            else if (top) piece = 'wall-porthole';
            else if (i === 0 || i === n - 1) piece = 'wall-balcony';
            else piece = 'wall-window-eyebrow';
            break;
          default:
            if (fin && i === mid) piece = 'wall-plain';
            else if (i === 0 || i === n - 1) piece = f % 2 ? 'wall-porthole' : 'wall-window';
            else piece = 'wall-window-eyebrow';
        }
        put(piece, i, y, fsy, { lit: piece === 'wall-plain' ? 0 : lit() });
        if ((style === 'glass' || style === 'bank') && i > 0) put('pilaster', i, y, fsy, {}, i * MODULE * sx);
        if (f > 0 && style !== 'glass' && style !== 'bank') put('band', i, y, 1);
      }
      if (fin) put('fin', mid, y, fsy, { lit: 0 }, (mid + 0.5) * MODULE * sx);
      // The casino runs a pair of extra fins up its street fronts, a third of the way in from each end.
      if (fin && style === 'casino' && n >= 7) for (const k of [Math.floor(n / 4), n - 1 - Math.floor(n / 4)]) put('fin', k, y, fsy, { lit: 0 }, (k + 0.5) * MODULE * sx);
      put('corner', 0, y, fsy, {}, 0);
    }

    // Parapet.
    const psy = s.parapet / PARAPET;
    const crowns = new Set<number>(fin ? [] : side.street && stepped ? [mid] : []);
    for (let i = 0; i < n; i++) put(crowns.has(i) ? 'parapet-deco' : 'parapet', i, s.roof, psy);
    if (fin) {
      put('fin-top', mid, s.roof, psy, {}, (mid + 0.5) * MODULE * sx);
      if (style === 'casino' && n >= 7) for (const k of [Math.floor(n / 4), n - 1 - Math.floor(n / 4)]) put('fin-top', k, s.roof, psy, {}, (k + 0.5) * MODULE * sx);
    }
  }

  // Roof slab on the grid, then rooftop units clear of the parapet.
  const nx = Math.max(1, Math.round(b.w / MODULE));
  const nz = Math.max(1, Math.round(b.d / MODULE));
  const rsx = b.w / nx / MODULE;
  const rsz = b.d / nz / MODULE;
  const x0 = b.x - b.w / 2;
  const z0 = b.z - b.d / 2;
  for (let i = 0; i < nx; i++) {
    for (let k = 0; k < nz; k++) {
      const x = x0 + i * MODULE * rsx;
      const z = z0 + (k + 1) * MODULE * rsz;
      out.push({ piece: 'roof', x, y: s.roof, z, yaw: 0, sx: rsx, sy: 1, sz: rsz, u: i * MODULE, v: k * MODULE, tint, accent, lit: 0 });
      if (style === 'cafe') out.push({ piece: 'interior-floor', x, y: 0, z, yaw: 0, sx: rsx, sy: 1, sz: rsz, u: i * MODULE, v: k * MODULE, tint, accent, lit: 0, interior: true });
    }
  }
  if (style === 'cafe') {
    // A counter along the back of the café, facing the street corner.
    const base = { sx: 1, sy: 1, sz: 1, u: 0, v: 0, tint, accent, lit: 0 };
    // Counter along the back wall (turned to face the street), shelving behind it.
    out.push({ ...base, piece: 'interior-counter', x: x0 + b.w - 4, y: 0, z: z0 + b.d - 2.5, yaw: Math.PI, sx: 2, interior: true });
    // Bistro tables along the street windows on the two street sides.
    const streetZ = sides(b, layout)[0]!.street;
    const streetX = sides(b, layout)[1]!.street;
    const tables: [number, number][] = [];
    if (streetZ) for (let x = x0 + 2.5; x < x0 + b.w - 4; x += 3) tables.push([x, z0 + 1.8]);
    if (streetX) for (let z = z0 + 4.5; z < z0 + b.d - 4; z += 3) tables.push([x0 + b.w - 1.8, z]);
    tables.forEach(([x, z], i) => out.push({ ...base, piece: 'interior-table', x, y: 0, z, yaw: (i % 2) * (Math.PI / 2), interior: true }));
    // Pendants over the counter and the tables. They hang from the roof, so they fall with it.
    for (let x = x0 + b.w - 9.5; x < x0 + b.w - 3; x += 2.5) out.push({ ...base, piece: 'interior-pendant', x, y: s.roof - 0.25, z: z0 + b.d - 3.4, yaw: 0, lit: 1 });
    for (const [x, z] of tables.filter((_, i) => i % 2 === 0)) out.push({ ...base, piece: 'interior-pendant', x, y: s.roof - 0.25, z, yaw: 0, lit: 0.85 });
  }
  // A walk-in building with stairs has its own roof bulkhead (walk-in.ts), so no decorative one; the other units keep clear of it.
  const bulkhead = b.destructible && s.floors > 0;
  // A house's hip roof (client house-roofs.ts) covers its flat roof: nothing stands on it.
  const props = style === 'house' ? [] : style === 'cafe' ? ['roof-hvac'] : bulkhead ? ['roof-hvac', 'roof-hvac'] : b.h > 20 ? ['roof-stair', 'roof-hvac', 'roof-hvac', 'roof-tank'] : ['roof-hvac', 'roof-hvac', 'roof-stair'];
  props.forEach((piece, i) => {
    // Up to a few tries for a spot clear of `keepClear` (a unit is 3 m across at most, whichever way it faces).
    let px = 0;
    let pz = 0;
    for (let attempt = 0; attempt < 8; attempt++) {
      px = b.x + (rng.next() - 0.5) * Math.max(0, b.w - 7);
      pz = b.z + (i - (props.length - 1) / 2) * Math.min(4, (b.d - 6) / props.length) + 1 + (attempt > 0 ? (rng.next() - 0.5) * Math.max(0, b.d - 8) : 0);
      if (!keepClear.some((r) => px > r.x0 - 3.2 && px < r.x1 + 3.2 && pz > r.z0 - 3.2 && pz < r.z1 + 3.2)) break;
    }
    if (keepClear.some((r) => px > r.x0 - 3.2 && px < r.x1 + 3.2 && pz > r.z0 - 3.2 && pz < r.z1 + 3.2)) return;
    out.push({ piece, x: px, y: s.roof, z: pz, yaw: (Math.floor(rng.next() * 4) * Math.PI) / 2, sx: 1, sy: 1, sz: 1, u: 0, v: 0, tint, accent, lit: 0 });
  });
  return out;
}
