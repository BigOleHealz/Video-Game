import type { StaticBox } from './casino/geometry';
import type { InputCommand } from './input';
import { Buttons, MoveMode, type PlayerState } from './movement';
import type { PhysicsWorld } from './physics';
import { startSwimming, stick, SWIM_DRAFT, SWIM_REST_Y } from './swim';
import { seabedY, WATER_LEVEL } from './water';
import type { Land } from './world/block';

/**
 * The East Quay high-dive: a 7.5 m tower at the north tip of the marina spine (x 70..74, ending at
 * z -468), with its board reaching out over open water to the north. Walking or running into its
 * ladder (the south face), facing it, starts the climb (so does Use at its foot); at the top the
 * player steps through the gap in the rail, walks out to the end of the board and waits; Use, Space
 * or a push forward jumps. They spring, drop feet first, plunge about two metres
 * under and float back up.
 *
 * It is all scripted on ticks, like the seawall vault, so the client predicts it exactly: MoveMode.Dive
 * with the phase in `side` (DivePhase) and the ticks into the phase in `move`.
 */
export const DIVE_TOWER = { x: 72, z: -466.4, hx: 0.7, hz: 0.7 } as const;
/** Height of the deck (and the board) above the pier. */
export const DIVE_HEIGHT = 7.5;
/** Where a climber stands on the ladder (its south face), and how close to it Use starts the climb. */
export const LADDER_FOOT = { x: DIVE_TOWER.x, z: DIVE_TOWER.z + DIVE_TOWER.hz + 0.35 } as const;
export const LADDER_REACH = 1.1;
/** The tower's south face, which the ladder stands on. */
export const LADDER_FACE_Z = DIVE_TOWER.z + DIVE_TOWER.hz;
/** The ladder's rungs (for the client's model and the climber's hands and feet): every RUNG_PITCH m from the first, up to under the deck. */
export const RUNG_PITCH = 0.3;
export const RUNG_COUNT = 24;
/** The rungs' plane (just proud of the frame), their half length, and the stiles' tops (handholds over the deck). */
export const LADDER_Z = LADDER_FACE_Z + 0.06;
export const RUNG_HALF = 0.25;
export const STILE_TOP = 8.5;
/**
 * Walking into the ladder grabs it: within this of its centre line (m), this close to the face, pushing
 * into it within ~37 degrees of square on. Brushing past it at an angle, or along the face, doesn't.
 */
const GRAB_HALF = 0.4;
const GRAB_DEPTH = 0.85;
const GRAB_AIM = 0.8;
/** Where the climb ends: through the gap in the rail and on the deck, a step in from its edge. */
export const LADDER_TOP_Z = LADDER_FACE_Z - 0.25;
/** The last stretch of the climb (m) in which the climber comes in over the top onto the deck. */
const TOP_OVER = 0.7;
/** Where a diver stands at the end of the board, over water 1.8 m beyond the spine's edge. */
export const BOARD_TIP = { x: DIVE_TOWER.x, z: -469.6 } as const;
/** The board's far end, for the client's model. */
export const BOARD_END_Z = -470.1;

export const DivePhase = { Climb: 0, Out: 1, Ready: 2, Jump: 3 } as const;

/**
 * Ticks (30 Hz): 6 s up the ladder (1.25 m/s on average, easing on and off it at the ends), 2 s out along the
 * board, then the spring before the drop.
 */
export const DIVE_CLIMB_TICKS = 180;
/** The climb's speed-up off the ground and slow-down onto the deck (ticks). */
const CLIMB_EASE_IN = 12;
const CLIMB_EASE_OUT = 15;
/** Each tick of the mount, this share of the way from where they grabbed it onto the ladder's line (and of the turn to face it). */
const MOUNT_RATE = 0.3;
export const DIVE_OUT_TICKS = 60;
export const DIVE_SPRING_TICKS = 12;
/** Take-off velocity: out along the board and up. */
const LAUNCH_OUT = 2.2;
const LAUNCH_UP = 2.6;
const GRAVITY = 9.81;
/** Under the surface the water stops the diver at this rate (m/s²). */
const WATER_BRAKE = 40;
const DT = 1 / 30;

/** The tower's frame, so walkers on the spine go round it. The deck and board above need none: divers up there are scripted. */
export const DIVE_STATICS: readonly StaticBox[] = [{ x: DIVE_TOWER.x, y: DIVE_HEIGHT / 2, z: DIVE_TOWER.z, hx: DIVE_TOWER.hx, hy: DIVE_HEIGHT / 2, hz: DIVE_TOWER.hz }];

/** The layout has the tower when it has the marina spine it stands on. */
export const hasDiveTower = (lands: readonly Land[]): boolean => lands.some((l) => l.name === 'East Quay spine');

export const isDiving = (p: Pick<PlayerState, 'mode'>): boolean => p.mode === MoveMode.Dive;

/** On foot, walking or running into the ladder squarely, close to it. Pure, for tests and the client. */
export function walkingIntoLadder(p: Pick<PlayerState, 'x' | 'y' | 'z'>, input: InputCommand): boolean {
  if (p.y > 0.5 || Math.abs(p.x - LADDER_FOOT.x) > GRAB_HALF) return false;
  const gap = p.z - LADDER_FACE_Z;
  if (gap < 0 || gap > GRAB_DEPTH) return false;
  const s = stick(input);
  // The ladder faces south: into it is north (-z).
  return s.amount > 0.5 && -s.dz >= GRAB_AIM;
}

/** On foot at the ladder, walking into it (or with Use just pressed): starts the climb. Returns true when it did. */
export function tryDive(p: PlayerState, input: InputCommand, lands: readonly Land[]): boolean {
  if (p.mode || p.ride !== undefined || !hasDiveTower(lands)) return false;
  const use = (input.buttons & Buttons.Use) !== 0 && Math.hypot(p.x - LADDER_FOOT.x, p.z - LADDER_FOOT.z) <= LADDER_REACH && p.y <= 0.5;
  if (!use && !walkingIntoLadder(p, input)) return false;
  p.mode = MoveMode.Dive;
  p.side = DivePhase.Climb;
  p.move = 0;
  p.vx = p.vz = 0;
  return true;
}

/** Seconds into the drop (after the spring) at which the feet reach the water. */
const ENTRY = (LAUNCH_UP + Math.sqrt(LAUNCH_UP * LAUNCH_UP + 2 * GRAVITY * (DIVE_HEIGHT - WATER_LEVEL))) / GRAVITY;
const ENTRY_SPEED = GRAVITY * ENTRY - LAUNCH_UP;
const PLUNGE = ENTRY_SPEED / WATER_BRAKE;
/** How far under the surface the feet go before the water stops them. */
export const PLUNGE_DEPTH = (ENTRY_SPEED * ENTRY_SPEED) / (2 * WATER_BRAKE);

/** The diver's height `t` seconds after leaving the board: the drop, then the braking plunge. */
function dropY(t: number): number {
  if (t <= ENTRY) return DIVE_HEIGHT + LAUNCH_UP * t - (GRAVITY * t * t) / 2;
  const u = Math.min(t - ENTRY, PLUNGE);
  return WATER_LEVEL - ENTRY_SPEED * u + (WATER_BRAKE * u * u) / 2;
}

/** One tick of the dive. Ends in the water, swimming and rising, once the plunge is spent. */
export function stepDive(pid: number, p: PlayerState, input: InputCommand, lands: readonly Land[], physics: PhysicsWorld): void {
  const phase = p.side ?? DivePhase.Climb;
  const tick = (p.move ?? 0) + 1;
  p.vx = p.vz = 0;
  if (phase === DivePhase.Climb) {
    // Onto the ladder's line and turned to face it over the first few ticks, from wherever they grabbed it.
    const y0 = p.y;
    const y = climbHeight(Math.min(tick, DIVE_CLIMB_TICKS));
    p.x = Math.fround(LADDER_FOOT.x + (p.x - LADDER_FOOT.x) * (1 - MOUNT_RATE));
    p.z = Math.fround(climbZ(y) + (p.z - climbZ(y0)) * (1 - MOUNT_RATE));
    p.yaw = Math.fround(p.yaw - wrap(p.yaw) * MOUNT_RATE);
    p.y = y;
    if (tick >= DIVE_CLIMB_TICKS) {
      p.x = LADDER_FOOT.x;
      p.z = LADDER_TOP_Z;
      p.yaw = 0;
    }
    advance(p, tick, DIVE_CLIMB_TICKS, DivePhase.Out);
  } else if (phase === DivePhase.Out) {
    const t = Math.min(tick, DIVE_OUT_TICKS) / DIVE_OUT_TICKS;
    p.yaw = 0;
    p.x = BOARD_TIP.x;
    p.z = LADDER_TOP_Z + (BOARD_TIP.z - LADDER_TOP_Z) * t;
    p.vz = (BOARD_TIP.z - LADDER_TOP_Z) / (DIVE_OUT_TICKS * DT);
    p.y = DIVE_HEIGHT;
    advance(p, tick, DIVE_OUT_TICKS, DivePhase.Ready);
  } else if (phase === DivePhase.Ready) {
    p.yaw = 0;
    p.x = BOARD_TIP.x;
    p.z = BOARD_TIP.z;
    p.y = DIVE_HEIGHT;
    // Forward is north (yaw 0): a push that way on the camera-relative stick, Space, or Use.
    const sin = Math.sin(input.yaw);
    const cos = Math.cos(input.yaw);
    const north = -(-input.moveX * sin + input.moveZ * cos);
    const go = (input.buttons & (Buttons.Use | Buttons.Rise | Buttons.Jump)) !== 0 || north > 0.6;
    p.move = 0;
    if (go) {
      p.side = DivePhase.Jump;
      p.move = 0;
    }
  } else {
    // The spring on the board, then the drop and the plunge.
    p.yaw = 0;
    const t = Math.max(0, tick - DIVE_SPRING_TICKS) * DT;
    p.x = BOARD_TIP.x;
    p.z = BOARD_TIP.z - LAUNCH_OUT * Math.min(t, ENTRY + PLUNGE * 0.5);
    const floor = seabedY(lands, p.x, p.z) + 0.3;
    p.y = Math.max(floor, dropY(t));
    if (t > 0) p.vz = t < ENTRY ? -LAUNCH_OUT : 0;
    p.move = tick;
    if (t >= ENTRY + PLUNGE || p.y <= floor) {
      const y = p.y;
      startSwimming(p, p.x, p.z);
      // Feet as deep as the plunge took them (the swim height is the feet's too), floating back up.
      p.y = Math.min(SWIM_REST_Y, y);
      if (p.y < SWIM_REST_Y) p.surfacing = true;
    }
  }
  physics.placeCharacter(pid, p.x, p.y, p.z);
}

/** The climber's feet `tick` ticks up the ladder: speeding up off the ground, steady, then slowing onto the deck. */
export function climbHeight(tick: number): number {
  const T = DIVE_CLIMB_TICKS;
  const v = DIVE_HEIGHT / (T - CLIMB_EASE_IN / 2 - CLIMB_EASE_OUT / 2);
  const t = Math.max(0, Math.min(T, tick));
  const d = t < CLIMB_EASE_IN ? (v * t * t) / (2 * CLIMB_EASE_IN) : t <= T - CLIMB_EASE_OUT ? v * (t - CLIMB_EASE_IN / 2) : DIVE_HEIGHT - (v * (T - t) ** 2) / (2 * CLIMB_EASE_OUT);
  return Math.fround(Math.min(DIVE_HEIGHT, d));
}

/** How far out from the face the climber hangs at height `y`: the ladder's line, coming in through the rail over the last stretch. */
export function climbZ(y: number): number {
  const t = Math.max(0, Math.min(1, (y - (DIVE_HEIGHT - TOP_OVER)) / TOP_OVER));
  return LADDER_FOOT.z + (LADDER_TOP_Z - LADDER_FOOT.z) * t * t * (3 - 2 * t);
}

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

function advance(p: PlayerState, tick: number, length: number, next: number): void {
  if (tick >= length) {
    p.side = next;
    p.move = 0;
  } else p.move = tick;
}

/** For the client: how far above its feet a diver is drawn (the swim clips put the waterline at the root). */
export const diveLift = (p: Pick<PlayerState, 'y'>): number => (p.y < WATER_LEVEL ? SWIM_DRAFT * Math.min(1, (WATER_LEVEL - p.y) / SWIM_DRAFT) : 0);
