import type { InputCommand } from './input';
import { Buttons, MoveMode, type PlayerState } from './movement';
import { stick } from './swim';
import { clearWing, fallTicks, WING } from './wingsuit';

/**
 * The parachute. Someone falling (fall.ts, MoveMode.Fall) presses Jump (Space, or the touch JUMP button) to open a
 * square canopy. It rides on the fall's own fields so the wire doesn't change: `side` is CHUTE_OPEN while it's open
 * (a fall has no other use for it), and `move` becomes the descent speed in free-fall ticks (speed = move * g / 30),
 * which the canopy eases down to the sink rate instead of counting ticks in the air. It is a pure function of the
 * state and the input, so the client predicts it exactly.
 *
 * Under canopy: WASD steers (camera-relative) up to GLIDE_SPEED, and holding Space flares: it sinks slowly and
 * drifts slowly, for a soft touchdown. A landing under canopy never hurts, whatever the height.
 */
const GRAVITY = 9.81;
const DT = 1 / 30;
/** `side` while the canopy is open. */
export const CHUTE_OPEN = 1;
/** A fall this many ticks old (0.33 s) can deploy: not on the first step off a kerb. */
export const CHUTE_MIN_TICKS = 10;
/** Descent speeds in free-fall ticks: 15 is 4.9 m/s down under a full canopy, 8 is 2.6 m/s flared. */
export const SINK_TICKS = 15;
export const FLARE_TICKS = 8;
/** How fast the canopy sheds speed when it opens, in free-fall ticks per tick (3 g: from terminal speed it is down to the sink rate in under 3 s). */
const OPEN_DECEL = 3;
/** How fast a released flare lets it pick the speed back up (1 g). */
const SPEED_UP = 1;
/** Forward glide, m/s, full stick; halved when flared. */
export const GLIDE_SPEED = 9;
export const FLARE_GLIDE = 0.35;
/** How quickly the horizontal speed follows the stick, per second. */
const STEER_RATE = 1.6;
/** Metres per second of descent for a speed index. */
export const sinkSpeed = (ticks: number): number => ticks * GRAVITY * DT;

export const isChute = (p: Pick<PlayerState, 'mode' | 'side'>): boolean => p.mode === MoveMode.Fall && p.side === CHUTE_OPEN;

/** Whether Jump pressed now would open a canopy: a free fall that has been going a moment, or a wingsuit flight (wingsuit.ts). */
export function canDeploy(p: Pick<PlayerState, 'mode' | 'side' | 'move'>, input: Pick<InputCommand, 'buttons'>): boolean {
  if (p.mode !== MoveMode.Fall || (input.buttons & Buttons.Jump) === 0) return false;
  return p.side === WING || (!p.side && (p.move ?? 0) >= CHUTE_MIN_TICKS);
}

/**
 * Opens the canopy: the fall's speed index carries on, and the canopy takes it down from there. Out of a wingsuit the
 * glide's sink becomes the index, and the canopy brakes the forward speed as it steers.
 */
export function deployChute(p: PlayerState): void {
  if (p.side === WING) {
    p.move = fallTicks(p.vy ?? 0);
    clearWing(p);
  }
  p.side = CHUTE_OPEN;
}

/** Flaring: Space held under canopy. */
export const flaring = (input: Pick<InputCommand, 'buttons'>): boolean => (input.buttons & Buttons.Rise) !== 0;

/**
 * One tick of canopy flight, before the fall places the body: eases the descent toward the sink rate (slower flared),
 * steers the drift from the stick and turns to face where it goes. Returns the metres to drop this tick.
 */
export function stepChute(p: PlayerState, input: Pick<InputCommand, 'moveX' | 'moveZ' | 'yaw' | 'buttons'>, dt: number): number {
  const flare = flaring(input);
  const target = flare ? FLARE_TICKS : SINK_TICKS;
  const now = p.move ?? 0;
  // The canopy sheds speed fast when it opens, and a flare or release moves toward the target at the same pace (a whole number of ticks, so it stays exact on the wire).
  p.move = now > target ? Math.max(target, now - OPEN_DECEL) : Math.min(target, now + SPEED_UP);
  const { dx, dz, amount } = stick({ moveX: input.moveX, moveZ: input.moveZ, yaw: input.yaw } as InputCommand);
  const glide = GLIDE_SPEED * (flare ? FLARE_GLIDE : 1) * amount;
  const k = 1 - Math.exp(-STEER_RATE * dt);
  p.vx += (dx * glide - p.vx) * k;
  p.vz += (dz * glide - p.vz) * k;
  if (Math.hypot(p.vx, p.vz) > 0.8) p.yaw = Math.atan2(-p.vx, -p.vz);
  return sinkSpeed(p.move) * dt;
}
