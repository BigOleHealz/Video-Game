import * as THREE from 'three/webgpu';
import { abs, attribute, color, cos, dot, float, Fn, fract, instancedDynamicBufferAttribute, max, mix, mx_noise_float, mx_worley_noise_float, normalGeometry, normalLocal, normalWorld, positionGeometry, positionView, sin, smoothstep, vec2, vec3 } from 'three/tsl';
import { RAYS, RayKind, rayPose, seaRays, WATER_LEVEL, waterClarity, type Land, type RayPose, type SeaRay } from '@game/shared';
import { SEE_THROUGH } from '../underwater';
import { causticLight, throughWater } from '../reef/water-light';

/**
 * Rays, built in code (no free model has a manta's real planform, and these are a few kilobytes of script instead of
 * a download): reef mantas, spotted eagle rays and southern stingrays. Each is a lofted disc, 1 unit across the
 * wings, nose to -Z: a planform (leading and trailing edge along the span) with an airfoil section, thick over the
 * body and knife-thin at the wingtips, plus the parts that make each species read: a manta's flat wide mouth and
 * rolled cephalic fins, an eagle ray's domed head and duck-bill snout, a stingray's raised eyes. Tails are thin tapered
 * tubes.
 *
 * The vertex stage flaps them: each point of a wing turns about the body's centre line by an angle that grows out to
 * the tip and runs as a wave along the chord (and lags towards the tip), so a manta's stroke rolls through the wing
 * like a bird's, and a stingray's margins ripple front to back. The markings are shaded from the body coordinates:
 * a reef manta's white shoulder patches and spotted belly, the eagle ray's white spots on navy, the stingray's mottled
 * olive back, dusted with sand while it lies on the bottom.
 */

/** Per vertex `ray`: signed span (-1 left tip .. 1 right tip), chord (0 leading .. 1 trailing edge), part, and top (1) or underside (0). */
const Part = { Disc: 0, Tail: 1, Fin: 2, Head: 3 } as const;

/** A planform: the leading and trailing edges' z at span fraction u (0 centre .. 1 tip), and the section's thickness above and below. */
interface Planform {
  lead: (u: number) => number;
  trail: (u: number) => number;
  top: (u: number) => number;
  under: (u: number) => number;
  /** A rise on top (eyes, spiracles), at (x, z). */
  bumps?: (x: number, z: number) => number;
  /** The wings' resting dihedral: height added at span fraction u. */
  lift: (u: number) => number;
}

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** An airfoil's thickness along the chord, 1 at its thickest (a third back), 0 at both edges. */
const airfoil = (c: number): number => (Math.sqrt(Math.max(0, c)) * (1 - c)) / 0.3849;

/** The three species' planforms (span 1). */
const PLANFORMS: Record<RayKind, Planform> = {
  [RayKind.Manta]: {
    // A wide, almost straight mouth across the front, a small step back past the eyes, then the long, swept, convex
    // leading edge out to a pointed tip well behind the head.
    lead: (u) => {
      const head = -0.215 + 0.01 * (u / 0.17) ** 4;
      const v = Math.max(0, (u - 0.2) / 0.8);
      const wing = -0.175 + 0.18 * v + 0.065 * v ** 4;
      return u < 0.17 ? head : u < 0.2 ? head + (wing - head) * smooth(0.17, 0.2, u) : wing;
    },
    // The trailing edge sweeps in concave from the tip to the back of the body and its pelvic fins.
    trail: (u) => 0.07 + 0.19 * (1 - u) ** 3 + 0.025 * (1 - smooth(0.02, 0.09, u)),
    top: (u) => 0.058 * (1 - smooth(0.04, 0.45, u)) + 0.006 * (1 - u) + 0.0012,
    under: (u) => 0.034 * (1 - smooth(0.04, 0.4, u)) + 0.004 * (1 - u) + 0.001,
    lift: (u) => 0.035 * u * u,
  },
  [RayKind.EagleRay]: {
    // The wing roots start behind the head (a separate part); the leading edge sweeps back hard to falcate tips.
    lead: (u) => -0.105 + 0.32 * Math.max(0, (u - 0.07) / 0.93) ** 1.6,
    trail: (u) => 0.215 + 0.11 * (1 - u) ** 2.4,
    top: (u) => 0.062 * (1 - smooth(0.03, 0.36, u)) + 0.005 * (1 - u) + 0.001,
    under: (u) => 0.03 * (1 - smooth(0.03, 0.32, u)) + 0.003 * (1 - u) + 0.001,
    lift: (u) => 0.04 * u * u,
  },
  [RayKind.Stingray]: {
    // A rhomboid disc with a blunt point at the snout and gently rounded corners.
    lead: (u) => 0.02 - 0.42 * (1 - u ** 1.18) ** (1 / 1.18),
    trail: (u) => 0.02 + 0.44 * (1 - u ** 1.32) ** (1 / 1.32),
    top: (u) => 0.066 * (1 - smooth(0.05, 0.42, u)) + 0.006 * (1 - u) + 0.001,
    under: (u) => 0.02 * (1 - smooth(0.05, 0.38, u)) + 0.002 * (1 - u) + 0.0008,
    // Raised eyes with the spiracles just behind them.
    bumps: (x, z) => {
      const g = (cx: number, cz: number, r: number, h: number) => h * Math.exp(-((Math.abs(x) - cx) ** 2 + (z - cz) ** 2) / (r * r));
      return g(0.055, -0.15, 0.018, 0.016) + g(0.06, -0.115, 0.016, 0.009);
    },
    lift: () => 0,
  },
};

/** Tail: where it starts (z), how long, and its radius at the root, as fractions of the span. */
const TAILS: Record<RayKind, { z: number; length: number; radius: number }> = {
  [RayKind.Manta]: { z: 0.2, length: 0.42, radius: 0.012 },
  [RayKind.EagleRay]: { z: 0.27, length: 1.55, radius: 0.012 },
  [RayKind.Stingray]: { z: 0.4, length: 0.95, radius: 0.022 },
};

/** How the wings move per species: stroke (rad at the tip), the chordwise wave, and the tip's lag. */
const STROKE: Record<RayKind, { amp: number; root: number; kz: number; kx: number }> = {
  [RayKind.Manta]: { amp: 0.62, root: 0.1, kz: 3.2, kx: 0.9 },
  [RayKind.EagleRay]: { amp: 0.66, root: 0.08, kz: 2.6, kx: 0.8 },
  // A stingray's margin ripples: a short wave running nose to tail, only out past the body.
  [RayKind.Stingray]: { amp: 0.3, root: 0.3, kz: 15, kx: 0 },
};

class Builder {
  pos: number[] = [];
  ray: number[] = [];
  index: number[] = [];
  vertex(x: number, y: number, z: number, s: number, c: number, part: number, top: number): number {
    this.pos.push(x, y, z);
    this.ray.push(s, c, part, top);
    return this.pos.length / 3 - 1;
  }
  /** A grid of vertices `rows` x `cols`, stitched into quads; `flip` reverses the winding. */
  grid(rows: number, cols: number, at: (r: number, k: number) => number, flip: boolean, wrap = false): void {
    for (let r = 0; r < rows - 1; r++) {
      for (let k = 0; k < (wrap ? cols : cols - 1); k++) {
        const k2 = (k + 1) % cols;
        const a = at(r, k);
        const b = at(r, k2);
        const c = at(r + 1, k2);
        const d = at(r + 1, k);
        if (flip) this.index.push(a, c, b, a, d, c);
        else this.index.push(a, b, c, a, c, d);
      }
    }
  }
  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('ray', new THREE.Float32BufferAttribute(this.ray, 4));
    g.setIndex(this.index);
    g.computeVertexNormals();
    return g;
  }
}

/**
 * A tapered tube along a centre line, rings of `sides`, closed at the tip: `at(t)` gives the centre and the half
 * width and half height at t (0 root .. 1 tip).
 */
function tube(b: Builder, rings: number, sides: number, part: number, at: (t: number) => { x: number; y: number; z: number; w: number; h: number }, capRoot: boolean): void {
  const ids: number[][] = [];
  for (let r = 0; r <= rings; r++) {
    const t = r / rings;
    const p = at(t);
    const row: number[] = [];
    for (let k = 0; k < sides; k++) {
      const a = (k / sides) * Math.PI * 2;
      const y = Math.sin(a);
      row.push(b.vertex(p.x + Math.cos(a) * p.w, p.y + y * p.h, p.z, p.x * 2, t, part, y > 0 ? 1 : 0));
    }
    ids.push(row);
  }
  b.grid(rings + 1, sides, (r, k) => ids[r]![k]!, true, true);
  const tip = at(1);
  const end = b.vertex(tip.x, tip.y, tip.z + (tip.z > at(0).z ? 0.004 : -0.004), tip.x * 2, 1, part, 1);
  for (let k = 0; k < sides; k++) b.index.push(ids[rings]![k]!, ids[rings]![(k + 1) % sides]!, end);
  if (capRoot) {
    const root = at(0);
    const start = b.vertex(root.x, root.y, root.z, root.x * 2, 0, part, 1);
    for (let k = 0; k < sides; k++) b.index.push(ids[0]![(k + 1) % sides]!, ids[0]![k]!, start);
  }
}

/** One species' body: 1 unit across the wings, nose to -Z, the underside's lowest point near y = 0 at the centre. */
export function rayGeometry(kind: RayKind): THREE.BufferGeometry {
  const f = PLANFORMS[kind];
  const b = new Builder();
  // Span stations from tip to tip, closer together towards the tips (where the wing narrows and bends most).
  const half = 18;
  const span: number[] = [];
  for (let i = -half; i <= half; i++) span.push(Math.sign(i) * Math.sin((Math.abs(i) / half) * (Math.PI / 2)) ** 0.85);
  const chords = 15;
  const chord: number[] = [];
  for (let j = 0; j <= chords; j++) chord.push(0.5 - 0.5 * Math.cos((j / chords) * Math.PI));
  const ids: [number[][], number[][]] = [[], []];
  span.forEach((s) => {
    const u = Math.abs(s);
    const lead = f.lead(u);
    const trail = Math.max(lead, f.trail(u));
    const rowTop: number[] = [];
    const rowUnder: number[] = [];
    for (const c of chord) {
      const x = s * 0.5;
      const z = lead + c * (trail - lead);
      const th = airfoil(c);
      const lift = f.lift(u);
      const bump = f.bumps ? f.bumps(x, z) * Math.min(1, th * 1.5) : 0;
      rowTop.push(b.vertex(x, lift + f.top(u) * th + bump, z, s, c, Part.Disc, 1));
      rowUnder.push(b.vertex(x, lift - f.under(u) * th, z, s, c, Part.Disc, 0));
    }
    ids[0].push(rowTop);
    ids[1].push(rowUnder);
  });
  b.grid(span.length, chord.length, (r, k) => ids[0][r]![k]!, false);
  b.grid(span.length, chord.length, (r, k) => ids[1][r]![k]!, true);

  // The tail, a thin whip from the back of the body (a stingray's thicker at the root, with a serrated spine on top).
  const t = TAILS[kind];
  tube(b, 14, 6, Part.Tail, (q) => ({ x: 0, y: 0.004 - q * 0.004, z: t.z + q * t.length, w: t.radius * (1 - q) ** 1.3 + 0.0012, h: t.radius * 0.8 * (1 - q) ** 1.3 + 0.001 }), true);
  if (kind === RayKind.Stingray) {
    // The barb: a flat blade lying along the tail a third of the way down.
    tube(b, 3, 4, Part.Tail, (q) => ({ x: 0, y: 0.017, z: 0.52 + q * 0.11, w: 0.006 * (1 - q) + 0.001, h: 0.0025 }), true);
  }

  if (kind === RayKind.Manta) {
    // Cephalic fins: a flat, slightly curled lobe either side of the mouth, angled forward and down.
    for (const side of [-1, 1]) {
      tube(b, 6, 6, Part.Fin, (q) => {
        // Broad at the root, narrowing and curling inward and down to a rounded tip.
        const curl = q * q * 0.018;
        return { x: side * (0.088 + q * 0.006 - curl), y: -0.008 - q * 0.02 - q * q * 0.012, z: -0.185 - q * 0.095, w: 0.022 * (1 - 0.55 * q ** 1.5), h: 0.005 * (1 - 0.4 * q) };
      }, true);
    }
  }
  if (kind === RayKind.EagleRay) {
    // The head: domed, standing out ahead of the wings, ending in a flat, rounded duck-bill snout.
    tube(b, 10, 10, Part.Head, (q) => {
      const w = q < 0.65 ? 0.062 - 0.012 * q : 0.054 * Math.sqrt(Math.max(0, 1 - ((q - 0.65) / 0.35) ** 2)) + 0.004;
      const h = (0.04 - 0.024 * q) * (q < 0.85 ? 1 : 1 - (q - 0.85) * 3);
      return { x: 0, y: 0.012 - q * 0.01, z: -0.06 - q * 0.21, w, h: Math.max(0.004, h) };
    }, false);
  }
  return b.geometry();
}

export interface RayQuality {
  /** Metres past which the biggest (a manta) isn't drawn; smaller species are cut sooner. */
  range: number;
  /** Fraction of stingrays kept. */
  keep: number;
  fromAbove: boolean;
}

export function rayQuality(tier: 'low' | 'medium' | 'high', refraction: boolean): RayQuality {
  if (tier === 'low') return { range: 50, keep: 0.5, fromAbove: false };
  if (tier === 'medium') return { range: 70, keep: 1, fromAbove: refraction };
  return { range: 90, keep: 1, fromAbove: refraction };
}

/** How far out each species is drawn, as a share of the tier's range. */
const SEEN: Record<RayKind, number> = { [RayKind.Manta]: 1, [RayKind.EagleRay]: 0.75, [RayKind.Stingray]: 0.45 };

interface Batch {
  kind: RayKind;
  rays: SeaRay[];
  mesh?: THREE.Mesh;
  geometry?: THREE.InstancedBufferGeometry;
  rows: THREE.InstancedBufferAttribute[];
  pose: THREE.InstancedBufferAttribute;
}

const matrix = new THREE.Matrix4();
const quat = new THREE.Quaternion();
const euler = new THREE.Euler(0, 0, 0, 'YXZ');
const at = new THREE.Vector3();
const scl = new THREE.Vector3();
const pose: RayPose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, scale: 1, phase: 0, beat: 0, rest: 0 };

export class SeaRays {
  readonly group = new THREE.Group();
  private batches: Batch[] = [];
  private materials: THREE.Material[] = [];
  private sources: THREE.BufferGeometry[] = [];
  private built = false;
  private all: SeaRay[];
  drawn = 0;
  private clock = 0;
  /** Holds every ray at this clock (for a slow screenshot harness); null runs on. */
  frozen: number | null = null;

  constructor(lands: readonly Land[], private readonly quality: RayQuality) {
    this.group.name = 'sea-rays';
    this.group.visible = false;
    const step = Math.max(1, Math.round(1 / quality.keep));
    let n = 0;
    this.all = seaRays(lands).filter((r) => r.kind !== RayKind.Stingray || n++ % step === 0);
    for (const kind of Object.values(RayKind)) {
      const rays = this.all.filter((r) => r.kind === kind);
      if (!rays.length) continue;
      const rows = [0, 1, 2].map(() => new THREE.InstancedBufferAttribute(new Float32Array(rays.length * 4), 4).setUsage(THREE.DynamicDrawUsage));
      const p = new THREE.InstancedBufferAttribute(new Float32Array(rays.length * 4), 4).setUsage(THREE.DynamicDrawUsage);
      this.batches.push({ kind, rays, rows, pose: p });
    }
  }

  get rays(): readonly SeaRay[] {
    return this.all;
  }

  /** Where the `n`th ray of a kind is at the last update's clock. */
  poseOf(kind: RayKind, n = 0): RayPose | null {
    const r = this.all.filter((a) => a.kind === kind)[n];
    return r ? rayPose(r, this.clock, { ...pose }) : null;
  }

  update(clock: number, camera: THREE.Camera): void {
    const seconds = this.frozen ?? clock;
    this.clock = seconds;
    const c = camera.position;
    const range = this.quality.range;
    const under = c.y < WATER_LEVEL;
    // Near enough to one of them (by its home and how far it roams) to bother.
    const near = this.all.some((r) => {
      const roam = r.kind === RayKind.Stingray ? Math.hypot(r.rx - r.x, r.rz - r.z) : Math.max(r.rx, r.rz) + Math.abs(r.side);
      return Math.hypot(r.x - c.x, r.z - c.z) < range * SEEN[r.kind] + roam;
    });
    const visible = near && (under || (this.quality.fromAbove && c.y < WATER_LEVEL + 30 && waterClarity(c.x, c.z) > SEE_THROUGH));
    this.group.visible = visible;
    this.drawn = 0;
    if (!visible) return;
    if (!this.built) this.build();
    for (const b of this.batches) {
      const limit = (range * SEEN[b.kind]) ** 2;
      const width = RAYS[b.kind]!.width;
      let n = 0;
      for (const r of b.rays) {
        rayPose(r, seconds, pose);
        if ((pose.x - c.x) ** 2 + (pose.y - c.y) ** 2 + (pose.z - c.z) ** 2 > limit) continue;
        quat.setFromEuler(euler.set(pose.pitch, pose.yaw, pose.roll));
        matrix.compose(at.set(pose.x, pose.y, pose.z), quat, scl.setScalar(width * pose.scale));
        const e = matrix.elements;
        for (let k = 0; k < 3; k++) b.rows[k]!.setXYZW(n, e[k]!, e[k + 4]!, e[k + 8]!, e[k + 12]!);
        b.pose.setXYZW(n, pose.phase, pose.beat, pose.rest, r.seed);
        n++;
      }
      b.geometry!.instanceCount = n;
      b.mesh!.visible = n > 0;
      if (n) {
        for (const a of [...b.rows, b.pose]) {
          a.clearUpdateRanges();
          a.addUpdateRange(0, n * 4);
          a.needsUpdate = true;
        }
      }
      this.drawn += n;
    }
  }

  private build(): void {
    this.built = true;
    for (const b of this.batches) {
      const source = rayGeometry(b.kind);
      this.sources.push(source);
      const g = new THREE.InstancedBufferGeometry();
      g.setAttribute('position', source.getAttribute('position'));
      g.setAttribute('normal', source.getAttribute('normal'));
      g.setAttribute('ray', source.getAttribute('ray'));
      g.setIndex(source.getIndex());
      g.setAttribute('mRow0', b.rows[0]!);
      g.setAttribute('mRow1', b.rows[1]!);
      g.setAttribute('mRow2', b.rows[2]!);
      g.setAttribute('mPose', b.pose);
      g.instanceCount = 0;
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
      const material = rayMaterial(b.kind, b.rows, b.pose);
      this.materials.push(material);
      const mesh = new THREE.Mesh(g, material);
      mesh.name = `sea-${RAYS[b.kind]!.name.toLowerCase().replace(/[^a-z]+/g, '-')}`;
      mesh.frustumCulled = false;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.visible = false;
      b.geometry = g;
      b.mesh = mesh;
      this.group.add(mesh);
    }
  }

  dispose(): void {
    for (const b of this.batches) b.geometry?.dispose();
    for (const g of this.sources) g.dispose();
    for (const m of this.materials) m.dispose();
    this.group.clear();
    this.batches = [];
  }
}

type F = THREE.Node<'float'>;
type V3 = THREE.Node<'vec3'>;

/** The skin and the stroke of one species. */
export function rayMaterial(kind: RayKind, rows: THREE.InstancedBufferAttribute[], poseAttr: THREE.InstancedBufferAttribute): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: kind === RayKind.Stingray ? 0.72 : 0.5, metalness: 0 });
  const r0 = instancedDynamicBufferAttribute(rows[0]!, 'vec4' as const);
  const r1 = instancedDynamicBufferAttribute(rows[1]!, 'vec4' as const);
  const r2 = instancedDynamicBufferAttribute(rows[2]!, 'vec4' as const);
  const state = instancedDynamicBufferAttribute(poseAttr, 'vec4' as const);
  const phase = state.x;
  const beat = state.y;
  const ray = attribute('ray', 'vec4');
  const st = STROKE[kind];
  const tail = TAILS[kind];

  /** The wing's angle at span fraction u and body z. */
  const angle = (u: F, z: F): F => {
    const w = smoothstep(st.root, 1, u).pow(0.9);
    return w.mul(beat).mul(st.amp).mul(sin(phase.sub(z.add(0.2).mul(st.kz)).sub(u.mul(st.kx))));
  };

  m.positionNode = Fn(() => {
    const p = positionGeometry;
    const n = normalGeometry;
    const part = ray.z;
    const sx = p.x.sign();
    const r = abs(p.x);
    const u = r.mul(2).min(1);
    const disc = float(1).sub(part.sub(Part.Disc).abs().min(1));
    // Wings (and the parts riding on them near the root) turn about the centre line; the angle's growth along the span
    // tips the normals a little further.
    const a = angle(u, p.z).mul(disc);
    const da = angle(u.add(0.02).min(1), p.z).sub(angle(u.sub(0.02).max(0), p.z)).div(0.04).mul(u).mul(disc);
    const ca = cos(a);
    const sa = sin(a);
    const x1 = sx.mul(r.mul(ca).sub(p.y.mul(sa)));
    const y1 = r.mul(sa).add(p.y.mul(ca));
    // The tail trails behind in a lazy S, swinging a little more on each stroke.
    const isTail = float(1).sub(part.sub(Part.Tail).abs().min(1));
    const tt = p.z.sub(tail.z).div(tail.length).clamp(0, 1);
    const swing = sin(phase.mul(0.5).sub(tt.mul(5))).mul(tt.pow(1.4)).mul(tail.length * 0.07).mul(isTail);
    const heave = sin(phase.sub(tt.mul(3))).mul(tt).mul(beat).mul(tail.length * 0.03).mul(isTail);
    const local = vec3(x1.add(swing), y1.add(heave), p.z);
    const b2 = a.add(da);
    const nr = n.x.mul(sx);
    const nl = vec3(sx.mul(nr.mul(cos(b2)).sub(n.y.mul(sin(b2)))), nr.mul(sin(b2)).add(n.y.mul(cos(b2))), n.z);
    // Size is in the matrix; normals go through its inverse transpose, near enough its rows scaled back.
    const kx = dot(r0.xyz, r0.xyz);
    const ky = dot(r1.xyz, r1.xyz);
    const kz = dot(r2.xyz, r2.xyz);
    normalLocal.assign(vec3(dot(r0.xyz, nl).div(kx), dot(r1.xyz, nl).div(ky), dot(r2.xyz, nl).div(kz)).normalize());
    return vec3(dot(r0.xyz, local).add(r0.w), dot(r1.xyz, local).add(r1.w), dot(r2.xyz, local).add(r2.w));
  })();

  // --- Skin, from body coordinates so the markings ride the wings. ---
  const p = positionGeometry.toVarying('vRayP');
  const rv = ray.toVarying('vRay');
  const top = rv.w;
  const part = rv.z;
  const s = rv.x;
  const c = rv.y;
  const ax = abs(p.x);
  const seed = state.w.toVarying('vRaySeed');
  const grain = mx_noise_float(p.mul(70).add(seed.mul(13))).mul(0.5).add(0.5);
  let topCol: V3;
  let underCol: V3;
  switch (kind) {
    case RayKind.Manta: {
      // Reef manta: coal-black back with two white shoulder patches, opening out from behind the head and fading back
      // along the wing in a soft chevron; a black head and mouth; a white belly with a few black spots between the gill
      // slits (each animal's own), and dark margins on the underside's trailing edges and tips.
      const black = color(0x15171b);
      // Each patch: a triangle from behind the eye out along the front of the wing (a thin black rim kept at the leading
      // edge), its inner side running back towards the midline, its back edge fading out over the wing.
      const back = p.z.add(0.18);
      const inner = smoothstep(0.0, 0.03, ax.sub(float(0.085).add(back.mul(0.15))));
      const outer = float(1).sub(smoothstep(-0.03, 0.03, ax.sub(float(0.36).sub(back.mul(1.1)))));
      const rim = smoothstep(0.04, 0.1, c);
      const shoulder = inner.mul(outer).mul(rim).mul(float(1).sub(smoothstep(0.1, 0.2, back)));
      const patchEdge = mx_noise_float(p.mul(22).add(seed.mul(5))).mul(0.25);
      const white = smoothstep(0.35, 0.6, shoulder.add(patchEdge));
      topCol = mix(black, color(0xdcdcd4), white.mul(0.92));
      topCol = topCol.mul(grain.mul(0.18).add(0.91));
      const belly = color(0xe9e7e0);
      const gills = smoothstep(0.05, 0.06, ax).mul(float(1).sub(smoothstep(0.085, 0.095, ax))).mul(smoothstep(-0.14, -0.13, p.z)).mul(float(1).sub(smoothstep(-0.03, -0.02, p.z)));
      const slit = float(1).sub(smoothstep(0.08, 0.2, abs(fract(p.z.add(0.14).div(0.022)).sub(0.5)))).mul(gills);
      const spots = float(1).sub(smoothstep(0.1, 0.2, mx_worley_noise_float(p.xz.mul(34).add(vec2(seed.mul(31), seed.mul(17))))));
      // Each manta's own scatter of spots on the belly between and behind the gills (some have many, some few).
      const spotZone = float(1).sub(smoothstep(0.08, 0.16, ax)).mul(smoothstep(-0.1, -0.04, p.z)).mul(float(1).sub(smoothstep(0.1, 0.18, p.z))).mul(smoothstep(0.2, 0.6, mx_noise_float(p.xz.mul(9).add(seed.mul(23))).add(0.45)));
      const margin = smoothstep(0.78, 0.98, c).mul(smoothstep(0.2, 0.5, abs(s))).add(smoothstep(0.82, 0.97, abs(s)));
      const mouth = float(1).sub(smoothstep(0.0, 0.03, c)).mul(float(1).sub(smoothstep(0.1, 0.13, ax)));
      underCol = mix(belly, color(0x1d1e22), max(max(slit.mul(0.85), spots.mul(spotZone)), max(margin.min(1).mul(0.8), mouth)));
      break;
    }
    case RayKind.EagleRay: {
      // Spotted eagle ray: deep inky navy with white spots and rings, smaller towards the wingtips; a white belly.
      const ink = color(0x141c2a);
      const cell = mx_worley_noise_float(vec2(p.x, p.z).mul(24).add(vec2(seed.mul(9), 0)));
      const size = mix(float(0.36), float(0.2), abs(s));
      const spot = float(1).sub(smoothstep(size.mul(0.75), size, cell));
      const ring = smoothstep(size.mul(0.45), size.mul(0.6), cell).mul(float(1).sub(smoothstep(size.mul(0.75), size, cell)));
      const ringy = smoothstep(0.55, 0.62, fract(seed.mul(7.3).add(cell.mul(0))));
      topCol = mix(ink, color(0xe6e8ea), mix(spot, ring, ringy.mul(0.6)).mul(0.9));
      topCol = topCol.mul(grain.mul(0.16).add(0.92));
      underCol = mix(color(0xeeeeea), color(0x9aa0a8), smoothstep(0.85, 0.99, abs(s)).add(smoothstep(0.85, 1, c)).min(1).mul(0.6));
      break;
    }
    default: {
      // Southern stingray: olive grey-brown, mottled, darker over the body; a white belly with a grey rim. While it
      // lies on the bottom it's dusted with sand.
      const mott = mx_noise_float(p.mul(9).add(seed.mul(7))).mul(0.5).add(0.5);
      const olive = mix(color(0x5c5644), color(0x6c6752), mott);
      const body = float(1).sub(smoothstep(0.08, 0.3, ax));
      topCol = olive.mul(float(1).sub(body.mul(0.18))).mul(grain.mul(0.2).add(0.9));
      const rest = state.z.toVarying('vRayRest');
      const dust = smoothstep(-0.4, 0.8, mx_noise_float(p.mul(16).add(seed.mul(3))).mul(0.6).add(mx_noise_float(p.mul(55)).mul(0.4)));
      topCol = mix(topCol, color(0xb8ab88), dust.mul(rest).mul(0.45));
      underCol = mix(color(0xefece4), color(0x8e8a80), smoothstep(0.8, 0.98, abs(s)).add(smoothstep(0.88, 1, c)).min(1).mul(0.7));
      break;
    }
  }
  // Eyes: dark beads at the head's sides (manta, eagle ray) or on top (stingray).
  const eye = kind === RayKind.Stingray ? vec2(0.055, -0.152) : kind === RayKind.Manta ? vec2(0.112, -0.188) : vec2(0.058, -0.17);
  const eyeD = vec2(ax.sub(eye.x), p.z.sub(eye.y)).length();
  const eyes = float(1).sub(smoothstep(0.006, 0.011, eyeD)).mul(float(kind === RayKind.Stingray ? 1 : 0).add(top.mul(0)));
  const sideEyes = kind === RayKind.Stingray ? float(0) : float(1).sub(smoothstep(0.006, 0.01, eyeD));
  // Tails and fins: dark on top, paler under; a stingray's tail the colour of its back.
  const isTail = float(1).sub(part.sub(Part.Tail).abs().min(1));
  const isFin = float(1).sub(part.sub(Part.Fin).abs().min(1));
  let base: V3 = mix(underCol, topCol, top);
  base = mix(base, mix(topCol.mul(0.9), color(0x2a2c30), float(kind === RayKind.Stingray ? 0 : 1)), isTail);
  base = mix(base, mix(color(0x2a2b2e), color(0x8f8e8a), float(1).sub(top).mul(0.6)), isFin);
  base = mix(base, color(0x050505), max(eyes, sideEyes));
  m.colorNode = throughWater(base);
  // Light off the sand and the water round it reaches the belly a little.
  m.emissiveNode = causticLight(0.6).mul(base).mul(normalWorld.y.max(0)).add(throughWater(base).mul(normalWorld.y.negate().max(0)).mul(0.22));
  // The skin's faint sheen breaks up with distance.
  m.roughnessNode = float(kind === RayKind.Stingray ? 0.72 : 0.5).add(smoothstep(3, 30, positionView.z.negate()).mul(0.2));
  m.side = THREE.FrontSide;
  return m;
}
