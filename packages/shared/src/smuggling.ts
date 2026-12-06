import { TICK_HZ } from './constants';
import { HEAT_THRESHOLDS } from './heat';
import type { Rng } from './rng';
import { BACKDROP_BAY, inBay, onLandOrWall, seabedY, WATER_LEVEL } from './water';
import type { Land } from './world/block';
import { CAMP_BUYER, CAMP_CENTRE, nearCamp } from './world/glades-camp';
import { gladeInland, gladesBedY, gladeZoneAt, GladeZone } from './world/glades-bank';

/**
 * The drug-drop smuggling run (docs/PLAN.md). Every SMUGGLE_PERIOD_TICKS in a Free Roam room a plane flies low over a
 * stretch of open water and drops SMUGGLE_PACKAGES packages: floaters stay on the surface, sinkers go to the bottom.
 * Anyone who touches one takes it (the server decides who was first). Carrying holds a player at CARRY_STARS or more,
 * police boats come to the zone a minute after splashdown, and the buyer at one of BUYER_SPOTS pays PACKAGE_PRICE a
 * package, though not while the police are in pursuit. A carrier who dies drops their packages where they fell.
 *
 * Everything here is pure: the server runs it, and the client uses the same timings to fly the plane and drop the
 * packages from the ticks in the Smuggle message.
 */

/** A drop every this many ticks, the first this long after the room opens. */
export const SMUGGLE_PERIOD_TICKS = 8 * 60 * TICK_HZ;
export const SMUGGLE_FIRST_TICKS = 3 * 60 * TICK_HZ;
/** The warning goes out this long before the packages leave the plane. */
export const SMUGGLE_WARNING_TICKS = 30 * TICK_HZ;
/** The plane is in the air this long before the first package leaves it, and as long again after. */
export const PLANE_APPROACH_TICKS = 20 * TICK_HZ;
/** Its height above the water (m) and its speed (m/s). */
export const PLANE_ALTITUDE = 120;
export const PLANE_SPEED = 60;
/** Packages a drop, how many of them sink, and the ticks between one leaving the plane and the next. */
export const SMUGGLE_PACKAGES = 6;
export const SMUGGLE_SINKERS = 3;
export const RELEASE_SPACING_TICKS = 12;
/** A package hangs under its chute this long on the way down. */
export const FALL_TICKS = 10 * TICK_HZ;
/** A sinker goes down this fast (m/s) once it's in the water. */
export const PACKAGE_SINK_RATE = 1.6;
/** A package nobody takes is gone this long after it lands. */
export const PACKAGE_LIFE_TICKS = 4 * 60 * TICK_HZ;
/** The drop zone shown on the map: this radius (m) round its centre. */
export const ZONE_RADIUS = 60;
/** Sinkers land where the bottom is between these depths (m), so a swimmer can reach them. */
export const SINKER_MIN_DEPTH = 8;
export const SINKER_MAX_DEPTH = 25;
/** The zone's centre is at least this far (m) from any land. */
export const ZONE_LAND_CLEARANCE = 60;
/** A swimmer takes a package within this (m, body to package); a boat's driver takes a floater this close to the hull's centre. */
export const PACKAGE_REACH = 2.2;
export const BOAT_PACKAGE_REACH = 3.6;
/** On foot (a package a carrier dropped on land): this close. */
export const FOOT_PACKAGE_REACH = 1.4;
/** The buyer deals with anyone this close (m, flat) and this level (m) to his boat. */
export const BUYER_REACH = 6;
export const BUYER_LEVEL = 4;
export const PACKAGE_PRICE = 1500;
/** Carrying holds a player at this many stars, one more for each package past the first, up to MAX_CARRY_STARS. */
export const CARRY_STARS = 2;
export const MAX_CARRY_STARS = 4;
/** The police boats reach the zone this long after the first package lands, this many of them. */
export const POLICE_DELAY_TICKS = 60 * TICK_HZ;
export const GUARD_BOATS = 2;
/** The buyer's speedboat and the buyer, as the client draws them (with the boats and the pedestrians): ids clear of every other range. */
export const BUYER_BOAT_ID = 0xef80;
export const BUYER_PED_ID = 0xef81;
/** Most packages one message lists (a drop's six, and some a carrier dropped). */
export const MAX_SMUGGLE_PACKAGES = 24;

/** The heat a carrier with `count` packages is held at, at least. */
export const carryHeat = (count: number): number => (count > 0 ? HEAT_THRESHOLDS[Math.min(MAX_CARRY_STARS, CARRY_STARS + count - 1) - 1]! : 0);

export const SmugglePhase = { Idle: 0, Warning: 1, Live: 2 } as const;
export type SmugglePhase = (typeof SmugglePhase)[keyof typeof SmugglePhase];

/** A package as everyone sees it. Before `release` it's still in the plane; it hangs under a chute until `land`. */
export interface SmugglePackage {
  id: number;
  x: number;
  z: number;
  /** Where it comes to rest: the surface for a floater, the bottom for a sinker, the ground for one dropped on land. */
  y: number;
  release: number;
  land: number;
  sinker: boolean;
}

/** The plane's straight pass: where it is at `start`, its heading (yaw, forward is (-sin, -cos)), and when. */
export interface PlanePass {
  x: number;
  z: number;
  yaw: number;
  start: number;
}

/** The buyer waits in a speedboat beside these, one picked for each drop (an airboat at the smuggler's camp, for the swamp drops). */
export interface BuyerSpot {
  name: string;
  /** The smuggler's camp on Sawgrass Island: he waits there, in an airboat, only for the drops over the swamp. */
  swamp?: boolean;
  x: number;
  z: number;
  yaw: number;
  /** The way the buyer faces from his deck: towards the land he lies against. */
  shoreYaw: number;
}

/** Water left between the buyer's hull and the timber or stone it lies against (m), as the moored boats. */
const BUYER_GAP = 0.72;
/** The speedboat's half beam (boat.ts SPEEDBOAT). */
const BUYER_HALF_BEAM = 1.35;

/** The boat's spot off each place, when the layout has it: beside East Quay's jetty head, and below Sunset Overlook's seawall. */
export function buyerSpots(lands: readonly Land[]): BuyerSpot[] {
  const out: BuyerSpot[] = [];
  const head = lands.find((l) => l.name === 'East Quay jetty head');
  // Along the head's north face, port side to it and bow west, by the fish stall: the head's east face is the
  // submarine's berth and its south face the jet skis'. He faces south, onto the deck.
  if (head) out.push({ name: 'East Quay Jetty', x: head.east - 5, z: head.north - BUYER_GAP - BUYER_HALF_BEAM, yaw: Math.PI / 2, shoreYaw: Math.PI });
  const overlook = lands.find((l) => l.name === 'Sunset Overlook');
  if (overlook) out.push({ name: 'Sunset Overlook', x: overlook.west - 1.85, z: (overlook.north + overlook.south) / 2, yaw: 0, shoreYaw: -Math.PI / 2 });
  // Last, so the sea spots keep their indices: the smuggler's camp, where the layout has Sawgrass Island.
  if (lands.some((l) => l.name === GUMBO_LIMBO_NAME)) out.push({ ...CAMP_BUYER, swamp: true });
  return out;
}

/** The hammock the smuggler's camp stands on (glades.ts), by name so this module needs no layout. */
const GUMBO_LIMBO_NAME = 'Gumbo Limbo Hammock';

/** Every this many drops in a room with Sawgrass Island, the plane comes in over the swamp instead of the sea. */
export const GLADE_DROP_EVERY = 3;
/** A swamp drop's zone: its centre this near the camp (m), and at least this far from it, so it isn't on top of the shack. */
const GLADE_ZONE_REACH = 520;
const GLADE_ZONE_CLEAR = 110;
/** A package in water at least this deep (m) in the swamp sinks to the bottom: a gator hole, a slough, the cypress. */
const GLADE_SINK_DEPTH = 0.9;

/**
 * Swamp a package can come down on: well inside the island's coast, on the sawgrass, the cypress or open water (not in
 * the mangroves, up a hammock or on the camp), with water over the bed.
 */
export function gladeDropSpot(lands: readonly Land[], x: number, z: number): boolean {
  if (gladeInland(x, z) < 20) return false;
  const zone = gladeZoneAt(x, z);
  if (zone !== GladeZone.Sawgrass && zone !== GladeZone.Cypress && zone !== GladeZone.Water) return false;
  if (onLandOrWall(lands, x, z, 4) || nearCamp(x, z, 6)) return false;
  return gladesBedY(x, z) < WATER_LEVEL - 0.05;
}

/** A swamp drop zone's centre: within reach of the camp, good swamp all round its middle. Null when none turns up. */
export function pickGladeZone(lands: readonly Land[], rng: Rng): { x: number; z: number } | null {
  for (let tries = 0; tries < 400; tries++) {
    const a = rng.next() * Math.PI * 2;
    const r = GLADE_ZONE_CLEAR + rng.next() * (GLADE_ZONE_REACH - GLADE_ZONE_CLEAR);
    const x = CAMP_CENTRE.x + Math.cos(a) * r;
    const z = CAMP_CENTRE.z + Math.sin(a) * r;
    if (!gladeDropSpot(lands, x, z)) continue;
    let ok = true;
    for (let k = 0; k < 12 && ok; k++) {
      const b = (k / 12) * Math.PI * 2;
      ok = gladeDropSpot(lands, x + Math.cos(b) * ZONE_RADIUS * 0.5, z + Math.sin(b) * ZONE_RADIUS * 0.5);
    }
    if (ok) return { x, z };
  }
  return null;
}

/** Where the plane is `ticks` after its pass starts (x, z; it flies level at PLANE_ALTITUDE). */
export function planeAt(pass: PlanePass, tick: number): { x: number; z: number } {
  const d = ((tick - pass.start) / TICK_HZ) * PLANE_SPEED;
  return { x: pass.x - Math.sin(pass.yaw) * d, z: pass.z - Math.cos(pass.yaw) * d };
}

/** The pass's last tick: as long past the drop as before it. */
export const passEnd = (pass: PlanePass): number => pass.start + 2 * PLANE_APPROACH_TICKS + SMUGGLE_PACKAGES * RELEASE_SPACING_TICKS;

/** Whether a package has landed by `tick` (before then it's in the plane or on its chute, and can't be taken). */
export const landed = (p: SmugglePackage, tick: number): boolean => tick >= p.land;

/**
 * A package's height at `tick`: falling from the plane at PLANE_ALTITUDE between release and land (straight down, the
 * chute's drift is left out), then on the surface, or sinking at PACKAGE_SINK_RATE to the bottom for a sinker. One a carrier
 * dropped (release === land) is where they left it from the start.
 */
export function packageY(p: SmugglePackage, tick: number): number {
  if (tick < p.land) {
    const f = Math.max(0, (tick - p.release) / Math.max(1, p.land - p.release));
    return WATER_LEVEL + PLANE_ALTITUDE * (1 - f);
  }
  if (!p.sinker || p.release === p.land) return p.y;
  return Math.max(p.y, WATER_LEVEL - ((tick - p.land) / TICK_HZ) * PACKAGE_SINK_RATE);
}

/** Depth of the bottom (m below the surface) at (x, z). */
const depthAt = (lands: readonly Land[], x: number, z: number): number => WATER_LEVEL - seabedY(lands, x, z);

/** Open water a sinker can land on: inside the bay, clear of land, the bottom at a depth a swimmer reaches. */
export function goodDropSpot(lands: readonly Land[], x: number, z: number): boolean {
  if (!inBay(x, z, 20) || onLandOrWall(lands, x, z, 20)) return false;
  const d = depthAt(lands, x, z);
  return d >= SINKER_MIN_DEPTH && d <= SINKER_MAX_DEPTH;
}

/** A drop zone's centre: open water at least ZONE_LAND_CLEARANCE from land, a good spot all round its middle. Null when none turns up. */
export function pickDropZone(lands: readonly Land[], rng: Rng): { x: number; z: number } | null {
  if (!lands.length) return null;
  const { west, east, north, south } = BACKDROP_BAY;
  for (let tries = 0; tries < 400; tries++) {
    const x = west + rng.next() * (east - west);
    const z = north + rng.next() * (south - north);
    if (onLandOrWall(lands, x, z, ZONE_LAND_CLEARANCE) || !goodDropSpot(lands, x, z)) continue;
    // The whole zone is good water, so wherever the plane's track crosses it the packages land somewhere reachable.
    let ok = true;
    for (let k = 0; k < 24 && ok; k++) {
      const a = (k / 12) * Math.PI * 2;
      const r = k < 12 ? ZONE_RADIUS + 15 : ZONE_RADIUS * 0.5;
      ok = goodDropSpot(lands, x + Math.cos(a) * r, z + Math.sin(a) * r);
    }
    if (ok) return { x, z };
  }
  return null;
}

/**
 * A drop over the zone at (cx, cz): the plane's pass (from a random heading, through the zone's centre, the first
 * package leaving it at `dropTick`) and the packages it lets go, spread along its track inside the zone, floaters and
 * sinkers alternating. A package whose spot turns out bad (a shoal) is moved back to the centre's line.
 */
export function planDrop(lands: readonly Land[], rng: Rng, cx: number, cz: number, dropTick: number, firstId: number, swamp = false): { pass: PlanePass; packages: SmugglePackage[] } {
  const good = swamp ? gladeDropSpot : goodDropSpot;
  const yaw = rng.next() * Math.PI * 2;
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  const span = ((SMUGGLE_PACKAGES - 1) * RELEASE_SPACING_TICKS) / TICK_HZ * PLANE_SPEED;
  // The pass starts PLANE_APPROACH_TICKS of flying before the first release, which is half the spread before the centre.
  const back = (PLANE_APPROACH_TICKS / TICK_HZ) * PLANE_SPEED + span / 2;
  const pass: PlanePass = { x: cx - fx * back, z: cz - fz * back, yaw, start: dropTick - PLANE_APPROACH_TICKS };
  const packages: SmugglePackage[] = [];
  for (let i = 0; i < SMUGGLE_PACKAGES; i++) {
    const release = dropTick + i * RELEASE_SPACING_TICKS;
    const at = planeAt(pass, release);
    // A little drift off the track under the chute (sideways), so they don't land in a perfect line.
    const side = (rng.next() - 0.5) * 30;
    let x = at.x + fz * side;
    let z = at.z - fx * side;
    if (!good(lands, x, z)) {
      x = at.x;
      z = at.z;
    }
    if (!good(lands, x, z)) {
      x = cx;
      z = cz;
    }
    // Over the swamp only where it's deep enough to sink in does a sinker sink; elsewhere it floats on the sawgrass.
    const bed = swamp ? gladesBedY(x, z) : seabedY(lands, x, z);
    const sinker = i % 2 === 1 && packages.filter((p) => p.sinker).length < SMUGGLE_SINKERS && (!swamp || WATER_LEVEL - bed >= GLADE_SINK_DEPTH);
    const y = sinker ? bed + 0.2 : WATER_LEVEL;
    packages.push({ id: firstId + i, x, z, y, release, land: release + FALL_TICKS, sinker });
  }
  return { pass, packages };
}
