import { createRng, type Rng } from './rng';
import { REEF_SITES, reefPieces } from './reefs';
import { treasureSpots } from './reef';
import { BRIDGE_TOP, HOUSE, sectionToWorld, WRECK_REACH, WRECK_SECTIONS, wreckTouches, type WreckSection } from './shipwreck';
import { seabedY, WATER_LEVEL } from './water';
import type { Land } from './world/block';
import type { FishSpecies } from './spearfish';

/**
 * Rays: reef manta rays wheeling through open water off the reefs and over the big wreck (now and then turning a
 * slow backward somersault, as mantas do when they feed), spotted eagle rays flying in small squadrons over the reefs,
 * and southern stingrays lying in the sand round the reefs and the wreck, now and then lifting off to glide a few
 * metres and settle again.
 *
 * Like the seabed critters, nothing is simulated or sent: where each animal lives is a pure function of the lands
 * (`seaRays`) and where it is a pure function of the clock (`rayPose`). They're protected or harmless to leave be, so
 * none may be speared (reversible: flip `spearable`).
 */

export const RayKind = { Manta: 0, EagleRay: 1, Stingray: 2 } as const;
export type RayKind = (typeof RayKind)[keyof typeof RayKind];

export interface RaySpecies extends Pick<FishSpecies, 'name' | 'length' | 'height' | 'width' | 'value'> {
  spearable: boolean;
  habitat: string;
}

/** Real sizes (m): `width` is the wingspan (disc width), `length` the disc from snout to the tail's root. */
export const RAYS: readonly RaySpecies[] = [
  { name: 'Manta ray', length: 2.2, height: 0.5, width: 5, value: 0, spearable: false, habitat: 'Open water off the reefs and over the wreck' },
  { name: 'Spotted eagle ray', length: 1, height: 0.2, width: 1.9, value: 0, spearable: false, habitat: 'Squadrons over the reefs and the sand between' },
  { name: 'Southern stingray', length: 1.15, height: 0.14, width: 1.25, value: 0, spearable: false, habitat: 'Sand round the reefs and the wreck' },
];

/** A ray's home. Mantas and eagle rays fly an ellipse; stingrays shuttle between two spots on the sand. */
export interface SeaRay {
  kind: RayKind;
  /** Ellipse centre and height (fliers), or the first resting spot (stingrays; y the sand under it). */
  x: number;
  y: number;
  z: number;
  /** Ellipse half-widths (fliers); for a stingray, the second resting spot's x and z. */
  rx: number;
  rz: number;
  /** Stingray: the sand's height at the second spot. Fliers: which way round the ellipse (+1 or -1). */
  y2: number;
  /** Wingspan over the species' own. */
  scale: number;
  /** For an eagle ray, its place in the squadron (0 leads); its sideways and height offsets from the leader's line. */
  rank: number;
  side: number;
  drop: number;
  /** 0..1 per animal: pace, phase and the look of its markings. */
  seed: number;
}

const TAU = Math.PI * 2;
const rand = (rng: Rng, a: number, b: number): number => a + rng.next() * (b - a);

/** Lowest clearance (m) a flier keeps over the sand, and over reef sites (where coral heads stand up to ~3 m). */
const SAND_CLEAR = 2.2;
const REEF_CLEAR = 4.2;
/** And the highest it comes: a metre and more under the surface, so no wingtip breaks it. */
const SURFACE_CLEAR = 1.6;

const onReef = (x: number, z: number): boolean => REEF_SITES.some((r) => Math.hypot(x - r.x, z - r.z) < r.radius + 3);

/** The lowest a flier on this ellipse may go, sampled round it. */
function floorUnder(lands: readonly Land[], cx: number, cz: number, rx: number, rz: number, spread = 0): number {
  let floor = -Infinity;
  for (let i = 0; i < 96; i++) {
    const t = (i / 96) * TAU;
    for (const k of spread ? [-spread, 0, spread] : [0]) {
      const x = cx + (rx + k) * Math.cos(t);
      const z = cz + (rz + k) * Math.sin(t);
      floor = Math.max(floor, seabedY(lands, x, z) + (onReef(x, z) ? REEF_CLEAR : SAND_CLEAR));
    }
  }
  return floor;
}

/** The rays of a world, in a stable order (placement is seeded, so every client agrees). */
export function seaRays(lands: readonly Land[]): SeaRay[] {
  const out: SeaRay[] = [];
  const rng = createRng(0x7a45);

  // --- Mantas: wide, slow ellipses in open water. ---
  const manta = (cx: number, cz: number, rx: number, rz: number, y: number, scale: number): void => {
    // Never under the floor's clearance, nor up near the surface (its somersault shrinks to fit the water over it).
    // A wingspan of five metres: the banked wingtip needs a metre more under it than a small flier's body.
    const low = floorUnder(lands, cx, cz, rx, rz) + MANTA_BOB + 1;
    const top = WATER_LEVEL - SURFACE_CLEAR - MANTA_BOB - 2;
    out.push({ kind: RayKind.Manta, x: cx, y: Math.min(top, Math.max(low, y)), z: cz, rx, rz, y2: rng.next() < 0.5 ? 1 : -1, scale, rank: 0, side: 0, drop: 0, seed: rng.next() });
  };
  // Along the plateau's seaward edge north of the East Quay reef, about six metres down.
  manta(150, -612, 38, 15, -9, 0.92);
  // Out over the drop-off, in the blue.
  manta(40, -628, 52, 26, -11, 1.04);
  // High over the big wreck, where a diver on its decks looks up at the silhouette.
  const stern = WRECK_SECTIONS[1] as WreckSection;
  const bridge = sectionToWorld(stern, HOUSE.u0 + 5, 0, BRIDGE_TOP);
  manta(WRECK_REACH.x + 6, WRECK_REACH.z - 4, 44, 30, bridge.y + 13, 1.2);

  // --- Eagle rays: squadrons of three to five flying a loop over the reefs and the sand between. ---
  const squadron = (cx: number, cz: number, rx: number, rz: number, n: number, depth: number): void => {
    const low = floorUnder(lands, cx, cz, rx, rz, 4);
    const y = Math.min(WATER_LEVEL - SURFACE_CLEAR - 0.6, Math.max(low + 1.2, WATER_LEVEL - depth));
    const dir = rng.next() < 0.5 ? 1 : -1;
    const seed = rng.next();
    for (let i = 0; i < n; i++) {
      // A loose echelon: each one a body length or two behind and out to one side of the one ahead, a little lower.
      const side = i === 0 ? 0 : (i % 2 ? 1 : -1) * (1.4 + Math.floor((i + 1) / 2) * 1.1 + rand(rng, -0.3, 0.3));
      const drop = i === 0 ? 0 : rand(rng, -0.5, 0.9);
      out.push({ kind: RayKind.EagleRay, x: cx, y, z: cz, rx, rz, y2: dir, scale: rand(rng, 0.85, 1.12), rank: i, side, drop, seed: (seed + i * 0.137) % 1 });
    }
  };
  const north = REEF_SITES[1]!;
  const west = REEF_SITES[2]!;
  squadron((north.x + west.x) / 2, (north.z + west.z) / 2, 46, 34, 5, 5.5);
  const sandKey = REEF_SITES[3]!;
  const eastPatch = REEF_SITES[4]!;
  squadron((sandKey.x + eastPatch.x) / 2 - 4, (sandKey.z + eastPatch.z) / 2, 26, 72, 4, 5);
  // A third cruising the plateau's edge north of Lantern Point.
  squadron(-10, -560, 62, 12, 3, 5);

  // --- Stingrays: on the sand at a reef's skirts and round the wreck, each with a second spot a glide away. ---
  const pieces = reefPieces(lands, treasureSpots(lands));
  // Only where the sand is flat or an even slope: the client draws the shelf's curving slopes on a coarse grid, which a
  // ray lying on the true curve could end up under.
  const level = (x: number, z: number, y: number): boolean =>
    [[6, 0], [0, 6], [4.2, 4.2], [4.2, -4.2]].every(([dx, dz]) => Math.abs((seabedY(lands, x + dx!, z + dz!) + seabedY(lands, x - dx!, z - dz!)) / 2 - y) < 0.03);
  const clearOfCoral = (x: number, z: number): boolean => pieces.every((p) => Math.hypot(p.x - x, p.z - z) > 2.2 + p.scale);
  const stingray = (x: number, z: number, wreck: boolean): boolean => {
    const y = seabedY(lands, x, z);
    if (y > WATER_LEVEL - 1.6 || !level(x, z, y) || !clearOfCoral(x, z)) return false;
    if (wreck && wreckTouches(x, y + 0.3, z, 2.5)) return false;
    // The second spot: 5 to 11 m off, also clear sand.
    for (let k = 0; k < 12; k++) {
      const a = rng.next() * TAU;
      const d = rand(rng, 5, 11);
      const x2 = x + Math.cos(a) * d;
      const z2 = z + Math.sin(a) * d;
      const y2 = seabedY(lands, x2, z2);
      if (y2 > WATER_LEVEL - 1.6 || !level(x2, z2, y2) || !clearOfCoral(x2, z2) || Math.abs(y2 - y) > 1) continue;
      if (wreck && (wreckTouches(x2, y2 + 0.3, z2, 2.5) || pathTouchesWreck(x, y, z, x2, y2, z2))) continue;
      out.push({ kind: RayKind.Stingray, x, y, z, rx: x2, rz: z2, y2, scale: rand(rng, 0.75, 1.15), rank: 0, side: 0, drop: 0, seed: rng.next() });
      return true;
    }
    return false;
  };
  REEF_SITES.forEach((reef) => {
    // Not the keys' shallow snorkel reef: leaving it out keeps every other site's seeded draws where they were.
    if (reef.style !== 'reef' || reef.snorkel) return;
    const want = Math.max(2, Math.round(reef.radius / 9));
    let placed = 0;
    for (let i = 0; i < 80 && placed < want; i++) {
      const a = rng.next() * TAU;
      const r = reef.radius * rand(rng, 0.75, 1.5);
      if (stingray(reef.x + Math.cos(a) * r, reef.z + Math.sin(a) * r, false)) placed++;
    }
  });
  let placed = 0;
  for (let i = 0; i < 120 && placed < 4; i++) {
    const a = rng.next() * TAU;
    const r = rand(rng, WRECK_REACH.radius * 0.6, WRECK_REACH.radius + 12);
    if (stingray(WRECK_REACH.x + Math.cos(a) * r, WRECK_REACH.z + Math.sin(a) * r, true)) placed++;
  }
  return out;
}

function pathTouchesWreck(x: number, y: number, z: number, x2: number, y2: number, z2: number): boolean {
  for (let k = 0; k <= 10; k++) {
    const t = k / 10;
    if (wreckTouches(x + (x2 - x) * t, y + (y2 - y) * t + 0.5, z + (z2 - z) * t, 2)) return true;
  }
  return false;
}

/** How a ray is drawn: where, which way (0 faces -Z), pitch and roll (rad), size, and its wingbeat. */
export interface RayPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
  scale: number;
  /** The wingbeat's phase (rad) and size (0 wings still .. 1 a full stroke). */
  phase: number;
  beat: number;
  /** 1 lying in the sand (a stingray dusted over), 0 in the water. */
  rest: number;
}

/** A manta's somersault: radius per unit of scale (m), how long it takes, and how often (s). */
const MANTA_LOOP = 3.2;
/** How far a manta rises and falls on its lazy swell (m). */
const MANTA_BOB = 0.7;
const LOOP_TIME = 9;
const LOOP_EVERY = 46;
/** Cruising speeds (m/s). */
const MANTA_SPEED = 1.3;
const EAGLE_SPEED = 1.5;

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * Seconds along the path by `t`, when the animal slows almost to a stop for each somersault (`slow` of the speed is
 * lost over a raised-cosine dip `time` long, once every `every` seconds starting at `start`).
 */
function pathSeconds(t: number, every: number, time: number, start: number, slow: number): { s: number; u: number } {
  const m = t - start;
  const cycles = Math.floor(m / every);
  const into = m - cycles * every;
  const u = into < time ? into / time : -1;
  // Each full dip takes `slow * time / 2` seconds off; a dip under way takes its integral so far.
  const lost = cycles * slow * time * 0.5 + (u >= 0 ? slow * time * 0.5 * (u - Math.sin(TAU * u) / TAU) : slow * time * 0.5);
  return { s: t - lost, u };
}

const fresh = (): RayPose => ({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, scale: 1, phase: 0, beat: 0, rest: 0 });

/** Where `r` is at `seconds` of world time. */
export function rayPose(r: SeaRay, seconds: number, out: RayPose = fresh()): RayPose {
  out.scale = r.scale;
  out.rest = 0;
  if (r.kind === RayKind.Stingray) return stingrayPose(r, seconds, out);
  const manta = r.kind === RayKind.Manta;
  const dir = r.y2;
  const mean = (r.rx + r.rz) / 2;
  const speed = (manta ? MANTA_SPEED : EAGLE_SPEED) * Math.sqrt(r.scale);
  // A squadron shares its leader's clock; mantas each keep their own.
  const { s, u } = manta ? pathSeconds(seconds, LOOP_EVERY + r.seed * 20, LOOP_TIME, r.seed * 40, 0.9) : { s: seconds, u: -1 };
  const lag = r.rank ? (r.rank * 2.6) / mean : 0;
  const t = dir * ((s * speed) / mean + r.seed * TAU) - dir * lag;
  const c = Math.cos(t);
  const sn = Math.sin(t);
  // The tangent (direction of travel) and the outward normal of the ellipse.
  const tx = -r.rx * sn * dir;
  const tz = r.rz * c * dir;
  const tl = Math.hypot(tx, tz) || 1;
  const nx = r.rz * c;
  const nz = r.rx * sn;
  const nl = Math.hypot(nx, nz) || 1;
  out.x = r.x + r.rx * c + (nx / nl) * r.side;
  out.z = r.z + r.rz * sn + (nz / nl) * r.side;
  const bob = manta ? MANTA_BOB : 0.4;
  const swell = seconds * (manta ? 0.11 : 0.17) + r.seed * 11 + r.rank * 0.8;
  out.y = r.y - r.drop + bob * Math.sin(swell);
  out.yaw = Math.atan2(-tx / tl, -tz / tl);
  out.pitch = 0.09 * Math.cos(swell);
  // Banked into the turn (the ellipse always turns the same way for a given direction).
  out.roll = -0.16 * dir;
  // Flap a few strokes, then glide with the wings held a touch up; mantas slower and deeper than eagle rays.
  const period = manta ? 4.4 : 2.1;
  out.phase = (seconds * TAU) / period + r.seed * TAU + r.rank * 0.5;
  const rhythm = 0.5 + 0.5 * Math.sin((seconds * TAU) / (manta ? 23 : 13) + r.seed * 17 + r.rank * 0.4);
  out.beat = 0.3 + 0.7 * smooth(0.25, 0.7, rhythm);
  if (u >= 0) {
    // The somersault: nose up, over on its back and round, a vertical circle along the line of travel.
    const phi = TAU * smooth(0, 1, u);
    const R = mantaLoop(r);
    const fx = -Math.sin(out.yaw);
    const fz = -Math.cos(out.yaw);
    out.x += fx * R * Math.sin(phi);
    out.z += fz * R * Math.sin(phi);
    out.y += R * (1 - Math.cos(phi));
    out.pitch += phi;
    // Level through the loop, rolling back into the bank after.
    out.roll *= 1 - Math.sin(Math.PI * u);
    out.beat = 1;
  }
  return out;
}

/** A manta's somersault radius: its full size where the water over it allows, smaller where it doesn't. */
export function mantaLoop(r: SeaRay): number {
  return Math.max(0.8, Math.min(MANTA_LOOP * r.scale, (WATER_LEVEL - SURFACE_CLEAR - MANTA_BOB - r.y) / 2));
}

/** Lying in the sand for `rest` seconds, then gliding `go` seconds to the other spot. */
const STING_REST = 26;
const STING_GO = 9;

function stingrayPose(r: SeaRay, seconds: number, out: RayPose): RayPose {
  const rest = STING_REST + r.seed * 22;
  const half = rest + STING_GO;
  const m = (((seconds + r.seed * 300) % (2 * half)) + 2 * half) % (2 * half);
  const leg = m < half ? 0 : 1;
  const since = m - leg * half;
  const k = (since - rest) / STING_GO;
  // From A to B on leg 0, back on leg 1.
  const [ax, ay, az, bx, by, bz] = leg === 0 ? [r.x, r.y, r.z, r.rx, r.y2, r.rz] : [r.rx, r.y2, r.rz, r.x, r.y, r.z];
  const away = Math.atan2(-(bx - ax), -(bz - az));
  const back = Math.atan2(-(ax - bx), -(az - bz));
  // Arrived at A facing along the last glide (away from B); it turns towards B as it lifts off.
  const settled = 1 - smooth(0, 0.12, k);
  if (k <= 0) {
    out.x = ax;
    out.y = ay + 0.06;
    out.z = az;
    out.yaw = back;
    out.pitch = 0;
    out.roll = 0;
    out.rest = smooth(0, 4, since);
    out.phase = seconds * 1.6 + r.seed * TAU;
    // A slow ripple along the margins while it lies there (breathing through the spiracles).
    out.beat = 0.08;
    return out;
  }
  const e = smooth(0, 1, k);
  out.x = ax + (bx - ax) * e;
  out.z = az + (bz - az) * e;
  // A low glide, a hand or two off the sand, lifting off nose first and settling flat.
  out.y = ay + (by - ay) * e + 0.06 + 0.55 * Math.sin(Math.PI * Math.min(1, k));
  // Turn on lift-off: the shortest way from the old heading to the new.
  let turn = away - back;
  turn = Math.atan2(Math.sin(turn), Math.cos(turn));
  out.yaw = back + turn * smooth(0, 0.25, k);
  out.pitch = 0.12 * Math.cos(Math.PI * Math.min(1, k));
  out.roll = 0.05 * Math.sin(seconds * 0.9 + r.seed * 7);
  out.rest = settled * 0.6;
  out.phase = seconds * 4.2 + r.seed * TAU;
  out.beat = 0.2 + 0.8 * Math.sin(Math.PI * Math.min(1, k));
  return out;
}
