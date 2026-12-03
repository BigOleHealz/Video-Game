import { deepSeabedY, DEEP_WRECK_SITE } from './water';

/**
 * The big shipwreck on the deep floor north of Lantern Point (water.ts DEEP_WRECK_SITE, about 43 m down): an old
 * coastal freighter of our own design, 52 m long, that broke its back and sank in two pieces. The bow section sits
 * upright, half a metre into the sand, its two cargo holds open to the sea through the torn end and the hatches. The
 * stern lies a few metres off, swung round, with the engine room open at its break and the deckhouse and bridge on
 * top. Divers can swim through all of it: into a hold through the break, through the torn bulkhead to the forward hold,
 * up through a hatch, into the fo'c'sle store, and on the stern from the engine room up a companionway into the
 * deckhouse and up the stairwell to the bridge.
 *
 * Everything solid is a box in a section's own frame, so the server and every client meet exactly the same wreck:
 * PhysicsWorld adds each as a turned cuboid (walls stop swimmers, shots and the camera), and swim.ts reads the floors
 * and ceilings from wreckFloorY / wreckCeilingY. The client draws the boxes as plates and bulkheads, and the hull's
 * curved shell from hullHalfBeam and keelRise, which the side-wall boxes follow to within a few centimetres.
 */

/**
 * A section's frame: `u` along the ship (bow +), `v` across it (starboard +), `y` up from the keel's bottom. Placed on
 * the world with Object3D's convention: u is local +x and v local +z, turned by `yaw` about +y (which turns +x toward
 * -z), with the keel's bottom at `y`.
 */
export interface WreckSection {
  name: 'bow' | 'stern';
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Where the section starts and ends along the ship (m, its u). */
  from: number;
  to: number;
}

/**
 * What a box is: the shell's side and end walls (the client draws the curved shell over them), a plate it draws as it
 * is, furniture (bunks, lockers, tables) it draws as the real thing inside the same box, or a prop (the sunken car, the bales) it draws from its own model.
 */
export type WreckPart = 'shell' | 'plate' | 'deck' | 'house' | 'fixture' | 'furniture' | 'prop';

/** A solid box in a section's frame: u, v and y ranges, turned `turn` (rad, about +y) round its own centre. */
export interface WreckBox {
  section: 0 | 1;
  part: WreckPart;
  u0: number;
  u1: number;
  v0: number;
  v1: number;
  y0: number;
  y1: number;
  turn: number;
}

/** The ship's main dimensions (m). */
export const SHIP_LENGTH = 52;
export const SHIP_HALF_BEAM = 5;
/** Top of the main deck over the keel's bottom, and of the tank top (the holds' floor). */
export const MAIN_DECK = 5.6;
export const TANK_TOP = 1.4;
/** Plate thicknesses: the shell, the decks and the bulkheads. */
export const SHELL = 0.3;
export const DECK_PLATE = 0.3;
export const BULKHEAD = 0.25;
/** The bulwark round the main deck stands this high over it. */
export const BULWARK = 1;
/** The fo'c'sle: from FOCSLE_AFT to the stem, its deck this high over the keel, its store room aft of FOCSLE_ROOM_END. */
export const FOCSLE_AFT = 14;
export const FOCSLE_DECK = 8.4;
export const FOCSLE_ROOM_END = 20;
/** Where the hull broke: the bow section ends at BREAK_BOW, the stern section starts at BREAK_STERN. */
export const BREAK_BOW = -6;
export const BREAK_STERN = -8;
/** The bulkhead between the two holds, torn open in the middle, and the forward hold's end. */
export const HOLD_BULKHEAD = 4;
/** The cargo hatches (u and v ranges): the forward one over hold 1, the aft one over hold 2. */
export const HATCHES: readonly { u0: number; u1: number; v0: number; v1: number }[] = [
  { u0: 6, u1: 12, v0: -3, v1: 3 },
  { u0: -4.5, u1: 2.5, v0: -3, v1: 3 },
];
/** The hatch coamings stand this high over the deck. */
export const COAMING = 0.9;
/** The torn opening in the hold bulkhead (v and y ranges). */
export const BULKHEAD_HOLE = { v0: -1.5, v1: 1.6, y0: TANK_TOP, y1: 4.1 } as const;
/** The deckhouse on the stern: u and v ranges, deck A's ceiling and the bridge's roof. */
export const HOUSE = { u0: -24, u1: -14, v0: -4.2, v1: 4.2 } as const;
export const DECK_A_TOP = 8.6;
export const BRIDGE_TOP = 11.6;
/** The bridge's open front window bays (either side of the console), in the stern's frame: v ranges, sill and head heights. */
export const BRIDGE_SILL = DECK_A_TOP + 0.25;
export const BRIDGE_HEAD = DECK_A_TOP + 2.45;
export const BRIDGE_WINDOWS = [{ v0: -3.22, v1: -1.18 }, { v0: 1.18, v1: 3.22 }] as const;
/** The contraband bales stacked in the forward hold, in the bow's frame (collision; the client draws the bales). */
export const BALES = { u0: 10.6, u1: 12.2, v0: 2.4, v1: 4.3, y0: TANK_TOP, y1: TANK_TOP + 0.95, turn: 0 } as const;

/** The captain's strongbox on the bridge, against the port wall across from the chart table, in the stern's frame (collision; the client draws it). */
export const STRONGBOX = { u0: -19.85, u1: -19.15, v0: -3.95, v1: -3.35, y0: DECK_A_TOP, y1: DECK_A_TOP + 0.75, turn: 0 } as const;

/** The sunken car in the forward hold, in the bow's frame: its collision box (the client fits the car model to it). */
export const SUNKEN_CAR = { u0: 6.6, u1: 10.7, v0: -4.25, v1: -2.45, y0: TANK_TOP, y1: TANK_TOP + 1.4, turn: 0.06 } as const;

/** Openings between levels, as u and v ranges: the companionway from the engine room up into deck A, and the stairwell up to the bridge. */
export const COMPANIONWAY = { u0: -17.2, u1: -15.4, v0: 1.2, v1: 3.2 } as const;
export const STAIRWELL = { u0: -22.8, u1: -21, v0: -3.4, v1: -1.4 } as const;

/** The ship's half-beam at `u` (m, outside of the shell): parallel through the middle, a fine bow and a transom stern. */
export function hullHalfBeam(u: number): number {
  if (u > 12) {
    // A fine entrance: full at first, then drawing in to a sharp stem.
    const t = Math.min(1, (u - 12) / (SHIP_LENGTH / 2 - 12));
    return Math.max(0.2, SHIP_HALF_BEAM * (1 - t ** 1.7));
  }
  if (u < -19) {
    const t = Math.min(1, (-19 - u) / (SHIP_LENGTH / 2 - 19));
    return SHIP_HALF_BEAM * (1 - 0.3 * t * t);
  }
  return SHIP_HALF_BEAM;
}

/** How far the keel rises off the bottom line at `u` (m): the forefoot sweeping up into the raked stem. */
export function keelRise(u: number): number {
  if (u <= 15) return 0;
  const t = (u - 15) / (SHIP_LENGTH / 2 - 15);
  return t * t * 3.2;
}

/** Turn and settle: both sections are sunk this far into the sand (the stern, heavier, a little more). */
const BOW_BURIED = 1.25;
const STERN_BURIED = 1.5;
const BOW_YAW = 0.22;
const STERN_YAW = BOW_YAW - 0.5;

/** The two sections, placed: the bow on the site's centre, the stern swung round to starboard of where it broke off. */
export const WRECK_SECTIONS: readonly WreckSection[] = (() => {
  const { x, z } = DEEP_WRECK_SITE;
  const bow = { x: x + 4, z: z - 3 };
  // The stern's origin: back along the bow's line and out to starboard (the bow's +v), then turned.
  const back = -4.5;
  const out = 7.5;
  const c = Math.cos(BOW_YAW);
  const s = Math.sin(BOW_YAW);
  const stern = { x: bow.x + back * c + out * s, z: bow.z - back * s + out * c };
  // Settled on the sand under the middle of each.
  const bowBed = deepSeabedY(bow.x + 10 * c, bow.z - 10 * s);
  const sc = Math.cos(STERN_YAW);
  const ss = Math.sin(STERN_YAW);
  const sternBed = deepSeabedY(stern.x - 17 * sc, stern.z + 17 * ss);
  return [
    { name: 'bow', x: bow.x, y: bowBed - BOW_BURIED, z: bow.z, yaw: BOW_YAW, from: BREAK_BOW, to: SHIP_LENGTH / 2 },
    { name: 'stern', x: stern.x, y: sternBed - STERN_BURIED, z: stern.z, yaw: STERN_YAW, from: -SHIP_LENGTH / 2, to: BREAK_STERN },
  ];
})();

/** A point in a section's frame on the world (y as given, over the section's keel). */
export function sectionToWorld(section: WreckSection, u: number, v: number, y: number): { x: number; y: number; z: number } {
  const c = Math.cos(section.yaw);
  const s = Math.sin(section.yaw);
  return { x: section.x + u * c + v * s, y: section.y + y, z: section.z - u * s + v * c };
}

/**
 * Every solid box of the wreck, in its section's frame. Built once (a pure table); the order is stable, so a box's
 * index is the same everywhere.
 */
export const WRECK_BOXES: readonly WreckBox[] = (() => {
  const out: WreckBox[] = [];
  const box = (section: 0 | 1, part: WreckPart, u0: number, u1: number, v0: number, v1: number, y0: number, y1: number, turn = 0) => {
    out.push({ section, part, u0, u1, v0, v1, y0, y1, turn });
  };
  /** One side wall of the shell from ua to ub, `top` high, following the half-beam in straight runs of at most `run` m. */
  const sideWalls = (section: 0 | 1, ua: number, ub: number, top: (u: number) => number, run: number) => {
    const n = Math.max(1, Math.ceil((ub - ua) / run));
    for (const side of [-1, 1]) {
      for (let i = 0; i < n; i++) {
        const a = ua + ((ub - ua) * i) / n;
        const b = ua + ((ub - ua) * (i + 1)) / n;
        const va = side * hullHalfBeam(a);
        const vb = side * hullHalfBeam(b);
        const length = Math.hypot(b - a, vb - va);
        // The wall's line, then its centre a half-thickness in toward the centreline.
        const du = (b - a) / length;
        const dv = (vb - va) / length;
        // The inward normal: toward v = 0.
        let nu = -dv;
        let nv = du;
        if (nv * side > 0) [nu, nv] = [-nu, -nv];
        const cu = (a + b) / 2 + (nu * SHELL) / 2;
        const cv = (va + vb) / 2 + (nv * SHELL) / 2;
        const turn = Math.atan2(-dv, du);
        const y0 = Math.min(keelRise(a), keelRise(b));
        // Straight runs are a little longer than their chord, so the corners between them close.
        const half = length / 2 + 0.06;
        box(section, 'shell', cu - half, cu + half, cv - SHELL / 2, cv + SHELL / 2, y0, top((a + b) / 2), turn);
      }
    }
  };

  // --- The bow section (0): two holds, a torn bulkhead between them, the hatches, the fo'c'sle and its store.
  const bow = 0;
  const deckTop = (u: number) => (u >= FOCSLE_AFT - 0.01 ? FOCSLE_DECK + BULWARK * 0.9 : MAIN_DECK + BULWARK);
  sideWalls(bow, BREAK_BOW, 12, deckTop, 18);
  sideWalls(bow, 12, FOCSLE_AFT, deckTop, 2);
  sideWalls(bow, FOCSLE_AFT, SHIP_LENGTH / 2, deckTop, 2);
  // The tank top (the holds' floor, over the double bottom), from the break to the forward hold's end.
  box(bow, 'plate', BREAK_BOW, FOCSLE_AFT, -SHIP_HALF_BEAM + SHELL, SHIP_HALF_BEAM - SHELL, 0, TANK_TOP);
  // The main deck, round the two hatches.
  const md0 = MAIN_DECK - DECK_PLATE;
  const [h1, h2] = HATCHES as [(typeof HATCHES)[number], (typeof HATCHES)[number]];
  const B = SHIP_HALF_BEAM - SHELL / 2;
  box(bow, 'deck', BREAK_BOW, h2.u0, -B, B, md0, MAIN_DECK);
  box(bow, 'deck', h2.u0, h2.u1, -B, h2.v0, md0, MAIN_DECK);
  box(bow, 'deck', h2.u0, h2.u1, h2.v1, B, md0, MAIN_DECK);
  box(bow, 'deck', h2.u1, h1.u0, -B, B, md0, MAIN_DECK);
  box(bow, 'deck', h1.u0, h1.u1, -B, h1.v0, md0, MAIN_DECK);
  box(bow, 'deck', h1.u0, h1.u1, h1.v1, B, md0, MAIN_DECK);
  box(bow, 'deck', h1.u1, FOCSLE_AFT, -B, B, md0, MAIN_DECK);
  // Coamings round the hatches.
  const C = 0.25;
  for (const h of HATCHES) {
    box(bow, 'plate', h.u0 - C, h.u1 + C, h.v0 - C, h.v0, MAIN_DECK, MAIN_DECK + COAMING);
    box(bow, 'plate', h.u0 - C, h.u1 + C, h.v1, h.v1 + C, MAIN_DECK, MAIN_DECK + COAMING);
    box(bow, 'plate', h.u0 - C, h.u0, h.v0, h.v1, MAIN_DECK, MAIN_DECK + COAMING);
    box(bow, 'plate', h.u1, h.u1 + C, h.v0, h.v1, MAIN_DECK, MAIN_DECK + COAMING);
  }
  // The bulkhead between the holds, torn open in the middle.
  const hb = HOLD_BULKHEAD;
  const bh = BULKHEAD / 2;
  box(bow, 'plate', hb - bh, hb + bh, -B, BULKHEAD_HOLE.v0, TANK_TOP, md0);
  box(bow, 'plate', hb - bh, hb + bh, BULKHEAD_HOLE.v1, B, TANK_TOP, md0);
  box(bow, 'plate', hb - bh, hb + bh, BULKHEAD_HOLE.v0, BULKHEAD_HOLE.v1, BULKHEAD_HOLE.y1, md0);
  // The forward hold's end (the collision bulkhead), whole, from the tank top to the fo'c'sle deck; a door at main-deck
  // level opens from the deck into the fo'c'sle store.
  const fa = FOCSLE_AFT;
  box(bow, 'plate', fa, fa + BULKHEAD, -B, B, TANK_TOP, MAIN_DECK);
  box(bow, 'plate', fa, fa + BULKHEAD, -B, -0.8, MAIN_DECK, FOCSLE_DECK - DECK_PLATE);
  box(bow, 'plate', fa, fa + BULKHEAD, 0.8, B, MAIN_DECK, FOCSLE_DECK - DECK_PLATE);
  box(bow, 'plate', fa, fa + BULKHEAD, -0.8, 0.8, MAIN_DECK + 2.25, FOCSLE_DECK - DECK_PLATE);
  // The store's floor (the main deck carried on under the fo'c'sle, in runs that follow the narrowing bow) and its
  // forward wall. The forepeak below and beyond is closed in by them and the shell: nobody gets in there.
  for (let u = fa; u < FOCSLE_ROOM_END - 0.01; u += 1.5) {
    const e = Math.min(FOCSLE_ROOM_END + BULKHEAD, u + 1.5);
    const w = hullHalfBeam(e) - SHELL / 2;
    box(bow, 'deck', u, e, -w, w, md0, MAIN_DECK);
  }
  const fw = hullHalfBeam(FOCSLE_ROOM_END + BULKHEAD) - SHELL / 2;
  box(bow, 'plate', FOCSLE_ROOM_END, FOCSLE_ROOM_END + BULKHEAD, -fw, fw, MAIN_DECK, FOCSLE_DECK - DECK_PLATE);
  // The fo'c'sle deck, in runs that follow the narrowing bow.
  for (let u = fa; u < SHIP_LENGTH / 2 - 0.5; u += 3) {
    const e = Math.min(SHIP_LENGTH / 2 - 0.5, u + 3);
    const w = hullHalfBeam(e) - SHELL / 2;
    box(bow, 'deck', u, e, -w, w, FOCSLE_DECK - DECK_PLATE, FOCSLE_DECK);
  }
  // On deck: the king post between the hatches, and its derrick boom fallen across the deck to port.
  box(bow, 'fixture', hb - 0.35, hb + 0.35, -0.35, 0.35, MAIN_DECK, MAIN_DECK + 9);
  box(bow, 'fixture', -0.4, 3.4, -4.45, -4.0, MAIN_DECK, MAIN_DECK + 0.45, 0.12);
  // A hatch-cover pontoon slid half across the forward hatch, resting on its end coamings; another fallen into the aft
  // hold, lying on the tank top; and a stack of cargo crates against the forward hold's end.
  box(bow, 'fixture', h1.u0 - 0.2, h1.u1 + 0.2, 0.6, h1.v1 + C, MAIN_DECK + COAMING, MAIN_DECK + COAMING + 0.4);
  box(bow, 'fixture', -3, 1.2, -4.4, -2.2, TANK_TOP, TANK_TOP + 0.45, 0.15);
  box(bow, 'fixture', 12.4, 13.8, -4.3, -2.9, TANK_TOP, TANK_TOP + 1.2);
  box(bow, 'fixture', 12.4, 13.8, -2.7, -1.3, TANK_TOP, TANK_TOP + 1.2);
  box(bow, 'fixture', 12.5, 13.7, -4.0, -2.5, TANK_TOP + 1.2, TANK_TOP + 2.4, 0.1);
  // More cargo: crates broken loose in the aft hold's corner, and a pallet of sacks in the forward hold.
  box(bow, 'fixture', -5.6, -4.4, 3.3, 4.5, TANK_TOP, TANK_TOP + 1.1, 0.2);
  box(bow, 'fixture', -4.2, -3.2, 3.6, 4.6, TANK_TOP, TANK_TOP + 0.9, -0.3);
  box(bow, 'fixture', 5.0, 6.4, 2.9, 4.3, TANK_TOP, TANK_TOP + 0.75, 0.05);
  // A car that was deck cargo, gone down the forward hatch and settled on the tank top under it (the client draws a model).
  box(bow, 'prop', SUNKEN_CAR.u0, SUNKEN_CAR.u1, SUNKEN_CAR.v0, SUNKEN_CAR.v1, SUNKEN_CAR.y0, SUNKEN_CAR.y1, SUNKEN_CAR.turn);
  // Bales of contraband stacked under the pontoon on the forward hold's starboard side.
  box(bow, 'prop', BALES.u0, BALES.u1, BALES.v0, BALES.v1, BALES.y0, BALES.y1);
  // A windlass on the fo'c'sle deck.
  box(bow, 'fixture', 21, 22.6, -1.3, 1.3, FOCSLE_DECK, FOCSLE_DECK + 0.9);

  // --- The stern section (1): the engine room under the deckhouse, deck A and the bridge on top.
  const st = 1;
  const sternTop = () => MAIN_DECK + BULWARK;
  sideWalls(st, -SHIP_LENGTH / 2, -19, sternTop, 2.5);
  sideWalls(st, -19, BREAK_STERN, sternTop, 12);
  // The transom.
  const tw = hullHalfBeam(-SHIP_LENGTH / 2);
  box(st, 'plate', -SHIP_LENGTH / 2, -SHIP_LENGTH / 2 + SHELL, -tw, tw, 0, MAIN_DECK + BULWARK);
  // Tank top, and the steering flat aft of the engine room (solid).
  box(st, 'plate', -SHIP_LENGTH / 2 + SHELL, BREAK_STERN, -SHIP_HALF_BEAM + SHELL, SHIP_HALF_BEAM - SHELL, 0, TANK_TOP);
  box(st, 'plate', HOUSE.u0 - BULKHEAD, HOUSE.u0, -B, B, TANK_TOP, md0);
  box(st, 'fixture', -SHIP_LENGTH / 2 + SHELL, HOUSE.u0 - BULKHEAD, -tw, tw, TANK_TOP, md0);
  // The main engine and its generators.
  box(st, 'fixture', -19.5, -11.5, -1.3, 1.3, TANK_TOP, 4);
  box(st, 'fixture', -13, -10.6, 2.6, 3.9, TANK_TOP, 3);
  // The main deck over the engine room, with the companionway cut through it into deck A.
  const cw = COMPANIONWAY;
  // (Aft of the parallel body, in runs as wide as their narrower end, so no plate stands out through the shell.)
  for (let u = -SHIP_LENGTH / 2 + SHELL; u < -19 - 0.01; u += 1) {
    const e = Math.min(-19, u + 1);
    const w = hullHalfBeam(u) - SHELL / 2;
    box(st, 'deck', u, e, -w, w, md0, MAIN_DECK);
  }
  box(st, 'deck', -19, cw.u0, -B, B, md0, MAIN_DECK);
  box(st, 'deck', cw.u0, cw.u1, -B, cw.v0, md0, MAIN_DECK);
  box(st, 'deck', cw.u0, cw.u1, cw.v1, B, md0, MAIN_DECK);
  box(st, 'deck', cw.u1, BREAK_STERN, -B, B, md0, MAIN_DECK);
  // The deckhouse: deck A (a door forward), its ceiling with the stairwell cut through, the bridge (doors out to the
  // wings, open windows forward), its roof and the funnel.
  const W = BULKHEAD;
  const H = HOUSE;
  const aTop = DECK_A_TOP - DECK_PLATE;
  // Deck A walls.
  box(st, 'house', H.u0, H.u0 + W, H.v0, H.v1, MAIN_DECK, aTop);
  box(st, 'house', H.u0, H.u1, H.v0, H.v0 + W, MAIN_DECK, aTop);
  box(st, 'house', H.u0, H.u1, H.v1 - W, H.v1, MAIN_DECK, aTop);
  box(st, 'house', H.u1 - W, H.u1, H.v0, -0.75, MAIN_DECK, aTop);
  box(st, 'house', H.u1 - W, H.u1, 0.75, H.v1, MAIN_DECK, aTop);
  box(st, 'house', H.u1 - W, H.u1, -0.75, 0.75, MAIN_DECK + 2.3, aTop);
  // Deck A's ceiling (the bridge's floor), round the stairwell.
  const sw = STAIRWELL;
  box(st, 'deck', H.u0, sw.u0, H.v0, H.v1, aTop, DECK_A_TOP);
  box(st, 'deck', sw.u0, sw.u1, H.v0, sw.v0, aTop, DECK_A_TOP);
  box(st, 'deck', sw.u0, sw.u1, sw.v1, H.v1, aTop, DECK_A_TOP);
  box(st, 'deck', sw.u1, H.u1, H.v0, H.v1, aTop, DECK_A_TOP);
  // Bridge walls: whole aft, doors in each side near the front, a window band forward.
  const bTop = BRIDGE_TOP - DECK_PLATE;
  const sill = DECK_A_TOP + 1.05;
  box(st, 'house', H.u0, H.u0 + W, H.v0, H.v1, DECK_A_TOP, bTop);
  for (const [v0, v1] of [[H.v0, H.v0 + W], [H.v1 - W, H.v1]] as const) {
    box(st, 'house', H.u0, -17.2, v0, v1, DECK_A_TOP, bTop);
    box(st, 'house', -15.6, H.u1, v0, v1, DECK_A_TOP, bTop);
    box(st, 'house', -17.2, -15.6, v0, v1, DECK_A_TOP + 2.25, bTop);
  }
  // The front windows' glass is long gone: the bays either side of the console are open from a low sill (a step a diver
  // swims over) to just under the roof, wide and tall enough to swim through. The middle bay keeps its sill behind the console.
  box(st, 'house', H.u1 - W, H.u1, H.v0, H.v1, DECK_A_TOP, BRIDGE_SILL);
  box(st, 'house', H.u1 - W, H.u1, -1.1, 1.1, BRIDGE_SILL, sill);
  box(st, 'house', H.u1 - W, H.u1, H.v0, H.v1, BRIDGE_HEAD, bTop);
  for (const v of [-3.3, -1.1, 1.1, 3.3]) box(st, 'house', H.u1 - W, H.u1, v - 0.08, v + 0.08, BRIDGE_SILL, BRIDGE_HEAD);
  // The bridge roof, and the console under the middle window.
  box(st, 'deck', H.u0, H.u1, H.v0, H.v1, bTop, BRIDGE_TOP);
  box(st, 'fixture', H.u1 - W - 0.75, H.u1 - W, -1.0, 1.0, DECK_A_TOP, DECK_A_TOP + 1.05);
  // Furniture: deck A's crew bunks and lockers along the sides and a mess table at the back, the bridge's chart
  // table, and in the engine room grated catwalks along both sides over the machinery.
  const iv = H.v1 - W;
  box(st, 'furniture', -23.65, -21.65, iv - 0.95, iv, MAIN_DECK, MAIN_DECK + 1.75);
  box(st, 'furniture', -21.25, -19.25, iv - 0.95, iv, MAIN_DECK, MAIN_DECK + 1.75);
  box(st, 'furniture', -20.6, -17.8, -iv, -iv + 0.5, MAIN_DECK, MAIN_DECK + 1.95);
  box(st, 'furniture', -23.6, -22.4, -0.5, 0.9, MAIN_DECK, MAIN_DECK + 0.78);
  box(st, 'furniture', -20.5, -19.3, 2.6, 3.6, DECK_A_TOP, DECK_A_TOP + 1.0);
  // The captain's strongbox (STRONGBOX), bolted down across the bridge from the chart table.
  box(st, 'prop', STRONGBOX.u0, STRONGBOX.u1, STRONGBOX.v0, STRONGBOX.v1, STRONGBOX.y0, STRONGBOX.y1);
  for (const side of [-1, 1]) {
    const v0 = side > 0 ? 3.55 : -hullHalfBeam(-20) + SHELL;
    const v1 = side > 0 ? hullHalfBeam(-20) - SHELL : -3.55;
    box(st, 'fixture', -23.6, -9.2, v0, v1, 3.45, 3.55);
  }
  // The funnel.
  box(st, 'fixture', -22.6, -19.8, -1.25, 1.25, BRIDGE_TOP, BRIDGE_TOP + 3.2);
  return out;
})();

/** A wreck box placed on the world: centre, turn, half sizes along its own axes, and its bottom and top. */
export interface PlacedWreckBox {
  x: number;
  z: number;
  cos: number;
  sin: number;
  hx: number;
  hz: number;
  bottom: number;
  top: number;
  /** For the physics: centre height and turn (rad). */
  y: number;
  hy: number;
  yaw: number;
}

/** Each box on the world, in WRECK_BOXES' order. */
export const PLACED_WRECK_BOXES: readonly PlacedWreckBox[] = WRECK_BOXES.map((b) => {
  const s = WRECK_SECTIONS[b.section]!;
  const cu = (b.u0 + b.u1) / 2;
  const cv = (b.v0 + b.v1) / 2;
  const c = sectionToWorld(s, cu, cv, (b.y0 + b.y1) / 2);
  const yaw = s.yaw + b.turn;
  return {
    x: c.x,
    z: c.z,
    cos: Math.cos(yaw),
    sin: Math.sin(yaw),
    hx: (b.u1 - b.u0) / 2,
    hz: (b.v1 - b.v0) / 2,
    bottom: s.y + b.y0,
    top: s.y + b.y1,
    y: c.y,
    hy: (b.y1 - b.y0) / 2,
    yaw,
  };
});

/** The wreck's whole footprint: a circle round the site that holds every box. Outside it nothing here needs asking. */
export const WRECK_REACH = (() => {
  const { x, z } = DEEP_WRECK_SITE;
  let r = 0;
  for (const b of PLACED_WRECK_BOXES) r = Math.max(r, Math.hypot(b.x - x, b.z - z) + Math.hypot(b.hx, b.hz));
  return { x, z, radius: r + 1 };
})();

const GRID_CELL = 6;
const gridKey = (cx: number, cz: number): number => (cx + 2000) * 8192 + (cz + 2000);

/** The boxes in a grid of GRID_CELL squares, each under every cell its turned footprint (plus a swimmer's girth) touches. */
const WRECK_GRID: ReadonlyMap<number, readonly PlacedWreckBox[]> = (() => {
  const grid = new Map<number, PlacedWreckBox[]>();
  const pad = 0.5;
  for (const b of PLACED_WRECK_BOXES) {
    const ex = Math.abs(b.hx * b.cos) + Math.abs(b.hz * b.sin) + pad;
    const ez = Math.abs(b.hx * b.sin) + Math.abs(b.hz * b.cos) + pad;
    for (let cx = Math.floor((b.x - ex) / GRID_CELL); cx <= Math.floor((b.x + ex) / GRID_CELL); cx++) {
      for (let cz = Math.floor((b.z - ez) / GRID_CELL); cz <= Math.floor((b.z + ez) / GRID_CELL); cz++) {
        const key = gridKey(cx, cz);
        const list = grid.get(key);
        if (list) list.push(b);
        else grid.set(key, [b]);
      }
    }
  }
  return grid;
})();

/** Whether (x, z) is within `r` of the box's turned footprint (a square-cornered margin, which a capsule's sweep keeps clear of). */
function overBox(b: PlacedWreckBox, x: number, z: number, r: number): boolean {
  const dx = x - b.x;
  const dz = z - b.z;
  // Into the box's frame (yaw turns +x toward -z, as Object3D.rotation.y does).
  const u = dx * b.cos - dz * b.sin;
  const v = dx * b.sin + dz * b.cos;
  return Math.abs(u) <= b.hx + r && Math.abs(v) <= b.hz + r;
}

function boxesNear(x: number, z: number): readonly PlacedWreckBox[] | undefined {
  if ((x - WRECK_REACH.x) ** 2 + (z - WRECK_REACH.z) ** 2 > WRECK_REACH.radius ** 2) return undefined;
  return WRECK_GRID.get(gridKey(Math.floor(x / GRID_CELL), Math.floor(z / GRID_CELL)));
}

/**
 * The highest wreck surface a body of radius `r` at (x, z) would rest on, among those no higher than `reach`: a deck,
 * the tank top, a coaming, a bulwark's top. -Infinity where there is none (almost everywhere).
 */
export function wreckFloorY(x: number, z: number, reach: number, r = 0): number {
  const list = boxesNear(x, z);
  let best = -Infinity;
  if (!list) return best;
  for (const b of list) if (b.top <= reach && b.top > best && overBox(b, x, z, r)) best = b.top;
  return best;
}

/** The lowest wreck surface over a body of radius `r` at (x, z), among those no lower than `from`: a deckhead over a diver. Infinity where there is none. */
export function wreckCeilingY(x: number, z: number, from: number, r = 0): number {
  const list = boxesNear(x, z);
  let best = Infinity;
  if (!list) return best;
  for (const b of list) if (b.bottom >= from && b.bottom < best && overBox(b, x, z, r)) best = b.bottom;
  return best;
}

/** Whether a point is inside some solid part of the wreck (tests, and keeping things like treasure out of the steel). */
export function insideWreck(x: number, y: number, z: number): boolean {
  const list = boxesNear(x, z);
  if (!list) return false;
  return list.some((b) => y > b.bottom && y < b.top && overBox(b, x, z, 0));
}

/** Whether a ball of radius `r` at (x, y, z) touches the wreck's steel: what keeps sea animals out of it. */
export function wreckTouches(x: number, y: number, z: number, r: number): boolean {
  const list = boxesNear(x, z);
  if (!list) return false;
  return list.some((b) => y > b.bottom - r && y < b.top + r && overBox(b, x, z, r));
}

/** The top of the highest wreck steel within `r` of (x, z): what an animal passing over has to stay above. -Infinity off the wreck. */
export function wreckTopNear(x: number, z: number, r: number): number {
  return wreckFloorY(x, z, Infinity, r);
}

/**
 * Whether a diver at (x, y, z) (their feet) is inside the wreck, sheltered from sharks: under a deck or deckhead, or
 * in a hold with decks close round them (under a hatch). Something overhead within a few metres, straight up or on
 * at least three sides 3.5 m off.
 */
export function shelteredInWreck(x: number, y: number, z: number): boolean {
  if (!boxesNear(x, z)) return false;
  const head = y + 1.6;
  const over = (px: number, pz: number) => wreckCeilingY(px, pz, head) - head < 6;
  if (over(x, z)) return true;
  let sides = 0;
  for (const [dx, dz] of [[3.5, 0], [-3.5, 0], [0, 3.5], [0, -3.5]] as const) if (over(x + dx, z + dz)) sides++;
  return sides >= 3;
}

/**
 * Where a treasure cache can lie inside the wreck (server treasure.ts keeps one there at a time): in the captain's
 * corner of the bridge, the fo'c'sle store, behind the crates in the forward hold, and at the back of the engine room.
 * World positions, just proud of the floor.
 */
export const WRECK_TREASURE_SPOTS: readonly { x: number; y: number; z: number }[] = (() => {
  const [bow, stern] = WRECK_SECTIONS as [WreckSection, WreckSection];
  const spot = (s: WreckSection, u: number, v: number, floor: number) => sectionToWorld(s, u, v, floor + 0.12);
  return [spot(stern, HOUSE.u0 + 0.9, HOUSE.v1 - 0.9, DECK_A_TOP), spot(bow, FOCSLE_ROOM_END - 0.8, -1.2, MAIN_DECK), spot(bow, 13.2, -0.5, TANK_TOP), spot(stern, HOUSE.u0 + 0.8, -2.6, TANK_TOP)];
})();
/** Caches in the wreck at once, and the odds (out of 100) that one is gold rather than jewels. */
export const WRECK_TREASURE_ACTIVE = 1;
export const WRECK_GOLD_ODDS = 50;
