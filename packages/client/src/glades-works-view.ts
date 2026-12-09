import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { float, texture, uniform, uv, vec3 } from 'three/tsl';
import { BOARDWALK, BOARDWALK_SPAN, BOARDWALK_SPANS, boardwalkDeckTop, boardwalkKnots, boardwalkLegs, boardwalkPieces, GLADE_DOCK, GLADE_ENTRY, GLADE_HELIPAD, gladesBedY, moundHeight, STATION, TOWER, towerPlatform, WATER_LEVEL, type BoardwalkLeg } from '@game/shared';
import type { QualityTier } from './quality';

/**
 * Sawgrass Island's visitor works, drawn (shared world/glades-station.ts has the solids): the boardwalk loop on its
 * piles, the four-flight observation tower at its far end, the ranger station on the shell mound with its porch and
 * metal roof, the helipad beside it, the entry channel's dayboards and the signs. All code-built timber in the kit's
 * deck and piling sets, so it costs no download; built the first time the camera comes near and drawn only near.
 */

/** Built once the camera is this near the works (m). */
const BUILD_RANGE = 900;
/** The fine timber (rails, posts, piles, braces) of a stretch of boardwalk is left out past this (m). */
const DETAIL_RANGE = { low: 160, medium: 260, high: 360 } as const;
/** The middle of the works, for the ranges. */
const CENTRE = { x: 1800, z: -1350 } as const;
/** How far the works reach from CENTRE (the loop's far end, the dayboards at the channel's mouth). */
const SPAN = 640;

export type Rgb = readonly [number, number, number];

/** A shade per material: weathered boards, darker structure, dark wet piles; painted siding; galvanised roofing. */
const SHADE = {
  boards: [0.8, 0.8, 0.62],
  frame: [0.64, 0.63, 0.48],
  piles: [0.46, 0.44, 0.34],
  siding: [0.5, 0.56, 0.42],
  trim: [1.2, 1.15, 1.04],
  roof: [1, 1, 1],
  rust: [0.55, 0.42, 0.33],
} as const satisfies Record<string, Rgb>;

/** Only position, normal, uv and color: every merged part must agree on its attributes. */
export function tidy(g: THREE.BufferGeometry, c: Rgb): THREE.BufferGeometry {
  const n = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(n.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') n.deleteAttribute(k);
  const count = n.getAttribute('position').count;
  if (!n.getAttribute('uv')) n.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(count * 2), 2));
  const col = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) col.set(c, i * 3);
  n.setAttribute('color', new THREE.BufferAttribute(col, 3));
  if (n !== g) g.dispose();
  return n;
}

/**
 * A box `lx` long (its local x), `ly` tall, `lz` deep, centred at (x, y, z), turned `yaw` about y and pitched `pitch`
 * about its own z (a stair's stringer); uv in metres, the grain along its length (`across`: the top's grain across it,
 * as a boardwalk's boards).
 */
export function obox(x: number, y: number, z: number, lx: number, ly: number, lz: number, yaw = 0, pitch = 0, across = false): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(lx, ly, lz);
  const uvs = g.getAttribute('uv') as THREE.BufferAttribute;
  // Faces in order +x, -x, +y, -y, +z, -z, four vertices each: their (u, v) extents in metres.
  const dims: [number, number][] = [[lz, ly], [lz, ly], [lx, lz], [lx, lz], [lx, ly], [lx, ly]];
  const tall = ly > Math.max(lx, lz);
  for (let f = 0; f < 6; f++) {
    for (let k = 0; k < 4; k++) {
      const i = f * 4 + k;
      let [u, v] = [uvs.getX(i) * dims[f]![0], uvs.getY(i) * dims[f]![1]];
      // Posts: the grain runs up them. Boards across a walk: the grain across.
      if ((tall && f !== 2 && f !== 3) || (across && f === 2)) [u, v] = [v, u];
      uvs.setXY(i, u + x * 0.37, v + z * 0.23);
    }
  }
  if (pitch) g.rotateZ(pitch);
  if (yaw) g.rotateY(yaw);
  g.translate(x, y, z);
  return g;
}

/** A round post from y0 to y1 at (x, z). */
export function post(x: number, z: number, y0: number, y1: number, r: number, sides = 6): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(r * 0.92, r, y1 - y0, sides, 1, true);
  const uvs = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uvs.count; i++) uvs.setXY(i, uvs.getY(i) * (y1 - y0), uvs.getX(i) * r * 6.3);
  g.translate(x, (y0 + y1) / 2, z);
  return g;
}

class Parts {
  private readonly lists = new Map<string, THREE.BufferGeometry[]>();
  add(kind: keyof typeof SHADE, g: THREE.BufferGeometry, into = 'base'): void {
    const key = `${into}:${kind === 'siding' || kind === 'trim' ? 'paint' : kind === 'roof' || kind === 'rust' ? 'metal' : kind === 'piles' ? 'piles' : 'wood'}`;
    let l = this.lists.get(key);
    if (!l) this.lists.set(key, (l = []));
    l.push(tidy(g, SHADE[kind]));
  }
  /** Merged geometry per material, for one group. */
  take(into: string): Map<string, THREE.BufferGeometry> {
    const out = new Map<string, THREE.BufferGeometry>();
    for (const [key, list] of this.lists) {
      const [group, mat] = key.split(':') as [string, string];
      if (group !== into || !list.length) continue;
      out.set(mat, mergeGeometries(list, false)!);
      for (const g of list) g.dispose();
      this.lists.delete(key);
    }
    return out;
  }
}

/** A point `along` a leg and `across` it (left positive), in the world. */
function legPoint(l: BoardwalkLeg, along: number, across: number): [number, number] {
  return [l.ax + l.dx * along + l.dz * across, l.az + l.dz * along - l.dx * across];
}

/** The leg's yaw for obox (its x along the leg). */
function legYaw(l: BoardwalkLeg): number {
  return Math.atan2(-l.dz, l.dx);
}

/** The ground at (x, z) under the works: the mound's top where it's there, the marsh bed otherwise. */
function groundAt(x: number, z: number): number {
  return Math.max(gladesBedY(x, z), moundHeight(x, z) > 0 ? moundHeight(x, z) : -Infinity);
}

/**
 * The boardwalk: the deck and its stringers (base), and per leg its piles, bearers, posts and rails (detail). Where a
 * raised span lifts it over the airboats' way, the deck, stringers and rails follow its ramps, and over the open water
 * two glulam beams carry it from a braced bent of heavier piles at each end.
 */
function boardwalkParts(parts: Parts, legs: readonly BoardwalkLeg[], fine: boolean): void {
  const base = BOARDWALK.top;
  const half = BOARDWALK.width / 2;
  legs.forEach((l, k) => {
    const yaw = legYaw(l);
    const from = -l.ext0;
    const to = l.len + l.ext1;
    const detail = `leg${k}`;
    const knots = boardwalkKnots(k);
    const span = BOARDWALK_SPANS.find((s) => s.leg === k);
    const top = (s: number): number => boardwalkDeckTop(k, s);
    /** Whether `s` is on a span's level top (carried by its beams, not stringers on piles). */
    const onSpan = (s: number): boolean => span !== undefined && Math.abs(s - span.along) < BOARDWALK_SPAN.half - 0.01;
    /** A straight piece from a to b, `across` the walk (left positive), `drop` under the deck's top: its middle, length on the slope and pitch. */
    const piece = (a: number, b: number, across: number, drop: number) => {
      const [y0, y1] = [top(a) - drop, top(b) - drop];
      const [x, z] = legPoint(l, (a + b) / 2, across);
      return { x, y: (y0 + y1) / 2, z, len: Math.hypot(b - a, y1 - y0), pitch: Math.atan2(y1 - y0, b - a) };
    };
    // The deck in 4 m lengths (cut where a ramp's slope changes), its boards across the walk; stringers under each side.
    for (const [s, e] of boardwalkPieces(from, to, 4, knots)) {
      const [cx, cz] = legPoint(l, (s + e) / 2, 0);
      if (groundAt(cx, cz) > base - 0.05) continue;
      const d = piece(s, e, 0, 0.035);
      parts.add('boards', obox(d.x, d.y, d.z, d.len, 0.07, BOARDWALK.width, yaw, d.pitch, true));
      if (!onSpan((s + e) / 2)) {
        for (const side of [-1, 1]) {
          const g = piece(s, e, side * (half - 0.12), 0.2);
          parts.add('frame', obox(g.x, g.y, g.z, g.len, 0.26, 0.08, yaw, g.pitch));
        }
      }
      // A fascia board down each edge.
      for (const side of [-1, 1]) {
        const f = piece(s, e, side * (half + 0.015), 0.09);
        parts.add('frame', obox(f.x, f.y, f.z, f.len, 0.2, 0.03, yaw, f.pitch));
      }
    }
    // Piles in pairs every 3 m with a bearer across them (none over a span's water: its bents stand at its ends).
    for (let s = Math.max(from + 1, 0.8); s < to - 0.5; s += 3) {
      const [cx, cz] = legPoint(l, s, 0);
      if (groundAt(cx, cz) > base - 0.6) continue;
      if (span && Math.abs(s - span.along) < BOARDWALK_SPAN.half + 0.6) continue;
      for (const side of [-1, 1]) {
        const [px, pz] = legPoint(l, s, side * (half - 0.12));
        parts.add('piles', post(px, pz, gladesBedY(px, pz) - 0.6, top(s) - 0.33, 0.1, fine ? 7 : 5), detail);
      }
      parts.add('frame', obox(cx, top(s) - 0.39, cz, 0.14, 0.12, BOARDWALK.width + 0.1, yaw), detail);
    }
    if (span) spanParts(parts, l, span.along, fine, detail);
    // Rail posts every 2 m and the rails: a cap and a mid rail (and a kick rail where the tier has room), each in
    // straight runs up a span's ramps.
    for (const side of [-1, 1]) {
      const r0 = from + (side > 0 ? 0 : 0);
      const runs: [number, number][] = [];
      let open: number | null = null;
      for (let s = r0; s <= to + 1e-6; s += 2) {
        const [cx, cz] = legPoint(l, s, 0);
        const ok = groundAt(cx, cz) < WATER_LEVEL - 0.05 && Math.max(Math.abs(cx - TOWER.x), Math.abs(cz - TOWER.z)) > TOWER.half + 3;
        if (ok && open === null) open = s;
        if (!ok && open !== null) {
          runs.push([open, s - 2]);
          open = null;
        }
      }
      if (open !== null) runs.push([open, to]);
      const across = side * (half - 0.05);
      for (const [a, b] of runs) {
        if (b - a < 0.5) continue;
        for (let s = a; s <= b + 1e-6; s += 2) {
          const [px, pz] = legPoint(l, s, across);
          parts.add('frame', obox(px, top(s) + BOARDWALK.rail / 2, pz, 0.09, BOARDWALK.rail, 0.09, yaw), detail);
        }
        for (const [s, e] of boardwalkPieces(a, b, Infinity, knots)) {
          const [ext0, ext1] = [s === a ? 0.05 : 0, e === b ? 0.05 : 0];
          const cap = piece(s - ext0, e + ext1, across, -(BOARDWALK.rail + 0.025));
          parts.add('boards', obox(cap.x, cap.y, cap.z, cap.len, 0.05, 0.14, yaw, cap.pitch), detail);
          const mid = piece(s, e, across, -BOARDWALK.rail * 0.55);
          parts.add('frame', obox(mid.x, mid.y, mid.z, mid.len, 0.09, 0.04, yaw, mid.pitch), detail);
          if (fine) {
            const kick = piece(s, e, across, -0.16);
            parts.add('frame', obox(kick.x, kick.y, kick.z, kick.len, 0.09, 0.04, yaw, kick.pitch), detail);
          }
        }
      }
    }
  });
}

/**
 * A raised span's structure over the water: at each end a bent of two heavier piles under a cap, X-braced across, and
 * the two glulam beams from cap to cap under the deck's edges.
 */
function spanParts(parts: Parts, l: BoardwalkLeg, along: number, fine: boolean, detail: string): void {
  const { top, depth, half: H, open } = BOARDWALK_SPAN;
  const yaw = legYaw(l);
  const half = BOARDWALK.width / 2;
  const under = top - depth;
  const capH = 0.2;
  for (const end of [-1, 1]) {
    const s = along + end * (open + 0.15);
    // The piles, a little out past the deck's edges.
    const pileAt = (side: number) => legPoint(l, s, side * (half + 0.05));
    let bed = Infinity;
    for (const side of [-1, 1]) {
      const [px, pz] = pileAt(side);
      bed = Math.min(bed, gladesBedY(px, pz));
      parts.add('piles', post(px, pz, gladesBedY(px, pz) - 0.8, under - capH, 0.15, fine ? 8 : 6), detail);
    }
    // The cap across them under the beams.
    const [cx, cz] = legPoint(l, s, 0);
    parts.add('frame', obox(cx, under - capH / 2, cz, 0.3, capH, BOARDWALK.width + 0.5, yaw), detail);
    // X braces across the bent, one on each face of the piles, from just over the water up under the cap.
    const [lo, hi] = [WATER_LEVEL + 0.25, under - capH - 0.15];
    const w = 2 * (half + 0.05);
    const tilt = Math.atan2(hi - lo, w);
    for (const face of [-1, 1]) {
      const [bx, bz] = legPoint(l, s + face * 0.19, 0);
      parts.add('frame', obox(bx, (lo + hi) / 2, bz, Math.hypot(w, hi - lo), 0.2, 0.06, yaw + Math.PI / 2, face * tilt), detail);
    }
  }
  // The beams, under the deck's edges, cap to cap and on a little over the ramps' top boards.
  for (const side of [-1, 1]) {
    const [bx, bz] = legPoint(l, along, side * (half - 0.15));
    parts.add('frame', obox(bx, (under + top - 0.07) / 2, bz, 2 * H + 0.6, top - 0.07 - under, 0.2, yaw));
  }
  // Blocking between the beams every 2 m, so the span reads as framed from below.
  for (let u = -H + 1; u <= H - 1 + 1e-6; u += 2) {
    const [bx, bz] = legPoint(l, along + u, 0);
    parts.add('frame', obox(bx, top - 0.07 - 0.15, bz, 0.08, 0.26, BOARDWALK.width - 0.5, yaw), detail);
  }
}

/** The observation tower: posts, girts and braces, treads on stringers, landings, the platform, rails and the roof. */
function towerParts(parts: Parts, fine: boolean): void {
  const { x, z, half, landing: L, rise, tread, steps } = TOWER;
  const base = BOARDWALK.top;
  const plat = towerPlatform();
  const roofY = plat + TOWER.roof;
  const [w, e, n, s] = [x - half, x + half, z - half, z + half];
  const bed = gladesBedY(x, z);
  // Corner and mid-side posts, 25 cm square, from the bed to the roof's eaves.
  const P = 0.125;
  for (const [px, pz] of [[w, n], [e, n], [w, s], [e, s]] as const) parts.add('frame', obox(px, (bed - 0.5 + roofY) / 2, pz, P * 2, roofY - bed + 0.5, P * 2));
  for (const [px, pz] of [[x, n], [x, s], [w, z], [e, z]] as const) parts.add('frame', obox(px, (bed - 0.5 + plat) / 2, pz, 0.2, plat - bed + 0.5, 0.2));
  // Inner posts at the ring's inner corners (the core's corners), carrying the flights' inner stringers.
  const c = half - L;
  for (const [px, pz] of [[x - c, z - c], [x + c, z - c], [x - c, z + c], [x + c, z + c]] as const) parts.add('frame', obox(px, (bed - 0.5 + plat) / 2, pz, 0.18, plat - bed + 0.5, 0.18));
  // Girts round the outside at each storey, and X braces in each face between them.
  const levels = [base, ...Array.from({ length: TOWER.flights }, (_, f) => base + (f + 1) * steps * rise)];
  for (const y of levels) {
    for (const [cx, cz, lx, lz] of [[x, n, 2 * half, 0.1], [x, s, 2 * half, 0.1], [w, z, 0.1, 2 * half], [e, z, 0.1, 2 * half]] as const) parts.add('frame', obox(cx, y - 0.3, cz, lx, 0.24, lz));
  }
  // The deck's piles and bearers under the ground floor.
  for (let a = w + 1; a < e; a += 2) for (let b = n + 1; b < s; b += 2) parts.add('piles', post(a, b, bed - 0.6, base - 0.33, 0.1), 'tower');
  for (let k = 0; k + 1 < levels.length; k++) {
    const [y0, y1] = [levels[k]! - 0.3, levels[k + 1]! - 0.3];
    const h = y1 - y0;
    const len = Math.hypot(2 * half, h);
    const ang = Math.atan2(h, 2 * half);
    for (const sgn of [-1, 1]) {
      parts.add('frame', obox(x, (y0 + y1) / 2, n - 0.08, len, 0.14, 0.06, 0, sgn * ang), 'tower');
      parts.add('frame', obox(x, (y0 + y1) / 2, s + 0.08, len, 0.14, 0.06, 0, sgn * ang), 'tower');
      parts.add('frame', obox(w - 0.08, (y0 + y1) / 2, z, len, 0.14, 0.06, Math.PI / 2, sgn * ang), 'tower');
      parts.add('frame', obox(e + 0.08, (y0 + y1) / 2, z, len, 0.14, 0.06, Math.PI / 2, sgn * ang), 'tower');
    }
  }
  // Floors: the ground floor's boards, each corner landing, the platform (all but the stairwell over flight 4).
  parts.add('boards', obox(x, base - 0.035, z, 2 * half, 0.07, 2 * half));
  const flightRun = steps * tread;
  for (let f = 0; f < TOWER.flights; f++) {
    const from = base + f * steps * rise;
    const top = from + steps * rise;
    // The landing at the flight's end (the corner after it).
    const [lx, lz] = f === 0 ? [e - L / 2, n + L / 2] : f === 1 ? [w + L / 2, n + L / 2] : f === 2 ? [w + L / 2, s - L / 2] : [e - L / 2, s - L / 2];
    parts.add('boards', obox(lx, top - 0.04, lz, L, 0.08, L));
    // Treads and the two stringers, pitched up the flight.
    // The flight's line: from its foot (start corner's edge) along its direction.
    const [fx, fz, dx, dz] = f === 0 ? [e - L / 2, s - L, 0, -1] : f === 1 ? [e - L, n + L / 2, -1, 0] : f === 2 ? [w + L / 2, n + L, 0, 1] : [w + L, s - L / 2, 1, 0];
    const yaw = Math.atan2(-dz, dx);
    for (let k = 1; k <= steps; k++) {
      const along = (k - 0.5) * tread;
      parts.add('boards', obox(fx + dx * along, from + k * rise - 0.025, fz + dz * along, tread + 0.02, 0.05, L - 0.1, yaw), 'tower');
    }
    const pitch = Math.atan2(steps * rise, flightRun);
    const slen = Math.hypot(steps * rise, flightRun);
    const [mx, mz] = [fx + dx * flightRun / 2, fz + dz * flightRun / 2];
    for (const side of [-1, 1]) {
      // The stringer's side: across the flight (left of its direction is (dz, -dx)).
      const [ox, oz] = [dz * side * (L / 2 - 0.04), -dx * side * (L / 2 - 0.04)];
      parts.add('frame', obox(mx + ox, from + (steps * rise) / 2 - 0.15, mz + oz, slen, 0.26, 0.06, Math.atan2(-dz, dx), pitch), 'tower');
    }
    // The outer handrail up the flight (the outside face), a cap and a mid rail, pitched with it.
    const [ox, oz] = f === 0 ? [half - 0.06, 0] : f === 1 ? [0, -(half - 0.06)] : f === 2 ? [-(half - 0.06), 0] : [0, half - 0.06];
    const [rx, rz] = [x + ox + (f % 2 === 0 ? 0 : (mx - x)), z + oz + (f % 2 === 0 ? (mz - z) : 0)];
    for (const hgt of [1.0, 0.52]) parts.add('boards', obox(rx, from + (steps * rise) / 2 + hgt, rz, slen, 0.05, 0.1, Math.atan2(-dz, dx), pitch), 'tower');
    // The inner handrail, on the core side.
    const [ix, iz] = [x + (f % 2 === 0 ? Math.sign(ox) * c : mx - x), z + (f % 2 === 0 ? mz - z : Math.sign(oz) * c)];
    parts.add('boards', obox(ix, from + (steps * rise) / 2 + 0.95, iz, slen, 0.05, 0.08, Math.atan2(-dz, dx), pitch), 'tower');
  }
  // The platform's boards and its beams.
  parts.add('boards', obox(x, plat - 0.035, z - L / 2, 2 * half, 0.07, 2 * half - L));
  parts.add('frame', obox(x, plat - 0.18, z - L / 2, 2 * half, 0.22, 2 * half - L));
  // Its rails: posts and a cap all round the outside, and round the stairwell's open side.
  for (const [ax, az, bx, bz] of [[w, n, e, n], [w, n, w, s], [e, n, e, s], [w, s, e, s], [w, s - L, e - L, s - L]] as const) {
    const len = Math.hypot(bx - ax, bz - az);
    const yaw = Math.atan2(-(bz - az), bx - ax);
    const [mx, my] = [(ax + bx) / 2, (az + bz) / 2];
    parts.add('boards', obox(mx, plat + 1.05, my, len, 0.05, 0.14, yaw), 'tower');
    parts.add('frame', obox(mx, plat + 0.55, my, len, 0.08, 0.04, yaw), 'tower');
    if (fine) for (let t = 0.12; t < len; t += 0.12) parts.add('frame', obox(ax + ((bx - ax) * t) / len, plat + 0.52, az + ((bz - az) * t) / len, 0.035, 1.0, 0.035), 'tower');
  }
  // The roof: a low hip of galvanised sheet on rafters, past the posts on every side.
  roof(parts, x, z, half + 0.7, half + 0.7, roofY, 1.6, 'hip', 'tower');
  // The core: open framing (the stair winds round it), girts at each storey and an X brace in each of its faces.
  for (let k = 0; k < levels.length; k++) {
    const y = levels[k]! - 0.3;
    for (const [cx, cz, lx, lz] of [[x, z - c, 2 * c, 0.08], [x, z + c, 2 * c, 0.08], [x - c, z, 0.08, 2 * c], [x + c, z, 0.08, 2 * c]] as const) parts.add('frame', obox(cx, y, cz, lx, 0.18, lz), 'tower');
    if (k + 1 >= levels.length) continue;
    const h = levels[k + 1]! - levels[k]!;
    const len = Math.hypot(2 * c, h);
    const ang = Math.atan2(h, 2 * c);
    for (const sgn of [-1, 1]) {
      parts.add('frame', obox(x, y + h / 2, z - c, len, 0.1, 0.05, 0, sgn * ang), 'tower');
      parts.add('frame', obox(x, y + h / 2, z + c, len, 0.1, 0.05, 0, sgn * ang), 'tower');
      parts.add('frame', obox(x - c, y + h / 2, z, len, 0.1, 0.05, Math.PI / 2, sgn * ang), 'tower');
      parts.add('frame', obox(x + c, y + h / 2, z, len, 0.1, 0.05, Math.PI / 2, sgn * ang), 'tower');
    }
  }
}

/**
 * A roof: `hip` (four slopes to a point) or `gable` (two slopes, the ridge along x) over a box half `hx` by `hz` at
 * eaves height `y`, rising `rise`; galvanised sheets with standing seams down the slopes.
 */
function roof(parts: Parts, x: number, z: number, hx: number, hz: number, y: number, rise: number, kind: 'hip' | 'gable', into = 'base'): void {
  const slope = (cx: number, cz: number, run: number, width: number, yaw: number): void => {
    const pitch = Math.atan2(rise, run);
    const len = Math.hypot(rise, run);
    // The sheet: a thin slab from the eave up to the ridge.
    parts.add('roof', obox(cx, y + rise / 2, cz, len, 0.04, width, yaw, pitch), into);
    // Standing seams every 0.5 m down the slope.
    for (let t = -width / 2 + 0.25; t < width / 2; t += 0.5) {
      const [ox, oz] = [Math.sin(yaw) * t, Math.cos(yaw) * t];
      parts.add('roof', obox(cx + ox, y + rise / 2 + 0.035 * Math.cos(pitch), cz + oz, len, 0.03, 0.025, yaw, pitch), into);
    }
  };
  if (kind === 'gable') {
    // Slopes facing north and south: their x along the slope (down to the eave), so yaw a quarter turn.
    slope(x, z - hz / 2, hz, 2 * hx, -Math.PI / 2);
    slope(x, z + hz / 2, hz, 2 * hx, Math.PI / 2);
    parts.add('rust', obox(x, y + rise + 0.03, z, 2 * hx, 0.08, 0.3), into);
    // Gable ends: a triangle of siding under the slopes at each end.
    for (const sx of [x - hx + 0.6, x + hx - 0.6]) {
      const wd = 2 * (hz - 0.6);
      const shape = new THREE.Shape([new THREE.Vector2(-wd / 2, 0), new THREE.Vector2(wd / 2, 0), new THREE.Vector2(0, rise * (1 - 0.6 / hz))]);
      const g = new THREE.ExtrudeGeometry(shape, { depth: 0.1, bevelEnabled: false });
      g.rotateY(Math.PI / 2);
      g.translate(sx - 0.05, y, z);
      parts.add('siding', g, into);
    }
  } else {
    // A pyramid of sheet (a four-sided cone turned square to the walls), scaled to the box.
    const g = new THREE.ConeGeometry(Math.SQRT2, rise, 4, 1, true);
    g.rotateY(Math.PI / 4);
    g.scale(hx, 1, hz);
    const uvs = g.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < uvs.count; i++) uvs.setXY(i, uvs.getX(i) * 4 * hx, uvs.getY(i) * rise * 1.4);
    g.translate(x, y + rise / 2, z);
    parts.add('roof', g, into);
    parts.add('rust', obox(x, y + rise + 0.05, z, 0.3, 0.1, 0.3), into);
  }
}

/** The ranger station: stilts, floor, board-and-batten walls, windows and door, the porch, its steps and the roof. */
function stationParts(parts: Parts): { windows: THREE.BufferGeometry; lamps: { x: number; y: number; z: number }[]; sign: { x: number; y: number; z: number; yaw: number } } {
  const s = STATION;
  const floor = 3.5 + s.lift;
  const [w, e, n, so] = [s.x - s.hx, s.x + s.hx, s.z - s.hz, s.z + s.hz];
  const porchSouth = so + s.porch;
  // Stilts on concrete footings, a grid under the cabin and the porch.
  for (let px = w + 0.3; px <= e - 0.3 + 1e-6; px += (2 * s.hx - 0.6) / 4) {
    for (const pz of [n + 0.3, s.z, so - 0.3, porchSouth - 0.2]) {
      const g = groundAt(px, pz);
      parts.add('frame', obox(px, (g + floor - 0.25) / 2, pz, 0.2, floor - 0.25 - g, 0.2));
      parts.add('trim', obox(px, g + 0.1, pz, 0.4, 0.3, 0.4));
    }
  }
  // Floor beams and the cabin's floor.
  parts.add('frame', obox(s.x, floor - 0.15, s.z, 2 * s.hx + 0.1, 0.3, 2 * s.hz + 0.1));
  // Walls: siding boards with battens every 0.6 m, white corner boards.
  const wallTop = floor + s.wall;
  parts.add('siding', obox(s.x, (floor + wallTop) / 2, n + 0.06, 2 * s.hx, s.wall, 0.12));
  parts.add('siding', obox(w + 0.06, (floor + wallTop) / 2, s.z, 0.12, s.wall, 2 * s.hz - 0.24));
  parts.add('siding', obox(e - 0.06, (floor + wallTop) / 2, s.z, 0.12, s.wall, 2 * s.hz - 0.24));
  parts.add('siding', obox(s.x, (floor + wallTop) / 2, so - 0.06, 2 * s.hx, s.wall, 0.12));
  for (let t = w + 0.3; t < e - 0.2; t += 0.6) {
    parts.add('siding', obox(t, (floor + wallTop) / 2, n - 0.01, 0.06, s.wall, 0.04));
    parts.add('siding', obox(t, (floor + wallTop) / 2, so + 0.01, 0.06, s.wall, 0.04));
  }
  for (let t = n + 0.3; t < so - 0.2; t += 0.6) {
    parts.add('siding', obox(w - 0.01, (floor + wallTop) / 2, t, 0.04, s.wall, 0.06));
    parts.add('siding', obox(e + 0.01, (floor + wallTop) / 2, t, 0.04, s.wall, 0.06));
  }
  for (const [cx, cz] of [[w, n], [e, n], [w, so], [e, so]] as const) parts.add('trim', obox(cx, (floor + wallTop) / 2, cz, 0.18, s.wall, 0.18));
  // Windows (glass panes in white frames) and the door, by face: south front, north back, east and west ends.
  const panes: THREE.BufferGeometry[] = [];
  const win = (cx: number, cz: number, yaw: number, wd: number, ht: number, sill: number): void => {
    const [nx, nz] = [Math.sin(yaw), Math.cos(yaw)];
    const g = obox(cx + nx * 0.05, floor + sill + ht / 2, cz + nz * 0.05, wd, ht, 0.02, yaw);
    panes.push(tidy(g, [1, 1, 1]));
    for (const [ox, oy, lx, ly] of [[0, ht / 2 + 0.05, wd + 0.2, 0.1], [0, -ht / 2 - 0.06, wd + 0.3, 0.12], [-wd / 2 - 0.05, 0, 0.1, ht], [wd / 2 + 0.05, 0, 0.1, ht], [0, 0, 0.05, ht]] as const) {
      const [rx, rz] = [Math.cos(yaw) * ox, -Math.sin(yaw) * ox];
      parts.add('trim', obox(cx + nx * 0.07 + rx, floor + sill + ht / 2 + oy, cz + nz * 0.07 + rz, lx, ly, 0.05, yaw));
    }
  };
  // The front (south, +z): the door in the middle, a window either side.
  win(s.x - 2.6, so, 0, 1.4, 1.2, 0.9);
  win(s.x + 2.6, so, 0, 1.4, 1.2, 0.9);
  win(s.x - 2.5, n, Math.PI, 1.2, 1.1, 1.0);
  win(s.x + 2.5, n, Math.PI, 1.2, 1.1, 1.0);
  win(w, s.z, -Math.PI / 2, 1.2, 1.1, 1.0);
  win(e, s.z, Math.PI / 2, 1.2, 1.1, 1.0);
  // The door: a panelled door in the trim's white, a half-light of glass.
  parts.add('siding', obox(s.x, floor + 1.05, so + 0.03, 1.0, 2.1, 0.06));
  panes.push(tidy(obox(s.x, floor + 1.6, so + 0.07, 0.6, 0.6, 0.02), [1, 1, 1]));
  for (const [ox, oy, lx, ly] of [[0, 2.15, 1.3, 0.12], [-0.57, 1.05, 0.12, 2.2], [0.57, 1.05, 0.12, 2.2]] as const) parts.add('trim', obox(s.x + ox, floor + oy, so + 0.08, lx, ly, 0.06));
  // The cabin's roof: a gable, the ridge east-west, wide eaves.
  roof(parts, s.x, s.z, s.hx + 0.6, s.hz + 0.6, wallTop, 1.8, 'gable');
  // The porch: its deck, posts, a shed roof, rails, and the steps down to the path.
  parts.add('boards', obox(s.x, floor - 0.035, so + s.porch / 2, 2 * s.hx, 0.07, s.porch, 0, 0, true));
  parts.add('frame', obox(s.x, floor - 0.2, porchSouth - 0.05, 2 * s.hx, 0.26, 0.1));
  const porchRoof = floor + 2.6;
  for (const px of [w + 0.1, s.x - 1.15, s.x + 1.15, e - 0.1]) parts.add('trim', obox(px, (floor + porchRoof) / 2, porchSouth - 0.1, 0.14, porchRoof - floor, 0.14));
  parts.add('trim', obox(s.x, porchRoof + 0.08, porchSouth - 0.1, 2 * s.hx, 0.16, 0.16));
  {
    const run = s.porch + 0.3;
    const drop = wallTop - porchRoof - 0.1;
    const pitch = Math.atan2(drop, run);
    const len = Math.hypot(drop, run);
    parts.add('roof', obox(s.x, porchRoof + 0.15 + drop / 2, so + run / 2, len, 0.04, 2 * s.hx + 0.4, Math.PI / 2, pitch));
    for (let t = -s.hx; t <= s.hx; t += 0.5) parts.add('roof', obox(s.x + t, porchRoof + 0.18 + drop / 2, so + run / 2, len, 0.03, 0.025, Math.PI / 2, pitch));
  }
  // Porch rails, each side of the steps.
  for (const [ax, bx] of [[w + 0.1, s.x - 1.15], [s.x + 1.15, e - 0.1]] as const) {
    parts.add('trim', obox((ax + bx) / 2, floor + 0.95, porchSouth - 0.1, bx - ax, 0.06, 0.1));
    parts.add('trim', obox((ax + bx) / 2, floor + 0.12, porchSouth - 0.1, bx - ax, 0.06, 0.06));
    for (let t = ax + 0.12; t < bx; t += 0.14) parts.add('trim', obox(t, floor + 0.53, porchSouth - 0.1, 0.035, 0.8, 0.035));
  }
  for (const [px] of [[w + 0.1], [e - 0.1]] as const) {
    parts.add('trim', obox(px, floor + 0.95, so + s.porch / 2, 0.1, 0.06, s.porch));
    for (let t = so + 0.12; t < porchSouth - 0.1; t += 0.14) parts.add('trim', obox(px, floor + 0.53, t, 0.035, 0.8, 0.035));
  }
  const rise = s.lift / (s.steps + 1);
  for (let k = 1; k <= s.steps; k++) parts.add('boards', obox(s.x, floor - k * rise - 0.03, porchSouth + (k - 0.5) * 0.3, 2.0, 0.06, 0.32));
  for (const side of [-1, 1]) {
    const pitch = Math.atan2(s.lift, s.steps * 0.3);
    parts.add('frame', obox(s.x + side * 1.0, floor - s.lift / 2 - 0.12, porchSouth + (s.steps * 0.3) / 2, Math.hypot(s.lift, s.steps * 0.3), 0.24, 0.06, -Math.PI / 2, -pitch));
  }
  return {
    windows: mergeGeometries(panes, false)!,
    lamps: [{ x: s.x + 1.0, y: floor + 2.0, z: so + 0.14 }, { x: s.x - 1.0, y: floor + 2.0, z: so + 0.14 }],
    sign: { x: s.x, y: floor + 2.55, z: so + 0.1, yaw: 0 },
  };
}

/** The entry channel's dayboards: pairs either side every 70 m, red triangles to starboard coming in (east), green squares to port, numbered from the sea. */
export function dayboards(): { x: number; z: number; red: boolean; number: number; yaw: number }[] {
  const p = GLADE_ENTRY.points;
  const out: { x: number; z: number; red: boolean; number: number; yaw: number }[] = [];
  const legs: { ax: number; az: number; dx: number; dz: number; len: number }[] = [];
  for (let k = 0; k + 3 < p.length; k += 2) {
    const [ax, az, bx, bz] = [p[k]!, p[k + 1]!, p[k + 2]!, p[k + 3]!];
    const len = Math.hypot(bx - ax, bz - az);
    legs.push({ ax, az, dx: (bx - ax) / len, dz: (bz - az) / len, len });
  }
  const total = legs.reduce((a, l) => a + l.len, 0);
  let number = 1;
  for (let d = 20; d < total - 30; d += 70) {
    let rest = d;
    const leg = legs.find((l) => (rest -= l.len) < 0) ?? legs[legs.length - 1]!;
    const along = leg.len + rest;
    const [cx, cz] = [leg.ax + leg.dx * along, leg.az + leg.dz * along];
    // Facing back down the channel, toward a boat coming in.
    const yaw = Math.atan2(-leg.dx, -leg.dz);
    for (const red of [false, true]) {
      // Coming in (along the channel's way), starboard is to the right: (-dz, dx) in x-east z-south.
      const side = red ? 1 : -1;
      const off = GLADE_ENTRY.width / 2 + 3;
      out.push({ x: cx - leg.dz * side * off, z: cz + leg.dx * side * off, red, number: red ? number + 1 : number, yaw });
    }
    number += 2;
  }
  return out;
}

/** A canvas texture of each dayboard's face: a row of cells, green squares then red triangles, numbered. */
function dayboardTexture(boards: ReturnType<typeof dayboards>): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 128 * boards.length;
  canvas.height = 128;
  const g = typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
  if (!g) return null;
  g.clearRect(0, 0, canvas.width, canvas.height);
  boards.forEach((b, i) => {
    const x0 = i * 128;
    g.fillStyle = b.red ? '#c23a2a' : '#2c7a45';
    g.strokeStyle = '#f2f2ee';
    g.lineWidth = 7;
    g.beginPath();
    if (b.red) {
      g.moveTo(x0 + 64, 6);
      g.lineTo(x0 + 122, 120);
      g.lineTo(x0 + 6, 120);
      g.closePath();
    } else g.rect(x0 + 8, 8, 112, 112);
    g.fill();
    g.stroke();
    g.fillStyle = '#f4f4f0';
    g.font = `bold ${b.red ? 40 : 52}px Arial, Helvetica, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(String(b.number), x0 + 64, b.red ? 86 : 66);
  });
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** A park sign's face: brown board, routed cream lettering, a border. */
export function signTexture(lines: readonly (readonly [string, number])[], w = 1024, h = 384): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const g = typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
  if (!g) return null;
  g.fillStyle = '#5a4331';
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < 120; i++) {
    const y = (i * 41) % h;
    g.strokeStyle = `rgba(${i % 2 ? '35,24,15' : '120,96,72'},${0.06 + (i % 5) * 0.02})`;
    g.lineWidth = 1 + (i % 3);
    g.beginPath();
    g.moveTo(0, y);
    g.bezierCurveTo(w / 3, y + ((i * 13) % 9) - 4, (2 * w) / 3, y - ((i * 7) % 9) + 4, w, y + ((i * 5) % 7) - 3);
    g.stroke();
  }
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const total = lines.reduce((a, [, s]) => a + s * 1.25, 0);
  let y = (h - total) / 2;
  for (const [text, size] of lines) {
    y += size * 0.625;
    g.font = `bold ${size}px "Trebuchet MS", Arial, sans-serif`;
    g.fillStyle = 'rgba(20,12,6,0.7)';
    g.fillText(text, w / 2 + 2, y + 3);
    g.fillStyle = '#efe6cf';
    g.fillText(text, w / 2, y);
    y += size * 0.625;
  }
  g.strokeStyle = '#efe6cf';
  g.lineWidth = 6;
  g.strokeRect(16, 16, w - 32, h - 32);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** The helipad's marking: a white circle and H on transparent. */
function helipadTexture(): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const g = typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
  if (!g) return null;
  g.clearRect(0, 0, 512, 512);
  // A pale concrete pad, a yellow ring, a white H.
  g.fillStyle = '#bdb7ab';
  g.beginPath();
  g.arc(256, 256, 250, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = '#e2b62a';
  g.lineWidth = 22;
  g.beginPath();
  g.arc(256, 256, 205, 0, Math.PI * 2);
  g.stroke();
  g.fillStyle = '#f4f3ee';
  g.fillRect(166, 136, 46, 240);
  g.fillRect(300, 136, 46, 240);
  g.fillRect(166, 233, 180, 46);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** The pad: a disc that follows the mound's top, rings of vertices a hand above it. */
function helipadGeometry(): THREE.BufferGeometry {
  const { x, z, radius } = GLADE_HELIPAD;
  const g = new THREE.CircleGeometry(radius, 32, 0, Math.PI * 2);
  g.rotateX(-Math.PI / 2);
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const [px, pz] = [pos.getX(i) + x, pos.getZ(i) + z];
    pos.setXYZ(i, px, moundHeight(px, pz) + 0.04, pz);
  }
  g.computeVertexNormals();
  return g;
}

export interface GladesWorksMaterials {
  /** The kit's deck boards and its piling timber, both tinted per vertex. */
  deck: THREE.Material;
  timber: THREE.Material;
}

export class GladesWorksView {
  readonly group = new THREE.Group();
  /** Night: the porch lamps, the windows' glow, the tower's red light. */
  private readonly glow = uniform(0);
  private readonly owned: { dispose(): void }[] = [];
  private readonly details: { group: THREE.Group; x: number; z: number; r: number }[] = [];
  private built = false;
  /** Triangles built (tests, the perf report). */
  triangles = 0;
  private readonly detailRange: number;

  constructor(
    private readonly mats: GladesWorksMaterials,
    private readonly tier: QualityTier,
    private readonly shadows: boolean,
    /** Wakes the kit's lazy timber sets once we build. */
    private readonly wake: () => void = () => {},
  ) {
    this.group.name = 'glades-works';
    this.group.visible = false;
    this.detailRange = DETAIL_RANGE[tier];
  }

  /** Builds when the camera first comes near; shows when in range; the fine timber only close up. */
  update(cameraX: number, cameraZ: number, cameraFar: number): void {
    const d = Math.hypot(cameraX - CENTRE.x, cameraZ - CENTRE.z) - SPAN;
    if (!this.built && d < BUILD_RANGE) this.build();
    this.group.visible = this.built && d < cameraFar * 0.8;
    if (!this.group.visible) return;
    for (const g of this.details) g.group.visible = Math.hypot(cameraX - g.x, cameraZ - g.z) - g.r < this.detailRange;
  }

  /** The works now, wherever the camera is (tests, screenshots). */
  buildNow(): void {
    if (!this.built) this.build();
  }

  setNight(night: number): void {
    this.glow.value = night;
  }

  private build(): void {
    this.built = true;
    this.wake();
    const fine = this.tier !== 'low';
    const parts = new Parts();
    const legs = boardwalkLegs();
    boardwalkParts(parts, legs, fine);
    towerParts(parts, fine);
    const station = stationParts(parts);
    // The dayboards' piles.
    const boards = dayboards();
    for (const b of boards) parts.add('piles', post(b.x, b.z, gladesBedY(b.x, b.z) - 0.8, WATER_LEVEL + 3.3, 0.13, 7), 'boards');
    // A sign post pair at the boardwalk's head on the mound, and at the dock's foot.
    const head = legs[0]!;
    const [hx, hz] = legPoint(head, 6, -BOARDWALK.width / 2 - 1.2);
    const signs: { x: number; z: number; y: number; yaw: number; tex: THREE.Texture | null; w: number; h: number }[] = [
      { x: hx, z: hz, y: groundAt(hx, hz) + 1.5, yaw: Math.atan2(head.dx, head.dz) + Math.PI, tex: signTexture([['SAWGRASS BOARDWALK', 72], ['Observation Tower  1.2 km loop', 44], ['Stay on the boardwalk · Alligators', 40]]), w: 2.0, h: 0.75 },
      { x: GLADE_DOCK.east + 1.6, z: GLADE_DOCK.north - 2.5, y: groundAt(GLADE_DOCK.east + 1.6, GLADE_DOCK.north - 2.5) + 1.4, yaw: 0, tex: signTexture([['RANGER STATION', 72], ['Sawgrass Island', 48], ['No wake · Idle speed in channel', 38]]), w: 2.0, h: 0.75 },
    ];
    for (const s of signs) {
      for (const side of [-1, 1]) {
        const [px, pz] = [s.x + Math.cos(s.yaw) * side * (s.w / 2 - 0.15), s.z - Math.sin(s.yaw) * side * (s.w / 2 - 0.15)];
        parts.add('frame', obox(px, (groundAt(px, pz) - 0.4 + s.y + s.h / 2) / 2, pz, 0.12, s.y + s.h / 2 - groundAt(px, pz) + 0.4, 0.12));
      }
    }
    // The dock's lamp posts at its head.
    const lampPosts: { x: number; y: number; z: number }[] = [];
    for (const lx of [GLADE_DOCK.west + 0.15, GLADE_DOCK.east - 0.15]) {
      const lz = GLADE_DOCK.south - 0.4;
      parts.add('frame', obox(lx, 1.6, lz, 0.14, 3.2, 0.14));
      parts.add('rust', obox(lx, 3.25, lz, 0.32, 0.12, 0.32));
      lampPosts.push({ x: lx, y: 3.12, z: lz });
    }

    // Materials: the kit's sets for the timber and roofs; the siding and trim share the deck's (tinted per vertex).
    // Galvanised roofing, weathered dull (the kit's painted metal mirrors the sky blue at this pitch).
    const tin = this.own(new THREE.MeshStandardNodeMaterial({ color: 0x8a8b86, metalness: 0.45, roughness: 0.58, vertexColors: true }));
    const byMat: Record<string, THREE.Material> = { wood: this.mats.deck, piles: this.mats.timber, paint: this.mats.deck, metal: tin };
    const add = (into: THREE.Group, which: string, shadow: boolean): void => {
      for (const [mat, g] of parts.take(which)) {
        this.owned.push(g);
        const mesh = new THREE.Mesh(g, byMat[mat]!);
        mesh.name = `glades-works-${which}-${mat}`;
        mesh.castShadow = shadow && this.shadows;
        mesh.receiveShadow = true;
        into.add(mesh);
      }
    };
    add(this.group, 'base', true);
    const tower = new THREE.Group();
    tower.name = 'glades-tower';
    add(tower, 'tower', true);
    this.group.add(tower);
    // The tower's braces and stairs read from afar: they go only past twice the range.
    this.details.push({ group: tower, x: TOWER.x, z: TOWER.z, r: this.detailRange });
    legs.forEach((l, k) => {
      const g = new THREE.Group();
      g.name = `glades-boardwalk-${k}`;
      add(g, `leg${k}`, false);
      this.group.add(g);
      const [mx, mz] = legPoint(l, l.len / 2, 0);
      this.details.push({ group: g, x: mx, z: mz, r: l.len / 2 });
    });
    const posts = new THREE.Group();
    posts.name = 'glades-dayboards';
    add(posts, 'boards', false);
    this.group.add(posts);

    // Glass: dark, a little glossy; warm light behind it at night.
    const glass = this.own(new THREE.MeshStandardNodeMaterial({ color: 0x1b2124, roughness: 0.12, metalness: 0.3 }));
    glass.emissiveNode = vec3(1, 0.72, 0.42).mul(this.glow).mul(0.5);
    const panes = new THREE.Mesh(this.own(station.windows), glass);
    panes.name = 'glades-station-glass';
    this.group.add(panes);

    // Lamp lenses: warm at night, dark by day (no lights: the shader glows).
    const lens = this.own(new THREE.MeshBasicNodeMaterial());
    lens.colorNode = vec3(0.16, 0.15, 0.13).add(vec3(1, 0.86, 0.62).mul(this.glow).mul(5));
    const lensGeoms: THREE.BufferGeometry[] = [];
    for (const l of [...station.lamps, ...lampPosts]) lensGeoms.push(tidy(obox(l.x, l.y, l.z, 0.2, 0.14, 0.2), [1, 1, 1]));
    const lenses = new THREE.Mesh(this.own(mergeGeometries(lensGeoms, false)!), lens);
    lenses.name = 'glades-lamps';
    this.group.add(lenses);
    // The tower's aviation light on its peak: red, at night only.
    const red = this.own(new THREE.MeshBasicNodeMaterial());
    red.colorNode = vec3(0.12, 0.02, 0.02).add(vec3(1, 0.04, 0.02).mul(this.glow).mul(4));
    const beacon = new THREE.Mesh(this.own(new THREE.SphereGeometry(0.14, 8, 6)), red);
    beacon.position.set(TOWER.x, towerPlatform() + TOWER.roof + 1.6 + 0.25, TOWER.z);
    beacon.name = 'glades-tower-beacon';
    this.group.add(beacon);

    // Dayboards: one quad each, cut from the atlas.
    const atlas = dayboardTexture(boards);
    if (atlas) this.owned.push(atlas);
    const faceMat = this.own(new THREE.MeshStandardNodeMaterial({ map: atlas, transparent: false, alphaTest: 0.5, roughness: 0.6, side: THREE.DoubleSide }));
    if (!atlas) faceMat.color.set(0x7a7a72);
    const faces: THREE.BufferGeometry[] = [];
    boards.forEach((b, i) => {
      const q = new THREE.PlaneGeometry(1.2, 1.2);
      const uvs = q.getAttribute('uv') as THREE.BufferAttribute;
      for (let k = 0; k < uvs.count; k++) uvs.setX(k, (i + uvs.getX(k)) / boards.length);
      q.rotateY(b.yaw);
      q.translate(b.x + Math.sin(b.yaw) * 0.15, WATER_LEVEL + 2.7, b.z + Math.cos(b.yaw) * 0.15);
      faces.push(q);
    });
    const dayFaces = new THREE.Mesh(this.own(mergeGeometries(faces, false)!), faceMat);
    for (const f of faces) f.dispose();
    dayFaces.name = 'glades-dayboard-faces';
    this.group.add(dayFaces);

    // Signs: a board each with its face.
    for (const s of [...signs, { ...station.sign, tex: signTexture([['SAWGRASS ISLAND', 84], ['RANGER STATION', 72]], 1024, 240), w: 2.4, h: 0.56 }]) {
      if (s.tex) this.owned.push(s.tex);
      const board = new THREE.Mesh(this.own(new THREE.BoxGeometry(s.w + 0.1, s.h + 0.1, 0.06)), this.own(new THREE.MeshStandardNodeMaterial({ color: 0x4a3828, roughness: 0.85 })));
      const face = new THREE.Mesh(this.own(new THREE.PlaneGeometry(s.w, s.h)), this.own(new THREE.MeshStandardNodeMaterial({ map: s.tex, color: s.tex ? 0xffffff : 0x5a4331, roughness: 0.8 })));
      face.position.z = 0.032;
      const back = face.clone();
      back.rotation.y = Math.PI;
      back.position.z = -0.032;
      const sign = new THREE.Group();
      sign.add(board, face, back);
      sign.position.set(s.x, s.y, s.z);
      sign.rotation.y = s.yaw;
      sign.name = 'glades-sign';
      board.castShadow = this.shadows;
      this.group.add(sign);
    }

    // The helipad.
    const padTex = helipadTexture();
    if (padTex) this.owned.push(padTex);
    const padMat = this.own(new THREE.MeshStandardNodeMaterial({ map: padTex, color: padTex ? 0xffffff : 0xbdb7ab, alphaTest: 0.5, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }));
    if (padTex) padMat.opacityNode = texture(padTex, uv()).a;
    else padMat.opacityNode = float(1);
    const pad = new THREE.Mesh(this.own(helipadGeometry()), padMat);
    pad.name = 'glades-helipad';
    pad.receiveShadow = true;
    this.group.add(pad);
    this.group.traverse((o) => {
      const g = (o as THREE.Mesh).geometry;
      if (g) this.triangles += (g.index ? g.index.count : g.getAttribute('position').count) / 3;
    });
  }

  private own<T extends { dispose(): void }>(d: T): T {
    this.owned.push(d);
    return d;
  }

  dispose(): void {
    for (const d of this.owned) d.dispose();
    this.owned.length = 0;
    this.group.removeFromParent();
  }
}
