/**
 * Looking through a magnified scope (the sniper rifle): the zoom ring, the sway of the reticle, holding your breath to
 * steady it, and the kick of a shot. All client side: they move the aim itself (the yaw and pitch sent to the server),
 * so where the reticle sits when the trigger breaks is where the server's ray goes.
 */

/** How the shooter is set: posture steadies the rifle, moving shakes it. */
export interface Steadiness {
  stance: 'stand' | 'crouch' | 'prone';
  moving: boolean;
  /** Aiming with a thumb on a phone, with no key to hold the breath: the sway is kept small (SWAY_TOUCH). */
  touch?: boolean;
}

/** Sway's size (rad, the larger axis) standing still: about a quarter of a degree, a man-sized target's width at 120 m. */
export const SWAY_RADIUS = 0.0042;
/** Share of the sway left crouched, prone, walking, and with the breath held or run out. */
export const SWAY_CROUCH = 0.6;
export const SWAY_PRONE = 0.28;
export const SWAY_MOVING = 2.2;
export const SWAY_HELD = 0.12;
export const SWAY_WINDED = 2.4;
export const SWAY_TOUCH = 0.45;
/** Seconds of breath you can hold, how long it takes to come back from empty, and how long the shake lasts after running out. */
export const BREATH_HOLD = 4;
export const BREATH_RECOVER = 6;
export const WINDED_TIME = 3;
/** A shot's kick: how far the view jumps up (rad), how quickly (s), and how fast it settles back (time constant, s). */
export const KICK_PITCH = 0.045;
export const KICK_RISE = 0.05;
export const KICK_SETTLE = 0.22;
/**
 * How far the wheel or a pinch must turn (as a log of the zoom factor it asks for) for one step of the ring: a mouse
 * notch (about 100 px, wheelFactor's 0.12) is one step.
 */
const ZOOM_NOTCH = 0.1;
/** How quickly the view eases to a new zoom step (per second). */
const ZOOM_EASE = 14;

/**
 * Where the sway has the aim `t` seconds in, for a sway of `radius`: a slow figure of eight, like a rifle held on a
 * breathing body's pulse, with a slower wander on top so it never quite repeats. Yaw is the wider swing.
 */
export function swayAt(t: number, radius: number): { yaw: number; pitch: number } {
  const yaw = Math.sin(t * 1.9) * 0.7 + Math.sin(t * 0.53 + 1.3) * 0.3;
  const pitch = Math.sin(t * 3.8 + 0.6) * 0.45 + Math.sin(t * 0.71 + 2.1) * 0.25;
  return { yaw: yaw * radius, pitch: pitch * radius };
}

/** The share of SWAY_RADIUS for how the shooter is set and their breath. */
export function swayScale(s: Steadiness, holding: boolean, winded: boolean): number {
  let k = s.stance === 'prone' ? SWAY_PRONE : s.stance === 'crouch' ? SWAY_CROUCH : 1;
  if (s.moving) k *= SWAY_MOVING;
  if (s.touch) k *= SWAY_TOUCH;
  if (winded) k *= SWAY_WINDED;
  else if (holding) k *= SWAY_HELD;
  return k;
}

/** How far up a shot `t` s ago has the view (rad): a fast rise, then a settle back down. */
export function kickAt(t: number): number {
  if (t < 0) return 0;
  if (t < KICK_RISE) return KICK_PITCH * (t / KICK_RISE);
  return KICK_PITCH * Math.exp(-(t - KICK_RISE) / KICK_SETTLE);
}

/** One player's scope: which zoom step it's on, their breath, and what the sway and kick have added to the aim. */
export class Scope {
  /** Index into the gun's zoom steps (0 the widest). */
  step = 0;
  /** The field of view the camera is easing to the step's (degrees). */
  fov = 0;
  /** Seconds of breath left (BREATH_HOLD when full). */
  breath = BREATH_HOLD;
  /** Seconds of shake left after the breath ran out. */
  winded = 0;
  /** Tests and screenshots: no sway at all (the kick still plays). */
  steady = false;
  /** Holding the breath this frame. */
  holding = false;
  /** Sway time: only runs while looking through the scope. */
  private t = 0;
  /** How much of the sway is in (0..1): it grows in as the scope comes up, so it never jumps. */
  private blend = 0;
  /** Seconds since our last shot through this scope. */
  private sinceShot = Infinity;
  /** What sway and kick had added to the aim last frame, taken back before adding this frame's. */
  private yaw = 0;
  private pitch = 0;
  /** Wheel or pinch turned since the last step, as a log of the zoom factor. */
  private turned = 0;

  /** Our shot: the kick plays from now. */
  shot(): void {
    this.sinceShot = 0;
  }

  /**
   * One frame. `zoomBy` is the wheel or pinch's distance multiplier this frame (below 1 asks to come in). Returns the
   * change to add to the aim's yaw and pitch, and the field of view to draw. With `on` false it lets go: the sway and
   * kick ease off the aim and the breath comes back.
   */
  update(dt: number, on: boolean, zooms: readonly number[], zoomBy: number, wantHold: boolean, s: Steadiness): { dYaw: number; dPitch: number; fov: number } {
    if (on) {
      this.turned += Math.log(zoomBy);
      while (this.turned <= -ZOOM_NOTCH) {
        this.step = Math.min(zooms.length - 1, this.step + 1);
        this.turned += ZOOM_NOTCH;
      }
      while (this.turned >= ZOOM_NOTCH) {
        this.step = Math.max(0, this.step - 1);
        this.turned -= ZOOM_NOTCH;
      }
      // Turning on past either end of the ring is lost, so the first turn back always steps.
      if ((this.step === 0 && this.turned > 0) || (this.step >= zooms.length - 1 && this.turned < 0)) this.turned = 0;
    } else this.turned = 0;
    this.step = Math.min(this.step, Math.max(0, zooms.length - 1));
    const target = zooms[this.step] ?? zooms[0] ?? 60;
    this.fov = this.fov > 0 ? this.fov + (target - this.fov) * Math.min(1, dt * ZOOM_EASE) : target;
    if (Math.abs(this.fov - target) < 0.01) this.fov = target;
    // Breath: held while asked and there's some left; running out leaves you winded until it has come back a little.
    this.winded = Math.max(0, this.winded - dt);
    this.holding = on && wantHold && this.winded === 0 && this.breath > 0;
    if (this.holding) {
      this.breath = Math.max(0, this.breath - dt);
      if (this.breath === 0) this.winded = WINDED_TIME;
    } else this.breath = Math.min(BREATH_HOLD, this.breath + (dt * BREATH_HOLD) / BREATH_RECOVER);
    this.sinceShot += dt;
    let yaw: number;
    let pitch: number;
    this.blend = on ? Math.min(1, this.blend + dt / 0.35) : 0;
    if (on) {
      this.t += dt;
      const sway = swayAt(this.t, (this.steady ? 0 : SWAY_RADIUS) * this.blend * swayScale(s, this.holding, this.winded > 0));
      yaw = sway.yaw;
      pitch = sway.pitch + kickAt(this.sinceShot);
    } else {
      // Off the scope: whatever was added eases off over a few frames, no snap.
      const k = Math.exp(-dt * 12);
      yaw = this.yaw * k;
      pitch = this.pitch * k;
    }
    const out = { dYaw: yaw - this.yaw, dPitch: pitch - this.pitch, fov: this.fov };
    this.yaw = yaw;
    this.pitch = pitch;
    return out;
  }

  /** The magnification shown (the usual 60 degree view over the scope's). */
  get magnification(): number {
    return 60 / Math.max(1e-3, this.fov || 60);
  }
}
