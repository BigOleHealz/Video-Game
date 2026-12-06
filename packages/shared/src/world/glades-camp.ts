import { GLADE_WRECK_HOLE } from './glades-data';
import type { WorksBox } from './glades-station';

/**
 * The smuggler's camp on Gumbo Limbo Hammock (docs/PLAN.md, Sawgrass Island phase 6): a sagging stilt shack on the
 * hammock's east shore, its porch and steps down to a plank dock out into the cross slough, and the old drug plane
 * nose-down in the gator hole just south of it (GLADE_WRECK_HOLE). The shack's footlocker is the stash; the buyer
 * waits in an airboat at the dock's end for the swamp drops (smuggling.ts).
 *
 * Like the ranger station, it's solid timber the physics builds from boxes here, and walkers stand on its floor,
 * porch, steps and dock through `campStand` (slopeAt hands the controller the top).
 */

/** The water's surface (water.ts WATER_LEVEL, repeated so this module needs nothing from water.ts). */
const SURFACE = -0.9;
/** How high a walker steps up without a jump. */
const STEP_UP = 0.4;

/**
 * The shack is a sourced model (iGauravRajput's "Rustic Stilt House", CC BY), laid out here in its own units: its main
 * room and front room's walls, as measured off the model at waist height, so the colliders follow what's drawn. Model
 * +z (its front door) turns to face east, onto the dock; `scale` takes its units to metres; `floor` is its floor's
 * world height (model y FLOOR_Y). Model (mx, my, mz) is world (x + scale * mz, floor + scale * (my - FLOOR_Y), z - scale * mx).
 */
export const CAMP_SHACK = { x: 1325, z: -1742.3, scale: 10.5, floor: 1.8, room: 2.55 } as const;
/** The model's floor height and its stilts' feet, in its units. */
export const SHACK_FLOOR_Y = -0.175;
export const SHACK_FEET_Y = -0.297;
/** Its walls in model units, [x1, z1, x2, z2], full height (`rail` ones are a metre high: open sides with a drop). */
const SHACK_WALLS: readonly (readonly [number, number, number, number, boolean?])[] = [
  [-0.275, -0.265, 0.247, -0.265],
  [0.247, -0.265, 0.35, -0.265, true],
  [-0.275, -0.265, -0.275, 0.025],
  [-0.275, 0.025, -0.095, 0.025],
  [-0.095, 0.025, -0.095, 0.107],
  [-0.095, 0.107, -0.095, 0.275, true],
  [-0.095, 0.275, 0.125, 0.275],
  [0.203, 0.275, 0.25, 0.275],
  [0.25, 0.025, 0.25, 0.275],
  [0.25, 0.025, 0.35, 0.025],
  [0.35, -0.265, 0.35, -0.227],
  [0.35, -0.227, 0.35, -0.172, true],
  [0.35, -0.172, 0.35, 0.025],
];
/** Its floor in model units, [x1, z1, x2, z2]: the main room, the front room, and the landing outside the front door. */
const SHACK_FLOORS: readonly (readonly [number, number, number, number])[] = [
  [-0.275, -0.265, 0.35, 0.025],
  [-0.095, 0.025, 0.25, 0.275],
  [0.125, 0.275, 0.203, 0.336],
];
/** The front steps: from the landing's edge (model z 0.336) down to the ground at model z 0.459, as wide as the door. */
const SHACK_STEPS = { x1: 0.125, x2: 0.203, z1: 0.336, z2: 0.459, count: 6 } as const;

/** Model units to world (x, z). */
export function shackToWorld(mx: number, mz: number): { x: number; z: number } {
  return { x: CAMP_SHACK.x + CAMP_SHACK.scale * mz, z: CAMP_SHACK.z - CAMP_SHACK.scale * mx };
}

/** A model rect [x1, z1, x2, z2] as a world box's west/east/north/south. */
function worldRect([x1, z1, x2, z2]: readonly number[]): { west: number; east: number; north: number; south: number } {
  const a = shackToWorld(x1!, z1!);
  const b = shackToWorld(x2!, z2!);
  return { west: Math.min(a.x, b.x), east: Math.max(a.x, b.x), north: Math.min(a.z, b.z), south: Math.max(a.z, b.z) };
}

/** The ground under the steps' foot, the dock's top and where it starts and ends. */
const STEPS_FOOT = 0.25;
/** The dock: from the shore below the steps east into the slough, its top as high as the marina's piers (client dock-plan DECK_TOP), as high as the shore at its head. */
export const CAMP_DOCK = { west: 1334.5, east: 1358, z: shackToWorld(0.164, 0).z, half: 1.1, top: SURFACE + 0.91 } as const;

/** The plane's wreck: where its fuselage meets the water, its heading (forward is (-sin, -cos)) and nose-down pitch. */
export const CAMP_WRECK = { x: GLADE_WRECK_HOLE[0] - 1, z: GLADE_WRECK_HOLE[1] + 1, yaw: 2.3, pitch: -0.55, roll: 0.22 } as const;

/** The stash: the footlocker against the shack's back (west) wall, what it pays, and how long it takes to fill again. */
export const CAMP_STASH = { ...shackToWorld(-0.235, -0.215), y: CAMP_SHACK.floor, reach: 1.6, cash: 2500, refillSeconds: 20 * 60 } as const;

/** The camp's middle, for the map, the plants (they keep out) and how near the client builds it. */
export const CAMP_CENTRE = { x: 1336, z: -1752 } as const;

/** The buyer's airboat for the swamp drops: alongside the dock's north face near its end, bow out, facing the dock. */
export const CAMP_BUYER = { name: "the smuggler's camp", x: CAMP_DOCK.east - 3.5, z: CAMP_DOCK.z - CAMP_DOCK.half - 0.5 - 1.1, yaw: -Math.PI / 2, shoreYaw: Math.PI } as const;

/** A stand: an axis-aligned box whose top is walked on. */
interface Stand {
  west: number;
  east: number;
  north: number;
  south: number;
  top: number;
}

/** The camp's stands: the shack's floors and landing, its front steps down to the shore, and the dock. */
export function campStands(): Stand[] {
  const s = CAMP_SHACK;
  const out: Stand[] = SHACK_FLOORS.map((r) => ({ ...worldRect(r), top: s.floor }));
  const st = SHACK_STEPS;
  const rise = (s.floor - STEPS_FOOT) / (st.count + 1);
  const tread = (st.z2 - st.z1) / st.count;
  for (let k = 1; k <= st.count; k++) out.push({ ...worldRect([st.x1, st.z1 + (k - 1) * tread, st.x2, st.z1 + k * tread]), top: s.floor - k * rise });
  out.push({ west: CAMP_DOCK.west, east: CAMP_DOCK.east, north: CAMP_DOCK.z - CAMP_DOCK.half, south: CAMP_DOCK.z + CAMP_DOCK.half, top: CAMP_DOCK.top });
  return out;
}

const STANDS: readonly Stand[] = campStands();
const SHACK_BOX = worldRect([-0.3, -0.3, 0.4, SHACK_STEPS.z2]);
const REACH = { west: SHACK_BOX.west, east: CAMP_DOCK.east, north: SHACK_BOX.north, south: SHACK_BOX.south } as const;

/** The top of the camp's floor, porch, steps or dock under (x, z) within a step of `ref` (the feet now), or undefined off them. */
export function campStand(x: number, z: number, ref: number | undefined): number | undefined {
  if (x < REACH.west || x > REACH.east || z < REACH.north || z > REACH.south) return undefined;
  let best: number | undefined;
  for (const st of STANDS) {
    if (x < st.west || x > st.east || z < st.north || z > st.south) continue;
    if (ref !== undefined && st.top > ref + STEP_UP) continue;
    if (best === undefined || st.top > best) best = st.top;
  }
  return best;
}

/**
 * The camp's solids: the stands as slabs down into the ground (the shack's floor stands on its stilts, but nobody
 * crawls under it), the shack's walls and rails as measured off the model, its ceiling, and the wreck's tail standing
 * out of the water.
 */
export function campStatics(): WorksBox[] {
  const s = CAMP_SHACK;
  const out: WorksBox[] = [];
  for (const st of STANDS) {
    const bottom = SURFACE - 1.8;
    out.push({ x: (st.west + st.east) / 2, y: (st.top + bottom) / 2, z: (st.north + st.south) / 2, hx: (st.east - st.west) / 2, hy: (st.top - bottom) / 2, hz: (st.south - st.north) / 2, yaw: 0, ground: true });
  }
  const t = 0.07;
  for (const [x1, z1, x2, z2, rail] of SHACK_WALLS) {
    const r = worldRect([x1, z1, x2, z2]);
    const h = rail ? 1 : s.room;
    out.push({ x: (r.west + r.east) / 2, y: s.floor + h / 2, z: (r.north + r.south) / 2, hx: Math.max(t, (r.east - r.west) / 2), hy: h / 2, hz: Math.max(t, (r.south - r.north) / 2), yaw: 0 });
  }
  // The ceiling over the rooms (the roof's pitch is the model's).
  const roof = worldRect([-0.275, -0.265, 0.35, 0.275]);
  out.push({ x: (roof.west + roof.east) / 2, y: s.floor + s.room + 0.08, z: (roof.north + roof.south) / 2, hx: (roof.east - roof.west) / 2, hy: 0.08, hz: (roof.south - roof.north) / 2, yaw: 0 });
  // The plane's tail half, out of the water: a box along its heading (the tilt is the model's).
  const w = CAMP_WRECK;
  out.push({ x: w.x + Math.sin(w.yaw) * 2.6, y: SURFACE + 1.2, z: w.z + Math.cos(w.yaw) * 2.6, hx: 0.75, hy: 1.6, hz: 3, yaw: w.yaw });
  return out;
}

/** Whether (x, z) is within `margin` of the camp's footprint (shack, porch, steps, dock, the buyer's berth, the wreck): plants keep out. */
export function nearCamp(x: number, z: number, margin: number): boolean {
  if (x > REACH.west - margin && x < REACH.east + margin && z > REACH.north - margin && z < REACH.south + margin) return true;
  if (Math.hypot(x - CAMP_BUYER.x, z - CAMP_BUYER.z) < 4 + margin) return true;
  return Math.hypot(x - CAMP_WRECK.x, z - CAMP_WRECK.z) < 7 + margin;
}

/** Whether a player at (x, y, z) can reach into the footlocker. */
export function atCampStash(x: number, y: number, z: number): boolean {
  return Math.hypot(x - CAMP_STASH.x, z - CAMP_STASH.z) <= CAMP_STASH.reach && Math.abs(y - CAMP_STASH.y) < 1.2;
}
