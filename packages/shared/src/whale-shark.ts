import { seabedY, WATER_LEVEL } from './water';
import type { Land } from './world/block';

/**
 * A whale shark: the one animal of its kind in the sea, cruising a long, slow circuit through the deep blue past the
 * drop-off, over the big wreck and back. At its speed a lap takes about a quarter of an hour, so meeting it is luck.
 * It's a filter feeder and harmless: nothing hunts with it, it ignores divers, and it may not be speared.
 *
 * Like the rays, it's a pure function of the clock (`whaleSharkPose`): nothing is simulated or sent.
 */

/** Real size (m): a big adult, 12 m nose to tail (adults are commonly 8 to 12 m, the biggest fish in the sea). */
export const WHALE_SHARK = { name: 'Whale shark', length: 12, spearable: false } as const;

/** Its circuit: an ellipse through the deep water north of the plateau, and its cruising depth range. */
export const WHALE_SHARK_ROUTE = { x: -20, z: -705, rx: 230, rz: 72, depth: 10, swell: 3.5 } as const;

/** Cruising speed (m/s) and seconds per tail beat. */
const SPEED = 1.3;
const BEAT = 5.6;
const TAU = Math.PI * 2;

export interface WhaleSharkPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
  /** Tail stroke phase (rad). */
  phase: number;
  /** How far its mouth is open (0 shut .. 1 wide open, filter feeding). */
  gape: number;
}

/**
 * Feeding: every FEED_EVERY seconds it filter-feeds for FEED_FOR, easing in and out over FEED_EASE. The mouth gapes
 * wide (breathing open and a little shut as it gulps), the head lifts a few degrees and swings slowly side to side.
 */
export const WHALE_SHARK_FEED = { every: 150, for: 40, ease: 6 } as const;

const smooth = (e0: number, e1: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/** How much it's feeding at `seconds` (0 cruising .. 1 feeding). */
export function whaleSharkFeeding(seconds: number): number {
  const f = WHALE_SHARK_FEED;
  const u = ((seconds % f.every) + f.every) % f.every;
  return smooth(0, f.ease, u) * (1 - smooth(f.for - f.ease, f.for, u));
}

/** Lowest the route comes over the floor (for tests): sampled round it. */
export function whaleSharkClearance(lands: readonly Land[]): number {
  let least = Infinity;
  for (let t = 0; t < 1200; t += 2) {
    const p = whaleSharkPose(t);
    least = Math.min(least, p.y - seabedY(lands, p.x, p.z));
  }
  return least;
}

/** Where the whale shark is at `seconds` of world time. */
export function whaleSharkPose(seconds: number, out: WhaleSharkPose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, phase: 0, gape: 0 }): WhaleSharkPose {
  const r = WHALE_SHARK_ROUTE;
  const mean = Math.sqrt((r.rx * r.rx + r.rz * r.rz) / 2);
  const t = (seconds * SPEED) / mean + 1.3;
  const c = Math.cos(t);
  const s = Math.sin(t);
  out.x = r.x + r.rx * c;
  out.z = r.z + r.rz * s;
  // A long, slow rise and fall through the water column, never near enough the surface to break it.
  const swell = Math.sin(seconds * 0.013 + 0.7);
  out.y = WATER_LEVEL - r.depth + r.swell * swell;
  out.pitch = 0.04 * Math.cos(seconds * 0.013 + 0.7);
  const tx = -r.rx * s;
  const tz = r.rz * c;
  out.yaw = Math.atan2(-tx, -tz);
  // Banked a hair into the long turn, and a slow body roll with each beat.
  out.phase = (seconds * TAU) / BEAT;
  out.roll = -0.05 + 0.015 * Math.sin(out.phase);
  // Feeding: mouth open (gulping), head up a little and swinging with the stroke.
  const feed = whaleSharkFeeding(seconds);
  out.gape = feed * (0.85 + 0.15 * Math.sin(seconds * 0.9));
  out.pitch += feed * 0.07;
  out.yaw += feed * 0.05 * Math.sin(out.phase + 0.6);
  return out;
}

