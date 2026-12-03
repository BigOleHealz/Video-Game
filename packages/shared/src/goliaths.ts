import { createRng, type Rng } from './rng';
import { WRECKS } from './reefs';
import { TANK_TOP, WRECK_SECTIONS, hullHalfBeam, sectionToWorld, wreckTouches, type WreckSection } from './shipwreck';
import { deepSeabedY, seabedY, WATER_LEVEL } from './water';
import type { Land } from './world/block';

/**
 * Goliath groupers (Epinephelus itajara): Florida's wreck residents, two metres and more of mottled olive and brown
 * that hang almost still in the shade of the steel, drift between a few favourite stations, turn to look a diver over
 * and only bolt (with a boom) when crowded.
 *
 * Like the morays and octopuses nothing here is simulated or sent: the residents and their stations are a seeded, pure
 * function of the lands, and what a grouper does is cosmetic, worked out by each client.
 */

/** A place a grouper hangs: its middle at (x, y, z), facing `yaw` (0 faces -Z). Clear of the steel and off the sand. */
export interface GoliathStation {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export interface Goliath {
  site: 'wreck' | 'wooden-wreck';
  /** Nose to tail (m). */
  length: number;
  /** Its stations, every one reachable from the next in a straight line clear of the steel. The first is home. */
  stations: GoliathStation[];
  seed: number;
}

/** Sizes (m): goliaths on Florida's wrecks run 1.8 to 2.5 m. */
export const GOLIATH_LENGTH: readonly [number, number] = [1.85, 2.45];
/** The body's girth as a share of its length: half the depth (top to belly), and the clearance kept from the steel. */
export const GOLIATH_HALF_DEPTH = 0.19;
export const GOLIATH_CLEAR = 0.55;

/** Whether a grouper of length `len` fits at (x, y, z): off the steel, above the sand and under the surface. */
export function goliathFits(lands: readonly Land[], x: number, y: number, z: number, len: number, deep: boolean): boolean {
  const bed = deep ? deepSeabedY(x, z) : seabedY(lands, x, z);
  if (y - len * GOLIATH_HALF_DEPTH < bed + 0.35) return false;
  if (y > WATER_LEVEL - 2.5) return false;
  if (!deep && WRECKS.some((w) => onWoodenWreck(w, x, y - bed, z, len))) return false;
  return !wreckTouches(x, y, z, len * GOLIATH_CLEAR);
}

/**
 * Whether a grouper at (x, z), `above` m over the sand, would be in the old wooden wreck's timbers. The scan runs 10 m
 * either way along its keel (its local z, turned by `yaw`), from 2.1 m to port to 3.2 m to starboard, its ribs 2.4 m
 * high; the fish keeps half its length clear of that.
 */
function onWoodenWreck(w: { x: number; z: number; yaw: number }, x: number, above: number, z: number, len: number): boolean {
  const dx = x - w.x;
  const dz = z - w.z;
  const c = Math.cos(w.yaw);
  const s = Math.sin(w.yaw);
  const lx = dx * c - dz * s;
  const lz = dx * s + dz * c;
  const pad = len * 0.5;
  return Math.abs(lz) < 10.1 + pad && lx > -2.1 - pad && lx < 3.2 + pad && above < 2.4 + len * GOLIATH_HALF_DEPTH;
}

/** Whether the straight swim from a to b is clear for a grouper of length `len`. */
export function goliathPathClear(lands: readonly Land[], a: GoliathStation, b: GoliathStation, len: number, deep: boolean): boolean {
  const n = Math.max(2, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) / 0.5));
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    if (!goliathFits(lands, a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t, len * 0.9, deep)) return false;
  }
  return true;
}

/**
 * Up to `count` stations round (x, y, z): seeded tries within `spread` m, each one clear and reachable from the last.
 * Each faces roughly along the hull (`along`), give or take a little, as groupers lie in the lee of a wreck.
 */
function stations(lands: readonly Land[], rng: Rng, x: number, y: number, z: number, spread: number, rise: number, along: number, len: number, deep: boolean, count: number): GoliathStation[] {
  const out: GoliathStation[] = [];
  for (let tries = 0; tries < 160 && out.length < count; tries++) {
    const a = rng.next() * Math.PI * 2;
    const r = out.length === 0 ? rng.next() * spread * 0.4 : spread * (0.35 + 0.65 * rng.next());
    const s: GoliathStation = {
      x: x + Math.cos(a) * r,
      y: y + (rng.next() - 0.5) * 2 * rise,
      z: z + Math.sin(a) * r,
      yaw: wrapYaw(along + (rng.next() < 0.5 ? 0 : Math.PI) + (rng.next() - 0.5) * 0.8),
    };
    if (!goliathFits(lands, s.x, s.y, s.z, len, deep)) continue;
    const last = out[out.length - 1];
    if (last && (Math.hypot(s.x - last.x, s.z - last.z) < 3 || !goliathPathClear(lands, last, s, len, deep))) continue;
    // The loop closes back to home, so every station can be reached in turn.
    if (out.length === count - 1 && !goliathPathClear(lands, s, out[0]!, len, deep)) continue;
    out.push(s);
  }
  return out;
}

const wrapYaw = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** Every goliath grouper: three on the steel freighter (at the break, along the stern and by the bow), one on the old wooden wreck. */
export function goliaths(lands: readonly Land[]): Goliath[] {
  const rng = createRng(0x60a1);
  const out: Goliath[] = [];
  const size = () => GOLIATH_LENGTH[0] + (GOLIATH_LENGTH[1] - GOLIATH_LENGTH[0]) * rng.next();
  const [bow, stern] = WRECK_SECTIONS as [WreckSection, WreckSection];
  const add = (site: Goliath['site'], at: { x: number; y: number; z: number }, spread: number, rise: number, along: number, deep: boolean) => {
    const length = size();
    const s = stations(lands, rng, at.x, at.y, at.z, spread, rise, along, length, deep, 3);
    if (s.length >= 2) out.push({ site, length, stations: s, seed: rng.next() });
  };
  // The hull's line, as a heading (yaw 0 faces -Z; a section's +u runs along x turned by its yaw).
  const alongOf = (s: WreckSection) => s.yaw - Math.PI / 2;
  // In the gap where the hull broke, low over the tank top, in the shade of both halves.
  add('wreck', sectionToWorld(bow, -9.5, 2, TANK_TOP + 2.4), 4.5, 0.8, alongOf(bow), true);
  // Along the stern's port side, under the overhang of the deck edge.
  add('wreck', sectionToWorld(stern, -16, -(hullHalfBeam(-16) + 2.6), 3), 6, 0.9, alongOf(stern), true);
  // Off the bow's starboard side, where the forefoot rises off the sand.
  add('wreck', sectionToWorld(bow, 17, hullHalfBeam(17) + 2.8, 3.2), 6, 0.9, alongOf(bow), true);
  // The old wooden wreck: one smaller resident hanging off its timbers.
  const old = WRECKS[0]!;
  const off = { x: old.x + Math.cos(old.yaw) * 6.5, z: old.z - Math.sin(old.yaw) * 6.5 };
  // Its hull runs along its local z, turned by yaw: a heading along it (0 faces -Z) is yaw + PI.
  add('wooden-wreck', { x: off.x, y: seabedY(lands, off.x, off.z) + 1.5, z: off.z }, 6, 0.4, old.yaw + Math.PI, false);
  return out;
}
