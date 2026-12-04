import type { Ledge } from './ledge';
import type { InputCommand } from './input';

export interface PlayerState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  /** Facing, radians. 0 looks down -Z. */
  yaw: number;
  /** On foot, swimming, partway over a seawall, jumping, on the high-dive or falling (MoveMode). Missing means walking. */
  mode?: number;
  /** Seconds of breath left (swim.ts). Missing means full. */
  air?: number;
  /** Out of breath: rising to the surface whatever the input, until breath is back. */
  surfacing?: boolean;
  /** Wearing a scuba set (gear.ts): under water the tank breathes while it has air (tank), then breath runs down. */
  scuba?: boolean;
  /** Seconds of air left in the scuba tank (swim.ts SCUBA_TANK). Missing means full; it refills at the surface and on land. */
  tank?: number;
  /** The diver scooter is out (scooter.ts, gear.ts): set by the server while its owner is in the water. */
  scooter?: boolean;
  /** Its battery in ticks of motor (SCOOTER_BATTERY). Missing means full; it stays with the player on land while it charges. */
  battery?: number;
  /** The scooter's motor is turning this tick. */
  motor?: boolean;
  /** Ticks left in a vault into the water or a climb out of it; ticks into the phase on the high-dive. */
  move?: number;
  /** Which side of its land the shore being vaulted or climbed faces (0 north, 1 south, 2 west, 3 east); the high-dive's DivePhase. */
  side?: number;
  /** Ticks spent pressing into a seawall: a short push vaults it, or climbs out over it. */
  push?: number;
  /** On a skateboard or bicycle (ride.ts): the ride's id. Missing on foot. The rest are missing unless riding. */
  ride?: number;
  /** Rolling speed along the travel heading, m/s (never negative), and the bars or the lean, -1..1. */
  speed?: number;
  steer?: number;
  /** Off the ground: rising or falling at `vy` m/s. */
  airborne?: boolean;
  vy?: number;
  /** Rolling tail first (a board's fakie): travelling opposite the way the rider faces. */
  fakie?: boolean;
  /** Grinding a rail: 1 + its index in PARK_RAILS. */
  grind?: number;
  /** A board trick in the air (Trick) and the ticks it has been going. */
  trick?: number;
  trickTicks?: number;
  /** Facing when an ollie popped: the turn in the air is measured from it (at most a half-turn either way). */
  takeoff?: number;
  /** Crouching or prone (stance.ts Stance). Missing means standing. */
  stance?: number;
  /** Ticks left getting down onto the belly or back up off it (stance.ts). Missing when not. */
  stanceTicks?: number;
  /** Climbing or vaulting a ledge (ledge.ts, MoveMode.Ledge): where the move ends. Missing otherwise. */
  ledge?: Ledge;
  /** Flying a wingsuit (wingsuit.ts): the body's held pitch and bank, -1..1. Missing otherwise (its sink rate is `vy`). */
  wingPitch?: number;
  wingBank?: number;
  /** Flying the jet wing (jet-wing.ts): the turbines' throttle in spool steps, and the fuel left in ticks of cruise. Missing otherwise. */
  wingThrottle?: number;
  wingFuel?: number;
  /** Wearing the jetpack (jetpack.ts, gear.ts): Jump lights it. Set by the server from the wearer's gear. */
  jetpack?: boolean;
  /** The pack's fuel in units (JET_FUEL_FULL). Missing means full. */
  jetFuel?: number;
  /** Ticks left of a flinch in flight (hit): the thrust is cut. */
  jetCut?: number;
  /** What the exhaust is doing in flight (JetThrust). Missing when not flying. */
  jetThrust?: number;
}

export const MoveMode = { Walk: 0, Swim: 1, Vault: 2, Climb: 3, Jump: 4, Dive: 5, Fall: 6, Ledge: 7 } as const;

export const WALK_SPEED = 1.6;
export const RUN_SPEED = 3.4;
export const SPRINT_SPEED = 7.14;
/** How quickly velocity reaches its target up to a run, and while aiming or firing, per second. Higher feels snappier. */
const ACCELERATION = 12;

/**
 * On-foot momentum (not aiming). The body has weight: speed builds to a run quickly and to a sprint over about half a
 * second, a stop skids a little, and the direction of travel swings round at a rate that falls with speed, so a
 * sprinter carves a turn instead of pivoting on the spot. Asked to reverse at more than a run, they plant and brake
 * first, facing the way they were going, then turn.
 */
/** m/s² from a run to a sprint. */
export const SPRINT_ACCEL = 7;
/** m/s² slowing down (letting go of the stick, or a slower gait). A sprint stops in about a third of a second. */
export const STOP_DECEL = 22;
/** How fast the direction of travel can swing (rad/s) at a run or slower, and at a full sprint. */
export const TURN_RATE_RUN = 14;
export const TURN_RATE_SPRINT = 3.2;
/** Asked to turn further than this (rad) above a run: plant and brake instead of carving round. */
export const PLANT_ANGLE = 2.1;

/** The turn rate (rad/s) for the speed someone is moving at. */
export function turnRate(speed: number): number {
  const t = Math.max(0, Math.min(1, (speed - RUN_SPEED) / (SPRINT_SPEED - RUN_SPEED)));
  return TURN_RATE_RUN + (TURN_RATE_SPRINT - TURN_RATE_RUN) * t;
}

/**
 * One step of on-foot velocity toward the stick's (tx, tz). Up to a run it eases straight at the target, as it always
 * has (responsive, and it slides along walls without stalling); from there on up it builds at SPRINT_ACCEL. Faster than
 * a run, the momentum rules above take over.
 */
export function stepVelocity(vx: number, vz: number, tx: number, tz: number, dt: number): { vx: number; vz: number } {
  const speed = Math.hypot(vx, vz);
  if (speed <= RUN_SPEED) {
    const blend = 1 - Math.exp(-ACCELERATION * dt);
    let nx = vx + (tx - vx) * blend;
    let nz = vz + (tz - vz) * blend;
    const cap = Math.max(RUN_SPEED, speed + SPRINT_ACCEL * dt);
    const n = Math.hypot(nx, nz);
    if (n > cap) {
      nx *= cap / n;
      nz *= cap / n;
    }
    return { vx: nx, vz: nz };
  }
  const want = Math.hypot(tx, tz);
  let dir = Math.atan2(vz, vx);
  let target = want;
  if (want > 1e-6) {
    const off = wrapAngle(Math.atan2(tz, tx) - dir);
    if (Math.abs(off) > PLANT_ANGLE && speed > RUN_SPEED * 1.1) target = 0;
    else {
      const max = turnRate(speed) * dt;
      dir += Math.max(-max, Math.min(max, off));
    }
  }
  const next = target > speed ? Math.min(target, speed + SPRINT_ACCEL * dt) : Math.max(target, speed - STOP_DECEL * dt);
  return { vx: Math.cos(dir) * next, vz: Math.sin(dir) * next };
}

export const Buttons = {
  Sprint: 1 << 0,
  Walk: 1 << 1,
  /** Edge event: set only on the sample where the use key went down. */
  Use: 1 << 2,
  /** Held while the trigger is down. */
  Fire: 1 << 3,
  /** Edge event, like Use. */
  Reload: 1 << 4,
  /** Edge event: switch to the next weapon. */
  Switch: 1 << 5,
  /** Edge event: switch police heat on or off for yourself. */
  Police: 1 << 6,
  /** Held: the handbrake (Space, or the touch DRIFT button). */
  Handbrake: 1 << 7,
  /** Held: the same key as the handbrake (Space). Swimming, it rises; at a seawall, it vaults or climbs out. */
  Rise: 1 << 7,
  /** Held: dive down while swimming (C, or the touch DIVE button). */
  Dive: 1 << 8,
  /** Edge event: Space or the touch JUMP button went down. On foot it jumps (jump.ts); at the water it vaults in. */
  Jump: 1 << 9,
  /** Held: aiming (right mouse, or the touch SCOPE button). On foot the body faces where the camera aims, as it does while firing. */
  Aim: 1 << 10,
  /** Edge event: C went down. On foot it toggles a crouch (stance.ts); held, C is still Dive in the water. */
  Crouch: 1 << 11,
  /** Edge event: Z (or the touch PRONE button) went down: down onto the belly, or back up. */
  Prone: 1 << 12,
  /**
   * Held: aiming down the sights (right-click toggles it on foot, as does the touch AIM button). Sent with Aim. The view
   * goes through the gun's sights, shots leave from the eye (combat.aimRay) and the walk slows to ADS_SPEED.
   */
  Sights: 1 << 13,
  /** Edge event: X (or the touch FLARE button) went down. Flying, it dispenses a salvo of flares (flares.ts). */
  Flare: 1 << 14,
  /** Edge event: G (or the touch BOOM button) went down: every C4 charge you have out goes off (charges.ts). */
  Detonate: 1 << 15,
} as const;

/** Top speed (m/s) aiming down the sights: a steady walk, so the sights don't bounce about. Sprinting is ignored. */
export const ADS_SPEED = 1.9;

/** Firing or aiming on foot: the body turns to face the aim instead of the direction of travel, so the gun points where the shots go. */
export const FACE_AIM = Buttons.Fire | Buttons.Aim;

const wrapAngle = (a: number): number => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));

export function createPlayerState(x = 0, z = 0): PlayerState {
  return { x, y: 0, z, vx: 0, vz: 0, yaw: 0 };
}

/**
 * Advances one player by one input. Pure and deterministic: the server runs it
 * authoritatively and the client runs the same code to predict itself.
 * M0 moves on a flat plane; collision against the world arrives with Rapier in M1.
 */
export function stepPlayer(state: PlayerState, input: InputCommand, dt: number, speedScale = 1, gait?: number): PlayerState {
  const length = Math.hypot(input.moveX, input.moveZ);
  const scale = length > 1 ? 1 / length : 1;
  // `gait` is a crouch or a crawl's top speed (stance.ts), in place of the walk, run and sprint.
  let speed = speedScale * (gait ?? (input.buttons & Buttons.Sprint ? SPRINT_SPEED : input.buttons & Buttons.Walk ? WALK_SPEED : RUN_SPEED));
  if (input.buttons & Buttons.Sights) speed = Math.min(speed, ADS_SPEED * speedScale);
  // Move input is relative to the camera yaw.
  const sin = Math.sin(input.yaw);
  const cos = Math.cos(input.yaw);
  const localX = input.moveX * scale;
  const localZ = input.moveZ * scale;
  const targetVx = (localX * cos + localZ * sin) * speed;
  const targetVz = (-localX * sin + localZ * cos) * speed;
  // Shots and swings leave along the camera yaw (combat.aimRay), so while firing or aiming the body faces that
  // way too. Facing the direction of travel instead let a strafing player shoot sideways out of their shoulder.
  const aiming = (input.buttons & FACE_AIM) !== 0;
  let vx: number;
  let vz: number;
  if (aiming) {
    const blend = 1 - Math.exp(-ACCELERATION * dt);
    vx = state.vx + (targetVx - state.vx) * blend;
    vz = state.vz + (targetVz - state.vz) * blend;
  } else ({ vx, vz } = stepVelocity(state.vx, state.vz, targetVx, targetVz, dt));
  const moving = Math.hypot(vx, vz) > 0.05;
  return {
    x: state.x + vx * dt,
    y: state.y,
    z: state.z + vz * dt,
    vx,
    vz,
    yaw: aiming ? wrapAngle(input.yaw) : moving ? Math.atan2(-vx, -vz) : state.yaw,
  };
}
