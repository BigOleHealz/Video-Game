import { unset } from './shape';
import type { InputCommand } from './input';
import { Buttons, MoveMode, type PlayerState } from './movement';
import { PLAYER_RADIUS, type PhysicsWorld } from './physics';
import { caveCarryTarget, cavePocketAt, inCave } from './sea-caves';
import { sunbreakWadeFloor } from './world/sunbreak';
import { inSunbreakFlood, sunbreakFloodCarry, sunbreakFloodPocketAt } from './world/sunbreak-flood';
import { beachGround, nearestShore, outsideShelf, seabedY, SEAWALL_THICKNESS, sideNormal, WATER_LEVEL, type ShoreSide } from './water';
import { rockTopY } from './drop-off-rocks';
import { wreckCeilingY, wreckFloorY } from './shipwreck';
import type { Land } from './world/block';
import { ladderAhead, type DockLadder } from './world/dock-ladders';
import { poolFloorAt, poolSurfaceAt } from './pools';
import { chargeScooter, runMotor, SCOOTER_RESPONSE, SCOOTER_SPEED, SCOOTER_SURFACE_SPEED, scooterThrust } from './scooter';

/**
 * Swimming and diving, from the old game's world.js and scuba.js: a swimmer floats with the head
 * out, dives and rises at a steady rate, holds 25 s of breath, gets it back five times as fast at
 * the surface, and once it runs out is carried up whatever they press (nobody drowns). Getting in
 * and out goes over the seawall: push into it for a moment (or press Space) to vault in from the
 * promenade, or to climb out from the water. Swimming into one of the docks' boarding ladders climbs
 * straight up it.
 *
 * `y` stays the feet height, so the physics capsule is placed the same way as on land: floating, the
 * feet hang SWIM_DRAFT below the surface and the chest is at the waterline.
 */

/** Top of a swimmer above the feet: the physics capsule's height. */
export const SWIM_HEIGHT = 1.84;
/** Feet below the surface when floating. */
export const SWIM_DRAFT = 1.25;
/** Feet height of a swimmer at the surface (a float32 value, so it survives the wire exactly). */
export const SWIM_REST_Y = Math.fround(WATER_LEVEL - SWIM_DRAFT);
/** Breast stroke, and a hard crawl (Sprint), m/s. Doubled from 1.9 and 3 (the old game swam at 3.05). */
export const SWIM_SPEED = 3.8;
export const SWIM_SPRINT = 6;
/** Swim fins come with the scuba set (gear.ts): the same kick goes this much further. */
export const FIN_BOOST = 1.12;
/** Rising and diving on the keys (C, Space, touch DIVE/RISE), m/s. Raised from 1.8: a dive took too long. */
export const DIVE_SPEED = 3.2;
/** Seconds of breath, and how many seconds of it come back per second at the surface. */
export const BREATH = 25;
export const BREATH_RECOVERY = 5;
/**
 * The scuba set's tank (gear.ts): seconds of air under water before the diver is back on their own breath, how much
 * faster it goes deeper than SCUBA_TANK_DEEP (m below the surface), and how many seconds come back per second out of the water
 * (at the surface, in a cave's air pocket, or on land), once the diver's own breath is full. It refills for free.
 */
export const SCUBA_TANK = 300;
export const SCUBA_TANK_DEEP = 30;
export const SCUBA_TANK_DEEP_RATE = 2;
export const SCUBA_TANK_REFILL = 10;
/** The tank is kept on a 1/90 s grid: a tick's drain (3 or 6 steps) and refill (30 steps) are whole, so it crosses the wire exactly. */
export const SCUBA_TANK_SCALE = 90;
export const quantizeTank = (tank: number): number => Math.round(tank * SCUBA_TANK_SCALE) / SCUBA_TANK_SCALE;
/** Air left in a player's tank, seconds (full when not tracked). */
export const tankOf = (p: { tank?: number }): number => p.tank ?? SCUBA_TANK;

/** How many seconds of tank air a second under water costs at feet height y (twice as much deeper than SCUBA_TANK_DEEP). */
export const tankDrain = (y: number): number => (WATER_LEVEL - y > SCUBA_TANK_DEEP ? SCUBA_TANK_DEEP_RATE : 1);

/** One step of the tank: drained under water while worn, refilled once breath is full out of the water. */
function stepTank(p: PlayerState, under: boolean, rate: number, breathFull: boolean, dt: number): void {
  const tank = tankOf(p);
  let next = tank;
  if (under && p.scuba) next = Math.max(0, tank - dt * rate);
  else if (!under && breathFull) next = Math.min(SCUBA_TANK, tank + SCUBA_TANK_REFILL * dt);
  next = quantizeTank(next);
  if (next >= SCUBA_TANK) unset(p, 'tank');
  else p.tank = next;
}

/** Breath needed back before an out-of-breath swimmer may dive again. */
const BREATH_TO_DIVE = 4;
/** Deeper than this (m below floating) is under water: breath runs down. */
export const UNDERWATER = 0.15;
/** The chest stays this far above the seabed. */
const SEABED_CLEARANCE = 0.4;
/** A swimmer's feet stay this far (m) over a rock's top. */
const ROCK_CLEARANCE = 0.05;
/** A swimmer rides up onto a rock standing at most this much (m) over where they are; a taller one stops them. */
const ROCK_STEP = 0.35;
/** A diver's feet stay this far (m) over a deck of the shipwreck, and the head this far under a deckhead. */
const WRECK_CLEARANCE = 0.06;
/** Swimmers turn and get up to speed more slowly than walkers. */
const SWIM_ACCELERATION = 3.5;

/**
 * Wading, on a beach (water.ts beachGround): a walker goes on walking down the sand into the water, slower
 * the deeper it gets, until it's deep enough to float (the feet at SWIM_REST_Y, the water about chest-high),
 * where they swim from the same spot and height. Swimming in, they stand up where it's a little shallower
 * than that (STAND_MARGIN, so the two don't flicker back and forth on one spot).
 */
const WADE_DRAG = 0.45;
const STAND_MARGIN = 0.1;

/** Walking speed for feet at `y`: full on dry ground, falling to WADE_DRAG of it as the water reaches swimming depth. */
export function wadeSpeed(y: number, surface: number = WATER_LEVEL): number {
  const depth = surface - y;
  return depth <= 0 ? 1 : 1 - (1 - WADE_DRAG) * Math.min(1, depth / SWIM_DRAFT);
}

/** After a walker's move: deep enough to float, they're swimming now. Returns true when they started. */
export function wadeIntoSwim(p: PlayerState, lands: readonly Land[]): boolean {
  if (p.y >= swimRestY(p.x, p.z)) return false;
  // (Or stood on a floor down in the Sunbreak Caves' flooded level: swimming from where they are.)
  const drowned = inSunbreakFlood(p.x, p.y + SWIM_DRAFT, p.z, 0);
  if (!drowned && groundUnder(lands, p.x, p.z) === undefined) return false;
  const [vx, vz, y] = [p.vx, p.vz, p.y];
  startSwimming(p, p.x, p.z);
  if (drowned) p.y = Math.min(p.y, swimRestY(p.x, p.z, y), y + 0.3);
  p.vx = vx;
  p.vz = vz;
  return true;
}

/** Ticks pressing into the seawall before it is vaulted or climbed, and the moves' lengths (30 Hz ticks). */
export const PUSH_TICKS = 8;
export const VAULT_TICKS = 21;
export const CLIMB_TICKS = 30;
/** How far into the water a vault lands (from the shore edge), and how far onto land a climb ends. */
const VAULT_LANDING = SEAWALL_THICKNESS + 0.9;
const CLIMB_LANDING = 0.6;
/** Walkers this close to the edge (m) can vault; swimmers this close to it can climb out. */
export const VAULT_REACH = 0.7;
const CLIMB_REACH = 1.4;
/** How squarely a swimmer must press into the wall to climb it (cosine of the angle off the wall's normal: ~60 degrees). */
const CLIMB_AIM = 0.5;
/**
 * Up a dock's boarding ladder: the ticks it takes, and how squarely the swimmer must swim at it (cosine: ~45
 * degrees), so one swimming along the dock past it isn't caught. The sourced ladder stands DOCK_LADDER_OUT off the
 * deck's edge with its two treads under the water line and its rails looping over the deck at DOCK_LADDER_RAIL_Y;
 * the climber's body hangs LADDER_STAND_OUT out, a forearm off it.
 */
export const LADDER_CLIMB_TICKS = 66;
const LADDER_AIM = 0.7;
export const DOCK_LADDER_OUT = 0.28;
export const DOCK_LADDER_TREADS = [-0.7, -0.5] as const;
export const DOCK_LADDER_RAIL_Y = 0.15;
export const DOCK_LADDER_RAIL_HALF = 0.28;
export const LADDER_STAND_OUT = 0.58;
/** The share of the ladder climb at which the feet reach the deck, and at which the step in over its edge begins. */
export const LADDER_UP = 0.9;
export const LADDER_STEP_IN = 0.45;
/** The most the climber moves toward or away from the deck in a tick (m). */
const LADDER_SHIFT = 0.1;

/** Height a vault clears, and the top of the haul out (just over the parapet). */
const VAULT_HEIGHT = 1;
const CLIMB_TOP = 0.6;

export interface SwimWorld {
  physics: PhysicsWorld;
  lands: readonly Land[];
  /** The docks' boarding ladders (world/dock-ladders.ts). */
  ladders: readonly DockLadder[];
  /** Hulls a swimmer must stay out from under at the surface (boats). */
  hulls: () => Iterable<Hull>;
}

/** A boat's footprint as a swimmer meets it. */
export interface Hull {
  x: number;
  z: number;
  yaw: number;
  halfWidth: number;
  halfLength: number;
  /** Lowest point of the hull. */
  keel: number;
}

export const isSwimming = (p: PlayerState): boolean => p.mode === MoveMode.Swim;
/** In the water, or on the way in or out: not walking. */
export const inWater = (p: PlayerState): boolean => p.mode === MoveMode.Swim || p.mode === MoveMode.Vault || p.mode === MoveMode.Climb;

/** Metres below floating (0 at the surface). */
export const swimDepth = (p: PlayerState): number => Math.max(0, swimRestY(p.x, p.z, p.y) - p.y);

/**
 * A swimmer's resting height at (x, z): SWIM_DRAFT under the water's surface there, which is the Beach Club pool's
 * inside it, an air pocket's in Blackwater Caves for a diver (feet at `y`) in the pocket's column, and the bay's
 * everywhere else.
 */
export const swimRestY = (x: number, z: number, y?: number): number => {
  const pool = poolSurfaceAt(x, z);
  if (pool !== undefined) return Math.fround(pool - SWIM_DRAFT);
  const pocket = y === undefined ? undefined : (cavePocketAt(x, y + SWIM_DRAFT, z) ?? sunbreakFloodPocketAt(x, y + SWIM_DRAFT, z));
  return pocket ? Math.fround(pocket.surface - SWIM_DRAFT) : SWIM_REST_Y;
};

/** The ground under the water a swimmer can stand up on, if any: a beach's slope or the pool's floor. */
/** (Under Palm Cay, the Sunbreak Caves' floor: a sump's funnel, where walkers wade in and swimmers climb out.) */
const groundUnder = (lands: readonly Land[], x: number, z: number): number | undefined => (poolSurfaceAt(x, z) !== undefined ? poolFloorAt(x, z) : (sunbreakWadeFloor(x, z) ?? beachGround(lands, x, z)));

/** In flooded rock: Blackwater Caves or the Sunbreak Caves' flooded level (a roof over the water). */
const inFloodedCave = (x: number, y: number, z: number, pad?: number): boolean => inCave(x, y, z, pad) || inSunbreakFlood(x, y, z, pad);
/** The air pocket over a diver in either, if any. */
const pocketAt = (x: number, y: number, z: number) => cavePocketAt(x, y, z) ?? sunbreakFloodPocketAt(x, y, z);

/** A diver this deep (m below floating, head about a metre under) can't be seen from above or hit by gunfire: water stops bullets within a metre or so. */
export const HIDDEN_DEPTH = 1.2;
export const submerged = (p: PlayerState): boolean => p.mode === MoveMode.Swim && swimDepth(p) > HIDDEN_DEPTH;

/** Breath is kept on a 1/1200 s grid (a tick's loss and gain are whole steps), so snapshots carry it exactly. */
export const quantizeAir = (air: number): number => Math.round(air * 1200) / 1200;

/** On dry land, breath comes back (after a long dive and a climb out). */
export function breathe(p: PlayerState, dt: number): void {
  if (p.air === undefined) {
    if (p.tank !== undefined) stepTank(p, false, 1, true, dt);
    return;
  }
  const air = quantizeAir(Math.min(BREATH, p.air + BREATH_RECOVERY * dt));
  if (air >= BREATH) unset(p, 'air');
  else p.air = air;
}

/** Clears every swim field: back on foot. */
export function resetSwim(p: PlayerState): void {
  unset(p, 'mode');
  unset(p, 'air');
  unset(p, 'surfacing');
  unset(p, 'move');
  unset(p, 'side');
  unset(p, 'push');
}

/** Puts a player in the water, floating at (x, z) (out of a boat, or the end of a vault). */
export function startSwimming(p: PlayerState, x: number, z: number): void {
  const air = p.air;
  resetSwim(p);
  p.mode = MoveMode.Swim;
  if (air !== undefined && air < BREATH) p.air = air;
  p.x = x;
  p.z = z;
  p.y = swimRestY(x, z);
}

/** The camera-relative stick as a world direction and its strength (0..1). */
export function stick(input: InputCommand): { dx: number; dz: number; amount: number } {
  const length = Math.hypot(input.moveX, input.moveZ);
  if (length < 1e-6) return { dx: 0, dz: 0, amount: 0 };
  const scale = 1 / Math.max(1, length);
  const sin = Math.sin(input.yaw);
  const cos = Math.cos(input.yaw);
  const lx = input.moveX * scale;
  const lz = input.moveZ * scale;
  const dx = lx * cos + lz * sin;
  const dz = -lx * sin + lz * cos;
  const amount = Math.hypot(dx, dz);
  return { dx: dx / amount, dz: dz / amount, amount };
}

/** The stick's forward push (back is negative), -1..1, after the same length cap as `stick`. */
function stickForward(input: InputCommand): number {
  return -input.moveZ / Math.max(1, Math.hypot(input.moveX, input.moveZ));
}

/** The stick as a world velocity (fraction of top speed) with its forward part shortened by the view's pitch: swimming steeply down covers less ground. */
function flatten(input: InputCommand, flat: number): [number, number] {
  const scale = 1 / Math.max(1, Math.hypot(input.moveX, input.moveZ));
  const lx = input.moveX * scale;
  const lz = input.moveZ * scale * flat;
  const sin = Math.sin(input.yaw);
  const cos = Math.cos(input.yaw);
  return [lx * cos + lz * sin, -lx * sin + lz * cos];
}

/**
 * On foot: counts a push into the seawall and starts the vault once it's long enough (or on Space).
 * Returns true when the player is vaulting (the caller then skips ordinary walking).
 */
export function tryVault(p: PlayerState, input: InputCommand, world: SwimWorld): boolean {
  const s = stick(input);
  const shore = s.amount > 0.5 ? nearestShore(world.lands, p.x, p.z, VAULT_REACH) : null;
  const pressing = !!shore && shore.land.kind !== 'bridge' && shore.distance <= 0 && s.dx * shore.nx + s.dz * shore.nz > 0.7;
  if (!pressing) {
    unset(p, 'push');
    return false;
  }
  const push = (p.push ?? 0) + 1;
  if (push < PUSH_TICKS && !(input.buttons & Buttons.Rise)) {
    p.push = push;
    return false;
  }
  startVault(p, shore);
  return true;
}

/** Starts a vault over `shore`'s seawall into the water (a push into it, or a jump at it). */
export function startVault(p: PlayerState, shore: ShoreSide): void {
  unset(p, 'push');
  p.mode = MoveMode.Vault;
  p.move = VAULT_TICKS;
  p.side = shore.side;
  p.vx = p.vz = 0;
  p.yaw = Math.atan2(-shore.nx, -shore.nz);
}

/** The shore being vaulted or climbed, found again from where the player is now. */
function shoreFor(p: PlayerState, world: SwimWorld): ShoreSide | null {
  const found = nearestShore(world.lands, p.x, p.z, 3);
  if (found && found.side === p.side) return found;
  // At a corner the nearest side can change partway: keep moving along the side we started on.
  const { nx, nz } = sideNormal(p.side ?? 0);
  return { land: world.lands[0]!, side: p.side ?? 0, nx, nz, distance: found?.distance ?? 0 };
}

const smooth = (t: number): number => {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
};

/** One tick of a vault: up over the parapet and down into the water, moving out from the shore. */
export function stepVault(pid: number, p: PlayerState, world: SwimWorld, dt: number): void {
  const shore = shoreFor(p, world);
  const left = p.move ?? 1;
  const remaining = shore ? VAULT_LANDING - shore.distance : 0;
  const step = remaining / left;
  // Straight out from the wall: its side's normal (a slanting coast's wall, real Miami's, has its own).
  const { nx, nz } = shore ?? sideNormal(p.side ?? 0);
  p.x += nx * step;
  p.z += nz * step;
  const t = 1 - (left - 1) / VAULT_TICKS;
  p.y = t < 0.6 ? VAULT_HEIGHT * Math.sin((Math.PI * t) / 0.6) : SWIM_REST_Y * ((t - 0.6) / 0.4) ** 2;
  p.vx = (nx * step) / dt;
  p.vz = (nz * step) / dt;
  p.move = left - 1;
  if (p.move <= 0) {
    startSwimming(p, p.x, p.z);
    // Carried on by the jump.
    p.vx = nx * 0.8;
    p.vz = nz * 0.8;
  }
  world.physics.placeCharacter(pid, p.x, p.y, p.z);
}

/** The dock ladder a climber out of the water is on (they mount it squarely and only get closer to its middle), or null. */
export const climbingLadder = (p: Pick<PlayerState, 'x' | 'z'>, ladders: readonly DockLadder[]): DockLadder | null => ladderAhead(ladders, p.x, p.z, 2.5, undefined, -CLIMB_LANDING - 0.1);

/** How far through a climb out of the water a climber `left` ticks from the end is (0..1). */
export const climbProgress = (left: number, ladder: boolean): number => 1 - (left - 1) / (ladder ? LADDER_CLIMB_TICKS : CLIMB_TICKS);

/** One tick up a dock ladder: hands on its rails, feet up its treads, then a step in over the deck's edge. */
function stepLadder(pid: number, p: PlayerState, ladder: DockLadder, world: SwimWorld, dt: number): void {
  const left = p.move ?? 1;
  const t = climbProgress(left, true);
  const { nx, nz } = ladder;
  // Onto the ladder's middle and out to arm's length from it, a little each tick, then in over the edge.
  const across = ((p.x - ladder.x) * nz - (p.z - ladder.z) * nx) * 0.8;
  const now = (p.x - ladder.x) * nx + (p.z - ladder.z) * nz;
  const goal = t < LADDER_STEP_IN ? LADDER_STAND_OUT : LADDER_STAND_OUT + (-CLIMB_LANDING - LADDER_STAND_OUT) * smooth((t - LADDER_STEP_IN) / (1 - LADDER_STEP_IN));
  const out = left <= 1 ? goal : now + Math.max(-LADDER_SHIFT, Math.min(LADDER_SHIFT, goal - now));
  const x = Math.fround(ladder.x + nx * out + nz * across);
  const z = Math.fround(ladder.z + nz * out - nx * across);
  p.vx = (x - p.x) / dt;
  p.vz = (z - p.z) / dt;
  p.x = x;
  p.z = z;
  const top = ladder.top ?? 0;
  p.y = Math.fround(SWIM_REST_Y + (top - SWIM_REST_Y) * smooth(t / LADDER_UP));
  p.yaw = Math.atan2(nx, nz);
  p.move = left - 1;
  if (p.move <= 0) {
    const air = p.air;
    resetSwim(p);
    if (air !== undefined && air < BREATH) p.air = air;
    p.y = Math.fround(top);
    p.vx = p.vz = 0;
  }
  world.physics.placeCharacter(pid, p.x, p.y, p.z);
}

/** One tick of a climb out: haul up the seawall face, then step onto the promenade (or up a dock's ladder). */
export function stepClimb(pid: number, p: PlayerState, world: SwimWorld, dt: number): void {
  const ladder = climbingLadder(p, world.ladders);
  if (ladder) return stepLadder(pid, p, ladder, world, dt);
  const shore = shoreFor(p, world);
  const left = p.move ?? 1;
  const t = 1 - (left - 1) / CLIMB_TICKS;
  const { nx, nz } = shore ?? sideNormal(p.side ?? 0);
  // Hands on the parapet first; the step over comes in the second half.
  let step = 0;
  if (t > 0.5 && shore) {
    const remaining = shore.distance + CLIMB_LANDING;
    const ticksLeft = Math.max(1, Math.round(left));
    step = remaining / ticksLeft;
  }
  p.x -= nx * step;
  p.z -= nz * step;
  p.y = t < 0.65 ? SWIM_REST_Y + (CLIMB_TOP - SWIM_REST_Y) * smooth(t / 0.65) : CLIMB_TOP * (1 - (t - 0.65) / 0.35);
  p.vx = (-nx * step) / dt;
  p.vz = (-nz * step) / dt;
  p.move = left - 1;
  if (p.move <= 0) {
    const air = p.air;
    resetSwim(p);
    if (air !== undefined && air < BREATH) p.air = air;
    p.y = 0;
    p.vx = p.vz = 0;
  }
  world.physics.placeCharacter(pid, p.x, p.y, p.z);
}

/**
 * One tick of swimming: stroke across the surface or under it, rise and dive, breathe. Pressing
 * into a seawall at the surface climbs out. Returns nothing; mutates `p`.
 */
export function stepSwim(pid: number, p: PlayerState, input: InputCommand, world: SwimWorld, dt: number): void {
  const s = stick(input);
  const depth = swimDepth(p);
  const atSurface = depth <= UNDERWATER;

  // Swum in to a beach: stand up and wade from here.
  if (atSurface) {
    const ground = groundUnder(world.lands, p.x, p.z);
    // (Within a step of the feet: never up through rock, as from a pocket in the flooded caves to the floor over it.)
    if (ground !== undefined && ground >= swimRestY(p.x, p.z, p.y) + STAND_MARGIN && ground <= p.y + SWIM_DRAFT) {
      const air = p.air;
      resetSwim(p);
      if (air !== undefined && air < BREATH) p.air = air;
      p.y = Math.fround(ground);
      world.physics.placeCharacter(pid, p.x, p.y, p.z);
      return;
    }
  }

  // Climbing out: at the surface, pressing toward a shore that has a promenade behind its wall.
  // Pressing into the wall from under water swims up the face to the surface first.
  let wallRise = false;
  // Swimming squarely at a dock's boarding ladder, at the surface: straight up it.
  const ladder = atSurface && s.amount > 0.5 ? ladderAhead(world.ladders, p.x, p.z, CLIMB_REACH + LADDER_STAND_OUT) : null;
  if (ladder && -(s.dx * ladder.nx + s.dz * ladder.nz) > LADDER_AIM) {
    unset(p, 'push');
    p.mode = MoveMode.Climb;
    p.move = LADDER_CLIMB_TICKS;
    p.side = ladder.nz < 0 ? 0 : ladder.nz > 0 ? 1 : ladder.nx < 0 ? 2 : 3;
    p.vx = p.vz = 0;
    stepClimb(pid, p, world, dt);
    return;
  }
  if (s.amount > 0.5) {
    const shore = nearestShore(world.lands, p.x, p.z, CLIMB_REACH);
    const toward = !!shore && shore.distance > 0 && shore.land.kind !== 'bridge' && -(s.dx * shore.nx + s.dz * shore.nz) > CLIMB_AIM;
    if (toward && !atSurface) {
      wallRise = true;
      unset(p, 'push');
    } else if (toward) {
      const push = (p.push ?? 0) + 1;
      if (push >= PUSH_TICKS || input.buttons & Buttons.Rise) {
        unset(p, 'push');
        p.mode = MoveMode.Climb;
        p.move = CLIMB_TICKS;
        p.side = shore.side;
        p.vx = p.vz = 0;
        p.yaw = Math.atan2(shore.nx, shore.nz);
        stepClimb(pid, p, world, dt);
        return;
      }
      p.push = push;
    } else unset(p, 'push');
  } else unset(p, 'push');

  // Breath.
  let air = p.air ?? BREATH;
  let surfacing = !!p.surfacing;
  if (atSurface && air >= BREATH_TO_DIVE) surfacing = false;
  // In Blackwater Caves there's a roof over the water: out of breath, a diver is carried along the tunnels to air (a
  // mouth or a pocket) instead of up.
  const caveHere = inFloodedCave(p.x, p.y + SWIM_DRAFT, p.z);
  const carry =
    surfacing && caveHere && !atSurface && !pocketAt(p.x, p.y + SWIM_DRAFT, p.z)
      ? inCave(p.x, p.y + SWIM_DRAFT, p.z)
        ? caveCarryTarget(p.x, p.y + SWIM_DRAFT, p.z)
        : sunbreakFloodCarry(p.x, p.y + SWIM_DRAFT, p.z)
      : null;
  const carryDy = carry ? carry.y - (p.y + SWIM_DRAFT) : 0;
  const rise = carry ? Math.max(-1, Math.min(1, carryDy)) : surfacing || wallRise ? 1 : (input.buttons & Buttons.Rise ? 1 : 0) - (input.buttons & Buttons.Dive ? 1 : 0);

  // Under water, forward and back go along the view's pitch as well as its yaw: looking down and pressing forward dives,
  // looking up rises. At the surface the stroke stays flat (C or a downward stroke from under it is how you go under).
  const aim = Math.max(-1.5, Math.min(1.5, input.pitch ?? 0));
  const pitch = !surfacing && !wallRise && !carry && (!atSurface || aim > 0) ? aim : 0;
  // The diver scooter, out and pushed forward, pulls along the view instead of the kick (scooter.ts); not in the pool.
  const thrust = inPool(p) || carry ? 0 : scooterThrust(p, stickForward(input));
  const kick = (input.buttons & Buttons.Sprint && !(input.buttons & Buttons.Dive) ? SWIM_SPRINT : SWIM_SPEED) * (p.scuba ? FIN_BOOST : 1);
  const speed = thrust > 0 ? Math.max(kick, (atSurface && pitch === 0 ? SCOOTER_SURFACE_SPEED : SCOOTER_SPEED) * thrust) : kick;
  const lift = pitch === 0 ? 0 : stickForward(input) * Math.sin(pitch) * speed;

  // Vertical: the swimmer holds whatever depth they leave it at, between the surface and the seabed.
  // In the Beach Club's pool, its own surface and floor.
  const rest = swimRestY(p.x, p.z, p.y);
  const pool = poolSurfaceAt(p.x, p.z) !== undefined;
  // In the caves the floor is the tunnel's (the seabed is the plateau over the roof), where the tunnel has one.
  const caveFloor = world.physics.caveFloorY(p.x, p.z, p.y + ROCK_STEP, PLAYER_RADIUS);
  const bed = caveHere && caveFloor > -Infinity ? -Infinity : seabedY(world.lands, p.x, p.z) + SEABED_CLEARANCE - SWIM_DRAFT;
  // (On a rock the feet rest on its top: a diver holding still floats upright there, and would stand in it otherwise.)
  // In the shipwreck the feet rest on its decks, and the head stops under the deck over it; so in the Arches' tunnel.
  const floor = pool
    ? poolFloorAt(p.x, p.z) + SEABED_CLEARANCE - SWIM_DRAFT
    : Math.max(
        bed,
        caveFloor + WRECK_CLEARANCE,
        rockTopY(world.lands, p.x, p.z) + ROCK_CLEARANCE,
        wreckFloorY(p.x, p.z, p.y + ROCK_STEP, PLAYER_RADIUS) + WRECK_CLEARANCE,
        world.physics.archFloorY(p.x, p.z, p.y + ROCK_STEP, PLAYER_RADIUS) + WRECK_CLEARANCE,
      );
  let y = Math.min(rest, Math.max(floor, p.y + (rise * DIVE_SPEED + lift) * dt));
  if (!pool) {
    const deckhead = Math.min(wreckDeckhead(p.x, p.z, p.y), archDeckhead(world, p.x, p.z, p.y), caveDeckhead(world, p.x, p.z, p.y));
    if (y > deckhead) y = Math.max(deckhead, Math.min(p.y, y));
  }
  // Never up into a hull: at a boat, the head stops under its keel.
  for (const h of world.hulls()) {
    if (!underHull(h, p.x, p.z)) continue;
    const ceiling = h.keel - SWIM_HEIGHT - 0.05;
    if (p.y <= ceiling + 1e-6 && y > ceiling) y = Math.max(p.y, ceiling);
  }
  if (Math.abs(rest - y) < 1e-4) y = rest;
  const under = rest - y > UNDERWATER;
  // On scuba the tank breathes while it has air: breath only comes back. Once it's empty, breath runs down as without one.
  // Out of the water breath comes back first, then the tank refills.
  const tankBreathes = !!p.scuba && tankOf(p) > 0;
  const breathFull = air >= BREATH;
  stepTank(p, under, tankDrain(y), breathFull, dt);
  air = quantizeAir(under && !tankBreathes ? Math.max(0, air - dt) : Math.min(BREATH, air + BREATH_RECOVERY * dt));
  if (air === 0) surfacing = true;

  // Horizontal: like walking, but slower to respond.
  // Shift is also the dive key (Dive and Sprint arrive together), so a sprint stroke needs Sprint without Dive.
  const flat = pitch === 0 ? 1 : Math.cos(pitch);
  const blend = 1 - Math.exp(-(thrust > 0 ? SCOOTER_RESPONSE : SWIM_ACCELERATION) * dt);
  const [gx, gz] = carry ? carryStroke(carry, p) : pitch === 0 ? [s.dx * s.amount, s.dz * s.amount] : flatten(input, flat);
  const vx = p.vx + (gx * speed - p.vx) * blend;
  const vz = p.vz + (gz * speed - p.vz) * blend;
  // A rock on the drop-off's wall standing higher than the swimmer stops them (sliding along it if it can): they swim up
  // and over it. One a little higher than them they ride up onto.
  let [mx, mz] = [vx * dt, vz * dt];
  // So does a cliff in the reef wall: a step in the seabed itself higher than that.
  // Not in the caves, where the "cliff" is the tunnel's way on under the plateau.
  const blocked = (x: number, z: number) => rockBlocks(world.lands, x, z, y) || (!inFloodedCave(x, y + SWIM_DRAFT, z) && cliffBlocks(world.lands, p.x, p.z, x, z, y));
  if (!pool && (mx !== 0 || mz !== 0) && blocked(p.x + mx, p.z + mz)) {
    if (!blocked(p.x + mx, p.z)) mz = 0;
    else if (!blocked(p.x, p.z + mz)) mx = 0;
    else mx = mz = 0;
  }
  if (!pool) y = Math.min(rest, Math.max(y, rockTopY(world.lands, p.x + mx, p.z + mz) + ROCK_CLEARANCE));
  // A coaming, sill or step of the wreck a little higher than the feet: up onto it, if there's headroom there.
  if (!pool) {
    const [tx, tz] = [p.x + mx, p.z + mz];
    const step = Math.max(wreckFloorY(tx, tz, y + ROCK_STEP, PLAYER_RADIUS), world.physics.archFloorY(tx, tz, y + ROCK_STEP, PLAYER_RADIUS), world.physics.caveFloorY(tx, tz, y + ROCK_STEP, PLAYER_RADIUS)) + WRECK_CLEARANCE;
    if (step > y && step <= Math.min(wreckDeckhead(tx, tz, y), archDeckhead(world, tx, tz, y), caveDeckhead(world, tx, tz, y))) y = Math.min(rest, step);
  }
  const resolved = world.physics.moveSwimmer(pid, mx, mz, y);
  p.vx = (resolved.x - p.x) / dt;
  p.vz = (resolved.z - p.z) / dt;
  p.x = resolved.x;
  p.z = resolved.z;
  p.y = y;
  if (Math.hypot(vx, vz) > 0.05) p.yaw = Math.atan2(-vx, -vz);
  if (air < BREATH) p.air = air;
  else unset(p, 'air');
  if (surfacing) p.surfacing = true;
  else unset(p, 'surfacing');
  if (thrust > 0) runMotor(p, thrust);
  else chargeScooter(p, false);
}

/** In the Beach Club's pool (the scooter stays off there). */
const inPool = (p: PlayerState): boolean => poolSurfaceAt(p.x, p.z) !== undefined;



/** The ground under a swimmer at (x, z): the seabed, or a solid rock on the drop-off standing over it (the camera keeps above it). */
export function swimFloor(lands: readonly Land[], x: number, z: number): number {
  return Math.max(seabedY(lands, x, z), rockTopY(lands, x, z));
}

/** The highest the feet of a diver at (x, z) can go before the head meets the wreck's deck over them (Infinity outside the wreck). */
function wreckDeckhead(x: number, z: number, y: number): number {
  return wreckCeilingY(x, z, y + SWIM_HEIGHT - 1e-3, PLAYER_RADIUS) - SWIM_HEIGHT - WRECK_CLEARANCE;
}

/** The highest the feet of a diver at (x, z) can go before the head meets the Arches' stone over them (Infinity away from it). */
function archDeckhead(world: SwimWorld, x: number, z: number, y: number): number {
  return world.physics.archCeilingY(x, z, y + SWIM_HEIGHT * 0.5, PLAYER_RADIUS) - SWIM_HEIGHT - WRECK_CLEARANCE;
}

/** The same under the caves' roof. */
function caveDeckhead(world: SwimWorld, x: number, z: number, y: number): number {
  return world.physics.caveCeilingY(x, z, y + SWIM_HEIGHT * 0.5, PLAYER_RADIUS) - SWIM_HEIGHT - WRECK_CLEARANCE;
}

/** Carried out of the caves out of breath: an easy stroke toward the next node on the way to air (fractions of full speed). */
const CARRY_STROKE = 0.55;
function carryStroke(target: { x: number; z: number }, p: PlayerState): [number, number] {
  const dx = target.x - p.x;
  const dz = target.z - p.z;
  const d = Math.hypot(dx, dz);
  if (d < 0.05) return [0, 0];
  const k = (CARRY_STROKE * Math.min(1, d / 1.5)) / d;
  return [dx * k, dz * k];
}

/** A rock at (x, z) whose top stands more than ROCK_STEP over the floor a swimmer with feet at `y` is held above. */
function rockBlocks(lands: readonly Land[], x: number, z: number, y: number): boolean {
  return rockTopY(lands, x, z) + ROCK_CLEARANCE > y + ROCK_STEP;
}

/** How far ahead (m) a swimmer feels for a cliff, and the steepest rise (rise over run) they're carried up rather than stopped by. */
const CLIFF_PROBE = 0.4;
const CLIFF_SLOPE = 1.4;

/**
 * Moving from (x0, z0) to (x, z), a swimmer with feet at `y` meets a cliff in the reef wall (water.ts strata): the
 * seabed just ahead rises steeper than CLIFF_SLOPE and stands over the feet, or the bed at (x, z) stands more than
 * ROCK_STEP over them. Gentle slopes (the wall's ledges) are ridden up.
 */
function cliffBlocks(lands: readonly Land[], x0: number, z0: number, x: number, z: number, y: number): boolean {
  // Only out on the wall: the shores' slopes (beaches, where a swimmer wades out) are all well inside the plateau.
  if (outsideShelf(x, z) <= 0) return false;
  const lift = SEABED_CLEARANCE - SWIM_DRAFT;
  if (seabedY(lands, x, z) + lift > y + ROCK_STEP) return true;
  const dx = x - x0;
  const dz = z - z0;
  const length = Math.hypot(dx, dz);
  if (length < 1e-6) return false;
  const here = seabedY(lands, x0, z0);
  const ahead = seabedY(lands, x0 + (dx / length) * CLIFF_PROBE, z0 + (dz / length) * CLIFF_PROBE);
  return ahead - here > CLIFF_PROBE * CLIFF_SLOPE && ahead + lift > y + 0.05;
}

function underHull(h: Hull, x: number, z: number): boolean {
  const dx = x - h.x;
  const dz = z - h.z;
  const c = Math.cos(h.yaw);
  const s = Math.sin(h.yaw);
  const right = dx * c - dz * s;
  const back = dx * s + dz * c;
  return Math.abs(right) < h.halfWidth + 0.3 && Math.abs(back) < h.halfLength + 0.3;
}
