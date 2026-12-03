import * as THREE from 'three/webgpu';
import { abs, attribute, cos, dot, faceDirection, float, Fn, instancedDynamicBufferAttribute, max, mix, mx_noise_float, mx_worley_noise_float, normalGeometry, normalLocal, normalView, normalWorld, positionGeometry, positionView, sin, smoothstep, step, vec3 } from 'three/tsl';
import { createRng, denOut, DenKind, morayDens, PIPE_LENGTH, PIPE_RADIUS, ROCK_HOLE_DEPTH, ROCK_SIZE, WATER_LEVEL, waterClarity, type Land, type MorayDen } from '@game/shared';
import { SEE_THROUGH } from '../underwater';
import { causticLight, throughWater } from './water-light';

/**
 * Moray eels in their dens (shared morays.ts places them): green morays in lengths of old pipe on the shipwreck,
 * spotted morays in holes in rocks on the reefs. Each shows its head and the front of its body, sways, works its jaw
 * to breathe, turns to watch a diver who comes near, and lunges out with its mouth wide at one who comes too close.
 *
 * Everything is built here in code (no download): the eel is a lofted body 1 unit long (snout at the origin, tail
 * down +Z) whose mouth is split along the lip line, so the lower jaw can drop and show the pale mouth and the teeth.
 * The vertex stage bends each eel out of its den: the part outside curves toward where it is looking and sways, the
 * part inside runs straight back along the den and vanishes past its depth. Pipes and rocks are plain instanced meshes.
 */

type F = THREE.Node<'float'>;
type V3 = THREE.Node<'vec3'>;

/** How the eels are drawn on a tier: how far out an eel and a den are drawn, and whether they show from above the surface. */
export interface MorayQuality {
  eelRange: number;
  denRange: number;
  fromAbove: boolean;
}

export function morayQuality(tier: 'low' | 'medium' | 'high', refraction: boolean): MorayQuality {
  if (tier === 'low') return { eelRange: 20, denRange: 34, fromAbove: false };
  if (tier === 'medium') return { eelRange: 30, denRange: 46, fromAbove: refraction };
  return { eelRange: 38, denRange: 56, fromAbove: refraction };
}

// ---------------------------------------------------------------------------------------------------------------
// The eel's body.

/** Stations along the body (s: 0 snout .. 1 tail tip): half-width, half-height and the centre line's height, as fractions of the length. */
const PROFILE: readonly (readonly [number, number, number, number])[] = [
  [0, 0.004, 0.0055, -0.0075],
  [0.006, 0.0105, 0.0135, -0.0055],
  [0.016, 0.0138, 0.0198, -0.0028],
  [0.03, 0.0168, 0.026, 0],
  [0.05, 0.0195, 0.0315, 0.003],
  [0.08, 0.0235, 0.04, 0.005],
  [0.115, 0.0275, 0.05, 0.006],
  [0.16, 0.0295, 0.0555, 0.004],
  [0.3, 0.0295, 0.057, 0.002],
  [0.5, 0.026, 0.053, 0],
  [0.7, 0.02, 0.045, 0],
  [0.85, 0.0135, 0.034, 0],
  [0.95, 0.0075, 0.021, 0],
  [1, 0.0012, 0.006, 0],
];

function profileAt(s: number): [number, number, number] {
  for (let i = 1; i < PROFILE.length; i++) {
    const a = PROFILE[i - 1]!;
    const b = PROFILE[i]!;
    if (s <= b[0]) {
      const k = (s - a[0]) / (b[0] - a[0]);
      const t = k * k * (3 - 2 * k);
      return [a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, a[3] + (b[3] - a[3]) * t];
    }
  }
  const l = PROFILE.at(-1)!;
  return [l[1], l[2], l[3]];
}

/** The dorsal fin's height (a fleshy ridge from just behind the head round to the tail) and the anal fin's under the back half. */
const smoothJs = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const dorsal = (s: number): number => smoothJs(0.095, 0.22, s) * (0.009 + 0.006 * s) * (1 - smoothJs(0.985, 1, s));
const anal = (s: number): number => smoothJs(0.44, 0.6, s) * (0.006 + 0.007 * (s - 0.44)) * (1 - smoothJs(0.985, 1, s));

/** Where the gape ends (the jaw's hinge, s) and the angle round the body (from the top) of the lip line. */
export const HINGE_S = 0.08;
const LIP = (96 * Math.PI) / 180;
/** The lip line's height at the hinge: the jaw turns about a line across the head there. */
export const PIVOT_Y = profileAt(HINGE_S)[2] + Math.cos(LIP) * profileAt(HINGE_S)[1];

/** Angles round the body (rad, 0 at the top, + toward +x). The upper arc and the lower arc share the lip line, each with its own vertices. */
const deg = (d: number) => (d * Math.PI) / 180;
const UPPER = [-96, -81, -64, -45, -26, -9, 0, 9, 26, 45, 64, 81, 96].map(deg);
const LOWER = [96, 114, 132, 150, 168, 174, 180, 186, 192, 210, 228, 246, 264].map(deg);
const RING = UPPER.length + LOWER.length;

/** A ring's cross-section point at angle `a` round the body at `s`. */
function ringPoint(s: number, a: number): [number, number] {
  const [w, h, c] = profileAt(s);
  const ca = Math.cos(a);
  // A little flatter under the belly, and the fins as thin ridges along the top and under the tail.
  const fin = ca > 0 ? dorsal(s) * Math.max(0, 1 - Math.abs(a) / deg(9)) ** 1.5 : anal(s) * Math.max(0, 1 - Math.abs(Math.abs(a) - Math.PI) / deg(12)) ** 1.5;
  return [Math.sin(a) * w, c + ca * h * (ca < 0 ? 0.94 : 1) + Math.sign(ca) * fin];
}

/**
 * The eel, 1 unit long: snout at the origin, tail down +Z. Attributes: `eelBody` = (s, angle / pi, jaw weight,
 * part: 0 skin, 1 tooth, 2 eye, 3 pupil).
 */
export function morayGeometry(): THREE.BufferGeometry {
  const stations: number[] = [];
  const head = [0, 0.003, 0.008, 0.014, 0.021, 0.029, 0.038, 0.048, 0.058, 0.066, 0.073, HINGE_S, 0.09, 0.102, 0.117, 0.135, 0.16, 0.19, 0.23];
  stations.push(...head);
  for (let s = 0.27; s < 0.955; s += 0.045) stations.push(s);
  stations.push(0.965, 0.98, 0.992, 1);

  const pos: number[] = [];
  const nor: number[] = [];
  const body: number[] = [];
  const index: number[] = [];
  const vert = (x: number, y: number, z: number, s: number, a: number, jaw: number, part: number): number => {
    pos.push(x, y, z);
    nor.push(0, 0, 0);
    body.push(s, a / Math.PI, jaw, part);
    return pos.length / 3 - 1;
  };
  const rings: number[][] = [];
  for (const s of stations) {
    const jaw = s < HINGE_S - 1e-6 ? 1 : 0;
    const ring: number[] = [];
    for (const a of UPPER) {
      const [x, y] = ringPoint(s, a);
      ring.push(vert(x, y, s, s, a, 0, 0));
    }
    for (const a of LOWER) {
      const [x, y] = ringPoint(s, a);
      ring.push(vert(x, y, s, s, a > Math.PI ? a - 2 * Math.PI : a, jaw, 0));
    }
    rings.push(ring);
  }
  // Skin between rings: the upper arc's quads and the lower arc's, never across the lip line.
  const strip = (r0: number[], r1: number[], from: number, to: number): void => {
    for (let k = from; k < to; k++) index.push(r0[k]!, r1[k]!, r0[k + 1]!, r0[k + 1]!, r1[k]!, r1[k + 1]!);
  };
  for (let r = 0; r < rings.length - 1; r++) {
    strip(rings[r]!, rings[r + 1]!, 0, UPPER.length - 1);
    strip(rings[r]!, rings[r + 1]!, UPPER.length, RING - 1);
  }
  // Caps: the snout's two halves (upper lip, lower jaw) and the tail tip.
  const first = rings[0]!;
  const snoutTop = vert(0, -0.0012, -0.0035, 0, 0, 0, 0);
  const snoutBottom = vert(0, -0.0035, -0.0015, 0, 1, 1, 0);
  for (let k = 0; k < UPPER.length - 1; k++) index.push(snoutTop, first[k]!, first[k + 1]!);
  for (let k = UPPER.length; k < RING - 1; k++) index.push(snoutBottom, first[k]!, first[k + 1]!);
  const last = rings.at(-1)!;
  const tail = vert(0, 0, 1.004, 1, 0, 0, 0);
  for (let k = 0; k < UPPER.length - 1; k++) index.push(tail, last[k + 1]!, last[k]!);
  for (let k = UPPER.length; k < RING - 1; k++) index.push(tail, last[k + 1]!, last[k]!);
  // Close the lip line behind the hinge: a thin quad strip joining the two arcs there would be degenerate, so the
  // seams are left as matching vertices and their normals are averaged below.

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  // Behind the hinge the lip line is just skin: give each seam pair one normal so it doesn't show as a crease.
  const n = g.getAttribute('normal') as THREE.BufferAttribute;
  for (let r = 0; r < rings.length; r++) {
    if (stations[r]! < HINGE_S - 1e-6) continue;
    const ring = rings[r]!;
    for (const [i, j] of [[ring[UPPER.length - 1]!, ring[UPPER.length]!], [ring[0]!, ring[RING - 1]!]] as const) {
      const x = n.getX(i) + n.getX(j);
      const y = n.getY(i) + n.getY(j);
      const z = n.getZ(i) + n.getZ(j);
      const l = Math.hypot(x, y, z) || 1;
      n.setXYZ(i, x / l, y / l, z / l);
      n.setXYZ(j, x / l, y / l, z / l);
    }
  }
  const skinVerts = pos.length / 3;
  const skinIndex = index.length;

  // Teeth: small fangs along both lips, pointing in and across the mouth (hidden inside the closed mouth), longer in front.
  const rng = createRng(0x7ee7);
  const tooth = (s: number, side: number, lower: boolean): void => {
    const a = side * LIP;
    const [x, y] = ringPoint(s, a);
    const len = (0.0052 + (s < 0.022 ? 0.0035 : 0)) * (0.8 + rng.next() * 0.4);
    const dir = new THREE.Vector3(-side * 0.62, lower ? 0.78 : -0.78, -0.12).normalize();
    const root = new THREE.Vector3(x - side * 0.0006, y, s);
    const tip = root.clone().addScaledVector(dir, len);
    const w = 0.0014;
    const b0 = root.clone().add(new THREE.Vector3(0, 0, w));
    const b1 = root.clone().add(new THREE.Vector3(side * w * 0.8, 0, -w * 0.6));
    const b2 = root.clone().add(new THREE.Vector3(-side * w * 0.8, 0, -w * 0.6));
    const jaw = lower ? 1 : 0;
    const t = vert(tip.x, tip.y, tip.z, s, a, jaw, 1);
    const i0 = vert(b0.x, b0.y, b0.z, s, a, jaw, 1);
    const i1 = vert(b1.x, b1.y, b1.z, s, a, jaw, 1);
    const i2 = vert(b2.x, b2.y, b2.z, s, a, jaw, 1);
    index.push(i0, i1, t, i1, i2, t, i2, i0, t);
  };
  for (const side of [-1, 1]) {
    for (let s = 0.006; s < HINGE_S - 0.006; s += 0.0058) {
      tooth(s, side, false);
      tooth(s + 0.0029, side, true);
    }
  }
  // Eyes: beads high on the head, a pale iris round a dark pupil.
  for (const side of [-1, 1]) {
    const s = 0.034;
    const a = side * deg(52);
    const [x, y] = ringPoint(s, a);
    const out = new THREE.Vector3(Math.sin(a), Math.cos(a) * 0.9, -0.12).normalize();
    const r = 0.0056;
    const centre = new THREE.Vector3(x, y, s).addScaledVector(out, r * 0.35);
    const rows = 6;
    const cols = 10;
    const grid: number[][] = [];
    for (let i = 0; i <= rows; i++) {
      const row: number[] = [];
      for (let k = 0; k <= cols; k++) {
        const th = (i / rows) * Math.PI;
        const ph = (k / cols) * Math.PI * 2;
        // A sphere with its pole along `out`.
        const t1 = new THREE.Vector3().crossVectors(out, new THREE.Vector3(0, 0, 1)).normalize();
        const t2 = new THREE.Vector3().crossVectors(out, t1);
        const d = out.clone().multiplyScalar(Math.cos(th)).addScaledVector(t1, Math.sin(th) * Math.cos(ph)).addScaledVector(t2, Math.sin(th) * Math.sin(ph));
        const p = centre.clone().addScaledVector(d, r);
        row.push(vert(p.x, p.y, p.z, s, a, 0, th < 0.62 ? 3 : 2));
      }
      grid.push(row);
    }
    for (let i = 0; i < rows; i++) for (let k = 0; k < cols; k++) index.push(grid[i]![k]!, grid[i + 1]![k]!, grid[i]![k + 1]!, grid[i]![k + 1]!, grid[i + 1]![k]!, grid[i + 1]![k + 1]!);
  }
  // Normals for the teeth and eyes (flat enough to compute after the skin's are fixed).
  const all = new THREE.BufferGeometry();
  all.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  all.setIndex(index.slice(skinIndex));
  all.computeVertexNormals();
  const extra = all.getAttribute('normal');
  const normals = new Float32Array(pos.length);
  normals.set((n.array as Float32Array).subarray(0, skinVerts * 3));
  for (let i = skinVerts; i < pos.length / 3; i++) normals.set([extra.getX(i), extra.getY(i), extra.getZ(i)], i * 3);
  all.dispose();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  g.setAttribute('eelBody', new THREE.Float32BufferAttribute(body, 4));
  g.setIndex(index);
  return g;
}

// ---------------------------------------------------------------------------------------------------------------
// The dens.

/** A length of pipe: mouth at the origin, running back along +Z, open at both ends, a flange round the mouth. `den` is how far inside a point is (0 outside). */
export function pipeGeometry(): THREE.BufferGeometry {
  const sides = 20;
  const pos: number[] = [];
  const den: number[] = [];
  const index: number[] = [];
  const rng = createRng(0x919e);
  const dents = Array.from({ length: 4 }, () => [rng.next() * Math.PI * 2, rng.next() * PIPE_LENGTH, 0.01 + rng.next() * 0.012] as const);
  const radius = (r: number, a: number, z: number): number => {
    let k = r;
    for (const [da, dz, depth] of dents) k -= depth * Math.max(0, Math.cos(a - da)) ** 4 * Math.exp(-(((z - dz) / 0.25) ** 2));
    return k;
  };
  const ring = (r: number, z: number, inside: number): number => {
    const start = pos.length / 3;
    for (let k = 0; k <= sides; k++) {
      const a = (k / sides) * Math.PI * 2;
      const rr = radius(r, a, z);
      pos.push(Math.cos(a) * rr, Math.sin(a) * rr, z);
      den.push(inside);
    }
    return start;
  };
  const join = (a: number, b: number, flip: boolean): void => {
    for (let k = 0; k < sides; k++) {
      if (flip) index.push(a + k, a + k + 1, b + k, a + k + 1, b + k + 1, b + k);
      else index.push(a + k, b + k, a + k + 1, a + k + 1, b + k, b + k + 1);
    }
  };
  const inner = PIPE_RADIUS - 0.014;
  const steps = 10;
  // Outside, flange at the mouth.
  const fl0 = ring(PIPE_RADIUS + 0.055, -0.02, 0);
  const fl1 = ring(PIPE_RADIUS + 0.055, 0.03, 0);
  const fl2 = ring(PIPE_RADIUS, 0.03, 0);
  join(fl0, fl1, false);
  join(fl1, fl2, false);
  let prev = fl2;
  for (let i = 1; i <= steps; i++) {
    const r = ring(PIPE_RADIUS, 0.03 + ((PIPE_LENGTH - 0.03) * i) / steps, 0);
    join(prev, r, false);
    prev = r;
  }
  // The far rim, then the bore back to the mouth, darkening inward.
  const rimIn = ring(inner, PIPE_LENGTH, 0.3);
  join(prev, rimIn, false);
  prev = rimIn;
  for (let i = steps - 1; i >= 0; i--) {
    const z = (PIPE_LENGTH * i) / steps;
    const r = ring(inner, z - (i === 0 ? 0.02 : 0), Math.min(1, 0.15 + (z / PIPE_LENGTH) * 3) * (z < 0.25 ? z / 0.25 : 1));
    join(prev, r, false);
    prev = r;
  }
  // The flange's face, from the bore out to its rim.
  join(prev, fl0, false);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('den', new THREE.Float32BufferAttribute(den, 1));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/**
 * A boulder with a hole in its side: the hole's mouth at the origin, its bore running back along +Z into the rock to
 * a closed end, the ground ROCK_MOUTH_HEIGHT below. Built round the hole: rings of the bore, a rounded lip, then the
 * rock's lumpy surface out to the far side. `den` is how far into the hole a point is.
 */
export function denRockGeometry(seed: number): THREE.BufferGeometry {
  const rng = createRng(seed);
  const a = ROCK_SIZE.x;
  const b = ROCK_SIZE.y;
  const c = ROCK_SIZE.z;
  const centre = new THREE.Vector3(0, 0, c);
  // Lumps: a few broad swellings and some smaller knobs, from a sum of turned cosines.
  const lumps = Array.from({ length: 16 }, (_, i) => ({ d: new THREE.Vector3(rng.next() - 0.5, rng.next() - 0.5, rng.next() - 0.5).normalize(), k: i < 4 ? 1.5 : i < 9 ? 4 + rng.next() * 3 : 10 + rng.next() * 8, amp: i < 4 ? 0.09 : i < 9 ? 0.035 : 0.006, ph: rng.next() * 6 }));
  const bump = (d: THREE.Vector3): number => lumps.reduce((t, l) => t + l.amp * Math.cos(l.k * d.dot(l.d) * Math.PI + l.ph), 0);
  const sides = 34;
  const pos: number[] = [];
  const den: number[] = [];
  const index: number[] = [];
  const rows: number[] = [];
  const ring = (f: (phi: number) => [number, number, number], inside: number): void => {
    rows.push(pos.length / 3);
    for (let k = 0; k <= sides; k++) {
      const p = f((k / sides) * Math.PI * 2);
      pos.push(...p);
      den.push(inside);
    }
  };
  const hole = 0.17;
  // The back of the hole: a cap, then rings of the bore widening out to the mouth.
  const back = ROCK_HOLE_DEPTH;
  pos.push(0, -0.02, back + 0.02);
  den.push(1);
  const capIndex = 0;
  const bore = 6;
  for (let i = 0; i <= bore; i++) {
    const t = i / bore;
    const z = back * (1 - t) + 0.04 * t;
    const r = hole * (0.62 + 0.38 * t ** 0.7);
    ring((phi) => [Math.cos(phi) * r * (1 + 0.08 * Math.sin(phi * 3 + i)), Math.sin(phi) * r * 0.86 - 0.02 * (1 - t), z], Math.min(1, (1 - t) * 1.4 + 0.08));
  }
  // The lip, rolling out from the bore onto the rock's face.
  const surface = (theta: number, phi: number, rough: number): [number, number, number] => {
    const d = new THREE.Vector3(Math.sin(theta) * Math.cos(phi), Math.sin(theta) * Math.sin(phi), -Math.cos(theta));
    const k = 1 + bump(d) * rough;
    return [centre.x + d.x * a * k, centre.y + d.y * b * k, centre.z + d.z * c * k];
  };
  const lip = Math.asin(Math.min(0.9, (hole * 1.35) / Math.min(a, b)));
  ring((phi) => {
    const [x, y, z] = surface(lip, phi, 0);
    return [x * 0.82, y * 0.82, z * 0.4 - 0.01];
  }, 0.05);
  const steps = 24;
  for (let i = 0; i <= steps; i++) {
    const theta = lip + (Math.PI - lip) * (i / steps) ** 1.1;
    const rough = smoothJs(lip, lip + 0.5, theta);
    ring((phi) => surface(theta, phi, rough), 0);
  }
  for (let r = 0; r < rows.length - 1; r++) {
    const p = rows[r]!;
    const q = rows[r + 1]!;
    for (let k = 0; k < sides; k++) index.push(p + k, q + k, p + k + 1, p + k + 1, q + k, q + k + 1);
  }
  const firstRow = rows[0]!;
  for (let k = 0; k < sides; k++) index.push(capIndex, firstRow + k, firstRow + k + 1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('den', new THREE.Float32BufferAttribute(den, 1));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

// ---------------------------------------------------------------------------------------------------------------
// Materials.

/** A normal bumped by `height` (its screen-space slope: perturbNormalArb, Mikkelsen 2010), as manatee.ts does. */
function bumped(height: F): V3 {
  return Fn(() => {
    const dHdx = height.dFdx();
    const dHdy = height.dFdy();
    const sx = positionView.dFdx();
    const sy = positionView.dFdy();
    const n = normalView;
    const r1 = sy.cross(n);
    const r2 = n.cross(sx);
    const det = sx.dot(r1).mul(faceDirection);
    const grad = det.sign().mul(dHdx.mul(r1).add(dHdy.mul(r2)));
    return det.abs().mul(n).sub(grad).normalize();
  })();
}

/** The eel's skin and motion. Per instance: the den frame's three matrix rows (scaled to the eel's length), and two poses. */
function eelMaterial(rows: THREE.InstancedBufferAttribute[], poseA: THREE.InstancedBufferAttribute, poseB: THREE.InstancedBufferAttribute): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.34, metalness: 0 });
  m.side = THREE.DoubleSide;
  const r0 = instancedDynamicBufferAttribute(rows[0]!, 'vec4' as const);
  const r1 = instancedDynamicBufferAttribute(rows[1]!, 'vec4' as const);
  const r2 = instancedDynamicBufferAttribute(rows[2]!, 'vec4' as const);
  const pa = instancedDynamicBufferAttribute(poseA, 'vec4' as const);
  const pb = instancedDynamicBufferAttribute(poseB, 'vec4' as const);
  const eel = attribute('eelBody', 'vec4');

  m.positionNode = Fn(() => {
    const p = positionGeometry;
    const n = normalGeometry;
    const out = pa.x.max(0.005);
    const gape = pa.y;
    const phase = pa.z;
    const lookYaw = pb.x;
    const lookPitch = pb.y;
    const depth = pb.z;
    const swayAmp = pb.w;
    // The lower jaw turns down about the hinge.
    const g = gape.mul(eel.z);
    const cg = cos(g);
    const sg = sin(g);
    const dy = p.y.sub(PIVOT_Y);
    const dz = p.z.sub(HINGE_S);
    const jy = dy.mul(cg).add(dz.mul(sg)).add(PIVOT_Y);
    const jz = dz.mul(cg).sub(dy.mul(sg)).add(HINGE_S);
    const ny = n.y.mul(cg).add(n.z.mul(sg));
    const nz = n.z.mul(cg).sub(n.y.mul(sg));
    // Along the den: the part outside (free > 0) curves toward the look and sways; the rest runs straight back in.
    const s = eel.x;
    const free = out.sub(s).max(0);
    const k = free.div(out);
    const ty = lookYaw.mul(k).negate();
    const tp = lookPitch.mul(k);
    const sway = swayAmp.mul(sin(phase.sub(free.mul(11)))).mul(smoothstep(0, 0.1, free));
    const sx = lookYaw.mul(free).mul(free).div(out.mul(2)).add(sway);
    const sy = lookPitch.mul(free).mul(free).div(out.mul(2));
    const sz = s.sub(out);
    // Past the den's depth the body is out of sight: fold it onto its centre line.
    const shown = float(1).sub(step(depth, s.sub(out)));
    const ox = p.x.mul(shown);
    const oy = jy.mul(shown);
    const oz = jz.sub(s).mul(shown);
    // Turn the cross-section with the heading: pitch about x, then yaw about y.
    const cp = cos(tp);
    const sp = sin(tp);
    const y1 = oy.mul(cp).sub(oz.mul(sp));
    const z1 = oy.mul(sp).add(oz.mul(cp));
    const cy = cos(ty);
    const sy2 = sin(ty);
    const x2 = ox.mul(cy).add(z1.mul(sy2));
    const z2 = ox.mul(sy2).negate().add(z1.mul(cy));
    const ny1 = ny.mul(cp).sub(nz.mul(sp));
    const nz1 = ny.mul(sp).add(nz.mul(cp));
    const nx2 = n.x.mul(cy).add(nz1.mul(sy2));
    const nz2 = n.x.mul(sy2).negate().add(nz1.mul(cy));
    const local = vec3(sx.add(x2), sy.add(y1), sz.add(z2));
    const nl = vec3(nx2, ny1, nz2);
    normalLocal.assign(vec3(dot(r0.xyz, nl), dot(r1.xyz, nl), dot(r2.xyz, nl)).normalize());
    return vec3(dot(r0.xyz, local).add(r0.w), dot(r1.xyz, local).add(r1.w), dot(r2.xyz, local).add(r2.w));
  })();

  // Skin, in the body's own coordinates so the pattern rides with it.
  const P = positionGeometry.toVarying('vEelP');
  const B = eel.toVarying('vEelB');
  const species = pa.w.toVarying('vEelSpecies');
  const s = B.x;
  const ang = abs(B.y);
  const part = B.w;
  const below = smoothstep(0.55, 0.85, ang);
  const headness = float(1).sub(smoothstep(0.08, 0.16, s));
  // Green moray: olive green over a darker ground, with faint darker mottling and a yellower, paler belly.
  const mot = mx_noise_float(P.mul(38)).mul(0.5).add(0.5);
  let green: V3 = mix(vec3(0.2, 0.27, 0.06), vec3(0.32, 0.38, 0.1), mot);
  green = mix(green, vec3(0.27, 0.29, 0.1), below.mul(0.45));
  green = green.mul(mx_noise_float(P.mul(90)).mul(0.08).add(0.97));
  // Spotted moray: pale cream crowded with dark brown freckles, finer and denser on the head.
  const freq = mix(float(70), float(150), headness);
  const cell = mx_worley_noise_float(P.mul(freq).add(vec3(3.1, 0, 7.7)));
  const spots = float(1).sub(smoothstep(0.3, 0.42, cell));
  const pale = mix(vec3(0.62, 0.56, 0.36), vec3(0.7, 0.66, 0.5), below);
  const spotted = mix(pale, vec3(0.12, 0.075, 0.05), spots.mul(float(1).sub(below.mul(0.35))));
  let skin: V3 = mix(green, spotted, species);
  // The small dark gill opening, low on the side behind the head.
  const gill = float(1).sub(smoothstep(0.004, 0.009, abs(s.sub(0.118)))).mul(float(1).sub(smoothstep(0.03, 0.08, abs(ang.sub(0.56)))));
  skin = skin.mul(float(1).sub(gill.mul(0.7)));
  // A dark line along the lips.
  const lips = float(1).sub(smoothstep(0.012, 0.03, abs(ang.sub(LIP / Math.PI)))).mul(float(1).sub(smoothstep(HINGE_S - 0.004, HINGE_S + 0.006, s)));
  skin = skin.mul(float(1).sub(lips.mul(0.45)));
  // Teeth white; eyes a pale gold ring round a black pupil.
  skin = mix(skin, vec3(0.86, 0.84, 0.76), smoothstep(0.5, 0.9, part).mul(float(1).sub(smoothstep(1.5, 1.9, part))));
  skin = mix(skin, vec3(0.8, 0.74, 0.46), smoothstep(1.5, 1.9, part));
  skin = mix(skin, vec3(0.01, 0.01, 0.01), smoothstep(2.5, 2.9, part));
  // Inside the mouth (the skin's back faces): pale, fading to black down the throat.
  const mouth = vec3(0.55, 0.42, 0.38).mul(float(1).sub(smoothstep(0.03, 0.11, s)));
  const outside = faceDirection.mul(0.5).add(0.5);
  const base = mix(mouth, skin, outside.max(smoothstep(0.5, 0.9, part)));
  m.colorNode = throughWater(base);
  m.emissiveNode = causticLight(0.6).mul(base).mul(normalWorld.y.max(0)).mul(outside);
  m.roughnessNode = mix(float(0.75), mix(float(0.5), float(0.15), smoothstep(1.5, 1.9, part)), outside);
  // Skin creases: fine wrinkles round the body, stronger at the neck where it bends, gone past a few metres.
  const near = float(1).sub(smoothstep(1.5, 6, positionView.z.negate()));
  const crease = float(1).sub(abs(mx_noise_float(P.mul(vec3(140, 140, 420))))).pow(4);
  const neck = smoothstep(0.08, 0.14, s).mul(float(1).sub(smoothstep(0.3, 0.45, s)));
  const skinH = crease.mul(neck.mul(0.6).add(0.4)).mul(0.0009).mul(near).mul(float(1).sub(smoothstep(0.5, 0.9, part)));
  m.normalNode = bumped(skinH);
  return m;
}

/** Rusted pipe with growth on it, dark down the bore. */
function pipeMaterial(): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.92, metalness: 0 });
  m.side = THREE.DoubleSide;
  const inside = attribute('den', 'float');
  const p = positionGeometry;
  const n1 = mx_noise_float(p.mul(9)).mul(0.5).add(0.5);
  const n2 = mx_noise_float(p.mul(31).add(5)).mul(0.5).add(0.5);
  const n3 = mx_noise_float(p.mul(4).add(11)).mul(0.5).add(0.5);
  let col: V3 = mix(vec3(0.26, 0.12, 0.05), vec3(0.4, 0.2, 0.08), n1);
  col = mix(col, vec3(0.1, 0.07, 0.05), smoothstep(0.55, 0.75, n2).mul(0.6));
  // Growth: a green-brown algal turf over most of the top, pink coralline crusts and a few orange sponge blobs.
  const top = smoothstep(-0.2, 0.6, normalWorld.y);
  col = mix(col, vec3(0.2, 0.22, 0.1), smoothstep(0.35, 0.6, n3).mul(top).mul(0.85));
  col = mix(col, vec3(0.7, 0.36, 0.1), smoothstep(0.78, 0.82, mx_noise_float(p.mul(14).add(2)).mul(0.5).add(0.5)));
  // Flaking rust: dark pits and scabs.
  const flakes = smoothstep(0.62, 0.7, mx_noise_float(p.mul(48).add(7)).mul(0.5).add(0.5));
  col = mix(col, vec3(0.07, 0.045, 0.03), flakes.mul(0.7));
  const dark = float(1).sub(inside.mul(0.97));
  col = col.mul(dark);
  m.colorNode = throughWater(col);
  m.emissiveNode = causticLight(0.6).mul(col).mul(normalWorld.y.max(0));
  const pipeH = mx_noise_float(p.mul(20)).mul(0.0025).add(flakes.mul(-0.0015)).add(smoothstep(0.35, 0.6, n3).mul(top).mul(0.003)).mul(float(1).sub(smoothstep(3, 14, positionView.z.negate())));
  m.normalNode = bumped(pipeH);
  return m;
}

/** Reef rock: grey-brown limestone crusted with coralline algae and turf, the hole going black inside. */
function rockMaterial(): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.95, metalness: 0 });
  m.side = THREE.DoubleSide;
  const inside = attribute('den', 'float');
  const p = positionGeometry;
  const n1 = mx_noise_float(p.mul(3.5)).mul(0.5).add(0.5);
  const n2 = mx_noise_float(p.mul(13).add(3)).mul(0.5).add(0.5);
  const n3 = mx_noise_float(p.mul(40).add(9)).mul(0.5).add(0.5);
  let col: V3 = mix(vec3(0.17, 0.155, 0.12), vec3(0.3, 0.27, 0.2), n1);
  col = col.mul(n3.mul(0.6).add(0.65));
  // Turf algae over the top and much of the sides, pink-grey coralline crust in patches, a few yellow sponges.
  const top = smoothstep(-0.3, 0.7, normalWorld.y);
  col = mix(col, mix(vec3(0.13, 0.15, 0.06), vec3(0.24, 0.24, 0.1), n3), smoothstep(0.35, 0.6, n2).mul(top).mul(0.9));
  col = mix(col, vec3(0.4, 0.3, 0.24), smoothstep(0.68, 0.74, mx_noise_float(p.mul(7).add(1)).mul(0.5).add(0.5)).mul(0.5));
  col = mix(col, vec3(0.62, 0.5, 0.16), smoothstep(0.8, 0.84, mx_noise_float(p.mul(11).add(17)).mul(0.5).add(0.5)).mul(0.9));
  col = col.mul(float(1).sub(inside.mul(1.6).min(0.985)));
  m.colorNode = throughWater(col);
  m.emissiveNode = causticLight(0.6).mul(col).mul(normalWorld.y.max(0));
  m.roughnessNode = max(float(0.85), inside);
  // Pitted, knobbly limestone.
  const rockH = mx_noise_float(p.mul(14)).mul(0.008).add(mx_noise_float(p.mul(45).add(4)).mul(0.0018)).mul(float(1).sub(smoothstep(4, 18, positionView.z.negate())));
  m.normalNode = bumped(rockH);
  return m;
}

// ---------------------------------------------------------------------------------------------------------------
// The view and the eels' behaviour.

/** What one eel is doing (kept between frames for the dens near the camera). */
export interface EelState {
  out: number;
  gape: number;
  yaw: number;
  pitch: number;
  /** Seconds into a lunge (-1 when not lunging), seconds until it may lunge again, and seconds it stays shy after one. */
  lunge: number;
  cooldown: number;
  shy: number;
}

export interface Diver {
  x: number;
  y: number;
  z: number;
}

const LUNGE_TIME = 1.15;
const toLocal = new THREE.Matrix4();
const frame = new THREE.Matrix4();
const v = new THREE.Vector3();
const q = new THREE.Quaternion();
const e = new THREE.Euler(0, 0, 0, 'YXZ');
const one = new THREE.Vector3(1, 1, 1);
const scaled = new THREE.Vector3();
const at = new THREE.Vector3();

/**
 * One eel's behaviour this frame: idle, watching the nearest diver, lunging, or shy after a lunge. `diver` is the
 * nearest diver in the den's frame (the way out is -Z), or null.
 */
export function stepEel(d: Pick<MorayDen, 'length' | 'seed'>, st: EelState, t: number, dt: number, diver: Diver | null): void {
  const L = d.length;
  // The nearest diver, in the den's frame (out is -Z).
  const best = diver ? Math.hypot(diver.x, diver.y, diver.z) : Infinity;
  const lx = diver?.x ?? 0;
  const ly = diver?.y ?? 0;
  const lz = diver?.z ?? 0;
  const ahead = -lz;
  const off = Math.atan2(Math.hypot(lx, ly), Math.max(1e-3, ahead));
  const seed = d.seed;
  const maxOut = Math.min(0.62 * L, 0.98);
  st.cooldown = Math.max(0, st.cooldown - dt);
  st.shy = Math.max(0, st.shy - dt);
  if (st.lunge < 0 && st.cooldown <= 0 && best < 0.9 + 0.65 * L && ahead > 0.15 && off < 0.95) {
    st.lunge = 0;
    st.cooldown = 4.5 + seed * 3;
  }
  const ease = (k: number) => 1 - Math.exp(-dt * k);
  const aimYaw = Math.max(-0.85, Math.min(0.85, Math.atan2(lx, Math.max(0.05, ahead))));
  const aimPitch = Math.max(-0.55, Math.min(0.6, Math.atan2(ly, Math.max(0.05, Math.hypot(ahead, lx)))));
  if (st.lunge >= 0) {
    // Out fast with the mouth wide, a snap of the jaws at the end of the reach, then back into the den.
    const u = st.lunge;
    st.lunge += dt;
    if (u < 0.16) {
      const k = u / 0.16;
      st.out += (maxOut - st.out) * Math.min(1, k * k * 1.6 + 0.2);
      st.gape += (0.78 - st.gape) * Math.min(1, 0.5 + k);
    } else if (u < 0.42) {
      st.out = maxOut;
      st.gape = u < 0.3 ? 0.78 : u < 0.36 ? 0.78 * (1 - (u - 0.3) / 0.06) : 0.05;
    } else {
      st.out += (0.08 * L - st.out) * ease(5);
      st.gape += (0.15 - st.gape) * ease(6);
    }
    if (best < 6) {
      st.yaw += (aimYaw - st.yaw) * ease(14);
      st.pitch += (aimPitch - st.pitch) * ease(14);
    }
    if (st.lunge > LUNGE_TIME) {
      st.lunge = -1;
      st.shy = 2.6;
    }
    return;
  }
  // Breathing: the mouth opens and closes every couple of seconds, wider when it's watching someone.
  const watching = best < 6.5 && ahead > -0.2;
  const breath = 0.5 - 0.5 * Math.cos(t * ((2 * Math.PI) / (1.7 + seed * 0.8)) + seed * 20);
  const gapeTarget = (watching ? 0.12 : 0.04) + breath ** 1.4 * (watching ? 0.5 : 0.38);
  st.gape += (gapeTarget - st.gape) * ease(10);
  // How far out: idle drifting in and out, further when watching, back in when shy or crowded, and now and then
  // it pulls right in for a while.
  const drift = 0.5 + 0.5 * Math.sin(t * 0.13 + seed * 31) * Math.sin(t * 0.071 + seed * 7);
  const hides = Math.sin(t * 0.045 + seed * 50) > 0.82;
  let outTarget = L * (0.17 + 0.14 * drift);
  if (hides) outTarget = 0.07 * L;
  if (watching) outTarget = Math.min(maxOut, L * 0.34);
  if (st.shy > 0 || best < 0.55) outTarget = 0.07 * L;
  st.out += (outTarget - st.out) * ease(st.shy > 0 ? 4 : 1.6);
  // Where it looks: a slow wander, or at the diver.
  const wanderYaw = 0.38 * Math.sin(t * 0.21 + seed * 13) + 0.12 * Math.sin(t * 0.57 + seed * 3);
  const wanderPitch = 0.26 + 0.12 * Math.sin(t * 0.17 + seed * 5);
  st.yaw += ((watching ? aimYaw : wanderYaw) - st.yaw) * ease(watching ? 3 : 1);
  st.pitch += ((watching ? aimPitch : wanderPitch) - st.pitch) * ease(watching ? 3 : 1);
}

export class MorayView {
  readonly group = new THREE.Group();
  readonly dens: readonly MorayDen[];
  private states: (EelState | null)[];
  private built = false;
  private eelGeometry?: THREE.InstancedBufferGeometry;
  private eelMesh?: THREE.Mesh;
  private rows: THREE.InstancedBufferAttribute[] = [];
  private poseA?: THREE.InstancedBufferAttribute;
  private poseB?: THREE.InstancedBufferAttribute;
  private pipes?: THREE.InstancedMesh;
  private rocks: THREE.InstancedMesh[] = [];
  private disposables: { dispose(): void }[] = [];
  /** Holds every eel at this clock for screenshots; null runs on. */
  frozen: number | null = null;
  /** Eels and dens drawn last update. */
  drawn = 0;
  densDrawn = 0;
  private last = 0;

  constructor(
    lands: readonly Land[],
    private readonly quality: MorayQuality,
  ) {
    this.group.name = 'morays';
    this.group.visible = false;
    this.dens = morayDens(lands);
    this.states = this.dens.map(() => null);
  }

  /** Holds den `i`'s eel in a pose (debug and screenshots); null lets it go. */
  readonly held = new Map<number, { out: number; gape: number; yaw: number; pitch: number }>();
  pose(i: number, p: { out: number; gape: number; yaw: number; pitch: number } | null): void {
    if (p) this.held.set(i, p);
    else this.held.delete(i);
  }

  /** Makes the eel in den `i` lunge now (debug and screenshots). */
  lunge(i: number): void {
    const st = this.states[i];
    if (st) {
      st.lunge = 0;
      st.cooldown = 6;
    }
  }

  private build(): void {
    this.built = true;
    const cap = this.dens.length;
    const body = morayGeometry();
    this.rows = [0, 1, 2].map(() => new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage));
    this.poseA = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.poseB = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage);
    const g = new THREE.InstancedBufferGeometry();
    for (const name of ['position', 'normal', 'eelBody']) g.setAttribute(name, body.getAttribute(name));
    g.setIndex(body.getIndex());
    g.setAttribute('mRow0', this.rows[0]!);
    g.setAttribute('mRow1', this.rows[1]!);
    g.setAttribute('mRow2', this.rows[2]!);
    g.setAttribute('mPoseA', this.poseA);
    g.setAttribute('mPoseB', this.poseB);
    g.instanceCount = 0;
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    this.eelGeometry = g;
    const material = eelMaterial(this.rows, this.poseA, this.poseB);
    this.eelMesh = new THREE.Mesh(g, material);
    this.eelMesh.name = 'moray-eels';
    this.eelMesh.frustumCulled = false;
    this.group.add(this.eelMesh);
    this.disposables.push(g, body, material);

    const pipeG = pipeGeometry();
    const pipeM = pipeMaterial();
    this.pipes = new THREE.InstancedMesh(pipeG, pipeM, cap);
    this.pipes.name = 'moray-pipes';
    this.disposables.push(pipeG, pipeM, this.pipes);
    const rockM = rockMaterial();
    this.disposables.push(rockM);
    for (const seed of [0x51c, 0x9e3]) {
      const rg = denRockGeometry(seed);
      const mesh = new THREE.InstancedMesh(rg, rockM, cap);
      mesh.name = 'moray-rocks';
      this.rocks.push(mesh);
      this.disposables.push(rg, mesh);
    }
    for (const mesh of [this.pipes, ...this.rocks]) {
      mesh.count = 0;
      mesh.frustumCulled = false;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.group.add(mesh);
    }
  }

  /** Each frame: seconds of animation time, the frame's length, the camera, and the divers an eel may react to. */
  update(clock: number, dt: number, camera: THREE.Camera, divers: readonly Diver[]): void {
    const seconds = this.frozen ?? clock;
    const step = this.frozen !== null ? 0 : Math.min(0.1, Math.max(0, dt));
    this.last = seconds;
    const c = camera.position;
    const under = c.y < WATER_LEVEL;
    const range = this.quality.denRange;
    const near = this.dens.some((d) => (d.x - c.x) ** 2 + (d.z - c.z) ** 2 < range * range);
    const visible = near && (under || (this.quality.fromAbove && c.y < WATER_LEVEL + 30 && waterClarity(c.x, c.z) > SEE_THROUGH));
    this.group.visible = visible;
    this.drawn = 0;
    this.densDrawn = 0;
    if (!visible) {
      this.states.fill(null);
      return;
    }
    if (!this.built) this.build();
    const pipes = this.pipes!;
    let nEel = 0;
    let nPipe = 0;
    const nRock = [0, 0];
    const eelRange2 = this.quality.eelRange ** 2;
    this.dens.forEach((d, i) => {
      const dist2 = (d.x - c.x) ** 2 + (d.y - c.y) ** 2 + (d.z - c.z) ** 2;
      if (dist2 > range * range) {
        this.states[i] = null;
        return;
      }
      e.set(d.pitch, d.yaw, 0);
      q.setFromEuler(e);
      frame.compose(at.set(d.x, d.y, d.z), q, scaled.setScalar(d.size));
      if (d.kind === DenKind.Pipe) pipes.setMatrixAt(nPipe++, frame);
      else {
        const which = i % 2;
        this.rocks[which]!.setMatrixAt(nRock[which]!++, frame);
      }
      this.densDrawn++;
      if (dist2 > eelRange2) {
        this.states[i] = null;
        return;
      }
      const st = (this.states[i] ??= { out: 0.25 * d.length, gape: 0.1, yaw: 0, pitch: 0, lunge: -1, cooldown: 2, shy: 0 });
      frame.compose(at.set(d.x, d.y, d.z), q, one);
      toLocal.copy(frame).invert();
      const hold = this.held.get(i);
      if (hold) Object.assign(st, hold, { lunge: -1 });
      else {
        let nearest: Diver | null = null;
        let best = Infinity;
        for (const p of divers) {
          v.set(p.x, p.y, p.z).applyMatrix4(toLocal);
          const dist = v.lengthSq();
          if (dist < best) {
            best = dist;
            nearest = { x: v.x, y: v.y, z: v.z };
          }
        }
        stepEel(d, st, seconds, step, nearest);
      }
      // The eel's frame: the den's, scaled to its length.
      frame.compose(at.set(d.x, d.y, d.z), q, scaled.setScalar(d.length));
      const el = frame.elements;
      for (let r = 0; r < 3; r++) this.rows[r]!.setXYZW(nEel, el[r]!, el[r + 4]!, el[r + 8]!, el[r + 12]!);
      const sway = (st.lunge >= 0 ? 0.005 : 0.016) * (0.7 + 0.3 * Math.sin(seconds * 0.4 + d.seed * 11));
      this.poseA!.setXYZW(nEel, st.out / d.length, st.gape, seconds * (st.lunge >= 0 ? 4 : 1.7) + d.seed * 40, d.species);
      this.poseB!.setXYZW(nEel, st.yaw, st.pitch, d.depth / d.length, sway);
      nEel++;
    });
    pipes.count = nPipe;
    pipes.instanceMatrix.needsUpdate = true;
    this.rocks.forEach((m, k) => {
      m.count = nRock[k]!;
      m.instanceMatrix.needsUpdate = true;
    });
    this.drawn = nEel;
    const g = this.eelGeometry!;
    g.instanceCount = nEel;
    this.eelMesh!.visible = nEel > 0;
    for (const a of [...this.rows, this.poseA!, this.poseB!]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, Math.max(1, nEel) * 4);
      a.needsUpdate = true;
    }
  }

  /** Where den `i`'s eel's snout is (for tests and aiming a screenshot), and what it's doing. */
  eelOf(i: number): { x: number; y: number; z: number; out: number; gape: number; lunging: boolean; denX: number; denY: number; denZ: number; yaw: number } | null {
    const d = this.dens[i];
    if (!d) return null;
    const st = this.states[i];
    const o = denOut(d);
    const out = st?.out ?? 0;
    return { x: d.x + o.x * out, y: d.y + o.y * out, z: d.z + o.z * out, out, gape: st?.gape ?? 0, lunging: (st?.lunge ?? -1) >= 0, denX: d.x, denY: d.y, denZ: d.z, yaw: d.yaw };
  }

  get clock(): number {
    return this.last;
  }

  dispose(): void {
    for (const x of this.disposables) x.dispose();
    this.disposables = [];
    this.group.clear();
  }
}
