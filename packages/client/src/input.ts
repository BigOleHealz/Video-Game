import { Buttons, type InputCommand } from '@game/shared';

/** Keyboard and mouse state. Sampled into an InputCommand at the fixed tick rate. */
export class InputSampler {
  private keys = new Set<string>();
  yaw = 0;
  pitch = -0.25;
  private seq = 0;
  /** Use was pressed since the last sample (sent once as an edge event). */
  private usePressed = false;

  constructor(private readonly target: HTMLElement) {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    target.addEventListener('click', this.onClick);
    document.addEventListener('mousemove', this.onMouseMove);
  }

  sample(): InputCommand {
    const k = this.keys;
    const moveX = (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0);
    const moveZ = (k.has('KeyS') ? 1 : 0) - (k.has('KeyW') ? 1 : 0);
    const buttons = (k.has('ShiftLeft') ? Buttons.Sprint : 0) | (k.has('AltLeft') ? Buttons.Walk : 0) | (this.usePressed ? Buttons.Use : 0);
    this.usePressed = false;
    this.seq = (this.seq + 1) >>> 0;
    return { seq: this.seq, moveX, moveZ, yaw: this.yaw, buttons };
  }

  /** For tests: hold a key without a real keyboard. */
  press(code: string, down: boolean): void {
    if (down && code === 'KeyE' && !this.keys.has(code)) this.usePressed = true;
    if (down) this.keys.add(code);
    else this.keys.delete(code);
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    this.target.removeEventListener('click', this.onClick);
    document.removeEventListener('mousemove', this.onMouseMove);
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (e.repeat) return;
    this.press(e.code, true);
  };
  private onKeyUp = (e: KeyboardEvent): void => { this.keys.delete(e.code); };
  private onBlur = (): void => { this.keys.clear(); };
  private onClick = (): void => { void this.target.requestPointerLock?.(); };
  private onMouseMove = (e: MouseEvent): void => {
    if (document.pointerLockElement !== this.target) return;
    this.yaw -= e.movementX * 0.0025;
    this.pitch = Math.max(-1.2, Math.min(0.6, this.pitch - e.movementY * 0.0025));
  };
}
