import * as THREE from 'three/webgpu';
import { attribute, float, mix } from 'three/tsl';
import { BEACH_REACH, BEACH_TOE, BEACH_WATERLINE, beachProfile, CLUB_PIT, edgeOf, shoreEdges, type Land, type ShoreEdge } from '@game/shared';
import { coastGround } from './coast-ground';

/** Wet sand: dark and glossy from just above the waterline (where the swash reaches) down. */
const wetness = (y: number): number => Math.min(1, Math.max(0, (-0.35 - y) / 0.5));

/**
 * A sandy shore's cross-section, from the land's edge (`o` = 0) out into the bay: the shared beach slope
 * (water.ts beachProfile) that walkers wade down, so what's drawn is what they stand on. The slope is straight
 * between the break points; the extra stations around the waterline carry the wet tint. `wet` darkens the
 * sand and makes it glossy. Drawn a centimetre up, level with the sand's ground.
 */
export const SHORE_PROFILE: readonly { o: number; y: number; wet: number }[] = [0, 2.5, 4.5, 5.5, 6.4, BEACH_WATERLINE, 9, 13, BEACH_TOE, BEACH_REACH].map((o) => {
  const y = beachProfile(o);
  return { o, y: y + 0.01, wet: wetness(y) };
});

/** Vertex tint: the texture is a pale grey sand, so warm it to Miami's golden-white, and darker and browner where wet. */
const DRY = [1.0, 0.88, 0.7] as const;
const WET = [0.6, 0.5, 0.39] as const;
const tint = (wet: number, tone: number): [number, number, number] => [0, 1, 2].map((k) => (DRY[k]! + (WET[k]! - DRY[k]!) * wet) * tone) as [number, number, number];

/** Slow brightness drift over the beach (±5%), so the 3.5 m texture tile doesn't read as a grid. */
export function sandTone(x: number, z: number): number {
  const n = 0.5 * Math.sin(x * 0.09 + z * 0.05) + 0.3 * Math.sin(x * 0.23 - z * 0.17) + 0.2 * Math.sin(-x * 0.41 + z * 0.37);
  return 0.97 + 0.05 * n;
}

interface Station {
  x: number;
  z: number;
  /** Outward normal. */
  nx: number;
  nz: number;
  /** Metres along the shore, for the texture. */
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
      pos.push(st.x + st.nx * p.o, p.y, st.z + st.nz * p.o);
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
  // Every face of the shore faces the sky, so the first one's normal says which way the winding goes.
  if (n.y >= 0) return;
  const arr = index.array as Uint16Array | Uint32Array;
  for (let k = 0; k < arr.length; k += 3) [arr[k + 1], arr[k + 2]] = [arr[k + 2]!, arr[k + 1]!];
  index.needsUpdate = true;
}

const STEP = 2;

/** Stations fanning round (x, z) from angle a0 to a1 (the shorter way): the shore rounding a corner. */
function quarter(x: number, z: number, a0: number, a1: number, s: number): Station[] {
  if (a1 - a0 > Math.PI) a1 -= Math.PI * 2;
  if (a0 - a1 > Math.PI) a1 += Math.PI * 2;
  // Fine enough that the chord sags under 10 cm at the slope's far reach.
  const steps = 16;
  const fan: Station[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = a0 + ((a1 - a0) * i) / steps;
    fan.push({ x, z, nx: Math.cos(a), nz: Math.sin(a), s: s + i * 0.4 });
  }
  return fan;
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
 * water edges, rounding the convex corners and wrapping round where it meets another land's seawall. Returns the parts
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
    if (l.coast) {
      const g = coastGround(l);
      const p = g.getAttribute('position');
      const col = new Float32Array(p.count * 3);
      for (let i = 0; i < p.count; i++) col.set(tint(0, sandTone(p.getX(i), p.getZ(i))), i * 3);
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      g.setAttribute('wet', new THREE.BufferAttribute(new Float32Array(p.count), 1));
      parts.push(g);
      continue;
    }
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
          // Where the beach meets a neighbouring land's seawall, the slope wraps round onto that land's water
          // (water.ts measures out from the sand with rounded corners): turn the profile through the quarter
          // from this edge's normal to straight on along the edge, away from the beach.
          const [ax, az] = e.axis === 'x' ? [end === 'from' ? -1 : 1, 0] : [0, end === 'from' ? -1 : 1];
          parts.push(sweep(quarter(x, z, Math.atan2(ez, ex), Math.atan2(az, ax), 0)));
          continue;
        }
        const key = `${x},${z}`;
        if (corners.has(key)) continue;
        corners.add(key);
        // A convex corner: turn the profile through the quarter between the two edges' normals.
        const [ox, oz] = normalOf(other);
        parts.push(sweep(quarter(x, z, Math.atan2(ez, ex), Math.atan2(oz, ox), s)));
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
