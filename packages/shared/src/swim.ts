import { unset } from './shape';
import type { InputCommand } from './input';
import { Buttons, MoveMode, type PlayerState } from './movement';
import type { PhysicsWorld } from './physics';
import { beachGround, nearestShore, seabedY, SEAWALL_THICKNESS, sideNormal, WATER_LEVEL, type ShoreSide } from './water';
import type { Land } from './world/block';
import { poolFloorAt, poolSurfaceAt } from './pools';

/**
 * Swimming and diving, from the old game's world.js and scuba.js: a swimmer floats with the head
 * out, dives and rises at a steady rate, holds 25 s of breath, gets it back five times as fast at
 * the surface, and once it runs out is carried up whatever they press (nobody drowns). Getting in
 * and out goes over the seawall: push into it for a moment (or press Space) to vault in from the
 * promenade, or to climb out from the water.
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
/** Breast stroke, and a hard crawl (Sprint), m/s. The old game swam at 3.05; real swimmers manage 1 to 2. */
export const SWIM_SPEED = 1.9;
export const SWIM_SPRINT = 3;
/** Rising and diving, m/s. */
export const DIVE_SPEED = 1.8;
/** Seconds of breath, and how many seconds of it come back per second at the surface. */
export const BREATH = 25;
export const BREATH_RECOVERY = 5;
/** Breath needed back before an out-of-breath swimmer may dive again. */
const BREATH_TO_DIVE = 4;
/** Deeper than this (m below floating) is under water: breath runs down. */
export const UNDERWATER = 0.15;
/** The chest stays this far above the seabed. */
const SEABED_CLEARANCE = 0.4;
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
  if (p.y >= swimRestY(p.x, p.z) || groundUnder(lands, p.x, p.z) === undefined) return false;
  const [vx, vz] = [p.vx, p.vz];
  startSwimming(p, p.x, p.z);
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
/** Height a vault clears, and the top of the haul out (just over the parapet). */
const VAULT_HEIGHT = 1;
const CLIMB_TOP = 0.6;

export interface SwimWorld {
  physics: PhysicsWorld;
  lands: readonly Land[];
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
export const swimDepth = (p: PlayerState): number => Math.max(0, swimRestY(p.x, p.z) - p.y);

/**
 * A swimmer's resting height at (x, z): SWIM_DRAFT under the water's surface there, which is the Beach Club pool's
 * inside it and the bay's everywhere else.
 */
export const swimRestY = (x: number, z: number): number => {
  const pool = poolSurfaceAt(x, z);
  return pool === undefined ? SWIM_REST_Y : Math.fround(pool - SWIM_DRAFT);
};

/** The ground under the water a swimmer can stand up on, if any: a beach's slope or the pool's floor. */
const groundUnder = (lands: readonly Land[], x: number, z: number): number | undefined => (poolSurfaceAt(x, z) !== undefined ? poolFloorAt(x, z) : beachGround(lands, x, z));

/** A diver this deep (m below floating, head about a metre under) can't be seen from above or hit by gunfire: water stops bullets within a metre or so. */
export const HIDDEN_DEPTH = 1.2;
export const submerged = (p: PlayerState): boolean => p.mode === MoveMode.Swim && swimDepth(p) > HIDDEN_DEPTH;

/** Breath is kept on a 1/1200 s grid (a tick's loss and gain are whole steps), so snapshots carry it exactly. */
export const quantizeAir = (air: number): number => Math.round(air * 1200) / 1200;

/** On dry land, breath comes back (after a long dive and a climb out). */
export function breathe(p: PlayerState, dt: number): void {
  if (p.air === undefined) return;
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
  const { nx, nz } = sideNormal(p.side ?? 0);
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

/** One tick of a climb out: haul up the seawall face, then step onto the promenade. */
export function stepClimb(pid: number, p: PlayerState, world: SwimWorld, dt: number): void {
  const shore = shoreFor(p, world);
  const left = p.move ?? 1;
  const t = 1 - (left - 1) / CLIMB_TICKS;
  const { nx, nz } = sideNormal(p.side ?? 0);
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
    if (ground !== undefined && ground >= swimRestY(p.x, p.z) + STAND_MARGIN) {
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
  const rise = surfacing || wallRise ? 1 : (input.buttons & Buttons.Rise ? 1 : 0) - (input.buttons & Buttons.Dive ? 1 : 0);

  // Vertical: the swimmer holds whatever depth they leave it at, between the surface and the seabed.
  // In the Beach Club's pool, its own surface and floor.
  const rest = swimRestY(p.x, p.z);
  const pool = poolSurfaceAt(p.x, p.z) !== undefined;
  const floor = (pool ? poolFloorAt(p.x, p.z) : seabedY(world.lands, p.x, p.z)) + SEABED_CLEARANCE - SWIM_DRAFT;
  let y = Math.min(rest, Math.max(floor, p.y + rise * DIVE_SPEED * dt));
  // Never up into a hull: at a boat, the head stops under its keel.
  for (const h of world.hulls()) {
    if (!underHull(h, p.x, p.z)) continue;
    const ceiling = h.keel - SWIM_HEIGHT - 0.05;
    if (p.y <= ceiling + 1e-6 && y > ceiling) y = Math.max(p.y, ceiling);
  }
  if (Math.abs(rest - y) < 1e-4) y = rest;
  const under = rest - y > UNDERWATER;
  // On scuba the tank breathes: air only ever comes back.
  air = quantizeAir(under && !p.scuba ? Math.max(0, air - dt) : Math.min(BREATH, air + BREATH_RECOVERY * dt));
  if (air === 0) surfacing = true;

  // Horizontal: like walking, but slower to respond.
  // Shift is also the dive key (Dive and Sprint arrive together), so a sprint stroke needs Sprint without Dive.
  const speed = input.buttons & Buttons.Sprint && !(input.buttons & Buttons.Dive) ? SWIM_SPRINT : SWIM_SPEED;
  const blend = 1 - Math.exp(-SWIM_ACCELERATION * dt);
  const vx = p.vx + (s.dx * s.amount * speed - p.vx) * blend;
  const vz = p.vz + (s.dz * s.amount * speed - p.vz) * blend;
  const resolved = world.physics.moveSwimmer(pid, vx * dt, vz * dt, y);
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
