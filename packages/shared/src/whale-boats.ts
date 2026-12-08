// Surfaced whales are solid to boats: a hull that runs into a humpback or the sperm whale lying at the surface is pushed
// clear and loses half its way. Whales are pure functions of room seconds (whales.ts), so this costs nothing unless a
// boat is inside one of the two circuits, and server and client agree on where every whale is.
import { boatSpec, isDestroyer, isSub } from './boat';
import type { VehicleState } from './vehicle';
import { WATER_LEVEL } from './water';
import { HUMPBACK_COUNT, HUMPBACK_ROUTE, SPERM_ROUTE, humpbackPose, newWhalePose, spermWhalePose, type WhalePose } from './whales';

/** How far past a circuit's ellipse a whale's body can reach (half its length plus the swing of its path). */
const ROUTE_MARGIN = 20;
/** A whale deeper than this (its centre below the surface) passes under hulls. */
export const WHALE_HULL_DEPTH = 3.5;
/** The body as an ellipse: half-length and half-beam as fractions of the whale's length. */
const BODY_ALONG = 0.45;
const BODY_ACROSS = 0.11;
/** The way a boat keeps after striking a whale. */
const STRIKE_KEEP = 0.5;

type Route = { x: number; z: number; rx: number; rz: number };
const inRoute = (r: Route, x: number, z: number): boolean => Math.abs(x - r.x) < r.rx + ROUTE_MARGIN && Math.abs(z - r.z) < r.rz + ROUTE_MARGIN;

/** Pushes one boat out of any surfaced whale it overlaps. Returns true when it struck one. */
export function shoveBoatFromWhales(v: VehicleState, seconds: number, scratch: WhalePose = newWhalePose()): boolean {
  // The destroyer is too big to notice a whale and the sub dives under them.
  if (isDestroyer(v) || isSub(v)) return false;
  let hit = false;
  if (inRoute(HUMPBACK_ROUTE, v.x, v.z)) {
    for (let i = 0; i < HUMPBACK_COUNT; i++) hit = shoveFrom(v, humpbackPose(i, seconds, scratch)) || hit;
  }
  if (inRoute(SPERM_ROUTE, v.x, v.z)) hit = shoveFrom(v, spermWhalePose(seconds, scratch)) || hit;
  if (hit) {
    v.speed *= STRIKE_KEEP;
    v.lateral *= STRIKE_KEEP;
  }
  return hit;
}

function shoveFrom(v: VehicleState, w: WhalePose): boolean {
  if (!w.present || w.y < WATER_LEVEL - WHALE_HULL_DEPTH) return false;
  const spec = boatSpec(v);
  const r = (spec.halfWidth + spec.halfLength) / 2;
  const along = BODY_ALONG * w.length + r;
  const across = BODY_ACROSS * w.length + r;
  const dx = v.x - w.x;
  const dz = v.z - w.z;
  if (dx * dx + dz * dz > along * along) return false;
  // Whale frame: the nose points along (-sin yaw, -cos yaw).
  const fx = -Math.sin(w.yaw);
  const fz = -Math.cos(w.yaw);
  let a = dx * fx + dz * fz;
  let b = dx * -fz + dz * fx;
  const q = (a / along) ** 2 + (b / across) ** 2;
  if (q >= 1) return false;
  if (q < 1e-6) {
    a = 0;
    b = across;
  } else {
    const s = 1 / Math.sqrt(q);
    a *= s;
    b *= s;
  }
  v.x = w.x + a * fx - b * fz;
  v.z = w.z + a * fz + b * fx;
  return true;
}
