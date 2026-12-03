import { Weapon } from './combat';
import { FUEL_SITES } from './fuel';
import { splashDown, type Landing } from './fall';
import type { InputCommand } from './input';
import { Buttons, MoveMode, type PlayerState } from './movement';
import type { PhysicsWorld } from './physics';
import { unset } from './shape';
import { stick } from './swim';

/**
 * The jetpack (docs/PLAN.md M5b): a twin-tank backpack worn as gear (gear.ts). With it on, Jump (Space, or the touch
 * THRUST button) lifts off, from the ground or out of a fall or a jump; then Space held climbs, C lets down, the stick
 * steers camera-relative, Shift boosts, and letting go of everything hovers. Fuel runs out in about 12 s of ordinary
 * flying; then the thrust cuts and the body falls, and Space opens the parachute (chute.ts) as in any fall.
 *
 * Flight rides on the fall's mode, the way the canopy does: MoveMode.Fall with `side` JET_SIDE. Vertical speed is `vy`,
 * kept on the wire's 0.01 m/s grid, and fuel is a whole number of units, so the step is a pure function of the state
 * and the input and the client predicts it exactly. No Rapier body: the character is swept along walls by
 * moveAirborne and up and down by the feeler casts.
 */
const GRAVITY = 9.81;

/** `side` while flying on the pack (the canopy is 1). */
export const JET_SIDE = 2;
/** A full pack, in fuel units. Ordinary flight burns JET_BURN_THRUST a tick: 360 ticks, 12 s. */
export const JET_FUEL_FULL = 3600;
/** Fuel units a tick: hovering (about a third of a boost), climbing or moving, and boosting (twice ordinary). */
export const JET_BURN_HOVER = 7;
export const JET_BURN_THRUST = 10;
export const JET_BURN_BOOST = 20;
/** Units a tick refilled standing on the ground (a minute from empty), and at a fuel station's pumps (3 s). */
export const JET_GROUND_REFILL = 2;
export const JET_PUMP_REFILL = 40;
/** Speeds, m/s: climbing, letting down, across, and across on boost. */
export const JET_LIFT = 9;
export const JET_SINK = 6;
export const JET_SPEED = 14;
export const JET_BOOST_SPEED = 22;
/** How fast the speed follows the stick, m/s²: tilt-limited, like the drones, so it spools up and drifts. */
export const JET_ACCEL = 9;
export const JET_BOOST_ACCEL = 13;
export const JET_VERTICAL_ACCEL = 14;
/** Lift-off kick from standing, m/s up. */
export const JET_TAKEOFF = 3;
/** The highest it climbs, m above the ground (or the sea) below. Above that the thrust only holds or lets down. */
export const JET_CEILING = 80;
/** Ticks the thrust cuts out when the wearer is hit in flight (a flinch): 0.5 s. */
export const JET_CUT_TICKS = 15;
/** What the exhaust is doing, for everyone's view and sound: off, hovering, climbing or moving, boosting. */
export const JetThrust = { Off: 0, Hover: 1, Thrust: 2, Boost: 3 } as const;

export const isJetting = (p: Pick<PlayerState, 'mode' | 'side'>): boolean => p.mode === MoveMode.Fall && p.side === JET_SIDE;

/** Fuel left in units; missing means full. */
export const jetFuelOf = (p: Pick<PlayerState, 'jetFuel'>): number => p.jetFuel ?? JET_FUEL_FULL;

/** Fuel left as a fraction, 0..1. */
export const jetFuelShare = (p: Pick<PlayerState, 'jetFuel'>): number => jetFuelOf(p) / JET_FUEL_FULL;

/** Whether Jump pressed now lights the pack: worn, fuelled and not flinching. */
export function canIgnite(p: Pick<PlayerState, 'jetpack' | 'jetFuel' | 'jetCut'>, input: Pick<InputCommand, 'buttons'>): boolean {
  return !!p.jetpack && jetFuelOf(p) > 0 && !p.jetCut && (input.buttons & Buttons.Jump) !== 0;
}

/**
 * Lights the pack: into flight from whatever the body was doing. A fall's speed carries on as `vy` (the thrust brakes
 * it); from standing it kicks off upward.
 */
export function ignite(p: PlayerState): void {
  const falling = p.mode === MoveMode.Fall && !p.side;
  const vy = falling ? -(p.move ?? 0) * GRAVITY / 30 : p.mode === MoveMode.Jump ? 0 : JET_TAKEOFF;
  p.mode = MoveMode.Fall;
  p.side = JET_SIDE;
  unset(p, 'move');
  p.vy = Math.round(vy * 100) / 100;
}

/** Out of flight into a plain fall (the tank ran dry, or a knockdown): the descent carries on as fall ticks. */
export function cutToFall(p: PlayerState): void {
  const vy = p.vy ?? 0;
  p.side = 0;
  p.move = vy < 0 ? Math.min(255, Math.round(-vy * 30 / GRAVITY)) : 0;
  unset(p, 'vy');
  unset(p, 'jetThrust');
}

/** Ends flight on the ground or in the water. */
function endFlight(p: PlayerState): void {
  if (p.mode === MoveMode.Fall) {
    unset(p, 'mode');
    unset(p, 'side');
    unset(p, 'move');
  }
  unset(p, 'vy');
  unset(p, 'jetThrust');
}

const toward = (v: number, target: number, step: number): number => (v < target ? Math.min(target, v + step) : Math.max(target, v - step));

/** The pumps a standing wearer refills at: any road fuel station's forecourt. */
export const atJetPump = (p: Pick<PlayerState, 'x' | 'y' | 'z'>): boolean => FUEL_SITES.some((s) => s.kind === 'road' && Math.hypot(p.x - s.x, p.z - s.z) <= s.radius && Math.abs(p.y) < 1.2);

/** A tick on the ground with the pack on: it refills slowly, or fast at a fuel station's pumps. */
export function refillJet(p: PlayerState): void {
  if (!p.jetpack || isJetting(p)) return;
  const fuel = jetFuelOf(p);
  if (fuel >= JET_FUEL_FULL) return;
  if (p.mode === MoveMode.Fall || p.mode === MoveMode.Jump || p.mode === MoveMode.Swim) return;
  const next = fuel + (atJetPump(p) ? JET_PUMP_REFILL : JET_GROUND_REFILL);
  if (next >= JET_FUEL_FULL) unset(p, 'jetFuel');
  else p.jetFuel = next;
}

/** The thrust the input asks for this tick. */
export function thrustFor(input: Pick<InputCommand, 'buttons' | 'moveX' | 'moveZ'>): number {
  const moving = Math.hypot(input.moveX, input.moveZ) > 0.1;
  if (moving && input.buttons & Buttons.Sprint) return JetThrust.Boost;
  if (moving || input.buttons & (Buttons.Rise | Buttons.Jump) || descending(input)) return JetThrust.Thrust;
  return JetThrust.Hover;
}

/** C held (Dive without Shift: on foot Shift sends Dive too, and there it's the boost). */
const descending = (input: Pick<InputCommand, 'buttons'>): boolean => (input.buttons & Buttons.Dive) !== 0 && (input.buttons & Buttons.Sprint) === 0;

const BURN = [0, JET_BURN_HOVER, JET_BURN_THRUST, JET_BURN_BOOST] as const;

/** What a tick of flight did: landed (with the landing, for hard-landing damage), splashed into water, or ran dry. */
export type JetOutcome = { kind: 'flying' } | { kind: 'landed'; landing: Landing } | { kind: 'splash' } | { kind: 'empty' };

/**
 * One tick on the pack. Mutates `p`; the caller hands an `empty` outcome to the fall (cutToFall has been done).
 * `ground` is the height of the ground or sea under the body, for the ceiling.
 */
export function stepJet(pid: number, p: PlayerState, input: Pick<InputCommand, 'moveX' | 'moveZ' | 'yaw' | 'buttons'>, physics: PhysicsWorld, dt: number): JetOutcome {
  const fuel = jetFuelOf(p);
  if (fuel <= 0) {
    cutToFall(p);
    return { kind: 'empty' };
  }
  const cut = p.jetCut ?? 0;
  let vy = p.vy ?? 0;
  if (cut > 0) {
    // A flinch: the thrust coughs out and the body drops for a moment.
    if (cut > 1) p.jetCut = cut - 1;
    else unset(p, 'jetCut');
    vy -= GRAVITY * dt;
    p.jetThrust = JetThrust.Off;
  } else {
    const thrust = thrustFor(input);
    const boost = thrust === JetThrust.Boost;
    const { dx, dz, amount } = stick({ moveX: input.moveX, moveZ: input.moveZ, yaw: input.yaw } as InputCommand);
    const top = (boost ? JET_BOOST_SPEED : JET_SPEED) * amount;
    const ex = dx * top - p.vx;
    const ez = dz * top - p.vz;
    const err = Math.hypot(ex, ez);
    const step = (boost ? JET_BOOST_ACCEL : JET_ACCEL) * dt;
    if (err > step) {
      p.vx += (ex / err) * step;
      p.vz += (ez / err) * step;
    } else {
      p.vx += ex;
      p.vz += ez;
    }
    const floor = Math.max(physics.floorAt(p.x, p.z), 0);
    const over = p.y - floor;
    let target = input.buttons & (Buttons.Rise | Buttons.Jump) ? JET_LIFT : descending(input) ? -JET_SINK : 0;
    if (over >= JET_CEILING) target = Math.min(target, over > JET_CEILING + 1 ? -1.5 : 0);
    vy = toward(vy, target, JET_VERTICAL_ACCEL * dt);
    p.jetThrust = thrust;
    const left = fuel - (BURN[thrust] ?? JET_BURN_THRUST);
    p.jetFuel = Math.max(0, left);
  }
  p.vy = vy = Math.round(vy * 100) / 100;
  // Facing the camera: the pack and its flames to the camera, and a gun aims as on foot.
  p.yaw = input.yaw;
  const moved = physics.moveAirborne(pid, p.vx * dt, p.vz * dt, p.y);
  p.vx = (moved.x - p.x) / dt;
  p.vz = (moved.z - p.z) / dt;
  p.x = moved.x;
  p.z = moved.z;
  if (vy > 0) {
    const room = physics.headroom(pid, vy * dt);
    if (room !== null) {
      p.y = Math.fround(p.y + room);
      p.vy = 0;
    } else p.y = Math.fround(p.y + vy * dt);
    physics.placeCharacter(pid, p.x, p.y, p.z);
    return { kind: 'flying' };
  }
  const down = Math.max(-vy * dt, 0);
  if (splashDown(pid, p, physics, Math.max(down, 0.02))) {
    unset(p, 'vy');
    unset(p, 'jetThrust');
    return { kind: 'splash' };
  }
  const floor = physics.floorAt(p.x, p.z);
  // Settling onto something: a descent that reaches it, or a hover just over it with Space let go.
  const reach = Math.max(down, input.buttons & (Buttons.Rise | Buttons.Jump) ? 0 : 0.05);
  const drop = physics.groundBelow(pid, reach);
  if (drop !== null || p.y - reach <= floor) {
    const y = Math.fround(Math.max(floor, drop !== null ? p.y - drop : floor));
    // The pack's thrust is a soft landing; a dead drop (a flinch near the ground) lands at its speed.
    const landing: Landing = { drop: (vy * vy) / (2 * GRAVITY), floor: y <= floor };
    p.y = y;
    endFlight(p);
    physics.placeCharacter(pid, p.x, p.y, p.z);
    return { kind: 'landed', landing };
  }
  p.y = Math.fround(p.y - down);
  physics.placeCharacter(pid, p.x, p.y, p.z);
  return { kind: 'flying' };
}

/** Weapons that can't be raised while thrusting (two hands and a shoulder): the RPG, the sniper rifle, the mortar and the Stinger. */
export const JET_GROUNDED_WEAPONS: readonly number[] = [Weapon.Launcher, Weapon.Rifle, Weapon.Mortar, Weapon.Stinger];
export const jetBlocksWeapon = (p: Pick<PlayerState, 'mode' | 'side'>, weapon: number): boolean => isJetting(p) && JET_GROUNDED_WEAPONS.includes(weapon);

/**
 * Lock-on ids for flyers on a pack (homing.ts LockTarget): JET_TARGET + the player's id, clear of vehicle ids, the
 * police helicopters (HELI_TARGET), flares and smoke. A seeker locks anyone thrusting; nobody standing.
 */
export const JET_TARGET = 0x40000;

/** Everyone in flight on a pack, as lock targets at the middle of the body. */
export function jetTargets(players: Iterable<[number, Pick<PlayerState, 'x' | 'y' | 'z' | 'vx' | 'vz' | 'vy' | 'mode' | 'side'>]>): { id: number; x: number; y: number; z: number; vx: number; vy: number; vz: number }[] {
  const out: { id: number; x: number; y: number; z: number; vx: number; vy: number; vz: number }[] = [];
  for (const [id, p] of players) if (isJetting(p)) out.push({ id: JET_TARGET + id, x: p.x, y: p.y + 1, z: p.z, vx: p.vx, vy: p.vy ?? 0, vz: p.vz });
  return out;
}

/** Fuel above this share, a round into the tanks sets the pack alight. */
export const JET_FIRE_FUEL = 0.5;

/** Whether a round travelling along (dx, dz) took someone facing `yaw` in the back (where the tanks are). */
export function hitsTanks(yaw: number, dx: number, dz: number): boolean {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return false;
  // Facing is (-sin yaw, -cos yaw); a round going the same way came from behind.
  return (-Math.sin(yaw) * dx - Math.cos(yaw) * dz) / len > 0.45;
}
