import { drunkStrength, type InputCommand } from '@game/shared';

/**
 * What being drunk does on the drinker's screen and controls (shared/drink.ts holds the level). Everything here is a
 * pure function of the level and the tick or the clock, so it is cheap and testable. No post pass: the camera wobbles,
 * the controls drift, the canvas takes a CSS blur on the tiers that can afford it, and a vignette closes in.
 */

/** Seconds the shown strength takes to catch up with the server's level (a drink hits over a few seconds, not at once). */
export const DRUNK_EASE = 1.6;

/** Eases the shown strength (0..1) toward the level's: call each frame. */
export function easeStrength(shown: number, level: number, dt: number): number {
  const target = drunkStrength(level);
  const next = shown + (target - shown) * (1 - Math.exp(-dt / DRUNK_EASE));
  return Math.abs(next - target) < 0.002 ? target : next;
}

export interface Wobble {
  /** Radians, added to the camera after it has been aimed. */
  roll: number;
  yaw: number;
  pitch: number;
}

/** The camera's drift: a slow roll and nod that grow with the strength, at world time `seconds`. */
export function cameraWobble(s: number, seconds: number): Wobble {
  if (s <= 0) return { roll: 0, yaw: 0, pitch: 0 };
  return {
    roll: s * (0.11 * Math.sin(seconds * 0.55) + 0.03 * Math.sin(seconds * 1.37 + 1)),
    yaw: s * 0.07 * Math.sin(seconds * 0.41 + 2),
    pitch: s * 0.03 * Math.sin(seconds * 0.73),
  };
}

/** The canvas blur in CSS pixels: none until half cut, then up to 2.5 px. */
export function blurPx(s: number): number {
  return Math.round(Math.max(0, s - 0.45) * (2.5 / 0.55) * 4) / 4;
}

/** How far the vignette closes in (0..1 opacity of its dark edge). */
export const vignette = (s: number): number => Math.min(0.9, s * 1.1);

/** A standing body's lean (rad) and extra turn (rad) at `seconds`; `phase` (0..1) keeps two drunks out of step. */
export function bodySway(s: number, phase: number, seconds: number): { lean: number; turn: number } {
  if (s <= 0) return { lean: 0, turn: 0 };
  const t = seconds + phase * 20;
  return { lean: s * (0.1 * Math.sin(t * 0.9) + 0.04 * Math.sin(t * 2.1)), turn: s * 0.18 * Math.sin(t * 0.6 + 1) };
}

/** Walking a drunk line: the input the drinker's controls send. Keeps the steering's lag between calls, per player. */
export class DrunkInput {
  private steer = 0;

  /**
   * Bends one input sample at `tick` for strength `s`. On foot the heading drifts and the step weaves sideways while
   * they move; the aim shakes. At the wheel the steering lags the stick and drifts. A sober (s = 0) sample is returned as is.
   */
  bend(cmd: InputCommand, s: number, tick: number, driving: boolean): InputCommand {
    if (s <= 0) {
      this.steer = cmd.moveX;
      return cmd;
    }
    const aim = { yaw: s * (0.03 * Math.sin(tick * 0.31) + 0.02 * Math.sin(tick * 0.17 + 2)), pitch: s * (0.025 * Math.sin(tick * 0.23 + 1) + 0.015 * Math.sin(tick * 0.41)) };
    if (driving) {
      // The wheel answers late (up to about half a second at the cap), and wanders a little.
      const alpha = 1 - Math.exp(-1 / 30 / Math.max(0.02, 0.5 * s));
      this.steer += (cmd.moveX - this.steer) * alpha;
      const moveX = Math.max(-1, Math.min(1, this.steer + s * 0.3 * Math.sin(tick * 0.05)));
      return { ...cmd, moveX, yaw: cmd.yaw + aim.yaw, pitch: (cmd.pitch ?? 0) + aim.pitch };
    }
    this.steer = cmd.moveX;
    const moving = Math.abs(cmd.moveX) + Math.abs(cmd.moveZ) > 0.05;
    const weave = moving ? s : 0;
    return {
      ...cmd,
      moveX: Math.max(-1, Math.min(1, cmd.moveX + weave * 0.5 * Math.sin(tick * 0.047))),
      yaw: cmd.yaw + aim.yaw + weave * 0.3 * Math.sin(tick * 0.029 + 1),
      pitch: (cmd.pitch ?? 0) + aim.pitch,
    };
  }
}
