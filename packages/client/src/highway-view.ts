import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { attribute, cameraFar, cameraPosition, color, exp, float, fract, mix, positionGeometry, select, smoothstep, texture, time, uniform, uv, vec3 } from 'three/tsl';
import { HAZE_DAY_COLOR, HAZE_NIGHT_COLOR } from './skyline';
import {
  ANCHOR_PIERS, CARRIAGEWAY, CROSSING_Z, EB_Z, girderDepth, HIGHWAY_EAST, HIGHWAY_PROFILE, HIGHWAY_WEST, HIGHWAY_WIDTH, ISLA_WEST_SHORE,
  PARAPET_END, PYLONS, VIADUCT_BARRIER, VIADUCT_BARRIER_WIDTH, WATER_LEVEL, WB_Z, HIGHWAY_EB, HIGHWAY_WB, hasBarrier, type Viaduct,
} from '@game/shared';
import { rampParts, rampProxyParts } from './ramp-geometry';

/**
 * The Isla Larga highway's structure (docs/PLAN.md, "Isla Larga fixed highway"): two carriageways on a concrete box
 * girder over hammerhead piers, F-shape parapets with a rail, median lamps, the cable-stayed main span (inverted-Y pylons
 * 185 m tall, a single plane of stays) and the signs. All code-built from the shared profile, no downloads.
 *
 * Near the camera it's drawn in 600 m cells, each one mesh for the road and one for the concrete and steel, shown within
 * the tier's near range. Past that a low-detail proxy of the whole crossing (about 2k triangles) takes over, squeezed in
 * past the far plane like the far shore (skyline.ts), so the bridge stands on the horizon from the city and never pops.
 */

const CELL = 600;
/** Frames every cell is drawn after the view is built (see HighwayView.warm). */
const WARM_FRAMES = 3;
/** The interchange's ramps' cells along x (m). */
const RAMP_CELL = 300;
/** Stations along the deck (m): the profile's vertical curves are 8.2 km, so a 12 m chord is a millimetre off. */
const STEP = 12;
/** The girder's cross-section: deck slab, cantilevers and the box under them (from each carriageway's edges in). */
const SLAB = 0.3;
const CANTILEVER = 2.5;
const BOX_INSET = 3.2;
/** Approach piers: where they stand along the crossing (60 m spans, a 90 m span over the airport spur, longer over the reef wall). */
export const PIER_XS: readonly number[] = (() => {
  const xs = [100, 160, 220, 310, 400, 460, 520, 580, 640, 730];
  for (let x = 790; x < ANCHOR_PIERS[0]; x += 60) xs.push(x);
  for (let x = ANCHOR_PIERS[1] + 60; x < ISLA_WEST_SHORE - 20; x += 60) xs.push(x);
  return xs;
})();
/** The lamps down the median, every 48 m. */
const LAMP_SPACING = 48;
const LAMP_HEIGHT = 12;
/** The pylons: where the legs stand out from the deck, the legs' join over it, and the top. */
const LEG_SPREAD = 17;
const PYLON_TOP = 185;
const STAYS_PER_SIDE = 22;

type Part = THREE.BufferGeometry;

/** Each carriageway's centre line and which way is outward (its outer edge's side, in z). */
const CARRIAGEWAYS = [
  { z: EB_Z, outer: 1 as const, viaduct: HIGHWAY_EB },
  { z: WB_Z, outer: -1 as const, viaduct: HIGHWAY_WB },
];

/** The stations split into runs where the carriageway has a barrier on `side`, each run's ends on the gap edges. */
function barrierRuns(xs: readonly number[], v: Viaduct, side: -1 | 1): number[][] {
  const cuts = v.gaps.filter((g) => g.side === side).flatMap((g) => [g.s0 + HIGHWAY_WEST, g.s1 + HIGHWAY_WEST]);
  const all = [...new Set([...xs, ...cuts.filter((x) => x > xs[0]! && x < xs.at(-1)!)])].sort((a, b) => a - b);
  const runs: number[][] = [];
  let run: number[] = [];
  for (let i = 0; i + 1 < all.length; i++) {
    const [a, b] = [all[i]!, all[i + 1]!];
    if (hasBarrier(v, side, (a + b) / 2 - HIGHWAY_WEST)) {
      if (!run.length) run.push(a);
      run.push(b);
    } else if (run.length) {
      runs.push(run);
      run = [];
    }
  }
  if (run.length) runs.push(run);
  return runs.filter((r) => r.length > 1);
}

/** Sweeps a strip (two cross-section points per station) along x at the carriageway's height: its own vertices, crisp edges. */
function strip(xs: readonly number[], at: (x: number) => [[number, number], [number, number]], baseZ: number): Part {
  const pos: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  xs.forEach((x, i) => {
    const h = HIGHWAY_PROFILE(x);
    const [[u0, y0], [u1, y1]] = at(x);
    pos.push(x, h + y0, baseZ + u0, x, h + y1, baseZ + u1);
    const across = Math.hypot(u1 - u0, y1 - y0);
    uv.push(x - HIGHWAY_WEST, 0, x - HIGHWAY_WEST, across);
    if (i > 0) {
      const a = (i - 1) * 2;
      index.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  orientOut(g, at(xs[0]!));
  g.computeVertexNormals();
  return g;
}

/** Winds a strip's faces to look away from its carriageway's girder axis (or up, for a level one). */
function orientOut(g: Part, section: [[number, number], [number, number]]): void {
  const [[u0, y0], [u1, y1]] = section;
  // The face normal of the first quad, by the winding (x forward): (0, du, -dy)·sign... compare with the outward wanted.
  const [du, dy] = [u1 - u0, y1 - y0];
  // With indices (a, a+2, a+1): edge1 = +x, edge2 = (0, dy, du): normal = edge1 × edge2 = (0, -du, dy).
  const n = [-du, dy];
  // Outward: away from the girder's centre (u 0, y -1), from the strip's midpoint.
  const [mu, my] = [(u0 + u1) / 2, (y0 + y1) / 2];
  const out = [my + 1, mu];
  if (n[0]! * out[0]! + n[1]! * out[1]! >= 0) return;
  const arr = g.getIndex()!.array as Uint16Array | Uint32Array;
  for (let k = 0; k < arr.length; k += 3) [arr[k + 1], arr[k + 2]] = [arr[k + 2]!, arr[k + 1]!];
}

/** An axis-aligned box from its centre and size. */
const box = (cx: number, cy: number, cz: number, sx: number, sy: number, sz: number): Part => metres(new THREE.BoxGeometry(sx, sy, sz).translate(cx, cy, cz));

/** A box of section w x d from point a to point b (pylon legs, stays, lamp arms). */
function strut(a: THREE.Vector3, b: THREE.Vector3, w: number, d: number): Part {
  const dir = b.clone().sub(a);
  const g = new THREE.BoxGeometry(w, dir.length(), d);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return metres(g);
}

/** UVs in world metres on each face's two largest axes, so the concrete's texture keeps one scale on every box. */
function metres(g: Part): Part {
  const p = g.getAttribute('position');
  const n = g.getAttribute('normal');
  const uv = g.getAttribute('uv');
  for (let i = 0; i < p.count; i++) {
    const [ax, ay, az] = [Math.abs(n.getX(i)), Math.abs(n.getY(i)), Math.abs(n.getZ(i))];
    if (ay >= ax && ay >= az) uv.setXY(i, p.getX(i), p.getZ(i));
    else if (ax >= az) uv.setXY(i, p.getZ(i), p.getY(i));
    else uv.setXY(i, p.getX(i), p.getY(i));
  }
  return g;
}

/** How far a chord between stations may sag off the true profile (m): under the tyres' own give, and unseen. */
const SAG = 0.03;

/**
 * Stations from x0 to x1, ending exactly on both: every STEP where the profile bends, fewer along its straight grades
 * (a chord kept within SAG of the profile), and always at the girder's change of depth and the parapets' end.
 */
function stations(x0: number, x1: number, step = STEP, sag = SAG): number[] {
  const n = Math.max(1, Math.ceil((x1 - x0) / step));
  const fine: number[] = [];
  for (let i = 0; i <= n; i++) fine.push(x0 + ((x1 - x0) * i) / n);
  const breaks = [...ANCHOR_PIERS, PARAPET_END].filter((b) => b > x0 && b < x1).sort((a, b) => a - b);
  // Split at the breaks, and simplify each run on its own (Douglas-Peucker on the deck's height).
  const runs: number[][] = [[]];
  for (const x of fine) {
    while (breaks.length && x > breaks[0]!) {
      const b = breaks.shift()!;
      // The girder deepens over the main span: a step at its anchor piers, not a taper along the run before.
      runs[runs.length - 1]!.push((ANCHOR_PIERS as readonly number[]).includes(b) ? b - 0.05 : b);
      runs.push([b]);
    }
    runs[runs.length - 1]!.push(x);
  }
  const out: number[] = [];
  const keep = (xs: number[], a: number, b: number, into: Set<number>): void => {
    const [xa, xb] = [xs[a]!, xs[b]!];
    const [ha, hb] = [HIGHWAY_PROFILE(xa), HIGHWAY_PROFILE(xb)];
    let worst = -1;
    let at = -1;
    for (let i = a + 1; i < b; i++) {
      const t = (xs[i]! - xa) / (xb - xa);
      const off = Math.abs(HIGHWAY_PROFILE(xs[i]!) - (ha + (hb - ha) * t));
      if (off > worst) [worst, at] = [off, i];
    }
    if (worst > sag) {
      into.add(at);
      keep(xs, a, at, into);
      keep(xs, at, b, into);
    }
  };
  for (const run of runs) {
    const xs = [...new Set(run)];
    if (xs.length < 2) continue;
    const kept = new Set([0, xs.length - 1]);
    keep(xs, 0, xs.length - 1, kept);
    for (const i of [...kept].sort((a, b) => a - b)) if (out[out.length - 1] !== xs[i]) out.push(xs[i]!);
  }
  return out;
}

/** The road surface of both carriageways over x0..x1, inside the parapets. */
export function roadParts(x0: number, x1: number): Part[] {
  const xs = stations(x0, x1);
  const half = CARRIAGEWAY / 2;
  return CARRIAGEWAYS.map(({ z }) => strip(xs, (x) => {
    const inset = x < PARAPET_END ? VIADUCT_BARRIER_WIDTH : 0;
    return [[-half + inset, 0], [half - inset, 0]];
  }, z));
}

/** The girder, parapets and rails of both carriageways over x0..x1. */
export function deckParts(x0: number, x1: number): Part[] {
  const parts: Part[] = [];
  const half = CARRIAGEWAY / 2;
  const xs = stations(x0, x1);
  for (const { z, outer, viaduct } of CARRIAGEWAYS) {
    // The girder: slab edges, cantilever soffits, the box's webs and floor.
    const section = (x: number): [number, number][] => {
      const d = girderDepth(x);
      return [[-half, 0], [-half, -SLAB], [-half + CANTILEVER, -SLAB - 0.05], [-half + BOX_INSET, -d], [half - BOX_INSET, -d], [half - CANTILEVER, -SLAB - 0.05], [half, -SLAB], [half, 0]];
    };
    for (let k = 0; k + 1 < 8; k++) parts.push(strip(xs, (x) => { const s = section(x); return [s[k]!, s[k + 1]!]; }, z));
    // Parapets (F-shape, 1.1 m) both sides while the road is up on structure, and a steel rail on the outer one.
    const px1 = Math.min(x1, PARAPET_END);
    if (px1 - x0 > 1) {
      const pxs = stations(x0, px1);
      for (const side of [-1, 1] as const) {
        const e = side * half;
        const w = VIADUCT_BARRIER_WIDTH;
        const f: [number, number][] = [[e - side * w, 0], [e - side * (w - 0.12), 0.33], [e - side * 0.18, VIADUCT_BARRIER], [e, VIADUCT_BARRIER], [e, 0]];
        // Open where a ramp runs alongside (the carriageway's barrier gaps; its points run west to east, so side is z's sign).
        for (const run of barrierRuns(pxs, viaduct, side)) {
          for (let k = 0; k + 1 < f.length; k++) parts.push(strip(run, () => [f[k]!, f[k + 1]!], z));
          if (side === outer) {
            const r = e - side * 0.1;
            const rail: [number, number][] = [[r - 0.05, VIADUCT_BARRIER + 0.12], [r + 0.05, VIADUCT_BARRIER + 0.12], [r + 0.05, VIADUCT_BARRIER + 0.24], [r - 0.05, VIADUCT_BARRIER + 0.24]];
            for (let k = 0; k < 4; k++) parts.push(strip(run, () => [rail[k]!, rail[(k + 1) % 4]!], z));
          }
        }
      }
    }
  }
  return parts;
}

/** Piers standing in x0..x1: a column under the median and a hammerhead cap under both girders. */
export function pierParts(x0: number, x1: number, seabed: (x: number, z: number) => number): Part[] {
  const parts: Part[] = [];
  for (const x of [...PIER_XS, ...ANCHOR_PIERS]) {
    if (x < x0 || x >= x1) continue;
    const anchor = (ANCHOR_PIERS as readonly number[]).includes(x);
    const top = HIGHWAY_PROFILE(x) - girderDepth(x);
    const capDepth = anchor ? 3 : 2;
    const capBottom = top - capDepth;
    const foot = Math.min(seabed(x, CROSSING_Z), WATER_LEVEL - 1);
    if (capBottom < WATER_LEVEL + 0.5) continue;
    parts.push(box(x, top - capDepth / 2, CROSSING_Z, anchor ? 5 : 3.5, capDepth, HIGHWAY_WIDTH - 2));
    parts.push(box(x, (foot + capBottom) / 2, CROSSING_Z, anchor ? 4.5 : 3, capBottom - foot, anchor ? 9 : 6));
  }
  return parts;
}

/** A pylon at x: pile cap, two legs out past the deck's edges joining over it, the column, a cross beam under the deck. */
export function pylonParts(x: number, detail: boolean): Part[] {
  const h = HIGHWAY_PROFILE(x);
  const join = h + 32;
  const base = WATER_LEVEL + 3;
  const leg = detail ? 4.2 : 3.8;
  const capFoot = detail ? WATER_LEVEL - 4 : WATER_LEVEL - 0.2;
  const parts: Part[] = [
    // The far proxy's stops at the waterline (see proxyParts).
    box(x, (capFoot + base) / 2, CROSSING_Z, 26, base - capFoot, 50),
    strut(new THREE.Vector3(x, base, CROSSING_Z - LEG_SPREAD), new THREE.Vector3(x, join, CROSSING_Z - 1.5), leg, leg),
    strut(new THREE.Vector3(x, base, CROSSING_Z + LEG_SPREAD), new THREE.Vector3(x, join, CROSSING_Z + 1.5), leg, leg),
    box(x, (join + PYLON_TOP) / 2, CROSSING_Z, detail ? 5 : 4.6, PYLON_TOP - join, detail ? 3.4 : 3),
    box(x, h - girderDepth(x) - 1.5, CROSSING_Z, 5, 3, 2 * LEG_SPREAD - 4),
  ];
  // The stays: a single plane in the median, a semi-fan each way from the column's top 55 m down to deck anchors.
  const n = detail ? STAYS_PER_SIDE : 6;
  for (const side of [-1, 1]) {
    for (let k = 0; k < n; k++) {
      const t = k / (n - 1);
      const ax = x + side * (24 + t * 172);
      const deck = new THREE.Vector3(ax, HIGHWAY_PROFILE(ax) + 1.2, CROSSING_Z);
      const tower = new THREE.Vector3(x + side * 1.2, PYLON_TOP - 55 + t * 50, CROSSING_Z);
      parts.push(strut(deck, tower, detail ? 0.22 : 0.5, detail ? 0.22 : 0.5));
    }
  }
  return parts;
}

/** Where the median lamps stand (x), every LAMP_SPACING, but not across the cable-stayed span (the stays are there). */
export function lampXs(): number[] {
  const xs: number[] = [];
  for (let x = HIGHWAY_WEST + 20; x < PARAPET_END; x += LAMP_SPACING) if (!(x > ANCHOR_PIERS[0] - 10 && x < ANCHOR_PIERS[1] + 10)) xs.push(x);
  return xs;
}

/** Median lamps in x0..x1: a pole in the gap between the carriageways, an arm and head over each. */
export function lampParts(x0: number, x1: number): Part[] {
  const parts: Part[] = [];
  for (const x of lampXs()) {
    if (x < x0 || x >= x1) continue;
    const h = HIGHWAY_PROFILE(x);
    parts.push(box(x, h + LAMP_HEIGHT / 2, CROSSING_Z, 0.28, LAMP_HEIGHT, 0.28));
    for (const side of [-1, 1]) {
      const top = new THREE.Vector3(x, h + LAMP_HEIGHT, CROSSING_Z);
      const end = new THREE.Vector3(x, h + LAMP_HEIGHT + 0.3, CROSSING_Z + side * 3.2);
      parts.push(strut(top, end, 0.12, 0.12));
      parts.push(box(x, h + LAMP_HEIGHT + 0.2, CROSSING_Z + side * 3.5, 0.45, 0.16, 0.9));
    }
  }
  return parts;
}

/** A sign's place and which picture on the sheet it shows. */
interface SignSpot {
  x: number;
  z: number;
  /** Faces traffic coming this way along x (+1 eastbound: the face looks west). */
  facing: 1 | -1;
  kind: 'limit' | 'isla' | 'mainland' | 'airport';
  /** Overhead on a gantry over the carriageway, or on a post on the shoulder. */
  overhead: boolean;
}

/** The signs: 65 mph limits after each end and at mid-span, and green guide signs on gantries near each end. */
export const SIGNS: readonly SignSpot[] = [
  { x: 130, z: EB_Z + CARRIAGEWAY / 2 - 1.2, facing: 1, kind: 'limit', overhead: false },
  { x: 3300, z: EB_Z + CARRIAGEWAY / 2 - 1.2, facing: 1, kind: 'limit', overhead: false },
  { x: 4540, z: WB_Z - CARRIAGEWAY / 2 + 1.2, facing: -1, kind: 'limit', overhead: false },
  { x: 1600, z: WB_Z - CARRIAGEWAY / 2 + 1.2, facing: -1, kind: 'limit', overhead: false },
  // Exit 1 for the airport, a gantry before each exit, and Isla Larga straight on once past it.
  { x: 170, z: EB_Z, facing: 1, kind: 'airport', overhead: true },
  { x: 1040, z: WB_Z, facing: -1, kind: 'airport', overhead: true },
  { x: 480, z: EB_Z, facing: 1, kind: 'isla', overhead: true },
  { x: 4420, z: WB_Z, facing: -1, kind: 'mainland', overhead: true },
];

/** Where each picture sits on the sheet (u0, v0, u1, v1) and its size in the world (m). */
const SHEET: Record<SignSpot['kind'], { uv: [number, number, number, number]; w: number; h: number }> = {
  limit: { uv: [0, 0, 0.25, 320 / 768], w: 1.2, h: 1.5 },
  isla: { uv: [0.25, 0, 1, 1 / 3], w: 9, h: 3 },
  mainland: { uv: [0.25, 1 / 3, 1, 2 / 3], w: 9, h: 3 },
  airport: { uv: [0.25, 2 / 3, 1, 1], w: 9, h: 3 },
};

/** The sign faces, drawn once on a canvas: US-style (MUTCD) speed limit, and green guide signs with arrows. */
function signSheet(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 768;
  const g = typeof c.getContext === 'function' ? c.getContext('2d') : null;
  if (!g) return null;
  // Speed limit: white, black border and text, 256 x 320.
  g.fillStyle = '#f4f4ef';
  g.fillRect(0, 0, 256, 320);
  g.strokeStyle = '#111';
  g.lineWidth = 10;
  g.strokeRect(12, 12, 232, 296);
  g.fillStyle = '#111';
  g.textAlign = 'center';
  g.font = '700 46px "Arial Narrow", Arial, sans-serif';
  g.fillText('SPEED', 128, 80);
  g.fillText('LIMIT', 128, 132);
  g.font = '700 132px "Arial Narrow", Arial, sans-serif';
  g.fillText('65', 128, 270);
  // Guide signs: green, white border, white lettering and an up arrow.
  const guide = (y: number, lines: string[], exit = false) => {
    g.fillStyle = '#0b6b3a';
    g.fillRect(256, y, 768, 256);
    g.strokeStyle = '#f4f4ef';
    g.lineWidth = 8;
    g.strokeRect(268, y + 12, 744, 232);
    g.fillStyle = '#f4f4ef';
    g.textAlign = 'left';
    g.font = '600 64px "Arial Narrow", Arial, sans-serif';
    lines.forEach((t, i) => g.fillText(t, 300, y + 110 + i * 78));
    // Arrow at the right: up for straight on, up and to the right for an exit.
    g.save();
    g.translate(930, y + 128);
    if (exit) g.rotate(Math.PI / 4);
    g.beginPath();
    g.moveTo(0, -88);
    g.lineTo(44, -18);
    g.lineTo(16, -18);
    g.lineTo(16, 88);
    g.lineTo(-16, 88);
    g.lineTo(-16, -18);
    g.lineTo(-44, -18);
    g.closePath();
    g.fill();
    g.restore();
  };
  guide(0, ['Isla Larga', 'Straight on']);
  guide(256, ['Mainland', 'Downtown']);
  guide(512, ['Airport', 'Exit 1, right lane'], true);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** The signs' faces (on the sheet) and their posts and gantries (concrete and steel). */
export function signParts(x0: number, x1: number): { faces: Part[]; frames: Part[] } {
  const faces: Part[] = [];
  const frames: Part[] = [];
  for (const s of SIGNS) {
    if (s.x < x0 || s.x >= x1) continue;
    const h = HIGHWAY_PROFILE(s.x);
    const sheet = SHEET[s.kind];
    const y = s.overhead ? h + 6.2 + sheet.h / 2 : h + 2.1 + sheet.h / 2;
    const face = new THREE.PlaneGeometry(sheet.w, sheet.h);
    const [u0, v0, u1, v1] = sheet.uv;
    const uv = face.getAttribute('uv');
    // PlaneGeometry's corners: (0,1) (1,1) (0,0) (1,0) in uv; the sheet's v runs down from the top.
    uv.setXY(0, u0, 1 - v0);
    uv.setXY(1, u1, 1 - v0);
    uv.setXY(2, u0, 1 - v1);
    uv.setXY(3, u1, 1 - v1);
    // Faces -x for eastbound traffic (they come from the west), +x for westbound.
    face.rotateY(s.facing > 0 ? -Math.PI / 2 : Math.PI / 2);
    face.translate(s.x - s.facing * 0.06, y, s.z);
    faces.push(face);
    // The back of the panel, and what holds it up.
    frames.push(box(s.x + s.facing * 0.02, y, s.z, 0.08, sheet.h, sheet.w));
    if (s.overhead) {
      const half = CARRIAGEWAY / 2 - 0.3;
      for (const side of [-1, 1]) frames.push(box(s.x + s.facing * 0.4, h + 4.6, s.z + side * half, 0.35, 9.2, 0.35));
      frames.push(box(s.x + s.facing * 0.4, h + 6.0, s.z, 0.5, 0.6, CARRIAGEWAY - 0.4));
    } else {
      frames.push(box(s.x + s.facing * 0.04, h + 1.6, s.z, 0.12, 3.2, 0.12));
    }
  }
  return { faces, frames };
}

/** The far proxy: the whole crossing in a couple of thousand triangles (deck boxes, piers, pylons, a few stays). */
export function proxyParts(): Part[] {
  const parts: Part[] = [];
  // Seen from kilometres off, a chord may sag a few decimetres: one box per straight grade.
  const xs = stations(HIGHWAY_WEST, HIGHWAY_EAST, 100, 0.3);
  for (let i = 0; i + 1 < xs.length; i++) {
    const [x, xe] = [xs[i]!, xs[i + 1]!];
    if (xe - x < 1) continue;
    const [h0, h1] = [HIGHWAY_PROFILE(x), HIGHWAY_PROFILE(xe)];
    const d = girderDepth((x + xe) / 2);
    // A little inside the near cells' deck, so where both draw the near one wins.
    const a = new THREE.Vector3(x, (h0 - d / 2) - 0.1, CROSSING_Z);
    const b = new THREE.Vector3(xe, (h1 - d / 2) - 0.1, CROSSING_Z);
    const len = a.distanceTo(b);
    const g = new THREE.BoxGeometry(len, d - 0.2, HIGHWAY_WIDTH - 0.4);
    g.rotateZ(Math.atan2(h1 - h0, xe - x));
    g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, CROSSING_Z);
    parts.push(metres(g));
  }
  for (const x of [...PIER_XS, ...ANCHOR_PIERS]) {
    const top = HIGHWAY_PROFILE(x) - girderDepth(x) - 0.1;
    // Only to the waterline: drawn nearer than the far sea (squeeze), anything under water would show through it.
    const foot = WATER_LEVEL - 0.2;
    if (top - 2 < WATER_LEVEL + 0.5) continue;
    parts.push(box(x, (foot + top) / 2, CROSSING_Z, 2.8, top - foot, 5.6));
  }
  for (const x of PYLONS) parts.push(...pylonParts(x, false));
  return parts;
}

/**
 * The squeeze past the far plane (skyline.ts): each vertex drawn in along its sight line, so the picture is the same and
 * only the depth changes. Everything nearer than 80 % of the far plane is untouched.
 */
function squeeze(m: THREE.NodeMaterial, at: THREE.Node<"vec3"> = positionGeometry): void {
  const toVertex = at.sub(cameraPosition).length().max(1);
  const from = cameraFar.mul(0.8);
  const span = cameraFar.mul(0.17);
  const squeezed = from.add(span.mul(float(1).sub(exp(toVertex.sub(from).div(span).negate()))));
  // Squeezed a few per cent nearer again than the skyline's sea: the sea's cells are big (900 m on Low), and drawn in
  // corner by corner their middles bow towards the camera by metres, enough to hide a deck squeezed to the same depth.
  // Along the sight line, so the picture doesn't move.
  const k = select(toVertex.lessThan(from), float(1), squeezed.mul(0.96).div(toVertex));
  m.positionNode = cameraPosition.add(at.sub(cameraPosition).mul(k));
}

/** The pool of light each median lamp throws on its carriageway at night (m across), and how far out from the median. */
const POOL_SIZE = 16;
const POOL_OUT = 6;

/** A soft round pool of light (additive), as base-view's floodlit concrete. */
function poolTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = typeof c.getContext === 'function' ? c.getContext('2d') : null;
  if (!g) return null;
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  // Sodium-ish warm white, as the city's street lamps.
  r.addColorStop(0, 'rgba(255,226,180,1)');
  r.addColorStop(0.4, 'rgba(255,214,160,0.5)');
  r.addColorStop(1, 'rgba(255,206,150,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** The red aviation lights: on each pylon's top, and on both faces where the legs join (each a small octahedron). */
export function aviationLightParts(): Part[] {
  const parts: Part[] = [];
  const at = (x: number, y: number, z: number) => {
    const g = new THREE.OctahedronGeometry(0.9, 0).translate(x, y, z);
    g.deleteAttribute('normal');
    g.deleteAttribute('uv');
    const n = g.getAttribute('position').count;
    g.setAttribute('centre', new THREE.Float32BufferAttribute(Array.from({ length: n }, () => [x, y, z]).flat(), 3));
    parts.push(g);
  };
  for (const x of PYLONS) {
    at(x, PYLON_TOP + 0.9, CROSSING_Z);
    for (const side of [-1, 1]) at(x + side * 2.6, HIGHWAY_PROFILE(x) + 32 + 6, CROSSING_Z);
  }
  return parts;
}

export interface HighwayMaterials {
  asphalt: THREE.Material;
  concrete: THREE.Material;
}

/** Near-detail range by tier: the cells within it are drawn in full; the proxy draws beyond (m). */
export const NEAR_RANGE = { low: 300, medium: 450, high: 650 } as const;

export class HighwayView {
  readonly group = new THREE.Group();
  private readonly cells: { x0: number; x1: number; z0: number; z1: number; group: THREE.Group }[] = [];
  private readonly geometries: Part[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly textures: THREE.Texture[] = [];
  private readonly nearCut = uniform(0);
  /**
   * Updates left that draw every cell: each one's buffers go up to the GPU with the first frames, not when the camera
   * first nears it minutes in (a hitch, and what the soak would read as growth), as the street furniture does.
   */
  private warm = WARM_FRAMES;
  private readonly haze = uniform(HAZE_DAY_COLOR.clone());
  /** Night: lamp lenses, light pools on the deck, the signs' glow and the pylons' aviation lights. */
  private readonly lampGlow = uniform(0);
  private readonly signGlow = uniform(0);
  private readonly night: THREE.Object3D[] = [];
  private poolMaterial: THREE.MeshBasicNodeMaterial | null = null;
  /** Triangles in the far proxy (for the perf report). */
  readonly proxyTriangles: number;

  /**
   * `ramps`: the interchange's ramps (drawn in the cells their stretches fall in), `under(x, z, h)`: whether a road runs
   * under h there (no ramp column stands through it).
   */
  constructor(
    materials: HighwayMaterials,
    seabed: (x: number, z: number) => number,
    private readonly near: number,
    ramps: readonly Viaduct[] = [],
    under: (x: number, z: number, h: number) => boolean = () => false,
  ) {
    this.group.name = 'highway';
    // The road over the last metres on Isla Larga lies on the boulevard's asphalt: offset so it wins.
    const road = (materials.asphalt as THREE.MeshStandardNodeMaterial).clone();
    Object.assign(road, { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 });
    road.name = 'highway-road';
    const sheet = signSheet();
    const signs = new THREE.MeshStandardNodeMaterial({ roughness: 0.55, metalness: 0, side: THREE.DoubleSide });
    if (sheet) {
      signs.map = sheet;
      this.textures.push(sheet);
    }
    // At night the faces stand out a little in the dark (retroreflective sheeting in headlights, which we don't cast).
    if (sheet) signs.emissiveNode = texture(sheet, uv()).rgb.mul(this.signGlow);
    signs.name = 'highway-signs';
    this.materials.push(road, signs);

    const addCell = (name: string, x0: number, x1: number, z0: number, z1: number, meshes: [Part[], THREE.Material, string, boolean][]) => {
      const group = new THREE.Group();
      group.name = name;
      for (const [parts, material, part, receive] of meshes) {
        if (!parts.length) continue;
        const merged = mergeGeometries(parts);
        for (const p of parts) p.dispose();
        this.geometries.push(merged);
        const mesh = new THREE.Mesh(merged, material);
        mesh.name = part;
        mesh.receiveShadow = receive;
        group.add(mesh);
      }
      if (!group.children.length) return;
      this.cells.push({ x0, x1, z0, z1, group });
      this.group.add(group);
    };
    for (let x0 = HIGHWAY_WEST; x0 < HIGHWAY_EAST; x0 += CELL) {
      const x1 = Math.min(HIGHWAY_EAST, x0 + CELL);
      const { faces, frames } = signParts(x0, x1);
      const pylons = PYLONS.filter((x) => x >= x0 && x < x1).flatMap((x) => pylonParts(x, true));
      addCell(`highway-${x0}`, x0, x1, CROSSING_Z - HIGHWAY_WIDTH / 2, CROSSING_Z + HIGHWAY_WIDTH / 2, [
        [roadParts(x0, x1), road, 'road', true],
        [[...deckParts(x0, x1), ...pierParts(x0, x1, seabed), ...lampParts(x0, x1), ...pylons, ...frames], materials.concrete, 'structure', true],
        [faces, signs, 'signs', false],
      ]);
    }
    // The ramps in cells of their own, by their own plan extent: on Low they stay with the proxy until the camera nears
    // the interchange, rather than riding in with the highway's first cell (in view of the spawn).
    if (ramps.length) {
      const xs = ramps.flatMap((v) => v.points.map((p) => p.x));
      for (let x0 = Math.floor(Math.min(...xs) / RAMP_CELL) * RAMP_CELL; x0 <= Math.max(...xs); x0 += RAMP_CELL) {
        const x1 = x0 + RAMP_CELL;
        const here = ramps.map((v) => rampParts(v, x0, x1, seabed, under));
        let [z0, z1] = [Infinity, -Infinity];
        for (const v of ramps) for (const p of v.points) if (p.x >= x0 && p.x < x1) [z0, z1] = [Math.min(z0, p.z - v.width / 2), Math.max(z1, p.z + v.width / 2)];
        if (z0 > z1) continue;
        addCell(`highway-ramps-${x0}`, x0, x1, z0, z1, [
          [here.flatMap((r) => r.road), road, 'road', true],
          [here.flatMap((r) => r.structure), materials.concrete, 'structure', true],
        ]);
      }
    }

    // The far proxy: one mesh, squeezed past the far plane, cut out where the near cells draw.
    const proxy = mergeGeometries([...proxyParts(), ...ramps.flatMap(rampProxyParts)]);
    this.geometries.push(proxy);
    this.proxyTriangles = proxy.index!.count / 3;
    const far = new THREE.MeshStandardNodeMaterial({ roughness: 0.85, metalness: 0 });
    squeeze(far);
    // The skyline's aerial perspective (skyline.ts), from the true distance, so it melts into the haze with the far shore.
    const trueDist = positionGeometry.sub(cameraPosition).length();
    const amount = float(0.04).add(smoothstep(float(250), float(3000), trueDist).mul(0.62));
    far.colorNode = mix(color(0xbdb9b0), this.haze, amount);
    far.emissiveNode = this.haze.mul(amount).mul(0.35);
    // Inside the near range the cells draw: there the proxy is cut away (by plan distance from the camera). Measured on
    // the vertex's own place, not the squeezed one (positionWorld), which past the far plane is always nearer than the cut.
    const plan = positionGeometry.xz.sub(cameraPosition.xz).length();
    far.alphaTest = 0.5;
    far.opacityNode = select(plan.lessThan(this.nearCut), float(0), float(1));
    far.name = 'highway-far';
    this.materials.push(far);
    const proxyMesh = new THREE.Mesh(proxy, far);
    proxyMesh.name = 'highway-far';
    proxyMesh.frustumCulled = false;
    this.group.add(proxyMesh);
    this.addNight();
  }

  /** The night's meshes, hidden by day (no draws): lamp lenses, the pools under them, and the aviation lights. */
  private addNight(): void {
    const xs = lampXs();
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const one = new THREE.Vector3(1, 1, 1);
    const slope = (x: number) => Math.atan2(HIGHWAY_PROFILE(x + 1) - HIGHWAY_PROFILE(x - 1), 2);

    // A lens facing down under each head: warm white, bright enough to read as lit.
    const lensGeom = new THREE.PlaneGeometry(0.36, 0.8).rotateX(Math.PI / 2);
    const lensMat = new THREE.MeshBasicNodeMaterial();
    lensMat.colorNode = vec3(1, 0.9, 0.72).mul(this.lampGlow);
    lensMat.name = 'highway-lamp-lens';
    const lenses = new THREE.InstancedMesh(lensGeom, lensMat, xs.length * 2);
    // Pools on the road below each head, tilted to the grade.
    const poolMap = poolTexture();
    const poolGeom = new THREE.PlaneGeometry(POOL_SIZE, POOL_SIZE).rotateX(-Math.PI / 2);
    const poolMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -12 });
    if (poolMap) {
      poolMat.map = poolMap;
      this.textures.push(poolMap);
    }
    poolMat.name = 'highway-light-pools';
    this.poolMaterial = poolMat;
    const pools = new THREE.InstancedMesh(poolGeom, poolMat, xs.length * 2);
    let i = 0;
    for (const x of xs) {
      const h = HIGHWAY_PROFILE(x);
      q.setFromAxisAngle(new THREE.Vector3(0, 0, 1), slope(x));
      for (const side of [-1, 1]) {
        lenses.setMatrixAt(i, m.compose(new THREE.Vector3(x, h + LAMP_HEIGHT + 0.11, CROSSING_Z + side * 3.5), q, one));
        pools.setMatrixAt(i, m.compose(new THREE.Vector3(x, h + 0.04, CROSSING_Z + side * POOL_OUT), q, one));
        i++;
      }
    }
    for (const mesh of [lenses, pools]) {
      mesh.computeBoundingSphere();
      mesh.receiveShadow = false;
      mesh.castShadow = false;
    }
    lenses.name = 'highway-lamp-lenses';
    pools.name = 'highway-light-pools';
    this.geometries.push(lensGeom, poolGeom);
    this.materials.push(lensMat, poolMat);

    // Aviation lights: seen from across the bay, so squeezed past the far plane like the proxy, and grown with distance
    // to stay a few pixels. Steady-burning red (FAA L-810 style) on the legs, the tops flashing 0.5 s in every 2 s.
    const avGeom = mergeGeometries(aviationLightParts());
    const centre = attribute('centre', 'vec3');
    const dist = centre.sub(cameraPosition).length();
    const grown = centre.add(positionGeometry.sub(centre).mul(dist.div(400).max(1)));
    const avMat = new THREE.MeshBasicNodeMaterial();
    squeeze(avMat, grown);
    const top = centre.y.greaterThan(PYLON_TOP);
    const on = select(top, select(fract(time.mul(0.5)).lessThan(0.25), float(1), float(0.04)), float(1));
    // Deep red, and not so bright that the red channel's clip (or the tone map) whitens it to pink.
    avMat.colorNode = vec3(1, 0.025, 0.012).mul(this.lampGlow).mul(0.4).mul(on);
    avMat.name = 'highway-aviation-lights';
    const aviation = new THREE.Mesh(avGeom, avMat);
    aviation.name = 'highway-aviation-lights';
    aviation.frustumCulled = false;
    this.geometries.push(avGeom);
    this.materials.push(avMat);

    for (const o of [lenses, pools, aviation]) {
      o.visible = false;
      this.night.push(o);
      this.group.add(o);
    }
  }

  /** Once a frame: near cells on within range of the camera, the proxy cut back to match. */
  update(cameraX: number, cameraZ: number): void {
    if (this.warm > 0) {
      this.warm--;
      for (const c of this.cells) c.group.visible = true;
      this.nearCut.value = 1e9;
      return;
    }
    let cut = Infinity;
    for (const c of this.cells) {
      const dx = cameraX < c.x0 ? c.x0 - cameraX : cameraX > c.x1 ? cameraX - c.x1 : 0;
      const dz = cameraZ < c.z0 ? c.z0 - cameraZ : cameraZ > c.z1 ? cameraZ - c.z1 : 0;
      const d = Math.hypot(dx, dz);
      c.group.visible = d < this.near;
      // The proxy may draw only past every visible cell's far end: cut it at the nearest invisible cell.
      if (!c.group.visible) cut = Math.min(cut, d);
    }
    this.nearCut.value = Number.isFinite(cut) ? Math.max(0, cut - 1) : 1e9;
  }

  /** The haze follows the skyline's from day to night; after dusk the lamps, pools, signs and aviation lights come on. */
  setNight(night: number): void {
    this.haze.value.copy(HAZE_DAY_COLOR).lerp(HAZE_NIGHT_COLOR, night);
    this.lampGlow.value = night * 6;
    this.signGlow.value = night * 0.35;
    if (this.poolMaterial) this.poolMaterial.opacity = night * 0.42;
    for (const o of this.night) o.visible = night > 0.05;
  }

  /** Near cells drawn now (tests and the perf report). */
  visibleCells(): number {
    return this.cells.filter((c) => c.group.visible).length;
  }

  dispose(): void {
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    for (const t of this.textures) t.dispose();
    this.group.removeFromParent();
  }
}
