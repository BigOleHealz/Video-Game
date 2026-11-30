import { Buttons, type InputCommand } from '@game/shared';
import { TouchState } from './touch-controls';

/** Keyboard and mouse state. Sampled into an InputCommand at the fixed tick rate. */
export class InputSampler {
  private keys = new Set<string>();
  yaw = 0;
  pitch = -0.25;
  /** Written by the on-screen controls; idle on desktop. */
  readonly touch = new TouchState();
  private seq = 0;
  /** Use was pressed since the last sample (sent once as an edge event). */
  private usePressed = false;
  private reloadPressed = false;
  private switchPressed = false;
  /** P: switch police heat on or off for yourself. */
  private policePressed = false;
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
  }

  sample(): InputCommand {
    const k = this.keys;
    const t = this.touch.axes();
    const clamp = (v: number): number => Math.max(-1, Math.min(1, v));
    const moveX = clamp((k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0) + t.moveX);
    const moveZ = clamp((k.has('KeyS') ? 1 : 0) - (k.has('KeyW') ? 1 : 0) + t.moveZ);
    const buttons =
      (k.has('ShiftLeft') ? Buttons.Sprint : 0) |
      (k.has('AltLeft') ? Buttons.Walk : 0) |
      (k.has('Mouse0') ? Buttons.Fire : 0) |
      (k.has('Space') ? Buttons.Handbrake : 0) |
      (k.has('KeyC') ? Buttons.Dive : 0) |
      (this.reloadPressed ? Buttons.Reload : 0) |
      (this.switchPressed ? Buttons.Switch : 0) |
      (this.policePressed ? Buttons.Police : 0) |
      t.buttons |
      (this.usePressed || this.touch.usePressed ? Buttons.Use : 0);
    this.usePressed = this.reloadPressed = this.switchPressed = this.policePressed = false;
    this.touch.usePressed = false;
    const look = this.touch.takeLook();
    if (look.dx !== 0 || look.dy !== 0) this.looked = true;
    this.yaw -= look.dx;
    this.pitch = Math.max(-1.2, Math.min(0.6, this.pitch - look.dy));
    this.seq = (this.seq + 1) >>> 0;
    return { seq: this.seq, moveX, moveZ, yaw: this.yaw, pitch: this.pitch, view: this.viewTick, buttons };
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
      if (code === 'KeyR') this.reloadPressed = true;
      if (code === 'KeyQ') this.switchPressed = true;
      if (code === 'KeyP') this.policePressed = true;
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
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    // Space is the handbrake: don't let it scroll the page or press a focused button.
    if (e.code === 'Space') e.preventDefault();
    if (e.repeat) return;
    this.press(e.code, true);
  };
  private onKeyUp = (e: KeyboardEvent): void => { this.keys.delete(e.code); };
  private onBlur = (): void => { this.keys.clear(); };
  private onClick = (e: MouseEvent): void => {
    // Touch screens have no pointer lock (and iOS Safari lacks the API).
    if ((e as PointerEvent).pointerType === 'touch') return;
    void this.target.requestPointerLock?.(); };
  /** The trigger only works with the pointer locked, so the click that locks it doesn't also fire. */
  private onMouseDown = (e: MouseEvent): void => {
    if (e.button === 0 && document.pointerLockElement === this.target) this.keys.add('Mouse0');
  };
  private onMouseUp = (e: MouseEvent): void => {
    if (e.button === 0) this.keys.delete('Mouse0');
  };
  private onMouseMove = (e: MouseEvent): void => {
    if (document.pointerLockElement !== this.target) return;
    if (e.movementX !== 0 || e.movementY !== 0) this.looked = true;
    this.yaw -= e.movementX * 0.0025;
    this.pitch = Math.max(-1.2, Math.min(0.6, this.pitch - e.movementY * 0.0025));
  };
}
