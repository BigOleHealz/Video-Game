/**
 * The red mangrove's prop roots and drop roots, built in code (make-red-mangrove.ts): the scanned tree's own roots are
 * hair-thin wires that the simplifier flattens into ribbons, so below the crown the tree is rebuilt as a real Rhizophora
 * skirt: a short trunk that ends in the air, a dozen thick roots arching out from it and plunging into the mud, most of
 * them forking near the ground into a candelabra, some stepping on in a second low arch, and a few drop roots falling
 * from the lower branches.
 *
 * Model units: the tree as make-red-mangrove.ts writes it (7.5 m from the mud at y 0 to the crown's top, trunk on the
 * y axis). Pure and seeded, so the same seed builds the same roots.
 */

export interface RootMesh {
  position: Float32Array;
  normal: Float32Array;
  /** u round the root (0..1), v along it in texture tiles. */
  uv: Float32Array;
  /**
   * The mud caked up each root's foot, as a vertex colour (glTF multiplies it into the base colour, so any viewer shows
   * the dark feet): 1 clean, MUD_DARK at the mud. The game's shader reads it as its mud stain.
   */
  color: Float32Array;
  index: Uint32Array;
}

type V3 = [number, number, number];

export interface RootOptions {
  seed: number;
  /** Where the kept bark's trunk is cut (y) and its centre and radius there. */
  cut: { y: number; x: number; z: number; radius: number };
  /** Points on the kept branches that drop roots may hang from. */
  hangers: V3[];
  /** Ring segments: the roots' and the trunk's. Fewer for a lighter LOD. */
  radial: number;
  /** Segments along a primary root (the others scale from it). */
  along: number;
  /** Bark texture tile length (model units). */
  tile?: number;
}

/** Primary prop roots round the trunk. */
const PRIMARIES = 16;
/** Drop roots from the branches. */
const DROPS = 5;
/** The vertex colour at the mud, and how high the mud reaches up a root (model units). */
export const MUD_DARK = 0.3;
const MUD_HIGH = 0.42;
const MUD_LOW = 0.06;
/** How deep a root's end goes into the mud (so it never shows a cut). */
const BURY = 0.22;

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
const norm = (a: V3): V3 => {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

function bezier(p0: V3, p1: V3, p2: V3, p3: V3, t: number): V3 {
  const u = 1 - t;
  const [a, b, c, d] = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
  return [p0[0] * a + p1[0] * b + p2[0] * c + p3[0] * d, p0[1] * a + p1[1] * b + p2[1] * c + p3[1] * d, p0[2] * a + p1[2] * b + p2[2] * c + p3[2] * d];
}

/** A root's centre line and radius at each point. */
interface Strand {
  points: V3[];
  radii: number[];
}

class Builder {
  readonly pos: number[] = [];
  readonly nor: number[] = [];
  readonly uv: number[] = [];
  readonly col: number[] = [];
  readonly idx: number[] = [];
  constructor(private readonly tile: number) {}

  /** A tube along the strand: rings with parallel-transported frames, the seam duplicated so u runs 0..1. */
  tube(s: Strand, radial: number): void {
    const n = s.points.length;
    const tangents: V3[] = s.points.map((_, i) => norm(sub(s.points[Math.min(n - 1, i + 1)]!, s.points[Math.max(0, i - 1)]!)));
    // A first normal not parallel to the first tangent, then carried along without twisting.
    let normal = norm(cross(tangents[0]!, Math.abs(tangents[0]![1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
    let v = 0;
    const base = this.pos.length / 3;
    for (let i = 0; i < n; i++) {
      const t = tangents[i]!;
      if (i > 0) {
        v += len(sub(s.points[i]!, s.points[i - 1]!)) / this.tile;
        normal = norm(sub(normal, [t[0] * dot(normal, t), t[1] * dot(normal, t), t[2] * dot(normal, t)]));
      }
      const binormal = cross(t, normal);
      const c = s.points[i]!;
      const r = s.radii[i]!;
      for (let j = 0; j <= radial; j++) {
        const a = (j / radial) * Math.PI * 2;
        const d: V3 = add([normal[0] * Math.cos(a), normal[1] * Math.cos(a), normal[2] * Math.cos(a)], binormal, Math.sin(a));
        const p = add(c, d, r);
        this.pos.push(...p);
        this.nor.push(...d);
        this.uv.push(j / radial, v);
        const k = Math.min(1, Math.max(0, (p[1] - MUD_LOW) / (MUD_HIGH - MUD_LOW)));
        const shade = MUD_DARK + (1 - MUD_DARK) * k * k * (3 - 2 * k);
        this.col.push(shade, shade, shade);
      }
    }
    const row = radial + 1;
    // A rounded cap over the start: an open ring showed as a pale hollow where a fork leg or drop root began.
    {
      const t0 = tangents[0]!;
      const tip = add(s.points[0]!, t0, -s.radii[0]! * 0.6);
      const k = Math.min(1, Math.max(0, (tip[1] - MUD_LOW) / (MUD_HIGH - MUD_LOW)));
      const shade = MUD_DARK + (1 - MUD_DARK) * k * k * (3 - 2 * k);
      const c = this.pos.length / 3;
      this.pos.push(...tip);
      this.nor.push(-t0[0], -t0[1], -t0[2]);
      this.uv.push(0.5, 0);
      this.col.push(shade, shade, shade);
      for (let j = 0; j < radial; j++) this.idx.push(c, base + j + 1, base + j);
    }
    for (let i = 0; i < n - 1; i++) {
      for (let j = 0; j < radial; j++) {
        const a = base + i * row + j;
        const b = a + row;
        // Counter-clockwise from outside.
        this.idx.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
  }

  mesh(): RootMesh {
    return {
      position: new Float32Array(this.pos),
      normal: new Float32Array(this.nor),
      uv: new Float32Array(this.uv),
      color: new Float32Array(this.col),
      index: new Uint32Array(this.idx),
    };
  }
}

/**
 * A root from `p0` to `p3` through the two controls, `steps` segments, radius `r0` tapering to `r1` with a swelling
 * where it enters the mud, wandering a little off its curve (real roots kink and bulge, they don't follow a spline).
 */
function strand(rand: () => number, p0: V3, p1: V3, p2: V3, p3: V3, steps: number, r0: number, r1: number, wander: number): Strand {
  const points: V3[] = [];
  const radii: number[] = [];
  const [f1, f2, ph1, ph2] = [2 + rand() * 2, 5 + rand() * 3, rand() * 6.28, rand() * 6.28];
  const side = norm(cross(sub(p3, p0), [0, 1, 0]));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const c = bezier(p0, p1, p2, p3, t);
    // No wander at the ends (they must meet the trunk and the mud where they were put).
    const env = Math.sin(Math.PI * t);
    const w = wander * env * (Math.sin(f1 * t * 6.28 + ph1) * 0.7 + Math.sin(f2 * t * 6.28 + ph2) * 0.3);
    const wy = wander * 0.5 * env * Math.sin(f2 * t * 6.28 + ph1);
    points.push(add(add(c, side, w), [0, wy, 0]));
    // A taper, a slight knobbly pulse, and a swelling over the last stretch into the mud.
    const swell = 1 + 0.32 * Math.max(0, (t - 0.82) / 0.18) ** 2;
    const knob = 1 + 0.06 * Math.sin(f2 * 2 * t * 6.28 + ph2);
    radii.push((r0 + (r1 - r0) * Math.sqrt(t)) * swell * knob);
  }
  return { points, radii };
}

export function buildRoots(o: RootOptions): RootMesh {
  const rand = rng(o.seed);
  const b = new Builder(o.tile ?? 0.7);
  const { cut } = o;
  const radial = o.radial;
  const small = Math.max(4, radial - 1);
  // The trunk: from its foot (ending in the air, held up by its roots) up into the kept bark, a little thinner than it
  // above the cut so the kept trunk covers the join, flaring where the roots leave it.
  const foot: V3 = [cut.x * 0.3, 0.7, cut.z * 0.3];
  const top: V3 = [cut.x, cut.y + 0.4, cut.z];
  const trunkAt = (h: number): V3 => {
    const t = (h - foot[1]) / (top[1] - foot[1]);
    return add(foot, sub(top, foot), Math.min(1, Math.max(0, t)));
  };
  const trunkR = (h: number) => {
    const t = Math.min(1, Math.max(0, (h - foot[1]) / (top[1] - foot[1])));
    return cut.radius * (0.94 + 0.28 * (1 - t) ** 2);
  };
  {
    const points: V3[] = [];
    const radii: number[] = [];
    // Closed under the foot: rounded off into the root crown, not a faceted cone hanging in the air.
    for (const [drop, r] of [[0.16, 0.38], [0.11, 0.72], [0.05, 0.93]] as const) {
      points.push(add(foot, [0, -drop, 0]));
      radii.push(cut.radius * r * 1.22);
    }
    for (let i = 0; i <= 8; i++) {
      const h = foot[1] + ((top[1] - foot[1]) * i) / 8;
      points.push(trunkAt(h));
      radii.push(trunkR(h));
    }
    b.tube({ points, radii }, radial + 6);
  }
  // Primary prop roots: leaving the trunk all round, from just over its foot to well up it; the higher a root leaves,
  // the further out it lands. Each arches out and up a little, then turns down and plunges nearly straight into the mud.
  const turn = rand() * Math.PI * 2;
  const lands: { at: V3; dir: V3; h: number }[] = [];
  for (let k = 0; k < PRIMARIES; k++) {
    const a = turn + (k / PRIMARIES) * Math.PI * 2 + (rand() - 0.5) * 0.45;
    const dir: V3 = [Math.cos(a), 0, Math.sin(a)];
    const h = foot[1] + 0.1 + (cut.y - 0.35 - foot[1] - 0.1) * rand() ** 0.85;
    const reach = 0.9 + 0.55 * h + rand() * 0.55;
    const c = trunkAt(h);
    const p0 = add(c, dir, trunkR(h) * 0.55);
    const a2 = a + (rand() - 0.5) * 0.35;
    const p3: V3 = [c[0] + Math.cos(a2) * reach, -BURY, c[2] + Math.sin(a2) * reach];
    // Hoops leave nearly level and fall steeply; the rest lean out and down more evenly.
    const hoop = rand();
    const p1 = add(add(p0, dir, reach * (0.25 + 0.3 * hoop)), [0, 1, 0], (0.05 + 0.25 * hoop) * (0.4 + 0.4 * h));
    const p2 = add(add(p3, dir, -reach * (0.04 + 0.1 * hoop)), [0, 1, 0], (0.35 + 0.4 * hoop) * (0.5 + h));
    const r0 = 0.05 + 0.014 * (h / cut.y) + rand() * 0.008;
    const s = strand(rand, p0, p1, p2, p3, o.along, r0, 0.033, 0.02 + rand() * 0.02);
    b.tube(s, radial);
    lands.push({ at: p3, dir, h });
    // Most fork on their way down: a second leg peels off sideways and outwards, landing beside the first.
    if (rand() < 0.75) {
      const t = 0.45 + rand() * 0.3;
      const i = Math.round(t * o.along);
      const f = s.points[i]!;
      const side = cross([0, 1, 0], dir);
      const sd = rand() < 0.5 ? -1 : 1;
      const out = 0.35 + rand() * 0.5;
      const e: V3 = [p3[0] + side[0] * sd * out + dir[0] * (0.2 + rand() * 0.35), -BURY, p3[2] + side[2] * sd * out + dir[2] * (0.2 + rand() * 0.35)];
      const tangent = norm(sub(s.points[Math.min(o.along, i + 1)]!, s.points[i - 1]!));
      const q1 = add(add(f, tangent, 0.18), side, sd * 0.14);
      const q2 = add(e, [0, 1, 0], f[1] * 0.7 + 0.15);
      b.tube(strand(rand, f, q1, q2, e, Math.max(6, Math.round(o.along * 0.65)), s.radii[i]! * 0.8, 0.028, 0.018), small);
    }
    // Some step on: a low arch from just above where they land, out to a second footing.
    if (rand() < 0.4) {
      const i = Math.round(o.along * 0.86);
      const f = s.points[i]!;
      const out = 0.45 + rand() * 0.45;
      const a3 = a + (rand() - 0.5) * 0.7;
      const e: V3 = [p3[0] + Math.cos(a3) * out, -BURY, p3[2] + Math.sin(a3) * out];
      const q1 = add(add(f, [Math.cos(a3), 0, Math.sin(a3)], out * 0.4), [0, 1, 0], 0.18);
      const q2 = add(e, [0, 1, 0], 0.3);
      b.tube(strand(rand, f, q1, q2, e, Math.max(5, Math.round(o.along * 0.5)), s.radii[i]! * 0.75, 0.025, 0.012), small);
    }
  }
  // The foot's own short legs: a few stout roots leaving the very bottom of the trunk and splaying steeply into the
  // mud, so the trunk divides into its roots rather than stopping in the air over them. (Their own stream: the rest of
  // the tree keeps its shape.)
  {
    const r2 = rng(o.seed ^ 0xf007);
    const legs = 5;
    const spin = r2() * Math.PI * 2;
    for (let k = 0; k < legs; k++) {
      const a = spin + (k / legs) * Math.PI * 2 + (r2() - 0.5) * 0.6;
      const dir: V3 = [Math.cos(a), 0, Math.sin(a)];
      const h = foot[1] - 0.02 + r2() * 0.12;
      const c = trunkAt(h);
      const p0 = add(c, dir, trunkR(h) * 0.35);
      const reach = 0.45 + r2() * 0.4;
      const p3: V3 = [c[0] + dir[0] * reach, -BURY, c[2] + dir[2] * reach];
      const p1 = add(p0, dir, reach * 0.35);
      const p2 = add(p3, [0, 1, 0], 0.35 + r2() * 0.15);
      b.tube(strand(r2, p0, p1, p2, p3, Math.max(6, Math.round(o.along * 0.5)), cut.radius * (0.42 + r2() * 0.1), 0.04, 0.015), small);
    }
  }
  // Drop roots: from the lower branches nearly straight down, the last stretch splitting into two legs.
  const hangers = [...o.hangers];
  for (let k = 0; k < DROPS && hangers.length; k++) {
    const p0 = hangers.splice(Math.floor(rand() * hangers.length), 1)[0]!;
    const drift: V3 = [(rand() - 0.5) * 0.4, 0, (rand() - 0.5) * 0.4];
    const fork: V3 = add([p0[0], 0.55 + rand() * 0.3, p0[2]], drift);
    const s = strand(rand, p0, add(p0, [0, -0.6, 0]), add(fork, [0, 0.6, 0]), fork, Math.max(6, Math.round(o.along * 0.7)), 0.03, 0.029, 0.025);
    b.tube(s, small);
    for (const sd of [-1, 1]) {
      const a = rand() * Math.PI * 2;
      const e: V3 = [fork[0] + Math.cos(a) * 0.3 * sd, -BURY, fork[2] + Math.sin(a) * 0.3 * sd];
      b.tube(strand(rand, fork, add(fork, [0, -0.15, 0]), add(e, [0, 0.3, 0]), e, 4, 0.028, 0.024, 0), small);
    }
  }
  return b.mesh();
}
