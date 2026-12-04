import { DeathCause, NO_WEAPON, TICK_HZ, WEAPONS, type DeathMessage } from '@game/shared';

/**
 * The kill cam (docs/PLAN.md, "Photo mode and kill cam", K1): after you die, the last seconds replay from a low angle
 * behind you, the last of them at half speed, with who did it. It replays what the client was *sent*: the snapshot
 * buffer holds the frames, nothing is simulated again and nothing goes back to the server. This file is the timing and
 * the camera, with no DOM and no Three.js.
 */

/** Seconds of game time replayed, and how many of them run at full speed (the rest at half). */
export const KILL_CAM_SPAN_S = 2.5;
export const KILL_CAM_FULL_S = 1.5;
export const KILL_CAM_SLOW = 0.5;
/** Seconds after the death the replay starts: the MOGGED text shows first, and the snapshot with the killing blow arrives. */
export const KILL_CAM_DELAY_S = 0.4;
/** Real seconds the whole replay takes: it ends just as the respawn (4 s after the death) is due. */
export const KILL_CAM_REAL_S = KILL_CAM_FULL_S + (KILL_CAM_SPAN_S - KILL_CAM_FULL_S) / KILL_CAM_SLOW;
/** Ticks of the aftermath the replay ends on (the body falling), after the notice's tick. */
export const KILL_CAM_AFTER_TICKS = 10;
/** Less history than this (ticks) is not worth a replay (just joined). */
const MIN_SPAN_TICKS = 15;

/** The game time (s into the replay's span) after `real` real seconds of it. */
export function replayGameSeconds(real: number): number {
  if (real <= KILL_CAM_FULL_S) return Math.max(0, real);
  return Math.min(KILL_CAM_SPAN_S, KILL_CAM_FULL_S + (real - KILL_CAM_FULL_S) * KILL_CAM_SLOW);
}

export interface KillCamFrame {
  /** The server tick to draw the world at. */
  tick: number;
  /** 0..1 through the replay (for the camera's move). */
  progress: number;
  /** The replay began this call: the caller holds the snapshot buffer now. */
  started: boolean;
}

export class KillCam {
  private phase: 'off' | 'wait' | 'play' = 'off';
  private info: DeathMessage | null = null;
  private since = 0;
  private startTick = 0;
  private endTick = 0;
  private diedSeen = false;
  private deathTick = 0;
  /** Tests and screenshots: stands the replay still at this progress (0..1), as a slow software renderer can't catch it moving. */
  pinAt: number | null = null;

  /** A death notice came in at `nowMs`, when the newest snapshot was `tick`. The replay starts KILL_CAM_DELAY_S later. */
  begin(info: DeathMessage, nowMs: number, tick: number): void {
    this.deathTick = tick;
    this.phase = 'wait';
    this.info = info;
    this.since = nowMs;
    this.diedSeen = false;
  }

  /** Something is queued or playing. */
  get pending(): boolean {
    return this.phase !== 'off';
  }

  /** Playing now: the world is the replay's. */
  get playing(): boolean {
    return this.phase === 'play';
  }

  get death(): DeathMessage | null {
    return this.info;
  }

  /**
   * Called each frame with the player's health and the buffer's first and last ticks. Returns the replay's frame while it
   * plays, else null. Ends when the span has played, or when the player is back on their feet (the respawn).
   */
  update(nowMs: number, health: number, oldestTick: number, latestTick: number): KillCamFrame | null {
    if (this.phase === 'off') return null;
    if (health <= 0) this.diedSeen = true;
    else if (this.diedSeen && this.pinAt === null) return this.cancel();
    const elapsed = (nowMs - this.since) / 1000 - KILL_CAM_DELAY_S;
    if (this.phase === 'wait') {
      // Wait for the delay, and for the snapshot that shows them dead (so the replay ends on the body, not before the shot).
      if (elapsed < 0 || !this.diedSeen) return null;
      // The replay ends a moment after the death (on the body), however late this frame came.
      this.endTick = Math.min(latestTick, this.deathTick + KILL_CAM_AFTER_TICKS);
      this.startTick = Math.max(oldestTick, this.endTick - Math.round(KILL_CAM_SPAN_S * TICK_HZ));
      if (this.endTick - this.startTick < MIN_SPAN_TICKS) return this.cancel();
      this.phase = 'play';
      this.since = nowMs;
      return { tick: this.startTick, progress: 0, started: true };
    }
    const real = this.pinAt !== null ? this.pinAt * KILL_CAM_REAL_S : (nowMs - this.since) / 1000;
    const tick = this.startTick + replayGameSeconds(real) * TICK_HZ;
    if (tick >= this.endTick) return this.cancel();
    return { tick, progress: Math.min(1, real / KILL_CAM_REAL_S), started: false };
  }

  /** Back to the game (a skip, or the end). Always null, so a caller can return it. */
  cancel(): null {
    this.phase = 'off';
    this.info = null;
    return null;
  }
}

/** The caption: who killed you and with what, or what did. */
export function killCaption(death: DeathMessage): string {
  switch (death.cause) {
    case DeathCause.Player: {
      const raw = death.weapon !== NO_WEAPON ? WEAPONS[death.weapon]?.name : undefined;
      const gun = raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : undefined;
      return `Killed by ${death.name || 'another player'}${gun ? ` · ${gun}` : ''}`;
    }
    case DeathCause.Zombie:
      return 'Killed by the infected';
    case DeathCause.Police:
      return 'Killed by the police';
    case DeathCause.Fall:
      return 'The fall killed you';
    default:
      return 'You died';
  }
}

export interface ShotPoint {
  x: number;
  y: number;
  z: number;
  yaw?: number;
}

export interface KillShot {
  eye: { x: number; y: number; z: number };
  look: { x: number; y: number; z: number };
}

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/**
 * The camera for `progress` (0..1) of the replay: low behind the victim on the side away from the killer, so the killer
 * is in the picture past them, orbiting a little and pushing in. With no killer it sits behind where the victim faced.
 */
export function killCamShot(victim: ShotPoint, killer: ShotPoint | null, progress: number): KillShot {
  const t = Math.max(0, Math.min(1, progress));
  let dx: number;
  let dz: number;
  const kx = killer ? victim.x - killer.x : 0;
  const kz = killer ? victim.z - killer.z : 0;
  const away = Math.hypot(kx, kz);
  if (killer && away > 0.5) {
    dx = kx / away;
    dz = kz / away;
  } else {
    // Behind them: the opposite of the way they face (yaw 0 faces -Z).
    const yaw = victim.yaw ?? 0;
    dx = Math.sin(yaw);
    dz = Math.cos(yaw);
  }
  // A slow orbit over the shot.
  const swing = (t - 0.5) * 0.6;
  const c = Math.cos(swing);
  const s = Math.sin(swing);
  const ox = dx * c - dz * s;
  const oz = dx * s + dz * c;
  const dist = lerp(7, 4.2, t);
  const chest = victim.y + 1.2;
  const look = killer && away > 0.5 ? { x: lerp(victim.x, killer.x, 0.35), y: lerp(chest, killer.y + 1.2, 0.35), z: lerp(victim.z, killer.z, 0.35) } : { x: victim.x, y: chest, z: victim.z };
  return { eye: { x: victim.x + ox * dist, y: victim.y + lerp(2.6, 1.7, t), z: victim.z + oz * dist }, look };
}
