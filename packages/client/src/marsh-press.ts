import * as THREE from 'three/webgpu';
import { float, Fn, If, mix, smoothstep, uniform, uniformArray, vec3 } from 'three/tsl';
import { AIRBOAT, gladeZoneAt, GladeZone, VehicleModel } from '@game/shared';

/**
 * Where an airboat lies on the sawgrass and where she has just been (#1074): the blades under her hull lie flat and
 * those she has run over stay laid back along her track for a few seconds before they stand up again.
 *
 * Kept on the GPU as a handful of uniforms, the same set for the grass's blades (glades-flora.ts, bent in the vertex
 * shader) and the matted litter under them (glades-view.ts, cut per pixel so the water and the hull show): for each of
 * PRESS_BOATS airboats a short polyline of PRESS_PER points, her bow, her stern and then where her stern was, each
 * (x, z, radius, strength). Nothing is rebuilt per frame: update() rewrites those few vectors.
 */
export const PRESS_BOATS = 2;
/** Points per boat: bow, stern and PRESS_PER - 2 points of her track. */
export const PRESS_PER = 7;
/** How long the laid blades take to stand up again (s). */
export const PRESS_LIFE = 3.5;
/** A track point is laid down this often (s) once she has moved PRESS_STEP (m) since the last one. */
const PRESS_EVERY = 0.3;
const PRESS_STEP = 1;
/** Laid flat under the hull, out to its sides (m), and the track's half-width behind her. */
const HULL_RADIUS = AIRBOAT.halfWidth;
const TRACK_RADIUS = AIRBOAT.halfWidth * 0.85;
/** How flat her fresh track lies, as a share of under her hull. */
const TRACK_PRESS = 0.85;
/** How far past those the blades are still bent over, less and less (m). */
export const PRESS_EDGE = 0.8;
/** Only airboats this close to the camera press the grass on screen (m). */
const PRESS_RANGE = 180;
/** A boat that jumps further than this between frames (respawned, or a snapshot gap) starts a fresh track. */
const JUMP = 25;

interface Track {
  /** Stern positions and when they were laid down, newest first. */
  readonly points: { x: number; z: number; t: number }[];
  lastX: number;
  lastZ: number;
  seen: number;
}

/** What it needs of a boat's pose. */
export interface PressBoat {
  readonly id: number;
  readonly model?: number;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly wrecked?: boolean;
}

export class MarshPress {
  /** PRESS_BOATS × PRESS_PER points: (x, z, radius, strength). */
  readonly points: THREE.Vector4[] = Array.from({ length: PRESS_BOATS * PRESS_PER }, () => new THREE.Vector4());
  /** Per boat: (x, z, reach) round all its points, reach < 0 for an empty slot. */
  readonly bounds: THREE.Vector4[] = Array.from({ length: PRESS_BOATS }, () => new THREE.Vector4(0, 0, -1, 0));
  readonly pointsNode = uniformArray(this.points, 'vec4');
  readonly boundsNode = uniformArray(this.bounds, 'vec4');
  /** 1 while any airboat presses the grass: everything else skips the work in one branch. */
  readonly on = uniform(0);
  private readonly tracks = new Map<number, Track>();
  private clock = 0;

  /** Once a frame with every boat's drawn pose. */
  update(boats: readonly PressBoat[], dt: number, eye: { x: number; z: number }): void {
    this.clock += dt;
    const now = this.clock;
    const near: { b: PressBoat; d: number }[] = [];
    for (const b of boats) {
      if (b.model !== VehicleModel.Airboat || b.wrecked) continue;
      const d = Math.hypot(b.x - eye.x, b.z - eye.z);
      if (d < PRESS_RANGE) near.push({ b, d });
    }
    near.sort((a, c) => a.d - c.d);
    let slot = 0;
    for (const { b } of near) {
      if (slot >= PRESS_BOATS) break;
      this.fill(slot++, b, this.track(b, now), now);
    }
    for (let s = slot; s < PRESS_BOATS; s++) this.clear(s);
    this.on.value = slot > 0 ? 1 : 0;
    // Forget boats gone a while (left the range, sunk, despawned).
    for (const [id, t] of this.tracks) if (now - t.seen > PRESS_LIFE) this.tracks.delete(id);
  }

  private track(b: PressBoat, now: number): Track {
    const [fx, fz] = [-Math.sin(b.yaw), -Math.cos(b.yaw)];
    const reach = AIRBOAT.halfLength - HULL_RADIUS;
    const sx = b.x - fx * reach;
    const sz = b.z - fz * reach;
    let t = this.tracks.get(b.id);
    if (!t || Math.hypot(sx - t.lastX, sz - t.lastZ) > JUMP) {
      t = { points: [], lastX: sx, lastZ: sz, seen: now };
      this.tracks.set(b.id, t);
    }
    t.seen = now;
    t.lastX = sx;
    t.lastZ = sz;
    const last = t.points[0];
    // Only where she floats over the prairie: on open water there's nothing to lay down.
    const grass = gladeZoneAt(sx, sz) === GladeZone.Sawgrass;
    if (grass && (!last || (now - last.t >= PRESS_EVERY && Math.hypot(sx - last.x, sz - last.z) >= PRESS_STEP))) {
      t.points.unshift({ x: sx, z: sz, t: now });
      if (t.points.length > PRESS_PER - 2) t.points.length = PRESS_PER - 2;
    }
    return t;
  }

  private fill(slot: number, b: PressBoat, t: Track, now: number): void {
    const [fx, fz] = [-Math.sin(b.yaw), -Math.cos(b.yaw)];
    const reach = AIRBOAT.halfLength - HULL_RADIUS;
    const base = slot * PRESS_PER;
    this.points[base]!.set(b.x + fx * reach, b.z + fz * reach, HULL_RADIUS, 1);
    this.points[base + 1]!.set(b.x - fx * reach, b.z - fz * reach, HULL_RADIUS, 1);
    let far = reach + HULL_RADIUS + PRESS_EDGE;
    const full = t.points.length === PRESS_PER - 2;
    for (let i = 0; i < PRESS_PER - 2; i++) {
      const p = t.points[i];
      const v = this.points[base + 2 + i]!;
      if (!p) {
        // Past her track's end: a zero-length, zero-strength stub at its last point.
        v.copy(this.points[base + 1 + i]!).setW(0);
        continue;
      }
      // Never quite as flat as under the hull (the litter shows through in broken leads, not one strip of open water), and
      // standing up again as they age; the oldest of a full track always at nothing, so the track fades out at its tail.
      const strength = full && i === PRESS_PER - 3 ? 0 : TRACK_PRESS * Math.max(0, 1 - (now - p.t) / PRESS_LIFE);
      v.set(p.x, p.z, TRACK_RADIUS, strength);
      far = Math.max(far, Math.hypot(p.x - b.x, p.z - b.z) + TRACK_RADIUS + PRESS_EDGE);
    }
    this.bounds[slot]!.set(b.x, b.z, far, 0);
  }

  private clear(slot: number): void {
    for (let i = 0; i < PRESS_PER; i++) this.points[slot * PRESS_PER + i]!.set(0, 0, 0, 0);
    this.bounds[slot]!.set(0, 0, -1, 0);
  }

  /** Strength (0..1) and the way the blades lie (unit xz, away from her track and back along it) at world (x, z). */
  pressAt(p: THREE.Node<'vec2'>): THREE.Node<'vec3'> {
    return pressFn(this)(p);
  }

  dispose(): void {
    this.tracks.clear();
    for (let s = 0; s < PRESS_BOATS; s++) this.clear(s);
    this.on.value = 0;
  }
}

const fns = new WeakMap<MarshPress, (p: THREE.Node<'vec2'>) => THREE.Node<'vec3'>>();

function pressFn(press: MarshPress): (p: THREE.Node<'vec2'>) => THREE.Node<'vec3'> {
  let fn = fns.get(press);
  if (fn) return fn;
  const el = (i: number) => press.pointsNode.element(i) as unknown as THREE.Node<'vec4'>;
  const made = Fn(([p]: [THREE.Node<'vec2'>]) => {
    const out = vec3(0, 0, 0).toVar();
    If(press.on.greaterThan(0.5), () => {
      for (let b = 0; b < PRESS_BOATS; b++) {
        const box = press.boundsNode.element(b) as unknown as THREE.Node<'vec4'>;
        If(p.sub(box.xy).length().lessThan(box.z), () => {
          for (let i = 0; i < PRESS_PER - 1; i++) {
            const a = el(b * PRESS_PER + i);
            const c = el(b * PRESS_PER + i + 1);
            const ab = c.xy.sub(a.xy);
            const len2 = ab.dot(ab).max(1e-4);
            const t = p.sub(a.xy).dot(ab).div(len2).clamp(0, 1);
            const off = p.sub(a.xy.add(ab.mul(t)));
            const d = off.length();
            const r = mix(a.z, c.z, t);
            const k = float(1).sub(smoothstep(r, r.add(PRESS_EDGE), d)).mul(mix(a.w, c.w, t));
            If(k.greaterThan(out.x), () => {
              // Pushed out from under her and swept back along where she went.
              const lay = off.div(d.max(0.05)).add(ab.div(len2.sqrt()).mul(0.8)).normalize();
              out.assign(vec3(k, lay.x, lay.y));
            });
          }
        });
      }
    });
    return out;
  }) as unknown as (p: THREE.Node<'vec2'>) => THREE.Node<'vec3'>;
  fn = made;
  fns.set(press, fn);
  return fn;
}
