import type { StaticBox } from '../casino/geometry';
import { AIRPORT_APRON_Z, AIRPORT_ISLAND, AIRPORT_ORIGIN } from './isla-larga';

/**
 * The airport's airline hangars: four maintenance sheds in a row on the apron's west half, north of the apron road,
 * each an airline's own with its name and mark over the door. Plan (metres, x east, z south): a hangar is 64 wide and
 * 36 deep, its back to the island's north shore and its door (44 wide, 13.5 high, always open) looking south over the
 * apron road to the runway. Sized for a narrow-body airliner (AIRLINER_ENVELOPE, a 737-700's): it parks inside nose
 * to the door with room all round, and taxis straight out under the door's head. A walker, a car or a taxiing
 * aircraft that fits the door goes straight in.
 *
 * Everything solid is a collider (airlineHangarStatics), so the server, prediction and bullets agree on it; the client draws
 * the same parts (client airport-hangars-view.ts). The airlines are the airport's own invented carriers; their marks
 * are drawn in code on the client.
 */
export const AIRLINE_HANGAR = {
  width: 64,
  north: AIRPORT_ISLAND.north + 4,
  south: AIRPORT_ISLAND.north + 40,
  /** Wall thickness, the eaves' height and the ridge's (the gable above the eaves is drawn, and under the roof slab's collider). */
  wall: 0.5,
  eave: 15,
  ridge: 19,
  /** The door in the south wall: its width (centred) and its head. */
  door: 44,
  doorHead: 13.5,
  /** The roof slab's thickness (collision; the drawn roof is a shallow gable over it). */
  roof: 0.5,
} as const;

/**
 * The aircraft a hangar is built to take: a narrow-body twinjet the size of a 737-700 (33.6 m long, 34.3 m across the
 * winglets, 12.5 m to the top of the fin). The hangars' depth, door and head are checked against it.
 */
export const AIRLINER_ENVELOPE = { length: 33.6, span: 34.3, height: 12.5 } as const;

export interface AirlineHangar {
  /** The airline's name as painted over the door. */
  airline: string;
  /** The hangar's centre line (x). */
  x: number;
}

/** West to east along the apron. The terminal's end of the apron (east of the origin + 440) is left clear for it and the tower. */
export const AIRPORT_HANGARS: readonly AirlineHangar[] = [
  { airline: 'Shiett Airlines', x: AIRPORT_ORIGIN.x + 72 },
  { airline: 'Deport Air', x: AIRPORT_ORIGIN.x + 172 },
  { airline: 'Divided Airlines', x: AIRPORT_ORIGIN.x + 272 },
  { airline: 'Unamerican Airlines', x: AIRPORT_ORIGIN.x + 372 },
];

const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): StaticBox => ({ x: (x0 + x1) / 2, y: (y0 + y1) / 2, z: (z0 + z1) / 2, hx: (x1 - x0) / 2, hy: (y1 - y0) / 2, hz: (z1 - z0) / 2 });

/** One hangar's solids, in a fixed order: back wall, west wall, east wall, the two door piers, the lintel, the roof slab. */
export function airlineHangarBoxes(h: AirlineHangar): StaticBox[] {
  const { width, north: n, south: s, wall: t, eave, door, doorHead, roof } = AIRLINE_HANGAR;
  const [w, e] = [h.x - width / 2, h.x + width / 2];
  const [dw, de] = [h.x - door / 2, h.x + door / 2];
  return [
    box(w, e, 0, eave, n, n + t),
    box(w, w + t, 0, eave, n + t, s),
    box(e - t, e, 0, eave, n + t, s),
    box(w + t, dw, 0, eave, s - t, s),
    box(de, e - t, 0, eave, s - t, s),
    box(dw, de, doorHead, eave, s - t, s),
    box(w, e, eave, eave + roof, n, s),
  ];
}

/**
 * The roof's two pitches as steps to walk on (over the flat slab, under the drawn pitches): HANGAR_ROOF_STEPS strips
 * each side from the eaves to the ridge, each as high as the drawn roof at its outer edge, so feet never show over it
 * and every step is one the character takes in its stride.
 */
export const HANGAR_ROOF_STEPS = 16;
/** How far the drawn pitches oversail the walls, and their thickness (client airport-hangars-view.ts). */
export const HANGAR_EAVES_OUT = 0.8;
const PITCH = 0.25;

/** The drawn roof's top `d` m in from a side wall's outer face. */
export function hangarRoofTop(d: number): number {
  const { width, eave, ridge, roof } = AIRLINE_HANGAR;
  const rise = ridge - eave - roof;
  const half = width / 2 + HANGAR_EAVES_OUT;
  const slope = Math.atan2(rise, half);
  return eave + roof + 0.1 + PITCH / 2 / Math.cos(slope) + (d + HANGAR_EAVES_OUT) * Math.tan(slope);
}

/** The top of the `k`th roof step in from a side wall (0 the outermost). */
export const hangarRoofStep = (k: number): number => hangarRoofTop((k * AIRLINE_HANGAR.width) / 2 / HANGAR_ROOF_STEPS) - 0.02;

/** One hangar's roof steps: from each side wall in to the ridge, outermost first. */
export function airlineHangarRoofSteps(h: AirlineHangar): StaticBox[] {
  const { width, north: n, south: s, eave, roof } = AIRLINE_HANGAR;
  const strip = width / 2 / HANGAR_ROOF_STEPS;
  const out: StaticBox[] = [];
  for (let k = 0; k < HANGAR_ROOF_STEPS; k++) {
    const top = hangarRoofStep(k);
    const [w0, e0] = [h.x - width / 2 + k * strip, h.x + width / 2 - (k + 1) * strip];
    out.push(box(w0, w0 + strip, eave + roof, top, n, s), box(e0, e0 + strip, eave + roof, top, n, s));
  }
  return out;
}

/** Every hangar's solids. */
export function airlineHangarStatics(): StaticBox[] {
  return AIRPORT_HANGARS.flatMap((h) => [...airlineHangarBoxes(h), ...airlineHangarRoofSteps(h)]);
}

/** The row's bounds on the ground (for the client's draw range and the tests). */
export const AIRLINE_HANGAR_ROW = {
  west: AIRPORT_HANGARS[0]!.x - AIRLINE_HANGAR.width / 2,
  east: AIRPORT_HANGARS[AIRPORT_HANGARS.length - 1]!.x + AIRLINE_HANGAR.width / 2,
  north: AIRLINE_HANGAR.north,
  south: AIRLINE_HANGAR.south,
} as const;

/** The apron's south edge (the apron road's north kerb), which the hangars stand back from. */
export const AIRLINE_HANGAR_APRON_SOUTH = AIRPORT_APRON_Z - 5;
