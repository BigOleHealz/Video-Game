import * as THREE from 'three/webgpu';
import type { MiamiCrossing } from '@game/shared/miami-crossings-code';

/**
 * The geometry the crossings' view is built from (crossings-view.ts, crossings-dress.ts): stations along a viaduct,
 * strips swept along them, prisms and columns placed on the road's frame, and vertex tints. Every part is non-indexed
 * with world-metre UVs; normals are worked out once each square's parts are merged.
 */

export type Part = THREE.BufferGeometry;

export interface Station {
  x: number;
  z: number;
  h: number;
  s: number;
  /** Unit right of travel, averaged with the neighbours so sections meet without a crack. */
  rx: number;
  rz: number;
}

/** The viaduct's points thinned to those a chord can't stand in for within `tol` m (plan and height). */
export function stationsOf(m: MiamiCrossing, tol: number): Station[] {
  const p = m.viaduct.points;
  const s = m.viaduct.s;
  const keep = [0];
  // Section boundaries are stations of their own (the structure changes there).
  const must = new Set<number>();
  for (const r of m.sections) for (const at of [r.s0, r.s1]) must.add(s.findIndex((q) => q >= at - 1e-6));
  let a = 0;
  for (let b = 2; b < p.length; b++) {
    let fits = !must.has(b - 1);
    for (let k = a + 1; k < b && fits; k++) {
      const t = (s[k]! - s[a]!) / (s[b]! - s[a]! || 1);
      const [x, z, h] = [p[a]!.x + (p[b]!.x - p[a]!.x) * t, p[a]!.z + (p[b]!.z - p[a]!.z) * t, p[a]!.h + (p[b]!.h - p[a]!.h) * t];
      if (Math.hypot(x - p[k]!.x, z - p[k]!.z) > tol || Math.abs(h - p[k]!.h) > tol) fits = false;
    }
    if (!fits) {
      keep.push(b - 1);
      a = b - 1;
    }
  }
  keep.push(p.length - 1);
  return keep.map((i, k) => {
    const prev = p[keep[Math.max(0, k - 1)]!]!;
    const next = p[keep[Math.min(keep.length - 1, k + 1)]!]!;
    const [dx, dz] = [next.x - prev.x, next.z - prev.z];
    const l = Math.hypot(dx, dz) || 1;
    // Right of travel (x east, z south): (-dz, dx).
    return { x: p[i]!.x, z: p[i]!.z, h: p[i]!.h, s: s[i]!, rx: -dz / l, rz: dx / l };
  });
}

/** The station at distance s along (interpolated between the two either side, clamped to the ends). */
export function stationAt(st: readonly Station[], s: number): Station {
  if (s <= st[0]!.s) return st[0]!;
  const last = st[st.length - 1]!;
  if (s >= last.s) return last;
  let lo = 0;
  let hi = st.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (st[mid]!.s <= s) lo = mid;
    else hi = mid;
  }
  const [a, b] = [st[lo]!, st[hi]!];
  const t = (s - a.s) / (b.s - a.s || 1);
  const [rx, rz] = [a.rx + (b.rx - a.rx) * t, a.rz + (b.rz - a.rz) * t];
  const l = Math.hypot(rx, rz) || 1;
  return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, h: a.h + (b.h - a.h) * t, s, rx: rx / l, rz: rz / l };
}

/** The stations from s0 to s1: both ends interpolated, every station between kept (so a strip follows the curve). */
export function slice(st: readonly Station[], s0: number, s1: number): Station[] {
  const out = [stationAt(st, s0)];
  for (const q of st) if (q.s > s0 + 0.05 && q.s < s1 - 0.05) out.push(q);
  out.push(stationAt(st, s1));
  return out;
}

/** The travel heading (yaw of +x, as CrossingBox.yaw) at a station. */
export const yawOf = (q: Station): number => Math.atan2(-q.rx, q.rz);

/** A quad strip along the stations between two section points (u right of the centreline, y over the road). */
export function sweep(st: readonly Station[], a: readonly [number, number], b: readonly [number, number], yOf?: (q: Station, u: number, y: number) => number): Part {
  return sweepBy(st, (q) => [a[0], yOf ? yOf(q, a[0], a[1]) : q.h + a[1]], (q) => [b[0], yOf ? yOf(q, b[0], b[1]) : q.h + b[1]]);
}

/** A quad strip along the stations between two points given per station as (u right of the centreline, absolute y). */
export function sweepBy(st: readonly Station[], a: (q: Station) => [number, number], b: (q: Station) => [number, number]): Part {
  const pos: number[] = [];
  const uv: number[] = [];
  for (const q of st) {
    const [[ua, ya], [ub, yb]] = [a(q), b(q)];
    pos.push(q.x + q.rx * ua, ya, q.z + q.rz * ua, q.x + q.rx * ub, yb, q.z + q.rz * ub);
    uv.push(q.s, 0, q.s, Math.hypot(ub - ua, yb - ya));
  }
  const index: number[] = [];
  for (let i = 0; i + 1 < st.length; i++) {
    const k = i * 2;
    index.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  return g.toNonIndexed();
}

/** Sweeps a section's every edge (its points in order: counter-clockwise in (u right, y up) faces outward). */
export function sweepSection(st: readonly Station[], section: readonly (readonly [number, number])[], yOf?: (q: Station, u: number, y: number) => number): Part[] {
  const out: Part[] = [];
  for (let k = 0; k + 1 < section.length; k++) out.push(sweep(st, section[k]!, section[k + 1]!, yOf));
  return out;
}

/**
 * A section's end face at a station: the polygon (u right, y over the road) closed and filled, facing along travel
 * (`facing` +1) or back (-1). Closes a swept solid where it stops.
 */
export function capAt(q: Station, section: readonly (readonly [number, number])[], facing: 1 | -1, absolute = false): Part {
  const contour = section.map(([u, y]) => new THREE.Vector2(u, y));
  const tris = THREE.ShapeUtils.triangulateShape(contour, []);
  const pos: number[] = [];
  const uv: number[] = [];
  // Right of travel is (-dz, dx), so travel itself is (rz, -rx).
  const [fx, fz] = [q.rz, -q.rx];
  for (const t of tris) {
    const pts = t.map((i) => section[i]!);
    // Winding: the face normal of (a, b, c) in world must point along facing * forward.
    const w = pts.map(([u, y]) => new THREE.Vector3(q.x + q.rx * u, absolute ? y : q.h + y, q.z + q.rz * u));
    const n = new THREE.Vector3().subVectors(w[1]!, w[0]!).cross(new THREE.Vector3().subVectors(w[2]!, w[0]!));
    const order = n.x * fx + n.z * fz >= 0 === facing > 0 ? [0, 1, 2] : [0, 2, 1];
    for (const k of order) {
      pos.push(w[k]!.x, w[k]!.y, w[k]!.z);
      uv.push(pts[k]![0], pts[k]![1]);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return g;
}

/** UVs in metres on each face's two largest axes, from its winding (non-indexed geometry). */
function planarUv(g: Part): Part {
  const p = g.getAttribute('position');
  const uv = new Float32Array(p.count * 2);
  const [a, b, c, n] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i);
    b.fromBufferAttribute(p, i + 1);
    c.fromBufferAttribute(p, i + 2);
    n.subVectors(b, a).cross(c.sub(a));
    const [ax, ay, az] = [Math.abs(n.x), Math.abs(n.y), Math.abs(n.z)];
    for (let k = i; k < i + 3; k++) {
      const [x, y, z] = [p.getX(k), p.getY(k), p.getZ(k)];
      if (ay >= ax && ay >= az) uv.set([x, z], k * 2);
      else if (ax >= az) uv.set([z, y], k * 2);
      else uv.set([x, y], k * 2);
    }
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

/**
 * A prism along local x from x0 to x1, its profile (any simple polygon, either turn) given in (z across, y up), closed
 * at both ends if `caps`. Every face winds outward. Local: place() it on the road.
 */
export function prism(profile: readonly (readonly [number, number])[], x0: number, x1: number, caps = true): Part {
  const pos: number[] = [];
  const n = profile.length;
  // The profile's turn (counter-clockwise in (z, y) or not) gives each edge's outward side exactly.
  let area = 0;
  for (let k = 0; k < n; k++) {
    const [za, ya] = profile[k]!;
    const [zb, yb] = profile[(k + 1) % n]!;
    area += za * yb - zb * ya;
  }
  const sgn = area >= 0 ? 1 : -1;
  const tri = (a: number[], b: number[], c: number[], out: [number, number, number]) => {
    const e1 = [b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!];
    const e2 = [c[0]! - a[0]!, c[1]! - a[1]!, c[2]! - a[2]!];
    const nn = [e1[1]! * e2[2]! - e1[2]! * e2[1]!, e1[2]! * e2[0]! - e1[0]! * e2[2]!, e1[0]! * e2[1]! - e1[1]! * e2[0]!];
    if (nn[0]! * out[0] + nn[1]! * out[1] + nn[2]! * out[2] >= 0) pos.push(...a, ...b, ...c);
    else pos.push(...a, ...c, ...b);
  };
  for (let k = 0; k < n; k++) {
    const [za, ya] = profile[k]!;
    const [zb, yb] = profile[(k + 1) % n]!;
    // Outward of the edge (dz, dy): (dy, -dz) when counter-clockwise, as (x, y, z).
    const out: [number, number, number] = [0, -(zb - za) * sgn, (yb - ya) * sgn];
    tri([x0, ya, za], [x1, ya, za], [x1, yb, zb], out);
    tri([x0, ya, za], [x1, yb, zb], [x0, yb, zb], out);
  }
  if (caps) {
    const t = THREE.ShapeUtils.triangulateShape(profile.map(([z, y]) => new THREE.Vector2(z, y)), []);
    for (const [i, j, k] of t) {
      for (const [x, s] of [[x0, -1], [x1, 1]] as const) {
        const p = [profile[i!]!, profile[j!]!, profile[k!]!].map(([z, y]) => [x, y, z]);
        tri(p[0]!, p[1]!, p[2]!, [s, 0, 0]);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return planarUv(g);
}

/**
 * An upright prism from y0 to y1, its plan (a along the road, c across) closed at the top only if `top`. Built along x
 * and stood up; local: place() it on the road.
 */
export function column(plan: readonly (readonly [number, number])[], y0: number, y1: number, top = false): Part {
  // prism's (z, y) profile: z across, y along (it becomes -x once stood up: mirror so along stays +x).
  const g = prism(plan.map(([a, c]) => [c, -a] as const), y0, y1, top);
  if (!top) return planarUv(g.rotateZ(Math.PI / 2));
  // Drop the foot's cap (it was made with the top's): keep triangles whose normal isn't straight down.
  g.rotateZ(Math.PI / 2);
  const p = g.getAttribute('position');
  const keep: number[] = [];
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i);
    b.fromBufferAttribute(p, i + 1);
    c.fromBufferAttribute(p, i + 2);
    const n = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
    if (n.y > -0.99) for (const v of [a, b, c]) keep.push(v.x, v.y, v.z);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(keep, 3));
  g.dispose();
  return planarUv(out);
}

/** A regular polygon's plan (radius r, n sides), for round piles. */
export function roundPlan(r: number, n: number): [number, number][] {
  return Array.from({ length: n }, (_, k) => [Math.cos(((k + 0.5) * 2 * Math.PI) / n) * r, Math.sin(((k + 0.5) * 2 * Math.PI) / n) * r]);
}

/** A rectangle's plan (a along, c across). */
export function rectPlan(a: number, c: number): [number, number][] {
  return [[-a / 2, -c / 2], [a / 2, -c / 2], [a / 2, c / 2], [-a / 2, c / 2]];
}

/** A rectangle's plan (a along, c across) with its corners cut back by `ch`. */
export function chamferPlan(a: number, c: number, ch: number): [number, number][] {
  const [x, z] = [a / 2, c / 2];
  return [[-x + ch, -z], [x - ch, -z], [x, -z + ch], [x, z - ch], [x - ch, z], [-x + ch, z], [-x, z - ch], [-x, -z + ch]];
}

/** Puts a local part (x along travel, z right, y up) at (x, y, z) turned to a travel heading `yaw`. */
export function place(g: Part, x: number, y: number, z: number, yaw: number): Part {
  return g.rotateY(-yaw).translate(x, y, z);
}

/** A box (full sizes along, up, across) at a point on the road's frame, UVs in metres. */
export function boxPart(b: { x: number; y: number; z: number; sx: number; sy: number; sz: number; yaw: number }): Part {
  const g = new THREE.BoxGeometry(b.sx, b.sy, b.sz).toNonIndexed();
  g.deleteAttribute('normal');
  return planarUv(place(g, b.x, b.y, b.z, b.yaw));
}

/** A box between two world points (a strut or arm), w by d in section. */
export function strut(a: THREE.Vector3, b: THREE.Vector3, w: number, d: number): Part {
  const dir = b.clone().sub(a);
  const g = new THREE.BoxGeometry(w, dir.length(), d).toNonIndexed();
  g.deleteAttribute('normal');
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return planarUv(g);
}

/** Vertex colours for a part: its material's texture is multiplied by them (concrete tones, steel, paint). */
export function tint(g: Part, hex: number): Part {
  const c = new THREE.Color(hex);
  const n = g.getAttribute('position').count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

/** Consecutive stations of a run where `keep(a, b)` holds for each gap (split where it doesn't). */
export function runs(st: readonly Station[], keep: (a: Station, b: Station) => boolean): Station[][] {
  const out: Station[][] = [];
  let cur: Station[] = [];
  for (let i = 0; i + 1 < st.length; i++) {
    if (keep(st[i]!, st[i + 1]!)) {
      if (!cur.length) cur.push(st[i]!);
      cur.push(st[i + 1]!);
    } else if (cur.length) {
      out.push(cur);
      cur = [];
    }
  }
  if (cur.length) out.push(cur);
  return out;
}
