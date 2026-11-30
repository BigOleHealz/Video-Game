import { Buttons, type InputCommand } from '@game/shared';
import { TouchState } from './touch-controls';

/**
 * How far the view (and the aim) can pitch, rad, up positive: about 80 degrees each way, so a player
 * can shoot a gull overhead or the ground at their feet. Short of straight up or down, where yaw
 * stops meaning anything. (It was -1.2..0.6: barely 34 degrees up, too little to aim at a rooftop.)
 */
export const PITCH_LIMIT = 1.4;
export const clampPitch = (pitch: number): number => Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, pitch));

/**
 * Ticks (30 Hz) the body keeps facing the aim after the trigger is let go: about 0.6 s. Firing turns the body to the
 * aim (movement.ts FACE_AIM); without the hold it whipped back to the direction of travel the moment the trigger
 * came up, and between taps, so a player running one way and shooting another saw her head and chest snap back and
 * forth. The hold is sent as the Aim button, which only turns the body, so the server agrees and nothing else changes.
 */
export const READY_TICKS = 18;

/** The ready hold's ticks left after this sample: refilled while firing, else counting down. */
export const readyHold = (left: number, firing: boolean): number => (firing ? READY_TICKS : Math.max(0, left - 1));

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
  private reloadPressed = false;
  private switchPressed = false;
  /** P: switch police heat on or off for yourself. */
  private policePressed = false;
  /** 1-5: straight to that weapon (sent once). */
  private select: number | undefined;
  /** Right mouse held: aiming down the scope (the game decides whether the weapon has one). */
  aiming = false;
  /** Look speed multiplier: the game lowers it while zoomed through a scope so aim stays steady. */
  lookScale = 1;
  /** Whether either the right mouse or the touch SCOPE button wants the scope. */
  get wantsScope(): boolean {
    return this.aiming || this.touch.scope;
  }
  /** The server tick other players are drawn at; sent so the server can rewind them for hits. Set by the game each frame. */
  viewTick = 0;
  /** The player moved the view (mouse or touch drag) since takeLooked() was last called. */
  private looked = false;

  constructor(private readonly target: HTMLElement) {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    target.addEventListener('click', this.onClick);
    target.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    document.addEventListener('mousemove', this.onMouseMove);
    target.addEventListener('contextmenu', this.onContextMenu);
  }

  sample(): InputCommand {
    const k = this.keys;
    const t = this.touch.axes();
    const clamp = (v: number): number => Math.max(-1, Math.min(1, v));
    const moveX = clamp((k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0) + t.moveX);
    const moveZ = clamp((k.has('KeyS') ? 1 : 0) - (k.has('KeyW') ? 1 : 0) + t.moveZ);
    let buttons =
      (k.has('ShiftLeft') ? Buttons.Sprint : 0) |
      (k.has('AltLeft') ? Buttons.Walk : 0) |
      (k.has('Mouse0') ? Buttons.Fire : 0) |
      (this.wantsScope ? Buttons.Aim : 0) |
      (k.has('Space') ? Buttons.Handbrake : 0) |
      (k.has('KeyC') ? Buttons.Dive : 0) |
      (this.reloadPressed || this.touch.reloadPressed ? Buttons.Reload : 0) |
      (this.switchPressed || this.touch.switchPressed ? Buttons.Switch : 0) |
      (this.policePressed ? Buttons.Police : 0) |
      t.buttons |
      (this.usePressed || this.touch.usePressed ? Buttons.Use : 0) |
      (this.jumpPressed || this.touch.jumpPressed ? Buttons.Jump : 0);
    this.ready = readyHold(this.ready, (buttons & Buttons.Fire) !== 0);
    if (this.ready > 0) buttons |= Buttons.Aim;
    const select = this.select;
    this.usePressed = this.reloadPressed = this.switchPressed = this.policePressed = this.jumpPressed = false;
    this.select = undefined;
    this.touch.usePressed = this.touch.reloadPressed = this.touch.switchPressed = this.touch.jumpPressed = false;
    const look = this.touch.takeLook();
    if (look.dx !== 0 || look.dy !== 0) this.looked = true;
    this.yaw -= look.dx * this.lookScale;
    this.pitch = clampPitch(this.pitch - look.dy * this.lookScale);
    this.seq = (this.seq + 1) >>> 0;
    const cmd: InputCommand = { seq: this.seq, moveX, moveZ, yaw: this.yaw, pitch: this.pitch, view: this.viewTick, buttons };
    if (select !== undefined) cmd.select = select;
    return cmd;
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
      if (code === 'KeyE') this.usePressed = true;
      if (code === 'Space') this.jumpPressed = true;
      if (code === 'KeyR') this.reloadPressed = true;
      if (code === 'KeyQ') this.switchPressed = true;
      if (code === 'KeyP') this.policePressed = true;
      const digit = /^Digit([1-9])$/.exec(code);
      if (digit) this.select = Number(digit[1]) - 1;
    }
    if (down) this.keys.add(code);
    else this.keys.delete(code);
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    this.target.removeEventListener('click', this.onClick);
    this.target.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('mouseup', this.onMouseUp);
    document.removeEventListener('mousemove', this.onMouseMove);
    this.target.removeEventListener('contextmenu', this.onContextMenu);
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    // Space is the handbrake: don't let it scroll the page or press a focused button.
    if (e.code === 'Space') e.preventDefault();
    if (e.repeat) return;
    this.press(e.code, true);
  };
  /** The right button aims a scope, so it never opens the browser's menu over the game. */
  private onContextMenu = (e: Event): void => e.preventDefault();
  private onKeyUp = (e: KeyboardEvent): void => { this.keys.delete(e.code); };
  private onBlur = (): void => {
    this.keys.clear();
    this.aiming = false;
  };
  private onClick = (e: MouseEvent): void => {
    // Touch screens have no pointer lock (and iOS Safari lacks the API).
    if ((e as PointerEvent).pointerType === 'touch') return;
    void this.target.requestPointerLock?.(); };
  /** The trigger only works with the pointer locked, so the click that locks it doesn't also fire. */
  private onMouseDown = (e: MouseEvent): void => {
    if (e.button === 0 && document.pointerLockElement === this.target) this.keys.add('Mouse0');
    if (e.button === 2 && document.pointerLockElement === this.target) this.aiming = true;
  };
  private onMouseUp = (e: MouseEvent): void => {
    if (e.button === 0) this.keys.delete('Mouse0');
    if (e.button === 2) this.aiming = false;
  };
  private onMouseMove = (e: MouseEvent): void => {
    if (document.pointerLockElement !== this.target) return;
    if (e.movementX !== 0 || e.movementY !== 0) this.looked = true;
    this.yaw -= e.movementX * 0.0025 * this.lookScale;
    this.pitch = clampPitch(this.pitch - e.movementY * 0.0025 * this.lookScale);
  };
}
