import type { BlockLayout, Footprint, Land, Road } from './block';

/**
 * The precision gate's throwaway test island (#1645, docs/miami/precision.md): a flat square of land with a road each
 * way, a kerb, a stair up to a landing and one destructible kit building, set down far from the world origin to see
 * how the game plays where 32-bit positions step 1 to 2 mm. Never in a shipped layout: the measurement scripts
 * (packages/server/perf/precision.ts, e2e/perf/precision-*.ts) build it themselves, and a local server and client opt in
 * with PRECISION_ISLAND on the server and VITE_PRECISION_ISLAND for the client (the same list of world z, metres).
 * Everything is placed from the island's centre, so the island is the same wherever it stands.
 */

/** The world z (m) the gate measures at, past the 16 km step (`docs/miami/NORTH.md` part C): 1 mm, then 2 mm a step. */
export const PRECISION_DISTANCES: readonly number[] = [-15000, -20000, -27500, -31000];

/**
 * Where the in-game islands stand east-west: clear of the city and of real Miami (both well east of it this far
 * north, where nothing is built), at a distance from x 0 the mainland already plays at (Isla Larga's town is 4.7 km
 * east), so only z is far.
 */
export const PRECISION_X = -1500;

/** Half the island's side (m): room for a car to cross at 80 m/s for a dozen seconds. */
export const PRECISION_HALF = 650;

/** A solid box (centre and half sizes, m), as Physics.addStatic takes it. */
export interface PrecisionBox {
  x: number;
  y: number;
  z: number;
  hx: number;
  hy: number;
  hz: number;
}

/** The stair: steps of this rise and tread (m), this many, then a landing level with the last. */
export const PRECISION_STAIR_RISE = 0.18;
export const PRECISION_STAIR_TREAD = 0.3;
export const PRECISION_STAIR_STEPS = 10;
/** The kerb's height (m): a street kerb. */
export const PRECISION_KERB_HEIGHT = 0.15;

export interface PrecisionIsland {
  /** The island's centre. */
  x: number;
  z: number;
  land: Land;
  /** An east-west road through the centre and a north-south one 200 m east of it. */
  roads: Road[];
  building: Footprint;
  /** The kerb and the stair's steps and landing, solid to everyone. */
  statics: PrecisionBox[];
  /** Named spots, world metres. */
  spots: {
    /** Two parked cars, side by side on the open ground north-west of the crossing. */
    park: { x: number; z: number; yaw: number }[];
    /**
     * Where the drives start: on the east-west road's centre line 500 m west of the centre (driving east), and on the
     * north-south road's 500 m south (driving north). At the control (the island at the origin) the bay's invisible
     * walls cross the island 537 m west and 521 m south of the spawn: the runs start inside them.
     */
    roadWest: { x: number; z: number };
    roadSouth: { x: number; z: number };
    /** The foot of the stair (it climbs north, -z) and the landing's middle. */
    stairFoot: { x: number; z: number };
    landing: { x: number; z: number; y: number };
    /** On the pavement just south of the kerb, facing it (north). */
    kerbFoot: { x: number; z: number };
    /** Open ground for the slow walk, clear for 40 m every way. */
    open: { x: number; z: number };
    /** The building's south wall at its middle, and where to stand 0.3 m from it (and 1.6 m further back for the camera). */
    wall: { x: number; z: number };
    /** Open water south of the island, for the boat: its west end (heading east). */
    sea: { x: number; z: number };
  };
}

/** The test island centred on (x, z). Pure: the same numbers on the server and every client. */
export function precisionIsland(x: number, z: number): PrecisionIsland {
  const name = `precision-test ${Math.round(x)},${Math.round(z)}`;
  const land: Land = { name, kind: 'land', far: true, west: x - PRECISION_HALF, east: x + PRECISION_HALF, north: z - PRECISION_HALF, south: z + PRECISION_HALF };
  const reach = PRECISION_HALF - 30;
  const roads: Road[] = [
    { axis: 'ew', at: z, width: 12, from: x - reach, to: x + reach, frontsAlong: true },
    { axis: 'ns', at: x + 200, width: 12, from: z - reach, to: z + reach, frontsAlong: true },
  ];
  // A shop north of the east-west road, its south face 16 m off the road's centre line.
  const building: Footprint = { id: `precision-test-${Math.round(x)}-${Math.round(z)}`, x: x - 40, z: z - 22, w: 16, d: 12, h: 8, kind: 'storefront', destructible: true, front: 's' };
  const statics: PrecisionBox[] = [];
  // The kerb: 60 m along the east-west road's north edge, 30 cm wide.
  const kerbZ = z - 6 - 0.15;
  statics.push({ x: x - 120, y: PRECISION_KERB_HEIGHT / 2, z: kerbZ, hx: 30, hy: PRECISION_KERB_HEIGHT / 2, hz: 0.15 });
  // The stair: climbing north from its foot, 2.4 m wide, then a 3 m landing.
  const stairX = x + 60;
  const foot = z - 30;
  for (let i = 0; i < PRECISION_STAIR_STEPS; i++) {
    const top = (i + 1) * PRECISION_STAIR_RISE;
    statics.push({ x: stairX, y: top / 2, z: foot - (i + 0.5) * PRECISION_STAIR_TREAD, hx: 1.2, hy: top / 2, hz: PRECISION_STAIR_TREAD / 2 });
  }
  const landingTop = PRECISION_STAIR_STEPS * PRECISION_STAIR_RISE;
  const landingZ = foot - PRECISION_STAIR_STEPS * PRECISION_STAIR_TREAD - 1.5;
  statics.push({ x: stairX, y: landingTop / 2, z: landingZ, hx: 1.2, hy: landingTop / 2, hz: 1.5 });
  return {
    x,
    z,
    land,
    roads,
    building,
    statics,
    spots: {
      park: [
        { x: x - 200, z: z - 60, yaw: 0 },
        { x: x - 190, z: z - 60, yaw: 0 },
      ],
      roadWest: { x: x - 500, z },
      roadSouth: { x: x + 200, z: z + 500 },
      stairFoot: { x: stairX, z: foot + 1 },
      landing: { x: stairX, z: landingZ, y: landingTop },
      kerbFoot: { x: x - 120, z: kerbZ + 1.2 },
      open: { x: x + 100, z: z - 150 },
      wall: { x: building.x, z: building.z + building.d / 2 },
      sea: { x: x - 300, z: z + PRECISION_HALF + 80 },
    },
  };
}

/** The test islands at each of `at` (world x, z), with `layout`'s own lands, roads and buildings first (no id moves). */
export function withPrecisionIslands(layout: BlockLayout, at: readonly { x: number; z: number }[]): BlockLayout {
  if (at.length === 0) return layout;
  const islands = at.map((p) => precisionIsland(p.x, p.z));
  const west = Math.min(layout.bounds.west, ...islands.map((i) => i.land.west));
  const east = Math.max(layout.bounds.east, ...islands.map((i) => i.land.east));
  const north = Math.min(layout.bounds.north, ...islands.map((i) => i.land.north));
  const south = Math.max(layout.bounds.south, ...islands.map((i) => i.land.south));
  return {
    ...layout,
    bounds: { west, east, north, south },
    lands: [...layout.lands, ...islands.map((i) => i.land)],
    roads: [...layout.roads, ...islands.flatMap((i) => i.roads)],
    buildings: [...layout.buildings, ...islands.map((i) => i.building)],
  };
}

/** A layout of nothing but one test island at (x, z), for the measurement scripts: nothing else to collide with. */
export function precisionIslandLayout(x: number, z: number): BlockLayout {
  const island = precisionIsland(x, z);
  return {
    bounds: { west: island.land.west, east: island.land.east, north: island.land.north, south: island.land.south },
    lands: [island.land],
    roads: island.roads,
    sidewalk: 3,
    buildings: [island.building],
    spawn: { ...island.spots.open, yaw: 0 },
    vehicles: [],
    lamps: [],
  };
}

/** The test islands' kerbs and stairs, into a physics world (its `addStatic`). Both sides call it, so prediction matches. */
export function addPrecisionStatics(physics: { addStatic(b: PrecisionBox): void }, at: readonly { x: number; z: number }[]): void {
  for (const p of at) for (const b of precisionIsland(p.x, p.z).statics) physics.addStatic(b);
}

/** True for a test island's land: what a shipped layout must never hold. */
export const isPrecisionLand = (land: Pick<Land, 'name'>): boolean => land.name.startsWith('precision-test');

/**
 * The opt-in switch's value (PRECISION_ISLAND on the server, VITE_PRECISION_ISLAND on the client): world z values,
 * comma-separated, or `all` for PRECISION_DISTANCES; each island stands at PRECISION_X. Unset or empty: none.
 */
export function parsePrecisionIslands(value: string | undefined): { x: number; z: number }[] {
  const text = value?.trim();
  if (!text) return [];
  const zs = text === 'all' ? PRECISION_DISTANCES : text.split(',').map((s) => Number(s.trim()));
  if (zs.some((z) => !Number.isFinite(z))) throw new Error(`PRECISION_ISLAND must be world z values or "all", got "${text}"`);
  return zs.map((z) => ({ x: PRECISION_X, z }));
}
