import { isChute, stepChute } from './chute';
import type { InputCommand } from './input';
import { unset } from './shape';
import { MoveMode, type PlayerState } from './movement';
import { SLOPE_DROP, type PhysicsWorld } from './physics';
import { poolFloorAt, poolSurfaceAt } from './pools';
import { startSwimming, SWIM_REST_Y, swimRestY } from './swim';
import { inSunbreakSump } from './world/sunbreak-flood';
import { beachGround, onLandOrWall } from './water';
import { clearWing, flyWing, foldWing, groundImpact, isJetWing, isWing, KD_BODY, RUN_OUT, SOFT_IMPACT, WALL_CRASH } from './wingsuit';
import { JET_WING_PARAMS, jetWingAxes, stepJets } from './jet-wing';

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

/**
 * Thrown (through a windscreen, eject.ts): a plain fall that starts with a vertical speed of its own, `vy`, rising
 * first. It integrates `vy` against gravity instead of counting ticks from rest, and the wire carries `vy` for every
 * plain fall so prediction follows the same arc. Only a throw sets it; every other way into a plain fall leaves it out.
 */
export const isThrown = (p: Pick<PlayerState, 'mode' | 'side' | 'vy'>): boolean => p.mode === MoveMode.Fall && !p.side && p.vy !== undefined;

/** Starts a throw from wherever the body is: falling, with `vy` up (m/s, on the wire's grid). */
export function startThrow(p: PlayerState, vy: number): void {
  p.mode = MoveMode.Fall;
  p.move = 0;
  p.side = 0;
  p.vy = Math.round(vy * 100) / 100 || -0.01;
}

/** A throw turned into a plain fall from rest at the same downward speed (before a canopy, a wingsuit or a jet wing takes over). */
export function endThrow(p: PlayerState): void {
  if (!isThrown(p)) return;
  p.move = Math.max(0, Math.min(MAX_TICK, Math.round(-(p.vy ?? 0) / (GRAVITY * DT))));
  unset(p, 'vy');
}

/** How far someone has dropped `tick` ticks into a fall (free fall, from rest). */
export function fallDistance(tick: number): number {
  const t = Math.min(tick, MAX_TICK) * DT;
  return (GRAVITY * t * t) / 2;
}

/** A walker who's just moved: starts a fall when there's nothing to stand on within a step below. Returns true when it did. */
export function checkFall(pid: number, p: PlayerState, physics: PhysicsWorld): boolean {
  // Standing on a land's ground slab (or in a pit's floor): nowhere to fall to. Over open water that floor is only
  // there for the walk: someone left standing on it (out of a ditched aircraft) drops into the bay and swims.
  if (p.y <= physics.floorAt(p.x, p.z, p.y) + STEP_DOWN && !overOpenWater(pid, p, physics, STEP_DOWN)) return false;
  // On a beach's slope into the water or a bridge's deck: the walk stands people on its profile (physics.slopeAt).
  // (Unless it falls away under them: the edge of a cave's open cut.)
  const slope = physics.slopeAt(p.x, p.z, p.y);
  if (slope !== undefined && slope >= p.y - SLOPE_DROP) return false;
  if (physics.groundBelow(pid, STEP_DOWN) !== null) return false;
  p.mode = MoveMode.Fall;
  unset(p, 'vy');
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

/** A fatal fall from this deep or more (m: about ten storeys) bursts the body, not only splats it. */
export const FALL_GIB_DROP = 30;

/** Damage from landing after a drop of `drop` metres. */
export const fallDamage = (drop: number): number => Math.max(0, (drop - FALL_HARM) * FALL_DAMAGE_PER_M);

/** Where a fall ended: how far they dropped, and whether they came down on the bare floor (0, or a pit's) rather than on something standing. */
export interface Landing {
  drop: number;
  floor: boolean;
  /**
   * A wingsuit flight that ended hard (wingsuit.ts): the impact speed, m/s. Into the ground the flight is over; into a
   * wall the flyer is still falling (a plain free fall now) and may land again later.
   */
  crash?: number;
}

/**
 * Whether (p.x, p.z) is open bay: off every land and its seawall, off the beaches' slopes, with nothing standing
 * within `reach` under the feet (a deck, a pontoon). Vehicles don't count (groundBelow skips them): a floating wreck
 * is never a floor.
 */
function overOpenWater(pid: number, p: PlayerState, physics: PhysicsWorld, reach: number): boolean {
  // A beach's (or Sawgrass Island's marsh bed's) slope well under the feet is water too: someone set down over a deep
  // gator hole (off an airboat, at a spawn) drops in, swims, and stands up where it's shallow, not stands on the surface.
  const beach = beachGround(physics.lands, p.x, p.z);
  return !onLandOrWall(physics.lands, p.x, p.z) && (beach === undefined || beach < p.y - reach - SLOPE_DROP) && physics.groundBelow(pid, reach) === null;
}

/** One tick of falling: across at the speed they left with, down by gravity, landing on whatever is below. Returns the landing on the tick it happens. */
export function stepFall(pid: number, p: PlayerState, physics: PhysicsWorld, dt: number, input?: Pick<InputCommand, 'moveX' | 'moveZ' | 'yaw' | 'buttons' | 'stick'>): Landing | null {
  // Under canopy (chute.ts) the descent follows the canopy's own speed, and the stick steers the drift.
  const chute = isChute(p);
  // In a wingsuit (wingsuit.ts) the glide sets the velocity, up and down included.
  const wing = isWing(p);
  const thrown = isThrown(p);
  const before = p.move ?? 0;
  const tick = before + 1;
  // The jet wing flies on the same step with its own coefficients and the turbines' thrust (jet-wing.ts).
  if (wing && isJetWing(p)) flyWing(p, jetWingAxes(input ?? { moveX: 0, buttons: 0 }), dt, JET_WING_PARAMS, stepJets(p, input ?? { moveZ: 0 }));
  else if (wing) flyWing(p, input ?? { moveX: 0, moveZ: 0 }, dt);
  else if (!chute) {
    // The air slows a body thrown sideways (out of a fast aircraft): little at a run, hard at a jet's speed.
    const k = 1 - Math.min(1, KD_BODY * Math.hypot(p.vx, p.vz) * dt);
    p.vx *= k;
    p.vz *= k;
  }
  // A throw rises and falls on its own vertical speed (on the wire's centimetre grid, so prediction keeps step).
  const vy0 = p.vy ?? 0;
  // Never exactly 0 at the top of the arc: the wire reads a 0 as "not thrown".
  if (thrown) p.vy = Math.round((vy0 - GRAVITY * dt) * 100) / 100 || -0.01;
  const down = thrown ? -(vy0 + (p.vy ?? 0)) * 0.5 * dt : wing ? -(p.vy ?? 0) * dt : chute ? stepChute(p, input ?? { moveX: 0, moveZ: 0, yaw: p.yaw, buttons: 0 }, dt) : fallDistance(tick) - fallDistance(before);
  const [wantX, wantZ] = [p.vx * dt, p.vz * dt];
  const moved = physics.moveAirborne(pid, wantX, wantZ, p.y);
  p.vx = (moved.x - p.x) / dt;
  p.vz = (moved.z - p.z) / dt;
  const lost = Math.hypot(wantX - (moved.x - p.x), wantZ - (moved.z - p.z)) / dt;
  p.x = moved.x;
  p.z = moved.z;
  // Flown (or thrown) into a wall: the flight is over, and they drop down its face.
  if ((wing || thrown) && lost > WALL_CRASH) {
    if (wing) foldWing(p);
    else endThrow(p);
    p.vx *= 0.2;
    p.vz *= 0.2;
    physics.placeCharacter(pid, p.x, p.y, p.z);
    return { drop: 0, floor: false, crash: lost };
  }
  const floor = physics.floorAt(p.x, p.z, p.y);
  if (splashDown(pid, p, physics, down)) return null;
  const drop = down > 0 ? physics.groundBelow(pid, down) : null;
  let landing: Landing | null = null;
  if (drop !== null || p.y - down <= floor) {
    const y = Math.fround(Math.max(floor, drop !== null ? p.y - drop : floor));
    // A canopy lands soft from any height. A wingsuit lands by how fast it meets the ground. A throw lands as a drop from
    // the top of its arc: the height a fall from rest takes to reach the speed it comes down at.
    const fell = thrown ? ((p.vy ?? 0) * (p.vy ?? 0)) / (2 * GRAVITY) : fallDistance(before) + (p.y - y);
    landing = { drop: chute || wing ? 0 : fell, floor: y <= floor };
    if (wing) {
      const speed = Math.hypot(p.vx, p.vz);
      const impact = groundImpact(p.vy ?? 0, speed);
      if (impact > SOFT_IMPACT) landing.crash = impact;
      // Run out (or skid) what's left: no faster than a sprint.
      const keep = speed > RUN_OUT ? RUN_OUT / speed : 1;
      p.vx *= keep;
      p.vz *= keep;
      clearWing(p);
    }
    p.y = y;
    unset(p, 'mode');
    unset(p, 'move');
    unset(p, 'side');
    if (thrown) unset(p, 'vy');
  } else {
    // Still rising under something (a bridge, an awning): the climb stops at it.
    const room = thrown && down < 0 ? physics.headroom(pid, -down) : null;
    if (room !== null) p.vy = Math.min(-0.01, p.vy ?? 0);
    p.y = Math.fround(p.y - (room !== null ? -room : down));
    if (!chute && !wing) p.move = Math.min(tick, MAX_TICK);
  }
  physics.placeCharacter(pid, p.x, p.y, p.z);
  return landing;
}

/**
 * Coming down `down` metres into water this tick: the Beach Club's deep end, or the open bay (off a bridge's parapet,
 * out of the sky). They swim from where they meet it, and the water breaks the fall (no landing). Returns true when it did.
 */
export function splashDown(pid: number, p: PlayerState, physics: PhysicsWorld, down: number): boolean {
  const floor = physics.floorAt(p.x, p.z, p.y);
  // Into the deep end of the Beach Club's pool: swimming from where they meet its swimming depth.
  if (poolSurfaceAt(p.x, p.z) !== undefined && poolFloorAt(p.x, p.z) < swimRestY(p.x, p.z) && p.y - down <= swimRestY(p.x, p.z)) {
    const wing = isWing(p);
    const [vx, vz] = wing ? [p.vx * 0.1, p.vz * 0.1] : [p.vx, p.vz];
    startSwimming(p, p.x, p.z);
    clearWing(p);
    p.vx = vx;
    p.vz = vz;
    physics.placeCharacter(pid, p.x, p.y, p.z);
    // Water breaks the fall: no landing, so no hard-landing knockdown or damage.
    return true;
  }
  // Down a sump's shaft in the Sunbreak Caves: swimming from where they meet the water.
  if (p.y - down <= SWIM_REST_Y && p.y > SWIM_REST_Y - 3 && inSunbreakSump(p.x, p.z)) {
    startSwimming(p, p.x, p.z);
    p.vx *= 0.3;
    p.vz *= 0.3;
    physics.placeCharacter(pid, p.x, p.y, p.z);
    return true;
  }
  // Into the bay (off a bridge's parapet): swimming from where they meet the floor's height, which over open water is
  // only there for the walk. Water breaks the fall.
  if (p.y - down <= floor && overOpenWater(pid, p, physics, down)) {
    const wing = isWing(p);
    const [vx, vz] = [p.vx * (wing ? 0.1 : 0.5), p.vz * (wing ? 0.1 : 0.5)];
    startSwimming(p, p.x, p.z);
    clearWing(p);
    p.vx = vx;
    p.vz = vz;
    physics.placeCharacter(pid, p.x, p.y, p.z);
    return true;
  }
  return false;
}
