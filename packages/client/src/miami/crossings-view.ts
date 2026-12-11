import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  bedY, crossingBoxes, GIRDER_DEPTH, hasBarrier, miamiCrossings, VIADUCT_BARRIER, VIADUCT_BARRIER_WIDTH, WATER_LEVEL,
  type CrossingBox, type CrossingsData, type Land, type MiamiCrossing,
} from '@game/shared';
import CROSSINGS from '../../../../assets/miami/crossings.json';

/**
 * Miami's crossings drawn (docs/MIAMI-ISLAND.md, MI4): the causeways' and bridges' roads, decks, barriers, piers and the
 * causeway fill, swept along the viaducts that shared/world/miami/crossings.ts builds from assets/miami/crossings.json.
 * Part of the lazy Miami chunk (this module and its JSON are only imported with miami-view.ts). Merged per material
 * per CELL-metre square, so a view down one causeway draws a few meshes, and each square can be culled.
 */

type Part = THREE.BufferGeometry;

/** Merge squares (m). */
const CELL = 1200;
/** A grassed verge each side of the road on causeway fill (m), before the bank falls to the water. */
export const FILL_VERGE = 4;
/** The fill's bank: run per metre of fall. */
const BANK_RUN = 2.2;
/** Riprap stands this far above the water line (m); grass above it. */
const RIPRAP_TOP = 0.6;

let cached: { lands: readonly Land[]; crossings: MiamiCrossing[] } | null = null;

/** The crossings over these lands (worked out once per layout: the prediction world and the view share them). */
export function crossingsFor(lands: readonly Land[]): MiamiCrossing[] {
  if (cached?.lands !== lands) cached = { lands, crossings: miamiCrossings(CROSSINGS as unknown as CrossingsData, lands) };
  return cached.crossings;
}

/** The boxes under them (colliders for the client's prediction world). */
export function crossingBoxesFor(lands: readonly Land[]): CrossingBox[] {
  return crossingsFor(lands).flatMap((c) => crossingBoxes(c, lands));
}

interface Station {
  x: number;
  z: number;
  h: number;
  s: number;
  /** Unit right of travel, averaged with the neighbours so sections meet without a crack. */
  rx: number;
  rz: number;
}

/** The viaduct's points thinned to those a chord can't stand in for within `tol` m (plan and height). */
function stationsOf(m: MiamiCrossing, tol: number): Station[] {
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

/** A quad strip along the stations between two section points (u right of the centreline, y over the road). */
function sweep(st: readonly Station[], a: readonly [number, number], b: readonly [number, number], yOf?: (q: Station, u: number, y: number) => number): Part {
  const pos: number[] = [];
  const uv: number[] = [];
  const width = Math.hypot(b[0] - a[0], b[1] - a[1]);
  for (const q of st) {
    for (const [u, y, v] of [[a[0], a[1], 0], [b[0], b[1], width]] as const) {
      pos.push(q.x + q.rx * u, yOf ? yOf(q, u, y) : q.h + y, q.z + q.rz * u);
      uv.push(q.s, v);
    }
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

/** A quad strip along the stations between two points given per station as (u right of the centreline, absolute y). */
function sweepBy(st: readonly Station[], a: (q: Station) => [number, number], b: (q: Station) => [number, number]): Part {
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
function sweepSection(st: readonly Station[], section: readonly (readonly [number, number])[], yOf?: (q: Station, u: number, y: number) => number): Part[] {
  const out: Part[] = [];
  for (let k = 0; k + 1 < section.length; k++) out.push(sweep(st, section[k]!, section[k + 1]!, yOf));
  return out;
}

/** A box turned to its yaw (heading of +x), UVs in metres. */
function boxPart(b: { x: number; y: number; z: number; sx: number; sy: number; sz: number; yaw: number }): Part {
  const g = new THREE.BoxGeometry(b.sx, b.sy, b.sz);
  const uv = g.getAttribute('uv');
  const n = g.getAttribute('normal');
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const [ax, ay] = [Math.abs(n.getX(i)), Math.abs(n.getY(i))];
    uv.setXY(i, ay > 0.5 ? p.getX(i) : ax > 0.5 ? p.getZ(i) : p.getX(i), ay > 0.5 ? p.getZ(i) : p.getY(i));
  }
  return g.rotateY(-b.yaw).translate(b.x, b.y, b.z).toNonIndexed();
}

/** Consecutive stations of a run where `keep(a, b)` holds for each gap (split where it doesn't). */
function runs(st: readonly Station[], keep: (a: Station, b: Station) => boolean): Station[][] {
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

interface Buckets {
  road: Part[];
  concrete: Part[];
  /** Concrete in the water (marine growth at its foot). */
  wet: Part[];
  grass: Part[];
}

/** One crossing's parts, into the buckets of the square each station falls in. */
function crossingParts(m: MiamiCrossing, lands: readonly Land[], fine: boolean, bucket: (x: number, z: number) => Buckets): void {
  const st = stationsOf(m, 0.05);
  const v = m.viaduct;
  const w = v.width / 2;
  const bw = VIADUCT_BARRIER_WIDTH;
  const d = v.depth;
  const kindAt = (a: Station, b: Station): string => m.sections.find((r) => (a.s + b.s) / 2 >= r.s0 && (a.s + b.s) / 2 <= r.s1)?.kind ?? 'fill';
  const into = (run: Station[], f: (b: Buckets) => Part[], parts: Part[]): void => {
    const mid = run[Math.floor(run.length / 2)]!;
    f(bucket(mid.x, mid.z)).push(...parts);
  };
  // Split each structure run further into pieces no longer than a CELL so they land in the right square.
  const pieces = (rs: Station[][]): Station[][] =>
    rs.flatMap((r) => {
      const out: Station[][] = [];
      let cur: Station[] = [r[0]!];
      for (let i = 1; i < r.length; i++) {
        cur.push(r[i]!);
        if (r[i]!.s - cur[0]!.s > CELL / 2 && i + 1 < r.length) {
          out.push(cur);
          cur = [r[i]!];
        }
      }
      out.push(cur);
      return out;
    });

  // The road: one strip between the barriers' feet (all the way across where there are none).
  for (const run of pieces([st])) into(run, (b) => b.road, [sweep(run, [w, 0], [-w, 0])]);

  // Bridge decks: a box girder (trapezoid) or a slab on beams under the road.
  const girder: [number, number][] =
    m.span.girder === 'box'
      ? [[-w, 0], [-w, -0.3], [-w + 1.4, -0.4], [-w + 2.6, -d], [w - 2.6, -d], [w - 1.4, -0.4], [w, -0.3], [w, 0]]
      : [[-w, 0], [-w, -0.35], [-w + 0.6, -0.35], [-w + 0.6, -d], [w - 0.6, -d], [w - 0.6, -0.35], [w, -0.35], [w, 0]];
  const bridgeRuns = pieces(runs(st, (a, b) => kindAt(a, b) === 'bridge'));
  for (const run of bridgeRuns) into(run, (b) => b.concrete, sweepSection(run, girder));

  // On land: a kerb-deep edge either side so the road's side doesn't show a raw edge where it stands above the street.
  for (const run of pieces(runs(st, (a, b) => kindAt(a, b) === 'land'))) into(run, (b) => b.concrete, sweepSection(run, [[-w, 0], [-w, -0.4], [w, -0.4], [w, 0]]));

  // Causeway fill: a verge each side, then the bank down to the bed: grass down to just over the water, riprap below.
  for (const run of pieces(runs(st, (a, b) => kindAt(a, b) === 'fill'))) {
    const top = -0.15;
    const ripY = WATER_LEVEL + RIPRAP_TOP;
    const mean = run.reduce((t, q) => t + q.h, 0) / run.length;
    const e = w + FILL_VERGE;
    const toRip = Math.max(0.5, mean + top - ripY) * BANK_RUN;
    const foot = e + toRip + 3.5 * BANK_RUN;
    for (const side of [-1, 1] as const) {
      // Points ordered so each strip faces out and up (outward from the road on each side).
      const inner = (u: number, y: (q: Station) => number) => (q: Station): [number, number] => [side * u, y(q)];
      const road = inner(w, (q) => q.h + top);
      const edge = inner(e, (q) => q.h + top);
      const rip = inner(e + toRip, (q) => Math.min(q.h + top, ripY));
      const toe = (q: Station): [number, number] => [side * foot, Math.min(bedY(lands, q.x + q.rx * side * foot, q.z + q.rz * side * foot), WATER_LEVEL - 0.5)];
      const strips = side < 0 ? [sweepBy(run, road, edge), sweepBy(run, edge, rip), sweepBy(run, rip, toe)] : [sweepBy(run, edge, road), sweepBy(run, rip, edge), sweepBy(run, toe, rip)];
      into(run, (b) => b.grass, [strips[0]!, strips[1]!]);
      into(run, (b) => b.wet, [strips[2]!]);
    }
  }

  // Barriers: a concrete parapet where the side has one (plain wall on Low, the F-shape's lean on Medium and High).
  for (const side of [-1, 1] as const) {
    const section: [number, number][] = !fine
      ? side < 0 ? [[-w, 0], [-w, VIADUCT_BARRIER], [-w + bw, VIADUCT_BARRIER], [-w + bw, 0]] : [[w - bw, 0], [w - bw, VIADUCT_BARRIER], [w, VIADUCT_BARRIER], [w, 0]]
      : side < 0
        ? [[-w, -0.3], [-w, VIADUCT_BARRIER], [-w + 0.2, VIADUCT_BARRIER], [-w + bw - 0.17, 0.33], [-w + bw - 0.08, 0.08], [-w + bw, 0]]
        : [[w - bw, 0], [w - bw + 0.08, 0.08], [w - bw + 0.17, 0.33], [w - 0.2, VIADUCT_BARRIER], [w, VIADUCT_BARRIER], [w, -0.3]];
    for (const run of pieces(runs(st, (a, b) => hasBarrier(v, side, (a.s + b.s) / 2)))) into(run, (b) => b.concrete, sweepSection(run, [...section].reverse()));
  }

  // Piers (from the shared boxes, as the colliders stand) with a crosshead under the soffit; end walls.
  for (const b of crossingBoxes(m, lands)) {
    if (b.kind === 'fill') continue;
    if (b.kind === 'end') {
      bucket(b.x, b.z).concrete.push(boxPart(b));
      continue;
    }
    bucket(b.x, b.z).wet.push(boxPart(b));
  }
  for (const s of m.piers) {
    let i = 0;
    while (i < st.length - 2 && st[i + 1]!.s < s) i++;
    const [a, c] = [st[i]!, st[i + 1]!];
    const t = (s - a.s) / (c.s - a.s || 1);
    const [x, z, h] = [a.x + (c.x - a.x) * t, a.z + (c.z - a.z) * t, a.h + (c.h - a.h) * t];
    const soffit = h - d;
    if (soffit - WATER_LEVEL < 1.2) continue;
    const yaw = Math.atan2(-a.rx, a.rz);
    bucket(x, z).concrete.push(boxPart({ x, y: soffit - 0.6, z, sx: 2.2, sy: 1.2, sz: Math.max(3, v.width - (m.span.girder === 'box' ? 4.8 : 1.6)), yaw }));
  }
}

export interface CrossingMaterials {
  asphalt: THREE.Material;
  concrete: THREE.Material;
  grass: THREE.Material;
  seawall?: THREE.Material;
}

export class CrossingsView {
  readonly group = new THREE.Group();
  private readonly geometries: THREE.BufferGeometry[] = [];

  constructor(lands: readonly Land[], materials: CrossingMaterials, fine: boolean) {
    this.group.name = 'miami-crossings';
    const squares = new Map<string, Buckets>();
    const bucket = (x: number, z: number): Buckets => {
      const key = `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;
      let b = squares.get(key);
      if (!b) squares.set(key, (b = { road: [], concrete: [], wet: [], grass: [] }));
      return b;
    };
    for (const m of crossingsFor(lands)) crossingParts(m, lands, fine, bucket);
    for (const [key, b] of squares) {
      for (const [name, parts, material, shadow] of [
        ['road', b.road, materials.asphalt, false],
        ['concrete', b.concrete, materials.concrete, true],
        ['wet', b.wet, materials.seawall ?? materials.concrete, true],
        ['grass', b.grass, materials.grass, false],
      ] as const) {
        if (!parts.length) continue;
        const merged = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)));
        for (const p of parts) p.dispose();
        if (!merged) continue;
        merged.computeVertexNormals();
        merged.computeBoundingSphere();
        this.geometries.push(merged);
        const mesh = new THREE.Mesh(merged, material);
        mesh.name = `miami-crossings-${name}-${key}`;
        mesh.castShadow = shadow;
        mesh.receiveShadow = true;
        this.group.add(mesh);
      }
    }
  }

  /** Triangles drawn (tests and the budget readout). */
  get triangles(): number {
    return this.geometries.reduce((t, g) => t + g.getAttribute('position').count / 3, 0);
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const g of this.geometries) g.dispose();
    this.geometries.length = 0;
  }
}

export { GIRDER_DEPTH };
