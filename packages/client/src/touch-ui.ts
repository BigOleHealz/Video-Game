import { requestControls } from './controls-screen';
import { LOOK_SENSITIVITY, STICK_RADIUS, type TouchState } from './touch-controls';
import { layoutKey, SPOTS, visibleButtons, type ButtonId, type LayoutState } from './touch-layout';

/** How long the stance button is held before it means prone. */
const PRONE_HOLD_MS = 350;

const CSS = `
.tc-layer{--sl:calc(env(safe-area-inset-left,0px) + 14px);--sr:calc(env(safe-area-inset-right,0px) + 14px);--sb:calc(env(safe-area-inset-bottom,0px) + 10px);position:fixed;inset:0;z-index:10;touch-action:none;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none;-webkit-tap-highlight-color:transparent}
.tc-zone{position:absolute;top:0;bottom:0;touch-action:none}
.tc-left{left:0;width:50%;bottom:0}.tc-right{right:0;width:50%}
.tc-base,.tc-knob{position:absolute;border-radius:50%;pointer-events:none;display:none}
.tc-base{width:${STICK_RADIUS * 2}px;height:${STICK_RADIUS * 2}px;margin:-${STICK_RADIUS}px 0 0 -${STICK_RADIUS}px;background:rgba(255,255,255,.12);border:2px solid rgba(255,255,255,.35)}
.tc-knob{width:56px;height:56px;margin:-28px 0 0 -28px;background:rgba(255,255,255,.4)}
.tc-btn{position:absolute;border-radius:50%;border:2px solid rgba(255,255,255,.45);background:rgba(20,24,30,.45);color:#fff;font:600 11px system-ui,sans-serif;letter-spacing:.02em;text-align:center;line-height:1.1;display:none;align-items:center;justify-content:center;touch-action:none;user-select:none;-webkit-user-select:none;overflow:hidden}
.tc-btn.big{font-size:14px;border-width:3px}
.tc-btn.on{background:rgba(255,255,255,.4)}
.tc-fire,.tc-gas{background:rgba(180,40,30,.42);border-color:rgba(255,200,190,.6)}
.tc-gas{background:rgba(40,150,70,.42);border-color:rgba(200,255,210,.6)}
.tc-fire.on,.tc-gas.on{background:rgba(255,255,255,.45)}
.tc-crouch.low{background:rgba(255,255,255,.3)}
.tc-boom{background:rgba(170,30,20,.55)}
.tc-use{background:rgba(30,90,170,.5);border-color:rgba(190,220,255,.8);animation:tc-ping 1.4s ease-in-out infinite}
.tc-more{font-size:18px;letter-spacing:0}
.tc-reload,.tc-crouch{font-size:9.5px;letter-spacing:0}
.tc-fs{position:absolute;top:calc(env(safe-area-inset-top,0px) + 10px);right:calc(env(safe-area-inset-right,0px) + 128px);width:40px;height:40px;font-size:18px;display:flex}
/* The minimap's keyboard hint means nothing on a phone, and the room beside it is the left fire button's. */
.mm-hint{display:none}
/* Tapping the minimap opens the map. It hugs the left edge, and sound sits all the way right. */
html body .mm{left:calc(env(safe-area-inset-left,0px) * .25 + 4px)}
html body .snd{top:calc(env(safe-area-inset-top,0px) + 54px);right:calc(env(safe-area-inset-right,0px) + 6px)}
html body .snd.radio{top:calc(env(safe-area-inset-top,0px) + 84px)}
.tc-panel{position:absolute;left:calc(var(--sl) + 112px);right:calc(var(--sr) + 24px);bottom:calc(var(--sb) + 58px);display:none;flex-direction:column;gap:6px;padding:8px;border-radius:14px;background:rgba(10,14,18,.82);border:1px solid rgba(255,255,255,.25);max-height:calc(100vh - 120px);overflow-y:auto;overscroll-behavior:contain}
.tc-panel.open{display:flex}
.tc-row{display:flex;gap:6px;flex-wrap:wrap;justify-content:center;touch-action:none}
.tc-row:empty{display:none}
.tc-chip{min-width:56px;height:44px;padding:0 8px;border-radius:10px;border:2px solid rgba(255,255,255,.4);background:rgba(20,24,30,.6);color:#fff;font:600 10px system-ui,sans-serif;display:flex;flex-direction:column;align-items:center;justify-content:center;touch-action:none;line-height:1.15}
.tc-chip small{font-size:9px;opacity:.7}
.tc-chip small:empty{display:none}
.tc-chip.on{background:rgba(255,255,255,.85);color:#111}
.tc-chip.on small{opacity:.6}
.tc-rotate{position:fixed;inset:0;z-index:20;background:#0b0d10;color:#fff;font:600 18px system-ui,sans-serif;display:none;align-items:center;justify-content:center;text-align:center;padding:24px}
@keyframes tc-ping{0%,100%{box-shadow:0 0 0 0 rgba(150,200,255,.55)}50%{box-shadow:0 0 0 8px rgba(150,200,255,0)}}
@media (orientation:portrait){.tc-rotate{display:flex}}
`;

type LockableOrientation = ScreenOrientation & { lock?: (o: string) => Promise<void> };

/** Builds the on-screen controls. Returns a dispose function that removes every listener and element. */
export function mountTouchControls(state: TouchState): () => void {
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
  // SPRINT only exists where it is a weapon (aircraft rockets, a drone's boost); on foot a full push of the stick sprints.
  const sprint = button('tc-sprint', 'ROCKETS');
  const use = button('tc-use', 'ENTER');
  const fire = button('tc-fire', 'FIRE');
  const gas = button('tc-gas', 'GAS');
  const brake = button('tc-brake', 'BRAKE');
  const drift = button('tc-drift', 'DRIFT');
  const dive = button('tc-dive', 'DIVE');
  const rise = button('tc-rise', 'RISE');
  const jump = button('tc-jump', 'JUMP');
  const crouch = button('tc-crouch', 'CROUCH');
  const fs = button('tc-fs', '⛶');
  const swap = button('tc-switch', 'WEAPON');
  const reload = button('tc-reload', 'RELOAD');
  // AIM toggles aiming down the sights of the gun in hand (any gun that has them).
  const scope = button('tc-scope', 'AIM');
  // Flying: a salvo of countermeasure flares. In a tank: the smoke dischargers.
  const flare = button('tc-flare', 'FLARE');
  // The C4 detonator: every charge we have out goes off.
  const boom = button('tc-boom', 'BOOM');
  // MORE opens the rarely used actions: grenade, the drones and the weapon slots.
  const more = button('tc-more', '⋯');
  const panel = el('div', 'tc-panel');
  const actions = el('div', 'tc-row');
  const slotRow = el('div', 'tc-row');
  panel.append(actions, slotRow);
  const buttons: Record<ButtonId, HTMLElement> = { fire, sprint, use, gas, brake, drift, dive, rise, jump, crouch, swap, reload, scope, flare, boom, more };
  layer.append(...Object.values(buttons), panel);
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
    closePanel();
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
    closePanel();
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
  // `look` buttons (the triggers) also turn the view while held, like PUBG: the finger on FIRE can drag to aim.
  const hold = (node: HTMLElement, set: (down: boolean) => void, look = false): void => {
    let id = -1;
    let px = 0;
    let py = 0;
    on(node, 'pointerdown', (e: PointerEvent) => {
      e.stopPropagation();
      id = e.pointerId;
      px = e.clientX;
      py = e.clientY;
      node.setPointerCapture(id);
      node.classList.add('on');
      set(true);
    });
    if (look) on(node, 'pointermove', (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      state.lookDx += (e.clientX - px) * LOOK_SENSITIVITY;
      state.lookDy += (e.clientY - py) * LOOK_SENSITIVITY;
      px = e.clientX;
      py = e.clientY;
    });
    for (const t of ['pointerup', 'pointercancel']) on(node, t, (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      id = -1;
      node.classList.remove('on');
      set(false);
    });
  };
  hold(sprint, (d) => { state.sprint = d; });
  // Either trigger fires; a finger lifting off one doesn't let go while the other is down.
  hold(fire, (d) => { state.fire = d; }, true);
  hold(gas, (d) => { state.gas = d; });
  hold(brake, (d) => { state.brake = d; });
  hold(drift, (d) => { state.handbrake = d; });
  hold(dive, (d) => { state.dive = d; });
  hold(rise, (d) => { state.rise = d; });
  // In a drone's seat the button is the way back to the body (Escape does that).
  hold(use, (d) => { if (d) { if (state.drone) state.taps.push('Escape'); else state.usePressed = true; } });
  hold(jump, (d) => { if (d) state.jumpPressed = true; state.jumpHeld = d; });
  // One stance button: a tap crouches (or stands), holding it goes prone. Held, it's also the jetpack's let-down.
  let proneTimer = 0;
  let wentProne = false;
  hold(crouch, (d) => {
    state.crouchHeld = d;
    clearTimeout(proneTimer);
    if (d) {
      wentProne = false;
      proneTimer = window.setTimeout(() => { wentProne = true; state.pronePressed = true; }, PRONE_HOLD_MS);
    } else if (!wentProne) state.crouchPressed = true;
  });
  cleanups.push(() => clearTimeout(proneTimer));
  hold(swap, (d) => { if (d) state.switchPressed = true; });
  hold(reload, (d) => { if (d) state.reloadPressed = true; });
  hold(flare, (d) => { if (d) state.flarePressed = true; });
  hold(boom, (d) => { if (d) state.detonatePressed = true; });
  on(scope, 'pointerdown', (e: PointerEvent) => {
    e.stopPropagation();
    state.scope = !state.scope;
  });
  const closePanel = (): void => { panel.classList.remove('open'); more.classList.remove('on'); };
  const chip = (parent: HTMLElement, label: string, sub: string, run: () => void, lit = false): void => {
    const c = el('div', `tc-chip${lit ? ' on' : ''}`);
    c.innerHTML = `<span></span><small></small>`;
    c.firstElementChild!.textContent = label;
    c.lastElementChild!.textContent = sub;
    on(c, 'pointerdown', (e: PointerEvent) => { e.stopPropagation(); run(); closePanel(); });
    parent.append(c);
  };
  actions.replaceChildren();
  chip(actions, 'CONTROLS', '', () => requestControls());
  chip(actions, 'GRENADE', '', () => state.taps.push('KeyF'));
  chip(actions, 'DRONE', '', () => state.taps.push('KeyJ'));
  chip(actions, 'BOMB DRONE', '', () => state.taps.push('KeyK'));
  chip(actions, 'ROBOT DOG', '', () => state.taps.push('KeyL'));
  let slotKey = '';
  const renderSlots = (): void => {
    const key = state.slots.map((x) => `${x.slot}${x.on ? '*' : ''}`).join(',');
    if (key === slotKey) return;
    slotKey = key;
    slotRow.replaceChildren();
    for (const x of state.slots.filter((x) => !x.extra && x.name.toUpperCase() !== 'ROBOT DOG')) chip(slotRow, x.name.toUpperCase(), '', () => { state.pick = x.slot; }, x.on);
  };
  on(more, 'pointerdown', (e: PointerEvent) => {
    e.stopPropagation();
    const open = panel.classList.toggle('open');
    more.classList.toggle('on', open);
    if (open) renderSlots();
  });
  on(fs, 'pointerdown', (e: PointerEvent) => {
    e.stopPropagation();
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen?.().then(() => (screen.orientation as LockableOrientation).lock?.('landscape')).catch(() => undefined);
  });

  // Keep the button set in step with the game: each state shows only its own buttons, where its layout puts them.
  let shown = '';
  const apply = (key: ReturnType<typeof layoutKey>, ids: ButtonId[]): void => {
    for (const id of Object.keys(buttons) as ButtonId[]) {
      const node = buttons[id];
      const spot = SPOTS[key][id];
      if (!spot || !ids.includes(id)) {
        node.style.display = 'none';
        continue;
      }
      node.style.display = 'flex';
      node.style.width = node.style.height = `${spot.s}px`;
      node.style.bottom = `calc(var(--sb) + ${spot.b}px)`;
      node.style.right = spot.r !== undefined ? `calc(var(--sr) + ${spot.r}px)` : '';
      node.style.left = spot.l !== undefined ? `calc(var(--sl) + ${spot.l}px)` : '';
      node.classList.toggle('big', spot.s >= 80);
    }
    if (!ids.includes('more')) closePanel();
  };
  const sync = window.setInterval(() => {
    const w = state.weapon;
    // Aiming switches off with a weapon you can't aim down (a melee weapon). In a tank the button is the machine gun.
    if (!w.scope && !(state.driving && (state.tank || state.himars))) state.scope = false;
    const ls: LayoutState = {
      driving: state.driving, flying: state.flying, jet: state.jet, gun: state.gun, driveBy: state.driveBy, tank: state.tank, himars: state.himars,
      swimming: state.swimming, riding: state.riding, board: state.board, drone: state.drone, usable: state.usable, useLabel: state.useLabel,
      melee: w.melee, sights: w.scope, reloadLabel: state.reloadLabel, charges: state.charges, jetWing: state.jetWing, stomp: state.stomp, sub: state.sub, aboard: state.aboard, station: state.station, missile: state.missile,
    };
    const key = layoutKey(ls);
    const ids = visibleButtons(ls);
    const sig = `${key}:${ids.join(',')}`;
    if (sig !== shown) {
      shown = sig;
      apply(key, ids);
    }
    layer.classList.toggle('tc-car', state.driving);
    layer.classList.toggle('tc-fly', state.flying);
    layer.classList.toggle('tc-foot', !state.driving && !state.riding);
    layer.classList.toggle('tc-swim', !state.driving && !state.riding && state.swimming);
    crouch.classList.toggle('low', state.stance !== 0);
    const stance = state.stance === 2 ? 'PRONE' : 'CROUCH';
    if (crouch.textContent !== stance) crouch.textContent = stance;
    const ride = state.flying || state.drone ? 'CLIMB' : state.riding ? (state.board ? 'OLLIE' : 'HOP') : 'RISE';
    if (rise.textContent !== ride) rise.textContent = ride;
    const under = state.flying || state.drone ? 'DESCEND' : state.riding ? 'SHOVE' : 'DIVE';
    if (dive.textContent !== under) dive.textContent = under;
    const ahead = state.driving && state.ship ? 'AHEAD' : 'GAS';
    if (gas.textContent !== ahead) gas.textContent = ahead;
    const astern = state.driving && state.ship ? 'ASTERN' : 'BRAKE';
    if (brake.textContent !== astern) brake.textContent = astern;
    // At the destroyer's helm the handbrake button sounds her horn.
    const blast = state.driving && state.ship ? 'HORN' : 'DRIFT';
    if (drift.textContent !== blast) drift.textContent = blast;
    use.textContent = state.drone ? 'EXIT' : state.useLabel || (state.driving ? 'EXIT' : 'ENTER');
    const scopeLabel = state.driving && state.tank ? 'MG' : state.driving && state.himars ? 'LAY' : 'AIM';
    if (scope.textContent !== scopeLabel) scope.textContent = scopeLabel;
    scope.classList.toggle('on', state.scope);
    const fireLabel = state.fireLabel || (state.driving && state.tank ? 'CANNON' : state.driving && state.himars ? 'SALVO' : state.driving ? 'SHOOT' : state.drone === 3 ? 'FIRE' : state.drone ? 'DROP' : w.melee ? 'SWING' : 'FIRE');
    fire.textContent = fireLabel;
    const again = state.flying ? 'GEAR' : state.missile ? 'MODE' : state.reloadLabel || 'RELOAD';
    if (reload.textContent !== again) reload.textContent = again;
    const sprintLabel = state.drone === 3 ? 'TROT' : state.drone ? 'BOOST' : state.jet ? 'MISSILE' : 'ROCKETS';
    if (sprint.textContent !== sprintLabel) sprint.textContent = sprintLabel;
    const counter = state.driving && state.tank && !state.flying ? 'SMOKE' : !state.driving && !state.flying && state.jetWing === 1 ? 'JET' : !state.driving && !state.flying && state.stomp ? 'STOMP' : 'FLARE';
    if (flare.textContent !== counter) flare.textContent = counter;
    const hop = state.jetpack ? 'THRUST' : state.jumpLabel || 'JUMP';
    if (jump.textContent !== hop) jump.textContent = hop;
    const label = state.flying ? 'HOVER' : state.driving && state.aboard ? 'SEAT' : w.name.toUpperCase() || 'WEAPON';
    if (swap.textContent !== label) swap.textContent = label;
    if (panel.classList.contains('open')) renderSlots();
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
