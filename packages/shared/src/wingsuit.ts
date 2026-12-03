import type { InputCommand } from './input';
import { Buttons, MoveMode, type PlayerState } from './movement';
import { quantVel } from './net/codec';
import { unset } from './shape';

/**
 * The wingsuit. Someone in free fall (fall.ts) with room below holds Sprint (Shift, or the touch SPRINT button) to
 * spread it: fabric between the arms and the body and between the legs turns the fall into a glide. It rides on the
 * fall's fields: `side` is WING while it's spread (the parachute's is 1), `move` counts ticks since it opened (the
 * suit takes WING_OPEN_TICKS to pressurise), `vy` is the vertical speed, and `wingPitch` and `wingBank` are where the
 * flyer holds their body (-1..1), which follow the stick at the rate a body can move. Pure and deterministic, so the
 * client predicts it exactly, and everyone draws the flyer's attitude from the snapshot.
 *
 * Flight is a point mass with lift and drag at real wingsuit numbers (80 kg, 1.6 m² of suit). The stick sets the
 * angle of attack the flyer holds their body at against the air, so:
 *   - Off a still exit, lift grows with the square of the speed: the fall turns forward over several seconds and a
 *     couple of hundred metres, as it does for real. Out of a moving aircraft it flies at once.
 *   - Neutral: about 42 m/s across and 15 m/s down (glide ratio 2.8).
 *   - Pull back (S) a little for the best glide (3:1, slower); pull further and the angle of attack passes the
 *     stall (STALL_ALPHA): lift collapses, drag soars and it drops until the stick comes forward again. From speed a
 *     pull flares: it trades speed for height.
 *   - Push forward (W) to dive: steeper and faster, toward 60 m/s.
 *   - A and D bank: the lift tilts into the turn (losing height), helped by the legs' yaw.
 * Space opens the parachute (chute.ts), which carries on from the glide's sink rate.
 *
 * The coefficients live in one WingParams object, so a stiffer, faster wing (a jet wing, with thrust) can fly on the
 * same step.
 */
const GRAVITY = 9.81;
const DT = 1 / 30;
/** `side` while the wingsuit is spread. */
export const WING = 3;
/** A free fall this many ticks old can spread the suit (the first moments off a ledge are a jump, not a flight). */
export const WING_MIN_TICKS = 8;
/** No spreading it with less than this much air under the feet (m): the suit can't fly in that, and it saves a stumble off a wall from turning into a glide. */
export const WING_MIN_CLEARANCE = 12;
/** A body falling flat with nothing spread (about 55 m/s terminal), per V²: the free fall's sideways drag (fall.ts). */
export const KD_BODY = 0.0032;

export interface WingParams {
  /** ρ·S / 2m, 1/m: what turns a coefficient into an acceleration per V². */
  k: number;
  /** Lift per radian of angle of attack while the flow is attached, and the lift at zero. */
  liftSlope: number;
  cl0: number;
  /** The drag polar while attached: CD = cd0 + induced · CL². */
  cd0: number;
  induced: number;
  /** Past this angle of attack (rad) the flow breaks away; by stallAlpha + stallBlend it's a flat plate. */
  stallAlpha: number;
  stallBlend: number;
  /** A flat plate's normal force coefficient (times sin α), and its skin drag. */
  plateCn: number;
  plateCd: number;
  /** Angle of attack (rad) at neutral stick, and how far full stick moves it back (pull) and forward (dive). */
  trimAlpha: number;
  pullRange: number;
  diveRange: number;
  /** Full bank (rad), and how fast the legs' yaw turns the path at full bank (rad/s). */
  maxBank: number;
  yawRate: number;
  /** How fast the body's pitch and bank follow the stick (full travel per second). */
  pitchRate: number;
  bankRate: number;
  /** Ticks to pressurise after it's spread, and the share of its drag the body has before. */
  openTicks: number;
  foldedDrag: number;
  /**
   * How much the flyer holds the body's pitch against the horizon rather than against the air, 0..1. A suit's soft
   * wing follows the air (0); a rigid wing's pilot holds an attitude (jet-wing.ts), so a climb lowers the angle of
   * attack and a dive raises it, which damps the swoops a high lift-to-drag wing would otherwise make.
   */
  attitudeHold?: number;
}

/** A large wingsuit: 80 kg, 1.6 m², about 2.8:1 at neutral. */
export const WINGSUIT: WingParams = {
  k: (1.2 * 1.6) / (2 * 80),
  liftSlope: 2.1,
  cl0: 0,
  cd0: 0.09,
  induced: 0.34,
  stallAlpha: 0.4,
  stallBlend: 0.12,
  plateCn: 1.25,
  plateCd: 0.05,
  trimAlpha: 0.17,
  pullRange: 0.48,
  diveRange: 0.15,
  maxBank: 1.0,
  yawRate: 0.3,
  pitchRate: 1.2,
  bankRate: 2.0,
  openTicks: 45,
  foldedDrag: 0.4,
};

/** Ticks from spreading the arms and legs to the suit fully pressurised (1.5 s). */
export const WING_OPEN_TICKS = WINGSUIT.openTicks;
/** The angle of attack (rad) the suit stalls at. */
export const STALL_ALPHA = WINGSUIT.stallAlpha;

/** Gliding on a wing: the wingsuit, or the jet wing (both fly on flyWing). */
export const isWing = (p: Pick<PlayerState, 'mode' | 'side'>): boolean => p.mode === MoveMode.Fall && p.side === WING;
/**
 * Flying the jet wing (jet-wing.ts): a wing that carries fuel. It has no `side` of its own (the two bits are full), so
 * its fuel marks it, set when it's lit and cleared with the rest of the wing by clearWing.
 */
export const isJetWing = (p: Pick<PlayerState, 'mode' | 'side' | 'wingFuel'>): boolean => isWing(p) && p.wingFuel !== undefined;

/** How far open the suit is, 0..1, from the ticks since it was spread. */
export const wingOpen = (p: Pick<PlayerState, 'move'>, params: WingParams = WINGSUIT): number => Math.min(1, (p.move ?? 0) / params.openTicks);

/** Whether this input spreads the suit now: a free fall a moment old with Sprint held. The room below is the caller's (it needs the physics). */
export function wantsWing(p: Pick<PlayerState, 'mode' | 'side' | 'move'>, input: Pick<InputCommand, 'buttons'>): boolean {
  return p.mode === MoveMode.Fall && !p.side && (p.move ?? 0) >= WING_MIN_TICKS && (input.buttons & Buttons.Sprint) !== 0;
}

/** Spreads the suit: the fall's speed (from its tick count) becomes `vy`, and `move` starts counting the opening. */
export function spreadWing(p: PlayerState): void {
  p.vy = vGrid(-(p.move ?? 0) * GRAVITY * DT);
  p.side = WING;
  p.move = 0;
  p.wingPitch = 0;
  p.wingBank = 0;
}

/** Back to a plain free fall (knocked out of the glide, or hit something): the sink becomes the fall's tick count again. */
export function foldWing(p: PlayerState): void {
  p.move = fallTicks(p.vy ?? 0);
  p.side = 0;
  clearWing(p);
}

/** Drops the glide's own fields (out of the flight, whichever way). */
export function clearWing(p: PlayerState): void {
  unset(p, 'vy');
  unset(p, 'wingPitch');
  unset(p, 'wingBank');
  // The jet wing's turbines and fuel last one flight (jet-wing.ts).
  unset(p, 'wingThrottle');
  unset(p, 'wingFuel');
}

/** The free-fall tick count (or the canopy's speed index, chute.ts) for a vertical speed: how far into a fall from rest someone going that fast would be. */
export const fallTicks = (vy: number): number => Math.max(0, Math.min(255, Math.round(-vy / (GRAVITY * DT))));

const vGrid = (v: number): number => quantVel(v) / 100;
/** The wire keeps body pitch and bank at 1/127. */
const axisGrid = (v: number): number => Math.round(Math.max(-1, Math.min(1, v)) * 127) / 127;

/** Lift and drag coefficients at angle of attack `alpha` (rad), and whether the flow has broken away. */
export function wingCoefficients(alpha: number, params: WingParams = WINGSUIT): { cl: number; cd: number; stalled: boolean } {
  const a = Math.max(-0.35, Math.min(Math.PI / 2, alpha));
  const attachedCl = params.cl0 + params.liftSlope * Math.min(a, params.stallAlpha);
  const attachedCd = params.cd0 + params.induced * attachedCl * attachedCl;
  if (a <= params.stallAlpha) return { cl: attachedCl, cd: attachedCd, stalled: false };
  const cn = params.plateCn * Math.sin(a);
  const plateCl = cn * Math.cos(a);
  const plateCd = cn * Math.sin(a) + params.plateCd;
  const s = Math.min(1, (a - params.stallAlpha) / params.stallBlend);
  return { cl: attachedCl + (plateCl - attachedCl) * s, cd: attachedCd + (plateCd - attachedCd) * s, stalled: s >= 0.5 };
}

/** The band of path angle (rad) an attitude hold corrects for: deeper than HOLD_DIVE it adds no more angle of attack (short of a stall at neutral). */
const HOLD_DIVE = 0.12;
const HOLD_CLIMB = 0.3;
/** The angle of attack (rad) held at `wingPitch` (-1 dived .. 1 pulled), less the path's climb where the flyer holds an attitude. */
export const angleOfAttack = (p: Pick<PlayerState, 'wingPitch'> & Partial<Pick<PlayerState, 'vx' | 'vz' | 'vy'>>, params: WingParams = WINGSUIT): number => {
  const c = p.wingPitch ?? 0;
  const held = params.trimAlpha + c * (c > 0 ? params.pullRange : params.diveRange);
  if (!params.attitudeHold) return held;
  // Only through a band of climb and dive: falling straight down the body is still flat to the air and flies out of it.
  const gamma = Math.max(-HOLD_DIVE, Math.min(HOLD_CLIMB, pathAngle({ vx: p.vx ?? 0, vz: p.vz ?? 0, vy: p.vy ?? 0 })));
  return held - params.attitudeHold * gamma;
};
/** The flight path's angle (rad, up positive). */
export const pathAngle = (p: Pick<PlayerState, 'vx' | 'vz' | 'vy'>): number => Math.atan2(p.vy ?? 0, Math.hypot(p.vx, p.vz));
/** The body's pitch against the horizon (rad): the path's angle plus the angle of attack. For drawing it. */
export const bodyPitch = (p: Pick<PlayerState, 'vx' | 'vz' | 'vy' | 'wingPitch'>, params: WingParams = WINGSUIT): number => pathAngle(p) + angleOfAttack(p, params);
/** The stick pull (wingPitch) past which the suit stalls. */
export const STALL_PULL = (STALL_ALPHA - WINGSUIT.trimAlpha) / WINGSUIT.pullRange;

const lift = { x: 0, y: 0, z: 0 };
const step = (from: number, to: number, max: number): number => (to > from ? Math.min(to, from + max) : Math.max(to, from - max));

/**
 * One tick of flight: the body's pitch and bank move toward the stick, then gravity, lift, drag and any `thrust`
 * (m/s² along the path) give the new velocity, and the heading turns to where it flies. Moving the body (and hitting
 * things) is the fall's job. Everything stays on the wire's grid.
 */
export function flyWing(p: PlayerState, input: Pick<InputCommand, 'moveX' | 'moveZ'>, dt: number, params: WingParams = WINGSUIT, thrust = 0): void {
  const w = wingOpen(p, params);
  // S (stick back, +moveZ) pulls the body up; W pushes it down. A and D bank.
  p.wingPitch = axisGrid(step(p.wingPitch ?? 0, Math.max(-1, Math.min(1, input.moveZ)), params.pitchRate * dt));
  p.wingBank = axisGrid(step(p.wingBank ?? 0, Math.max(-1, Math.min(1, input.moveX)), params.bankRate * dt));
  const roll = p.wingBank * w;
  let vx = p.vx;
  let vy = p.vy ?? 0;
  let vz = p.vz;
  const speed = Math.hypot(vx, vy, vz);
  let ax = 0;
  let ay = -GRAVITY;
  let az = 0;
  if (speed > 0.05) {
    const ux = vx / speed;
    const uy = vy / speed;
    const uz = vz / speed;
    const { cl, cd } = wingCoefficients(angleOfAttack(p, params), params);
    // The lift's direction unbanked: square to the flight path, as near straight up as it can be. Falling straight
    // down it points the way the body faces (the belly is down, the head forward).
    lift.x = -uy * ux;
    lift.y = 1 - uy * uy;
    lift.z = -uy * uz;
    let n = Math.hypot(lift.x, lift.y, lift.z);
    if (n < 1e-3) {
      lift.x = -Math.sin(p.yaw);
      lift.y = 0;
      lift.z = -Math.cos(p.yaw);
      n = 1;
    }
    lift.x /= n;
    lift.y /= n;
    lift.z /= n;
    // Banked: tilted toward the flyer's right (flight path × lift) by the bank angle.
    const bank = roll * params.maxBank;
    const sx = uy * lift.z - uz * lift.y;
    const sy = uz * lift.x - ux * lift.z;
    const sz = ux * lift.y - uy * lift.x;
    const cb = Math.cos(bank);
    const sb = Math.sin(bank);
    const q = params.k * speed * speed;
    // Half spread, the suit gives little lift and the body less drag than the full wing.
    const l = q * cl * w;
    const d = q * cd * (params.foldedDrag + (1 - params.foldedDrag) * w) - thrust;
    ax += (lift.x * cb + sx * sb) * l - ux * d;
    ay += (lift.y * cb + sy * sb) * l - uy * d;
    az += (lift.z * cb + sz * sb) * l - uz * d;
  }
  vx += ax * dt;
  vy += ay * dt;
  vz += az * dt;
  // The legs yaw the path round (to the right for a right bank), keeping its speed.
  if (roll !== 0) {
    const turn = roll * params.yawRate * dt;
    const c = Math.cos(turn);
    const s = Math.sin(turn);
    [vx, vz] = [vx * c - vz * s, vx * s + vz * c];
  }
  p.vx = vx;
  p.vy = vGrid(vy);
  p.vz = vz;
  if (Math.hypot(vx, vz) > 1) p.yaw = Math.atan2(-vx, -vz);
  p.move = Math.min(255, (p.move ?? 0) + 1);
}

/**
 * How hard a wingsuit flight ends against the ground, m/s: the sink, plus the forward speed past what can be run out
 * (or skidded) on landing. Over SOFT_IMPACT it's a crash: a wingsuit can't land at flying speed, it needs the canopy.
 */
export const RUN_OUT = 7;
export const SOFT_IMPACT = 6;
export const groundImpact = (vy: number, horizontal: number): number => Math.hypot(Math.min(0, vy), Math.max(0, horizontal - RUN_OUT));
/** A sideways hit into a wall harder than this (m/s of speed lost) ends the flight. */
export const WALL_CRASH = 8;

/**
 * Damage from a crash at `speed` m/s. From WING_CRASH_HARM it hurts; about 23 m/s (a glide into a wall, or into the
 * ground short of flying speed) kills, and from WING_GORE_SPEED the body comes apart.
 */
export const WING_CRASH_HARM = SOFT_IMPACT;
export const WING_CRASH_PER_MS = 6;
export const WING_GORE_SPEED = 26;
export const wingCrashDamage = (speed: number): number => Math.max(0, (speed - WING_CRASH_HARM) * WING_CRASH_PER_MS);
