import type { PhysicsWorld } from './physics';
import { seabedY, WATER_LEVEL } from './water';
import { CROSSING_Z } from './world/isla-larga';
import { girderDepth, HIGHWAY_EAST, HIGHWAY_PROFILE, HIGHWAY_WEST, HIGHWAY_WIDTH } from './world/isla-highway';
import type { Land } from './world/block';
import { floodAttitude, floodSpeedFactor } from './warship-damage';

/**
 * The destroyer (docs/PLAN.md, "Warship: a guided-missile destroyer"): an Arleigh Burke Flight III, the USS Jack H.
 * Lucas (DDG-125) model, 154 m. It's a boat (boat.ts: `VehicleModel.Destroyer`, so it shares seats, damage, snapshots and
 * the helm's prediction), with its own handling here: an engine-order telegraph instead of a throttle, a rudder that
 * holds where it's left, and a great deal of inertia.
 *
 * - The telegraph's lever rides in `pitchRate` (a boat's is otherwise always 0), in notches from Back full (-2) to Flank
 *   (4), on the snapshot's 1/1000 grid. A press of ahead or astern steps it one notch at once; held, it steps again every
 *   TELEGRAPH_REPEAT seconds. Between steps the lever sits a little past its notch (the fraction counts the hold), and
 *   let go it settles on the notch it last stepped to.
 * - The rudder is `steer`: the helm moves it at RUDDER_RATE and it stays where it's left.
 * - It runs aground wherever the seabed under the hull is shallower than its keel plus GROUND_MARGIN, and its mast and
 *   superstructure strike the Isla Larga highway's girder wherever they don't clear its soffit. Piers and pylons it meets
 *   as any hull meets a wall (their colliders).
 *
 * Measured from the model (scaled to 154 m, waterline 9.4 m over the bottom of its sonar dome).
 */

/** Overall length and beam (m). */
export const DESTROYER_LENGTH = 152;
export const DESTROYER_BEAM = 20.8;
/** The keel (the sonar dome's bottom) under the waterline, and the masthead over it (m). */
export const DESTROYER_KEEL = 9.4;
export const DESTROYER_AIR_DRAFT = 41.5;
/** The collision box's top over the waterline: the forecastle and the superstructure's lower decks (m). */
export const DESTROYER_HULL_TOP = 12;

/** Where the helmsman stands on the bridge, in the hull frame (the waterline amidships, bow -Z): the deck's feet point. */
export const DESTROYER_HELM: readonly [number, number, number] = [0, 12.1, -22];

/** The telegraph's notches: Back full, Back half, Stop, Ahead slow, Ahead half, Ahead full, Flank. */
export const TELEGRAPH_MIN = -2;
export const TELEGRAPH_MAX = 4;
export const TELEGRAPH_NAMES: Readonly<Record<number, string>> = { [-2]: 'Back full', [-1]: 'Back half', 0: 'Stop', 1: 'Ahead slow', 2: 'Ahead half', 3: 'Ahead full', 4: 'Flank' };
/** The speed each notch asks for (m/s): Flank is 15 m/s (29 kn), Back full 6. */
const TELEGRAPH_SPEED: Readonly<Record<number, number>> = { [-2]: -6, [-1]: -3, 0: 0, 1: 4, 2: 8, 3: 12, 4: 15 };
/** Held, the lever steps again after this long (s). */
export const TELEGRAPH_REPEAT = 0.5;

/** The rudder swings from amidships to hard over in this long (s). */
const RUDDER_SECONDS = 2.5;
const RUDDER_RATE = 1 / RUDDER_SECONDS;

/** Rates (m/s²): ahead under power (0 to Flank in about 40 s), astern against her way (Flank to a stop in about 250 m). */
const THRUST = 0.38;
const BRAKE = 0.45;
/** Coasting: the water's drag at a standstill and with speed (m/s² per m/s). */
const DRAG = 0.04;
const DRAG_SPEED = 0.012;
/** The rudder's bite: rad/s at speed and the flow (m/s) it's half there at. A 450 m turning circle at Flank. */
const RUDDER_BITE = 0.085;
const RUDDER_FLOW = 4;
/** The bow thrusters: about 1°/s on the spot, fading out by THRUSTER_FADE m/s. */
const THRUSTER = 0.0175;
const THRUSTER_FADE = 3;
/** How quickly the yaw rate follows (1/s): slow, she's 9,000 tonnes. */
const RESPONSE = 0.35;
/** Grip against skidding (1/s) and the most skid (rad). */
const GRIP = 2.5;
const MAX_SKID = 0.04;
/** Heel outward in a turn (per rad/s × m/s), up to 6°, and a slight bow-up trim at speed (rad). */
const HEEL = 0.11;
const MAX_HEEL = (6 * Math.PI) / 180;
const TRIM = 0.004;
const ATTITUDE_RATE = 0.5;

/** She grounds where the seabed is shallower than her keel plus this (m). */
export const GROUND_MARGIN = 1;
/** Under this (m/s) a grounding or a strike is a stop with no damage. */
export const GROUND_SAFE_SPEED = 2;
/**
 * Where the hull's bottom is checked against the seabed, as (ahead, right) shares of its half-length and half-beam:
 * bow, forward quarters, amidships, aft quarters and stern. The sonar dome is forward, so the bow probes the keel.
 */
export const DESTROYER_PROBES: readonly (readonly [number, number])[] = [[0.95, 0], [0.5, 0.8], [0.5, -0.8], [0, 0], [-0.5, 0.8], [-0.5, -0.8], [-0.95, 0]];
/**
 * The ship's height over the waterline along her length, as (metres ahead of amidships, height): the forecastle and gun,
 * the bridge, the mast, the funnels, the hangar and the flight deck. What a bridge's girder has to clear.
 */
export const DESTROYER_PROFILE: readonly (readonly [number, number])[] = [
  [74, 10],
  [46, 11],
  [24, 18],
  [12, DESTROYER_AIR_DRAFT],
  [-6, 23],
  [-28, 14],
  [-70, 4],
];

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const grid = (v: number, steps: number): number => Math.round(v * steps) / steps || 0;
const SPEED_GRID = 100;
const SPIN_GRID = 1000;
const STEER_GRID = 127;
const ATTITUDE_GRID = 10000;
const LEVER_GRID = 1000;

function approach(value: number, target: number, k: number, steps: number): number {
  const goal = grid(target, steps);
  const gap = goal - value;
  if (Math.abs(gap) <= 1 / steps + 1e-12) return goal;
  const move = gap * k;
  return grid(value + (Math.abs(move) < 1 / steps ? Math.sign(gap) / steps : move), steps);
}

/**
 * Her speed changes by less than the snapshot's 1/100 m/s grid in a tick (her drag is a few thousandths), so the part of
 * a step under the grid is carried in `rollRate` (a boat's is otherwise always 0), in grid steps on its own 1/1000 grid:
 * the helm's prediction replays it exactly from the snapshot. Returns the new speed and carry. Reaching `target` exactly
 * clears the carry.
 */
function creep(speed: number, carry: number, delta: number, target: number): [number, number] {
  if (delta === 0) return [speed, carry];
  const n = Math.round(speed * SPEED_GRID);
  // The carry is signed with the change it's building toward; one the other way starts over.
  const c = carry * delta > 0 ? carry : 0;
  const total = n + c + delta * SPEED_GRID;
  let whole = delta > 0 ? Math.floor(total + 1e-9) : Math.ceil(total - 1e-9);
  let rest = grid(total - whole, LEVER_GRID);
  if (Math.abs(rest) >= 1) {
    whole += Math.sign(rest);
    rest = 0;
  }
  const next = whole / SPEED_GRID || 0;
  if ((delta > 0 && next >= target) || (delta < 0 && next <= target)) return [grid(target, SPEED_GRID), 0];
  return [next, rest];
}

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** The notch the lever is at (or last stepped to, while held). */
export const telegraphNotch = (v: { pitchRate: number }): number => clamp(Math.round(v.pitchRate), TELEGRAPH_MIN, TELEGRAPH_MAX);
/** The speed the telegraph asks for (m/s). */
export const telegraphSpeed = (v: { pitchRate: number }): number => TELEGRAPH_SPEED[telegraphNotch(v)] ?? 0;

/**
 * Moves the telegraph's lever for the helm's ahead/astern input (-1..1). A fresh press steps one notch; held, it steps
 * again every TELEGRAPH_REPEAT seconds; let go, it rests on its notch. Returns the new lever.
 */
export function moveTelegraph(lever: number, input: number, dt: number): number {
  const notch = clamp(Math.round(lever), TELEGRAPH_MIN, TELEGRAPH_MAX) || 0;
  const held = lever - notch;
  const dir = input > 0.3 ? 1 : input < -0.3 ? -1 : 0;
  if (!dir) return notch;
  const step = (from: number): number => {
    const to = clamp(from + dir, TELEGRAPH_MIN, TELEGRAPH_MAX);
    // At the end stop, the hold still counts (so it doesn't re-step on every tick), but stays under half a notch.
    return grid(to + dir * (1 / LEVER_GRID), LEVER_GRID);
  };
  // A fresh press (resting on a notch) or a reversal: step at once.
  if (held === 0 || Math.sign(held) !== dir) return step(notch);
  const timer = Math.abs(held) + dt / TELEGRAPH_REPEAT * 0.45;
  if (timer >= 0.45) return step(notch);
  return grid(notch + dir * timer, LEVER_GRID);
}

/** Moves the rudder for the helm's input (-1..1): it swings while held and stays where it's left. */
export function moveRudder(rudder: number, input: number, dt: number): number {
  const dir = clamp(input, -1, 1);
  if (Math.abs(dir) < 0.3) return rudder;
  return grid(clamp(rudder + dir * RUDDER_RATE * dt, -1, 1), STEER_GRID);
}

/** The deepest point of seabed shallowness under a hull at (x, z) heading `yaw`: the highest seabed over its probes. */
export function destroyerFloor(lands: readonly Land[], x: number, z: number, yaw: number, halfWidth: number, halfLength: number): number {
  const [fx, fz] = [-Math.sin(yaw), -Math.cos(yaw)];
  const [rx, rz] = [Math.cos(yaw), -Math.sin(yaw)];
  let top = -Infinity;
  for (const [a, b] of DESTROYER_PROBES) top = Math.max(top, seabedY(lands, x + fx * a * halfLength + rx * b * halfWidth, z + fz * a * halfLength + rz * b * halfWidth));
  return top;
}

/** The highest seabed she can float over: her keel plus the margin. */
export const GROUND_LIMIT = WATER_LEVEL - DESTROYER_KEEL - GROUND_MARGIN;

/**
 * How far (m) the ship's top pokes into the Isla Larga highway's girder at (x, z) heading `yaw` (0 or less: clear). The
 * highway runs east-west along CROSSING_Z; each point of her profile under its deck is tested against the soffit.
 */
export function girderStrike(x: number, z: number, yaw: number, y = WATER_LEVEL): number {
  const [fx, fz] = [-Math.sin(yaw), -Math.cos(yaw)];
  const half = HIGHWAY_WIDTH / 2 + 1;
  let worst = -Infinity;
  for (let i = 0; i < DESTROYER_PROFILE.length; i++) {
    const [a, h] = DESTROYER_PROFILE[i]!;
    const [b, hb] = DESTROYER_PROFILE[Math.min(i + 1, DESTROYER_PROFILE.length - 1)]!;
    // Each profile point and the midpoint to the next: a girder 20 m wide can't slip between them.
    for (const [s, top] of [[a, h], [(a + b) / 2, (h + hb) / 2]] as const) {
      const px = x + fx * s;
      const pz = z + fz * s;
      if (px < HIGHWAY_WEST || px > HIGHWAY_EAST || Math.abs(pz - CROSSING_Z) > half) continue;
      const soffit = HIGHWAY_PROFILE(px) - girderDepth(px);
      worst = Math.max(worst, y + top - soffit);
    }
  }
  return worst;
}

/** What a step at the helm asks of the ship: the helm's ahead/astern and rudder inputs. */
export interface HelmInput {
  throttle: number;
  steer: number;
}

/** Hooks for what the ship hits: the seabed or the highway's girder, at `speed` (m/s). */
export interface WarshipHooks {
  ground?: (speed: number, kind: 'seabed' | 'girder') => void;
}

/** The ship's box and limits, as boat.ts's BoatSpec gives them (passed in to keep this module free of boat.ts). */
export interface WarshipHull {
  halfWidth: number;
  halfLength: number;
}

/**
 * One step of the destroyer. The telegraph and rudder move first, then the speed chases the telegraph's order (slowly),
 * the yaw rate the rudder's bite, and the hull moves through `sweep` (boat.ts's collide: walls, piers, other hulls). A
 * move that would put her keel on the bottom or her mast into the girder doesn't happen: she stops dead.
 * Returns whether she was stopped by the seabed or the girder this step.
 */
export function stepDestroyerHelm(
  v: { x: number; z: number; yaw: number; speed: number; lateral: number; spin: number; steer: number; pitch: number; roll: number; pitchRate: number; rollRate: number; y: number; dents?: number[] | undefined },
  input: HelmInput,
  dt: number,
  hull: WarshipHull,
  physics: Pick<PhysicsWorld, 'lands'> | undefined,
  sweep: (vx: number, vz: number, yaw0: number) => void,
  hooks?: WarshipHooks,
): 'seabed' | 'girder' | null {
  v.pitchRate = moveTelegraph(v.pitchRate, clamp(input.throttle, -1, 1), dt);
  v.steer = moveRudder(v.steer, input.steer, dt);
  // Flooding slows her (warship-damage.ts): the telegraph's order is a share of what it would be.
  const target = telegraphSpeed(v) * floodSpeedFactor(v.dents);
  // Astern against her way (or ahead against sternway): the screws bite hard. Asking for more: they drive her up to it.
  // Easing off to a slower order the same way: she only coasts down on the water's drag.
  const rate = target * v.speed < 0 ? BRAKE : Math.abs(target) > Math.abs(v.speed) ? THRUST : DRAG + DRAG_SPEED * Math.abs(v.speed);
  [v.speed, v.rollRate] = creep(v.speed, v.rollRate, clamp(target - v.speed, -rate * dt, rate * dt), target);

  const flow = Math.abs(v.speed);
  const bite = (RUDDER_BITE * v.speed) / (RUDDER_FLOW + flow);
  const thrusters = THRUSTER * Math.max(0, 1 - flow / THRUSTER_FADE);
  v.spin = approach(v.spin, v.steer * (bite + thrusters), 1 - Math.exp(-RESPONSE * dt), SPIN_GRID);
  const skid = clamp(-v.spin / GRIP, -MAX_SKID, MAX_SKID);
  v.lateral = approach(v.lateral, v.speed * Math.sin(skid), 1 - Math.exp(-GRIP * dt), SPEED_GRID);

  const [x0, z0, yaw0] = [v.x, v.z, v.yaw];
  const floor0 = physics ? destroyerFloor(physics.lands, x0, z0, yaw0, hull.halfWidth, hull.halfLength) : -Infinity;
  const strike0 = girderStrike(x0, z0, yaw0);
  v.yaw = wrap(v.yaw - v.spin * dt);
  const vx = -Math.sin(v.yaw) * v.speed + Math.cos(v.yaw) * v.lateral;
  const vz = -Math.cos(v.yaw) * v.speed - Math.sin(v.yaw) * v.lateral;
  const moving = vx !== 0 || vz !== 0 || v.yaw !== yaw0;
  if (moving) sweep(vx, vz, yaw0);
  let stopped: 'seabed' | 'girder' | null = null;
  if (moving && physics) {
    // Onto the bottom: only a move that makes it shallower under her is refused, so she can always back off or turn away.
    const floor = destroyerFloor(physics.lands, v.x, v.z, v.yaw, hull.halfWidth, hull.halfLength);
    if (floor > GROUND_LIMIT && floor > floor0 + 1e-6) stopped = 'seabed';
    else {
      const strike = girderStrike(v.x, v.z, v.yaw);
      if (strike > 0 && strike > strike0 + 1e-6) stopped = 'girder';
    }
  }
  if (stopped) {
    const into = Math.hypot(vx, vz);
    v.x = x0;
    v.z = z0;
    v.yaw = yaw0;
    v.speed = 0;
    v.lateral = 0;
    v.spin = 0;
    hooks?.ground?.(into, stopped);
  }

  // Trim and heel from her way and turning, plus the trim and list her flooding gives her.
  const flood = floodAttitude(v.dents);
  const pitchTarget = -TRIM * clamp(v.speed / 15, -0.4, 1) + flood.pitch;
  const rollTarget = clamp(-v.spin * v.speed * HEEL, -MAX_HEEL, MAX_HEEL) + flood.roll;
  const k = 1 - Math.exp(-ATTITUDE_RATE * dt);
  v.pitch = approach(v.pitch, pitchTarget, k, ATTITUDE_GRID);
  v.roll = approach(v.roll, rollTarget, k, ATTITUDE_GRID);
  v.y = WATER_LEVEL;
  if (stopped) v.rollRate = 0;
  return stopped;
}

/** True while the destroyer is under way, turning or settling (an empty one needs stepping). */
export function destroyerActive(v: { speed: number; lateral: number; spin: number; pitch: number; roll: number; pitchRate: number; steer: number; dents?: number[] | undefined }): boolean {
  if (v.speed !== 0 || v.lateral !== 0 || v.spin !== 0 || v.pitchRate !== 0 || (v.steer !== 0 && v.speed !== 0)) return true;
  // Settled means at the trim and list her flooding gives her (level when she's dry).
  const flood = floodAttitude(v.dents);
  return v.pitch !== grid(flood.pitch, ATTITUDE_GRID) || v.roll !== grid(flood.roll, ATTITUDE_GRID);
}

/** Knots, for the helm's HUD. */
export const knots = (speed: number): number => speed * 1.943844;

/**
 * The destroyer's anchorage (docs/PLAN.md): east of the cruise channel and south of the highway, bow west, in 59 m of
 * water, midway between the highway (z -9) and the sea's south wall (BAY_BOUNDS, z 520). A Free Roam room's ship lies
 * here, comes back here when abandoned, and a new one appears here after a sinking.
 */
export const DESTROYER_ANCHORAGE = { x: 3300, z: 270, yaw: Math.PI / 2 } as const;
/** Every anchorage a room can fill, one warship each (a Room's `warships` option takes the first that many). */
export const WARSHIP_ANCHORAGES: readonly { x: number; z: number; yaw: number }[] = [DESTROYER_ANCHORAGE];
/** The anchorage's swing circle (m): all of it is deep water outside the channel, clear of the highway and the sea's wall. */
export const ANCHORAGE_SWING = 160;
