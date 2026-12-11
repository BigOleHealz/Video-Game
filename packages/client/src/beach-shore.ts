import * as THREE from 'three/webgpu';
import { abs, attribute, cameraPosition, float, floor, fract, materialColor, materialNormal, mix, mx_noise_float, normalViewGeometry, positionWorld, pow, select, sin, smoothstep, time, vec2, vec3, vertexColor } from 'three/tsl';
import { BEACH_REACH, BEACH_TOE, BEACH_WATERLINE, beachProfile, CLUB_PIT, edgeOf, shoreEdges, WATER_LEVEL, type Land, type ShoreEdge } from '@game/shared';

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

/** How wide the dry sand is at the top of a natural island's beach, inland of where the slope starts (m). */
export const ISLE_DRY_SAND = 9;

/**
 * Outward normals round a closed coast, each averaged over its neighbours so that a tight bend in the shore doesn't
 * fold the beach drawn along it. The coast may wind either way.
 */
export function coastNormals(ring: readonly (readonly [number, number])[]): [number, number][] {
  const n = ring.length;
  let area = 0;
  for (let i = 0; i < n; i++) {
    const [ax, az] = ring[i]!;
    const [bx, bz] = ring[(i + 1) % n]!;
    area += ax * bz - bx * az;
  }
  // Which side of each edge is out depends on the winding (the shoelace sum's sign).
  const sign = area > 0 ? -1 : 1;
  const edge: [number, number][] = ring.map((a, i) => {
    const b = ring[(i + 1) % n]!;
    const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
    const len = Math.hypot(dx, dz) || 1;
    return [(sign * -dz) / len, (sign * dx) / len];
  });
  const SMOOTH = 3;
  return ring.map((_, i) => {
    let [x, z] = [0, 0];
    for (let k = -SMOOTH; k < SMOOTH; k++) {
      const e = edge[(i + k + n) % n]!;
      x += e[0];
      z += e[1];
    }
    const len = Math.hypot(x, z) || 1;
    return [x / len, z / len];
  });
}

/**
 * A sandy land with an outline (real Miami's Atlantic beach): its sand, flat at street level over the polygon (`tris`,
 * index triples into `ring`), and the sloped shore swept along each run of edges that faces the water (`seaward(i)`
 * for the edge from vertex i to i + 1), not along the edges it shares with the town behind it. Parts for
 * `shoreMaterial`.
 */
export function sandCoast(ring: readonly (readonly [number, number])[], tris: ArrayLike<number>, seaward: (edge: number) => boolean): THREE.BufferGeometry[] {
  const n = ring.length;
  const normals = coastNormals(ring);
  const parts: THREE.BufferGeometry[] = [];
  // Each run of seaward edges: its stations are the run's vertices, the last edge's end included.
  const runs: number[][] = [];
  const off = Array.from({ length: n }, (_, i) => i).find((i) => !seaward(i));
  if (off === undefined) runs.push(Array.from({ length: n }, (_, i) => i));
  else {
    let run: number[] = [];
    for (let k = 1; k <= n; k++) {
      const e = (off + k) % n;
      if (seaward(e)) run.push(e);
      else if (run.length) {
        runs.push(run);
        run = [];
      }
    }
    if (run.length) runs.push(run);
  }
  for (const run of runs) {
    const stations: Station[] = [];
    let s = 0;
    for (const v of [...run, (run.at(-1)! + 1) % n]) {
      const [x, z] = ring[v]!;
      const last = stations.at(-1);
      if (last) s += Math.hypot(x - last.x, z - last.z);
      stations.push({ x, z, nx: normals[v]![0], nz: normals[v]![1], s });
    }
    parts.push(sweep(stations));
  }
  // The flat sand inside.
  const pos = new Float32Array(n * 3);
  const uv = new Float32Array(n * 2);
  const col = new Float32Array(n * 3);
  ring.forEach(([x, z], i) => {
    pos.set([x, 0.01, z], i * 3);
    uv.set([x, -z], i * 2);
    col.set(tint(0, sandTone(x, z)), i * 3);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('wet', new THREE.BufferAttribute(new Float32Array(n), 1));
  g.setIndex(Array.from(tris));
  faceUp(g);
  g.computeVertexNormals();
  parts.push(g);
  return parts;
}

/**
 * A natural island (a land with an `outline`): its beach swept all the way round the coast, a band of dry sand inland
 * of it, and the grass inside that, at street level. Returns the sand parts (for `shoreMaterial`) and the grass.
 */
export function isleParts(l: Land): { sand: THREE.BufferGeometry[]; grass: THREE.BufferGeometry[] } {
  const ring = l.outline!;
  const normals = coastNormals(ring);
  const stations: Station[] = [];
  let s = 0;
  for (let i = 0; i <= ring.length; i++) {
    const [x, z] = ring[i % ring.length]!;
    const [nx, nz] = normals[i % ring.length]!;
    if (i > 0) {
      const [px, pz] = ring[i - 1]!;
      s += Math.hypot(x - px, z - pz);
    }
    stations.push({ x, z, nx, nz, s });
  }
  const sand: THREE.BufferGeometry[] = [sweep(stations)];
  // The dry sand: a strip from the coast in to the grass, one quad per station.
  const inner = stations.map((st) => [st.x - st.nx * ISLE_DRY_SAND, st.z - st.nz * ISLE_DRY_SAND] as const);
  const pos: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  stations.forEach((st, i) => {
    const [ix, iz] = inner[i]!;
    pos.push(st.x, 0.01, st.z, ix, 0.01, iz);
    uv.push(st.x, -st.z, ix, -iz);
    col.push(...tint(0, sandTone(st.x, st.z)), ...tint(0, sandTone(ix, iz)));
  });
  const index: number[] = [];
  for (let i = 0; i + 1 < stations.length; i++) {
    const [a, b, c, d] = [i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 3];
    index.push(a, c, b, b, c, d);
  }
  const strip = new THREE.BufferGeometry();
  strip.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  strip.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  strip.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  strip.setAttribute('wet', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3), 1));
  strip.setIndex(index);
  faceUp(strip);
  strip.computeVertexNormals();
  sand.push(strip);
  // The grass inside the dry sand.
  const contour = inner.slice(0, -1).map(([x, z]) => new THREE.Vector2(x, z));
  const tris = THREE.ShapeUtils.triangulateShape(contour, []);
  const gpos: number[] = [];
  const guv: number[] = [];
  for (const v of contour) {
    gpos.push(v.x, 0.015, v.y);
    guv.push(v.x, -v.y);
  }
  const grass = new THREE.BufferGeometry();
  grass.setAttribute('position', new THREE.Float32BufferAttribute(gpos, 3));
  grass.setAttribute('uv', new THREE.Float32BufferAttribute(guv, 2));
  grass.setIndex(tris.flat());
  faceUp(grass);
  grass.computeVertexNormals();
  return { sand, grass: [grass] };
}

/**
 * The swash: each wave that reaches the beach runs up the slope as a thin sheet of water with a line of foam at its
 * front, stops, and drains back down, leaving the sand it covered dark and glossy. Two wave trains of different periods
 * overlap (the higher front wins), each wave's reach varies, and the phase drifts along the shore, so the front never
 * moves as one straight line. Heights are metres above the still water, on the beach's 1:8 slope (0.3 m up is 2.4 m
 * across the sand).
 */
export const SWASH = {
  /** The highest a wave runs up (m above the water). */
  reach: 0.3,
  /** The two trains' periods (s) and their reach, relative to `reach`. */
  trains: [
    { period: 7.5, reach: 1, offset: 0 },
    { period: 11.3, reach: 0.7, offset: 0.37 },
  ],
  /** The uprush's share of a cycle: quick up, slow back down. */
  uprush: 0.3,
} as const;

/** A wave's reach for its cycle number: 55-100% of the train's (the shader's twin uses the same sine hash). */
export function swashReach(cycle: number, reach: number): number {
  const h = Math.sin(cycle * 12.9898) * 43758.5453;
  return reach * (0.55 + 0.45 * (h - Math.floor(h)));
}

/** The front's height above the water at phase f (0..1) of a wave reaching `reach`: decelerating uprush, then a slower backwash. */
export function swashFront(f: number, reach: number): number {
  const u = SWASH.uprush;
  if (f < u) return reach * Math.sin(((f / u) * Math.PI) / 2);
  return reach * Math.pow(1 - (f - u) / (1 - u), 1.6);
}

type FloatNode = THREE.Node<'float'>;

/** The swash's nodes at this fragment: how much it's under the sheet, foam on it, and how wet the sand it left is. */
function swashNodes(): { sheet: FloatNode; foam: FloatNode; wet: FloatNode; wrack: FloatNode; wrackTone: THREE.Node<'vec3'> } {
  const p = positionWorld;
  // A lobed front (beach cusps, the sheet's fingers) rather than a ruled line.
  const h = p.y.sub(WATER_LEVEL).add(mx_noise_float(p.xz.mul(0.55)).mul(0.012)).add(mx_noise_float(p.xz.mul(2.1)).mul(0.004));
  const drift = mx_noise_float(p.xz.mul(0.035)).mul(0.9).add(mx_noise_float(p.xz.mul(0.13)).mul(0.25));
  const along = mx_noise_float(p.xz.mul(0.08).add(17)).mul(0.25).add(0.95);
  let front: FloatNode = float(-1);
  let reached: FloatNode = float(-1);
  let rushing: FloatNode = float(0);
  let since: FloatNode = float(1);
  for (const t of SWASH.trains) {
    const cycle = time.div(t.period).add(drift).add(t.offset);
    const f = fract(cycle);
    const hashed = fract(sin(floor(cycle).mul(12.9898)).mul(43758.5453));
    const amp = hashed.mul(0.45).add(0.55).mul(SWASH.reach * t.reach).mul(along);
    const up = sin(f.div(SWASH.uprush).min(1).mul(Math.PI / 2));
    const back = pow(float(1).sub(f.sub(SWASH.uprush).div(1 - SWASH.uprush).clamp(0, 1)), 1.6);
    const ft = select(f.lessThan(SWASH.uprush), up, back).mul(amp);
    const higher = ft.greaterThan(front);
    rushing = select(higher, float(1).sub(smoothstep(SWASH.uprush * 0.7, SWASH.uprush, f)), rushing);
    since = select(amp.greaterThan(reached), f, since);
    front = select(higher, ft, front);
    reached = reached.max(amp);
  }
  // Under the sheet: below the front, fading out under the still water (the bay's own surface takes over there).
  const sheet = smoothstep(front.add(0.003), front.sub(0.003), h).mul(smoothstep(-0.06, 0, h));
  const toFront = front.sub(h);
  // Bubbles: a ragged band at the running front, then a lace of foam streaks left on the draining sheet.
  const bubbles = smoothstep(0.05, 0.55, mx_noise_float(p.xz.mul(3.2).add(vec2(time.mul(0.15), 0)))).mul(0.6).add(mx_noise_float(p.xz.mul(11)).mul(0.25)).add(0.35);
  const band = smoothstep(0.04, 0.005, toFront).mul(rushing.mul(0.6).add(0.4));
  // The lace: thin ridges of a warped noise, in drifting patches rather than an even net.
  const warp = vec2(mx_noise_float(p.xz.mul(0.7).add(5)), mx_noise_float(p.xz.mul(0.7).add(23))).mul(0.6);
  const ridges = float(1).sub(smoothstep(0.015, 0.07, abs(mx_noise_float(p.xz.mul(2.4).add(warp)))));
  const patches = smoothstep(-0.05, 0.45, mx_noise_float(p.xz.mul(0.28).add(vec2(0, time.mul(0.02)))));
  const lace = ridges.mul(patches).mul(float(1).sub(rushing)).mul(0.5);
  const foam = band.mul(bubbles).add(lace).clamp(0, 1).mul(sheet);
  // The sand the last waves reached stays dark and glossy, drying a little before the next one.
  const wet = smoothstep(reached.add(0.012), reached.sub(0.02), h).mul(mix(float(1), float(0.6), since))
    // Above it, the band the bigger waves of the last few minutes reached: damp, not shining.
    .max(smoothstep(SWASH.reach + 0.14, SWASH.reach, h).mul(0.35));
  // The wrack line: sargassum and sea grass the last high water left along its reach. A meandering strand a hand or two
  // wide, thickening into heaps here and there, in runs of a few metres with bare gaps between: not spots (scattered
  // blobs read as dots, or footprints, from up the beach). The fibrous break-up only shows close to.
  const line = float(SWASH.reach + 0.07).add(mx_noise_float(p.xz.mul(0.05).add(41)).mul(0.05)).add(mx_noise_float(p.xz.mul(0.7).add(3)).mul(0.012));
  const heap = smoothstep(0.1, 0.6, mx_noise_float(p.xz.mul(0.35).add(19)));
  const width = mix(float(0.012), float(0.03), heap);
  const strand = smoothstep(width.add(0.008), width.mul(0.4), abs(h.sub(line)));
  const runs = smoothstep(-0.15, 0.1, mx_noise_float(p.xz.mul(0.16).add(7)));
  const near = smoothstep(30, 10, p.sub(cameraPosition).length());
  const fibres = mix(float(0.85), smoothstep(-0.3, 0.3, mx_noise_float(p.xz.mul(6).add(13))).mul(0.5).add(0.5), near);
  const wrack = strand.mul(runs).mul(fibres);
  const wrackTone = mix(vec3(0.13, 0.09, 0.04), vec3(0.3, 0.22, 0.09), smoothstep(-0.4, 0.5, mx_noise_float(p.xz.mul(1.7).add(29))));
  return { sheet, foam, wet, wrack, wrackTone };
}

/**
 * The shore's material: the kit's sand textures with the vertex tint, wet sand glossy, and the swash running up and
 * draining off it. Double-sided, since the swept corners and caps aren't wound consistently from every side.
 */
export function shoreMaterial(sand: THREE.Material): THREE.MeshStandardNodeMaterial {
  const m = (sand as THREE.MeshStandardNodeMaterial).clone();
  // The vertex tint goes in by hand, ahead of the swash, so the water and foam aren't tinted like sand.
  m.vertexColors = false;
  m.side = THREE.DoubleSide;
  const { sheet, foam, wet, wrack, wrackTone } = swashNodes();
  const dry = materialColor.rgb.mul(vertexColor().rgb);
  const damp = mix(dry, dry.mul(vec3(0.55, 0.53, 0.5)), wet);
  // A film of water a few millimetres deep: the sand shows through saturated and dark, a touch green; the sky's sheen
  // on it comes from the mirror-smooth surface, not a paler colour (a pale film read as milky plastic).
  const film = mix(mix(damp, wrackTone, wrack.mul(0.85)), dry.mul(vec3(0.4, 0.39, 0.35)), sheet);
  m.colorNode = mix(film, vec3(0.86, 0.87, 0.85), foam);
  // The film smooths the sand's grain: a mirror-flat sheet, not glossy ripples.
  m.normalNode = mix(materialNormal, normalViewGeometry, sheet).normalize();
  const baseRough = mix(float(1), float(0.3), attribute<'float'>('wet', 'float'));
  m.roughnessNode = mix(mix(baseRough.min(mix(float(1), float(0.28), wet.mul(wet))), float(0.07), sheet), float(0.8), foam);
  m.name = 'shore-sand';
  return m;
}
