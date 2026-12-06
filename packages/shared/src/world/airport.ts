import type { StaticBox } from '../casino/geometry';
import { createRng } from '../rng';
import type { BlockLayout, Footprint } from './block';
import { AIRPORT_APRON_Z, AIRPORT_ISLAND, AIRPORT_RUNWAY, AIRPORT_SPUR_X } from './isla-larga';

/**
 * The airport island's buildings and apron (#854 item 10): a regional airport on the apron between the island's north
 * shore and the apron road. From west to east: three portal-frame hangars, the general aviation apron with light planes
 * tied down, the control tower over its operations block, the business jet stands, the airliner's stand and the
 * passenger terminal, which faces the drawbridge spur and the forecourt across it. East of the spur, the car parks.
 *
 * Everything here is plain data both sides read: the server collides the footprints (the terminal, the hangars and
 * the tower's block, drawn by client/airport-view.ts as `bespoke`) and `AIRPORT_STATICS` (the tower's shaft and cab, the
 * hangars' arched roofs, the jet bridge, the terminal canopy, the fence, masts, the parked aircraft, ground vehicles
 * and cars); the client draws the same positions. Buildings stand clear of the apron road's and the spur's palms and
 * lamps (the road's width plus the sidewalk), so no street furniture or palm moves.
 */

/** The footprints' kind: drawn by airport-view.ts, collided by AIRPORT_STATICS (physics skips their own box). */
const KIND = 'airport' as const;

/** The apron concrete's north edge (block-view.ts airportApron), and the south edge buildings keep clear of (the palms). */
export const APRON_NORTH = AIRPORT_ISLAND.north + 6;
export const APRON_BUILD_SOUTH = AIRPORT_APRON_Z - 8;

/** The hangars' wall height (m); the barrel roof rises from it to the footprint's height at the crown. Same as the base's. */
export const AIRPORT_HANGAR_EAVE = 8;
/** The roof's height at `t` (-1..1 across the span). */
export const hangarArchY = (crown: number, t: number): number => AIRPORT_HANGAR_EAVE + (crown - AIRPORT_HANGAR_EAVE) * (1 - t * t);

/** Three hangars in a row at the west end, doors to the south (to the apron road): 36 m door spans, 28 m deep. */
export const AIRPORT_HANGARS: readonly Footprint[] = [208, 252, 296].map((x, i) => ({
  id: `airport-hangar-${i + 1}`,
  kind: KIND,
  name: `Hangar ${i + 1}`,
  x,
  z: 263,
  w: 36,
  d: 28,
  h: 13.5,
  front: 's' as const,
  bespoke: true,
}));

/** The passenger terminal: two storeys, its landside front (glazed hall, canopy, name) on the spur, the apron to its west. */
export const AIRPORT_TERMINAL: Footprint = { id: 'airport-terminal', kind: KIND, name: 'Terminal', x: 639.5, z: 262, w: 55, d: 34, h: 11, front: 'e', bespoke: true };

/** The control tower's operations block (the footprint), with the shaft rising from its north half to the glazed cab. */
export const AIRPORT_TOWER_BLOCK: Footprint = { id: 'airport-tower', kind: KIND, name: 'Control Tower', x: 462, z: 266, w: 16, d: 12, h: 4.6, bespoke: true };
export const AIRPORT_TOWER = {
  x: 462,
  z: 262.5,
  /** The shaft's half width, and the height its cab sits on. */
  shaft: 2.4,
  cabFloor: 24,
  /** The cab: an octagon this far across its flats, glazed from sill to roof. */
  cabHalf: 4.2,
  cabTop: 28.6,
  roofTop: 29.4,
  /** The mast on the roof. */
  mastTop: 34,
} as const;

/** Every airport building, after the city's (CITY lists them last, so no other building's index moves). */
export const AIRPORT_BUILDINGS: readonly Footprint[] = [...AIRPORT_HANGARS, AIRPORT_TOWER_BLOCK, AIRPORT_TERMINAL];

/** The terminal's landside canopy over the drop-off: from its east face out over the sidewalk, between the spur's lamps. */
export const TERMINAL_CANOPY = { west: AIRPORT_TERMINAL.x + AIRPORT_TERMINAL.w / 2, east: AIRPORT_SPUR_X - 6.6, north: 255, south: 271, y: 4.6, thick: 0.6 } as const;
/** Its columns along the kerb edge. */
export const CANOPY_COLUMNS: readonly { x: number; z: number }[] = [256, 263, 270].map((z) => ({ x: TERMINAL_CANOPY.east - 0.5, z }));

/**
 * The jet bridge from the terminal's west face to the airliner's forward door: the rotunda (a drum on a column at the
 * terminal), the tunnel, and the cab on its wheeled leg at the door. Floor height `floor`.
 */
export const JET_BRIDGE = { rotunda: { x: 609.5, z: 253, r: 1.8 }, cab: { x: 598.2, z: 260.2 }, floor: 2.1, height: 2.7, width: 2.6 } as const;

/** What stands parked on the apron: the airliner at the terminal, two business jets, three light planes. Nose along local -Z, turned by yaw. */
export type AircraftKind = 'airliner' | 'bizjet' | 'light';
export interface ParkedAircraft {
  kind: AircraftKind;
  x: number;
  z: number;
  yaw: number;
}
export const PARKED_AIRCRAFT: readonly ParkedAircraft[] = [
  // Nose-in at the terminal (nose east), its port side to the jet bridge.
  { kind: 'airliner', x: 589, z: 264.5, yaw: -Math.PI / 2 },
  // The business jets, angled toward the apron road.
  { kind: 'bizjet', x: 522, z: 262, yaw: Math.PI * 0.82 },
  { kind: 'bizjet', x: 547, z: 262, yaw: Math.PI * 0.82 },
  // Light planes tied down in a row, noses north.
  { kind: 'light', x: 344, z: 262, yaw: 0 },
  { kind: 'light', x: 362, z: 262, yaw: 0 },
  { kind: 'light', x: 380, z: 262, yaw: 0 },
];

/** Each kind's solid, in its own frame (nose to -Z): boxes as [x, y, z, hx, hy, hz]. Matches the models in airport-view.ts. */
export const AIRCRAFT_SOLIDS: Record<AircraftKind, readonly (readonly [number, number, number, number, number, number])[]> = {
  // ATR 72: fuselage, the high wing and nacelles, the T-tail's fin.
  airliner: [
    [0, 2.25, 0, 1.35, 1.45, 13.2],
    [0, 4.3, -1.4, 13.5, 0.25, 1.4],
    [0, 5.6, 11.6, 0.2, 2.0, 1.5],
  ],
  // Business jet: fuselage, low wing, rear engines and the fin.
  bizjet: [
    [0, 1.9, 0, 1.15, 1.1, 10.2],
    [0, 1.2, 1.5, 10, 0.25, 2.2],
    [0, 4.6, 8.5, 0.2, 2.6, 1.5],
  ],
  // Cessna 172: fuselage and the high wing on its struts.
  light: [
    [0, 1.1, 0, 0.6, 0.8, 4.0],
    [0, 2.3, -0.6, 5.5, 0.12, 0.8],
  ],
};

/** Ground service equipment, parked where it works: tugs and baggage cart trains, the refueller, airstairs, a power cart. */
export type GseKind = 'tug' | 'cart' | 'fuel' | 'stairs' | 'gpu';
export interface ParkedGse {
  kind: GseKind;
  x: number;
  z: number;
  yaw: number;
}
export const PARKED_GSE: readonly ParkedGse[] = [
  // A baggage train behind the airliner's wing: a tug and three carts, heading west.
  { kind: 'tug', x: 586, z: 279, yaw: Math.PI / 2 },
  { kind: 'cart', x: 590.5, z: 279, yaw: Math.PI / 2 },
  { kind: 'cart', x: 594.2, z: 279, yaw: Math.PI / 2 },
  { kind: 'cart', x: 597.9, z: 279, yaw: Math.PI / 2 },
  // The airstairs at its rear door and a power cart under the nose.
  { kind: 'stairs', x: 579.5, z: 259.6, yaw: Math.PI },
  { kind: 'gpu', x: 601.5, z: 268.5, yaw: 0 },
  // The refueller beside the business jets, a second tug and carts parked by the terminal.
  { kind: 'fuel', x: 534.5, z: 274.5, yaw: Math.PI / 2 },
  { kind: 'tug', x: 606, z: 278.5, yaw: 0 },
  { kind: 'cart', x: 609.5, z: 274, yaw: 0 },
];
/** Each kind's footprint (half sizes) and height, in its own frame (front to -Z). */
export const GSE_SIZE: Record<GseKind, { hx: number; hz: number; h: number }> = {
  tug: { hx: 0.95, hz: 1.65, h: 1.35 },
  cart: { hx: 0.75, hz: 1.5, h: 2.0 },
  fuel: { hx: 1.22, hz: 4.25, h: 2.6 },
  stairs: { hx: 1.1, hz: 3.0, h: 3.2 },
  gpu: { hx: 0.7, hz: 1.1, h: 1.2 },
};

/** The car parks east of the spur: inside the forecourt loop and north of the forecourt road. [west, east, north, south]. */
export const CAR_PARKS: readonly (readonly [number, number, number, number])[] = [
  [689, 746, 243, 254],
  [689, 726.5, 270.5, 282],
];
/** A parking bay's width (m) and depth. */
export const BAY = { w: 2.6, d: 5 } as const;
/**
 * The cars standing in the bays: each lot's row of bays along its far edge, every bay with a seeded chance of a car
 * (fixed here, so the server and client agree): x is the bay's centre, z its centre, yaw 0 nose north, PI nose south.
 */
export const PARKED_CARS: readonly { x: number; z: number; yaw: number; model: number }[] = (() => {
  const out: { x: number; z: number; yaw: number; model: number }[] = [];
  const rng = createRng(0x2e1f);
  const next = () => rng.next();
  for (const [li, [w, e, n, s]] of CAR_PARKS.entries()) {
    const nose = li === 0 ? 0 : Math.PI;
    const z = li === 0 ? n + BAY.d / 2 + 0.3 : s - BAY.d / 2 - 0.3;
    const count = Math.floor((e - w - 1) / BAY.w);
    for (let k = 0; k < count; k++) {
      if (next() < 0.35) continue;
      out.push({ x: w + 0.5 + (k + 0.5) * BAY.w, z, yaw: nose + (next() - 0.5) * 0.08, model: Math.floor(next() * 5) });
    }
  }
  return out;
})();
/** A parked car's solid (half sizes, m). */
export const PARKED_CAR = { hx: 0.95, hz: 2.3, h: 1.5 } as const;

/** Floodlight masts along the apron's back edge, their lamp bars aimed south over it (yaw PI: base-view.ts convention). */
export const AIRPORT_FLOODLIGHTS: readonly { x: number; z: number; yaw: number }[] = [330, 412, 498, 566].map((x) => ({ x, z: APRON_NORTH + 2.5, yaw: Math.PI }));
export const AIRPORT_FLOODLIGHT_HEIGHT = 22;

/** The windsock, south of the runway at midfield. */
export const AIRPORT_WINDSOCK = { x: 468, z: AIRPORT_RUNWAY.z + AIRPORT_RUNWAY.width / 2 + 14, h: 6.5 } as const;

/** The perimeter fence: this far in from the island's shore all round, open where the spur comes off the drawbridge. */
export const AIRPORT_FENCE = { inset: 1.6, height: 2.4, gateWest: AIRPORT_SPUR_X - 12, gateEast: AIRPORT_SPUR_X + 12 } as const;
/** The fence's straight runs [x0, z0, x1, z1], clockwise from the gate's east side. */
export const AIRPORT_FENCE_RUNS: readonly (readonly [number, number, number, number])[] = (() => {
  const L = AIRPORT_ISLAND;
  const f = AIRPORT_FENCE;
  const [w, e, n, s] = [L.west + f.inset, L.east - f.inset, L.north + f.inset, L.south - f.inset];
  return [
    [f.gateEast, n, e, n],
    [e, n, e, s],
    [e, s, w, s],
    [w, s, w, n],
    [w, n, f.gateWest, n],
  ];
})();

/** Whether a layout has the airport island. */
export const hasAirport = (layout: Pick<BlockLayout, 'lands'>): boolean => layout.lands.some((l) => l.name === AIRPORT_ISLAND.name);

const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): StaticBox => ({ x: (x0 + x1) / 2, y: (y0 + y1) / 2, z: (z0 + z1) / 2, hx: (x1 - x0) / 2, hy: (y1 - y0) / 2, hz: (z1 - z0) / 2 });

/** A box given in a frame at (x, z) turned by yaw (three.js rotateY): its centre moves with the frame, its own turn is yaw. */
export function turnedBox(x: number, z: number, yaw: number, lx: number, ly: number, lz: number, hx: number, hy: number, hz: number): StaticBox {
  const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
  return { x: x + lx * c + lz * s, y: ly, z: z - lx * s + lz * c, hx, hy, hz, ry: yaw };
}

/** A hangar's solid: the plinth, the walls up to the eave, and the barrel roof (spanning x, its ridge along z) in slices. */
export function airportHangarBoxes(b: Footprint): StaticBox[] {
  const [x0, x1, z0, z1] = [b.x - b.w / 2, b.x + b.w / 2, b.z - b.d / 2, b.z + b.d / 2];
  const out = [box(x0 - 0.15, x1 + 0.15, 0, 0.5, z0 - 0.15, z1 + 0.15), box(x0, x1, 0, AIRPORT_HANGAR_EAVE, z0, z1)];
  const slices = 16;
  for (let i = 0; i < slices; i++) {
    const [ta, tb] = [-1 + (2 * i) / slices, -1 + (2 * (i + 1)) / slices];
    const top = hangarArchY(b.h, Math.abs(ta) < Math.abs(tb) ? ta : tb);
    out.push(box(b.x + (ta * b.w) / 2, b.x + (tb * b.w) / 2, AIRPORT_HANGAR_EAVE, top, z0 - 0.3, z1 + 0.3));
  }
  return out;
}

/** The jet bridge's tunnel as one turned box from the rotunda to the cab, and its column and leg. */
export function jetBridgeBoxes(): StaticBox[] {
  const j = JET_BRIDGE;
  const [dx, dz] = [j.cab.x - j.rotunda.x, j.cab.z - j.rotunda.z];
  const len = Math.hypot(dx, dz);
  const yaw = Math.atan2(dx, dz);
  const mid = { x: (j.rotunda.x + j.cab.x) / 2, z: (j.rotunda.z + j.cab.z) / 2 };
  return [
    turnedBox(mid.x, mid.z, yaw, 0, j.floor + j.height / 2, 0, j.width / 2, j.height / 2, len / 2 + 1.2),
    box(j.rotunda.x - j.rotunda.r, j.rotunda.x + j.rotunda.r, j.floor - 0.3, j.floor + j.height + 0.3, j.rotunda.z - j.rotunda.r, j.rotunda.z + j.rotunda.r),
    box(j.rotunda.x - 0.45, j.rotunda.x + 0.45, 0, j.floor, j.rotunda.z - 0.45, j.rotunda.z + 0.45),
    box(j.cab.x - 1.1, j.cab.x + 1.1, 0, j.floor, j.cab.z - 0.5, j.cab.z + 0.5),
  ];
}

/** Every solid of the airport (the physics adds these; the footprints themselves are skipped). */
export function airportStatics(): StaticBox[] {
  const T = AIRPORT_TOWER;
  const t = AIRPORT_TERMINAL;
  const k = TERMINAL_CANOPY;
  const tb = AIRPORT_TOWER_BLOCK;
  const f = AIRPORT_FENCE;
  return [
    // The terminal's block up to the parapet, and the tower's operations block.
    box(t.x - t.w / 2, t.x + t.w / 2, 0, t.h, t.z - t.d / 2, t.z + t.d / 2),
    box(tb.x - tb.w / 2, tb.x + tb.w / 2, 0, tb.h, tb.z - tb.d / 2, tb.z + tb.d / 2),
    ...AIRPORT_HANGARS.flatMap(airportHangarBoxes),
    // The tower's shaft, its cab and roof.
    box(T.x - T.shaft, T.x + T.shaft, 0, T.cabFloor, T.z - T.shaft, T.z + T.shaft),
    box(T.x - T.cabHalf, T.x + T.cabHalf, T.cabFloor, T.roofTop, T.z - T.cabHalf, T.z + T.cabHalf),
    // The canopy slab and its columns.
    box(k.west, k.east, k.y, k.y + k.thick, k.north, k.south),
    ...CANOPY_COLUMNS.map((c) => box(c.x - 0.2, c.x + 0.2, 0, k.y, c.z - 0.2, c.z + 0.2)),
    ...jetBridgeBoxes(),
    ...AIRPORT_FENCE_RUNS.map(([x0, z0, x1, z1]) => box(Math.min(x0, x1) - 0.06, Math.max(x0, x1) + 0.06, 0, f.height, Math.min(z0, z1) - 0.06, Math.max(z0, z1) + 0.06)),
    ...AIRPORT_FLOODLIGHTS.map((m) => box(m.x - 0.25, m.x + 0.25, 0, AIRPORT_FLOODLIGHT_HEIGHT, m.z - 0.25, m.z + 0.25)),
    box(AIRPORT_WINDSOCK.x - 0.08, AIRPORT_WINDSOCK.x + 0.08, 0, AIRPORT_WINDSOCK.h, AIRPORT_WINDSOCK.z - 0.08, AIRPORT_WINDSOCK.z + 0.08),
    ...PARKED_AIRCRAFT.flatMap((a) => AIRCRAFT_SOLIDS[a.kind].map(([lx, ly, lz, hx, hy, hz]) => turnedBox(a.x, a.z, a.yaw, lx, ly, lz, hx, hy, hz))),
    ...PARKED_GSE.map((g) => {
      const s = GSE_SIZE[g.kind];
      return turnedBox(g.x, g.z, g.yaw, 0, s.h / 2, 0, s.hx, s.h / 2, s.hz);
    }),
    ...PARKED_CARS.map((c) => turnedBox(c.x, c.z, c.yaw, 0, PARKED_CAR.h / 2, 0, PARKED_CAR.hx, PARKED_CAR.h / 2, PARKED_CAR.hz)),
  ];
}
