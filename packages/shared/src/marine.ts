import { deepSeabedY, distanceOut, FLOOR_DEPTH, inBay, LAND_REACH, nearLands, SEAWALL_THICKNESS, seabedY, SHELF_DEPTH, SHELF_REACH, WATER_LEVEL } from './water';
import type { Land } from './world/block';

/**
 * Sea life in the bay: sharks that hunt swimmers, dolphin pods that porpoise and ride bow waves,
 * and manatees grazing slowly along the seawalls. The server steers them (server/marine.ts) and
 * sends nearby animals in the snapshot; the client draws and animates them. From the old game's
 * shark-swim.js, dolphin-swim.js and manatee-swim.js.
 */

export const Species = { Shark: 0, Dolphin: 1, Manatee: 2, ManateeCalf: 3, Hammerhead: 4, Alligator: 5 } as const;
export type Species = (typeof Species)[keyof typeof Species];

/** What an animal is doing, for the client's animation. */
export const MarinePhase = {
  /** Swimming its patrol, a pod's route or a grazing walk. */
  Cruise: 0,
  /** A shark circling a swimmer near the surface, fin out. */
  Stalk: 1,
  /** A shark's charge at a swimmer. */
  Charge: 2,
  /** The bite: jaws shut on the swimmer (a few ticks). */
  Bite: 3,
  /** Swimming off after a bite, to line up another pass. */
  Retreat: 4,
  /** Holding a body it killed: thrashing and dragging it under. `target` is the body. */
  Feed: 5,
  /** A dolphin's leap clear of the water. */
  Leap: 6,
  /** A manatee up at the surface for a breath. */
  Breathe: 7,
  /** Killed: floats up belly first, then is gone until it respawns out of sight. */
  Dead: 8,
  /** A manatee settled on the bottom, nose down in the seagrass, cropping it. */
  Graze: 9,
  /** Blown apart by gunfire or a blast: nothing left to draw. Clients throw the guts and the blood cloud as it starts. */
  Burst: 10,
  /** A shark in a feeding frenzy at blood in the water: circling tight with its fin out and lunging through the middle. */
  Frenzy: 11,
  /** A charging shark struck by a well-timed spear: it jerks away from the swimmer, drops the pass, and later circles back. */
  Flinch: 12,
  /**
   * A frenzied shark with its jaws in a floating body (`target` is the body's animal id): it shakes its head side to
   * side and tears a chunk off, then peels away and comes round for another run.
   */
  Tear: 13,
  /** An alligator hauled out on a bank in the sun, still. */
  Bask: 14,
} as const;
export type MarinePhase = (typeof MarinePhase)[keyof typeof MarinePhase];

export interface MarineSnapshot {
  /** 0..255, stable for the animal's life (the client keys its model on it). */
  id: number;
  species: Species;
  phase: MarinePhase;
  /** Centre of the body. */
  x: number;
  y: number;
  z: number;
  /** Heading: 0 swims towards -Z, like everything else in the world. */
  yaw: number;
  /** Nose up (+) or down, radians. */
  pitch: number;
  /**
   * The player a shark is stalking, charging, biting or holding; the body a tearing shark has its jaws in; and for a
   * floating body, the chunks the sharks have torn off it so far. 0 for none.
   */
  target: number;
}

/**
 * How many chunks the sharks tear off a floating body before nothing is left of it: the bigger the animal, the more
 * runs it takes. The server counts them and every client shrinks the body by the same amount.
 */
export function carcassBites(species: Species): number {
  return species === Species.Manatee ? 9 : species === Species.Shark ? 7 : species === Species.Dolphin || species === Species.Hammerhead || species === Species.Alligator ? 6 : 4;
}

/** How much of a floating body is left (1 whole .. 0 eaten) after `bites` chunks. */
export function carcassLeft(species: Species, bites: number): number {
  return Math.max(0, 1 - bites / carcassBites(species));
}

/** Body lengths (m) and how far below the surface each keeps its back, roughly. */
export const SPECIES = {
  [Species.Shark]: { length: 4.2, speed: 1.3, minDepth: 3, health: 140 },
  [Species.Dolphin]: { length: 2.3, speed: 3.2, minDepth: 3.5, health: 90 },
  [Species.Manatee]: { length: 3.1, speed: 0.55, minDepth: 2, health: 160 },
  // A calf of a few months: it keeps to its mother's side, behind her flipper.
  [Species.ManateeCalf]: { length: 1.45, speed: 0.55, minDepth: 1.6, health: 60 },
  // A scalloped hammerhead: schools round the reefs and wrecks, shy of divers.
  [Species.Hammerhead]: { length: 3.2, speed: 1.2, minDepth: 3.5, health: 120 },
  // An American alligator, a grown one: Sawgrass Island's gator holes and swamps (server/src/gators.ts). It floats at
  // the surface (minDepth is how deep the water must be for it to swim rather than crawl).
  [Species.Alligator]: { length: 3.4, speed: 0.6, minDepth: 0.35, health: 200 },
} as const satisfies Record<Species, { length: number; speed: number; minDepth: number; health: number }>;

/** Each animal's size relative to its species' length, from its id, so the server and every client agree. */
export function marineScale(id: number): number {
  // A small hash of the id spread over 0.85..1.15.
  const h = Math.imul(id + 0x9e37, 0x85ebca6b) >>> 0;
  return 0.85 + ((h >>> 8) % 1000) / 1000 * 0.3;
}

/** A manatee or its calf. */
export function isManatee(species: Species): boolean {
  return species === Species.Manatee || species === Species.ManateeCalf;
}

/**
 * How hard a manatee is stroking its tail at `seconds` (0 gliding .. 1 a full stroke), from its id: a few slow beats,
 * then a long coast with the tail still, the way they travel. The server sets its speed from this and the client times
 * the tail to it, so the two agree without sending it.
 */
export function manateeStroke(id: number, seconds: number): number {
  // Each animal's cycle runs 9 to 13 s, about 40% of it stroking, offset by its id.
  const period = 9 + ((id * 7) % 5);
  const t = (seconds / period + id * 0.381) % 1;
  // Ramp in over the first beat and out over the last.
  const on = 0.4;
  if (t >= on) return 0;
  const edge = 0.08;
  return Math.min(1, t / edge, (on - t) / edge);
}

/** Animals are sent to a player within this distance of them. */
export const MARINE_SEND_RANGE = 170;
export const MAX_MARINE_PER_SNAPSHOT = 64;

/**
 * Open water at (x, z): inside the bay, clear of every land and its seawall by `pad`, and at least
 * `depth` metres deep. The swimmer rules and the animals use the same test.
 */
export function openWater(lands: readonly Land[], x: number, z: number, depth: number, pad = 2): boolean {
  if (!inBay(x, z, pad)) return false;
  // One pass over the lands for both tests (sea life calls this several times an animal a tick): the square-cornered
  // distance outside the nearest land's edge. Within `pad` is onLandOrWall; less the seawall it is seabedY's shelf distance.
  let near = Infinity;
  let beach = false;
  // nearLands leaves out only lands past LAND_REACH, which can't be within `pad` either.
  for (const l of pad <= LAND_REACH ? nearLands(lands, x, z) : lands) {
    const d = l.outline ? distanceOut(l, x, z) : Math.max(l.west - x, 0, x - l.east, l.north - z, z - l.south);
    if (d <= pad) return false;
    // A bridge stands over the bay on piers: no shelf under it (seabedY).
    if (l.kind === 'bridge') continue;
    // A beach shelves in its own way: answered from seabedY below.
    if (l.kind === 'sand' || l.kind === 'isle') beach = true;
    else if (d < near) near = d;
  }
  if (beach) return WATER_LEVEL - seabedY(lands, x, z) >= depth;
  const t = Math.min(1, Math.max(near - SEAWALL_THICKNESS, 0) / SHELF_REACH);
  // Out on the bay floor, as deep as the open seabed there (deeper past the plateau's edge).
  return (t < 1 ? SHELF_DEPTH + (FLOOR_DEPTH - SHELF_DEPTH) * t : WATER_LEVEL - deepSeabedY(x, z)) >= depth;
}

/**
 * A world offset from an animal's centre into its body frame (x right, y up, z back: its model faces -Z), for the
 * heading `yaw` and nose angle `pitch` the snapshot carries (the body turns by yaw about Y, then pitch about its own x).
 * Spears stuck in an animal are stored this way so they ride along with it.
 */
export function toBodyFrame(yaw: number, pitch: number, x: number, y: number, z: number, out: [number, number, number] = [0, 0, 0]): [number, number, number] {
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const x1 = x * cy - z * sy;
  const z1 = x * sy + z * cy;
  out[0] = x1;
  out[1] = y * cp + z1 * sp;
  out[2] = -y * sp + z1 * cp;
  return out;
}

/** The inverse of toBodyFrame: a body-frame offset back into the world. */
export function fromBodyFrame(yaw: number, pitch: number, x: number, y: number, z: number, out: [number, number, number] = [0, 0, 0]): [number, number, number] {
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const y1 = y * cp - z * sp;
  const z1 = y * sp + z * cp;
  out[0] = x * cy + z1 * sy;
  out[1] = y1;
  out[2] = -x * sy + z1 * cy;
  return out;
}
