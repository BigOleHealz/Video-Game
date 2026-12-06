import { COASTAL_GUN_RACK } from '@game/shared';
import { SpeedGauge, type SpeedUnit } from './speedometer';
import { control } from './input-hints';
import { FUEL_FULL, knots, LOW_FUEL, MAX_HEALTH, TELEGRAPH_NAMES, MAX_STARS, STARTING_WEAPONS, weaponBit, WEAPONS, type WantedView } from '@game/shared';

const CSS = `
.hud{position:fixed;inset:0;pointer-events:none;z-index:5;font:600 14px system-ui,sans-serif;color:#fff;text-shadow:0 0 2px rgba(0,0,0,.9),0 0 2px rgba(0,0,0,.9),0 1px 3px rgba(0,0,0,.8),0 0 12px rgba(0,0,0,.35)}
.hud-cross{position:absolute;left:50%;top:50%;width:22px;height:22px;margin:-11px 0 0 -11px}
.hud-cross i{position:absolute;background:rgba(255,255,255,.9);box-shadow:0 0 2px rgba(0,0,0,.8)}
.hud-cross i:nth-child(1){left:10px;top:0;width:2px;height:7px}.hud-cross i:nth-child(2){left:10px;bottom:0;width:2px;height:7px}
.hud-cross i:nth-child(3){top:10px;left:0;width:7px;height:2px}.hud-cross i:nth-child(4){top:10px;right:0;width:7px;height:2px}
.hud-hit{position:absolute;left:50%;top:50%;width:30px;height:30px;margin:-15px 0 0 -15px;opacity:0;transition:opacity .15s}
.hud-hit i{position:absolute;left:14px;top:0;width:2px;height:30px;background:#fff}.hud-hit i+i{transform:rotate(90deg)}
.hud-hit{transform:rotate(45deg)}.hud-hit.on{opacity:1;transition:none}.hud-hit.head i{background:#ff4b3a}
.hud-health{position:absolute;left:calc(env(safe-area-inset-left) + 20px);bottom:calc(env(safe-area-inset-bottom) + 20px);width:180px;height:10px;border-radius:5px;background:rgba(0,0,0,.45);overflow:hidden}
.hud-health b{display:block;height:100%;background:#e9e6df;transition:width .12s}
.hud-health.low b{background:#ff4b3a}
.hud-armor{position:absolute;left:calc(env(safe-area-inset-left) + 20px);bottom:calc(env(safe-area-inset-bottom) + 12px);width:180px;height:5px;border-radius:3px;background:rgba(0,0,0,.45);overflow:hidden;display:none}
.hud-armor b{display:block;height:100%;background:#6fb7ff;transition:width .12s}
.hud-ammo.out{color:#ff8a7a}
.hud-car{position:absolute;left:calc(env(safe-area-inset-left) + 20px);bottom:calc(env(safe-area-inset-bottom) + 36px);width:180px;height:6px;border-radius:3px;background:rgba(0,0,0,.45);overflow:hidden;display:none}
.hud-car b{display:block;height:100%;background:#7fb2e5}.hud-car.low b{background:#ff8a2a}
.hud-air{position:absolute;left:calc(env(safe-area-inset-left) + 20px);bottom:calc(env(safe-area-inset-bottom) + 36px);width:180px;height:6px;border-radius:3px;background:rgba(0,0,0,.45);overflow:hidden;display:none}
.hud-air b{display:block;height:100%;background:#8fe3f0}
.hud-scuba{position:absolute;left:calc(env(safe-area-inset-left) + 20px);bottom:calc(env(safe-area-inset-bottom) + 48px);width:180px;display:none;font:600 10px/1 system-ui,sans-serif;letter-spacing:.08em;color:#d8f6ff;text-shadow:0 1px 2px #000}
.hud-scuba span{display:block;margin-bottom:3px}.hud-scuba b{display:block;height:6px;border-radius:3px;background:rgba(0,0,0,.45);overflow:hidden}.hud-scuba i{display:block;height:100%;background:#f2d25a}
.hud-scuba.low i{background:#ff5a3a;animation:hud-blink .5s steps(2) infinite}.hud-scuba.low span{color:#ffb4a0}.hud-air.low b{background:#ff8a2a;animation:hud-blink .5s steps(2) infinite}
.hud-scooter{position:absolute;left:calc(env(safe-area-inset-left) + 20px);bottom:calc(env(safe-area-inset-bottom) + 94px);width:180px;font:700 10px system-ui,sans-serif;letter-spacing:.08em;color:#ffd84a;text-shadow:0 0 2px rgba(0,0,0,.9),0 0 2px rgba(0,0,0,.9),0 1px 3px rgba(0,0,0,.8),0 0 12px rgba(0,0,0,.35);display:none}
.hud-scooter i{display:block;height:5px;margin-top:2px;border-radius:3px;background:rgba(0,0,0,.45);overflow:hidden}.hud-scooter b{display:block;height:100%;background:#ffd84a}.hud-scooter.low b{background:#ff8a2a}
.hud-deep{position:absolute;inset:0;background:radial-gradient(ellipse at 50% 30%,rgba(20,90,95,0),rgba(3,28,34,.55));opacity:0;transition:opacity .25s}
.hud-fuel{position:absolute;left:calc(env(safe-area-inset-left) + 20px);bottom:calc(env(safe-area-inset-bottom) + 48px);font-size:12px;letter-spacing:.06em;display:none}
.hud-fuel.low{color:#ffb02a}.hud-fuel.empty{color:#ff4b3a}
.hud-ammo{position:absolute;left:calc(env(safe-area-inset-left) + 20px);bottom:calc(env(safe-area-inset-bottom) + 38px);font-size:13px;letter-spacing:.04em}
.hud-ammo span{font-size:24px;margin-right:4px}
.hud-hurt{position:absolute;inset:0;box-shadow:inset 0 0 120px 30px rgba(170,0,0,.55);opacity:0;transition:opacity .4s}
.hud-hurt.on{opacity:1;transition:none}
.hud-dead{position:absolute;inset:0;display:none;align-items:center;justify-content:center;background:rgba(40,0,0,.35);font-size:28px;letter-spacing:.08em}
.hud-dead.on{display:flex}
.hud-cash{position:absolute;right:calc(env(safe-area-inset-right) + 20px);top:calc(env(safe-area-inset-top) + 14px);font-size:22px;letter-spacing:.03em;color:#8fe592;font-variant-numeric:tabular-nums}
.hud-cash i{position:absolute;right:0;top:26px;font-style:normal;font-size:15px;opacity:0;transition:opacity .9s,transform .9s}
.hud-cash i.on{opacity:1;transform:translateY(-4px);transition:none}.hud-cash i.minus{color:#ff8a7a}
.hud-wanted{position:absolute;right:calc(env(safe-area-inset-right) + 20px);top:calc(env(safe-area-inset-top) + 48px);text-align:right;font-size:12px;font-weight:700;letter-spacing:.06em}
.hud-wanted .stars{font-size:26px;letter-spacing:2px;color:rgba(255,255,255,.28)}.hud-wanted .stars b{color:#fff;font-weight:inherit}
.hud-wanted.pursuit .stars b{color:#ffd23a;animation:hud-blink .5s steps(2) infinite}
@keyframes hud-blink{50%{color:#4aa3ff}}
.hud-wanted.off{color:rgba(255,255,255,.82)}
.hud-slots{position:absolute;left:calc(env(safe-area-inset-left) + 20px);bottom:calc(env(safe-area-inset-bottom) + 72px);display:flex;gap:6px;font-size:10px;letter-spacing:.05em}
.hud-slots span{padding:2px 6px;border-radius:3px;background:rgba(0,0,0,.45);color:rgba(255,255,255,.8)}.hud-slots span.on{background:rgba(255,255,255,.85);color:#111;text-shadow:none}.hud-slots span.hint{background:none;padding-left:0;color:rgba(255,255,255,.85)}
.hud-toast{position:absolute;left:50%;top:22%;transform:translateX(-50%);font-size:15px;letter-spacing:.1em;opacity:0;transition:opacity .6s}.hud-toast.on{opacity:1;transition:none}
.hud-scope{position:absolute;inset:0;display:none;background:radial-gradient(circle at 50% 50%,transparent 0,transparent 33vmin,rgba(0,0,0,.6) 33.4vmin,#000 34.5vmin)}
.hud-scope.on{display:block}
.hud-scope i{position:absolute;left:50%;top:50%;background:rgba(0,0,0,.85)}
.hud-scope i:nth-child(1){width:1px;height:66vmin;margin:-33vmin 0 0 0}.hud-scope i:nth-child(2){height:1px;width:66vmin;margin:0 0 0 -33vmin}
.hud-scope i:nth-child(3){width:5px;height:5px;margin:-2.5px 0 0 -2.5px;border-radius:50%;background:#c0261c}
.hud-scope.on~.hud-cross,.hud-scope.on~.hud-slots{display:none}
.hud-scope u,.hud-scope s{position:absolute;left:50%;top:50%;pointer-events:none}
.hud-scope u{width:40vmin;height:4px;margin:-2px 0 0 -20vmin;background:radial-gradient(circle,rgba(0,0,0,.9) 1.3px,transparent 1.8px) center/4vmin 4px repeat-x}
.hud-scope s{width:4px;height:40vmin;margin:-20vmin 0 0 -2px;background:radial-gradient(circle,rgba(0,0,0,.9) 1.3px,transparent 1.8px) center/4px 4vmin repeat-y}
.hud-scope b{position:absolute;background:rgba(0,0,0,.9)}
.hud-scope b:nth-of-type(1){left:calc(50% - 33vmin);width:12vmin;top:50%;height:4px;margin-top:-2px}.hud-scope b:nth-of-type(2){left:calc(50% + 21vmin);width:12vmin;top:50%;height:4px;margin-top:-2px}
.hud-scope b:nth-of-type(3){top:calc(50% + 21vmin);height:12vmin;left:50%;width:4px;margin-left:-2px}
.hud-scope em{position:absolute;left:50%;top:calc(50% + 35.5vmin);transform:translateX(-50%);font-style:normal;font-size:12px;letter-spacing:.12em;color:rgba(255,255,255,.75);white-space:nowrap;font-variant-numeric:tabular-nums}
.hud-scope em q{display:inline-block;vertical-align:middle;width:60px;height:4px;margin-left:10px;border-radius:2px;background:rgba(255,255,255,.2);overflow:hidden;quotes:none}
.hud-scope em q:before{content:'';display:block;height:100%;width:var(--breath,100%);background:#dfe9f2}.hud-scope em.winded q:before{background:#ff8a7a}
.hud-flight{position:absolute;left:50%;bottom:calc(env(safe-area-inset-bottom) + 18px);transform:translateX(-50%);text-align:center;font-size:12px;letter-spacing:.08em;display:none;font-variant-numeric:tabular-nums}
.hud-flight b{display:block;font-size:20px;letter-spacing:.04em;margin-bottom:2px}.hud-flight .warn{color:#ffb02a}
.hud-stick{position:absolute;left:calc(50% - 190px);bottom:calc(env(safe-area-inset-bottom) + 20px);width:30px;height:46px;display:none;font-size:9px;letter-spacing:.1em;text-align:center}
.hud-stick s{position:absolute;left:13px;top:0;width:4px;height:46px;background:rgba(255,255,255,.22);border-radius:2px}.hud-stick s:after{content:'';position:absolute;left:-3px;top:22px;width:10px;height:1px;background:rgba(255,255,255,.55)}
.hud-stick u{position:absolute;left:8px;top:20px;width:14px;height:6px;border-radius:3px;background:#fff;box-shadow:0 0 2px rgba(0,0,0,.7)}
.hud-stick em{position:absolute;left:-10px;right:-10px;bottom:-14px;font-style:normal;opacity:.7}
.hud-gun{position:absolute;left:0;top:0;width:30px;height:30px;margin:-15px 0 0 -15px;border:2px solid rgba(255,255,255,.75);border-radius:50%;box-shadow:0 0 2px rgba(0,0,0,.7),inset 0 0 2px rgba(0,0,0,.7);display:none;pointer-events:none}
.hud-gun.loading{border-color:rgba(255,190,90,.6);border-style:dashed}
.hud-tank{position:absolute;left:calc(env(safe-area-inset-left) + 20px);bottom:calc(env(safe-area-inset-bottom) + 70px);font-size:13px;letter-spacing:.06em;display:none}
.hud-tank b{display:block;width:120px;height:4px;margin-top:4px;background:rgba(255,255,255,.2)}.hud-tank b i{display:block;height:100%;background:#fff}
.hud-tank small{display:block;opacity:.7;font-size:11px;margin-top:3px}
.hud-mortar{position:absolute;left:50%;bottom:calc(env(safe-area-inset-bottom) + 96px);transform:translateX(-50%);font-size:13px;letter-spacing:.06em;text-align:center;display:none;text-shadow:0 0 2px rgba(0,0,0,.9),0 0 2px rgba(0,0,0,.9),0 1px 3px rgba(0,0,0,.8),0 0 12px rgba(0,0,0,.35)}
.hud-c4{position:absolute;left:50%;bottom:calc(env(safe-area-inset-bottom) + 96px);transform:translateX(-50%);font-size:12px;letter-spacing:.08em;display:none;text-shadow:0 0 2px rgba(0,0,0,.9),0 0 2px rgba(0,0,0,.9),0 1px 3px rgba(0,0,0,.8),0 0 12px rgba(0,0,0,.35)}
.hud-mortar small{display:block;opacity:.7;font-size:11px;margin-top:3px}
.hud-mortar.warn span{color:#ff4a3a;font-weight:600}
.hud-himars{position:absolute;left:50%;bottom:calc(env(safe-area-inset-bottom) + 96px);transform:translateX(-50%);font-size:13px;letter-spacing:.06em;text-align:center;display:none;text-shadow:0 0 2px rgba(0,0,0,.9),0 0 2px rgba(0,0,0,.9),0 1px 3px rgba(0,0,0,.8),0 0 12px rgba(0,0,0,.35)}
.hud-himars b{display:block;width:160px;height:4px;margin:5px auto 0;background:rgba(255,255,255,.2)}.hud-himars b i{display:block;height:100%;background:#fff}
.hud-himars small{display:block;opacity:.7;font-size:11px;margin-top:4px}
@media (pointer:coarse){.hud-slots{display:none}.hud-stick{display:none!important}.hud-flight{bottom:calc(env(safe-area-inset-bottom) + 200px)}.hud-flight i{display:none}.hud-air{bottom:calc(env(safe-area-inset-bottom) + 148px)}.hud-scuba{bottom:calc(env(safe-area-inset-bottom) + 160px)}.hud-scooter{bottom:calc(env(safe-area-inset-bottom) + 186px)}.hud-car{bottom:calc(env(safe-area-inset-bottom) + 148px)}.hud-fuel{bottom:calc(env(safe-area-inset-bottom) + 160px)}.hud-ammo{left:44%;transform:translateX(-50%);text-align:center;white-space:nowrap;bottom:calc(env(safe-area-inset-bottom) + 20px);font-size:11px}.hud-ammo span{font-size:18px}.hud-health{left:44%;transform:translateX(-50%);bottom:calc(env(safe-area-inset-bottom) + 12px)}.hud-armor{left:44%;transform:translateX(-50%);bottom:calc(env(safe-area-inset-bottom) + 6px)}.hud-tank{left:50%;transform:translateX(-50%);top:calc(env(safe-area-inset-top) + 52px);bottom:auto;text-align:center}.hud-tank b{margin:4px auto 0}.hud-tank small{display:none}}
`;

export interface HudState {
  health: number;
  weapon: number;
  ammo: number;
  /** Spare rounds for the gun in hand (zombie rooms, where reloads are finite); undefined where reloads are free. */
  reserve?: number | undefined;
  /** Armor left, 0..1 (zombie rooms); undefined or 0 hides the bar. */
  armor?: number | undefined;
  reloading: boolean;
  driving: boolean;
  /** At the wheel of a car, boat or other non-aircraft vehicle: its forward speed and top speed (m/s), and the unit to show. */
  speedo?: { speed: number; top: number; unit: SpeedUnit } | undefined;
  /** Health of the car being driven, 0..1. */
  car?: number | undefined;
  wanted?: WantedView | undefined;
  /** In the water: no gun, and breath shows while it's below full (0..1). */
  swimming?: boolean;
  /** Playing basketball or volleyball: Fire is the ball, so the guns and ammo are put away. */
  sport?: boolean;
  /** Diving with the speargun ready: the crosshair shows for it. */
  spear?: boolean;
  /** The fishing rod is out (it replaces the gun in the hands): the weapon panel names it instead of the gun's ammo. */
  rod?: boolean;
  air?: number | undefined;
  /** Wearing scuba in the water: the tank's air left (0..1) and the seconds it stands for. */
  scuba?: { left: number; seconds: number } | undefined;
  /** The diver scooter is out: its battery, 0..1 (scooter.ts). */
  scooter?: number | undefined;
  /** How far under water the camera is, 0..1, for the murk over the view. */
  underwater?: number;
  cash?: number | undefined;
  /** Weapons carried, a bit per WEAPONS index. */
  owned?: number | undefined;
  /** Looking through a scope. */
  scoped?: boolean | undefined;
  /** Through a scope with a zoom ring: its magnification, and the breath left to hold (0..1, `winded` once it ran out). */
  scopeZoom?: number | undefined;
  breath?: number | undefined;
  winded?: boolean | undefined;
  /** On a phone: pinch zooms the scope, and there's no breath to hold. */
  touchScope?: boolean | undefined;
  /** In a tank: how loaded the main gun is (0 just fired, 1 ready). */
  tank?: number | undefined;
  /** At the destroyer's 5-inch (warship-guns.ts): rounds in the drum, how loaded the next is (0..1), seconds of drum refill left. Shown in the tank's box. */
  naval?: NavalGunView | undefined;
  /** At the destroyer's Phalanx or a 25 mm mount (warship-mounts.ts): its name, and the Phalanx's barrel heat. Shown in the tank's box. */
  mount?: MountView | undefined;
  /** At the destroyer's missile station. */
  missiles?: MissileView | undefined;
  /** In a tank: smoke salvos left in the dischargers. */
  smoke?: number | undefined;
  /** Where the tank's gun points on screen (px), or null off screen. */
  gunAt?: { x: number; y: number } | null;
  /** Manning a Black Hawk's door gun: `gunAt` is where its rounds go (it stops at its arc while the view looks on). */
  doorGun?: boolean;
  /** Looking down a gun's own sights: they are the aim, so the crosshair goes. */
  sights?: boolean | undefined;
  /** Tank of the car being driven, 0..100. */
  fuel?: number | undefined;
  /** Stopped at a pump: the name of the station. */
  pump?: string | undefined;
  /** At a submarine's controls: how deep its keel is (m), shown where a car's fuel is. */
  depth?: number | undefined;
  /** At the destroyer's helm: the telegraph, her speed, the rudder and the water under her keel, where a car's fuel is. */
  helm?: HelmView | undefined;
  /** Flying: the readout over the bottom of the screen. */
  flight?: FlightView | undefined;
  /** With the mortar out: the range its aim is set to (m) and the shell's time of flight (s). */
  /** C4 in hand with charges out: the hint to set them off (touch has the BOOM button instead). */
  detonate?: boolean | undefined;
  mortar?: (MortarReadoutState & { touch?: boolean }) | undefined;
  /** At a HIMARS's wheel: the pod's state, the salvo's range and flight time once laid, and how loaded the pod is (0..1). */
  himars?: HimarsView | undefined;
}

/** The key that picks weapon `i` (input.ts): 1 to 9, then 0, minus, equals and the right bracket. */
export function slotKey(i: number): string {
  return i < 9 ? String(i + 1) : (['0', '-', '=', ']'][i - 9] ?? '');
}

/** What the mortar's readout is given: carried, setting up or laid, and why it won't fire. */
export interface MortarReadoutState {
  range: number;
  flight: number;
  /** Under cover: the first stretch of the arc is blocked, so the tube won't fire. */
  blocked?: boolean;
  ready?: boolean;
  carried?: boolean;
  /** The next round is going down the tube. */
  reloading?: boolean;
  /** The spot is held at the edge of the tube's reach (mortar-aim.ts mortarEdge). */
  edge?: 'far' | 'near' | null;
  /** A click just failed to fire: the line flashes red. */
  refused?: boolean;
}

/** What the HIMARS readout shows. */
export interface HimarsView {
  /** stowed: pod down; laying: coming onto the aim; blocked: something over the first second of flight; ready: laid and loaded. */
  state: 'stowed' | 'laying' | 'blocked' | 'ready';
  range?: number | undefined;
  flight?: number | undefined;
  /** The bar: the pod's reload while it's empty, else how many rockets it holds (0..1). */
  load: number;
  /** Rockets left in the pod (0..6). */
  rounds: number;
}

/** The HIMARS readout's top line. Pure, for tests. */
export function himarsLine(h: HimarsView): string {
  const rockets = `${h.rounds} ROCKET${h.rounds === 1 ? '' : 'S'}`;
  if (h.rounds === 0) return 'RELOADING POD';
  if (h.state === 'stowed') return `${rockets} READY · RIGHT-CLICK: RAISE THE POD`;
  if (h.state === 'blocked') return 'NO CLEAR SHOT · MOVE INTO THE OPEN';
  const at = h.range !== undefined && h.flight !== undefined ? `RANGE ${Math.round(h.range)} m · ${h.flight.toFixed(1)} s` : '';
  return h.state === 'laying' ? `LAYING POD${at ? ` · ${at}` : ''}` : `${at} · ${rockets} READY`;
}

/** The mortar's readout: range and time of flight, or why it won't fire. Pure, for tests. */
export function mortarLine(range: number, flight: number, blocked = false, edge: 'far' | 'near' | null = null): string {
  if (blocked) return 'UNDER COVER · MOVE INTO THE OPEN';
  const label = edge === 'far' ? 'MAX RANGE' : edge === 'near' ? 'MIN RANGE' : 'RANGE';
  return `${label} ${Math.round(range)} m · ${flight.toFixed(1)} s`;
}

/** The mortar's readout and the hint under it, carried, setting up or laid, and whether it shows red. Pure, for tests. */
export function mortarReadout(m: MortarReadoutState, touch = false): { line: string; hint: string; warn: boolean } {
  if (m.carried) return { line: 'MORTAR', hint: touch ? 'FIRE: SET IT DOWN' : 'LEFT-CLICK: SET IT DOWN', warn: false };
  const hint = touch ? 'DRAG: MOVE TARGET · FIRE · USE: PICK UP' : 'MOUSE: MOVE TARGET · LEFT-CLICK: FIRE · E: PICK UP';
  const line = mortarLine(m.range, m.flight, m.blocked, m.edge);
  const warn = !!m.blocked || !!m.refused;
  if (!m.ready) return { line: `SETTING UP… · ${line}`, hint, warn };
  if (m.reloading && !m.blocked) return { line: `LOADING… · ${line}`, hint, warn };
  return { line, hint, warn };
}

/** What the flight readout shows. */
export interface FlightView {
  jet: boolean;
  /** Height over the ground under it (m), and airspeed (m/s). */
  altitude: number;
  speed: number;
  /** Rotor rpm or throttle, 0..1. */
  power: number;
  /** Jet: nozzle 0 aft .. 1 down, whether the hover is set, gear up. */
  nozzle?: number;
  hover?: boolean;
  gearUp?: boolean;
  /** Too slow for the wings (jet, nozzle aft, airborne). */
  stall?: boolean;
  /** It carries a gun (the crosshair shows). */
  gun: boolean;
  /** Countermeasure flares left (X dispenses a salvo). */
  flares?: number;
  /** The jet's stick on its wings, -1 push .. 1 pull (the mouse's vertical): drawn as a small gauge. */
  stick?: number;
}

/** The flight readout's two lines (and the key hints on a desktop). Pure, for tests. */
export function flightLines(f: FlightView): { top: string; mode: string } {
  const top = `${Math.round(Math.max(0, f.altitude))} m · ${Math.round(f.speed * 3.6)} km/h`;
  const flares = f.flares !== undefined ? ` · FLARES ${f.flares}` : '';
  if (!f.jet) return { top, mode: `ROTOR ${Math.round(f.power * 100)}%${flares}` };
  const nozzle = f.hover ? 'HOVER' : (f.nozzle ?? 0) < 0.02 ? 'WINGBORNE' : `NOZZLE ${Math.round((f.nozzle ?? 0) * 90)}°`;
  const mode = `${f.stall ? 'STALL · ' : ''}${nozzle} · THR ${Math.round(f.power * 100)}% · GEAR ${f.gearUp ? 'UP' : 'DOWN'}${flares}`;
  return { top, mode };
}

/** The destroyer's helm readout: the telegraph notch, speed through the water, the rudder and the water under her keel (m). */
export interface HelmView {
  notch: number;
  speed: number;
  rudder: number;
  keel: number;
}

/** The rudder's full throw (degrees), for the readout. */
const RUDDER_DEGREES = 35;

/**
 * The helm's line: "AHEAD FULL · 23 KN · RUDDER 12° STBD · 14 M UNDER KEEL", with how worried to be about the depth:
 * amber under 3 m of water under the keel, red under 1 m (she's about to touch). Pure, for tests.
 */
export function helmLabel(h: HelmView): { text: string; level: 'ok' | 'low' | 'empty' } {
  const order = (TELEGRAPH_NAMES[h.notch] ?? 'Stop').toUpperCase();
  const kn = Math.round(Math.abs(knots(h.speed)));
  const deg = Math.round(Math.abs(h.rudder) * RUDDER_DEGREES);
  const rudder = deg === 0 ? 'RUDDER AMIDSHIPS' : `RUDDER ${deg}° ${h.rudder > 0 ? 'STBD' : 'PORT'}`;
  const keel = Math.max(0, h.keel);
  const depth = keel > 99 ? 'DEEP WATER' : `${keel < 10 ? keel.toFixed(1) : Math.round(keel)} M UNDER KEEL`;
  return { text: `${order} · ${kn}${h.speed < -0.05 ? ' KN ASTERN' : ' KN'} · ${rudder} · ${depth}`, level: keel < 1 ? 'empty' : keel < 3 ? 'low' : 'ok' };
}

/** The 5-inch gun's readout: the drum and the next round's load, or the drum's refill. */
export interface NavalGunView {
  rounds: number;
  load: number;
  refill: number;
  /** A Turtle Rocks battery gun's readout (coastal-guns.ts): its 3-inch and ready rack, instead of the 5-inch's drum. */
  coastal?: boolean;
}

/** A close-in mount's readout: which gun, and for the Phalanx how hot its barrels are (0..1) and whether they've locked out. */
export interface MountView {
  name: string;
  heat?: number;
  locked?: boolean;
}

/** "PHALANX · HEAT 40%", "PHALANX OVERHEATED", or "25 MM PORT". Pure, for tests. */
export function mountLine(m: MountView): string {
  const name = m.name.toUpperCase();
  if (m.heat === undefined) return name;
  return m.locked ? `${name} OVERHEATED` : `${name} · HEAT ${Math.round(m.heat * 100)}%`;
}

/** The missile station's readout (warship-missiles.ts): the mode up, its rounds, and what it needs before it can go. */
export interface MissileView {
  mode: number;
  rounds: number;
  /** Re-arming at her anchorage, 0..1 (0 when not). */
  rearm: number;
  /** Land attack: the distance to the aim point (m), or undefined out of reach. */
  range?: number | undefined;
  /** Anti-air: the seeker's progress to a lock, 0..1 (1 is locked). */
  lock?: number | undefined;
  touch?: boolean;
}

const MISSILE_NAMES = ['LAND ATTACK', 'ANTI-AIR', 'TORPEDO'];

/** "LAND ATTACK 4 · 1.8 KM", "ANTI-AIR 8 · LOCKING 40%", "TORPEDO 6 · RE-ARMING 20%" and its hint. Pure, for tests. */
export function missileReadout(m: MissileView): { line: string; hint: string } {
  const name = MISSILE_NAMES[m.mode] ?? 'MISSILES';
  const parts = [`${name} ${m.rounds}`];
  if (m.rounds <= 0) parts.push('EMPTY: RE-ARM AT THE BUOY');
  else if (m.mode === 0) parts.push(m.range === undefined ? 'OUT OF RANGE' : `${(m.range / 1000).toFixed(1)} KM`);
  else if (m.mode === 1) parts.push((m.lock ?? 0) >= 1 ? 'LOCKED' : (m.lock ?? 0) > 0 ? `LOCKING ${Math.round((m.lock ?? 0) * 100)}%` : 'NO LOCK');
  if (m.rearm > 0) parts.push(`RE-ARMING ${Math.round(m.rearm * 100)}%`);
  const touch = !!m.touch;
  const what = m.mode === 0 ? 'LAUNCH AT THE CROSSHAIR' : m.mode === 1 ? 'LAUNCH ONCE LOCKED' : 'TORPEDO';
  return { line: parts.join(' · '), hint: `${control('fire', touch).toUpperCase()}: ${what} · ${control('reload', touch).toUpperCase()}: MODE` };
}

const MOUNT_HINT = 'FIRE: GUN · ROCKETS CROSSING THE STREAM CAN BURST';
const CHAIN_HINT = 'FIRE: 25 MM · BURSTS ON BOATS AND AIRCRAFT';

const TANK_HINT = 'FIRE: CANNON · AIM: MACHINE GUN · X: SMOKE';
const NAVAL_HINT = 'FIRE: 5-INCH · THE MARKER IS WHERE IT LANDS';

const COASTAL_HINT = 'FIRE: 3-INCH · THE MARKER IS WHERE IT LANDS';

/**
 * "5-INCH READY · 17/20", "5-INCH LOADING · 16/20" or "DRUM REFILL 12 S"; at a battery gun "3-INCH READY · 11/12" or
 * "RACK REFILL 9 S". Pure, for tests.
 */
export function navalLine(n: NavalGunView): string {
  if (n.rounds <= 0) return `${n.coastal ? 'RACK' : 'DRUM'} REFILL ${Math.max(1, Math.ceil(n.refill))} S`;
  return `${n.coastal ? '3-INCH' : '5-INCH'} ${n.load >= 1 ? 'READY' : 'LOADING'} · ${n.rounds}/${n.coastal ? COASTAL_GUN_RACK : 20}`;
}

/** The fuel line over the car's health bar: the tank, or the fill while stopped at a pump. */
/** The submarine's depth gauge: whole metres under the surface, or SURFACED. Pure, for tests. */
export function depthLabel(depth: number): string {
  return depth < 0.5 ? 'SURFACED' : `DEPTH ${Math.round(depth)} M`;
}

export function fuelLabel(fuel: number, pump?: string): string {
  const pct = Math.max(0, Math.min(FUEL_FULL, fuel));
  if (pump) return pct >= FUEL_FULL ? `${pump.toUpperCase()} · TANK FULL` : `${pump.toUpperCase()} · FILLING ${Math.floor(pct)}%`;
  return pct <= 0 ? 'OUT OF FUEL' : `FUEL ${Math.max(1, Math.floor(pct))}%`;
}

/** Whether the crosshair shows: on foot, or under water with the speargun up; never driving, dead or looking down the sights. In a tank it shows where the turret is turning to. */
export function crosshairShown(s: Pick<HudState, 'health' | 'swimming' | 'spear' | 'sights' | 'tank' | 'naval' | 'mount' | 'missiles'> & { driving?: boolean }): boolean {
  if (s.tank !== undefined || s.naval !== undefined || s.mount !== undefined || s.missiles !== undefined) return s.health > 0;
  return s.health > 0 && !s.driving && !s.sights && (!s.swimming || !!s.spear);
}

/**
 * The ammo readout: rounds in the magazine over its size, or over the spare rounds where reloads are finite (zombie
 * rooms), with a nudge to buy more once the gun is dry. Pure, for tests.
 */
/** The weapon panel's text and whether it shows as out of ammo: the rod when it's out (#962), else the gun in hand. */
export function weaponPanel(s: Pick<HudState, 'weapon' | 'ammo' | 'reserve' | 'reloading' | 'rod'>): { html: string; out: boolean } {
  if (s.rod) return { html: '<span>FISHING ROD</span>', out: false };
  const w = WEAPONS[s.weapon];
  const name = (w?.name ?? '').toUpperCase();
  if (w?.kind === 'melee') return { html: `<span>${name}</span>`, out: false };
  return { html: s.reloading ? `<span>…</span>RELOADING` : ammoLine(s.ammo, w?.magazine ?? 0, s.reserve, name), out: s.reserve !== undefined && s.ammo + s.reserve === 0 };
}

export function ammoLine(ammo: number, magazine: number, reserve: number | undefined, name: string): string {
  if (reserve === undefined) return `<span>${ammo}</span>/ ${magazine} ${name}`;
  if (ammo + reserve === 0) return `<span>0</span>NO AMMO · BUY MORE ${name}`;
  return `<span>${ammo}</span>/ ${reserve} ${name}`;
}

/** Crosshair, health, ammo, hit markers, a damage flash and the death screen. DOM only; one dispose(). */
export class Hud {
  /** Whether this room has police at all (every mode has them today): without them there's no switch to offer. */
  police = true;
  private root = document.createElement('div');
  private style = document.createElement('style');
  private cross: HTMLElement;
  private hit: HTMLElement;
  private bar: HTMLElement;
  private health: HTMLElement;
  private ammo: HTMLElement;
  /** The weapon panel's HTML as last written (rewritten only when it changes). */
  private ammoHtml = '';
  private armorBox: HTMLElement;
  private armorBar: HTMLElement;
  private car: HTMLElement;
  private carBar: HTMLElement;
  private air: HTMLElement;
  private scuba: HTMLElement;
  private scubaBar: HTMLElement;
  private scubaText: HTMLElement;
  private scubaShown = '';
  private airBar: HTMLElement;
  private scooter: HTMLElement;
  private scooterBar: HTMLElement;
  private deep: HTMLElement;
  private fuel: HTMLElement;
  private fuelText = '';
  private hurt: HTMLElement;
  private dead: HTMLElement;
  private wanted: HTMLElement;
  private wantedKey = '';
  private cashValue: HTMLElement;
  private cashDelta: HTMLElement;
  private lastCash: number | null = null;
  private slots: HTMLElement;
  private slotsKey = '';
  private toast: HTMLElement;
  private scope: HTMLElement;
  private scopeLabel: HTMLElement;
  private scopeText = '';
  private flight: HTMLElement;
  private flightText = '';
  private stick: HTMLElement;
  private stickKnob: HTMLElement;
  private stickAt = NaN;
  private gun: HTMLElement;
  private tank: HTMLElement;
  private tankBar: HTMLElement;
  private tankText: HTMLElement;
  private tankHint: HTMLElement;
  private himars: HTMLElement;
  private himarsText: HTMLElement;
  private himarsBar: HTMLElement;
  private c4Hint: HTMLElement;
  private mortar: HTMLElement;
  private mortarText: HTMLElement;
  private mortarHint: HTMLElement;
  /** What we carried last frame, so a new weapon gets a "picked up" note (unset until the first update). */
  private lastOwned = -1;
  private lastHealth = MAX_HEALTH;
  private timers: number[] = [];
  private speedo = new SpeedGauge();

  constructor() {
    this.style.textContent = CSS;
    document.head.appendChild(this.style);
    this.root.className = 'hud';
    this.root.innerHTML =
      '<div class="hud-deep"></div><div class="hud-hurt"></div><div class="hud-scope"><i></i><i></i><i></i><u></u><s></s><b></b><b></b><b></b><em></em></div><div class="hud-cross"><i></i><i></i><i></i><i></i></div><div class="hud-hit"><i></i><i></i></div>' +
      '<div class="hud-ammo"></div><div class="hud-fuel"></div><div class="hud-car"><b></b></div><div class="hud-air"><b></b></div><div class="hud-scuba"><span></span><b><i></i></b></div><div class="hud-scooter">SCOOTER<i><b></b></i></div><div class="hud-health"><b></b></div><div class="hud-armor"><b></b></div><div class="hud-dead">MOGGED</div><div class="hud-cash"><b></b><i></i></div><div class="hud-wanted"></div><div class="hud-slots"></div><div class="hud-toast"></div><div class="hud-gun"></div><div class="hud-tank"><span></span><b><i></i></b><small>FIRE: CANNON · AIM: MACHINE GUN · X: SMOKE</small></div><div class="hud-flight"></div><div class="hud-mortar"><span></span><small></small></div><div class="hud-c4">RIGHT-CLICK / G: DETONATE</div><div class="hud-himars"><span></span><b><i></i></b><small>RIGHT-CLICK: LAY POD · MOUSE: AIM · FIRE: ROCKET (HOLD TO RIPPLE)</small></div><div class="hud-stick"><s></s><u></u><em>STICK</em></div>';
    const q = (c: string) => this.root.querySelector<HTMLElement>(c)!;
    this.cross = q('.hud-cross');
    this.hit = q('.hud-hit');
    this.health = q('.hud-health');
    this.bar = q('.hud-health b');
    this.armorBox = q('.hud-armor');
    this.armorBar = q('.hud-armor b');
    this.ammo = q('.hud-ammo');
    this.ammoHtml = '';
    this.car = q('.hud-car');
    this.carBar = q('.hud-car b');
    this.air = q('.hud-air');
    this.airBar = q('.hud-air b');
    this.scuba = q('.hud-scuba');
    this.scubaBar = q('.hud-scuba i');
    this.scubaText = q('.hud-scuba span');
    this.scooter = q('.hud-scooter');
    this.scooterBar = q('.hud-scooter b');
    this.deep = q('.hud-deep');
    this.fuel = q('.hud-fuel');
    this.hurt = q('.hud-hurt');
    this.dead = q('.hud-dead');
    this.wanted = q('.hud-wanted');
    this.cashValue = q('.hud-cash b');
    this.cashDelta = q('.hud-cash i');
    this.slots = q('.hud-slots');
    this.toast = q('.hud-toast');
    this.scope = q('.hud-scope');
    this.scopeLabel = q('.hud-scope em');
    this.flight = q('.hud-flight');
    this.stick = q('.hud-stick');
    this.stickKnob = q('.hud-stick u');
    this.gun = q('.hud-gun');
    this.tank = q('.hud-tank');
    this.tankBar = q('.hud-tank b i');
    this.tankText = q('.hud-tank span');
    this.tankHint = q('.hud-tank small');
    this.himars = q('.hud-himars');
    this.himarsText = q('.hud-himars span');
    this.himarsBar = q('.hud-himars b i');
    this.c4Hint = q('.hud-c4');
    this.mortar = q('.hud-mortar');
    this.mortarText = q('.hud-mortar span');
    this.mortarHint = q('.hud-mortar small');
    this.root.appendChild(this.speedo.root);
    document.head.appendChild(this.speedo.style);
    document.body.appendChild(this.root);
  }

  update(s: HudState): void {
    const dead = s.health <= 0;
    this.bar.style.width = `${Math.max(0, Math.min(100, (s.health / MAX_HEALTH) * 100))}%`;
    this.health.classList.toggle('low', s.health < 35);
    this.dead.classList.toggle('on', dead);
    this.cross.style.display = crosshairShown(s) || (!dead && !!s.flight?.gun) ? '' : 'none';
    const flight = !dead && s.flight ? flightLines(s.flight) : null;
    this.flight.style.display = flight ? 'block' : 'none';
    if (flight) {
      const text = `<b>${flight.top}</b><span class="${s.flight!.stall ? 'warn' : ''}">${flight.mode}</span>`;
      if (text !== this.flightText) this.flight.innerHTML = this.flightText = text;
    }
    const stick = flight && s.flight!.stick !== undefined ? Math.round(s.flight!.stick * 50) / 50 : NaN;
    if (!Object.is(stick, this.stickAt)) {
      this.stickAt = stick;
      this.stick.style.display = Number.isNaN(stick) ? 'none' : 'block';
      // Pulled, the knob rises; pushed, it drops.
      if (!Number.isNaN(stick)) this.stickKnob.style.transform = `translateY(${(-stick * 20).toFixed(1)}px)`;
    }
    this.ammo.style.display = dead || s.driving || s.swimming || s.sport || s.naval !== undefined || s.mount !== undefined || s.missiles !== undefined ? 'none' : '';
    const air = !dead && s.air !== undefined && s.air < 0.999;
    this.air.style.display = air ? 'block' : 'none';
    if (air) {
      this.airBar.style.width = `${(s.air! * 100).toFixed(1)}%`;
      this.air.classList.toggle('low', s.air! < 0.25);
    }
    const scubaTank = !dead && s.scuba ? s.scuba : undefined;
    this.scuba.style.display = scubaTank ? 'block' : 'none';
    if (scubaTank) {
      const left = Math.max(0, Math.min(1, scubaTank.left));
      this.scubaBar.style.width = `${(left * 100).toFixed(1)}%`;
      this.scuba.classList.toggle('low', left < 0.2);
      const secs = Math.ceil(scubaTank.seconds);
      const text = secs <= 0 ? 'TANK EMPTY' : `TANK ${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
      if (text !== this.scubaShown) {
        this.scubaShown = text;
        this.scubaText.textContent = text;
      }
    }
    // The diver scooter's battery, while it's out.
    const scooter = !dead && s.scooter !== undefined;
    this.scooter.style.display = scooter ? 'block' : 'none';
    if (scooter) {
      this.scooterBar.style.width = `${(s.scooter! * 100).toFixed(1)}%`;
      this.scooter.classList.toggle('low', s.scooter! < 0.15);
    }
    this.deep.style.opacity = (s.underwater ?? 0).toFixed(2);
    const car = s.driving && !dead && s.car !== undefined;
    this.car.style.display = car ? 'block' : 'none';
    if (car) {
      this.carBar.style.width = `${(s.car! * 100).toFixed(1)}%`;
      this.car.classList.toggle('low', s.car! < 0.45);
    }
    this.speedo.update(car && s.speedo && !s.flight ? s.speedo : null);
    const fuel = car && (s.fuel !== undefined || s.depth !== undefined || s.helm !== undefined) && !s.flight;
    this.fuel.style.display = fuel ? 'block' : 'none';
    if (fuel && s.helm) {
      const h = helmLabel(s.helm);
      if (h.text !== this.fuelText) this.fuel.textContent = this.fuelText = h.text;
      this.fuel.classList.toggle('low', h.level === 'low');
      this.fuel.classList.toggle('empty', h.level === 'empty');
    } else if (fuel && s.depth !== undefined) {
      const text = depthLabel(s.depth);
      if (text !== this.fuelText) this.fuel.textContent = this.fuelText = text;
      this.fuel.classList.remove('low', 'empty');
    } else if (fuel) {
      const text = fuelLabel(s.fuel!, s.pump);
      if (text !== this.fuelText) this.fuel.textContent = this.fuelText = text;
      this.fuel.classList.toggle('low', s.fuel! <= LOW_FUEL && !s.pump);
      this.fuel.classList.toggle('empty', s.fuel! <= 0 && !s.pump);
    }
    const panel = weaponPanel(s);
    if (panel.html !== this.ammoHtml) this.ammo.innerHTML = this.ammoHtml = panel.html;
    this.ammo.classList.toggle('out', panel.out);
    const armor = !dead && (s.armor ?? 0) > 0;
    this.armorBox.style.display = armor ? 'block' : 'none';
    if (armor) this.armorBar.style.width = `${(s.armor! * 100).toFixed(1)}%`;
    this.scope.classList.toggle('on', !!s.scoped && !dead && !s.driving);
    if (s.scoped && s.scopeZoom !== undefined) {
      // The magnification, and how long you can still hold your breath (Shift).
      const mag = `${s.scopeZoom.toFixed(s.scopeZoom < 10 ? 1 : 0)}×`;
      const text = s.touchScope ? `${mag}  PINCH ZOOM` : `${mag}  SCROLL ZOOM · SHIFT HOLD BREATH`;
      if (text !== this.scopeText) {
        this.scopeLabel.innerHTML = s.touchScope ? text : `${text}<q></q>`;
        this.scopeText = text;
      }
      this.scopeLabel.style.setProperty('--breath', `${Math.round((s.breath ?? 1) * 100)}%`);
      this.scopeLabel.classList.toggle('winded', !!s.winded);
    } else if (this.scopeText) {
      this.scopeLabel.textContent = this.scopeText = '';
    }
    this.showSlots(s.owned ?? STARTING_WEAPONS, s.weapon, dead || s.driving || !!s.sport || s.naval !== undefined || s.mount !== undefined || s.missiles !== undefined);
    this.showWanted(s.wanted);
    this.showCash(s.cash ?? 0);
    if (s.health < this.lastHealth - 0.5 && !dead) this.flash(this.hurt, 'on', 120);
    this.lastHealth = s.health;
    this.c4Hint.style.display = s.detonate && !dead && !s.driving ? 'block' : 'none';
    const mortar = !!s.mortar && !dead && !s.driving;
    this.mortar.style.display = mortar ? 'block' : 'none';
    if (mortar) {
      const r = mortarReadout(s.mortar!, !!s.mortar!.touch);
      if (this.mortarText.textContent !== r.line) this.mortarText.textContent = r.line;
      if (this.mortarHint.textContent !== r.hint) this.mortarHint.textContent = r.hint;
      this.mortar.classList.toggle('warn', r.warn);
    }
    const himars = !!s.himars && !dead;
    this.himars.style.display = himars ? 'block' : 'none';
    if (himars) {
      const text = himarsLine(s.himars!);
      if (this.himarsText.textContent !== text) this.himarsText.textContent = text;
      this.himarsBar.style.width = `${(Math.max(0, Math.min(1, s.himars!.load)) * 100).toFixed(0)}%`;
    }
    const naval = s.naval !== undefined && !dead;
    const mount = s.mount !== undefined && !dead;
    const missiles = s.missiles !== undefined && !dead;
    const tank = (s.tank !== undefined || naval || mount || missiles) && !dead;
    this.tank.style.display = tank ? 'block' : 'none';
    if (missiles) {
      const r = missileReadout(s.missiles!);
      if (this.tankText.textContent !== r.line) this.tankText.textContent = r.line;
      if (this.tankHint.textContent !== r.hint) this.tankHint.textContent = r.hint;
      // The bar: the lock's progress, else re-arming, else the rounds left of a full load.
      const full = [4, 8, 6][s.missiles!.mode] ?? 1;
      const bar = s.missiles!.rearm > 0 ? s.missiles!.rearm : s.missiles!.mode === 1 ? s.missiles!.lock ?? 0 : s.missiles!.rounds / full;
      this.tankBar.style.width = `${(Math.max(0, Math.min(1, bar)) * 100).toFixed(0)}%`;
    } else if (mount) {
      const text = mountLine(s.mount!);
      if (this.tankText.textContent !== text) this.tankText.textContent = text;
      const hint = s.mount!.heat === undefined ? CHAIN_HINT : MOUNT_HINT;
      if (this.tankHint.textContent !== hint) this.tankHint.textContent = hint;
      // The Phalanx's bar is its heat; a 25 mm has no limit to show.
      this.tankBar.style.width = `${((s.mount!.heat ?? 0) * 100).toFixed(0)}%`;
    } else if (naval) {
      const text = navalLine(s.naval!);
      if (this.tankText.textContent !== text) this.tankText.textContent = text;
      const hint = s.naval!.coastal ? COASTAL_HINT : NAVAL_HINT;
      if (this.tankHint.textContent !== hint) this.tankHint.textContent = hint;
      this.tankBar.style.width = `${(Math.min(1, s.naval!.load) * 100).toFixed(0)}%`;
    } else if (tank) {
      const ready = s.tank! >= 1;
      const text = `${ready ? 'CANNON READY' : 'LOADING'}${s.smoke !== undefined ? ` · SMOKE ${s.smoke}` : ''}`;
      if (this.tankText.textContent !== text) this.tankText.textContent = text;
      if (this.tankHint.textContent !== TANK_HINT) this.tankHint.textContent = TANK_HINT;
      this.tankBar.style.width = `${(Math.min(1, s.tank!) * 100).toFixed(0)}%`;
    }
    const gun = (tank || (!dead && !!s.doorGun)) && s.gunAt;
    this.gun.style.display = gun ? 'block' : 'none';
    if (gun) {
      this.gun.style.transform = `translate(${s.gunAt!.x.toFixed(0)}px,${s.gunAt!.y.toFixed(0)}px)`;
      this.gun.classList.toggle('loading', tank && (mount ? !!s.mount!.locked : naval ? s.naval!.load < 1 : s.tank! < 1));
    }
  }

  /** The weapons you carry with their number keys, the one in hand lit; and a note when you pick one up. */
  private showSlots(owned: number, weapon: number, hidden: boolean): void {
    if (this.lastOwned >= 0) {
      const gained = owned & ~this.lastOwned;
      const w = WEAPONS.findIndex((_, i) => gained & weaponBit(i));
      if (w >= 0) {
        this.toast.textContent = `PICKED UP ${WEAPONS[w]!.name.toUpperCase()}`;
        this.flash(this.toast, 'on', 1600);
      }
    }
    this.lastOwned = owned;
    const key = hidden ? '' : `${owned}:${weapon}`;
    if (key === this.slotsKey) return;
    this.slotsKey = key;
    // The weapon selector (Tab) shows everything carried; here just the key for it. The number keys pick its columns.
    this.slots.innerHTML = hidden ? '' : '<span>TAB</span><span class="hint">WEAPONS · 1-7</span>';
  }

  /** Stars top right while wanted: flashing in a pursuit, steady with a countdown while the police search. */
  private showWanted(w: WantedView | undefined): void {
    const key = w ? `${w.phase}:${w.stars}:${w.escape}` : '';
    if (key === this.wantedKey) return;
    this.wantedKey = key;
    this.wanted.className = `hud-wanted ${w?.phase ?? 'off'}`;
    if (!w || w.phase === 'off') {
      this.wanted.innerHTML = !this.police || matchMedia('(pointer:coarse)').matches ? '' : 'POLICE OFF · P';
      return;
    }
    if (!w.stars) {
      this.wanted.innerHTML = '';
      return;
    }
    const label = w.phase === 'pursuit' ? 'WANTED' : `SEARCHING · ${w.escape}s`;
    this.wanted.innerHTML = `<div class="stars"><b>${'★'.repeat(w.stars)}</b>${'★'.repeat(MAX_STARS - w.stars)}</div>${label}`;
  }

  /** The wallet top right, with a brief +$N or -$N when it changes. */
  private showCash(cash: number): void {
    if (cash === this.lastCash) return;
    if (this.lastCash !== null) {
      const delta = cash - this.lastCash;
      this.cashDelta.textContent = `${delta > 0 ? '+' : '-'}$${Math.abs(delta).toLocaleString('en-US')}`;
      this.cashDelta.classList.toggle('minus', delta < 0);
      this.flash(this.cashDelta, 'on', 1200);
    }
    this.lastCash = cash;
    this.cashValue.textContent = `$${cash.toLocaleString('en-US')}`;
  }

  /** A hit marker when one of our shots lands; red for a headshot. */
  marker(head: boolean): void {
    this.hit.classList.toggle('head', head);
    this.flash(this.hit, 'on', 90);
  }

  /** A short note in the middle of the screen ("POLICE ON"). */
  say(text: string, ms = 1400): void {
    this.toast.textContent = text;
    this.flash(this.toast, 'on', ms);
  }

  private flash(node: HTMLElement, cls: string, ms: number): void {
    node.classList.add(cls);
    this.timers.push(window.setTimeout(() => node.classList.remove(cls), ms));
  }

  dispose(): void {
    for (const t of this.timers) clearTimeout(t);
    this.root.remove();
    this.style.remove();
    this.speedo.style.remove();
  }
}
