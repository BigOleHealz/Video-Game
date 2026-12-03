import { isChute, stepChute } from './chute';
import type { InputCommand } from './input';
import { unset } from './shape';
import { MoveMode, type PlayerState } from './movement';
import type { PhysicsWorld } from './physics';
import { poolFloorAt, poolSurfaceAt } from './pools';
import { startSwimming, swimRestY } from './swim';
import { beachGround, onLandOrWall } from './water';

/**
 * Falling on foot. The walk's character controller only snaps down 0.3 m, so walking off anything higher (a deck's
 * edge, a counter, a wall top, the end of a jump that took off from a ledge) used to leave the player standing on
 * nothing. Now a walker with no ground within STEP_DOWN below them falls: MoveMode.Fall with the ticks in the air in
 * `move`. Their speed carries on (sliding along walls) and the height follows gravity from wherever they left the
 * ground, so the client predicts it from the tick count, like the jump. They land on the first thing below them.
 */
const GRAVITY = 9.81;
const DT = 1 / 30;
/** A drop this deep or less is a step: the walk's ground snap takes it. Anything deeper is a fall. */
export const STEP_DOWN = 0.3;
/** The wire keeps `move` in a byte; past this the fall carries on at the same speed. */
const MAX_TICK = 255;

export const isFalling = (p: Pick<PlayerState, 'mode'>): boolean => p.mode === MoveMode.Fall;

/** How far someone has dropped `tick` ticks into a fall (free fall, from rest). */
export function fallDistance(tick: number): number {
  const t = Math.min(tick, MAX_TICK) * DT;
  return (GRAVITY * t * t) / 2;
}

/** A walker who's just moved: starts a fall when there's nothing to stand on within a step below. Returns true when it did. */
export function checkFall(pid: number, p: PlayerState, physics: PhysicsWorld): boolean {
  // Standing on a land's ground slab (or in a pit's floor): nowhere to fall to. Over open water that floor is only
  // there for the walk: someone left standing on it (out of a ditched aircraft) drops into the bay and swims.
  if (p.y <= physics.floorAt(p.x, p.z) + STEP_DOWN && !overOpenWater(pid, p, physics, STEP_DOWN)) return false;
  // On a beach's slope into the water or a bridge's deck: the walk stands people on its profile (physics.slopeAt).
  if (physics.slopeAt(p.x, p.z) !== undefined) return false;
  if (physics.groundBelow(pid, STEP_DOWN) !== null) return false;
  p.mode = MoveMode.Fall;
  p.move = 0;
  // The wire carries a side for every mode from Vault up; a fall has none.
  p.side = 0;
  return true;
}

/**
 * Hard landings. A drop of HARD_LANDING m or more knocks the faller off their feet (a stumble and a roll on the
 * ragdoll); from FALL_HARM m it hurts, FALL_DAMAGE_PER_M per metre beyond, so about 16 m (five storeys) is lethal.
 * A landing in the bay does neither: the water takes it.
 */
export const HARD_LANDING = 3;
export const FALL_HARM = 4;
export const FALL_DAMAGE_PER_M = 8;

/** Damage from landing after a drop of `drop` metres. */
export const fallDamage = (drop: number): number => Math.max(0, (drop - FALL_HARM) * FALL_DAMAGE_PER_M);

/** Where a fall ended: how far they dropped, and whether they came down on the bare floor (0, or a pit's) rather than on something standing. */
export interface Landing {
  drop: number;
  floor: boolean;
}

/**
 * Whether (p.x, p.z) is open bay: off every land and its seawall, off the beaches' slopes, with nothing standing
 * within `reach` under the feet (a deck, a pontoon). Vehicles don't count (groundBelow skips them): a floating wreck
 * is never a floor.
 */
function overOpenWater(pid: number, p: PlayerState, physics: PhysicsWorld, reach: number): boolean {
  return !onLandOrWall(physics.lands, p.x, p.z) && beachGround(physics.lands, p.x, p.z) === undefined && physics.groundBelow(pid, reach) === null;
}

/** One tick of falling: across at the speed they left with, down by gravity, landing on whatever is below. Returns the landing on the tick it happens. */
export function stepFall(pid: number, p: PlayerState, physics: PhysicsWorld, dt: number, input?: Pick<InputCommand, 'moveX' | 'moveZ' | 'yaw' | 'buttons'>): Landing | null {
  // Under canopy (chute.ts) the descent follows the canopy's own speed, and the stick steers the drift.
  const chute = isChute(p);
  const before = p.move ?? 0;
  const tick = before + 1;
  const down = chute ? stepChute(p, input ?? { moveX: 0, moveZ: 0, yaw: p.yaw, buttons: 0 }, dt) : fallDistance(tick) - fallDistance(before);
  const moved = physics.moveAirborne(pid, p.vx * dt, p.vz * dt, p.y);
  p.vx = (moved.x - p.x) / dt;
  p.vz = (moved.z - p.z) / dt;
  p.x = moved.x;
  p.z = moved.z;
  const floor = physics.floorAt(p.x, p.z);
  if (splashDown(pid, p, physics, down)) return null;
  const drop = physics.groundBelow(pid, down);
  let landing: Landing | null = null;
  if (drop !== null || p.y - down <= floor) {
    const y = Math.fround(Math.max(floor, drop !== null ? p.y - drop : floor));
    // A canopy lands soft from any height.
    landing = { drop: chute ? 0 : fallDistance(before) + (p.y - y), floor: y <= floor };
    p.y = y;
    unset(p, 'mode');
    unset(p, 'move');
    unset(p, 'side');
  } else {
    p.y = Math.fround(p.y - down);
    if (!chute) p.move = Math.min(tick, MAX_TICK);
  }
  physics.placeCharacter(pid, p.x, p.y, p.z);
  return landing;
}

/**
 * Coming down `down` metres into water this tick: the Beach Club's deep end, or the open bay (off a bridge's parapet,
 * out of the sky). They swim from where they meet it, and the water breaks the fall (no landing). Returns true when it did.
 */
export function splashDown(pid: number, p: PlayerState, physics: PhysicsWorld, down: number): boolean {
  const floor = physics.floorAt(p.x, p.z);
  // Into the deep end of the Beach Club's pool: swimming from where they meet its swimming depth.
  if (poolSurfaceAt(p.x, p.z) !== undefined && poolFloorAt(p.x, p.z) < swimRestY(p.x, p.z) && p.y - down <= swimRestY(p.x, p.z)) {
    const [vx, vz] = [p.vx, p.vz];
    startSwimming(p, p.x, p.z);
    p.vx = vx;
    p.vz = vz;
    physics.placeCharacter(pid, p.x, p.y, p.z);
    // Water breaks the fall: no landing, so no hard-landing knockdown or damage.
    return true;
  }
  // Into the bay (off a bridge's parapet): swimming from where they meet the floor's height, which over open water is
  // only there for the walk. Water breaks the fall.
  if (p.y - down <= floor && overOpenWater(pid, p, physics, down)) {
    const [vx, vz] = [p.vx * 0.5, p.vz * 0.5];
    startSwimming(p, p.x, p.z);
    p.vx = vx;
    p.vz = vz;
    physics.placeCharacter(pid, p.x, p.y, p.z);
    return true;
  }
  return false;
}
