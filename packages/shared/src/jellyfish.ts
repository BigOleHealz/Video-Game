import { createRng } from './rng';
import { REEF_SITES } from './reefs';
import { WRECK_REACH } from './shipwreck';
import { seabedY, WATER_LEVEL } from './water';
import type { Land } from './world/block';

/**
 * Jellyfish: blooms of moon jellies hanging in the water off the reefs and over the wreck, and Atlantic sea nettles
 * trailing long tentacles out in the open water. They drift on slow currents and pulse their bells, lifting a little
 * on each beat and sinking between.
 *
 * Like the rays and the seabed critters, nothing is simulated or sent: where each jelly lives is a pure function of
 * the lands (`seaJellies`) and where it is a pure function of the clock (`jellyPose`). They don't sting (yet).
 */

export const JellyKind = { Moon: 0, SeaNettle: 1 } as const;
export type JellyKind = (typeof JellyKind)[keyof typeof JellyKind];

/** Real sizes (m): bell diameter, and how far below the bell the tentacles and oral arms hang. */
export const JELLIES: readonly { name: string; bell: number; trail: number }[] = [
  { name: 'Moon jelly', bell: 0.3, trail: 0.3 },
  { name: 'Atlantic sea nettle', bell: 0.25, trail: 1.3 },
];

export interface Jelly {
  kind: JellyKind;
  /** Home: the middle of its drift. */
  x: number;
  y: number;
  z: number;
  /** Bell size over the species' own. */
  scale: number;
  /** How far it wanders from home (m) across and up and down. */
  wander: number;
  rise: number;
  seed: number;
}

const TAU = Math.PI * 2;

/** Highest a bell's top comes (m below the surface), and the clearance its trailing tentacles keep over the floor. */
const SURFACE_CLEAR = 0.5;
const FLOOR_CLEAR = 1;

/** The jellies of a world, in a stable order. */
export function seaJellies(lands: readonly Land[]): Jelly[] {
  const out: Jelly[] = [];
  const rng = createRng(0x1e11f);
  const add = (kind: JellyKind, x: number, z: number, depth: number, scale: number, wander: number, rise: number): void => {
    const spec = JELLIES[kind]!;
    // Kept between the surface and the floor for the whole of its drift (bell on top, tentacles below).
    let floor = -Infinity;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU;
      floor = Math.max(floor, seabedY(lands, x + Math.cos(a) * wander, z + Math.sin(a) * wander));
    }
    const top = WATER_LEVEL - SURFACE_CLEAR - spec.bell * scale * 0.5 - rise - 0.3;
    const low = floor + FLOOR_CLEAR + spec.trail * scale + rise + 0.3;
    if (low > top) return;
    out.push({ kind, x, y: Math.max(low, Math.min(top, WATER_LEVEL - depth)), z, scale, wander, rise, seed: rng.next() });
  };
  // Moon jelly blooms: a loose cloud each, most of them in the top few metres.
  const bloom = (cx: number, cz: number, n: number, radius: number, shallow: number, deep: number): void => {
    for (let i = 0; i < n; i++) {
      const a = rng.next() * TAU;
      const r = Math.sqrt(rng.next()) * radius;
      add(JellyKind.Moon, cx + Math.cos(a) * r, cz + Math.sin(a) * r, shallow + rng.next() ** 1.5 * (deep - shallow), 0.75 + rng.next() * 0.55, 1.5 + rng.next() * 2.5, 0.3 + rng.next() * 0.5);
    }
  };
  const east = REEF_SITES[0]!;
  const north = REEF_SITES[1]!;
  const sandKey = REEF_SITES[3]!;
  bloom(east.x + 30, east.z - 70, 18, 11, 1.5, 6);
  bloom(north.x + 10, north.z - 40, 14, 9, 1.5, 6);
  bloom(sandKey.x + 26, sandKey.z + 8, 10, 8, 1.5, 5);
  // Over the wreck, deeper: the ones a diver on its decks sees hanging overhead against the light.
  bloom(WRECK_REACH.x - 8, WRECK_REACH.z + 6, 12, 12, 6, 16);
  // Sea nettles: singles and pairs drifting in the open water, tentacles streaming.
  const nettles: [number, number, number][] = [
    [east.x + 55, east.z - 95, 4],
    [north.x - 30, north.z - 60, 5],
    [WRECK_REACH.x + 20, WRECK_REACH.z - 18, 9],
    [WRECK_REACH.x - 26, WRECK_REACH.z + 22, 12],
    [sandKey.x + 40, sandKey.z - 30, 4],
    [(north.x + east.x) / 2, -560, 5],
  ];
  for (const [x, z, depth] of nettles) {
    add(JellyKind.SeaNettle, x, z, depth, 0.85 + rng.next() * 0.4, 2 + rng.next() * 3, 0.4 + rng.next() * 0.4);
    if (rng.next() < 0.5) add(JellyKind.SeaNettle, x + 2 + rng.next() * 2, z + 1 + rng.next() * 2, depth + 1.5, 0.75 + rng.next() * 0.3, 2 + rng.next() * 3, 0.4);
  }
  return out;
}

export interface JellyPose {
  x: number;
  y: number;
  z: number;
  /** The bell's tilt: which way it leans (rad about Y) and how far (rad). */
  leanYaw: number;
  lean: number;
  scale: number;
  /** The pulse's phase, 0..1 through one beat (contraction in the first third, then a slow relaxation). */
  pulse: number;
  /** Which way and how fast it is drifting (m/s, world x and z), so its tentacles can trail. */
  vx: number;
  vz: number;
}

/** Seconds per beat. */
export const jellyBeat = (j: Jelly): number => (j.kind === JellyKind.Moon ? 1.7 : 2.6) * (0.85 + j.seed * 0.3);

/** Where the bell is at time t, without the beat's lift (a slow Lissajous wander round home). */
function drift(j: Jelly, t: number): [number, number] {
  const w = TAU / (70 + j.seed * 60);
  return [j.x + j.wander * Math.sin(t * w + j.seed * 17), j.z + j.wander * Math.sin(t * w * 0.71 + j.seed * 29)];
}

/** Where `j` is at `seconds` of world time. */
export function jellyPose(j: Jelly, seconds: number, out: JellyPose = { x: 0, y: 0, z: 0, leanYaw: 0, lean: 0, scale: 1, pulse: 0, vx: 0, vz: 0 }): JellyPose {
  const beat = jellyBeat(j);
  const b = seconds / beat + j.seed * 7;
  const pulse = b - Math.floor(b);
  const [x, z] = drift(j, seconds);
  const [x2, z2] = drift(j, seconds + 0.5);
  out.x = x;
  out.z = z;
  out.vx = (x2 - x) * 2;
  out.vz = (z2 - z) * 2;
  // Each beat lifts it a few centimetres (fast while the bell closes, easing off), and it sinks slowly between; on
  // top, a long slow rise and fall through the water.
  const kick = pulse < 0.35 ? 1 - Math.cos((pulse / 0.35) * Math.PI) : 2 - (pulse - 0.35) / 0.65 * 2;
  const lift = 0.04 * j.scale * (kick - 1);
  out.y = j.y + j.rise * Math.sin((seconds * TAU) / (90 + j.seed * 50) + j.seed * 11) + lift;
  out.leanYaw = Math.atan2(out.vx, out.vz) + 0.6 * Math.sin(seconds * 0.05 + j.seed * 5);
  out.lean = 0.12 + 0.08 * Math.sin(seconds * 0.17 + j.seed * 13);
  out.scale = j.scale;
  out.pulse = pulse;
  return out;
}
