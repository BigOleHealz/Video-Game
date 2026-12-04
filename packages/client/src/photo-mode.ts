import { PhotoCamera, photoFileName, PHOTO_ROLL_MAX, type PhotoAxes } from './photo-camera';

/** What photo mode needs of the game (main.ts hands it over). */
export interface PhotoHost {
  /** A phone: touch controls and no keyboard hint. */
  touch: boolean;
  /** Why photo mode can't open right now (shown briefly), or null when it can. */
  blocked(): string | null;
  /** The game camera's pose (to start from) and where the player stands (the centre of the leash). */
  pose(): { camera: { x: number; y: number; z: number; yaw: number; pitch: number; fov: number }; origin: { x: number; y: number; z: number } };
  /** Takes the pointer back after the cursor was let go to reach a button. */
  grabPointer(): void;
  /** Photo mode has opened or closed: the game freezes its view or carries on. */
  changed(active: boolean): void;
  /** The next drawn frame as a PNG (null if the browser couldn't make one). */
  capture(): Promise<Blob | null>;
}

const CSS = `.pm{position:fixed;inset:0;z-index:22;display:none;pointer-events:none;font:600 13px/1.3 system-ui,sans-serif;color:#fff;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}
.pm.on{display:block}
.pm *{box-sizing:border-box}
.pm-zone{position:absolute;top:0;bottom:0;touch-action:none;pointer-events:none}
.pm.touch .pm-zone{pointer-events:auto}
.pm-left{left:0;width:45%}.pm-right{right:0;width:55%}
.pm-stick{position:absolute;width:110px;height:110px;margin:-55px 0 0 -55px;border-radius:50%;border:2px solid rgba(255,255,255,.4);background:rgba(255,255,255,.1);display:none;pointer-events:none}
.pm-knob{position:absolute;width:44px;height:44px;margin:-22px 0 0 -22px;border-radius:50%;background:rgba(255,255,255,.5);display:none;pointer-events:none}
.pm-top{position:absolute;top:calc(env(safe-area-inset-top,0px) + 10px);right:calc(env(safe-area-inset-right,0px) + 12px);display:flex;gap:8px;pointer-events:auto}
.pm-btn{min-width:46px;height:46px;padding:0 12px;border-radius:23px;border:2px solid rgba(255,255,255,.55);background:rgba(16,20,26,.55);color:#fff;font:inherit;display:flex;align-items:center;justify-content:center;cursor:pointer;touch-action:manipulation;pointer-events:auto;-webkit-backdrop-filter:blur(4px);backdrop-filter:blur(4px)}
.pm-btn.on{background:rgba(255,255,255,.85);color:#111}
.pm-btn:focus-visible{outline:2px solid #ffd27a;outline-offset:2px}
.pm-bottom{position:absolute;left:0;right:0;bottom:calc(env(safe-area-inset-bottom,0px) + 14px);display:flex;flex-direction:column;align-items:center;gap:10px;pointer-events:none}
.pm-shutter{width:76px;height:76px;border-radius:50%;border:4px solid #fff;background:rgba(255,255,255,.28);pointer-events:auto;cursor:pointer;touch-action:manipulation;position:relative}
.pm-shutter::after{content:'';position:absolute;inset:7px;border-radius:50%;background:#fff}
.pm-shutter:active::after{inset:10px}
.pm-shutter:focus-visible{outline:2px solid #ffd27a;outline-offset:3px}
.pm-tools{display:flex;gap:8px;align-items:center;pointer-events:none}
.pm-roll{display:flex;align-items:center;gap:6px;padding:0 12px;height:46px;border-radius:23px;border:2px solid rgba(255,255,255,.55);background:rgba(16,20,26,.55);pointer-events:auto}
.pm-roll input{width:110px;accent-color:#ffd27a}
.pm-hint{max-width:min(92vw,720px);text-align:center;text-shadow:0 1px 3px rgba(0,0,0,.8);opacity:.9}
.pm-toast{position:absolute;top:calc(env(safe-area-inset-top,0px) + 14px);left:50%;transform:translateX(-50%);padding:8px 14px;border-radius:14px;background:rgba(10,14,18,.8);display:none}
.pm-flash{position:absolute;inset:0;background:#fff;opacity:0;pointer-events:none}
.pm-flash.go{animation:pm-flash .35s ease-out}
@keyframes pm-flash{0%{opacity:.85}100%{opacity:0}}
.pm-card{position:absolute;left:calc(env(safe-area-inset-left,0px) + 12px);top:calc(env(safe-area-inset-top,0px) + 10px);width:200px;padding:8px;border-radius:14px;background:rgba(10,14,18,.82);border:1px solid rgba(255,255,255,.25);display:none;flex-direction:column;gap:6px;pointer-events:auto}
.pm-card.on{display:flex}
.pm-card img{width:100%;border-radius:8px;display:block}
.pm-acts{display:flex;gap:6px}
.pm-acts .pm-btn{flex:1;min-width:0;height:38px;padding:0 6px;border-radius:10px;border-width:1px;font-size:12px}
.pm-aim{position:absolute;inset:0;pointer-events:none;display:none}
.pm.thirds .pm-aim{display:block;background:linear-gradient(to right,transparent 33.2%,rgba(255,255,255,.35) 33.3%,transparent 33.5%,transparent 66.5%,rgba(255,255,255,.35) 66.7%,transparent 66.8%),linear-gradient(to bottom,transparent 33.2%,rgba(255,255,255,.35) 33.3%,transparent 33.5%,transparent 66.5%,rgba(255,255,255,.35) 66.7%,transparent 66.8%)}
body.photo-clean > :not(canvas):not(.pm):not(script):not(style){visibility:hidden!important}`;

/** Keys photo mode reads (e.code). Everything else is swallowed too, so nothing reaches the game under it. */
const MOVE_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'KeyZ', 'KeyC', 'ShiftLeft', 'ShiftRight', 'ControlLeft', 'ControlRight']);
const MOUSE_LOOK = 0.0025;
const TOUCH_LOOK = 0.005;
const STICK_PX = 55;
/** Damage that ends photo mode is judged by the game (main.ts); this is the longest the "can't" notice stays up (ms). */
const TOAST_MS = 2200;

/**
 * Photo mode (docs/PLAN.md, "Photo mode and kill cam"): the game's view freezes, a free camera takes over, and the
 * shutter saves what the canvas shows. The world under it keeps running on the server (there is no pause online), so the
 * player stands still, and the game ends it the moment they are hurt. While it is on, every key, click and wheel turn is
 * taken here and never reaches the game: the player can't walk, shoot or open a menu behind it.
 */
export class PhotoMode {
  readonly camera = new PhotoCamera();
  readonly root = document.createElement('div');
  private readonly style = document.createElement('style');
  private readonly keys = new Set<string>();
  private readonly hint = document.createElement('div');
  private readonly toast = document.createElement('div');
  private readonly flash = document.createElement('div');
  private readonly card = document.createElement('div');
  private readonly cardImg = document.createElement('img');
  private readonly roll = document.createElement('input');
  private readonly hudBtn = document.createElement('button');
  private readonly fastBtn = document.createElement('button');
  private readonly stick = document.createElement('div');
  private readonly knob = document.createElement('div');
  private readonly saveBtn = document.createElement('button');
  private readonly shareBtn = document.createElement('button');
  private readonly copyBtn = document.createElement('button');
  private on = false;
  private hudShown = false;
  private fastOn = false;
  private upHeld = false;
  private downHeld = false;
  /** Touch: the finger on the left half (the stick) and its start. */
  private stickId = -1;
  private stickX = 0;
  private stickY = 0;
  private stickMove = { right: 0, forward: 0 };
  /** Touch: the fingers on the right half, by pointer id (one looks, two pinch). */
  private readonly fingers = new Map<number, { x: number; y: number }>();
  private pinch = 0;
  private toastTimer = 0;
  private shotUrl: string | null = null;
  private shot: Blob | null = null;
  private shooting = false;
  /** Photos taken this time in photo mode. */
  shots = 0;

  constructor(private readonly host: PhotoHost) {
    this.style.textContent = CSS;
    this.root.className = `pm${host.touch ? ' touch' : ''}`;
    this.root.setAttribute('aria-label', 'Photo mode');
    const left = el('div', 'pm-zone pm-left');
    const right = el('div', 'pm-zone pm-right');
    this.stick.className = 'pm-stick';
    this.knob.className = 'pm-knob';
    const aim = el('div', 'pm-aim');
    // Top right: HUD and close.
    const top = el('div', 'pm-top');
    this.hudBtn.type = 'button';
    this.hudBtn.className = 'pm-btn';
    this.hudBtn.textContent = 'HUD';
    this.hudBtn.setAttribute('aria-pressed', 'false');
    this.hudBtn.addEventListener('click', () => this.setHud(!this.hudShown));
    const guide = button('GRID', 'Rule-of-thirds grid');
    guide.addEventListener('click', () => {
      guide.classList.toggle('on', this.root.classList.toggle('thirds'));
    });
    const close = button('✕', 'Leave photo mode');
    close.addEventListener('click', () => this.exit());
    top.append(guide, this.hudBtn, close);
    // Bottom: the hint, the tools and the shutter.
    const bottom = el('div', 'pm-bottom');
    this.hint.className = 'pm-hint';
    this.hint.textContent = host.touch
      ? 'Left thumb flies the camera, right thumb looks, pinch to zoom'
      : 'WASD fly · Q down · E up · Shift fast · Ctrl slow · wheel zoom · Z and C roll · click or Enter takes the picture · I leaves';
    const tools = el('div', 'pm-tools');
    this.fastBtn.type = 'button';
    this.fastBtn.className = 'pm-btn';
    this.fastBtn.textContent = 'FAST';
    this.fastBtn.setAttribute('aria-pressed', 'false');
    this.fastBtn.addEventListener('click', () => {
      this.fastOn = !this.fastOn;
      this.fastBtn.classList.toggle('on', this.fastOn);
      this.fastBtn.setAttribute('aria-pressed', String(this.fastOn));
    });
    const down = hold('DOWN', (h) => (this.downHeld = h));
    const up = hold('UP', (h) => (this.upHeld = h));
    const rollWrap = el('label', 'pm-roll');
    rollWrap.append(document.createTextNode('ROLL'));
    this.roll.type = 'range';
    this.roll.min = String(-PHOTO_ROLL_MAX);
    this.roll.max = String(PHOTO_ROLL_MAX);
    this.roll.step = '0.005';
    this.roll.value = '0';
    this.roll.setAttribute('aria-label', 'Roll');
    this.roll.addEventListener('input', () => this.camera.setRoll(Number(this.roll.value)));
    this.roll.addEventListener('dblclick', () => this.setRoll(0));
    rollWrap.append(this.roll);
    if (host.touch) tools.append(down, up, this.fastBtn, rollWrap);
    else tools.append(rollWrap);
    const shutter = el('button', 'pm-shutter') as HTMLButtonElement;
    shutter.type = 'button';
    shutter.setAttribute('aria-label', 'Take the picture');
    shutter.addEventListener('click', () => void this.shoot());
    bottom.append(this.hint, tools, shutter);
    this.toast.className = 'pm-toast';
    this.toast.setAttribute('role', 'status');
    this.flash.className = 'pm-flash';
    // The picture just taken, with what to do with it.
    this.card.className = 'pm-card';
    this.cardImg.alt = 'The photo you just took';
    const acts = el('div', 'pm-acts');
    this.saveBtn.type = this.shareBtn.type = this.copyBtn.type = 'button';
    for (const [b, text] of [[this.saveBtn, 'Save'], [this.shareBtn, 'Share'], [this.copyBtn, 'Copy']] as const) {
      b.className = 'pm-btn';
      b.textContent = text;
    }
    this.saveBtn.addEventListener('click', () => this.save());
    this.shareBtn.addEventListener('click', () => void this.share());
    this.copyBtn.addEventListener('click', () => void this.copy());
    acts.append(this.saveBtn, this.shareBtn, this.copyBtn);
    this.card.append(this.cardImg, acts);
    this.root.append(left, right, aim, this.stick, this.knob, top, bottom, this.toast, this.flash, this.card);
    document.head.appendChild(this.style);
    document.body.appendChild(this.root);
    // Touch: the left half is the stick, the right half looks and pinches.
    left.addEventListener('pointerdown', this.onStickDown);
    left.addEventListener('pointermove', this.onStickMove);
    left.addEventListener('pointerup', this.onStickUp);
    left.addEventListener('pointercancel', this.onStickUp);
    right.addEventListener('pointerdown', this.onLookDown);
    right.addEventListener('pointermove', this.onLookMove);
    right.addEventListener('pointerup', this.onLookUp);
    right.addEventListener('pointercancel', this.onLookUp);
  }

  get active(): boolean {
    return this.on;
  }

  /** Opens it, or says why it can't (a short notice on the screen). Returns whether it opened. */
  enter(): boolean {
    if (this.on) return true;
    const why = this.host.blocked();
    if (why) {
      this.notice(why);
      return false;
    }
    const { camera, origin } = this.host.pose();
    this.camera.start(camera, origin);
    this.on = true;
    this.shots = 0;
    this.keys.clear();
    this.upHeld = this.downHeld = false;
    this.setRoll(0);
    this.setHud(false);
    this.hideCard();
    this.root.classList.add('on');
    window.addEventListener('keydown', this.onKey, true);
    window.addEventListener('keyup', this.onKey, true);
    window.addEventListener('mousedown', this.onMouse, true);
    window.addEventListener('mouseup', this.onMouse, true);
    window.addEventListener('mousemove', this.onMouseMove, true);
    window.addEventListener('wheel', this.onWheel, { capture: true, passive: false });
    window.addEventListener('click', this.onClick, true);
    window.addEventListener('contextmenu', this.onMouse, true);
    window.addEventListener('blur', this.onBlur);
    this.host.changed(true);
    return true;
  }

  exit(): void {
    if (!this.on) return;
    this.on = false;
    window.removeEventListener('keydown', this.onKey, true);
    window.removeEventListener('keyup', this.onKey, true);
    window.removeEventListener('mousedown', this.onMouse, true);
    window.removeEventListener('mouseup', this.onMouse, true);
    window.removeEventListener('mousemove', this.onMouseMove, true);
    window.removeEventListener('wheel', this.onWheel, true);
    window.removeEventListener('click', this.onClick, true);
    window.removeEventListener('contextmenu', this.onMouse, true);
    window.removeEventListener('blur', this.onBlur);
    this.keys.clear();
    this.fingers.clear();
    this.stickId = -1;
    this.stickMove = { right: 0, forward: 0 };
    this.stick.style.display = this.knob.style.display = 'none';
    document.body.classList.remove('photo-clean');
    this.root.classList.remove('on');
    this.hideCard();
    this.host.changed(false);
  }

  toggle(): void {
    if (this.on) this.exit();
    else this.enter();
  }

  /** Flies the camera. `dt` is real seconds: the game's own clock is stopped while this is on. */
  update(dt: number): void {
    if (!this.on) return;
    const k = this.keys;
    const axis = (plus: string, minus: string): number => (k.has(plus) ? 1 : 0) - (k.has(minus) ? 1 : 0);
    const axes: PhotoAxes = {
      forward: Math.max(-1, Math.min(1, axis('KeyW', 'KeyS') + this.stickMove.forward)),
      right: Math.max(-1, Math.min(1, axis('KeyD', 'KeyA') + this.stickMove.right)),
      up: Math.max(-1, Math.min(1, axis('KeyE', 'KeyQ') + (this.upHeld ? 1 : 0) - (this.downHeld ? 1 : 0))),
      fast: k.has('ShiftLeft') || k.has('ShiftRight') || this.fastOn,
      slow: k.has('ControlLeft') || k.has('ControlRight'),
    };
    this.camera.step(dt, axes);
    const rollKey = axis('KeyC', 'KeyZ');
    if (rollKey !== 0) this.setRoll(this.camera.roll + rollKey * dt * 0.6);
  }

  /** Takes the picture. */
  async shoot(): Promise<void> {
    if (!this.on || this.shooting) return;
    this.shooting = true;
    try {
      const blob = await this.host.capture();
      if (!this.on) return;
      this.flash.classList.remove('go');
      void this.flash.offsetWidth;
      this.flash.classList.add('go');
      if (!blob) {
        this.notice('The browser could not make a picture');
        return;
      }
      this.shots++;
      this.showCard(blob);
    } finally {
      this.shooting = false;
    }
  }

  dispose(): void {
    this.exit();
    this.revoke();
    window.clearTimeout(this.toastTimer);
    this.root.remove();
    this.style.remove();
  }

  /** A short notice on the screen (also when photo mode is off, as "can't open it now"). */
  notice(text: string): void {
    this.toast.textContent = text;
    this.toast.style.display = 'block';
    this.root.classList.add('on');
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      this.toast.style.display = 'none';
      if (!this.on) this.root.classList.remove('on');
    }, TOAST_MS);
  }

  /** The text the notice shows now (tests). */
  get noticeText(): string {
    return this.toast.style.display === 'none' ? '' : this.toast.textContent ?? '';
  }

  private setHud(on: boolean): void {
    this.hudShown = on;
    this.hudBtn.classList.toggle('on', on);
    this.hudBtn.setAttribute('aria-pressed', String(on));
    document.body.classList.toggle('photo-clean', !on);
  }

  private setRoll(roll: number): void {
    this.camera.setRoll(roll);
    this.roll.value = String(this.camera.roll);
  }

  // The keyboard and mouse. All of it is taken here: the game under photo mode never sees a key.
  private onKey = (e: KeyboardEvent): void => {
    // Browser shortcuts (reload, dev tools, the OS) are none of ours.
    if (e.metaKey || e.altKey) return;
    if (e.ctrlKey && !MOVE_KEYS.has(e.code)) return;
    e.stopPropagation();
    const down = e.type === 'keydown';
    if (MOVE_KEYS.has(e.code)) {
      if (down) this.keys.add(e.code);
      else this.keys.delete(e.code);
      e.preventDefault();
      return;
    }
    if (!down || e.repeat) return;
    // Space and Tab would scroll the page or move focus.
    if (e.code === 'Space' || e.code === 'Tab') e.preventDefault();
    if (e.code === 'KeyI') this.exit();
    else if (e.code === 'Enter' && !(e.target instanceof HTMLButtonElement)) void this.shoot();
    else if (e.code === 'KeyH') this.setHud(!this.hudShown);
  };

  /** True for events on photo mode's own buttons: they get to act. */
  private mine(e: Event): boolean {
    return e.target instanceof Node && this.root.contains(e.target) && e.target !== this.root && !(e.target as HTMLElement).classList.contains('pm-zone');
  }

  private onMouse = (e: Event): void => {
    if (this.mine(e)) return;
    e.stopPropagation();
    e.preventDefault();
  };

  private onMouseMove = (e: MouseEvent): void => {
    if (this.mine(e)) return;
    e.stopPropagation();
    // Looking needs the captured pointer (or a button held, with the cursor free).
    if (document.pointerLockElement || e.buttons !== 0) {
      if (Math.abs(e.movementX) < 300 && Math.abs(e.movementY) < 300) this.camera.look(e.movementX * MOUSE_LOOK, e.movementY * MOUSE_LOOK);
    }
  };

  private onWheel = (e: WheelEvent): void => {
    if (this.mine(e)) return;
    e.stopPropagation();
    e.preventDefault();
    this.camera.zoom(Math.exp(Math.max(-300, Math.min(300, e.deltaY)) * 0.0015));
  };

  /** A click on the picture takes the picture (with the pointer locked); with the cursor free it takes the pointer back first. */
  private onClick = (e: MouseEvent): void => {
    if (this.mine(e)) return;
    e.stopPropagation();
    e.preventDefault();
    if ((e as PointerEvent).pointerType === 'touch') return;
    if (document.pointerLockElement) void this.shoot();
    else this.host.grabPointer();
  };

  private onBlur = (): void => {
    this.keys.clear();
  };

  // Touch.
  private onStickDown = (e: PointerEvent): void => {
    if (this.stickId !== -1) return;
    this.stickId = e.pointerId;
    this.stickX = e.clientX;
    this.stickY = e.clientY;
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    for (const [node, show] of [[this.stick, true], [this.knob, true]] as const) {
      node.style.display = show ? 'block' : 'none';
      node.style.left = `${e.clientX}px`;
      node.style.top = `${e.clientY}px`;
    }
  };
  private onStickMove = (e: PointerEvent): void => {
    if (e.pointerId !== this.stickId) return;
    const dx = e.clientX - this.stickX;
    const dy = e.clientY - this.stickY;
    const d = Math.hypot(dx, dy);
    const k = d > STICK_PX ? STICK_PX / d : 1;
    this.stickMove = { right: (dx * k) / STICK_PX, forward: (-dy * k) / STICK_PX };
    this.knob.style.left = `${this.stickX + dx * k}px`;
    this.knob.style.top = `${this.stickY + dy * k}px`;
  };
  private onStickUp = (e: PointerEvent): void => {
    if (e.pointerId !== this.stickId) return;
    this.stickId = -1;
    this.stickMove = { right: 0, forward: 0 };
    this.stick.style.display = this.knob.style.display = 'none';
  };
  private onLookDown = (e: PointerEvent): void => {
    this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    this.pinch = this.fingers.size === 2 ? this.spread() : 0;
  };
  private onLookMove = (e: PointerEvent): void => {
    const f = this.fingers.get(e.pointerId);
    if (!f) return;
    const dx = e.clientX - f.x;
    const dy = e.clientY - f.y;
    f.x = e.clientX;
    f.y = e.clientY;
    if (this.fingers.size === 1) this.camera.look(dx * TOUCH_LOOK, dy * TOUCH_LOOK);
    else if (this.fingers.size === 2) {
      const now = this.spread();
      // Fingers apart zoom in: the field of view narrows.
      if (this.pinch > 0 && now > 0) this.camera.zoom(this.pinch / now);
      this.pinch = now;
    }
  };
  private onLookUp = (e: PointerEvent): void => {
    this.fingers.delete(e.pointerId);
    this.pinch = this.fingers.size === 2 ? this.spread() : 0;
  };
  private spread(): number {
    const [a, b] = [...this.fingers.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  }

  // What to do with the picture.
  private showCard(blob: Blob): void {
    this.revoke();
    this.shot = blob;
    this.shotUrl = URL.createObjectURL(blob);
    this.cardImg.src = this.shotUrl;
    const canShare = typeof navigator.canShare === 'function' && typeof navigator.share === 'function' && navigator.canShare({ files: [this.file(blob)] });
    this.shareBtn.style.display = canShare ? '' : 'none';
    this.copyBtn.style.display = typeof ClipboardItem !== 'undefined' && !!navigator.clipboard?.write ? '' : 'none';
    this.card.classList.add('on');
  }
  private hideCard(): void {
    this.card.classList.remove('on');
    this.revoke();
  }
  private revoke(): void {
    if (this.shotUrl) URL.revokeObjectURL(this.shotUrl);
    this.shotUrl = null;
    this.shot = null;
    this.cardImg.removeAttribute('src');
  }
  private file(blob: Blob): File {
    return new File([blob], photoFileName(new Date()), { type: 'image/png' });
  }
  private save(): void {
    if (!this.shot || !this.shotUrl) return;
    const a = document.createElement('a');
    a.href = this.shotUrl;
    a.download = photoFileName(new Date());
    document.body.appendChild(a);
    a.click();
    a.remove();
  }
  private async share(): Promise<void> {
    if (!this.shot) return;
    try {
      await navigator.share({ files: [this.file(this.shot)] });
    } catch { /* the player closed the share sheet */ }
  }
  private async copy(): Promise<void> {
    if (!this.shot) return;
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': this.shot })]);
      this.notice('Copied');
    } catch {
      this.notice('The browser would not copy it: use Save');
    }
  }
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  return node;
}

function button(text: string, label: string): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'pm-btn';
  b.textContent = text;
  b.setAttribute('aria-label', label);
  return b;
}

/** A button held down (fly up or down on a phone). */
function hold(text: string, set: (held: boolean) => void): HTMLButtonElement {
  const b = button(text, text === 'UP' ? 'Fly up' : 'Fly down');
  b.addEventListener('pointerdown', (e) => {
    b.setPointerCapture?.(e.pointerId);
    set(true);
    b.classList.add('on');
  });
  const end = (): void => {
    set(false);
    b.classList.remove('on');
  };
  b.addEventListener('pointerup', end);
  b.addEventListener('pointercancel', end);
  return b;
}
