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
 * The shack: centred at (x, z), half sizes, its floor's height, its walls' height over the floor, the door's half
 * width in the east wall, the porch's depth along the east face and the steps from it down to the dock.
 */
export const CAMP_SHACK = { x: 1326, z: -1744, hx: 3, hz: 2.4, floor: 1.55, wall: 2.3, door: 0.5, porch: 1.8, steps: 5 } as const;
/** The dock: from the steps' foot east into the slough, its top a metre over the water (the shore under its head is about that high). */
export const CAMP_DOCK = { east: 1358, z: CAMP_SHACK.z, half: 1.1, top: SURFACE + 1.0 } as const;
const STEP_TREAD = 0.3;
/** Where the porch's steps end and the dock begins. */
const PORCH_EAST = CAMP_SHACK.x + CAMP_SHACK.hx + CAMP_SHACK.porch;
const DOCK_WEST = PORCH_EAST + CAMP_SHACK.steps * STEP_TREAD;

/** The plane's wreck: where its fuselage meets the water, its heading (forward is (-sin, -cos)) and nose-down pitch. */
export const CAMP_WRECK = { x: GLADE_WRECK_HOLE[0] - 1, z: GLADE_WRECK_HOLE[1] + 1, yaw: 2.3, pitch: -0.55, roll: 0.22 } as const;

/** The stash: the footlocker against the shack's back (west) wall, what it pays, and how long it takes to fill again. */
export const CAMP_STASH = { x: CAMP_SHACK.x - CAMP_SHACK.hx + 0.45, y: CAMP_SHACK.floor, z: CAMP_SHACK.z + 0.6, reach: 1.6, cash: 2500, refillSeconds: 20 * 60 } as const;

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

/** The camp's stands: the shack's floor, its porch, the steps down and the dock. */
export function campStands(): Stand[] {
  const s = CAMP_SHACK;
  const out: Stand[] = [];
  out.push({ west: s.x - s.hx, east: PORCH_EAST, north: s.z - s.hz, south: s.z + s.hz, top: s.floor });
  const rise = (s.floor - CAMP_DOCK.top) / (s.steps + 1);
  for (let k = 1; k <= s.steps; k++) out.push({ west: PORCH_EAST + (k - 1) * STEP_TREAD, east: PORCH_EAST + k * STEP_TREAD, north: s.z - 0.8, south: s.z + 0.8, top: s.floor - k * rise });
  out.push({ west: DOCK_WEST, east: CAMP_DOCK.east, north: CAMP_DOCK.z - CAMP_DOCK.half, south: CAMP_DOCK.z + CAMP_DOCK.half, top: CAMP_DOCK.top });
  return out;
}

const STANDS: readonly Stand[] = campStands();
const REACH = { west: CAMP_SHACK.x - CAMP_SHACK.hx, east: CAMP_DOCK.east, north: CAMP_SHACK.z - CAMP_SHACK.hz, south: CAMP_SHACK.z + CAMP_SHACK.hz } as const;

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
 * The camp's solids: the stands as slabs down into the ground, the shack's walls (a door in the east one), its roof,
 * the porch rail either side of the steps, and the wreck's tail standing out of the water.
 */
export function campStatics(): WorksBox[] {
  const s = CAMP_SHACK;
  const out: WorksBox[] = [];
  for (const st of STANDS) {
    const bottom = SURFACE - 1.8;
    out.push({ x: (st.west + st.east) / 2, y: (st.top + bottom) / 2, z: (st.north + st.south) / 2, hx: (st.east - st.west) / 2, hy: (st.top - bottom) / 2, hz: (st.south - st.north) / 2, yaw: 0, ground: true });
  }
  const t = 0.06;
  const wy = s.floor + s.wall / 2;
  const hy = s.wall / 2;
  // West, north and south walls, then the east wall either side of the door.
  out.push({ x: s.x - s.hx + t, y: wy, z: s.z, hx: t, hy, hz: s.hz, yaw: 0 });
  out.push({ x: s.x, y: wy, z: s.z - s.hz + t, hx: s.hx, hy, hz: t, yaw: 0 });
  out.push({ x: s.x, y: wy, z: s.z + s.hz - t, hx: s.hx, hy, hz: t, yaw: 0 });
  const side = (s.hz - s.door) / 2;
  for (const sign of [-1, 1]) out.push({ x: s.x + s.hx - t, y: wy, z: s.z + sign * (s.door + side), hx: t, hy, hz: side, yaw: 0 });
  // Over the door, and the roof (a slab: the sag is the model's).
  out.push({ x: s.x + s.hx - t, y: s.floor + s.wall - 0.25, z: s.z, hx: t, hy: 0.25, hz: s.door, yaw: 0 });
  out.push({ x: s.x + s.porch / 2, y: s.floor + s.wall + 0.08, z: s.z, hx: s.hx + s.porch / 2 + 0.2, hy: 0.08, hz: s.hz + 0.3, yaw: 0 });
  // The porch rails, north and south of the steps.
  for (const sign of [-1, 1]) out.push({ x: PORCH_EAST - 0.04, y: s.floor + 0.5, z: s.z + sign * (0.8 + (s.hz - 0.8) / 2), hx: 0.04, hy: 0.5, hz: (s.hz - 0.8) / 2, yaw: 0 });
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
