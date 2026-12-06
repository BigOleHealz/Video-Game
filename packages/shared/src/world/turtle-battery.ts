import { BATTERY_FIELD, BATTERY_HEIGHTS, BATTERY_WALLS } from './turtle-battery-data';

/**
 * Turtle Rocks' coastal battery (docs/PLAN.md, "Turtle Rocks battery", issue #809): an old Endicott-era concrete battery
 * on the big lobe's east side, two gun pits either side of its magazines under an earth cover, its parapet to the
 * cruise channel (east). The model is a scan of a real one (tools/assets make-coastal-battery.ts); what it's stood on
 * and walked into is measured off that model (turtle-battery-data.ts) and placed here.
 *
 * The key's ground is levelled to a pad under it (`batteryCarve`, TURTLE_ROCKS `carve`), walkers stand on its own
 * surfaces through slopeAt (`batteryStand`: the berm, the gun platforms, the stairs, the magazines' roof, the glacis round it), and its walls
 * are box colliders (`batteryWalls`). Pure data and functions: the same in every room and client.
 *
 * Kept free of cays.ts (which takes the carve from here) so the two don't import each other.
 */

/** Where the battery stands: its footprint's centre, its turn (the model's parapet, -z, to the east), and the pad's height. */
export const TURTLE_BATTERY = { x: 2171, z: -264, yaw: -Math.PI / 2, pad: 1.75 } as const;
/** The model's lowest point sits this far under the pad, so its scanned skirts meet the levelled ground. */
const SINK = 0.45;
/** The model's base (y 0 in its frame) in the world. */
export const BATTERY_BASE_Y = TURTLE_BATTERY.pad - SINK;
/** The footprint's half extents in the battery's frame (m: along its length, front to back), from the model. */
export const BATTERY_HALF = { x: 26.9, z: 8.35 } as const;
/** How far round the footprint the ground blends from the pad back to the key's own. */
const PAD_BLEND = 6;

const C = Math.cos(TURTLE_BATTERY.yaw);
const S = Math.sin(TURTLE_BATTERY.yaw);

/** A point in the battery's frame carried to the world (x, z). */
export function batteryToWorld(mx: number, mz: number): { x: number; z: number } {
  return { x: TURTLE_BATTERY.x + mx * C + mz * S, z: TURTLE_BATTERY.z - mx * S + mz * C };
}

/** A world point in the battery's frame. */
export function batteryLocal(x: number, z: number): { x: number; z: number } {
  const [dx, dz] = [x - TURTLE_BATTERY.x, z - TURTLE_BATTERY.z];
  return { x: dx * C - dz * S, z: dx * S + dz * C };
}

/** How far (m) a world point lies outside the battery's footprint (0 or less inside it). */
export function batteryOutside(x: number, z: number): number {
  const l = batteryLocal(x, z);
  const ox = Math.abs(l.x) - BATTERY_HALF.x;
  const oz = Math.abs(l.z) - BATTERY_HALF.z;
  return ox > 0 || oz > 0 ? Math.hypot(Math.max(0, ox), Math.max(0, oz)) : Math.max(ox, oz);
}

/** Levels the key's ground to the pad under the battery and blends it back round it (TURTLE_ROCKS `carve`). */
export function batteryCarve(x: number, z: number, ground: number): number {
  const d = batteryOutside(x, z);
  if (d >= PAD_BLEND) return ground;
  if (d <= 0) return TURTLE_BATTERY.pad;
  const t = d / PAD_BLEND;
  const s = t * t * (3 - 2 * t);
  return TURTLE_BATTERY.pad + (ground - TURTLE_BATTERY.pad) * s;
}

/** The model's surface height (its frame) of cell (i, j), or undefined where it has none. */
function cell(i: number, j: number): number | undefined {
  const f = BATTERY_FIELD;
  if (i < 0 || j < 0 || i >= f.cols || j >= f.rows) return undefined;
  const v = BATTERY_HEIGHTS[j * f.cols + i]!;
  return v === f.none ? undefined : v / 100;
}

/**
 * The height a walker stands at on the battery at world (x, z), or undefined off it: its top surface, between its cells'
 * centres, or the nearest cell's where a neighbour has none.
 */
export function batteryStand(x: number, z: number): number | undefined {
  const l = batteryLocal(x, z);
  const f = BATTERY_FIELD;
  // (The field reaches past the footprint: the glacis round the earth cover is in it.)
  if (l.x < f.x0 - 0.5 || l.z < f.z0 - 0.5 || l.x > f.x0 + f.cols * f.cell + 0.5 || l.z > f.z0 + f.rows * f.cell + 0.5) return undefined;
  const u = (l.x - f.x0) / f.cell - 0.5;
  const v = (l.z - f.z0) / f.cell - 0.5;
  const [i, j] = [Math.floor(u), Math.floor(v)];
  const [a, b] = [u - i, v - j];
  const h00 = cell(i, j);
  const h10 = cell(i + 1, j);
  const h01 = cell(i, j + 1);
  const h11 = cell(i + 1, j + 1);
  if (h00 !== undefined && h10 !== undefined && h01 !== undefined && h11 !== undefined) {
    // Across a wall's edge the walk is stopped by its box: only a stair's or a slope's step is blended.
    return BATTERY_BASE_Y + (h00 * (1 - a) + h10 * a) * (1 - b) + (h01 * (1 - a) + h11 * a) * b;
  }
  const near = cell(Math.round(u), Math.round(v));
  return near === undefined ? undefined : BATTERY_BASE_Y + near;
}

/** An upright box collider in the world: centre, half extents and its turn about +Y. */
export interface BatteryBox {
  x: number;
  y: number;
  z: number;
  hx: number;
  hy: number;
  hz: number;
  yaw: number;
}

/** The battery's walls (parapets, the magazines' front, the stairs' sides) in the world. */
export function batteryWalls(): BatteryBox[] {
  return BATTERY_WALLS.map(([x, y, z, hx, hy, hz]) => {
    const w = batteryToWorld(x, z);
    return { x: w.x, y: BATTERY_BASE_Y + y, z: w.z, hx, hy, hz, yaw: TURTLE_BATTERY.yaw };
  });
}

/** The two gun pits: each pedestal's centre in the battery's frame and the platform's height there (model y). */
export const BATTERY_PITS: readonly { x: number; z: number; floor: number }[] = [
  { x: -4.25, z: -1.75, floor: 3.15 },
  { x: 14.25, z: -1.75, floor: 3.15 },
];

/** Each gun's turntable centre in the world, standing on its platform, and the way its parapet faces (world yaw). */
export function batteryGuns(): { x: number; y: number; z: number; yaw: number }[] {
  return BATTERY_PITS.map((p) => ({ ...batteryToWorld(p.x, p.z), y: BATTERY_BASE_Y + p.floor, yaw: TURTLE_BATTERY.yaw }));
}
