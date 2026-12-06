import { Buttons, type InputCommand, TICK_DT, Weapon } from '@game/shared';
import { TouchState } from './touch-controls';
import { wheelFactor } from './camera-zoom';

/**
 * How far the view (and the aim) can pitch, rad, up positive: about 80 degrees each way, so a player
 * can shoot a gull overhead or the ground at their feet. Short of straight up or down, where yaw
 * stops meaning anything. (It was -1.2..0.6: barely 34 degrees up, too little to aim at a rooftop.)
 */
export const PITCH_LIMIT = 1.4;
export const clampPitch = (pitch: number): number => Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, pitch));

/**
 * The jet's stick from the mouse: moving the view up by this many radians (0.0025 rad a pixel, so about 100 px)
 * pulls it all the way. Like a sprung stick it eases back to the centre (this fast, 1/s) unless the mouse keeps
 * pulling, so letting go flies straight on (the jet holds its path with the stick centred).
 */
export const STICK_PER_RAD = 4;
export const STICK_RECENTER = 2.5;

/** The stick after a look movement of `up` rad (mouse up positive) and `dt` s of easing back. Pure, for tests. */
export const stickAfter = (stick: number, up: number, dt: number): number => Math.max(-1, Math.min(1, stick + up * STICK_PER_RAD)) * Math.exp(-STICK_RECENTER * dt);

/**
 * Ticks (30 Hz) the body keeps facing the aim after the trigger is let go: about 0.6 s. Firing turns the body to the
 * aim (movement.ts FACE_AIM); without the hold it whipped back to the direction of travel the moment the trigger
 * came up, and between taps, so a player running one way and shooting another saw her head and chest snap back and
 * forth. The hold is sent as the Aim button, which only turns the body, so the server agrees and nothing else changes.
 */
export const READY_TICKS = 18;

/** The ready hold's ticks left after this sample: refilled while firing, else counting down. */
export const readyHold = (left: number, firing: boolean): number => (firing ? READY_TICKS : Math.max(0, left - 1));

/** Keys that never take the mouse back after leaving the window: letting go, the map, and the modifiers themselves. */
/** The remotes' weapon slots (shared combat.ts Weapon.CameraDrone and BombDrone). */
const DRONE_KEYS = { camera: Weapon.CameraDrone, bomb: Weapon.BombDrone, robot: Weapon.RobotDog } as const;
const NO_RELOCK = new Set(['Escape', 'KeyM', 'MetaLeft', 'MetaRight', 'ControlLeft', 'ControlRight', 'AltLeft', 'AltRight', 'ShiftLeft', 'ShiftRight', 'Tab']);

/** Samples (30 Hz) a camera takes to ease back to the swim heading after a free-look. */
const RECENTRE_SAMPLES = 8;

/** A right-click shorter than this (ms) is a tap that toggles the drive-by aim. */
const TAP_MS = 250;
/** The most a single mouse event moves (px) that's taken as the hand's while aiming the mortar: larger is a glitch. */
export const MAX_MOVEMENT = 250;

/** Keyboard and mouse state. Sampled into an InputCommand at the fixed tick rate. */
export class InputSampler {
  private keys = new Set<string>();
  yaw = 0;
  pitch = -0.25;
  /** Written by the on-screen controls; idle on desktop. */
  readonly touch = new TouchState();
  private seq = 0;
  /** Ticks left of facing the aim after the last shot (readyHold). */
  private ready = 0;
  /** Use was pressed since the last sample (sent once as an edge event). */
  private usePressed = false;
  /** Space went down: a jump on foot, sent once per press (held, Space is still the handbrake and RISE). */
  private jumpPressed = false;
  /** C and Z went down: toggle a crouch, or prone (sent once per press; held, C and Shift are Dive in the water and aircraft). */
  private crouchPressed = false;
  private pronePressed = false;
  private reloadPressed = false;
  private switchPressed = false;
  private flarePressed = false;
  /** G: the C4 detonator (an edge). */
  private detonatePressed = false;
  /** P: switch police heat on or off for yourself. */
  private policePressed = false;
  /** Called when the player presses P (not for the menu's own press). */
  onPolice: (() => void) | null = null;
  /** The photo key (I): opens photo mode, which swallows every key and click while it is on (photo-mode.ts). */
  onPhoto: (() => void) | null = null;
  /** F: which throw weapon to take out next (the one after the one in hand), or undefined for none carried. */
  nextThrowable: (() => number | undefined) | null = null;
  /** Flying a drone: its remote's weapon slot, which Escape sends to come back to the body (null when not flying). */
  droneKey: number | null = null;
  /** Set each frame: the player is under water (not just floating), so Shift is a free-look, not a dive. */
  submerged = false;
  /** Shift was pressed under water and is still held: the camera turns, the swim heading (headYaw, headPitch) stays. */
  private freeLook = false;
  private shiftHeld = false;
  private headYaw = 0;
  private headPitch = 0;
  /** After a free-look, the camera eases back to the heading over a few samples. */
  private recentre = 0;
  /** 1-5: straight to that weapon (sent once). */
  private select: number | undefined;
  /** Tab, held: the weapon selector (weapon-select-ui.ts). Called on the press and the release. */
  onWeaponMenu: ((down: boolean) => void) | null = null;
  /**
   * A number key, 1 to 9 and 0 as 10: what it selects (a weapon, or a seat in a crewed aircraft), or undefined for
   * nothing. The game decides (weapon-select.ts cycleIn on foot, the seat in a Black Hawk, the open menu's column).
   */
  onNumber: ((n: number) => number | undefined) | null = null;
  /** While set, mouse movement goes here instead of turning the view (the weapon selector's flicks). */
  lookSink: ((dx: number, dy: number) => void) | null = null;
  /** Right mouse held. At the wheel it holds the sidearm out of the window (drive-by); on foot the body faces the aim. */
  aiming = false;
  /**
   * At the wheel (or in a gunner seat): a quick right-click tap leaves the drive-by aim on until the next tap, for a
   * trackpad that can't hold one button while pressing another. Cleared by `aimContext` changing.
   */
  aimToggled = false;
  /** When the right button went down at the wheel (ms), to tell a tap from a hold; 0 when it isn't a candidate tap. */
  private rightDownAt = 0;
  private aimContextKey = 0;
  /** Set by the game each frame: the vehicle and seat (0 on foot or dead). A change drops the toggled aim. */
  set aimContext(key: number) {
    if (key === this.aimContextKey) return;
    this.aimContextKey = key;
    this.aimToggled = false;
    this.rightDownAt = 0;
  }
  /**
   * Aiming down the sights, toggled by a right-click on foot (the touch AIM button toggles its own). Only counts while
   * the game says the weapon in hand can be aimed (canSight); losing that lets go of it.
   */
  sightsOn = false;
  /** Set by the game each frame: on foot, alive and holding a gun you can aim down. */
  private sightsAllowed = false;
  get canSight(): boolean {
    return this.sightsAllowed;
  }
  set canSight(on: boolean) {
    this.sightsAllowed = on;
    if (!on) this.sightsOn = this.touch.scope = false;
  }
  /** Set by the game each frame: at the wheel of a HIMARS, where a right-click lays the launcher pod (toggled, as the sights). */
  layingPod = false;
  /** Aiming down the sights this frame. */
  get wantsSights(): boolean {
    return this.sightsAllowed && (this.sightsOn || this.touch.scope);
  }
  /**
   * Set by the game each frame: the mortar is in hand on foot. It never fires from the shoulder: the trigger sets it
   * down instead (sights on, which the server reads as laid), and the right button leaves it alone. Laid, the mouse
   * (or a touch drag) moves the landing spot across the ground (takePan) instead of turning the view, and E, or
   * walking off, picks it back up. Losing it (another weapon, a car) packs it away.
   */
  get mortarMode(): boolean {
    return this.mortarHeld;
  }
  set mortarMode(on: boolean) {
    if (this.mortarHeld && !on) this.packUp();
    this.mortarHeld = on;
  }
  private mortarHeld = false;
  /** Set by the game each frame: C4 is in hand on foot. The right button then sets off every charge we have out (G still does). */
  detonateMode = false;
  /** Set by the game each frame: the laid mortar has finished setting up, so the trigger fires it. */
  mortarReady = false;
  /** The press that set the mortar down: its trigger counts only once it has been let go. */
  private fireLatch = false;
  /** Mouse or touch movement (rad, right and down positive) since takePan(), while the mortar is laid. */
  private panX = 0;
  private panY = 0;
  /** Where the free mouse cursor is (client px), for aiming the mortar while the pointer isn't captured. */
  pointer: { x: number; y: number } | null = null;
  private pointerMoved = false;
  /** The mortar is laid (set down, setting up or ready). */
  get mortarLaid(): boolean {
    return this.mortarHeld && this.wantsSights;
  }
  /** Picks the laid mortar back up. */
  packUp(): void {
    this.sightsOn = this.touch.scope = false;
    this.fireLatch = false;
  }
  /** Sets the carried mortar down (the trigger's press with it on the shoulder). */
  private deploy(): void {
    if (!this.mortarHeld || !this.sightsAllowed || this.mortarLaid) return;
    this.sightsOn = true;
    this.fireLatch = true;
  }
  /** The mortar's pan since the last call. */
  takePan(): { dx: number; dy: number } {
    const pan = { dx: this.panX, dy: this.panY };
    this.panX = this.panY = 0;
    return pan;
  }
  /** Whether the free cursor moved since the last call (clears it). */
  takePointerMoved(): boolean {
    const moved = this.pointerMoved;
    this.pointerMoved = false;
    return moved;
  }
  /** Whether the pointer is captured (mouse look). */
  get captured(): boolean {
    return this.locked;
  }
  /** Shift held: through a sniper scope it holds the breath to steady the reticle (scope.ts). On foot it's otherwise the sprint. */
  get holdingBreath(): boolean {
    return this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
  }
  /** Look speed multiplier: the game lowers it while zoomed through a scope so aim stays steady. */
  lookScale = 1;
  /**
   * Set by the game each frame: flying the jet on its wings (or rolling down the runway). The mouse's vertical
   * movement is then the stick, not the view's pitch (the game points the camera along the jet instead).
   */
  stickMode = false;
  /** The jet's stick, -1 push .. 1 pull, before this sample's easing back (stickAfter). */
  stick = 0;
  /** Tests and screenshots: the stick held here instead of the mouse's (null: the mouse). */
  stickHold: number | null = null;
  /** Mouse or touch movement up (rad) since the last sample, for the stick. */
  private stickUp = 0;
  /** The right mouse held, or the touch AIM toggle on: at the wheel, the drive-by's aim. */
  get wantsScope(): boolean {
    return this.aiming || this.aimToggled || this.touch.scope;
  }
  /** The left mouse held or the touch fire button down (an aircraft's gun). */
  get firing(): boolean {
    return this.keys.has('Mouse0') || this.touch.fire;
  }
  /** The server tick other players are drawn at; sent so the server can rewind them for hits. Set by the game each frame. */
  viewTick = 0;
  /** Camera zoom asked for since takeZoom(): the wheel, a trackpad scroll or pinch (a multiplier on the distance; 1 = none). */
  private zoomBy = 1;
  /** Safari's trackpad pinch reports a running scale: the last one seen. */
  private gestureScale = 1;
  /** The player moved the view (mouse or touch drag) since takeLooked() was last called. */
  private looked = false;
  /**
   * The mouse was captured when the window lost focus (switching apps, a screenshot), so the game takes it back on the
   * first click or key press after the player returns. Not set when the player let go on purpose (Esc, the map, a seat).
   */
  private relock = false;
  /** When the pointer was last released (ms, performance.now()), to tell a release caused by leaving the window. */
  private unlockedAt = -Infinity;
  /** The window lost focus with the pointer held: the release that follows is the browser's, not the player's. */
  private leftLocked = false;
  /**
   * Set by the game while the mouse should stay free (the map, a casino seat): coming back then doesn't take it.
   */
  freeMouse = false;
  /** With the pointer free (seated at a casino table), dragging with a button held looks around. */
  dragLook = false;
  private dragging = false;
  /** The click that brings the window back to the front can't capture the pointer (Chrome refuses it): retry once. */
  private retryTimer = 0;
  /** When a click or key press last asked for the pointer (ms), so a refusal right after it is retried once. */
  private askedAt = -Infinity;

  constructor(private readonly target: HTMLElement) {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    document.addEventListener('visibilitychange', this.onVisibility);
    document.addEventListener('pointerlockchange', this.onLockChange);
    document.addEventListener('pointerlockerror', this.onLockError);
    target.addEventListener('click', this.onClick);
    target.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    document.addEventListener('mousemove', this.onMouseMove);
    target.addEventListener('contextmenu', this.onContextMenu);
    // Scroll and pinch zoom the camera. Not passive: they must not scroll or zoom the page.
    target.addEventListener('wheel', this.onWheel, { passive: false });
    target.addEventListener('gesturestart', this.onGestureStart as EventListener);
    target.addEventListener('gesturechange', this.onGestureChange as EventListener);
  }

  /** The camera zoom asked for since the last call (a distance multiplier, 1 for none), wheel and touch pinch together. */
  takeZoom(): number {
    const z = this.zoomBy * this.touch.takeZoom();
    this.zoomBy = 1;
    return z;
  }

  sample(): InputCommand {
    // Keys tapped on screen go down and up at once: the edge is all the game reads of them.
    for (const code of this.touch.taps.splice(0)) {
      this.press(code, true);
      this.press(code, false);
    }
    if (this.touch.pick !== undefined) {
      this.select = this.touch.pick;
      this.touch.pick = undefined;
    }
    const k = this.keys;
    const t = this.touch.axes();
    const clamp = (v: number): number => Math.max(-1, Math.min(1, v));
    const moveX = clamp((k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0) + t.moveX);
    const moveZ = clamp((k.has('KeyS') ? 1 : 0) - (k.has('KeyW') ? 1 : 0) + t.moveZ);
    // The mortar: the touch fire button sets it down too; walking off, jumping or Use picks it up.
    const triggerHeld = k.has('Mouse0') || this.touch.fire;
    if (this.mortarHeld) {
      if (!this.mortarLaid && this.touch.fire) this.deploy();
      else if (this.mortarLaid && (moveX !== 0 || moveZ !== 0 || this.jumpPressed || this.touch.jumpPressed || this.usePressed || this.touch.usePressed)) {
        this.packUp();
        this.usePressed = this.touch.usePressed = false;
      }
    }
    if (!triggerHeld) this.fireLatch = false;
    // Under water, Shift held (pressed while already under) turns only the camera: the swimmer keeps the heading they had.
    const shift = k.has('ShiftLeft');
    if (shift !== this.shiftHeld) {
      this.shiftHeld = shift;
      if (shift && this.submerged) {
        this.freeLook = true;
        this.recentre = 0;
        this.headYaw = this.yaw;
        this.headPitch = this.pitch;
      } else if (!shift && this.freeLook) {
        this.freeLook = false;
        this.recentre = RECENTRE_SAMPLES;
      }
    }
    let buttons =
      (k.has('ShiftLeft') ? Buttons.Sprint : 0) |
      (k.has('AltLeft') ? Buttons.Walk : 0) |
      (k.has('Mouse0') ? Buttons.Fire : 0) |
      (this.wantsScope || this.wantsSights ? Buttons.Aim : 0) |
      (this.wantsSights ? Buttons.Sights : 0) |
      (k.has('Space') ? Buttons.Handbrake : 0) |
      // Shift and C both go down: in the water and in aircraft (Dive is their descend); on foot Shift is still the sprint.
      // Flying a drone, Shift is only its boost (C still lets it down).
      (k.has('KeyC') || (k.has('ShiftLeft') && this.droneKey === null) ? Buttons.Dive : 0) |
      (this.reloadPressed || this.touch.reloadPressed ? Buttons.Reload : 0) |
      (this.switchPressed || this.touch.switchPressed ? Buttons.Switch : 0) |
      (this.flarePressed || this.touch.flarePressed ? Buttons.Flare : 0) |
      (this.detonatePressed || this.touch.detonatePressed ? Buttons.Detonate : 0) |
      (this.policePressed ? Buttons.Police : 0) |
      t.buttons |
      (this.usePressed || this.touch.usePressed ? Buttons.Use : 0) |
      (this.jumpPressed || this.touch.jumpPressed ? Buttons.Jump : 0) |
      (this.crouchPressed || this.touch.crouchPressed ? Buttons.Crouch : 0) |
      (this.pronePressed || this.touch.pronePressed ? Buttons.Prone : 0);
    if (this.freeLook) buttons &= ~(Buttons.Sprint | (k.has('KeyC') ? 0 : Buttons.Dive));
    // Down the sights you walk: no sprinting (a sprint would also stand you up out of a crouch).
    if (buttons & Buttons.Sights) buttons &= ~Buttons.Sprint;
    // The mortar fires only laid and set up, and not on the press that set it down.
    if (this.mortarHeld && (!this.mortarLaid || !this.mortarReady || this.fireLatch)) buttons &= ~Buttons.Fire;
    // Laid, the crew kneels by the tube: no crouch or prone toggles.
    if (this.mortarLaid) buttons &= ~(Buttons.Crouch | Buttons.Prone | Buttons.Sprint);
    // On foot only: at the wheel Aim brings the sidearm out of the window, so a click there must not hold it out.
    this.ready = this.touch.driving ? 0 : readyHold(this.ready, (buttons & Buttons.Fire) !== 0);
    if (this.ready > 0) buttons |= Buttons.Aim;
    const select = this.select;
    this.usePressed = this.reloadPressed = this.switchPressed = this.flarePressed = this.detonatePressed = this.policePressed = this.jumpPressed = this.crouchPressed = this.pronePressed = false;
    this.select = undefined;
    this.touch.usePressed = this.touch.reloadPressed = this.touch.switchPressed = this.touch.flarePressed = this.touch.detonatePressed = this.touch.jumpPressed = this.touch.crouchPressed = this.touch.pronePressed = false;
    const look = this.touch.takeLook();
    if (this.mortarLaid) {
      // A drag moves the mortar's landing spot, not the view.
      this.panX += look.dx;
      this.panY += look.dy;
      look.dx = look.dy = 0;
    }
    if (look.dx !== 0 || (look.dy !== 0 && !this.stickMode)) this.looked = true;
    this.yaw -= look.dx * this.lookScale;
    if (this.stickMode) this.stickUp -= look.dy * this.lookScale;
    else this.pitch = clampPitch(this.pitch - look.dy * this.lookScale);
    this.stick = !this.stickMode ? 0 : this.stickHold ?? stickAfter(this.stick, this.stickUp, 0);
    this.stickUp = 0;
    this.seq = (this.seq + 1) >>> 0;
    let [aimYaw, aimPitch] = [this.yaw, this.pitch];
    if (this.freeLook) [aimYaw, aimPitch] = [this.headYaw, this.headPitch];
    else if (this.recentre > 0) {
      // Easing the camera back to the swim heading; a touch of the mouse ends it.
      if (look.dx !== 0 || look.dy !== 0 || !this.submerged) this.recentre = 0;
      else {
        const k = 1 / this.recentre--;
        this.yaw += Math.atan2(Math.sin(this.headYaw - this.yaw), Math.cos(this.headYaw - this.yaw)) * k;
        this.pitch += (this.headPitch - this.pitch) * k;
        [aimYaw, aimPitch] = [this.headYaw, this.headPitch];
      }
    }
    const cmd: InputCommand = { seq: this.seq, moveX, moveZ, yaw: aimYaw, pitch: aimPitch, view: this.viewTick, buttons };
    if (this.stick !== 0) cmd.stick = this.stick;
    // Sprung: it eases back towards the centre before the next sample.
    this.stick = stickAfter(this.stick, 0, TICK_DT);
    if (select !== undefined) cmd.select = select;
    return cmd;
  }

  /** Presses the police switch once (the settings menu's toggle; the P key does the same). */
  pressPolice(): void {
    this.policePressed = true;
  }

  /** Counts as the player moving the view (debug and tests aiming the camera). */
  noteLook(): void {
    this.looked = true;
  }

  /** Whether the player moved the view since the last call (clears it). */
  takeLooked(): boolean {
    const looked = this.looked;
    this.looked = false;
    return looked;
  }

  /** For tests: hold a key without a real keyboard. 'Mouse0' is the trigger. */
  press(code: string, down: boolean): void {
    if (down && !this.keys.has(code)) {
      if (code === 'KeyE') {
        // E with the mortar laid picks it up (and doesn't also get into a car beside it).
        if (this.mortarLaid) this.packUp();
        else this.usePressed = true;
      }
      if (code === 'Mouse0') this.deploy();
      if (code === 'Space') this.jumpPressed = true;
      if (code === 'KeyC') this.crouchPressed = true;
      if (code === 'KeyZ') this.pronePressed = true;
      if (code === 'KeyR') this.reloadPressed = true;
      if (code === 'KeyQ') this.switchPressed = true;
      if (code === 'Tab') this.onWeaponMenu?.(true);
      if (code === 'KeyX') this.flarePressed = true;
      if (code === 'KeyG') this.detonatePressed = true;
      if (code === 'Mouse2') this.rightDown();
      if (code === 'KeyI') this.onPhoto?.();
      if (code === 'KeyP') {
        this.policePressed = true;
        this.onPolice?.();
      }
      // F: a throw weapon, the grenade first, then the Molotov (the game says which comes next).
      if (code === 'KeyF') {
        const next = this.nextThrowable?.();
        if (next !== undefined) this.select = next;
      }
      // The number row: a weapon column (press again to cycle through it), or a seat in a crewed aircraft.
      const digit = /^Digit([0-9])$/.exec(code);
      if (digit) {
        const pick = this.onNumber?.(Number(digit[1]) || 10);
        if (pick !== undefined) this.select = pick;
      }
      // J and K: the camera drone and the bomb drone (up from the remote, and back to the body on the same key).
      if (code === 'KeyJ') this.select = DRONE_KEYS.camera;
      if (code === 'KeyK') this.select = DRONE_KEYS.bomb;
      // L: the robot dog (walked out from the remote, and back to the body on the same key).
      if (code === 'KeyL') this.select = DRONE_KEYS.robot;
      // Escape while flying one comes back to the body too.
      if (code === 'Escape' && this.droneKey !== null) this.select = this.droneKey;
    }
    if (!down && code === 'Mouse2') this.rightUp();
    if (!down && code === 'Tab' && this.keys.has('Tab')) this.onWeaponMenu?.(false);
    if (down) this.keys.add(code);
    else this.keys.delete(code);
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    document.removeEventListener('visibilitychange', this.onVisibility);
    document.removeEventListener('pointerlockchange', this.onLockChange);
    document.removeEventListener('pointerlockerror', this.onLockError);
    clearTimeout(this.retryTimer);
    this.target.removeEventListener('click', this.onClick);
    this.target.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('mouseup', this.onMouseUp);
    document.removeEventListener('mousemove', this.onMouseMove);
    this.target.removeEventListener('contextmenu', this.onContextMenu);
    this.target.removeEventListener('wheel', this.onWheel);
    this.target.removeEventListener('gesturestart', this.onGestureStart as EventListener);
    this.target.removeEventListener('gesturechange', this.onGestureChange as EventListener);
  }

  /** Mouse wheel, trackpad two-finger scroll, and a trackpad pinch (which Chrome sends as ctrl+wheel). */
  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    this.zoomBy *= wheelFactor(e.deltaY, e.deltaMode, e.ctrlKey);
  };
  private onGestureStart = (e: Event): void => {
    e.preventDefault();
    this.gestureScale = 1;
  };
  /** Safari's pinch: spreading the fingers (scale up) comes in, so the distance scales by the inverse. */
  private onGestureChange = (e: Event): void => {
    e.preventDefault();
    const scale = (e as Event & { scale?: number }).scale;
    if (!scale || !(scale > 0)) return;
    this.zoomBy *= this.gestureScale / scale;
    this.gestureScale = scale;
  }

  private get locked(): boolean {
    return document.pointerLockElement === this.target;
  }

  /** Takes the pointer back (photo mode, after the cursor was let go to reach its buttons). Needs a user gesture. */
  grabPointer(): void {
    this.lock();
  }

  /** Asks for the pointer. Needs a user gesture; a refusal (no focus yet, too soon after Esc) is not an error. */
  private lock(retry = false): void {
    if (!retry) this.askedAt = performance.now();
    try {
      const pending = this.target.requestPointerLock?.() as Promise<void> | undefined;
      void pending?.catch?.(() => undefined);
    } catch { /* older browsers throw instead of rejecting */ }
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    // Space is the handbrake: don't let it scroll the page or press a focused button. Tab is the weapon selector, not
    // the browser's focus.
    if (e.code === 'Space' || (e.code === 'Tab' && !e.metaKey && !e.altKey && !e.ctrlKey)) e.preventDefault();
    // Back from another window: the first key press takes the mouse back too, so look and fire work again at once.
    // Not on Esc or M (letting go, the map) or a shortcut with a modifier (Cmd+Tab back in).
    if (this.relock && !this.freeMouse && !this.locked && !NO_RELOCK.has(e.code) && !e.metaKey && !e.ctrlKey && !e.altKey) this.lock();
    if (e.repeat) return;
    this.press(e.code, true);
  };
  /** The right button aims, so it never opens the browser's menu over the game. */
  private onContextMenu = (e: Event): void => e.preventDefault();
  private onKeyUp = (e: KeyboardEvent): void => {
    if (e.code === 'Tab' && this.keys.has('Tab')) this.onWeaponMenu?.(false);
    this.keys.delete(e.code);
    // macOS sends no keyup for keys released while Cmd is down (Cmd+Shift+4, Cmd+Tab): drop everything with it, or
    // a key the browser never saw come up stays held for good.
    if (e.code === 'MetaLeft' || e.code === 'MetaRight') this.releaseAll();
  };
  /** Lets go of every held key and button (photo mode too, on the way in and out: it swallows the key-ups). */
  releaseAll(): void {
    if (this.keys.has('Tab')) this.onWeaponMenu?.(false);
    this.keys.clear();
    this.aiming = false;
    this.aimToggled = false;
    this.rightDownAt = 0;
    this.sightsOn = false;
  }
  private onBlur = (): void => {
    this.releaseAll();
    // Leaving the window drops the pointer (just before or after this event): take it back on return.
    if (this.locked) this.leftLocked = true;
    if (this.locked || performance.now() - this.unlockedAt < 500) this.relock = true;
  };
  private onVisibility = (): void => {
    if (document.hidden) this.releaseAll();
  };
  private onLockChange = (): void => {
    if (this.locked) {
      this.relock = this.leftLocked = false;
      clearTimeout(this.retryTimer);
      return;
    }
    this.unlockedAt = performance.now();
    // Let go while the window still has focus: on purpose (Esc, the map, the casino seat), so leave it free.
    // A release from leaving the window comes with the focus gone, or after a blur that found the pointer held (on a
    // busy page this event can trail the blur by a while), or just before a blur (see onBlur).
    this.relock = !document.hasFocus() || this.leftLocked;
    this.leftLocked = false;
    // Whatever was held when the pointer went is released (its mouseup may never come).
    this.keys.delete('Mouse0');
    this.aiming = false;
    this.rightDownAt = 0;
  };
  private onLockError = (): void => {
    // Typically the click that brought the window back: focus arrives a moment later, and the click still counts as a
    // gesture for a few seconds, so ask again shortly.
    clearTimeout(this.retryTimer);
    if (performance.now() - this.askedAt > 1000) return;
    this.askedAt = -Infinity; // once: a second refusal stands
    this.retryTimer = window.setTimeout(() => {
      if (!this.locked && !this.freeMouse && document.hasFocus()) this.lock(true);
    }, 150);
  };
  private onClick = (e: MouseEvent): void => {
    // Touch screens have no pointer lock (and iOS Safari lacks the API).
    if ((e as PointerEvent).pointerType === 'touch') return;
    // Seated at a casino table a click on the scene ends a drag-look, and the pointer stays free for the panel's buttons.
    if (this.dragLook) return;
    this.lock();
  };
  /**
   * The trigger only works with the pointer locked, so the click that locks it doesn't also fire. Except a laid,
   * set-up mortar: with the pointer free its ring follows the cursor, so a click on the spot fires there (it used to
   * only take the pointer back, and the first click silently did nothing).
   */
  private onMouseDown = (e: MouseEvent): void => {
    // A drag that starts on the scene, not on a button or panel, turns the view.
    if (!this.locked && this.dragLook && !(e.target instanceof Element && e.target.closest('button, input, a'))) this.dragging = true;
    if (e.button === 0 && (this.locked || (this.mortarLaid && this.mortarReady))) {
      this.deploy();
      this.keys.add('Mouse0');
    }
    if (e.button === 2 && this.locked) this.rightDown();
  };
  /** The right button (also `press('Mouse2')` for tests). */
  private rightDown(): void {
    // C4 in hand: it sets off every charge we have out, and doesn't raise the sights.
    if (this.detonateMode && !this.touch.driving) this.detonatePressed = true;
    // The mortar's right button does nothing: the trigger sets it down and E picks it up.
    else if (this.mortarHeld && !this.touch.driving) this.aiming = true;
    else {
      this.aiming = true;
      // At the wheel a tap toggles the aim on (on release, rightUp) and a press while it's on turns it off; holding
      // still aims only while held.
      if (this.touch.driving && !this.layingPod) {
        if (this.aimToggled) this.aimToggled = false;
        else this.rightDownAt = performance.now();
      }
      // On foot a right-click toggles aiming down the sights; at the wheel holding it is the drive-by (a HIMARS's
      // driver toggles laying its pod instead).
      if ((!this.touch.driving || this.layingPod) && this.sightsAllowed) this.sightsOn = !this.sightsOn;
    }
  }
  private onMouseUp = (e: MouseEvent): void => {
    this.dragging = false;
    if (e.button === 0) this.keys.delete('Mouse0');
    if (e.button === 2) this.rightUp();
  };
  /** The right button let go: a short press at the wheel leaves the aim toggled on (see aimToggled). */
  private rightUp(): void {
    this.aiming = false;
    if (this.rightDownAt > 0 && this.touch.driving && performance.now() - this.rightDownAt < TAP_MS) this.aimToggled = true;
    this.rightDownAt = 0;
  }
  private onMouseMove = (e: MouseEvent): void => {
    if (!this.locked) {
      this.pointer = { x: e.clientX, y: e.clientY };
      this.pointerMoved = true;
      if (this.dragging && this.dragLook && e.buttons) {
        this.yaw -= e.movementX * 0.004;
        this.pitch = clampPitch(this.pitch - e.movementY * 0.004);
        this.looked = true;
      } else this.dragging = false;
      return;
    }
    if (this.mortarLaid) {
      // Laid, the mouse moves the landing spot across the ground; the view follows it (main.ts). A single event that
      // jumps hundreds of pixels is the browser's, not the hand's (Chrome sends one as the pointer is captured, and
      // on some clicks): it would throw the spot to the far end of its reach, so it's dropped.
      if (Math.abs(e.movementX) > MAX_MOVEMENT || Math.abs(e.movementY) > MAX_MOVEMENT) return;
      this.panX += e.movementX * 0.0025;
      this.panY += e.movementY * 0.0025;
      return;
    }
    if (this.lookSink) {
      // A browser jump (see MAX_MOVEMENT) isn't a flick.
      if (Math.abs(e.movementX) <= MAX_MOVEMENT && Math.abs(e.movementY) <= MAX_MOVEMENT) this.lookSink(e.movementX, e.movementY);
      return;
    }
    if (e.movementX !== 0 || (e.movementY !== 0 && !this.stickMode)) this.looked = true;
    this.yaw -= e.movementX * 0.0025 * this.lookScale;
    if (this.stickMode) this.stickUp -= e.movementY * 0.0025 * this.lookScale;
    else this.pitch = clampPitch(this.pitch - e.movementY * 0.0025 * this.lookScale);
  };
}
