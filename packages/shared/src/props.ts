import { BEACH_SETS, BEACH_UMBRELLA, LOUNGER, loungerAt } from './leisure/beach';
import { HOOP } from './leisure/basketball';
import { VOLLEY_COURT, VOLLEY_POSTS } from './leisure/volleyball';
import { HARBOR_BEACH } from './world/city';
import { beachClubFloor, CLUB_FIXTURES, CLUB_LOOSE, type Fixture } from './leisure/beach-club';
import { onLand, type BlockLayout, type Land } from './world/block';
import { bridgeSurface, bridgesOf, overBridge } from './bridge';
import { onBase } from './world/military';
import { beachGround, WATER_LEVEL } from './water';
import { createRng } from './rng';
import { palmTrees, signalPoses } from './world/trees';
import { TICK_HZ } from './constants';
import { housesIn, LOOSE_SEATS } from './estates/houses';
import { CASINO_WINGS, FAN_HALL_STOOLS, SUPPER_CHAIRS } from './casino/geometry';
import { BAR_STOOLS } from './casino/terrace';
import { LUCERO_IN, LUCERO_LOOSE } from './world/club-interior';
import { LUCERO } from './world/club-lucero';
import { PALMA_QUAY } from './world/resort';
import { BANK_BUILDING_ID } from './bank/geometry';
import { bankSitesIn } from './bank/sites';
import { BANK_LAYOUT } from './bank/building';
import { promenadeBenchPoses } from './world/ground-zones';

/**
 * Knockable props: street and beach furniture a vehicle knocks over instead of stopping at. Light things (sunbeds,
 * umbrellas, the Beach Club's stools and sofas) go flying; heavy ones (lamp posts, the basketball hoop, the volleyball
 * net) bend over at their foot, and a lamp post hit hard enough snaps off and tumbles.
 *
 * What's synced is only whether each prop stands, and for a knocked one the tick it was hit and the push it took.
 * Everything after that (the tumble or the bend, where it comes to rest) is a pure function of those, so every client
 * draws the same thing without the server simulating it. A knocked prop has no collision until it stands again.
 *
 * To add a kind (bins, signs, hydrants): a PROP_KINDS entry with its colliders and tumble body, and its placements in
 * knockableProps(). The client draws each prop from a vertex range of a merged mesh (props-mesh.ts) or an instance.
 */

export const PropKind = { Lounger: 0, Umbrella: 1, LampPost: 2, Hoop: 3, VolleyNet: 4, Stool: 5, ClubTable: 6, Sofa: 7, Daybed: 8, Bin: 9, Hydrant: 10, Bench: 11, Meter: 12, CafeTable: 13, CafeChair: 14, Signal: 15, Palm: 16, Planter: 17, PlanterSide: 18, Booth: 19, Speaker: 20, Cabana: 21, SeatChair: 22, SeatStool: 23, SeatArmchair: 24 } as const;
export type PropKind = (typeof PropKind)[keyof typeof PropKind];

/** A collider box in a prop's own frame: foot at the origin, unturned (half sizes, centre). */
export interface PropBox {
  x: number;
  y: number;
  z: number;
  hx: number;
  hy: number;
  hz: number;
}

export interface PropKindSpec {
  /** What a car meets while it stands. */
  colliders: readonly PropBox[];
  /** How much of the car's speed it keeps knocking one over (1 = none lost). */
  keep: number;
  /** A car closing slower than this (m/s) only leans on it: it's a wall. (Light things go over at any real push.) */
  minSpeed: number;
  /** How fast it leaves, as a share of the car's speed. Light things fly further. */
  launch: number;
  /** Damage to the car that knocks it over at 15 m/s, in proportion to the speed (knockDamage). Heavy things dent it. */
  damage: number;
  /** The tumbling body: centre of mass above the foot, inertia per unit mass, and the points that meet the ground (relative to the centre of mass). */
  com: number;
  inertia: readonly [number, number, number];
  contacts: readonly (readonly [number, number, number])[];
  /** Rotation axis sign: a lounger tips away from the car; a pole struck at its foot flips its top back over it. */
  tip: 1 | -1;
  /** Long, low things roll onto their side about their long axis (local x) at least this fast (rad/s). */
  roll?: number;
  /**
   * Heavy things anchored at the foot bend over instead of flying: they lean `minLean` + 0.1 rad per m/s of push,
   * up to `maxLean`, towards the push (or, `across`, towards whichever side of their local x axis it came from). A push
   * of `snap` m/s or more breaks one off at the foot, and it tumbles like a light prop.
   */
  hinge?: { minLean: number; maxLean: number; snap: number; across?: boolean };
  /**
   * Standing as a wall (below `minSpeed`), a hit on it lands this many times harder than on a flat wall: a pole or a
   * trunk takes the whole impact on a hand's width of bumper. Scales the crash's damage and dent (1 when missing).
   */
  wallHit?: number;
  /**
   * Loose furniture a person walking into it knocks over (a chair, a stool): at `minSpeed` m/s or more it goes over,
   * pushed off at `launch` times their speed. Slower, it's a wall. Left out, only vehicles knock it.
   */
  foot?: { minSpeed: number; launch: number };
}


const loungerContacts = (): [number, number, number][] => {
  const [hx, hz] = [LOUNGER.length / 2, LOUNGER.width / 2];
  const com = LOUNGER.height * 0.7;
  const out: [number, number, number][] = [];
  // Feet, seat corners, and the raised back's top edge (at the head, -x).
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) out.push([sx * hx, -com, sz * hz], [sx * hx, LOUNGER.height - com, sz * hz]);
  for (const sz of [-1, 1]) out.push([-hx + 0.55, LOUNGER.height + 0.4 - com, sz * hz]);
  return out;
};

const umbrellaContacts = (): [number, number, number][] => {
  const { height: H, radius: R } = BEACH_UMBRELLA;
  const com = H * 0.62;
  const rim = H - 0.42;
  const out: [number, number, number][] = [[0, -com, 0], [0, H - com, 0]];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    out.push([Math.cos(a) * R, rim - com, Math.sin(a) * R]);
  }
  return out;
};

/** A street lamp: a 7 m pole with a 1.6 m arm over the road (local -z). Matches the client's street-lights.ts. */
export const LAMP_POST = { height: 7, arm: 1.6, radius: 0.1 } as const;

/** A mast-arm traffic signal: a 6 m octagonal pole with a 5.4 m arm over the road (local +x). Matches the kit's traffic-signal piece. */
export const SIGNAL_POLE = { height: 6, arm: 5.4, armY: 5.66, radius: 0.12 } as const;
/** A palm (the marina-palm model at its median scale, 1.3): trunk radius and height to the crown. */
export const PALM_TREE = { radius: 0.24, height: 9, scale: 1.3 } as const;

/** The hoop's rig in its own frame: the foot is the post's, at (HOOP.x, HOOP.postZ); the board hangs out over the court (+z). */
const HOOP_FOOT = { x: HOOP.x, z: HOOP.postZ } as const;
const HOOP_TOP = HOOP.y + 0.55;
/** The net's rig: the foot is the court's centre line, between the posts (local ±x). */
const NET_FOOT = { x: VOLLEY_COURT.x, z: VOLLEY_COURT.z } as const;

/** A car closing faster than this (m/s) knocks a prop over: any real push. Below it the prop is a resting contact. */
export const PROP_KNOCK_SPEED = 0.05;

/** The street furniture's models (manifest ids) and sizes (m, as imported: x across, y up, z deep; foot at the origin). */
export const STREET = {
  bin: { model: 'props/street/bin', w: 0.78, h: 0.91, d: 0.56 },
  hydrant: { model: 'props/street/hydrant', w: 0.28, h: 0.8, d: 0.32 },
  bench: { model: 'props/street/bench', w: 1.16, h: 0.89, d: 0.5 },
  meter: { model: 'props/street/parking-meter', w: 0.2, h: 1.45, d: 0.22 },
  cafeTable: { model: 'props/street/cafe-table', w: 0.7, h: 0.73, d: 0.7 },
  cafeChair: { model: 'props/street/cafe-chair', w: 0.56, h: 0.84, d: 0.65 },
} as const;

/** Which model draws each street kind. */
export const STREET_MODEL: Partial<Record<PropKind, string>> = {
  [PropKind.Bin]: STREET.bin.model,
  [PropKind.Hydrant]: STREET.hydrant.model,
  [PropKind.Bench]: STREET.bench.model,
  [PropKind.Meter]: STREET.meter.model,
  [PropKind.CafeTable]: STREET.cafeTable.model,
  [PropKind.CafeChair]: STREET.cafeChair.model,
};

/** The kind each piece of the Beach Club's loose furniture becomes. */
export function clubKind(f: Fixture): PropKind {
  switch (f.kind) {
    case 'stool': return PropKind.Stool;
    case 'table': return PropKind.ClubTable;
    case 'sofa': return PropKind.Sofa;
    case 'daybed': return PropKind.Daybed;
    case 'planter': return f.w > f.d ? PropKind.Planter : PropKind.PlanterSide;
    case 'booth': return PropKind.Booth;
    case 'speaker': return PropKind.Speaker;
    default: return PropKind.Cabana;
  }
}
/** The kinds that are the Beach Club's furniture, drawn by its view (not the street's or the beach's). */
export const isClubKind = (k: PropKind): boolean => (k >= PropKind.Stool && k <= PropKind.Daybed) || (k >= PropKind.Planter && k <= PropKind.Cabana);
/** The loose chairs and stools indoors (houses, the bank): drawn by the seats view, knocked by feet as well as cars. */
export const isSeatKind = (k: PropKind): boolean => k >= PropKind.SeatChair && k <= PropKind.SeatArmchair;

/** A light box of furniture `w` × `h` × `d`: one collider over it, tumbling as a solid box. */
function furniture(kind: PropKind, keep: number, launch: number, heavy?: { minSpeed: number; damage: number }): PropKindSpec {
  const { w, h, d } = CLUB_LOOSE.find((f) => clubKind(f) === kind)!;
  return boxBody(w, h, d, keep, launch, heavy);
}

/**
 * A cabana: four corner posts under a canvas roof. A car brushing a post leans on it; a real hit (or a tank, at any
 * speed) brings the whole thing down, roof and all, as one box.
 */
function cabana(): PropKindSpec {
  const f = CLUB_LOOSE.find((l) => l.kind === 'cabana')!;
  const posts = CLUB_FIXTURES.filter((p) => p.of === 'cabana' && Math.abs(p.z - f.z) < 2 && Math.abs(p.x - f.x) < 2);
  return {
    ...boxBody(f.w, f.h, f.d, 0.8, 0.4, { minSpeed: 4, damage: 3 }),
    colliders: posts.map((p) => ({ x: p.x - f.x, y: p.h / 2, z: p.z - f.z, hx: p.w / 2, hy: p.h / 2, hz: p.d / 2 })),
  };
}

/** A box-shaped thing `w` × `h` × `d` (x, y, z) standing on its foot: one collider, tumbling as a solid box. */
function boxBody(w: number, h: number, d: number, keep: number, launch: number, heavy?: { minSpeed: number; damage: number }): PropKindSpec {
  const com = h * 0.45;
  const contacts: [number, number, number][] = [];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (const y of [0, h]) contacts.push([(sx * w) / 2, y - com, (sz * d) / 2]);
  return {
    colliders: [{ x: 0, y: h / 2, z: 0, hx: w / 2, hy: h / 2, hz: d / 2 }],
    keep,
    minSpeed: heavy?.minSpeed ?? PROP_KNOCK_SPEED,
    launch,
    damage: heavy?.damage ?? 0,
    com,
    inertia: [(h * h + d * d) / 12, (w * w + d * d) / 12, (w * w + h * h) / 12],
    contacts,
    tip: 1,
  };
}

export const PROP_KINDS: Readonly<Record<PropKind, PropKindSpec>> = {
  [PropKind.Lounger]: {
    colliders: [{ x: 0, y: LOUNGER.height / 2, z: 0, hx: LOUNGER.length / 2, hy: LOUNGER.height / 2, hz: LOUNGER.width / 2 }],
    keep: 0.9,
    minSpeed: PROP_KNOCK_SPEED,
    launch: 0.95,
    damage: 0,
    com: LOUNGER.height * 0.7,
    inertia: [0.06, 0.4, 0.34],
    contacts: loungerContacts(),
    tip: 1,
    roll: 5,
  },
  [PropKind.Umbrella]: {
    colliders: [{ x: 0, y: BEACH_UMBRELLA.height / 2, z: 0, hx: 0.04, hy: BEACH_UMBRELLA.height / 2, hz: 0.04 }],
    keep: 0.96,
    minSpeed: PROP_KNOCK_SPEED,
    launch: 1.1,
    damage: 0,
    com: BEACH_UMBRELLA.height * 0.62,
    inertia: [0.55, 0.45, 0.55],
    contacts: umbrellaContacts(),
    tip: -1,
  },
  [PropKind.LampPost]: {
    colliders: [{ x: 0, y: LAMP_POST.height / 2, z: 0, hx: LAMP_POST.radius, hy: LAMP_POST.height / 2, hz: LAMP_POST.radius }],
    keep: 0.6,
    minSpeed: 4,
    launch: 0.45,
    damage: 12,
    com: 3.2,
    inertia: [4.2, 0.2, 4.2],
    contacts: [[0, -3.2, 0], [0, LAMP_POST.height - 3.2, 0], [0, LAMP_POST.height - 3.3, -LAMP_POST.arm]],
    tip: 1,
    hinge: { minLean: 0.25, maxLean: 1.3, snap: 10 },
  },
  [PropKind.Hoop]: {
    colliders: [{ x: 0, y: 1.6, z: 0, hx: 0.12, hy: 1.6, hz: 0.12 }],
    keep: 0.65,
    minSpeed: 3,
    launch: 0.4,
    damage: 4,
    com: 2.2,
    inertia: [2, 0.4, 2],
    contacts: [[0, -2.2, 0], [0, HOOP_TOP - 2.2, 0], [0, HOOP.y - 2.2, HOOP.boardZ - HOOP_FOOT.z]],
    tip: 1,
    hinge: { minLean: 1.0, maxLean: 1.45, snap: Infinity },
  },
  [PropKind.VolleyNet]: {
    colliders: VOLLEY_POSTS.map((p) => ({ x: p.x - NET_FOOT.x, y: p.y, z: p.z - NET_FOOT.z, hx: p.hx, hy: p.hy, hz: p.hz })),
    keep: 0.8,
    minSpeed: 2,
    launch: 0.4,
    damage: 1,
    com: 1.4,
    inertia: [0.6, 7, 7],
    contacts: [[-4.5, -1.4, 0], [4.5, -1.4, 0], [-4.5, 1.1, 0], [4.5, 1.1, 0]],
    tip: 1,
    hinge: { minLean: 1.25, maxLean: 1.5, snap: Infinity, across: true },
  },
  [PropKind.Stool]: { ...furniture(PropKind.Stool, 0.97, 1.15), foot: { minSpeed: 1, launch: 1 } },
  [PropKind.ClubTable]: furniture(PropKind.ClubTable, 0.95, 1.0),
  [PropKind.Sofa]: furniture(PropKind.Sofa, 0.85, 0.8),
  [PropKind.Daybed]: furniture(PropKind.Daybed, 0.85, 0.75),
  // Stone planters, the DJ booth and the line arrays: heavier, so they take a real push to go over (a tank, any).
  [PropKind.Planter]: furniture(PropKind.Planter, 0.8, 0.5, { minSpeed: 3, damage: 2 }),
  [PropKind.PlanterSide]: furniture(PropKind.PlanterSide, 0.8, 0.5, { minSpeed: 3, damage: 2 }),
  [PropKind.Booth]: furniture(PropKind.Booth, 0.75, 0.45, { minSpeed: 3, damage: 3 }),
  [PropKind.Speaker]: furniture(PropKind.Speaker, 0.85, 0.7, { minSpeed: 2, damage: 2 }),
  [PropKind.Cabana]: cabana(),
  // Indoor seats: a person walking into one pushes it over (the boxes are the pieces' footprints).
  [PropKind.SeatChair]: { ...boxBody(0.5, 1.0, 0.6, 0.97, 1.2), foot: { minSpeed: 1, launch: 1 } },
  [PropKind.SeatStool]: { ...boxBody(0.5, 0.9, 0.5, 0.97, 1.15), foot: { minSpeed: 1, launch: 1 } },
  [PropKind.SeatArmchair]: { ...boxBody(0.8, 1.0, 0.95, 0.9, 0.8, { minSpeed: 1.5, damage: 0 }), foot: { minSpeed: 2.5, launch: 0.8 } },
  // Street furniture (sourced models, props/street/*: the boxes are their bounds).
  [PropKind.Bin]: boxBody(STREET.bin.w, STREET.bin.h, STREET.bin.d, 0.92, 1.0),
  // A hydrant is cast iron bolted to a main: it takes a real hit, and snaps off low.
  [PropKind.Hydrant]: boxBody(STREET.hydrant.w, STREET.hydrant.h, STREET.hydrant.d, 0.65, 0.35, { minSpeed: 5, damage: 6 }),
  [PropKind.Bench]: boxBody(STREET.bench.w, STREET.bench.h, STREET.bench.d, 0.85, 0.7, { minSpeed: 1, damage: 1 }),
  [PropKind.Meter]: {
    colliders: [{ x: 0, y: STREET.meter.h / 2, z: 0, hx: STREET.meter.w / 2, hy: STREET.meter.h / 2, hz: STREET.meter.d / 2 }],
    keep: 0.8,
    minSpeed: 2.5,
    launch: 0.5,
    damage: 2,
    com: 0.95,
    inertia: [0.22, 0.02, 0.22],
    contacts: [[0, -0.95, 0], [0, STREET.meter.h - 0.95, 0], [0.1, STREET.meter.h - 1.1, 0.1], [-0.1, STREET.meter.h - 1.1, -0.1]],
    tip: 1,
    hinge: { minLean: 0.35, maxLean: 1.35, snap: 8 },
  },
  // The sidewalk tables and folding chairs go over for anyone who runs into them (a chair at a walk, a table at a jog).
  [PropKind.CafeTable]: { ...boxBody(STREET.cafeTable.w, STREET.cafeTable.h, STREET.cafeTable.d, 0.96, 1.1), foot: { minSpeed: 2, launch: 0.9 } },
  [PropKind.CafeChair]: { ...boxBody(STREET.cafeChair.w, STREET.cafeChair.h, STREET.cafeChair.d, 0.97, 1.2), foot: { minSpeed: 1, launch: 1 } },
  // A traffic signal's mast is a steel pole bolted to a footing, with a heavy arm: it takes a fast hit to fold
  // (about 50 km/h), robs the car of most of its speed and wrecks the front. Slower, it's a pole the car wraps round.
  [PropKind.Signal]: {
    colliders: [{ x: 0, y: SIGNAL_POLE.height / 2, z: 0, hx: SIGNAL_POLE.radius, hy: SIGNAL_POLE.height / 2, hz: SIGNAL_POLE.radius }],
    keep: 0.4,
    minSpeed: 13,
    launch: 0.3,
    damage: 40,
    com: 3.6,
    inertia: [9, 3, 9],
    contacts: [[0, -3.6, 0], [0, SIGNAL_POLE.height - 3.6, 0], [SIGNAL_POLE.arm, SIGNAL_POLE.armY - 3.6, 0]],
    tip: 1,
    // It folds over its footing across its arm, so the arm comes down flat on the road rather than up in the air.
    hinge: { minLean: 0.9, maxLean: 1.45, snap: Infinity, across: true },
    wallHit: 1.3,
  },
  // A palm: nothing short of the tank moves it. A car stops dead and takes the hit harder than on a wall; the tank
  // pushes it flat at the foot and drives over it.
  [PropKind.Palm]: {
    colliders: [{ x: 0, y: 2.5, z: 0, hx: PALM_TREE.radius, hy: 2.5, hz: PALM_TREE.radius }],
    keep: 0.85,
    minSpeed: Infinity,
    launch: 0.2,
    damage: 0,
    com: 4.5,
    inertia: [12, 2, 12],
    contacts: [[0, -4.5, 0], [0, PALM_TREE.height - 4.5, 0]],
    tip: 1,
    hinge: { minLean: 1.45, maxLean: 1.52, snap: Infinity },
    wallHit: 1.5,
  },
};

/** One knockable prop where it stands: its foot at (x, z) on the ground, turned by `yaw` (0 faces -Z, like everything else). */
export interface KnockableProp {
  id: number;
  kind: PropKind;
  x: number;
  z: number;
  yaw: number;
  /**
   * An indoor seat: the model it is drawn with, the height it is fitted to (m) and, when it stands in a room, the
   * walls its tumble stays inside (a chair sent flying stops at the wall instead of passing through it). `pocket` marks a
   * seat in the casino's pocket room (out in the bay south of the map), drawn only while the player is inside it.
   */
  seat?: { model: string; h: number; room?: SeatRoom | undefined; pocket?: boolean };
}

/** A room's floor plan (m): the bounds a seat's tumble stays within. */
export interface SeatRoom {
  west: number;
  east: number;
  north: number;
  south: number;
}

/** Every walled room a loose seat stands in has its floor at street level. */
const roomFloor = (): number => 0;

/** A knocked prop: the tick it was hit and the horizontal push it took (m/s). */
export interface Knock {
  at: number;
  vx: number;
  vz: number;
}

/** Fastest a knocked prop leaves (m/s, horizontal). */
export const PROP_MAX_LAUNCH = 11;
/** A knocked prop stands up again once this long has passed (45 s)... */
export const PROP_RESPAWN_TICKS = 45 * TICK_HZ;
/** ...and nobody is within this far (m) of where it stood or where it lies, so nobody sees it pop back. */
export const PROP_RESPAWN_CLEAR = 80;
/** ...and no vehicle is parked over its spot. */
export const PROP_RESPAWN_VEHICLE_CLEAR = 3.5;

/**
 * Every knockable prop on this layout, in a fixed order (the order is the wire id): Harbor Key beach's sunbed rows
 * (each set's two loungers, then its umbrella), the basketball hoop, the volleyball net, the Beach Club's
 * loose furniture (CLUB_LOOSE order), the street lamps (in layout.lamps order), the street furniture
 * (streetFurniture order), the traffic signals (signalPoses order), then the palms (palmTrees order).
 */
export function knockableProps(layout: BlockLayout): KnockableProp[] {
  const out: KnockableProp[] = [];
  const add = (kind: PropKind, x: number, z: number, yaw: number) => out.push({ id: out.length, kind, x, z, yaw });
  if (layout.lands.some((l) => l.name === HARBOR_BEACH.name)) {
    for (const set of BEACH_SETS) {
      for (const i of [0, 1]) {
        const l = loungerAt(set, i);
        add(PropKind.Lounger, l.x, l.z, l.yaw);
      }
      add(PropKind.Umbrella, set.x, set.z, set.yaw);
    }
    add(PropKind.Hoop, HOOP_FOOT.x, HOOP_FOOT.z, 0);
    add(PropKind.VolleyNet, NET_FOOT.x, NET_FOOT.z, 0);
    for (const f of CLUB_LOOSE) add(clubKind(f), f.x, f.z, 0);
  }
  for (const lamp of streetLamps(layout)) add(PropKind.LampPost, lamp.x, lamp.z, lamp.yaw);
  for (const f of streetFurniture(layout)) add(f.kind, f.x, f.z, f.yaw);
  for (const s of signalPoses(layout)) add(PropKind.Signal, s.x, s.z, s.yaw);
  for (const p of palmTrees(layout)) add(PropKind.Palm, p.x, p.z, p.yaw);
  for (const f of looseSeats(layout)) out.push({ id: out.length, kind: SEAT_KIND[f.seat], x: f.x, z: f.z, yaw: f.yaw, seat: { model: f.model, h: f.h, room: f.room, ...(f.pocket && { pocket: true }) } });
  // Benches along the seawall promenades, last so no earlier prop's id moved.
  for (const b of promenadeBenchPoses(layout)) add(PropKind.Bench, b.x, b.z, b.yaw);
  return out;
}

const SEAT_KIND = { chair: PropKind.SeatChair, stool: PropKind.SeatStool, armchair: PropKind.SeatArmchair } as const;

/** A loose chair or stool where it stands: the model and height it is drawn with, and the room it is in (if walled in). */
export interface LooseSeat {
  model: string;
  seat: 'chair' | 'stool' | 'armchair';
  x: number;
  z: number;
  yaw: number;
  h: number;
  room?: SeatRoom | undefined;
  /** In the casino's pocket room, which stands over open water south of the map and is only drawn from inside. */
  pocket?: boolean;
}

const TUB = 'props/casino/supper-tub-chair';
const STOOL = 'props/casino/bar-stool-leather';

/**
 * The loose chairs and stools this layout has, in a fixed order (the end of knockableProps): the houses', the bank's,
 * the casino's (the Supper Club's chairs, the Fan Hall's bar stools and the terrace bar's, with the resort quay) and
 * Club Lucero's (its bar stools and the tub chairs nobody sits in).
 */
export function looseSeats(layout: BlockLayout): LooseSeat[] {
  const out: LooseSeat[] = [];
  const inRoom = (rooms: readonly (SeatRoom & { floor?: number })[], x: number, z: number): SeatRoom | undefined => {
    const r = rooms.find((q) => !q.floor && x > q.west && x < q.east && z > q.north && z < q.south);
    return r && { west: r.west, east: r.east, north: r.north, south: r.south };
  };
  for (const h of housesIn(layout.buildings)) {
    for (const f of h.loose) out.push({ model: LOOSE_SEATS[f.kind]!.model, seat: LOOSE_SEATS[f.kind]!.seat, x: f.x, z: f.z, yaw: f.yaw, h: f.h, room: inRoom(h.rooms, f.x, f.z) });
  }
  if (layout.buildings.some((b) => b.id === BANK_BUILDING_ID && b.open)) {
    for (const f of BANK_LAYOUT.loose) out.push({ model: LOOSE_SEATS[f.kind]!.model, seat: LOOSE_SEATS[f.kind]!.seat, x: f.x, z: f.z, yaw: f.yaw, h: f.h, room: inRoom(BANK_LAYOUT.rooms, f.x, f.z) });
  }
  // The other branches' chairs (Ephue Bank): the same, moved with the building.
  for (const site of bankSitesIn(layout.buildings)) {
    if (site.index === 0) continue;
    for (const f of BANK_LAYOUT.loose) {
      const r = inRoom(BANK_LAYOUT.rooms, f.x, f.z);
      out.push({ model: LOOSE_SEATS[f.kind]!.model, seat: LOOSE_SEATS[f.kind]!.seat, x: f.x + site.dx, z: f.z + site.dz, yaw: f.yaw, h: f.h, room: r && { west: r.west + site.dx, east: r.east + site.dx, north: r.north + site.dz, south: r.south + site.dz } });
    }
  }
  if (layout.lands.some((l) => l.name === PALMA_QUAY.name)) {
    const wing = (w: { x: number; z: number; hx: number; hz: number }): SeatRoom => ({ west: w.x - w.hx, east: w.x + w.hx, north: w.z - w.hz, south: w.z + w.hz });
    for (const c of SUPPER_CHAIRS) out.push({ model: TUB, seat: 'chair', ...c, h: 0.78, room: wing(CASINO_WINGS.supperClub), pocket: true });
    for (const s of FAN_HALL_STOOLS) out.push({ model: STOOL, seat: 'stool', ...s, h: 1.0, room: wing(CASINO_WINGS.fanHall), pocket: true });
    for (const s of BAR_STOOLS) out.push({ model: STOOL, seat: 'stool', ...s, h: 0.95 });
  }
  if (layout.buildings.some((b) => b.id === LUCERO.id && b.open)) {
    const room: SeatRoom = { west: LUCERO_IN.west, east: LUCERO_IN.east, north: LUCERO_IN.north, south: LUCERO_IN.south };
    for (const p of LUCERO_LOOSE) out.push(p.kind === 'bar-stool' ? { model: STOOL, seat: 'stool', x: p.x, z: p.z, yaw: p.yaw, h: 0.82, room } : { model: TUB, seat: 'chair', x: p.x, z: p.z, yaw: p.yaw, h: 0.78, room });
  }
  return out;
}

/**
 * The street lamps that stand on the street, in layout.lamps order: not those over a bridge, whose own lamp posts
 * stand on its parapets (client water/causeway.ts). The client draws exactly these, so prop ids line up with its lamps.
 */
export function streetLamps(layout: BlockLayout): BlockLayout['lamps'] {
  const bridges = bridgesOf(layout.lands);
  return layout.lamps.filter((l) => bridgeSurface(bridges, l.x, l.z) === undefined);
}

/** How far each street item stands in from the road's edge (m): bins and hydrants at the curb, benches and café tables back. */
const SETBACK: Partial<Record<PropKind, number>> = { [PropKind.Bin]: 0.75, [PropKind.Hydrant]: 0.6, [PropKind.Meter]: 0.45, [PropKind.Bench]: 1.9, [PropKind.CafeTable]: 2.2 };

/**
 * Bins, hydrants, parking meters, benches and café tables along the sidewalks: beside most street lamps, 5 m along
 * the curb from it (away from the palms halfway between lamps), picked by a seeded roll so every layout gets the
 * same street. Kept off roads, bridges, intersections, building fronts and the water's edge.
 */
export function streetFurniture(layout: BlockLayout): { kind: PropKind; x: number; z: number; yaw: number }[] {
  const out: { kind: PropKind; x: number; z: number; yaw: number }[] = [];
  const rng = createRng(0x57ee7);
  const bridges = bridgesOf(layout.lands);
  // Clear of the roadway (and well back from any crossing road, where the signals and crosswalks are).
  const clear = (x: number, z: number, reach: number, own: number): boolean => {
    for (const [i, r] of layout.roads.entries()) {
      const [across, along] = r.axis === 'ns' ? [x - r.at, z] : [z - r.at, x];
      if (along < r.from - 1 || along > r.to + 1) continue;
      if (Math.abs(across) < r.width / 2 + (i === own ? 0.3 : 4)) return false;
    }
    // No street furniture on the military island: the base is dressed by its own module.
    if (!onLand(layout, x, z, 1) || bridges.some((b) => overBridge(b, x, z)) || onBase(x, z)) return false;
    return !layout.buildings.some((b) => Math.abs(x - b.x) < b.w / 2 + reach && Math.abs(z - b.z) < b.d / 2 + reach);
  };
  layout.lamps.forEach((lamp) => {
    const roll = rng.next();
    const side = rng.next() < 0.5 ? -1 : 1;
    const kind = roll < 0.22 ? PropKind.Bin : roll < 0.42 ? PropKind.Meter : roll < 0.55 ? PropKind.Hydrant : roll < 0.75 ? PropKind.Bench : roll < 0.85 ? PropKind.CafeTable : null;
    if (kind === null) return;
    // The lamp's frame: `along` the curb, `back` away from the road (the arm reaches the other way).
    const [ax, az] = [Math.cos(lamp.yaw), -Math.sin(lamp.yaw)];
    const [bx, bz] = [Math.sin(lamp.yaw), Math.cos(lamp.yaw)];
    const own = layout.roads.findIndex((r) => (r.axis === 'ns' ? Math.abs(Math.abs(lamp.x - r.at) - r.width / 2 - 0.6) < 0.01 : Math.abs(Math.abs(lamp.z - r.at) - r.width / 2 - 0.6) < 0.01));
    const back = SETBACK[kind]! - 0.6;
    const at = (s: number, b: number) => ({ x: lamp.x + ax * s + bx * b, z: lamp.z + az * s + bz * b });
    const c = at(5 * side, back);
    if (!clear(c.x, c.z, kind === PropKind.CafeTable ? 1.4 : 0.8, own)) return;
    if (kind === PropKind.CafeTable) {
      // A table with a chair either side of it along the sidewalk, facing it.
      out.push({ kind, x: c.x, z: c.z, yaw: lamp.yaw });
      for (const s of [-0.8, 0.8]) {
        const p = at(5 * side + s, back);
        out.push({ kind: PropKind.CafeChair, x: p.x, z: p.z, yaw: lamp.yaw + (s < 0 ? -Math.PI / 2 : Math.PI / 2) });
      }
    } else {
      // The bench model faces +z at yaw 0, and (sin yaw, cos yaw) here points away from the road: turned half round,
      // a bench faces the street with its back to the shopfronts (at lamp.yaw it faced the shop windows).
      out.push({ kind, x: c.x, z: c.z, yaw: kind === PropKind.Bench ? lamp.yaw + Math.PI : lamp.yaw });
    }
  });
  return out;
}

/** A prop's colliders in the world, where it stands. */
export function propColliders(prop: KnockableProp): (PropBox & { yaw: number })[] {
  const [c, s] = [Math.cos(prop.yaw), Math.sin(prop.yaw)];
  // The club's furniture stands on its deck, a step above the sand.
  const base = isClubKind(prop.kind) ? (beachClubFloor(prop.x, prop.z) ?? 0) : 0;
  return PROP_KINDS[prop.kind].colliders.map((b) => ({ ...b, x: prop.x + b.x * c + b.z * s, y: base + b.y, z: prop.z - b.x * s + b.z * c, yaw: prop.yaw }));
}

/**
 * Damage a car takes knocking `kind` over at `speed` (m/s): in proportion to the speed, `damage` at 15 m/s. A lamp
 * post at the Cheetah's top speed (55 m/s) costs 44 of its 250, about a third of the same hit into a wall.
 */
export const knockDamage = (kind: PropKind, speed: number): number => (PROP_KINDS[kind].damage * Math.max(0, speed)) / 15;

/**
 * The push a prop takes from a car moving at (cvx, cvz) whose contact normal (on the prop, facing the car) is
 * (nx, nz): along the car's travel, faster than the car for light things, plus a shove off the contact face.
 */
export function knockPush(kind: PropKind, cvx: number, cvz: number, nx: number, nz: number, into: number): { vx: number; vz: number } {
  const spec = PROP_KINDS[kind];
  let vx = cvx * spec.launch - nx * into * 0.25;
  let vz = cvz * spec.launch - nz * into * 0.25;
  const s = Math.hypot(vx, vz);
  if (s > PROP_MAX_LAUNCH) {
    vx *= PROP_MAX_LAUNCH / s;
    vz *= PROP_MAX_LAUNCH / s;
  }
  // On the wire's centimetre grid, so a predicted knock and the server's tumble the same.
  return { vx: Math.round(vx * 100) / 100, vz: Math.round(vz * 100) / 100 };
}

/**
 * Which props stand and which are down, for one simulation (a room's, or a client's prediction). Bumps `revision`
 * on every change.
 */
export class PropField {
  readonly props: readonly KnockableProp[];
  readonly knocked = new Map<number, Knock>();
  revision = 0;

  constructor(layout: BlockLayout) {
    this.props = knockableProps(layout);
  }

  isStanding(id: number): boolean {
    return !this.knocked.has(id);
  }

  /** Knocks a standing prop. Returns false if it was already down. */
  knock(id: number, knock: Knock): boolean {
    if (this.knocked.has(id) || !this.props[id]) return false;
    this.knocked.set(id, knock);
    this.revision++;
    return true;
  }

  /** Stands a knocked prop up again. Returns false if it was standing. */
  restore(id: number): boolean {
    if (!this.knocked.delete(id)) return false;
    this.revision++;
    return true;
  }

  /**
   * A client takes the server's word: what the server has down is down (with the server's push, unless this client
   * already knocked it itself), and what the server has standing stands, except a knock this client predicted in
   * the last `grace` ticks, which the server's next state will confirm. Returns the props whose standing changed.
   */
  applyServer(knocked: readonly ({ id: number } & Knock)[], now: number, grace: number): { down: number[]; up: number[] } {
    const down: number[] = [];
    const up: number[] = [];
    const server = new Set<number>();
    for (const k of knocked) {
      if (!this.props[k.id]) continue;
      server.add(k.id);
      if (!this.knocked.has(k.id)) {
        this.knocked.set(k.id, { at: k.at, vx: k.vx, vz: k.vz });
        down.push(k.id);
      }
    }
    for (const [id, k] of this.knocked) {
      if (server.has(id) || now - k.at < grace) continue;
      this.knocked.delete(id);
      up.push(id);
    }
    if (down.length || up.length) this.revision++;
    return { down, up };
  }
}

/** Ground height under a tumbling prop: the Beach Club's deck, the land's top, a beach's slope into the water, or the bay floor. */
export function propGround(lands: readonly Land[], x: number, z: number): number {
  const club = beachClubFloor(x, z);
  if (club !== undefined && lands.some((l) => l.name === HARBOR_BEACH.name)) return club;
  const beach = beachGround(lands, x, z);
  if (beach !== undefined) return beach;
  return onLand({ lands: lands as Land[] }, x, z) ? 0 : -9;
}

/** A prop's pose: its foot's position and its rotation (a quaternion). */
export interface PropPose {
  x: number;
  y: number;
  z: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
}

/** Tumbles are sampled at this rate (Hz) and run at most this long (s) before they're called settled. */
const SAMPLE_HZ = 30;
const MAX_TUMBLE = 7;
const SUBSTEPS = 4;
const GRAVITY = 9.81;
const RESTITUTION = 0.25;
/** How far inside a room's walls a tumbling seat's centre stays (m). */
const ROOM_MARGIN = 0.3;
const FRICTION = 0.7;

/**
 * A knocked prop's whole tumble, sampled at 30 Hz from the hit until it comes to rest: a rigid body (gravity, spin,
 * ground contacts with bounce and friction) started from the prop's standing pose and the push it took. Pure and
 * deterministic for the same prop and knock, so every client draws the same tumble and the same resting place.
 * Each sample is the foot's position and rotation, 7 floats; the last one is the resting pose.
 */
export function simulateTumble(prop: KnockableProp, knock: Knock, ground: (x: number, z: number) => number): Float32Array {
  const spec = PROP_KINDS[prop.kind];
  const room = prop.seat?.room;
  const rng = createRng(((prop.id + 1) * 0x9e3779b1) ^ knock.at);
  const speed = Math.hypot(knock.vx, knock.vz);
  const [dx, dz] = speed > 1e-6 ? [knock.vx / speed, knock.vz / speed] : [-Math.sin(prop.yaw), -Math.cos(prop.yaw)];
  const base = ground(prop.x, prop.z);
  // State: centre of mass, velocity, rotation, angular velocity (world).
  let [px, py, pz] = [prop.x, base + spec.com, prop.z];
  let [vx, vy, vz] = [knock.vx, Math.min(6.5, speed * 0.28 + (rng.next() - 0.5) * 0.4), knock.vz];
  let [qx, qy, qz, qw] = [0, Math.sin(prop.yaw / 2), 0, Math.cos(prop.yaw / 2)];
  // Tipping: about up × travel (the top goes with the push), harder the faster it's hit, with some random twirl.
  // Up × travel = (0,1,0) × (dx,0,dz) = (dz, 0, -dx).
  const tipRate = spec.tip * Math.min(9, 1.6 + speed * 0.55);
  let [wx, wy, wz] = [dz * tipRate, (rng.next() - 0.5) * Math.min(6, 0.5 + speed * 0.35), -dx * tipRate];
  if (spec.roll) {
    // A long, low thing (a lounger) rolls over onto its side about its long axis, whichever way it was hit: towards
    // the push's side, or either way when it's hit end-on.
    const [ax, az] = [Math.cos(prop.yaw), -Math.sin(prop.yaw)];
    const across = dx * -az + dz * ax;
    const side = Math.abs(across) > 0.2 ? Math.sign(across) : rng.next() < 0.5 ? -1 : 1;
    const roll = side * Math.min(8, spec.roll + speed * 0.1);
    wx = wx * 0.3 + ax * roll;
    wz = wz * 0.3 + az * roll;
  }
  // It pivots up off whatever it stands on rather than spinning a foot down into the ground: lift the centre of mass
  // as fast as the spin would drive the lowest-going foot down.
  {
    const [c, sn] = [Math.cos(prop.yaw), Math.sin(prop.yaw)];
    let sink = 0;
    for (const p of spec.contacts) {
      if (p[1] > -spec.com + 0.05) continue;
      const [rx, rz] = [p[0] * c + p[2] * sn, -p[0] * sn + p[2] * c];
      sink = Math.min(sink, vy + (wz * rx - wx * rz));
    }
    vy -= sink;
  }
  const [ix, iy, iz] = spec.inertia;
  const dt = 1 / (SAMPLE_HZ * SUBSTEPS);
  const frames: number[] = [];
  let still = 0;
  const rot = (x: number, y: number, z: number): [number, number, number] => {
    // v' = q v q*
    const tx = 2 * (qy * z - qz * y);
    const ty = 2 * (qz * x - qx * z);
    const tz = 2 * (qx * y - qy * x);
    return [x + qw * tx + (qy * tz - qz * ty), y + qw * ty + (qz * tx - qx * tz), z + qw * tz + (qx * ty - qy * tx)];
  };
  const unrot = (x: number, y: number, z: number): [number, number, number] => {
    const [cx, cy, cz] = [-qx, -qy, -qz];
    const tx = 2 * (cy * z - cz * y);
    const ty = 2 * (cz * x - cx * z);
    const tz = 2 * (cx * y - cy * x);
    return [x + qw * tx + (cy * tz - cz * ty), y + qw * ty + (cz * tx - cx * tz), z + qw * tz + (cx * ty - cy * tx)];
  };
  // World inverse inertia times a world vector: R I⁻¹ Rᵀ v.
  const invI = (x: number, y: number, z: number): [number, number, number] => {
    const [bx, by, bz] = unrot(x, y, z);
    return rot(bx / ix, by / iy, bz / iz);
  };
  const push = () => {
    // The foot (the pose's origin) is com below the centre of mass, in the body's frame.
    const [ox, oy, oz] = rot(0, -spec.com, 0);
    frames.push(px + ox, py + oy, pz + oz, qx, qy, qz, qw);
  };
  push();
  for (let frame = 1; frame <= SAMPLE_HZ * MAX_TUMBLE; frame++) {
    for (let s = 0; s < SUBSTEPS; s++) {
      // In the water it sinks slowly, slowed hard.
      const wet = py < WATER_LEVEL;
      vy -= (wet ? GRAVITY * 0.15 : GRAVITY) * dt;
      if (wet) {
        const d = Math.exp(-dt * 3);
        vx *= d;
        vy *= d;
        vz *= d;
        wx *= d;
        wy *= d;
        wz *= d;
      }
      px += vx * dt;
      py += vy * dt;
      pz += vz * dt;
      // A seat in a room stays inside its walls: it hits one and drops (the tumble knows no geometry but the floor).
      if (room) {
        if (px < room.west + ROOM_MARGIN || px > room.east - ROOM_MARGIN) {
          px = Math.max(room.west + ROOM_MARGIN, Math.min(room.east - ROOM_MARGIN, px));
          vx *= -0.3;
        }
        if (pz < room.north + ROOM_MARGIN || pz > room.south - ROOM_MARGIN) {
          pz = Math.max(room.north + ROOM_MARGIN, Math.min(room.south - ROOM_MARGIN, pz));
          vz *= -0.3;
        }
      }
      // q += 0.5 * (w, 0) * q * dt
      const [ax, ay, az, aw] = [
        0.5 * dt * (wx * qw + wy * qz - wz * qy),
        0.5 * dt * (wy * qw + wz * qx - wx * qz),
        0.5 * dt * (wz * qw + wx * qy - wy * qx),
        0.5 * dt * (-wx * qx - wy * qy - wz * qz),
      ];
      qx += ax;
      qy += ay;
      qz += az;
      qw += aw;
      const n = Math.hypot(qx, qy, qz, qw);
      qx /= n;
      qy /= n;
      qz /= n;
      qw /= n;
      // Nor does any of it poke through a wall once it has turned over: the legs and the foot stay inside too.
      if (room) {
        const [fx0, , fz0] = rot(0, -spec.com, 0);
        let [lo, hi, nlo, nhi] = [Math.min(0, fx0), Math.max(0, fx0), Math.min(0, fz0), Math.max(0, fz0)];
        for (const c of spec.contacts) {
          const [rx, , rz] = rot(c[0], c[1], c[2]);
          lo = Math.min(lo, rx);
          hi = Math.max(hi, rx);
          nlo = Math.min(nlo, rz);
          nhi = Math.max(nhi, rz);
        }
        const inset = 0.05;
        if (px + lo < room.west + inset) { px = room.west + inset - lo; if (vx < 0) vx *= -0.3; }
        if (px + hi > room.east - inset) { px = room.east - inset - hi; if (vx > 0) vx *= -0.3; }
        if (pz + nlo < room.north + inset) { pz = room.north + inset - nlo; if (vz < 0) vz *= -0.3; }
        if (pz + nhi > room.south - inset) { pz = room.south - inset - nhi; if (vz > 0) vz *= -0.3; }
      }
      const floor = ground(px, pz);
      let deepest = 0;
      for (const c of spec.contacts) {
        const [rx, ry, rz] = rot(c[0], c[1], c[2]);
        const depth = floor - (py + ry);
        if (depth <= 0) continue;
        deepest = Math.max(deepest, depth);
        // Velocity of the contact point: v + w × r.
        const cvx = vx + (wy * rz - wz * ry);
        const cvy = vy + (wz * rx - wx * rz);
        const cvz = vz + (wx * ry - wy * rx);
        if (cvy >= 0) continue;
        // Normal impulse along +Y: j = -(1+e) vn / (1/m + n·((I⁻¹ (r×n)) × r)), unit mass.
        const [kx, , kz] = invI(-rz, 0, rx); // r × (0,1,0) = (-rz, 0, rx)
        const ny = 1 + ((kz * rx) - (kx * rz)); // ((I⁻¹(r×n)) × r)·n
        const j = (-(1 + (cvy < -1 ? RESTITUTION : 0)) * cvy) / ny;
        // Friction against the sliding velocity, capped by the friction cone.
        const st = Math.hypot(cvx, cvz);
        let [fx, fz] = [0, 0];
        if (st > 1e-6) {
          const [tx, tz] = [-cvx / st, -cvz / st];
          // Effective mass along the tangent.
          const [cx, cy2, cz] = [ry * tz - 0, rz * tx - rx * tz, 0 - ry * tx]; // r × t, t = (tx, 0, tz)
          const [mx, my, mz] = invI(cx, cy2, cz);
          const along = 1 + ((my * rz - mz * ry) * tx + (mx * ry - my * rx) * tz);
          const jt = Math.min(FRICTION * j, st / along);
          fx = tx * jt;
          fz = tz * jt;
        }
        const [Jx, Jy, Jz] = [fx, j, fz];
        vx += Jx;
        vy += Jy;
        vz += Jz;
        // w += I⁻¹ (r × J)
        const [dwx, dwy, dwz] = invI(ry * Jz - rz * Jy, rz * Jx - rx * Jz, rx * Jy - ry * Jx);
        wx += dwx;
        wy += dwy;
        wz += dwz;
      }
      if (deepest > 0) {
        py += deepest;
        // Sand drags at whatever touches it, so a prop comes to rest rather than skating; and once it's nearly
        // still it settles quickly instead of creeping on its contacts.
        const slow = Math.hypot(vx, vy, vz) < 0.4 && Math.hypot(wx, wy, wz) < 0.8;
        const drag = Math.exp(-dt * (slow ? 10 : 2.2));
        vx *= drag;
        vz *= drag;
        const spinDrag = Math.exp(-dt * (slow ? 10 : 2.5));
        wx *= spinDrag;
        wy *= spinDrag;
        wz *= spinDrag;
      }
    }
    push();
    // Nearly still for a third of a second: asleep where it lies.
    const moving = Math.hypot(vx, vy, vz) > 0.25 || Math.hypot(wx, wy, wz) > 0.5;
    still = moving ? 0 : still + 1;
    if (still >= SAMPLE_HZ / 3) break;
  }
  return new Float32Array(frames);
}

/**
 * What a knocked prop does from the hit until it rests, as 30 Hz pose samples (see simulateTumble): a heavy, anchored
 * thing pushed gently bends over at its foot; anything else, or one hit hard enough to snap, tumbles.
 */
export function simulateKnock(prop: KnockableProp, knock: Knock, ground: (x: number, z: number) => number): Float32Array {
  // A seat in a room lands on that room's floor, not on whatever the map has under it: the casino's pocket room stands
  // over open bay, where the map's ground is the seabed, so its chairs used to drop through the floor with a splash.
  if (prop.seat?.room) ground = roomFloor;
  const hinge = PROP_KINDS[prop.kind].hinge;
  if (hinge && Math.hypot(knock.vx, knock.vz) < hinge.snap) return simulateBend(prop, knock, ground);
  return simulateTumble(prop, knock, ground);
}

/** a * b for quaternions (x, y, z, w). */
const qmul = (ax: number, ay: number, az: number, aw: number, bx: number, by: number, bz: number, bw: number): [number, number, number, number] => [
  aw * bx + bw * ax + ay * bz - az * by,
  aw * by + bw * ay + az * bx - ax * bz,
  aw * bz + bw * az + ax * by - ay * bx,
  aw * bw - ax * bx - ay * by - az * bz,
];

/**
 * A heavy prop bent over at its foot: it falls about its foot like a toppling pole (gravity pulling it over faster the
 * further it leans), stops at its lean with a small bounce, and stays there. The foot doesn't move.
 */
export function simulateBend(prop: KnockableProp, knock: Knock, ground: (x: number, z: number) => number): Float32Array {
  const spec = PROP_KINDS[prop.kind];
  const hinge = spec.hinge!;
  const speed = Math.hypot(knock.vx, knock.vz);
  let [dx, dz] = speed > 1e-6 ? [knock.vx / speed, knock.vz / speed] : [-Math.sin(prop.yaw), -Math.cos(prop.yaw)];
  if (hinge.across) {
    // Over towards whichever side of it the push went: along its local z axis.
    const [lx, lz] = [Math.sin(prop.yaw), Math.cos(prop.yaw)];
    const side = dx * lx + dz * lz >= 0 ? 1 : -1;
    [dx, dz] = [lx * side, lz * side];
  }
  const target = Math.min(hinge.maxLean, hinge.minLean + 0.1 * speed);
  const base = ground(prop.x, prop.z);
  // Toppling about the foot: θ'' = g·com / (I + com²) · sin θ, with unit mass.
  const pull = (GRAVITY * spec.com) / (spec.inertia[0] + spec.com * spec.com);
  const [sy, cy] = [Math.sin(prop.yaw / 2), Math.cos(prop.yaw / 2)];
  let lean = 0;
  let rate = 0.4 + speed * 0.12;
  const frames: number[] = [];
  const push = () => {
    // About up × push = (dz, 0, -dx): the top goes with the push.
    const [s, c] = [Math.sin(lean / 2), Math.cos(lean / 2)];
    frames.push(prop.x, base, prop.z, ...qmul(dz * s, 0, -dx * s, c, 0, sy, 0, cy));
  };
  push();
  const dt = 1 / (SAMPLE_HZ * SUBSTEPS);
  for (let frame = 1; frame <= SAMPLE_HZ * MAX_TUMBLE; frame++) {
    for (let i = 0; i < SUBSTEPS; i++) {
      rate += pull * Math.sin(lean) * dt;
      rate *= Math.exp(-dt * 1.2);
      lean += rate * dt;
      if (lean >= target) {
        lean = target;
        if (rate > 0) rate *= -0.2;
      }
    }
    push();
    if (target - lean < 0.005 && Math.abs(rate) < 0.05) break;
  }
  return new Float32Array(frames);
}

/** Where a tumble is `seconds` after the hit (the resting pose once it's over). Writes into `out`. */
export function tumblePose(frames: Float32Array, seconds: number, out: PropPose): PropPose {
  const count = frames.length / 7;
  const t = Math.max(0, seconds) * SAMPLE_HZ;
  const i = Math.min(count - 1, Math.floor(t));
  const j = Math.min(count - 1, i + 1);
  const f = i === j ? 0 : t - i;
  const a = i * 7;
  const b = j * 7;
  const lerp = (k: number) => frames[a + k]! + (frames[b + k]! - frames[a + k]!) * f;
  out.x = lerp(0);
  out.y = lerp(1);
  out.z = lerp(2);
  // Short-way nlerp between neighbouring samples is plenty at 30 Hz.
  const sign = frames[a + 3]! * frames[b + 3]! + frames[a + 4]! * frames[b + 4]! + frames[a + 5]! * frames[b + 5]! + frames[a + 6]! * frames[b + 6]! < 0 ? -1 : 1;
  let qx = frames[a + 3]! + (sign * frames[b + 3]! - frames[a + 3]!) * f;
  let qy = frames[a + 4]! + (sign * frames[b + 4]! - frames[a + 4]!) * f;
  let qz = frames[a + 5]! + (sign * frames[b + 5]! - frames[a + 5]!) * f;
  let qw = frames[a + 6]! + (sign * frames[b + 6]! - frames[a + 6]!) * f;
  const n = Math.hypot(qx, qy, qz, qw) || 1;
  qx /= n;
  qy /= n;
  qz /= n;
  qw /= n;
  out.qx = qx;
  out.qy = qy;
  out.qz = qz;
  out.qw = qw;
  return out;
}

/** How long a tumble runs (s) before it's at rest. */
export const tumbleLength = (frames: Float32Array): number => (frames.length / 7 - 1) / SAMPLE_HZ;
