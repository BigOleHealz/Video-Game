import type { StaticBox } from './casino/geometry';
import type { InputCommand } from './input';
import { Buttons, MoveMode, type PlayerState } from './movement';
import type { PhysicsWorld } from './physics';
import { startSwimming, SWIM_DRAFT, SWIM_REST_Y } from './swim';
import { seabedY, WATER_LEVEL } from './water';
import type { Land } from './world/block';

/**
 * The East Quay high-dive: a 7.5 m tower at the north tip of the marina spine (x 70..74, ending at
 * z -450), with its board reaching out over open water to the north. Press Use at the foot of its
 * ladder (the south face) to climb; at the top the player walks out to the end of the board and
 * waits; Use, Space or a push forward jumps. They spring, drop feet first, plunge about two metres
 * under and float back up.
 *
 * It is all scripted on ticks, like the seawall vault, so the client predicts it exactly: MoveMode.Dive
 * with the phase in `side` (DivePhase) and the ticks into the phase in `move`.
 */
export const DIVE_TOWER = { x: 72, z: -448.4, hx: 0.7, hz: 0.7 } as const;
/** Height of the deck (and the board) above the pier. */
export const DIVE_HEIGHT = 7.5;
/** Where a climber stands on the ladder (its south face), and how close to it Use starts the climb. */
export const LADDER_FOOT = { x: DIVE_TOWER.x, z: DIVE_TOWER.z + DIVE_TOWER.hz + 0.35 } as const;
export const LADDER_REACH = 1.1;
/** Where a diver stands at the end of the board, over water 1.8 m beyond the spine's edge. */
export const BOARD_TIP = { x: DIVE_TOWER.x, z: -451.6 } as const;
/** The board's far end, for the client's model. */
export const BOARD_END_Z = -452.1;

export const DivePhase = { Climb: 0, Out: 1, Ready: 2, Jump: 3 } as const;

/** Ticks (30 Hz): 5 s up the ladder (1.5 m/s), 2 s over the top and out along the board, then the spring before the drop. */
export const DIVE_CLIMB_TICKS = 150;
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

/** On foot at the ladder with Use just pressed: starts the climb. Returns true when it did. */
export function tryDive(p: PlayerState, input: InputCommand, lands: readonly Land[]): boolean {
  if (!(input.buttons & Buttons.Use) || p.mode || !hasDiveTower(lands)) return false;
  if (Math.hypot(p.x - LADDER_FOOT.x, p.z - LADDER_FOOT.z) > LADDER_REACH || p.y > 0.5) return false;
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
  p.yaw = 0;
  if (phase === DivePhase.Climb) {
    p.x = LADDER_FOOT.x;
    p.z = LADDER_FOOT.z;
    p.y = (DIVE_HEIGHT * Math.min(tick, DIVE_CLIMB_TICKS)) / DIVE_CLIMB_TICKS;
    advance(p, tick, DIVE_CLIMB_TICKS, DivePhase.Out);
  } else if (phase === DivePhase.Out) {
    const t = Math.min(tick, DIVE_OUT_TICKS) / DIVE_OUT_TICKS;
    p.x = BOARD_TIP.x;
    p.z = LADDER_FOOT.z + (BOARD_TIP.z - LADDER_FOOT.z) * t;
    p.vz = (BOARD_TIP.z - LADDER_FOOT.z) / (DIVE_OUT_TICKS * DT);
    p.y = DIVE_HEIGHT;
    advance(p, tick, DIVE_OUT_TICKS, DivePhase.Ready);
  } else if (phase === DivePhase.Ready) {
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

function advance(p: PlayerState, tick: number, length: number, next: number): void {
  if (tick >= length) {
    p.side = next;
    p.move = 0;
  } else p.move = tick;
}

/** For the client: how far above its feet a diver is drawn (the swim clips put the waterline at the root). */
export const diveLift = (p: Pick<PlayerState, 'y'>): number => (p.y < WATER_LEVEL ? SWIM_DRAFT * Math.min(1, (WATER_LEVEL - p.y) / SWIM_DRAFT) : 0);
