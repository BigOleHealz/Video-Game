import * as THREE from 'three/webgpu';
import { attribute, float, mix } from 'three/tsl';
import { CLUB_PIT, shoreEdges, WATER_LEVEL, type Land, type ShoreEdge } from '@game/shared';

/** The foot of the shore on the seabed shelf, as block-view's seawall. */
const SHORE_FOOT = WATER_LEVEL - 2.6;

/**
 * A sandy shore's cross-section, from just inside the land's edge (`o` < 0) out into the bay: a dune ridge
 * over the seawall's collider (its 0.55 m parapet stands from o = 0 to 0.5, so walkers stop where the sand
 * rises), then a wet slope that meets the water at BEACH_WATERLINE and runs down to the seabed shelf.
 * `wet` darkens the sand and makes it glossy.
 */
export const SHORE_PROFILE: readonly { o: number; y: number; wet: number }[] = [
  { o: -0.45, y: 0.01, wet: 0 },
  { o: -0.15, y: 0.3, wet: 0 },
  { o: 0.15, y: 0.55, wet: 0 },
  { o: 0.45, y: 0.5, wet: 0.1 },
  { o: 0.75, y: 0.06, wet: 0.7 },
  { o: 1.0, y: -0.62, wet: 0.9 },
  { o: 1.4, y: -1.18, wet: 1 },
  { o: 3.0, y: -1.9, wet: 1 },
  { o: 5.5, y: SHORE_FOOT, wet: 1 },
];

/** Vertex tint: the texture is a pale grey sand, so warm it to Miami's golden-white, and darker and browner where wet. */
const DRY = [1.0, 0.88, 0.7] as const;
const WET = [0.6, 0.5, 0.39] as const;
const tint = (wet: number, tone: number): [number, number, number] => [0, 1, 2].map((k) => (DRY[k]! + (WET[k]! - DRY[k]!) * wet) * tone) as [number, number, number];

/** Slow brightness drift over the beach (±5%), so the 3.5 m texture tile doesn't read as a grid. */
export function sandTone(x: number, z: number): number {
  const n = 0.5 * Math.sin(x * 0.09 + z * 0.05) + 0.3 * Math.sin(x * 0.23 - z * 0.17) + 0.2 * Math.sin(-x * 0.41 + z * 0.37);
  return 0.97 + 0.05 * n;
}

/** Ridge height along the shore: a gentle swell so it reads as a dune, not a kerb (never below 85%). */
const ridge = (s: number): number => 1 + 0.08 * Math.sin(s * 0.21) + 0.05 * Math.sin(s * 0.57 + 1.3);

interface Station {
  x: number;
  z: number;
  /** Outward normal. */
  nx: number;
  nz: number;
  /** Metres along the shore, for the texture and the ridge's swell. */
  s: number;
}

/** Sweeps the profile along a run of stations: one row of vertices per station. */
function sweep(stations: Station[]): THREE.BufferGeometry {
  const cols = SHORE_PROFILE.length;
  const pos: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const wet: number[] = [];
  for (const st of stations) {
    let v = 0;
    SHORE_PROFILE.forEach((p, j) => {
      const lift = p.y > 0.05 ? ridge(st.s) : 1;
      const y = p.y > 0.05 ? p.y * lift : p.y;
      pos.push(st.x + st.nx * p.o, y, st.z + st.nz * p.o);
      if (j > 0) {
        const q = SHORE_PROFILE[j - 1]!;
        v += Math.hypot(p.o - q.o, p.y - q.y);
      }
      uv.push(st.s, v);
      col.push(...tint(p.wet, p.wet ? 1 : sandTone(st.x + st.nx * p.o, st.z + st.nz * p.o)));
      wet.push(p.wet);
    });
  }
  const index: number[] = [];
  for (let i = 0; i + 1 < stations.length; i++) {
    for (let j = 0; j + 1 < cols; j++) {
      const a = i * cols + j;
      const b = (i + 1) * cols + j;
      index.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('wet', new THREE.Float32BufferAttribute(wet, 1));
  g.setIndex(index);
  faceUp(g);
  g.computeVertexNormals();
  return g;
}

/** Flips the winding if the first face points down, so every shore face is front-facing from above. */
function faceUp(g: THREE.BufferGeometry): void {
  const index = g.getIndex()!;
  const p = g.getAttribute('position');
  const v = (k: number) => new THREE.Vector3(p.getX(index.getX(k)), p.getY(index.getX(k)), p.getZ(index.getX(k)));
  const [a, b, c] = [v(0), v(1), v(2)];
  const n = new THREE.Vector3().crossVectors(b.sub(a), c.sub(a));
  // The first face lies on the inner rise of the ridge, which climbs outward: its normal points up.
  if (n.y >= 0) return;
  const arr = index.array as Uint16Array | Uint32Array;
  for (let k = 0; k < arr.length; k += 3) [arr[k + 1], arr[k + 2]] = [arr[k + 2]!, arr[k + 1]!];
  index.needsUpdate = true;
}

/** Closes the profile's open end (where the shore runs into a neighbouring land's seawall) down to the shelf. */
function cap(st: Station): THREE.BufferGeometry {
  const first = SHORE_PROFILE[0]!;
  const pts = [...SHORE_PROFILE.map((p) => [p.o, p.y] as const), [first.o, SHORE_FOOT] as const];
  const pos: number[] = [];
  const col: number[] = [];
  const uv: number[] = [];
  for (const [o, y] of pts) {
    pos.push(st.x + st.nx * o, y, st.z + st.nz * o);
    col.push(...tint(1, 1));
    uv.push(o, y);
  }
  const hub = pts.length - 1;
  const index: number[] = [];
  for (let j = 0; j + 1 < hub; j++) index.push(hub, j, j + 1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('wet', new THREE.Float32BufferAttribute(new Float32Array(pts.length).fill(1), 1));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

const STEP = 2;

/** True when a shore edge runs along this land's boundary. */
export function edgeOf(e: ShoreEdge, l: Land): boolean {
  const onSide = e.axis === 'x' ? e.at === l.north || e.at === l.south : e.at === l.west || e.at === l.east;
  const [lo, hi] = e.axis === 'x' ? [l.west, l.east] : [l.north, l.south];
  return onSide && e.from >= lo - 1e-6 && e.to <= hi + 1e-6;
}

/** Stations along one straight shore edge, every STEP metres. */
function edgeStations(e: ShoreEdge, s0: number): Station[] {
  const out: Station[] = [];
  const n = Math.max(1, Math.ceil((e.to - e.from) / STEP));
  for (let i = 0; i <= n; i++) {
    const t = e.from + ((e.to - e.from) * i) / n;
    const s = s0 + t - e.from;
    out.push(e.axis === 'x' ? { x: t, z: e.at, nx: 0, nz: e.out, s } : { x: e.at, z: t, nx: e.out, nz: 0, s });
  }
  return out;
}

const endPoint = (e: ShoreEdge, end: 'from' | 'to'): [number, number] => (e.axis === 'x' ? [e[end], e.at] : [e.at, e[end]]);
const normalOf = (e: ShoreEdge): [number, number] => (e.axis === 'x' ? [0, e.out] : [e.out, 0]);

/**
 * The sand of every beach land: a gridded ground (2 m, with a slow tone drift) and the sloped shore along its
 * water edges, rounding the convex corners and capped where it meets another land's seawall. Returns the parts
 * to merge into one mesh with `shoreMaterial`.
 */
/** A sand land's ground as rectangles (west, east, north, south): the whole land, or four pieces round the pool's pit. */
export function groundPieces(l: Land): [number, number, number, number][] {
  const p = CLUB_PIT;
  if (!(p.west >= l.west && p.east <= l.east && p.north >= l.north && p.south <= l.south)) return [[l.west, l.east, l.north, l.south]];
  return [[l.west, p.west, l.north, l.south], [p.east, l.east, l.north, l.south], [p.west, p.east, l.north, p.north], [p.west, p.east, p.south, l.south]];
}

export function sandParts(lands: readonly Land[]): THREE.BufferGeometry[] {
  const parts: THREE.BufferGeometry[] = [];
  const edges = shoreEdges(lands);
  for (const l of lands.filter((k) => k.kind === 'sand')) {
    // The ground, in pieces round the Beach Club's pool where it's sunk into this sand.
    for (const [w, e, n, so] of groundPieces(l)) {
      const g = new THREE.PlaneGeometry(e - w, so - n, Math.max(1, Math.ceil((e - w) / STEP)), Math.max(1, Math.ceil((so - n) / STEP))).rotateX(-Math.PI / 2).translate((w + e) / 2, 0.01, (n + so) / 2);
      const p = g.getAttribute('position');
      const uv = g.getAttribute('uv');
      const col = new Float32Array(p.count * 3);
      for (let i = 0; i < p.count; i++) {
        uv.setXY(i, p.getX(i), -p.getZ(i));
        col.set(tint(0, sandTone(p.getX(i), p.getZ(i))), i * 3);
      }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      g.setAttribute('wet', new THREE.BufferAttribute(new Float32Array(p.count), 1));
      parts.push(g);
    }

    // The shore, edge by edge.
    const mine = edges.filter((e) => edgeOf(e, l));
    const corners = new Set<string>();
    let s = 0;
    for (const e of mine) {
      parts.push(sweep(edgeStations(e, s)));
      for (const end of ['from', 'to'] as const) {
        const [x, z] = endPoint(e, end);
        const other = mine.find((o) => o !== e && (['from', 'to'] as const).some((k) => { const [ox, oz] = endPoint(o, k); return Math.abs(ox - x) < 1e-6 && Math.abs(oz - z) < 1e-6; }));
        const [ex, ez] = normalOf(e);
        if (!other) {
          parts.push(cap({ x, z, nx: ex, nz: ez, s: 0 }));
          continue;
        }
        const key = `${x},${z}`;
        if (corners.has(key)) continue;
        corners.add(key);
        // A convex corner: turn the profile through the quarter between the two edges' normals.
        const [ox, oz] = normalOf(other);
        const a0 = Math.atan2(ez, ex);
        let a1 = Math.atan2(oz, ox);
        if (a1 - a0 > Math.PI) a1 -= Math.PI * 2;
        if (a0 - a1 > Math.PI) a1 += Math.PI * 2;
        const steps = 6;
        const fan: Station[] = [];
        for (let i = 0; i <= steps; i++) {
          const a = a0 + ((a1 - a0) * i) / steps;
          fan.push({ x, z, nx: Math.cos(a), nz: Math.sin(a), s: s + i * 0.4 });
        }
        parts.push(sweep(fan));
      }
      s += e.to - e.from;
    }
  }
  return parts;
}

/**
 * The shore's material: the kit's sand textures with the vertex tint, and wet sand glossy.
 * Double-sided, since the swept corners and caps aren't wound consistently from every side.
 */
export function shoreMaterial(sand: THREE.Material): THREE.MeshStandardNodeMaterial {
  const m = (sand as THREE.MeshStandardNodeMaterial).clone();
  m.vertexColors = true;
  m.side = THREE.DoubleSide;
  m.roughnessNode = mix(float(1), float(0.3), attribute<'float'>('wet', 'float'));
  m.name = 'shore-sand';
  return m;
}
