import type { StaticBox } from '../casino/geometry';
import type { BlockLayout } from './block';
import { airlineHangarStatics, AIRLINE_HANGAR, AIRPORT_HANGARS } from './airport-hangars';
import { airportTowerStatics } from './airport-tower';
import { airportTerminalStatics } from './airport-terminal';
import { airportCarParkStatics } from './airport-car-park';
import { JET_CENTER, JET_STANDS } from './private-aviation';
import { AIRPORT_ISLAND, AIRPORT_RUNWAY, AIRPORT_SPUR_X } from './isla-larga';

/**
 * The airport island (docs/PLAN.md "Port the brother's airport...", phase 1). The buildings are the brother's, each in
 * its own module, all placed from AIRPORT_ORIGIN: four airline hangars (airport-hangars.ts), the control tower with a
 * stair to its cab (airport-tower.ts), the passenger terminal and its gate stand (airport-terminal.ts), the car park
 * (airport-car-park.ts) and the Bayside Jet Center south of the runway (private-aviation.ts).
 *
 * What stays from our own airport (#1000) is here: the parked aircraft (real CC BY models, the owner's choice) on the
 * jet centre's apron and stands, the ground service equipment round them (real models too), the perimeter fence and
 * the apron's floodlight masts, which stand in the gaps between the hangars. airportStatics() is every airport solid,
 * the brother's and these, as one list for the physics.
 */

/** What stands parked: the airliner on the jet centre's apron west of the stands, two business jets and three light planes on its stands. Nose along local -Z, turned by yaw. */
export type AircraftKind = 'airliner' | 'bizjet' | 'light';
export interface ParkedAircraft {
  kind: AircraftKind;
  x: number;
  z: number;
  yaw: number;
}
/** The airliner's spot: the jet centre's apron west of its first stand, nose north to the runway, tail short of the lounge's plot. */
export const AIRLINER_SPOT = { x: JET_CENTER.west + 23, z: JET_CENTER.north + 13.5 } as const;
export const PARKED_AIRCRAFT: readonly ParkedAircraft[] = [
  { kind: 'airliner', x: AIRLINER_SPOT.x, z: AIRLINER_SPOT.z, yaw: 0 },
  ...JET_STANDS.map((s, i): ParkedAircraft => ({ kind: i < 2 ? 'bizjet' : 'light', x: s.x, z: s.z, yaw: s.yaw })),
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

/** Ground service equipment, parked where it works round the airliner: a tug and baggage carts, airstairs, a power cart, and the refueller by the business jets. */
export type GseKind = 'tug' | 'cart' | 'fuel' | 'stairs' | 'gpu';
export interface ParkedGse {
  kind: GseKind;
  x: number;
  z: number;
  yaw: number;
}
const A = AIRLINER_SPOT;
export const PARKED_GSE: readonly ParkedGse[] = [
  // A baggage train west of the airliner's tail, heading north.
  { kind: 'tug', x: A.x - 17, z: A.z + 2, yaw: 0 },
  { kind: 'cart', x: A.x - 17, z: A.z + 5.5, yaw: 0 },
  { kind: 'cart', x: A.x - 17, z: A.z + 9.2, yaw: 0 },
  { kind: 'cart', x: A.x - 17, z: A.z + 12.9, yaw: 0 },
  // Airstairs at its rear door (port side) and a power cart by the nose.
  { kind: 'stairs', x: A.x - 4.2, z: A.z + 7.5, yaw: -Math.PI / 2 },
  { kind: 'gpu', x: A.x + 3.4, z: A.z - 9.5, yaw: 0 },
  // The refueller behind the business jets' stands.
  { kind: 'fuel', x: (JET_STANDS[0]!.x + JET_STANDS[1]!.x) / 2, z: JET_STANDS[0]!.z + 15, yaw: Math.PI / 2 },
];
/** Each kind's footprint (half sizes) and height, in its own frame (front to -Z). */
export const GSE_SIZE: Record<GseKind, { hx: number; hz: number; h: number }> = {
  tug: { hx: 0.95, hz: 1.65, h: 1.35 },
  cart: { hx: 0.75, hz: 1.5, h: 2.0 },
  fuel: { hx: 1.22, hz: 4.25, h: 2.6 },
  stairs: { hx: 1.1, hz: 3.0, h: 3.2 },
  gpu: { hx: 0.7, hz: 1.1, h: 1.2 },
};

/** Floodlight masts along the apron's back edge in the gaps between the hangars and east of the last, their lamp bars aimed south over it (yaw PI: base-view.ts convention). */
export const AIRPORT_FLOODLIGHTS: readonly { x: number; z: number; yaw: number }[] = AIRPORT_HANGARS.map((h) => ({ x: h.x + AIRLINE_HANGAR.width / 2 + 18, z: AIRPORT_ISLAND.north + 5, yaw: Math.PI }));
export const AIRPORT_FLOODLIGHT_HEIGHT = 22;

/** The windsock, south of the runway east of the jet centre. */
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

/** Every solid of the airport (the physics adds these): the brother's buildings, then the fence, masts, aircraft and equipment. */
export function airportStatics(): StaticBox[] {
  const f = AIRPORT_FENCE;
  return [
    ...airlineHangarStatics(),
    ...airportTowerStatics(),
    ...airportTerminalStatics(),
    ...airportCarParkStatics(),
    ...AIRPORT_FENCE_RUNS.map(([x0, z0, x1, z1]) => box(Math.min(x0, x1) - 0.06, Math.max(x0, x1) + 0.06, 0, f.height, Math.min(z0, z1) - 0.06, Math.max(z0, z1) + 0.06)),
    ...AIRPORT_FLOODLIGHTS.map((m) => box(m.x - 0.25, m.x + 0.25, 0, AIRPORT_FLOODLIGHT_HEIGHT, m.z - 0.25, m.z + 0.25)),
    ...PARKED_AIRCRAFT.flatMap((a) => AIRCRAFT_SOLIDS[a.kind].map(([lx, ly, lz, hx, hy, hz]) => turnedBox(a.x, a.z, a.yaw, lx, ly, lz, hx, hy, hz))),
    ...PARKED_GSE.map((g) => {
      const s = GSE_SIZE[g.kind];
      return turnedBox(g.x, g.z, g.yaw, 0, s.h / 2, 0, s.hx, s.h / 2, s.hz);
    }),
  ];
}
