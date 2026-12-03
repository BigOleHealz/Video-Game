import { createRng } from './rng';
import { seabedY, SHELF_BOUNDS, WATER_LEVEL } from './water';
import type { Land } from './world/block';

/**
 * The debris field off the east side, past East Patch reef: a twin-engine plane ditched on the plateau's edge (about
 * 10 m down, a real scan), and a spill of shipping containers from the lip down the reef wall to the deep floor (41
 * m), as if a ship lost a stack here in a storm. Containers are boxes: solid to swimmers (drop-off-rocks.ts' rock
 * grid, a flat-topped box each) and to sea life (debrisTouches). Seeded, so every client and the server agree.
 */

/** The field's middle and reach (m): the wall's lip runs through it north to south. */
export const DEBRIS_SITE = { x: SHELF_BOUNDS.east + 22, z: -205, radius: 70 } as const;

/**
 * Where the plane lies and which way its nose points (yaw, as Object3D.rotation.y: nose on -Z at 0). `bed`: the height
 * in the model that sits level with our sand (its belly a little below, let in).
 */
export const PLANE = { x: SHELF_BOUNDS.east - 26, z: -198, yaw: -1.32, bed: 1.6 } as const;

/** A 40 ft box: length, width, height (m). */
export const CONTAINER = { l: 12.19, w: 2.44, h: 2.59 } as const;

/** A container on the seabed (or on another): its middle at the base, turn, size, paint (index), and whether its doors hang open. */
export interface DebrisBox {
  x: number;
  y: number;
  z: number;
  yaw: number;
  l: number;
  w: number;
  h: number;
  paint: number;
  open: boolean;
}

/** Paint colours a container can be (linear RGB): shipping-line blue, red, green, grey, orange, brown. */
export const CONTAINER_PAINTS: readonly [number, number, number][] = [
  [0.08, 0.24, 0.55],
  [0.62, 0.08, 0.05],
  [0.08, 0.36, 0.16],
  [0.45, 0.46, 0.44],
  [0.8, 0.3, 0.04],
  [0.38, 0.18, 0.08],
];

/** Corners of a box's footprint (x, z pairs). */
function corners(x: number, z: number, yaw: number, hl: number, hw: number): [number, number][] {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  // Local +z (length) turns toward -x as yaw grows (Object3D.rotation.y).
  const along = (u: number, v: number): [number, number] => [x + u * c + v * s, z - u * s + v * c];
  return [along(-hw, -hl), along(hw, -hl), along(-hw, hl), along(hw, hl), along(0, 0)];
}

/** Whether two boxes' footprints overlap (by their bounding circles, a little apart). */
const near = (a: { x: number; z: number; l: number }, b: { x: number; z: number; l: number }, gap: number): boolean => Math.hypot(a.x - b.x, a.z - b.z) < (a.l + b.l) / 2 + gap;

/** A box's place before it's settled on the seabed: `on` is the index of the box it lies on, if any. */
export type DebrisPlace = Omit<DebrisBox, 'y'> & { on: number | null; lift: number };

/** Where every container and loose door lies (not yet how high): the same whatever the lands. A pure lookup table. */
export const DEBRIS_LAYOUT: readonly DebrisPlace[] = (() => {
  const rng = createRng(0xdeb5);
  const out: DebrisPlace[] = [];
  const east = SHELF_BOUNDS.east;
  const { l, w, h } = CONTAINER;
  const put = (x: number, z: number, yaw: number, open = false, on: number | null = null): number => {
    out.push({ x, z, yaw, l, w, h, paint: Math.floor(rng.next() * CONTAINER_PAINTS.length), open, on, lift: -0.15 });
    return out.length - 1;
  };
  // On the plateau by the lip: a pair still stacked, and one lying apart with its doors hanging open.
  const base = put(east - 9, DEBRIS_SITE.z - 14, 0.35);
  put(out[base]!.x + 0.4, out[base]!.z + 0.3, 0.42, false, base);
  put(east - 7, DEBRIS_SITE.z + 4, 1.25, true);
  // Down at the foot of the wall and out across the deep floor, spreading as they went: a trail heading east.
  const placed: number[] = [];
  for (let tries = 0; placed.length < 11 && tries < 400; tries++) {
    const out01 = rng.next();
    const x = east + 68 + out01 * 46;
    const z = DEBRIS_SITE.z + (rng.next() - 0.5) * (24 + out01 * 50);
    const yaw = rng.next() * Math.PI;
    const roll = rng.next();
    const probe = { x, z, l };
    if (placed.some((i) => near(out[i]!, probe, -3))) continue;
    placed.push(put(x, z, yaw, roll < 0.18));
  }
  // One of them landed on another.
  const under = placed[2];
  if (under !== undefined) put(out[under]!.x - 0.6, out[under]!.z + 0.5, out[under]!.yaw + 0.5, false, under);
  // Doors torn off, lying flat on the sand.
  for (let i = 0; i < 4; i++) {
    const x = east + 70 + rng.next() * 40;
    const z = DEBRIS_SITE.z + (rng.next() - 0.5) * 50;
    out.push({ x, z, yaw: rng.next() * Math.PI * 2, l: 2.5, w: 1.18, h: 0.06, paint: Math.floor(rng.next() * CONTAINER_PAINTS.length), open: false, on: null, lift: -0.05 });
  }
  return out;
})();

/** Whether (x, z) is within `pad` m of a container's (or door's) footprint. */
export function inDebrisFootprint(x: number, z: number, pad: number): boolean {
  if (!nearDebris(x, z, pad + 8)) return false;
  for (const b of DEBRIS_LAYOUT) {
    const dx = x - b.x;
    const dz = z - b.z;
    const c = Math.cos(b.yaw);
    const s = Math.sin(b.yaw);
    if (Math.abs(dx * c - dz * s) < b.w / 2 + pad && Math.abs(dx * s + dz * c) < b.l / 2 + pad) return true;
  }
  return false;
}

const cache = new WeakMap<readonly Land[], readonly DebrisBox[]>();

/** The containers (and the loose doors lying about) settled on these lands' seabed. Built once per lands array. */
export function debrisBoxes(lands: readonly Land[]): readonly DebrisBox[] {
  const cached = cache.get(lands);
  if (cached) return cached;
  const out: DebrisBox[] = [];
  for (const p of DEBRIS_LAYOUT) {
    let y: number;
    if (p.on !== null) {
      const under = out[p.on]!;
      y = under.y + under.h;
    } else {
      // On the highest seabed under its footprint, let a little into the sand.
      y = -Infinity;
      for (const [cx, cz] of corners(p.x, p.z, p.yaw, p.l / 2, p.w / 2)) y = Math.max(y, seabedY(lands, cx, cz));
      y += p.lift;
    }
    out.push({ x: p.x, y, z: p.z, yaw: p.yaw, l: p.l, w: p.w, h: p.h, paint: p.paint, open: p.open });
  }
  cache.set(lands, out);
  return out;
}

/**
 * The plane as flat-topped boxes for swimmers (its own frame: nose on -Z; tops in metres above our sand): the
 * fuselage, each wing, each engine nacelle and the tailplane. Measured off the model.
 */
export const PLANE_PARTS: readonly { x: number; z: number; hx: number; hz: number; top: number }[] = [
  { x: 0, z: 0, hx: 0.8, hz: 5.2, top: 1.45 },
  { x: 5.3, z: -1.95, hx: 2.6, hz: 1.05, top: 0.65 },
  { x: -5.3, z: -1.95, hx: 2.6, hz: 1.05, top: 0.65 },
  { x: 2.75, z: -1.9, hx: 0.7, hz: 1.7, top: 1.45 },
  { x: -2.75, z: -1.9, hx: 0.7, hz: 1.7, top: 1.45 },
  { x: 0, z: 4.6, hx: 2.8, hz: 0.6, top: 1.55 },
];

/** A solid box in the world: middle, turn, half footprint, base and top. */
export interface SolidBox {
  x: number;
  z: number;
  yaw: number;
  hx: number;
  hz: number;
  bottom: number;
  top: number;
}

/** Every solid thing in the field as world boxes: the containers and the plane's parts. */
export function debrisSolids(lands: readonly Land[]): SolidBox[] {
  const out: SolidBox[] = debrisBoxes(lands).filter((b) => b.h > 1).map((b) => ({ x: b.x, z: b.z, yaw: b.yaw, hx: b.w / 2, hz: b.l / 2, bottom: b.y, top: b.y + b.h }));
  const floor = seabedY(lands, PLANE.x, PLANE.z);
  const c = Math.cos(PLANE.yaw);
  const s = Math.sin(PLANE.yaw);
  for (const p of PLANE_PARTS) {
    out.push({ x: PLANE.x + p.x * c + p.z * s, z: PLANE.z - p.x * s + p.z * c, yaw: PLANE.yaw, hx: p.hx, hz: p.hz, bottom: floor - 1, top: floor + p.top });
  }
  return out;
}

/** Whether (x, z) is anywhere in the field (quick rejection). */
export function nearDebris(x: number, z: number, pad = 0): boolean {
  return Math.hypot(x - DEBRIS_SITE.x, z - DEBRIS_SITE.z) < DEBRIS_SITE.radius + pad;
}

/** Whether a ball of radius `r` at (x, y, z) touches a container or the plane (sea life keeps clear). */
export function debrisTouches(lands: readonly Land[], x: number, y: number, z: number, r: number): boolean {
  if (!nearDebris(x, z, r + 8) || y > WATER_LEVEL - 6) return false;
  for (const b of debrisSolidsFor(lands)) {
    if (y < b.bottom - r || y > b.top + r) continue;
    const dx = x - b.x;
    const dz = z - b.z;
    const c = Math.cos(b.yaw);
    const s = Math.sin(b.yaw);
    const u = dx * c - dz * s;
    const v = dx * s + dz * c;
    if (Math.abs(u) < b.hx + r && Math.abs(v) < b.hz + r) return true;
  }
  return false;
}

const solids = new WeakMap<readonly Land[], SolidBox[]>();
function debrisSolidsFor(lands: readonly Land[]): SolidBox[] {
  let s = solids.get(lands);
  if (!s) solids.set(lands, (s = debrisSolids(lands)));
  return s;
}
