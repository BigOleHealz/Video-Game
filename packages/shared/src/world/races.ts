import { type Gate, gateToward } from '../gate';
import { RUNWAY_X } from './military';
import { WATER_LEVEL } from '../water';
import type { Land } from './block';

/**
 * Checkpoint races. A route is a ring of waypoints: the first is the start line (also the finish), the rest are the gates
 * to take in order, and each gate faces the next waypoint, so it counts only when crossed that way. Pure data and
 * lookups, shared by the server (which times everything), the client (rings, map pins) and the tests.
 */

/** What may race a route: cars (any ground vehicle), boats, or aircraft. */
export type RaceClass = 'car' | 'boat' | 'air';
export const RACE_CLASSES: readonly RaceClass[] = ['car', 'boat', 'air'];

export interface Waypoint {
  x: number;
  y: number;
  z: number;
  radius: number;
}

export interface RaceRoute {
  id: string;
  name: string;
  /** The land the start stands on (a room whose layout lacks it has no route); empty for the open bay. */
  land: string;
  class: RaceClass;
  laps: number;
  /** Where the start line is and how close (m, flat) a racer must be to join. */
  waypoints: readonly Waypoint[];
  /** A time trial (nobody else racing) pays the purse's `trial` only when finished inside this many seconds. */
  targetSeconds: number;
}

const w = (x: number, y: number, z: number, radius = 8): Waypoint => ({ x, y, z, radius });

/** The outer ring of the mainland's grid: south down avenue -38, east on street 61, north up avenue 32, west on street -45. */
const HARBOR_LOOP: RaceRoute = {
  id: 'harbor-loop',
  name: 'Harbor Loop',
  land: 'Brickell mainland',
  class: 'car',
  laps: 2,
  targetSeconds: 80,
  waypoints: [w(-38, 1.2, 20), w(-38, 1.2, 61), w(0, 1.2, 61), w(32, 1.2, 61), w(32, 1.2, 8), w(32, 1.2, -45), w(0, 1.2, -45), w(-38, 1.2, -45), w(-38, 1.2, -12)],
};

/** Round the buoys in the bay west of the causeway. Water: the rings sit just over the surface. */
const BAY_DASH: RaceRoute = {
  id: 'bay-dash',
  name: 'Bay Dash',
  land: 'Brickell mainland',
  class: 'boat',
  laps: 3,
  targetSeconds: 60,
  waypoints: [w(-32, WATER_LEVEL + 1.4, -76, 7), w(-56, WATER_LEVEL + 1.4, -90, 7), w(-58, WATER_LEVEL + 1.4, -115, 7), w(-50, WATER_LEVEL + 1.4, -136, 7), w(-28, WATER_LEVEL + 1.4, -138, 7), w(-27, WATER_LEVEL + 1.4, -116, 7), w(-28, WATER_LEVEL + 1.4, -94, 7)],
};

/** From the runway north, east over the bay, south over the causeway and the city's towers, and back west to the runway. */
const SKYLINE_RUN: RaceRoute = {
  id: 'skyline-run',
  name: 'Skyline Run',
  land: 'Military island',
  class: 'air',
  laps: 1,
  targetSeconds: 75,
  waypoints: [w(RUNWAY_X, 6, -84, 14), w(RUNWAY_X, 40, -190, 18), w(RUNWAY_X, 60, -290, 20), w(-130, 75, -300, 20), w(-10, 80, -215, 22), w(0, 85, -110, 22), w(0, 90, 0, 22), w(-100, 70, -35, 22), w(-235, 30, -20, 20)],
};

export const RACE_ROUTES: readonly RaceRoute[] = [HARBOR_LOOP, BAY_DASH, SKYLINE_RUN];

/** The routes a layout has. */
export function routesIn(lands: readonly Land[]): readonly RaceRoute[] {
  return RACE_ROUTES.filter((r) => lands.some((l) => l.name === r.land));
}

/** A joiner has to be within this many metres (flat) of the start line, and this far (up or down), to enter. */
export const RACE_JOIN_RADIUS = 16;
export const RACE_JOIN_HEIGHT = 30;

/**
 * The gates in the order they are taken: waypoints 1.. then the start line again. A gate faces along the way from the
 * waypoint before it to the one after, so at a corner its plane is the bisector and a car that turns through the
 * junction crosses it, rather than running parallel to it.
 */
export function routeGates(route: RaceRoute): Gate[] {
  const n = route.waypoints.length;
  const at = (i: number): Waypoint => route.waypoints[(i + n) % n]!;
  return [...Array(n).keys()].map((k) => {
    const i = (k + 1) % n;
    const p = at(i);
    const before = at(i - 1);
    const after = at(i + 1);
    return gateToward(p, { x: p.x + (after.x - before.x), y: p.y + (after.y - before.y), z: p.z + (after.z - before.z) }, p.radius, false);
  });
}

/** The start line as a gate (the last gate of every lap). */
export function startGate(route: RaceRoute): Gate {
  const gates = routeGates(route);
  return gates[gates.length - 1]!;
}

/** Total gates a racer must take: every gate on every lap. */
export const gatesToTake = (route: RaceRoute): number => route.waypoints.length * route.laps;
