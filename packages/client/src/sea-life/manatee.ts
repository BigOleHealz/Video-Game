import * as THREE from 'three/webgpu';
import { mx_noise_float, positionLocal, vertexColor } from 'three/tsl';

/**
 * A West Indian manatee built in code: there is no free, realistic manatee model (the CC0 ones are
 * stylised low-poly). The body is a lofted surface of measured proportions (a blunt muzzle, a
 * barrel body about a third as wide as it is long, a narrow tail stock and the round paddle tail),
 * with two flippers, skinned to four bones so the tail strokes up and down. Grey-brown skin with
 * mottling from noise; lighter underneath. Length 1 along -Z (nose forward), centred on the body.
 */

/** Stations along the body (0 nose .. 1 tail tip): half-width, half-height and the centre line's height, as fractions of the length. */
const PROFILE: readonly (readonly [number, number, number, number])[] = [
  // The muzzle: broad, deep at the lip and carried low, the face turned a little down.
  [0, 0.03, 0.035, -0.06],
  [0.02, 0.062, 0.07, -0.055],
  [0.05, 0.078, 0.085, -0.045],
  [0.09, 0.082, 0.084, -0.03],
  // The neck is barely there: a slight waist behind the head.
  [0.13, 0.086, 0.084, -0.016],
  [0.18, 0.11, 0.1, -0.005],
  [0.25, 0.138, 0.118, 0],
  [0.35, 0.158, 0.134, 0.005],
  [0.45, 0.163, 0.138, 0.005],
  [0.55, 0.152, 0.128, 0],
  [0.63, 0.122, 0.1, -0.006],
  [0.71, 0.08, 0.064, -0.01],
  [0.78, 0.052, 0.036, -0.012],
  // The paddle: wide and thin.
  [0.81, 0.08, 0.022, -0.012],
  [0.86, 0.135, 0.018, -0.012],
  [0.91, 0.158, 0.016, -0.012],
  [0.95, 0.145, 0.014, -0.012],
  [0.98, 0.1, 0.012, -0.012],
  [1, 0.02, 0.008, -0.012],
];

/** Bones along the body (t): the head, the middle (the root), and two in the tail. */
const BONES = [0.14, 0.45, 0.68, 0.84] as const;
const SEGMENTS = 28;
const RINGS_PER_SPAN = 3;

function sample(t: number): [number, number, number] {
  for (let i = 1; i < PROFILE.length; i++) {
    const a = PROFILE[i - 1]!;
    const b = PROFILE[i]!;
    if (t <= b[0]) {
      const k = (t - a[0]) / (b[0] - a[0]);
      // Smoothstep between stations so the silhouette has no creases.
      const s = k * k * (3 - 2 * k);
      return [a[1] + (b[1] - a[1]) * s, a[2] + (b[2] - a[2]) * s, a[3] + (b[3] - a[3]) * s];
    }
  }
  const last = PROFILE.at(-1)!;
  return [last[1], last[2], last[3]];
}

/** Skin weights for station t: shared between the two nearest bones. */
function weights(t: number): [number, number, number, number] {
  if (t <= BONES[0]) return [0, 1, 0, 0];
  for (let i = 1; i < BONES.length; i++) {
    if (t <= BONES[i]!) {
      const k = (t - BONES[i - 1]!) / (BONES[i]! - BONES[i - 1]!);
      return [i - 1, 1 - k, i, k];
    }
  }
  return [BONES.length - 1, 1, 0, 0];
}

interface Build {
  positions: number[];
  colors: number[];
  skinIndex: number[];
  skinWeight: number[];
  index: number[];
}

const BACK = new THREE.Color(0.15, 0.14, 0.12);
const BELLY = new THREE.Color(0.25, 0.235, 0.21);

function body(out: Build): void {
  const ts: number[] = [];
  for (let i = 0; i < PROFILE.length - 1; i++) for (let k = 0; k < RINGS_PER_SPAN; k++) ts.push(PROFILE[i]![0] + ((PROFILE[i + 1]![0] - PROFILE[i]![0]) * k) / RINGS_PER_SPAN);
  ts.push(1);
  const base = out.positions.length / 3;
  // Nose cap.
  const [, , c0] = sample(0);
  out.positions.push(0, c0, -0.5 - 0.004);
  out.colors.push(BELLY.r, BELLY.g, BELLY.b);
  out.skinIndex.push(0, 0, 0, 0);
  out.skinWeight.push(1, 0, 0, 0);
  for (const t of ts) {
    const [w, h, c] = sample(t);
    const [i0, w0, i1, w1] = weights(t);
    for (let s = 0; s < SEGMENTS; s++) {
      const a = (s / SEGMENTS) * Math.PI * 2;
      const x = Math.cos(a);
      const y = Math.sin(a);
      // A slightly flat belly and a rounder back.
      const yy = y < 0 ? y * 0.92 : y;
      out.positions.push(x * w, c + yy * h, t - 0.5);
      const belly = Math.max(0, Math.min(1, 0.5 - y * 0.9));
      const col = BACK.clone().lerp(BELLY, belly);
      out.colors.push(col.r, col.g, col.b);
      out.skinIndex.push(i0, i1, 0, 0);
      out.skinWeight.push(w0, w1, 0, 0);
    }
  }
  // Tail tip cap.
  const [, , c1] = sample(1);
  out.positions.push(0, c1, 0.5 + 0.004);
  out.colors.push(BACK.r, BACK.g, BACK.b);
  out.skinIndex.push(BONES.length - 1, 0, 0, 0);
  out.skinWeight.push(1, 0, 0, 0);
  const ring = (r: number, s: number) => base + 1 + r * SEGMENTS + (s % SEGMENTS);
  for (let s = 0; s < SEGMENTS; s++) out.index.push(base, ring(0, s + 1), ring(0, s));
  for (let r = 0; r < ts.length - 1; r++) {
    for (let s = 0; s < SEGMENTS; s++) {
      out.index.push(ring(r, s), ring(r, s + 1), ring(r + 1, s));
      out.index.push(ring(r, s + 1), ring(r + 1, s + 1), ring(r + 1, s));
    }
  }
  const tip = base + 1 + ts.length * SEGMENTS;
  for (let s = 0; s < SEGMENTS; s++) out.index.push(tip, ring(ts.length - 1, s), ring(ts.length - 1, s + 1));
}

/** A flipper: a flat rounded paddle off the side, swept back and down. */
function flipper(out: Build, side: 1 | -1): void {
  const base = out.positions.length / 3;
  const rootT = 0.22;
  const [w, h, c] = sample(rootT);
  const n = 10;
  const len = 0.15;
  const pts: [number, number, number][] = [];
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI;
    // Outline: half an ellipse from the root, length `len`, chord 0.07.
    const along = Math.sin(a) * len;
    const chord = Math.cos(a) * 0.035;
    pts.push([along, chord, 0]);
  }
  const sweep = 0.55;
  const droop = 0.6;
  for (const thick of [0.008, -0.008]) {
    for (const [along, chord] of pts) {
      const ox = side * (w * 0.85 + along * Math.cos(droop) * Math.cos(sweep));
      const oy = c - h * 0.45 - along * Math.sin(droop) + thick;
      const oz = rootT - 0.5 + chord + along * Math.sin(sweep) * 0.6;
      out.positions.push(ox, oy, oz);
      out.colors.push(BACK.r * 0.9, BACK.g * 0.9, BACK.b * 0.9);
      out.skinIndex.push(0, 1, 0, 0);
      out.skinWeight.push(0.7, 0.3, 0, 0);
    }
  }
  const m = n + 1;
  for (let i = 1; i < n; i++) {
    const tri = side > 0 ? [base, base + i, base + i + 1] : [base, base + i + 1, base + i];
    out.index.push(...tri);
    const bot = side > 0 ? [base + m, base + m + i + 1, base + m + i] : [base + m, base + m + i, base + m + i + 1];
    out.index.push(...bot);
  }
  for (let i = 0; i < n; i++) out.index.push(base + i, base + m + i, base + i + 1, base + i + 1, base + m + i, base + m + i + 1);
}

/** The shared geometry and material, built once. */
let shared: { geometry: THREE.BufferGeometry; material: THREE.Material } | null = null;

function parts(): { geometry: THREE.BufferGeometry; material: THREE.Material } {
  if (shared) return shared;
  const out: Build = { positions: [], colors: [], skinIndex: [], skinWeight: [], index: [] };
  body(out);
  flipper(out, 1);
  flipper(out, -1);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(out.positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(out.colors, 3));
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(out.skinIndex, 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(out.skinWeight, 4));
  geometry.setIndex(out.index);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  const material = new THREE.MeshStandardNodeMaterial({ roughness: 0.82, metalness: 0 });
  // Mottled, algae-dusted skin: two octaves of noise on the colour, a little on the roughness.
  const p = positionLocal.mul(34);
  const mottle = mx_noise_float(p).mul(0.5).add(mx_noise_float(p.mul(3.7)).mul(0.25));
  material.colorNode = vertexColor().mul(mottle.mul(0.35).add(1));
  material.roughnessNode = mottle.mul(0.12).add(0.8);
  shared = { geometry, material };
  return shared;
}

export interface ManateeRig {
  root: THREE.Object3D;
  mesh: THREE.SkinnedMesh;
  bones: THREE.Bone[];
}

/** A new manatee, `length` metres long. */
export function createManatee(length: number): ManateeRig {
  const { geometry, material } = parts();
  const bones = BONES.map((t, i) => {
    const b = new THREE.Bone();
    b.name = ['head', 'body', 'tail', 'paddle'][i]!;
    b.position.set(0, 0, t - 0.5);
    return b;
  });
  // The middle is the root; the head hangs off it forward, the tail bones backward in a chain.
  const [head, mid, tail, paddle] = bones as [THREE.Bone, THREE.Bone, THREE.Bone, THREE.Bone];
  mid.add(head);
  mid.add(tail);
  tail.add(paddle);
  head.position.set(0, 0, BONES[0] - BONES[1]);
  tail.position.set(0, 0, BONES[2] - BONES[1]);
  paddle.position.set(0, 0, BONES[3] - BONES[2]);
  mid.position.set(0, 0, BONES[1] - 0.5);
  const mesh = new THREE.SkinnedMesh(geometry, material);
  mesh.add(mid);
  mesh.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(bones));
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  const root = new THREE.Group();
  root.add(mesh);
  root.scale.setScalar(length);
  return { root, mesh, bones };
}

/** Poses the tail stroke (phase in radians) and how hard it beats (0..1). */
export function strokeManatee(rig: ManateeRig, phase: number, effort: number): void {
  const [head, , tail, paddle] = rig.bones as [THREE.Bone, THREE.Bone, THREE.Bone, THREE.Bone];
  const a = 0.08 + 0.17 * effort;
  tail.rotation.x = a * Math.sin(phase);
  paddle.rotation.x = a * 1.4 * Math.sin(phase - 0.9);
  head.rotation.x = -a * 0.2 * Math.sin(phase);
}

/** Frees the shared geometry and material (when the last view goes). */
export function disposeManatees(): void {
  shared?.geometry.dispose();
  shared?.material.dispose();
  shared = null;
}
