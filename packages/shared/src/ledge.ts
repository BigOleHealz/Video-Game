import { unset } from './shape';
import type { InputCommand } from './input';
import { Buttons, MoveMode, type PlayerState } from './movement';
import { PLAYER_RADIUS, type PhysicsWorld } from './physics';
import { stick } from './swim';
import { LADDER_STAND_OFF, type BuildingLadder } from './world/building-ladders';

/**
 * Climbing and vaulting ledges: Space (or JUMP on a phone) facing a wall, parapet, planter or anything else from
 * LEDGE_MIN to LEDGE_MAX high, or jumping into one, grabs its top and pulls up. A ledge with room on top (a deep wall,
 * a kiosk roof, a raised bed) is climbed onto; a thin one (a parapet, a fence wall) is gone over, and they drop down
 * the far side, into the bay off a bridge. Scripted like the vault into the water: MoveMode.Ledge, with the ticks in
 * `move`, how it ends in `side` (LedgeKind) and where it goes in `ledge`, so the client predicts it from the wire.
 *
 * Each tick moves the body a share of the way still left to go that depends only on the tick (see `toward`), so the
 * move picks up exactly from any snapshot taken partway: nothing about where it started has to be sent.
 */
export const LedgeKind = { Onto: 0, Over: 1, ClimbOver: 2, Ladder: 3 } as const;

/** Ledges a walker grabs: lower is a step or a hop, higher is out of reach (m above the feet). */
export const LEDGE_MIN = 0.5;
export const LEDGE_MAX = 2.1;
/** Low enough to vault in one movement; anything higher over a thin wall is a climb onto it and a drop down the far side. */
export const VAULT_MAX = 1.3;
/** How far in front of the body the wall's face may be (m from the capsule's surface). */
export const LEDGE_REACH = 0.55;
/** How far to either side the ledge must run (m): the hands' spread. */
const WIDE = 0.2;
/** A top at least this deep (m back from the face) has room to stand on: climbed onto. Thinner is gone over. */
const STAND_DEPTH = 0.65;
/** Where a climb onto a ledge ends, back from its face (m): the whole body on top. */
const ONTO = PLAYER_RADIUS + 0.15;
/**
 * Past a thin ledge's far face, the body comes down this far out (m): clear of the invisible wall a bridge's parapet and
 * a seawall have on their outer side (SEAWALL_THICKNESS 0.5), with the body's radius on top.
 */
const OVER = 0.5 + PLAYER_RADIUS + 0.05;
/** The closest a body comes down past a thin ledge's far face when OVER isn't clear (m): its radius and a little. */
const NEAR_OVER = PLAYER_RADIUS + 0.1;
/** How high the feet clear a ledge's top going over it (m). */
const CLEAR = 0.1;
/** Ticks (30 Hz) for each kind: a climb onto, a vault over, a climb over a high thin wall. */
export const LEDGE_TICKS = [27, 18, 30] as const;
/** The speed going over carries into the drop (m/s, along the facing). */
const OVER_SPEED = 2.2;
/** Steps of the probe across a ledge's top (m), and how far it looks for the far side. */
const DEPTH_STEP = 0.15;
const DEPTH_LOOK = 1.2;
/** A top this far below the first one is the far side's drop (m). */
const DROP = 0.3;

/** Where a ledge move ends: the point over (or on) the ledge, its top's height, and how far that point is past the face. */
export interface Ledge {
  x: number;
  z: number;
  top: number;
  reach: number;
}

export const onLedge = (p: Pick<PlayerState, 'mode'>): boolean => p.mode === MoveMode.Ledge;
export const ledgeTicks = (p: Pick<PlayerState, 'side' | 'ledge'>): number =>
  p.side === LedgeKind.Ladder && p.ledge ? ladderTicks(p.ledge) : (LEDGE_TICKS[p.side ?? 0] ?? LEDGE_TICKS[0]);

/** The way a grab looks: the stick if it's pushed, else the way they're moving, else the way they face. */
function heading(p: PlayerState, input: InputCommand): { dx: number; dz: number } {
  const s = stick(input);
  if (s.amount > 0.3) return s;
  const speed = Math.hypot(p.vx, p.vz);
  if (speed > 0.5) return { dx: p.vx / speed, dz: p.vz / speed };
  return { dx: -Math.sin(p.yaw), dz: -Math.cos(p.yaw) };
}

/**
 * The ledge ahead of feet at (x, y, z) along (dx, dz), if there's one to grab: a face within `reach` of the body, a top
 * between `min` and LEDGE_MAX over the feet with head room above it, and how deep the top is. Static things only (the
 * same on the server and in prediction): cars and people are left out.
 */
export function findLedge(physics: PhysicsWorld, x: number, y: number, z: number, dx: number, dz: number, reach = LEDGE_REACH, min = LEDGE_MIN): { ledge: Ledge; kind: number } | null {
  // The face: the nearest of three rays at shin, waist and chest height.
  let face = Infinity;
  for (const h of [0.4, 0.85, 1.3]) {
    const hit = physics.surfaceRay(x, y + h, z, dx, 0, dz, PLAYER_RADIUS + reach);
    if (hit && hit.t < face) face = hit.t;
  }
  if (face === Infinity) return null;
  // The top: straight down just behind the face, from above anything grabbable. Starting inside something solid (a
  // wall taller than that) gives 0, which reads as too high.
  const from = y + LEDGE_MAX + 0.4;
  const topAt = (d: number): number | null => {
    const hit = physics.surfaceRay(x + dx * d, from, z + dz * d, 0, -1, 0, from - y + 0.5);
    return hit ? from - hit.t : null;
  };
  const top = topAt(face + 0.12);
  if (top === null || top - y < min || top - y > LEDGE_MAX) return null;
  // Wide enough to take both hands: the face and the top run on to either side (not a post, a meter or a hydrant).
  for (const s of [-WIDE, WIDE]) {
    const [sx, sz] = [x - dz * s, z + dx * s];
    const side = physics.surfaceRay(sx, top - 0.15, sz, dx, 0, dz, face + 0.2);
    if (!side || Math.abs(side.t - face) > 0.2) return null;
    const hit = physics.surfaceRay(sx + dx * (face + 0.12), from, sz + dz * (face + 0.12), 0, -1, 0, from - y + 0.5);
    if (!hit || Math.abs(from - hit.t - top) > 0.15) return null;
  }
  // Room to come up over it: nothing at head height above the top, out past where they'll go.
  for (const h of [0.35, 1.2]) if (physics.surfaceRay(x, top + h, z, dx, 0, dz, face + ONTO + 0.3)) return null;
  // How deep the top is: walk the probe back from the face until it drops away.
  let depth = 0;
  for (let d = face + 0.12 + DEPTH_STEP; d <= face + DEPTH_LOOK; d += DEPTH_STEP) {
    const t = topAt(d);
    if (t === null || t < top - DROP || t > top + DROP) break;
    depth = d - face;
  }
  if (depth >= STAND_DEPTH) {
    const r = ONTO;
    return { ledge: { x: Math.fround(x + dx * (face + r)), z: Math.fround(z + dz * (face + r)), top: Math.fround(top), reach: Math.fround(r) }, kind: LedgeKind.Onto };
  }
  // Over a thin one: the far side must be clear at the height they go across. Where something stands close behind it
  // (a shelf inside a shot-out shop window), they come down just past the wall instead, if that much is clear.
  let r = depth + DEPTH_STEP + OVER;
  if (physics.surfaceRay(x + dx * face, top + 0.5, z + dz * face, dx, 0, dz, r)) {
    r = depth + NEAR_OVER;
    if (physics.surfaceRay(x + dx * face, top + 0.5, z + dz * face, dx, 0, dz, r + PLAYER_RADIUS)) return null;
  }
  return { ledge: { x: Math.fround(x + dx * (face + r)), z: Math.fround(z + dz * (face + r)), top: Math.fround(top + CLEAR), reach: Math.fround(r) }, kind: top - y <= VAULT_MAX ? LedgeKind.Over : LedgeKind.ClimbOver };
}

/** Starts a ledge move: faces the wall, stops, and stands them up from a crouch. */
export function startLedge(p: PlayerState, found: { ledge: Ledge; kind: number }, dx: number, dz: number): void {
  p.mode = MoveMode.Ledge;
  p.move = 0;
  p.side = found.kind;
  p.ledge = found.ledge;
  p.vx = p.vz = 0;
  p.yaw = Math.atan2(-dx, -dz);
  unset(p, 'stance');
  unset(p, 'stanceTicks');
}

/** On foot with Jump just pressed, facing a ledge: grabs it. Returns true when it did (the jump doesn't happen). */
export function tryLedge(p: PlayerState, input: InputCommand, physics: PhysicsWorld): boolean {
  if (!(input.buttons & Buttons.Jump) || p.mode) return false;
  const { dx, dz } = heading(p, input);
  const found = findLedge(physics, p.x, p.y, p.z, dx, dz);
  if (!found) return false;
  startLedge(p, found, dx, dz);
  return true;
}

/**
 * In the air from a jump, moving into a ledge: grabs it if its top is no more than LEDGE_MAX above where they took off
 * (`ground`) and over their feet now. Returns true when it did.
 */
export function grabInAir(p: PlayerState, ground: number, physics: PhysicsWorld, dt: number): boolean {
  const speed = Math.hypot(p.vx, p.vz);
  if (speed < 0.5) return false;
  const [dx, dz] = [p.vx / speed, p.vz / speed];
  const found = findLedge(physics, p.x, ground, p.z, dx, dz, 0.05 + speed * dt);
  if (!found || found.ledge.top < p.y + 0.1) return false;
  startLedge(p, found, dx, dz);
  return true;
}

const smooth = (t: number): number => {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
};

/**
 * The share of what's left to go that one tick covers, for a move eased in over [from, to] of the whole: progress from
 * t0 to t1 over what remained at t0. A body anywhere along the way ends at the same place on the same tick.
 */
function toward(t0: number, t1: number, from: number, to: number): number {
  const p0 = smooth((t0 - from) / (to - from));
  const p1 = smooth((t1 - from) / (to - from));
  return p0 >= 1 ? 1 : (p1 - p0) / (1 - p0);
}

/** How each kind runs, as shares of its ticks: the rise to the top, the step in to the face, and the move over it. */
const PLAN = [
  { rise: [0, 0.65], close: [0, 0.3], over: [0.55, 1] },
  { rise: [0, 0.5], close: [0, 0.25], over: [0.3, 1] },
  { rise: [0, 0.6], close: [0, 0.25], over: [0.5, 1] },
] as const;

/**
 * One tick of a ledge move: up to the top, in against the face, then onto the top or across it. Ends standing on a
 * ledge climbed onto, or falling (MoveMode.Fall) on the far side of one gone over. The body is placed, not swept: it
 * passes over the ledge's corner, and through the invisible wall beyond a parapet.
 */
export function stepLedge(pid: number, p: PlayerState, physics: PhysicsWorld, dt: number): void {
  const ledge = p.ledge;
  if (!ledge) {
    endLedge(p);
    return;
  }
  const kind = p.side ?? 0;
  if (kind === LedgeKind.Ladder) return stepLadder(pid, p, ledge, physics, dt);
  const total = ledgeTicks(p);
  const plan = PLAN[kind] ?? PLAN[0];
  const tick = (p.move ?? 0) + 1;
  const [t0, t1] = [(tick - 1) / total, tick / total];
  const [dx, dz] = [-Math.sin(p.yaw), -Math.cos(p.yaw)];
  const [x0, z0] = [p.x, p.z];
  p.y += (ledge.top - p.y) * toward(t0, t1, plan.rise[0], plan.rise[1]);
  if (t0 < plan.close[1]) {
    // In against the face (its distance back from where the move ends is known), taking a small step if they grabbed from a little off.
    const fx = ledge.x - dx * (ledge.reach + PLAYER_RADIUS + 0.02);
    const fz = ledge.z - dz * (ledge.reach + PLAYER_RADIUS + 0.02);
    const k = toward(t0, t1, plan.close[0], plan.close[1]);
    // Never back out from the wall: only the part of the step that heads in to it.
    if ((fx - p.x) * dx + (fz - p.z) * dz > 0) {
      p.x += (fx - p.x) * k;
      p.z += (fz - p.z) * k;
    }
  }
  if (t1 > plan.over[0]) {
    const k = toward(Math.max(t0, plan.over[0]), t1, plan.over[0], plan.over[1]);
    p.x += (ledge.x - p.x) * k;
    p.z += (ledge.z - p.z) * k;
  }
  p.vx = (p.x - x0) / dt;
  p.vz = (p.z - z0) / dt;
  p.move = tick;
  if (tick >= total) {
    p.x = ledge.x;
    p.z = ledge.z;
    p.y = ledge.top;
    endLedge(p);
    if (kind === LedgeKind.Onto) {
      p.vx = p.vz = 0;
    } else {
      // Over and down the far side, carried on by the push off the top.
      p.mode = MoveMode.Fall;
      p.move = 0;
      p.side = 0;
      p.vx = dx * OVER_SPEED;
      p.vz = dz * OVER_SPEED;
    }
  }
  physics.placeCharacter(pid, p.x, p.y, p.z);
}

/** Clears a ledge move's fields: on their feet where they are (also a knockdown partway, which drops them). */
export function endLedge(p: PlayerState): void {
  unset(p, 'mode');
  unset(p, 'move');
  unset(p, 'side');
  unset(p, 'ledge');
}

/**
 * Building ladders (world/building-ladders.ts) are a ledge move too, LedgeKind.Ladder, so they cross the wire and are
 * predicted the same way. Up, `ledge` is where the climber steps off onto the roof (x, z, the roof's height in `top`)
 * and `reach` is the ladder's height; down, it is the ladder's foot (where they end, standing, out from the wall) and
 * `reach` is minus the height. The climber faces the wall, so the way out from it is the yaw snapped to an axis.
 */
/** Climbing speeds (m/s) up and down. */
const LADDER_UP = 1.8;
const LADDER_DOWN = 2.4;
/** Ticks onto the ladder from where they grabbed it, and over the top onto the roof (or out over the edge onto it). */
const LADDER_ON = 8;
const LADDER_OVER = 15;
/** How far in from the roof's edge a climb up ends (m). */
export const LADDER_ONTO = PLAYER_RADIUS + 0.3;
/** Grabbing a ladder's foot: how far across from its middle, and out from the wall's face, the body may be (m). */
const GRAB_ACROSS = 0.45;
const GRAB_OUT = PLAYER_RADIUS + 0.6;
/** Starting down from the roof: how far across, and back in from the edge (m). */
const TOP_ACROSS = 0.6;
const TOP_IN = 1.4;
/** Into the wall (or out over the edge) squarely enough: the stick's share along the ladder's axis. */
const GRAB_AIM = 0.8;

/** A ladder move's length in ticks, from its height (the sign of `reach` says up or down). */
export function ladderTicks(ledge: Ledge): number {
  const h = Math.abs(ledge.reach);
  const climb = Math.round((h / (ledge.reach >= 0 ? LADDER_UP : LADDER_DOWN)) * 30);
  return Math.min(250, LADDER_ON + LADDER_OVER + climb);
}

/** The way out from the wall for a climber facing it at `yaw`, snapped to an axis (ladders stand on axis-aligned walls). */
function outward(yaw: number): [number, number] {
  const [sx, cz] = [Math.sin(yaw), Math.cos(yaw)];
  return Math.abs(sx) > Math.abs(cz) ? [Math.sign(sx), 0] : [0, Math.sign(cz)];
}

/** On foot at a ladder's foot walking into it, or on the roof at its top walking out over the edge (or Use at either): starts the climb. */
export function tryLadder(p: PlayerState, input: InputCommand, ladders: readonly BuildingLadder[]): boolean {
  if (p.mode || p.ride !== undefined || ladders.length === 0) return false;
  const s = stick(input);
  const use = (input.buttons & Buttons.Use) !== 0;
  for (const l of ladders) {
    const across = Math.abs((p.x - l.x) * -l.nz + (p.z - l.z) * l.nx);
    const out = (p.x - l.x) * l.nx + (p.z - l.z) * l.nz;
    const push = s.amount > 0.5 ? s.dx * l.nx + s.dz * l.nz : 0;
    const h = l.top - l.foot;
    if (Math.abs(p.y - l.foot) < 0.5 && across < GRAB_ACROSS && out >= 0 && out < GRAB_OUT && (use || push <= -GRAB_AIM)) {
      const ledge = { x: Math.fround(l.x - l.nx * LADDER_ONTO), z: Math.fround(l.z - l.nz * LADDER_ONTO), top: Math.fround(l.top), reach: Math.fround(h) };
      startLadder(p, ledge, l.nx, l.nz);
      return true;
    }
    if (Math.abs(p.y - l.top) < 0.5 && across < TOP_ACROSS && out < 0 && out > -TOP_IN && (use || (push >= GRAB_AIM && out > -0.8))) {
      const ledge = { x: Math.fround(l.x + l.nx * LADDER_STAND_OFF), z: Math.fround(l.z + l.nz * LADDER_STAND_OFF), top: Math.fround(l.foot), reach: Math.fround(-h) };
      startLadder(p, ledge, l.nx, l.nz);
      return true;
    }
  }
  return false;
}

function startLadder(p: PlayerState, ledge: Ledge, nx: number, nz: number): void {
  p.mode = MoveMode.Ledge;
  p.move = 0;
  p.side = LedgeKind.Ladder;
  p.ledge = ledge;
  p.vx = p.vz = 0;
  // Facing the wall: into it is -n.
  p.yaw = Math.atan2(nx, nz);
  unset(p, 'stance');
  unset(p, 'stanceTicks');
}

/** Where a climber is on the ladder's line: its foot point out from the wall, and the climb's ends. */
function ladderLine(ledge: Ledge, yaw: number): { lx: number; lz: number; bottom: number; top: number; up: boolean } {
  const [nx, nz] = outward(yaw);
  const up = ledge.reach >= 0;
  const h = Math.abs(ledge.reach);
  // Up: the step-off point is LADDER_ONTO in from the face, the line LADDER_STAND_OFF out. Down: `ledge` is on the line.
  const back = up ? LADDER_ONTO + LADDER_STAND_OFF : 0;
  return { lx: ledge.x + nx * back, lz: ledge.z + nz * back, bottom: up ? ledge.top - h : ledge.top, top: up ? ledge.top : ledge.top + h, up };
}

/** The height on the ladder `k` (0..1) of the way through the climb, eased on and off at the ends. */
const climbAt = (bottom: number, top: number, k: number): number => bottom + (top - bottom) * smooth(k);

/** One tick of a ladder climb: onto its line, up (or down) it, then off onto the roof (or standing at its foot). */
function stepLadder(pid: number, p: PlayerState, ledge: Ledge, physics: PhysicsWorld, dt: number): void {
  const total = ladderTicks(ledge);
  const tick = (p.move ?? 0) + 1;
  const { lx, lz, bottom, top, up } = ladderLine(ledge, p.yaw);
  const [x0, z0] = [p.x, p.z];
  if (up) {
    const climb = total - LADDER_ON - LADDER_OVER;
    if (tick <= LADDER_ON) {
      // Onto the line from wherever they grabbed it.
      const k = toward(tick - 1, tick, 0, LADDER_ON);
      p.x += (lx - p.x) * k;
      p.z += (lz - p.z) * k;
    } else if (tick <= LADDER_ON + climb) {
      p.x = lx;
      p.z = lz;
      p.y = Math.fround(climbAt(bottom, top, (tick - LADDER_ON) / climb));
    } else {
      // In over the edge onto the roof.
      const k = toward(tick - 1 - LADDER_ON - climb, tick - LADDER_ON - climb, 0, LADDER_OVER);
      p.y = top;
      p.x += (ledge.x - p.x) * k;
      p.z += (ledge.z - p.z) * k;
    }
  } else {
    const climb = total - LADDER_ON - LADDER_OVER;
    if (tick <= LADDER_OVER) {
      // Out over the edge onto the ladder's line, turned to face the wall.
      const k = toward(tick - 1, tick, 0, LADDER_OVER);
      p.x += (lx - p.x) * k;
      p.z += (lz - p.z) * k;
      p.y = top;
    } else {
      p.x = lx;
      p.z = lz;
      p.y = Math.fround(climbAt(top, bottom, Math.min(1, (tick - LADDER_OVER) / climb)));
    }
  }
  p.vx = (p.x - x0) / dt;
  p.vz = (p.z - z0) / dt;
  p.move = tick;
  if (tick >= total) {
    p.x = up ? ledge.x : lx;
    p.z = up ? ledge.z : lz;
    p.y = up ? top : bottom;
    p.vx = p.vz = 0;
    endLedge(p);
  }
  physics.placeCharacter(pid, p.x, p.y, p.z);
}
