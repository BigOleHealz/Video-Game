import { createRng, type Rng } from '../rng';
import { insideLand, polygonDistance, type Road } from './block';
import { CAYO_PILAR, CAYO_PILAR_ROADS, PILAR_END_EAST, PILAR_END_WEST, PILAR_STREET_WIDTH, UNDER_DECK } from './cayo-pilar';
import { PIER_XS, pierBoxes } from './isla-highway';
import { CROSSING_Z } from './isla-larga';
import { PILAR_RAMP_ROADS } from './airport-interchange';

/**
 * The camp under the highway on Cayo Pilar (ported from the brother's fork, docs/PLAN.md "Port the brother's airport,
 * Mudshark Tunnel, Cayo Pilar and Fort Boomer"; re-fitted to our crossing: one column under the median at each pier): the people who live in the shade of the
 * deck between the end streets, in small camps of tents and tarps round a fire in an oil drum, with what they have
 * gathered (a mattress, a sofa, a shopping cart, pallets), the trash that piles up where nobody collects it, and the
 * cars left to rot in the open middle between the piers. This module is the layout (shared, so the server's colliders
 * and every client's drawing agree); the people and their dogs come in their own module.
 *
 * Gritty, never a caricature: the camps are ordered, lived-in homes, kept apart from the streets that cross under.
 */

export enum CampKind {
  /** A dome tent, its door facing the camp's fire. */
  Tent,
  /** A tarp lean-to on two poles over a pallet floor. */
  Tarp,
  /** A 55-gallon oil drum; with `fire`, burning wood and trash for warmth and cooking. */
  Drum,
  /** An abandoned car: stripped, tyres flat, glass gone (`v` picks its body and paint). */
  Car,
  /** A pile of full trash bags. */
  Trash,
  /** A mattress on the ground. */
  Mattress,
  /** A dumped sofa, pulled up to the fire. */
  Sofa,
  /** A shopping cart loaded with belongings. */
  Cart,
  /** A stack of pallets (firewood). */
  Pallets,
  /** Flattened and folded cardboard boxes. */
  Boxes,
  /** A dark stain on the ground: spilt oil, ash, run-off. */
  Grime,
  /** A scrap of litter: a can, a bottle, paper, a cup. */
  Litter,
  /** An upturned crate by the fire: a seat. */
  Crate,
}

export interface CampItem {
  kind: CampKind;
  x: number;
  z: number;
  /** Heading (rad), yaw 0 facing -Z like everything else. */
  yaw: number;
  /** 0..1, picks the item's variant (colour, size, which car) so every client draws the same one. */
  v: number;
  /** A drum with a fire in it. */
  fire?: boolean;
}

/** Each kind's footprint: half its length (along its heading's side axis, x) and depth (z), and its height (m). */
export const CAMP_SHAPE: Record<CampKind, { hx: number; hz: number; h: number; solid: boolean }> = {
  [CampKind.Tent]: { hx: 1.1, hz: 1.0, h: 1.25, solid: true },
  [CampKind.Tarp]: { hx: 1.5, hz: 1.2, h: 1.7, solid: true },
  [CampKind.Drum]: { hx: 0.3, hz: 0.3, h: 0.88, solid: true },
  [CampKind.Car]: { hx: 0.92, hz: 2.3, h: 1.35, solid: true },
  [CampKind.Trash]: { hx: 0.9, hz: 0.7, h: 0.6, solid: false },
  [CampKind.Mattress]: { hx: 0.48, hz: 0.98, h: 0.2, solid: false },
  [CampKind.Sofa]: { hx: 1.0, hz: 0.45, h: 0.85, solid: true },
  [CampKind.Cart]: { hx: 0.3, hz: 0.48, h: 1.0, solid: true },
  [CampKind.Pallets]: { hx: 0.6, hz: 0.5, h: 0.5, solid: true },
  [CampKind.Boxes]: { hx: 0.7, hz: 0.6, h: 0.35, solid: false },
  [CampKind.Grime]: { hx: 1.4, hz: 1.1, h: 0.02, solid: false },
  [CampKind.Litter]: { hx: 0.15, hz: 0.15, h: 0.1, solid: false },
  [CampKind.Crate]: { hx: 0.2, hz: 0.2, h: 0.4, solid: true },
};

/** Clearance kept from the strip's edges (the deck's shadow line) and from the sidewalks of the streets crossing under (m). */
const EDGE = 1.2;
const SIDEWALK = 3;
/** Clearance round a pier column (m). */
const COLUMN_CLEAR = 0.8;
/** Gap between two items that stand (m); flat things (stains, litter) may lie under or against anything. */
const GAP = 0.5;

/** The camp's extent along the deck: from past the west end street's sidewalk to short of the east one's. */
export const CAMP_WEST = PILAR_END_WEST + PILAR_STREET_WIDTH / 2 + SIDEWALK + 2;
export const CAMP_EAST = PILAR_END_EAST - PILAR_STREET_WIDTH / 2 - SIDEWALK - 2;

const radius = (k: CampKind): number => Math.hypot(CAMP_SHAPE[k].hx, CAMP_SHAPE[k].hz);

/** The streets that cross the strip (and the ramp streets at its edges), kept clear with their sidewalks. */
const STREETS: readonly Road[] = [...CAYO_PILAR_ROADS, ...PILAR_RAMP_ROADS];

function onStreet(x: number, z: number, r: number, sidewalk = SIDEWALK): boolean {
  return STREETS.some((s) => {
    const [u, v] = s.axis === 'ns' ? [x, z] : [z, x];
    return Math.abs(u - s.at) < s.width / 2 + sidewalk + r && v > s.from - sidewalk - r && v < s.to + sidewalk + r;
  });
}

/** The crossing's pier columns under the camp: one under the median at each pier (isla-highway.ts pierBoxes), x and z half sizes. */
export function campColumns(): { x: number; z: number; hx: number; hz: number }[] {
  const out: { x: number; z: number; hx: number; hz: number }[] = [];
  for (const x of PIER_XS) {
    if (x < PILAR_END_WEST - 20 || x > PILAR_END_EAST + 20) continue;
    const column = pierBoxes(x, 0)[1];
    if (column) out.push({ x, z: column.z, hx: column.sx / 2, hz: column.sz / 2 });
  }
  return out;
}

/** The camp's layout, seeded so it never changes; built once per process. */
function build(): CampItem[] {
  const rng = createRng(0xca_a9);
  const out: CampItem[] = [];
  const columns = campColumns();
  const fits = (kind: CampKind, x: number, z: number): boolean => {
    const s = CAMP_SHAPE[kind];
    const r = radius(kind);
    const flat = !s.solid && s.h < 0.3;
    if (x - r < CAMP_WEST || x + r > CAMP_EAST) return false;
    if (z - r < UNDER_DECK.north + EDGE || z + r > UNDER_DECK.south - EDGE) return false;
    if (!insideLand(CAYO_PILAR, x, z) || polygonDistance(CAYO_PILAR.outline!, x, z) > -r - 4) return false;
    if (onStreet(x, z, r)) return false;
    for (const c of columns) if (Math.abs(x - c.x) < c.hx + r + COLUMN_CLEAR && Math.abs(z - c.z) < c.hz + r + COLUMN_CLEAR) return false;
    if (flat) return true;
    for (const o of out) {
      const so = CAMP_SHAPE[o.kind];
      if (!so.solid && so.h < 0.3) continue;
      if (Math.hypot(o.x - x, o.z - z) < r + radius(o.kind) + GAP) return false;
    }
    return true;
  };
  /** Places `kind` near (x, z), within `spread` m, facing `face` (or turned at random); false if nowhere fits. */
  const place = (kind: CampKind, x: number, z: number, spread: number, face?: { x: number; z: number }, extra: Partial<CampItem> = {}): CampItem | null => {
    for (let t = 0; t < 14; t++) {
      const a = rng.next() * Math.PI * 2;
      const d = t === 0 ? 0 : spread * Math.sqrt(rng.next());
      const px = x + Math.cos(a) * d;
      const pz = z + Math.sin(a) * d;
      if (!fits(kind, px, pz)) continue;
      // Facing (x, z) from its spot: yaw 0 faces -Z.
      const yaw = face ? Math.atan2(-(face.x - px), -(face.z - pz)) + (rng.next() - 0.5) * 0.4 : rng.next() * Math.PI * 2;
      const item: CampItem = { kind, x: px, z: pz, yaw, v: rng.next(), ...extra };
      out.push(item);
      return item;
    }
    return null;
  };

  // The bays between the piers that stand on the island.
  const piers = [...new Set(columns.map((c) => c.x))].sort((a, b) => a - b);
  const bays: [number, number][] = [];
  for (let i = 0; i + 1 < piers.length; i++) bays.push([piers[i]!, piers[i + 1]!]);
  if (piers.length) {
    bays.unshift([CAMP_WEST, piers[0]!]);
    bays.push([piers.at(-1)!, CAMP_EAST]);
  }
  // The middle under the median, between the piers' columns, where the cars were left.
  const middle = CROSSING_Z;
  for (const [x0, x1] of bays) {
    if (x1 - x0 < 14) continue;
    const mid = (x0 + x1) / 2;
    // Camps each side of the column row, under each carriageway, between the median's columns and the deck's edge.
    for (const band of [(UNDER_DECK.north + CROSSING_Z) / 2 - 1, (UNDER_DECK.south + CROSSING_Z) / 2 + 1]) {
      // Two camps to a side where the bay is long enough (a full 60 m bay), one in a short one.
      const spots = x1 - x0 > 54 ? [mid - 13, mid + 13] : [mid];
      for (const at of spots) if (rng.next() < 0.8) camp(rng, place, at + (rng.next() - 0.5) * 6, band);
    }
    // A car or two left in the open middle, nose along the deck.
    const cars = rng.next() < 0.45 ? 1 : rng.next() < 0.35 ? 2 : 0;
    for (let i = 0; i < cars; i++) {
      const at = { x: x0 + 8 + rng.next() * (x1 - x0 - 16), z: middle + (rng.next() - 0.5) * 2 };
      const car = place(CampKind.Car, at.x, at.z, 3);
      if (car) car.yaw = (rng.next() < 0.5 ? Math.PI / 2 : -Math.PI / 2) + (rng.next() - 0.5) * 0.5;
      if (car) for (let k = 0; k < 4; k++) place(CampKind.Litter, car.x, car.z, 4);
    }
  }
  // Litter blown into the gutters of the streets that pass under the deck.
  for (const s of CAYO_PILAR_ROADS.filter((r) => r.underpass)) {
    for (let k = 0; k < 18; k++) {
      const z = UNDER_DECK.north - 6 + rng.next() * (UNDER_DECK.south - UNDER_DECK.north + 12);
      const side = rng.next() < 0.5 ? -1 : 1;
      const x = s.at + side * (s.width / 2 - 0.3 - rng.next() * 1.2);
      out.push({ kind: CampKind.Litter, x, z, yaw: rng.next() * Math.PI * 2, v: rng.next() });
    }
  }
  return out;
}

/** One camp round its fire at (x, z): the shelters in a ring facing it, what they have, their trash and litter. */
function camp(rng: Rng, place: (kind: CampKind, x: number, z: number, spread: number, face?: { x: number; z: number }, extra?: Partial<CampItem>) => CampItem | null, x: number, z: number): void {
  const drum = place(CampKind.Drum, x, z, 3, undefined, { fire: rng.next() < 0.75 });
  if (!drum) return;
  const fire = { x: drum.x, z: drum.z };
  // A seat or two by the fire: upturned crates, turned to it.
  for (let i = 1 + rng.int(0, 2); i > 0; i--) {
    const a = rng.next() * Math.PI * 2;
    place(CampKind.Crate, fire.x + Math.cos(a) * 1.6, fire.z + Math.sin(a) * 1.6, 0.6, fire);
  }
  const shelters = 3 + rng.int(0, 3);
  const turn = rng.next() * Math.PI * 2;
  for (let i = 0; i < shelters; i++) {
    const a = turn + (i / shelters) * Math.PI * 2;
    const d = 4 + rng.next() * 2;
    place(rng.next() < 0.7 ? CampKind.Tent : CampKind.Tarp, fire.x + Math.cos(a) * d * 1.8, fire.z + Math.sin(a) * d * 0.7, 2.5, fire);
  }
  const things = [CampKind.Mattress, CampKind.Sofa, CampKind.Cart, CampKind.Pallets, CampKind.Boxes];
  for (let i = 1 + rng.int(0, 2); i > 0; i--) place(things[rng.int(0, things.length)]!, fire.x, fire.z, 6, fire);
  for (let i = 1 + rng.int(0, 2); i > 0; i--) place(CampKind.Trash, fire.x + (rng.next() - 0.5) * 14, fire.z, 3);
  for (let i = 2 + rng.int(0, 2); i > 0; i--) place(CampKind.Grime, fire.x, fire.z, 6);
  for (let i = 8 + rng.int(0, 7); i > 0; i--) place(CampKind.Litter, fire.x, fire.z, 10);
}

/** The camp under the highway, in placement order (a constant of the world). */
export const PILAR_CAMP: readonly CampItem[] = build();

/** The extent of the camp's items (for drawing it only near the camera). */
export const CAMP_BOUNDS = { west: CAMP_WEST, east: CAMP_EAST, north: UNDER_DECK.north, south: UNDER_DECK.south } as const;

/** Colliders for the camp's solid things: boxes turned by `yaw`, standing on the ground. */
export function pilarCampStatics(): { x: number; y: number; z: number; hx: number; hy: number; hz: number; yaw: number }[] {
  return PILAR_CAMP
    .filter((c) => CAMP_SHAPE[c.kind].solid)
    .map((c) => {
      const s = CAMP_SHAPE[c.kind];
      return { x: c.x, y: s.h / 2, z: c.z, hx: s.hx, hy: s.h / 2, hz: s.hz, yaw: c.yaw };
    });
}
