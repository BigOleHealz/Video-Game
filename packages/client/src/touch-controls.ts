import { Buttons } from '@game/shared';

/** Stick travel (px) that counts as fully pushed. */
export const STICK_RADIUS = 56;
/** Fraction of the radius ignored around the centre. */
const DEADZONE = 0.12;
/** Below this fraction of full push the character walks; above it, runs. */
const WALK_BELOW = 0.45;
/** Dragging this far past the radius sprints. */
const SPRINT_ABOVE = 1.35;
/** Radians of camera turn per pixel dragged. */
export const LOOK_SENSITIVITY = 0.005;

export interface TouchAxes {
  moveX: number;
  moveZ: number;
  buttons: number;
}

/**
 * Maps a stick displacement (px, screen y down) to input axes and gait buttons.
 * On foot, direction is full length and push distance picks walk, run or sprint.
 * Driving keeps the analog value: horizontal is steering, vertical is throttle (up) or brake and reverse (down).
 */
export function stickToAxes(dx: number, dy: number, driving: boolean, radius = STICK_RADIUS): TouchAxes {
  const dist = Math.hypot(dx, dy);
  const fraction = dist / radius;
  if (fraction < DEADZONE) return { moveX: 0, moveZ: 0, buttons: 0 };
  const dirX = dx / dist;
  const dirY = dy / dist;
  if (driving) {
    const m = Math.min(1, (fraction - DEADZONE) / (1 - DEADZONE));
    return { moveX: dirX * m, moveZ: dirY * m, buttons: 0 };
  }
  const buttons = fraction >= SPRINT_ABOVE ? Buttons.Sprint : fraction < WALK_BELOW ? Buttons.Walk : 0;
  return { moveX: dirX, moveZ: dirY, buttons };
}

/** Touch state written by the on-screen controls and read by InputSampler each tick. */
export class TouchState {
  stickX = 0;
  stickY = 0;
  sprint = false;
  fire = false;
  gas = false;
  brake = false;
  /** The handbrake (DRIFT button), held. */
  handbrake = false;
  /** True while the local player is in a car; set by the game each frame. */
  driving = false;
  /** True while flying an aircraft (and whether it's the jet, and whether it has a gun); set by the game each frame. */
  flying = false;
  jet = false;
  gun = false;
  /** True while driving with a sidearm to shoot out of the window: FIRE shows, and holding it aims and shoots. Set by the game each frame. */
  driveBy = false;
  /** True in a tank's driver seat: FIRE fires the main gun and MG (the scope button) toggles the coax machine gun. Set by the game each frame. */
  tank = false;
  /** True at a HIMARS's wheel: LAY (the scope button) toggles laying its pod and FIRE looses the salvo. Set by the game each frame. */
  himars = false;
  /** Flying a drone (1 camera, 2 bomb, 3 robot dog; 0 not): the stick flies it, RISE and DESCEND climb, BOOST speeds it, FIRE drops the bomb. Set by the game each frame. */
  drone = 0;
  /** Set by the game each frame: something in reach that ENTER does (a car to get into, a bench, a counter). The button shows only then. */
  usable = false;
  /** Keys tapped on screen (the MORE panel's grenade and drones, a drone's way back); the input sampler presses each once. */
  taps: string[] = [];
  /** The weapons carried, for the MORE panel's slot row, and the slot a tap picked (sent once). */
  slots: { slot: number; key: string; name: string; on: boolean; extra?: boolean }[] = [];
  pick: number | undefined;
  /** True at the submarine's controls: RISE and DIVE work its ballast. Set by the game each frame. */
  sub = false;
  /** True at the destroyer's helm: GAS and BRAKE step her engine telegraph, so they read AHEAD and ASTERN. Set by the game each frame. */
  ship = false;
  /** True aboard the destroyer at any station: SEAT moves to her next free one. Set by the game each frame. */
  aboard = false;
  /** True aboard the destroyer at a station other than the helm; `missile` at the missile station. Set by the game each frame. */
  station = false;
  missile = false;
  /** True while the local player is in the water; set by the game each frame. */
  swimming = false;
  /** True while the local player is on a skateboard or bicycle (and which); set by the game each frame. */
  riding = false;
  board = true;
  /** True while flying a wingsuit (shared/wingsuit.ts): the stick is analog, pitch and bank, like a car's. Set by the game each frame. */
  gliding = false;
  /** The jet wing: 1 in a fall where JET lights it, 2 flying it (shared/jet-wing.ts). Set by the game each frame. */
  jetWing = 0;
  /** A dog in reach to stomp on foot: the FLARE button shows as STOMP. Set by the game each frame. */
  stomp = false;
  /** DIVE and RISE, held while swimming (on a ride: SHOVE and OLLIE). */
  dive = false;
  rise = false;
  usePressed = false;
  /** JUMP, on foot: an edge, like ENTER. */
  jumpPressed = false;
  /** CROUCH and PRONE, on foot: edges that toggle the stance. */
  crouchPressed = false;
  /** Wearing the jetpack (set by the game): JUMP reads THRUST, and it and CROUCH are held to climb and let down. */
  jetpack = false;
  jumpHeld = false;
  crouchHeld = false;
  pronePressed = false;
  /** Set by the game each frame: the local player's stance (stance.ts), to light the button that's on. */
  stance = 0;
  reloadPressed = false;
  switchPressed = false;
  /** Flying: the FLARE button went down (a salvo of flares). */
  flarePressed = false;
  /** The BOOM button went down: the C4 detonator. */
  detonatePressed = false;
  /** Set by the game each frame: whether we have C4 out, to show the BOOM button. */
  charges = false;
  /** Set by the game each frame: what the use and fire buttons do here, when not their usual job ('' for usual). */
  useLabel = '';
  fireLabel = '';
  /** Set (e.g. PASS on the basketball court) to show the reload button under that name whatever is held. */
  reloadLabel = '';
  /** Set (e.g. BLOCK on defence on the basketball court) to name the jump button ('' for JUMP). */
  jumpLabel = '';
  /** Set by the game each frame: what's in hand, for the button labels and which buttons show. */
  weapon = { name: '', melee: false, scope: false };
  /** The AIM button (down the sights) is a toggle: holding it would tie up the thumb that aims. `weapon.scope` says the gun has sights. */
  scope = false;
  /** Look deltas accumulated since the last read, in pixels. */
  lookDx = 0;
  lookDy = 0;

  axes(): TouchAxes {
    // A ride steers like a car: the stick's sides turn, up pushes, down brakes.
    const a = stickToAxes(this.stickX, this.stickY, this.driving || this.riding || this.gliding);
    let { moveZ } = a;
    let buttons = a.buttons;
    if (this.flying) {
      // The stick flies (pitch and bank, or the jet's throttle); CLIMB and DESCEND hold, SHOOT fires the gun.
      if (this.rise) buttons |= Buttons.Rise;
      if (this.dive) buttons |= Buttons.Dive;
      if (this.gun && this.fire) buttons |= Buttons.Fire;
      // SPRINT's place holds ROCKETS (or the jet's MISSILE): the right mouse button.
      if (this.gun && this.sprint) buttons |= Buttons.Aim;
    } else if (this.driving) {
      if (this.gas) moveZ = -1;
      if (this.brake) moveZ = 1;
      if (this.handbrake) buttons |= Buttons.Handbrake;
      if (this.sub && this.rise) buttons |= Buttons.Rise;
      if (this.sub && this.dive) buttons |= Buttons.Dive;
      // One thumb at the wheel: holding SHOOT brings the pistol out (aims) and fires; dragging the view aims it.
      if (this.tank) {
        if (this.fire) buttons |= Buttons.Fire;
        if (this.scope) buttons |= Buttons.Aim;
      } else if (this.himars) {
        // LAY is the sights toggle (Input.wantsSights reads `scope`), which raises and lays the pod.
        if (this.fire) buttons |= Buttons.Fire;
      } else if (this.driveBy && this.fire) buttons |= Buttons.Aim | Buttons.Fire;
    } else {
      if (this.sprint) buttons = (buttons & ~Buttons.Walk) | Buttons.Sprint;
      if (this.drone) {
        if (this.rise) buttons |= Buttons.Rise;
        if (this.dive) buttons |= Buttons.Dive;
        if (this.drone >= 2 && this.fire) buttons |= Buttons.Fire;
      } else if (this.riding) {
        if (this.rise) buttons |= Buttons.Rise;
        if (this.board && this.dive) buttons |= Buttons.Dive;
        if (this.board && this.fire) buttons |= Buttons.Fire;
      } else if (this.swimming) {
        if (this.dive) buttons |= Buttons.Dive;
        if (this.rise) buttons |= Buttons.Rise;
      } else {
        if (this.fire) buttons |= Buttons.Fire;
        if (this.jumpPressed) buttons |= Buttons.Jump;
        // On the jetpack THRUST held climbs and CROUCH held lets down, as Space and C held do on a keyboard.
        if (this.jetpack && this.jumpHeld) buttons |= Buttons.Rise;
        if (this.jetpack && this.crouchHeld) buttons |= Buttons.Dive;
        if (this.crouchPressed) buttons |= Buttons.Crouch;
        if (this.pronePressed) buttons |= Buttons.Prone;
      }
    }
    return { moveX: a.moveX, moveZ, buttons };
  }

  /** Pinch zoom since the last call, as a distance multiplier (fingers spreading is below 1). Written by the on-screen controls. */
  zoom = 1;
  takeZoom(): number {
    const z = this.zoom;
    this.zoom = 1;
    return z;
  }

  takeLook(): { dx: number; dy: number } {
    const out = { dx: this.lookDx, dy: this.lookDy };
    this.lookDx = 0;
    this.lookDy = 0;
    return out;
  }

  reset(): void {
    this.stickX = this.stickY = 0;
    this.sprint = this.fire = this.gas = this.brake = this.handbrake = this.scope = this.dive = this.rise = this.jumpHeld = this.crouchHeld = false;
  }
}

/** Phones and tablets: a touchscreen as the primary pointer. `?touch` and `?notouch` override for testing. */
export function detectTouch(search: string): boolean {
  const params = new URLSearchParams(search);
  if (params.has('notouch')) return false;
  if (params.has('touch')) return true;
  return matchMedia('(pointer: coarse)').matches && navigator.maxTouchPoints > 0;
}
