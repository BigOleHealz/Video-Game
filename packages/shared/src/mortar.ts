import { TICK_DT } from './constants';

/**
 * The portable mortar (a 60 mm light mortar). It's set down on the ground in front of whoever carries it and lobs a
 * shell up a high arc onto a spot on the ground: indirect fire, over buildings and walls onto whatever is behind them.
 *
 * The aim's pitch picks the range (mortarRange: looking down drops the shell close, looking up throws it far), and the
 * yaw the bearing. The server works out the launch from that (mortarShot): the lowest of three propellant charges that
 * reaches, at the high-angle elevation that lands it on the spot. The shell then flies a plain ballistic arc whose
 * whole path is a pure function of its launch (mortarAt), so it rides the rockets' wire (rockets.ts) unchanged: its
 * kind byte says which charge (and so the muzzle speed), and the launch's direction says the elevation.
 */

/** Ballistic gravity for a shell (m/s²): heavier than real so a long shot lands in about ten seconds rather than fifteen. */
export const MORTAR_GRAVITY = 16;
/** Muzzle speed (m/s) for each propellant charge, lightest first: about 110, 250 and 480 m at most. */
export const MORTAR_CHARGES: readonly number[] = [44, 64, 88];
/** The rockets' kind byte for the lightest charge; the next charges follow it (rockets.ts RocketKind.Mortar). */
export const MORTAR_KIND = 5;
/** The closest and farthest it can drop a shell (m from the tube). */
export const MORTAR_MIN_RANGE = 25;
export const MORTAR_MAX_RANGE = 320;
/** The aim's pitch (rad, up positive) that maps to the closest and farthest range; between them the range grows geometrically. */
export const MORTAR_PITCH_NEAR = -0.9;
export const MORTAR_PITCH_FAR = 0.5;
/** The steepest and flattest the tube is laid (rad above the horizon), as a real mortar's elevation limits. */
export const MORTAR_MAX_ELEVATION = (85 * Math.PI) / 180;
export const MORTAR_MIN_ELEVATION = (45 * Math.PI) / 180;
/** The tube's mouth when it's set down: this far ahead of the feet and this high (m). */
export const MORTAR_TUBE_FORWARD = 0.75;
export const MORTAR_TUBE_HEIGHT = 0.85;
/** A shell that hasn't come down after this long bursts anyway (it fell off the world). */
export const MORTAR_LIFE_TICKS = Math.round(30 / TICK_DT);
/** Seconds before impact the incoming whistle starts, and how close to the impact (m) you hear it. */
export const MORTAR_WHISTLE_LEAD = 2.4;
export const MORTAR_WHISTLE_RANGE = 70;

/**
 * Setting it up: it can't be fired from the shoulder. The first press of the trigger with it carried sets it down
 * (Buttons.Sights held from then on says it's laid), and it takes this long to set up before the first round can go.
 */
export const MORTAR_DEPLOY_TICKS = Math.round(1.1 / TICK_DT);
/** Laid, the crew stays put: moving further than this (m) from where it went down packs it away again (server). */
export const MORTAR_DEPLOY_SLIP = 1;

/**
 * The aim (yaw, the pitch that asks for the range, and that range) that drops a shell on the ground at (tx, tz) for
 * someone standing at (x, z): the inverse of mortarAim, so a spot picked on the ground goes over the wire as the usual
 * yaw and pitch. A spot nearer or farther than the tube reaches is pulled in along its bearing to the nearest it can.
 */
export function mortarAimAt(x: number, z: number, tx: number, tz: number, fallbackYaw = 0): { yaw: number; pitch: number; range: number } {
  const dx = tx - x;
  const dz = tz - z;
  const d = Math.hypot(dx, dz);
  const yaw = d > 1e-3 ? Math.atan2(-dx, -dz) : fallbackYaw;
  const range = Math.max(MORTAR_MIN_RANGE, Math.min(MORTAR_MAX_RANGE, d - MORTAR_TUBE_FORWARD));
  return { yaw, pitch: mortarPitchFor(range), range };
}

/** The spot (tx, tz) pulled into the tube's reach from someone standing at (x, z): the ring stops at the edge, smoothly. */
export function clampMortarTarget(x: number, z: number, tx: number, tz: number, fallbackYaw = 0): { x: number; z: number } {
  const a = mortarAimAt(x, z, tx, tz, fallbackYaw);
  const d = a.range + MORTAR_TUBE_FORWARD;
  return { x: x - Math.sin(a.yaw) * d, z: z - Math.cos(a.yaw) * d };
}

/** The first stretch of a shell's flight checked for cover over the tube (s), in this many straight pieces. */
export const MORTAR_CLEAR_TIME = 0.8;
const MORTAR_CLEAR_STEPS = 8;

/** Whether a rocket kind is a mortar shell, and its muzzle speed. */
export const isMortar = (kind: number | undefined): boolean => kind !== undefined && kind >= MORTAR_KIND && kind < MORTAR_KIND + MORTAR_CHARGES.length;
export const mortarSpeed = (kind: number): number => MORTAR_CHARGES[kind - MORTAR_KIND] ?? MORTAR_CHARGES[0]!;

/** The range (m from the tube) the aim's pitch asks for. */
export function mortarRange(pitch: number): number {
  const u = Math.max(0, Math.min(1, (pitch - MORTAR_PITCH_NEAR) / (MORTAR_PITCH_FAR - MORTAR_PITCH_NEAR)));
  return MORTAR_MIN_RANGE * Math.pow(MORTAR_MAX_RANGE / MORTAR_MIN_RANGE, u);
}

/** The aim pitch that asks for `range` (the inverse of mortarRange, clamped to the mortar's reach). */
export function mortarPitchFor(range: number): number {
  const r = Math.max(MORTAR_MIN_RANGE, Math.min(MORTAR_MAX_RANGE, range));
  return MORTAR_PITCH_NEAR + (Math.log(r / MORTAR_MIN_RANGE) / Math.log(MORTAR_MAX_RANGE / MORTAR_MIN_RANGE)) * (MORTAR_PITCH_FAR - MORTAR_PITCH_NEAR);
}

/** Where the tube's mouth is for someone standing at (x, y, z) (feet) facing `yaw` (forward is -Z at yaw 0). */
export function mortarTube(x: number, y: number, z: number, yaw: number): { x: number; y: number; z: number } {
  return { x: x - Math.sin(yaw) * MORTAR_TUBE_FORWARD, y: y + MORTAR_TUBE_HEIGHT, z: z - Math.cos(yaw) * MORTAR_TUBE_FORWARD };
}

/** The spot on the ground (x, z) `range` metres from the tube along `yaw`. */
export function mortarSpot(tube: { x: number; z: number }, yaw: number, range: number): { x: number; z: number } {
  return { x: tube.x - Math.sin(yaw) * range, z: tube.z - Math.cos(yaw) * range };
}

/**
 * The launch that drops a shell `range` metres away at height `targetY` from a tube at height `tubeY`: the lightest
 * charge with a high-angle solution inside the elevation limits, and that elevation. Out of reach of every charge, the
 * heaviest charge at 45 degrees (its farthest). Also the flight time (s).
 */
export function mortarShot(tubeY: number, range: number, targetY: number): { kind: number; pitch: number; flight: number } {
  const g = MORTAR_GRAVITY;
  const h = targetY - tubeY;
  const r = Math.max(1, range);
  for (let i = 0; i < MORTAR_CHARGES.length; i++) {
    const v = MORTAR_CHARGES[i]!;
    const v2 = v * v;
    const root = v2 * v2 - g * (g * r * r + 2 * h * v2);
    if (root < 0) continue;
    const pitch = Math.atan((v2 + Math.sqrt(root)) / (g * r));
    if (pitch > MORTAR_MAX_ELEVATION || pitch < MORTAR_MIN_ELEVATION) continue;
    return { kind: MORTAR_KIND + i, pitch, flight: r / (v * Math.cos(pitch)) };
  }
  const last = MORTAR_CHARGES.length - 1;
  const v = MORTAR_CHARGES[last]!;
  const pitch = MORTAR_MIN_ELEVATION;
  return { kind: MORTAR_KIND + last, pitch, flight: mortarFallTime(v * Math.sin(pitch), h) };
}

/** Seconds until something thrown up at `vy` (m/s) comes down through a height `h` (m) above its start (the falling root). */
export function mortarFallTime(vy: number, h: number): number {
  const g = MORTAR_GRAVITY;
  const d = vy * vy - 2 * g * h;
  return d < 0 ? vy / g : (vy + Math.sqrt(d)) / g;
}

/** A shell's place `t` seconds after it left the tube at (x, y, z) along the unit direction (dx, dy, dz) at `speed`. */
export function ballisticAt(x: number, y: number, z: number, dx: number, dy: number, dz: number, speed: number, t: number, out: { x: number; y: number; z: number }): { x: number; y: number; z: number } {
  const s = Math.max(0, t);
  out.x = x + dx * speed * s;
  out.y = y + dy * speed * s - 0.5 * MORTAR_GRAVITY * s * s;
  out.z = z + dz * speed * s;
  return out;
}

/** A shell's velocity `t` seconds after launch (for pointing its nose along the flight). */
export function ballisticVelocity(dx: number, dy: number, dz: number, speed: number, t: number, out: { x: number; y: number; z: number }): { x: number; y: number; z: number } {
  out.x = dx * speed;
  out.y = dy * speed - MORTAR_GRAVITY * Math.max(0, t);
  out.z = dz * speed;
  return out;
}

/**
 * The whole aim for someone at (x, y, z) facing `yaw` with the view pitched `pitch`, given the ground height `groundY`
 * at a spot: the tube, the spot (with its ground height), the launch and its flight. `groundY` is asked for the spot
 * (the server and client each look the ground up in their physics: carGround).
 */
export function mortarAim(x: number, y: number, z: number, yaw: number, pitch: number, groundY: (x: number, z: number) => number): { tube: { x: number; y: number; z: number }; spot: { x: number; y: number; z: number }; range: number; kind: number; pitch: number; flight: number } {
  const tube = mortarTube(x, y, z, yaw);
  const range = mortarRange(pitch);
  const s = mortarSpot(tube, yaw, range);
  const sy = groundY(s.x, s.z);
  const shot = mortarShot(tube.y, range, sy);
  return { tube, spot: { x: s.x, y: sy, z: s.z }, range, ...shot };
}

/**
 * Whether the first stretch of a shell's flight is clear: under a roof, an awning or a tree, or hard against a wall,
 * the bomb would go off in the crew's faces, so the tube won't fire (the HUD says why). `hit` is the world's raycast
 * along a unit direction for a length; true when something is in the way.
 */
export function mortarClear(tube: { x: number; y: number; z: number }, yaw: number, kind: number, pitch: number, hit: (ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, length: number) => boolean): boolean {
  const d = { dx: -Math.sin(yaw) * Math.cos(pitch), dy: Math.sin(pitch), dz: -Math.cos(yaw) * Math.cos(pitch) };
  const speed = mortarSpeed(kind);
  const a = { x: tube.x, y: tube.y, z: tube.z };
  const b = { x: 0, y: 0, z: 0 };
  for (let i = 1; i <= MORTAR_CLEAR_STEPS; i++) {
    ballisticAt(tube.x, tube.y, tube.z, d.dx, d.dy, d.dz, speed, (i / MORTAR_CLEAR_STEPS) * MORTAR_CLEAR_TIME, b);
    const length = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    if (length > 1e-6 && hit(a.x, a.y, a.z, (b.x - a.x) / length, (b.y - a.y) / length, (b.z - a.z) / length, length)) return false;
    a.x = b.x;
    a.y = b.y;
    a.z = b.z;
  }
  return true;
}

/** The trace of a shell's whole flight for the landing marker: straight pieces this long (s). A 0.1 s chord sags under 2 cm. */
export const MORTAR_TRACE_STEP = 0.1;

/**
 * Where a shell launched from `tube` along `yaw` at `pitch` with charge `kind` actually comes down: the first thing
 * its arc meets (a wall, a roof, a parked truck) or, if nothing is in the way, the aimed spot at the end of its
 * `flight`. `hit` is the world's raycast along a unit direction for a length, returning how far along it hit (null
 * for a miss). Also the time it lands (s), whether it struck something before the spot, and the direction it was
 * flying as it came down. `speed` is the muzzle speed (a HIMARS rocket's, on the same gravity).
 */
export function mortarImpact(
  tube: { x: number; y: number; z: number },
  yaw: number,
  kind: number,
  pitch: number,
  flight: number,
  spot: { x: number; y: number; z: number },
  hit: (ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, length: number) => number | null,
  speed = mortarSpeed(kind),
): { x: number; y: number; z: number; t: number; struck: boolean; dx: number; dy: number; dz: number } {
  const dx = -Math.sin(yaw) * Math.cos(pitch);
  const dy = Math.sin(pitch);
  const dz = -Math.cos(yaw) * Math.cos(pitch);
  const a = { x: tube.x, y: tube.y, z: tube.z };
  const b = { x: 0, y: 0, z: 0 };
  let t0 = 0;
  let ux = dx;
  let uy = dy;
  let uz = dz;
  while (t0 < flight) {
    const t1 = Math.min(flight, t0 + MORTAR_TRACE_STEP);
    ballisticAt(tube.x, tube.y, tube.z, dx, dy, dz, speed, t1, b);
    const length = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    if (length > 1e-6) {
      ux = (b.x - a.x) / length;
      uy = (b.y - a.y) / length;
      uz = (b.z - a.z) / length;
      const h = hit(a.x, a.y, a.z, ux, uy, uz, length);
      if (h !== null) return { x: a.x + ux * h, y: a.y + uy * h, z: a.z + uz * h, t: t0 + (h / length) * (t1 - t0), struck: true, dx: ux, dy: uy, dz: uz };
    }
    a.x = b.x;
    a.y = b.y;
    a.z = b.z;
    t0 = t1;
  }
  return { x: spot.x, y: spot.y, z: spot.z, t: flight, struck: false, dx: ux, dy: uy, dz: uz };
}
