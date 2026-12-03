import { LOOK_SENSITIVITY, STICK_RADIUS, type TouchState } from './touch-controls';

const CSS = `
.tc-layer{position:fixed;inset:0;z-index:10;touch-action:none;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none;-webkit-tap-highlight-color:transparent}
.tc-zone{position:absolute;top:0;bottom:0;touch-action:none}
.tc-left{left:0;width:50%}.tc-right{right:0;width:50%}
.tc-base,.tc-knob{position:absolute;border-radius:50%;pointer-events:none;display:none}
.tc-base{width:${STICK_RADIUS * 2}px;height:${STICK_RADIUS * 2}px;margin:-${STICK_RADIUS}px 0 0 -${STICK_RADIUS}px;background:rgba(255,255,255,.12);border:2px solid rgba(255,255,255,.35)}
.tc-knob{width:56px;height:56px;margin:-28px 0 0 -28px;background:rgba(255,255,255,.4)}
.tc-btn{position:absolute;width:64px;height:64px;border-radius:50%;border:2px solid rgba(255,255,255,.45);background:rgba(20,24,30,.45);color:#fff;font:600 13px system-ui,sans-serif;display:none;align-items:center;justify-content:center;touch-action:none;user-select:none;-webkit-user-select:none}
.tc-btn.on{background:rgba(255,255,255,.4)}
.tc-foot .tc-sprint,.tc-foot .tc-fire{display:flex}.tc-swim .tc-fire{display:none}.tc-swim .tc-dive,.tc-swim .tc-rise{display:flex}.tc-car .tc-gas,.tc-car .tc-brake,.tc-car .tc-drift{display:flex}.tc-ride .tc-rise{display:flex}.tc-ride.tc-board .tc-dive,.tc-ride.tc-board .tc-fire{display:flex}.tc-ride .tc-dive{bottom:calc(env(safe-area-inset-bottom) + 28px)}
.tc-use,.tc-fs{display:flex}
.tc-robot{top:calc(env(safe-area-inset-top) + 12px);right:calc(env(safe-area-inset-right) + 66px);width:auto;height:30px;padding:0 12px;border-radius:15px;font-size:11px;letter-spacing:.06em}
.tc-foot .tc-robot,.tc-robo .tc-robot{display:flex}.tc-swim .tc-robot{display:none}
.tc-robo .tc-switch,.tc-robo .tc-reload,.tc-robo .tc-scope,.tc-robo .tc-jump,.tc-robo .tc-crouch,.tc-robo .tc-prone,.tc-robo .tc-use{display:none}
.tc-car.tc-tank .tc-scope{display:flex;right:calc(env(safe-area-inset-right) + 214px);bottom:calc(env(safe-area-inset-bottom) + 196px);width:56px;height:56px}
.tc-car.tc-driveby .tc-fire,.tc-car.tc-tank .tc-fire{display:flex;right:calc(env(safe-area-inset-right) + 30px);bottom:calc(env(safe-area-inset-bottom) + 196px);width:64px;height:64px;font-size:11px}
.tc-car.tc-tank .tc-fire{right:calc(env(safe-area-inset-right) + 200px);bottom:calc(env(safe-area-inset-bottom) + 100px);width:80px;height:80px;font-size:12px}
.tc-foot .tc-jump,.tc-foot .tc-crouch,.tc-foot .tc-prone{display:flex}.tc-swim .tc-jump,.tc-swim .tc-crouch,.tc-swim .tc-prone{display:none}
.tc-crouch{right:calc(env(safe-area-inset-right) + 190px);bottom:calc(env(safe-area-inset-bottom) + 106px);width:56px;height:56px;font-size:11px}
.tc-prone{right:calc(env(safe-area-inset-right) + 192px);bottom:calc(env(safe-area-inset-bottom) + 176px);width:52px;height:52px;font-size:10px}
.tc-crouch.low,.tc-prone.low{background:rgba(255,255,255,.3)}
.tc-sprint{right:calc(env(safe-area-inset-right) + 24px);bottom:calc(env(safe-area-inset-bottom) + 28px)}
.tc-fire{right:calc(env(safe-area-inset-right) + 24px);bottom:calc(env(safe-area-inset-bottom) + 108px);width:76px;height:76px}
.tc-use{right:calc(env(safe-area-inset-right) + 104px);bottom:calc(env(safe-area-inset-bottom) + 28px)}
.tc-jump{right:calc(env(safe-area-inset-right) + 184px);bottom:calc(env(safe-area-inset-bottom) + 28px)}
.tc-gas{right:calc(env(safe-area-inset-right) + 24px);bottom:calc(env(safe-area-inset-bottom) + 108px);width:76px;height:76px}
.tc-brake{right:calc(env(safe-area-inset-right) + 104px);bottom:calc(env(safe-area-inset-bottom) + 108px)}
.tc-dive{right:calc(env(safe-area-inset-right) + 24px);bottom:calc(env(safe-area-inset-bottom) + 108px);width:76px;height:76px}
.tc-rise{right:calc(env(safe-area-inset-right) + 104px);bottom:calc(env(safe-area-inset-bottom) + 108px)}
.tc-drift{right:calc(env(safe-area-inset-right) + 24px);bottom:calc(env(safe-area-inset-bottom) + 28px)}
.tc-switch{right:calc(env(safe-area-inset-right) + 112px);bottom:calc(env(safe-area-inset-bottom) + 112px);width:60px;height:60px;font-size:11px;letter-spacing:.03em}
.tc-reload{right:calc(env(safe-area-inset-right) + 30px);bottom:calc(env(safe-area-inset-bottom) + 196px);width:54px;height:54px;font-size:10px}
.tc-scope{right:calc(env(safe-area-inset-right) + 112px);bottom:calc(env(safe-area-inset-bottom) + 186px);width:54px;height:54px;font-size:10px}
.tc-foot .tc-switch{display:flex}.tc-foot.tc-gun .tc-reload,.tc-foot.tc-pass .tc-reload{display:flex}.tc-foot.tc-scoped .tc-scope{display:flex}
.tc-map{left:calc(env(safe-area-inset-left) + 12px);top:calc(env(safe-area-inset-top) + 12px + var(--mm,134px));width:auto;height:30px;padding:0 14px;border-radius:15px;font-size:12px;letter-spacing:.06em;display:flex}
.tc-fs{top:calc(env(safe-area-inset-top) + 12px);right:calc(env(safe-area-inset-right) + 12px);width:44px;height:44px;font-size:18px}
.tc-car.tc-fly .tc-gas,.tc-car.tc-fly .tc-brake,.tc-car.tc-fly .tc-drift{display:none}.tc-car.tc-fly .tc-rise,.tc-car.tc-fly .tc-dive{display:flex}
.tc-car.tc-fly.tc-armed .tc-fire{display:flex;right:calc(env(safe-area-inset-right) + 30px);bottom:calc(env(safe-area-inset-bottom) + 196px);width:64px;height:64px;font-size:11px}
.tc-car.tc-fly.tc-armed .tc-sprint{display:flex;font-size:11px}
.tc-car.tc-fly.tc-jet .tc-switch,.tc-car.tc-fly.tc-jet .tc-reload{display:flex}
.tc-fly .tc-switch{right:calc(env(safe-area-inset-right) + 184px);bottom:calc(env(safe-area-inset-bottom) + 28px)}.tc-fly .tc-reload{right:calc(env(safe-area-inset-right) + 112px);bottom:calc(env(safe-area-inset-bottom) + 196px)}
.tc-flare{right:calc(env(safe-area-inset-right) + 184px);bottom:calc(env(safe-area-inset-bottom) + 112px);width:54px;height:54px;font-size:10px}.tc-car.tc-fly .tc-flare,.tc-car.tc-tank .tc-flare{display:flex}.tc-car.tc-tank .tc-flare{right:calc(env(safe-area-inset-right) + 300px);bottom:calc(env(safe-area-inset-bottom) + 112px)}.tc-car.tc-himars .tc-flare{display:none}
.tc-rotate{position:fixed;inset:0;z-index:20;background:#0b0d10;color:#fff;font:600 18px system-ui,sans-serif;display:none;align-items:center;justify-content:center;text-align:center;padding:24px}
/* The C4 detonator: shown, on foot or at the wheel, while we have charges out. */
.tc-boom{right:calc(env(safe-area-inset-right) + 184px);bottom:calc(env(safe-area-inset-bottom) + 186px);width:54px;height:54px;font-size:10px;background:rgba(170,30,20,.55)}.tc-layer.tc-c4 .tc-boom{display:flex}
@media (orientation:portrait){.tc-rotate{display:flex}}
`;

type LockableOrientation = ScreenOrientation & { lock?: (o: string) => Promise<void> };

/** Builds the on-screen controls. Returns a dispose function that removes every listener and element. */
export function mountTouchControls(state: TouchState, onMap?: () => void): () => void {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);

  const layer = document.createElement('div');
  layer.className = 'tc-layer tc-foot';
  const left = el('div', 'tc-zone tc-left');
  const right = el('div', 'tc-zone tc-right');
  const base = el('div', 'tc-base');
  const knob = el('div', 'tc-knob');
  layer.append(left, right, base, knob);
  const sprint = button('tc-sprint', 'SPRINT');
  const use = button('tc-use', 'ENTER');
  const fire = button('tc-fire', 'FIRE');
  const gas = button('tc-gas', 'GAS');
  const brake = button('tc-brake', 'BRAKE');
  const drift = button('tc-drift', 'DRIFT');
  const dive = button('tc-dive', 'DIVE');
  const rise = button('tc-rise', 'RISE');
  const jump = button('tc-jump', 'JUMP');
  const crouch = button('tc-crouch', 'CROUCH');
  const prone = button('tc-prone', 'PRONE');
  const fs = button('tc-fs', '⛶');
  const map = button('tc-map', 'MAP');
  const swap = button('tc-switch', 'WEAPON');
  const reload = button('tc-reload', 'RELOAD');
  // AIM toggles aiming down the sights of the gun in hand (any gun that has them).
  const scope = button('tc-scope', 'AIM');
  // Flying: a salvo of countermeasure flares. In a tank: the smoke dischargers.
  const flare = button('tc-flare', 'FLARE');
  // The C4 detonator: every charge we have out goes off.
  const boom = button('tc-boom', 'BOOM');
  // The robot dog (robot.ts): out from the remote, and back to the body.
  const robot = button('tc-robot', 'ROBOT');
  if (onMap) layer.append(map);
  layer.append(sprint, use, fire, gas, brake, drift, swap, reload, scope, flare, boom, dive, rise, jump, crouch, prone, robot);
  const rotate = el('div', 'tc-rotate');
  rotate.textContent = 'Rotate your phone to landscape to play';
  document.body.append(layer, rotate);
  if (document.fullscreenEnabled) layer.append(fs);

  const cleanups: (() => void)[] = [];
  const on = <K extends keyof HTMLElementEventMap>(t: EventTarget, type: K | string, fn: (e: never) => void, opts?: AddEventListenerOptions): void => {
    t.addEventListener(type, fn as EventListener, opts);
    cleanups.push(() => t.removeEventListener(type, fn as EventListener, opts));
  };

  // Floating joystick on the left half.
  let stickId = -1;
  let ox = 0;
  let oy = 0;
  const place = (node: HTMLElement, x: number, y: number): void => { node.style.left = `${x}px`; node.style.top = `${y}px`; };
  const endStick = (): void => {
    stickId = -1;
    state.stickX = state.stickY = 0;
    base.style.display = knob.style.display = 'none';
  };
  on(left, 'pointerdown', (e: PointerEvent) => {
    if (stickId !== -1) return;
    stickId = e.pointerId;
    left.setPointerCapture(e.pointerId);
    ox = e.clientX;
    oy = e.clientY;
    place(base, ox, oy);
    place(knob, ox, oy);
    base.style.display = knob.style.display = 'block';
  });
  on(left, 'pointermove', (e: PointerEvent) => {
    if (e.pointerId !== stickId) return;
    state.stickX = e.clientX - ox;
    state.stickY = e.clientY - oy;
    const d = Math.hypot(state.stickX, state.stickY) || 1;
    const k = Math.min(1, STICK_RADIUS / d);
    place(knob, ox + state.stickX * k, oy + state.stickY * k);
  });
  for (const t of ['pointerup', 'pointercancel']) on(left, t, (e: PointerEvent) => { if (e.pointerId === stickId) endStick(); });

  // Drag to look on the right half.
  let lookId = -1;
  let lx = 0;
  let ly = 0;
  // A second finger on the right half turns the drag into a pinch: spreading comes in, pinching pulls back.
  const fingers = new Map<number, { x: number; y: number }>();
  let pinchDist = 0;
  const spread = (): number => {
    const [a, b] = [...fingers.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };
  on(right, 'pointerdown', (e: PointerEvent) => {
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    right.setPointerCapture(e.pointerId);
    if (fingers.size === 2) {
      lookId = -1;
      pinchDist = spread();
      return;
    }
    if (lookId !== -1 || fingers.size > 2) return;
    lookId = e.pointerId;
    lx = e.clientX;
    ly = e.clientY;
  });
  on(right, 'pointermove', (e: PointerEvent) => {
    const f = fingers.get(e.pointerId);
    if (f) {
      f.x = e.clientX;
      f.y = e.clientY;
    }
    if (fingers.size === 2) {
      const d = spread();
      if (pinchDist > 0 && d > 0) state.zoom *= pinchDist / d;
      pinchDist = d;
      return;
    }
    if (e.pointerId !== lookId) return;
    state.lookDx += (e.clientX - lx) * LOOK_SENSITIVITY;
    state.lookDy += (e.clientY - ly) * LOOK_SENSITIVITY;
    lx = e.clientX;
    ly = e.clientY;
  });
  for (const t of ['pointerup', 'pointercancel']) on(right, t, (e: PointerEvent) => {
    fingers.delete(e.pointerId);
    pinchDist = 0;
    if (e.pointerId === lookId) lookId = -1;
    // The finger left on the glass after a pinch doesn't start a look jump: it has to lift and touch again.
  });

  // Buttons. Hold buttons track their own pointer.
  const hold = (node: HTMLElement, set: (down: boolean) => void): void => {
    let id = -1;
    on(node, 'pointerdown', (e: PointerEvent) => {
      e.stopPropagation();
      id = e.pointerId;
      node.setPointerCapture(id);
      node.classList.add('on');
      set(true);
    });
    for (const t of ['pointerup', 'pointercancel']) on(node, t, (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      id = -1;
      node.classList.remove('on');
      set(false);
    });
  };
  hold(sprint, (d) => { state.sprint = d; });
  hold(fire, (d) => { state.fire = d; });
  hold(gas, (d) => { state.gas = d; });
  hold(brake, (d) => { state.brake = d; });
  hold(drift, (d) => { state.handbrake = d; });
  hold(dive, (d) => { state.dive = d; });
  hold(rise, (d) => { state.rise = d; });
  hold(use, (d) => { if (d) state.usePressed = true; });
  hold(jump, (d) => { if (d) state.jumpPressed = true; });
  hold(crouch, (d) => { if (d) state.crouchPressed = true; });
  hold(prone, (d) => { if (d) state.pronePressed = true; });
  hold(swap, (d) => { if (d) state.switchPressed = true; });
  hold(reload, (d) => { if (d) state.reloadPressed = true; });
  hold(flare, (d) => { if (d) state.flarePressed = true; });
  hold(boom, (d) => { if (d) state.detonatePressed = true; });
  hold(robot, (d) => { if (d) state.robotPressed = true; });
  on(scope, 'pointerdown', (e: PointerEvent) => {
    e.stopPropagation();
    state.scope = !state.scope;
  });
  on(map, 'pointerdown', (e: PointerEvent) => {
    e.stopPropagation();
    onMap?.();
  });
  on(fs, 'pointerdown', (e: PointerEvent) => {
    e.stopPropagation();
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen?.().then(() => (screen.orientation as LockableOrientation).lock?.('landscape')).catch(() => undefined);
  });

  // Keep the car/foot button sets in step with the game.
  const sync = window.setInterval(() => {
    layer.classList.toggle('tc-car', state.driving);
    layer.classList.toggle('tc-driveby', state.driving && state.driveBy && !state.flying);
    layer.classList.toggle('tc-fly', state.flying);
    layer.classList.toggle('tc-jet', state.flying && state.jet);
    layer.classList.toggle('tc-armed', state.flying && state.gun);
    // The HIMARS uses the tank's layout (a big FIRE, the scope button beside it) without the smoke button.
    layer.classList.toggle('tc-tank', state.driving && (state.tank || state.himars));
    layer.classList.toggle('tc-himars', state.driving && state.himars);
    layer.classList.toggle('tc-foot', !state.driving && !state.riding);
    layer.classList.toggle('tc-swim', !state.driving && !state.riding && state.swimming);
    layer.classList.toggle('tc-ride', state.riding);
    layer.classList.toggle('tc-c4', state.charges);
    layer.classList.toggle('tc-board', state.riding && state.board);
    layer.classList.toggle('tc-robo', state.robot);
    const robotLabel = state.robot ? 'BACK' : 'ROBOT';
    if (robot.textContent !== robotLabel) robot.textContent = robotLabel;
    crouch.classList.toggle('low', state.stance === 1);
    prone.classList.toggle('low', state.stance === 2);
    const ride = state.flying ? 'CLIMB' : state.riding ? (state.board ? 'OLLIE' : 'HOP') : 'RISE';
    if (rise.textContent !== ride) rise.textContent = ride;
    const under = state.flying ? 'DESCEND' : state.riding ? 'SHOVE' : 'DIVE';
    if (dive.textContent !== under) dive.textContent = under;
    use.textContent = state.useLabel || (state.driving ? 'EXIT' : 'ENTER');
    const w = state.weapon;
    // Aiming switches off with a weapon you can't aim down (a melee weapon). In a tank the button is the machine gun.
    if (!w.scope && !(state.driving && (state.tank || state.himars))) state.scope = false;
    const scopeLabel = state.driving && state.tank ? 'MG' : state.driving && state.himars ? 'LAY' : 'AIM';
    if (scope.textContent !== scopeLabel) scope.textContent = scopeLabel;
    layer.classList.toggle('tc-gun', !w.melee);
    layer.classList.toggle('tc-scoped', w.scope);
    scope.classList.toggle('on', state.scope);
    fire.textContent = state.fireLabel || (state.driving && state.tank ? 'CANNON' : state.driving && state.himars ? 'SALVO' : state.driving ? 'SHOOT' : w.melee ? 'SWING' : 'FIRE');
    layer.classList.toggle('tc-pass', !!state.reloadLabel);
    const again = state.flying ? 'GEAR' : state.reloadLabel || 'RELOAD';
    if (reload.textContent !== again) reload.textContent = again;
    const sprintLabel = state.flying ? (state.jet ? 'MISSILE' : 'ROCKETS') : 'SPRINT';
    if (sprint.textContent !== sprintLabel) sprint.textContent = sprintLabel;
    const counter = state.driving && state.tank && !state.flying ? 'SMOKE' : 'FLARE';
    if (flare.textContent !== counter) flare.textContent = counter;
    const label = state.flying ? 'HOVER' : w.name.toUpperCase() || 'WEAPON';
    if (swap.textContent !== label) swap.textContent = label;
  }, 100);
  cleanups.push(() => clearInterval(sync));

  // iOS Safari: stop pinch, double-tap zoom and the rubber-band scroll.
  for (const t of ['gesturestart', 'gesturechange', 'dblclick']) on(document, t, (e: Event) => e.preventDefault());
  on(document, 'touchmove', (e: Event) => e.preventDefault(), { passive: false });
  on(document, 'contextmenu', (e: Event) => e.preventDefault());
  on(window, 'blur', () => { endStick(); state.reset(); });

  return () => {
    for (const c of cleanups) c();
    layer.remove();
    rotate.remove();
    style.remove();
  };
}

function el(tag: string, cls: string): HTMLElement {
  const n = document.createElement(tag);
  n.className = cls;
  return n;
}

function button(cls: string, label: string): HTMLElement {
  const n = el('div', `tc-btn ${cls}`);
  n.textContent = label;
  return n;
}
