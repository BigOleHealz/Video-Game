import * as THREE from 'three/webgpu';
import {
  abs,
  color,
  cos,
  dot,
  faceDirection,
  float,
  Fn,
  fract,
  instancedDynamicBufferAttribute,
  mix,
  mx_noise_float,
  normalGeometry,
  normalLocal,
  normalView,
  positionGeometry,
  positionView,
  sin,
  smoothstep,
  vec3,
} from 'three/tsl';

/**
 * West Indian manatees, all drawn in one instanced draw. The body is yoshi2024-2025's "Carribean Manatee" (CC BY,
 * reshaped and reduced by tools/assets/src/make-manatee.ts): 1 m long down -Z, nose forward, centred. Its texture
 * was unusable, so the skin is shaded here: grey-brown, a little paler underneath, a film of green algae on the back,
 * deep transverse wrinkles round the neck and flanks, pale propeller scars across the backs of some, and a bristly
 * muzzle. The vertex stage bends the body for each animal: the tail beats up and down in a wave that runs back to
 * the paddle, and the head dips to crop seagrass. Without the asset build a lofted stand-in of the same proportions
 * is used.
 */

export const MANATEE_MODEL = 'manatee';

/** Stations along the stand-in (0 nose .. 1 tail tip): half-width, half-height and the centre line's height, as fractions of the length. */
const PROFILE: readonly (readonly [number, number, number, number])[] = [
  [0, 0.03, 0.035, -0.06],
  [0.02, 0.062, 0.07, -0.055],
  [0.05, 0.078, 0.085, -0.045],
  [0.09, 0.082, 0.084, -0.03],
  [0.13, 0.086, 0.084, -0.016],
  [0.18, 0.11, 0.1, -0.005],
  [0.25, 0.138, 0.118, 0],
  [0.35, 0.158, 0.134, 0.005],
  [0.45, 0.163, 0.138, 0.005],
  [0.55, 0.152, 0.128, 0],
  [0.63, 0.122, 0.1, -0.006],
  [0.71, 0.08, 0.064, -0.01],
  [0.78, 0.052, 0.036, -0.012],
  [0.81, 0.08, 0.022, -0.012],
  [0.86, 0.135, 0.018, -0.012],
  [0.91, 0.158, 0.016, -0.012],
  [0.95, 0.145, 0.014, -0.012],
  [0.98, 0.1, 0.012, -0.012],
  [1, 0.02, 0.008, -0.012],
];

function sample(t: number): [number, number, number] {
  for (let i = 1; i < PROFILE.length; i++) {
    const a = PROFILE[i - 1]!;
    const b = PROFILE[i]!;
    if (t <= b[0]) {
      const k = (t - a[0]) / (b[0] - a[0]);
      const s = k * k * (3 - 2 * k);
      return [a[1] + (b[1] - a[1]) * s, a[2] + (b[2] - a[2]) * s, a[3] + (b[3] - a[3]) * s];
    }
  }
  const last = PROFILE.at(-1)!;
  return [last[1], last[2], last[3]];
}

/** The lofted stand-in: the body as rings round the profile, capped at both ends. */
export function standInGeometry(): THREE.BufferGeometry {
  const segments = 24;
  const ts: number[] = [];
  for (let i = 0; i < PROFILE.length - 1; i++) for (let k = 0; k < 3; k++) ts.push(PROFILE[i]![0] + ((PROFILE[i + 1]![0] - PROFILE[i]![0]) * k) / 3);
  ts.push(1);
  const positions: number[] = [0, sample(0)[2], -0.504];
  const index: number[] = [];
  for (const t of ts) {
    const [w, h, c] = sample(t);
    for (let s = 0; s < segments; s++) {
      const a = (s / segments) * Math.PI * 2;
      const y = Math.sin(a);
      positions.push(Math.cos(a) * w, c + (y < 0 ? y * 0.92 : y) * h, t - 0.5);
    }
  }
  positions.push(0, sample(1)[2], 0.504);
  const ring = (r: number, s: number) => 1 + r * segments + (s % segments);
  for (let s = 0; s < segments; s++) index.push(0, ring(0, s + 1), ring(0, s));
  for (let r = 0; r < ts.length - 1; r++) {
    for (let s = 0; s < segments; s++) index.push(ring(r, s), ring(r, s + 1), ring(r + 1, s), ring(r, s + 1), ring(r + 1, s + 1), ring(r + 1, s));
  }
  const tip = 1 + ts.length * segments;
  for (let s = 0; s < segments; s++) index.push(tip, ring(ts.length - 1, s), ring(ts.length - 1, s + 1));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** How a manatee is drawn this frame. */
export interface ManateePose {
  /** Body frame: the body's centre, heading and pitch, roll; scaled to the animal's length (and girth). */
  matrix: THREE.Matrix4;
  /** The tail stroke's phase (radians) and size (0 still .. 1 a full beat). */
  stroke: number;
  effort: number;
  /** Head dipped to graze (0 .. 1). */
  nod: number;
  /** 0..1, stable per animal: picks its tone, algae and scars. */
  seed: number;
}

type F = THREE.Node<'float'>;

/**
 * The herd's instanced mesh. Per instance: the three rows of the body's affine matrix, and the pose (stroke phase,
 * effort, nod, seed). The vertex stage applies the matrix itself, after bending, so the material owns the whole
 * transform (InstancedMesh's own matrix runs before positionNode and would be overwritten).
 */
export class Manatees {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.MeshStandardNodeMaterial;
  private geometry: THREE.InstancedBufferGeometry;
  private rows: THREE.InstancedBufferAttribute[];
  private pose: THREE.InstancedBufferAttribute;
  private count = 0;

  constructor(readonly capacity: number) {
    this.rows = [0, 1, 2].map(() => new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(THREE.DynamicDrawUsage));
    this.pose = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.material = skin(this.rows, this.pose);
    this.geometry = this.wrap(standInGeometry());
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.name = 'manatees';
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.visible = false;
  }

  /** Swaps in the model's body (positions, normals and indices only). */
  setBody(source: THREE.BufferGeometry): void {
    const old = this.geometry;
    this.geometry = this.wrap(source);
    this.mesh.geometry = this.geometry;
    old.dispose();
  }

  private wrap(source: THREE.BufferGeometry): THREE.InstancedBufferGeometry {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', source.getAttribute('position'));
    g.setAttribute('normal', source.getAttribute('normal'));
    g.setIndex(source.getIndex());
    g.setAttribute('mRow0', this.rows[0]!);
    g.setAttribute('mRow1', this.rows[1]!);
    g.setAttribute('mRow2', this.rows[2]!);
    g.setAttribute('mPose', this.pose);
    g.instanceCount = 0;
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    return g;
  }

  begin(): void {
    this.count = 0;
  }

  add(p: ManateePose): void {
    if (this.count >= this.capacity) return;
    const e = p.matrix.elements;
    const i = this.count++;
    // Rows of the column-major matrix: row r is elements r, r + 4, r + 8 and the translation r + 12.
    for (let r = 0; r < 3; r++) this.rows[r]!.setXYZW(i, e[r]!, e[r + 4]!, e[r + 8]!, e[r + 12]!);
    this.pose.setXYZW(i, p.stroke, p.effort, p.nod, p.seed);
  }

  end(): void {
    this.geometry.instanceCount = this.count;
    this.mesh.visible = this.count > 0;
    if (!this.count) return;
    for (const r of this.rows) {
      r.clearUpdateRanges();
      r.addUpdateRange(0, this.count * 4);
      r.needsUpdate = true;
    }
    this.pose.clearUpdateRanges();
    this.pose.addUpdateRange(0, this.count * 4);
    this.pose.needsUpdate = true;
  }

  get drawn(): number {
    return this.count;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}

/** The tail's beat and the head's dip, as a height offset along the body (t: 0 nose .. 1 tail tip). */
function bend(t: F, stroke: F, effort: F, nod: F): F {
  // The wave grows from mid body to the paddle and lags behind the stroke towards the tip; a beat of about 6% of the
  // length at the paddle, with a small idle sway when gliding.
  const tailW = smoothstep(0.4, 1, t).pow(1.5);
  const amplitude = effort.mul(0.065).add(0.008);
  const tail = tailW.mul(amplitude).mul(sin(stroke.sub(t.mul(2.6))));
  // The head turns down about the neck: up to ~0.35 rad at full nod.
  const headW = float(1).sub(smoothstep(0, 0.3, t));
  const head = headW.mul(float(0.3).sub(t)).mul(nod).mul(-0.38);
  return tail.add(head);
}

function skin(rows: THREE.InstancedBufferAttribute[], pose: THREE.InstancedBufferAttribute): THREE.MeshStandardNodeMaterial {
  const material = new THREE.MeshStandardNodeMaterial({ roughness: 0.8, metalness: 0 });
  const r0 = instancedDynamicBufferAttribute(rows[0]!, 'vec4' as const);
  const r1 = instancedDynamicBufferAttribute(rows[1]!, 'vec4' as const);
  const r2 = instancedDynamicBufferAttribute(rows[2]!, 'vec4' as const);
  const state = instancedDynamicBufferAttribute(pose, 'vec4' as const);
  const seed = state.w.toVarying('vManateeSeed');

  material.positionNode = Fn(() => {
    const p = positionGeometry;
    const n = normalGeometry;
    const t = p.z.add(0.5);
    const dy = bend(t, state.x, state.y, state.z);
    // The slope of the bend along the body tips the normals with it.
    const slope = bend(t.add(0.01), state.x, state.y, state.z).sub(bend(t.sub(0.01), state.x, state.y, state.z)).div(0.02);
    const local = vec3(p.x, p.y.add(dy), p.z);
    const nl = vec3(n.x, n.y, n.z.sub(slope.mul(n.y)));
    // Girth (and length) are in the matrix; normals go through its inverse transpose, near enough its rows scaled back.
    const sx = dot(r0.xyz, r0.xyz);
    const sy = dot(r1.xyz, r1.xyz);
    const sz = dot(r2.xyz, r2.xyz);
    normalLocal.assign(vec3(dot(r0.xyz, nl).div(sx), dot(r1.xyz, nl).div(sy), dot(r2.xyz, nl).div(sz)).normalize());
    return vec3(dot(r0.xyz, local).add(r0.w), dot(r1.xyz, local).add(r1.w), dot(r2.xyz, local).add(r2.w));
  })();

  // Model-space coordinates (1 m long), so the skin stays put on the body as it bends and moves.
  const p = positionGeometry.toVarying('vManateeP');
  const up = normalGeometry.y.toVarying('vManateeUp');
  const t = p.z.add(0.5);

  // Base tone, varied per animal between a warm grey-brown and a cooler slate.
  const warm = color(0x5d5850);
  const cool = color(0x50524f);
  let col: THREE.Node<'color'> | THREE.Node<'vec3'> = mix(warm, cool, fract(seed.mul(3.7)));
  // Paler underneath.
  col = mix(col, color(0x77716a), float(1).sub(smoothstep(-0.75, 0.05, up)).mul(0.55));
  // Mottling, large and small.
  const mottle = mx_noise_float(p.mul(9).add(seed.mul(17))).mul(0.6).add(mx_noise_float(p.mul(31)).mul(0.4));
  col = col.mul(mottle.mul(0.22).add(1));
  // A film of green-brown algae over the back, patchier on some than others.
  const algaeN = mx_noise_float(p.mul(6).add(seed.mul(41)));
  const algae = smoothstep(0.05, 0.75, up).mul(smoothstep(-0.25, 0.35, algaeN.add(seed.sub(0.5).mul(0.6))));
  col = mix(col, color(0x4b5532), algae.mul(0.72));
  // Propeller scars on about half of them: a few pale parallel slashes across the back, at an angle.
  const angle = seed.mul(5.1).sin().mul(0.7);
  const u = p.z.mul(cos(angle)).add(p.x.mul(sin(angle)));
  const centre = fract(seed.mul(13.7)).mul(0.36).add(0.32).sub(0.5);
  const band = float(1).sub(smoothstep(0.035, 0.05, abs(u.sub(centre))));
  const stripe = float(1).sub(smoothstep(0.0025, 0.006, abs(fract(u.sub(centre).mul(55)).sub(0.5)).div(55)));
  const scarred = smoothstep(0.45, 0.5, fract(seed.mul(7.13)));
  const scars = band.mul(stripe).mul(smoothstep(0.35, 0.7, up)).mul(scarred);
  col = mix(col, color(0xa49d94), scars.mul(0.85));
  // The muzzle: darker and stippled with bristles.
  const muzzle = float(1).sub(smoothstep(0.03, 0.09, t));
  const bristles = smoothstep(0.55, 0.8, mx_noise_float(p.mul(260)));
  col = col.mul(float(1).sub(muzzle.mul(bristles.mul(0.45).add(0.18))));
  material.colorNode = col;
  material.roughnessNode = mix(float(0.72), float(0.9), algae).sub(scars.mul(0.1));

  // Skin relief as a bump: deep transverse folds (the neck and flanks, where a manatee's skin creases), finer creases
  // all over, and pores, each fading with distance before it would shimmer.
  const neck = smoothstep(0.08, 0.16, t).mul(float(1).sub(smoothstep(0.24, 0.34, t)));
  const flank = smoothstep(0.55, 0.65, t).mul(float(1).sub(smoothstep(0.76, 0.84, t)));
  // Folds: ridged noise stretched round the body, so the creases run across it, broken and uneven rather than banded.
  const ridge = (q: THREE.Node<'vec3'>): F => float(1).sub(abs(mx_noise_float(q))).pow(3);
  const folds = ridge(p.mul(vec3(9, 9, 46)).add(seed.mul(7))).mul(neck.add(flank).mul(0.8).add(0.2));
  const creases = ridge(p.mul(vec3(30, 30, 120)).add(seed.mul(3))).mul(0.5);
  const pores = mx_noise_float(p.mul(420)).mul(0.25);
  const far = smoothstep(4, 25, positionView.z.negate());
  const height = folds.mul(0.005).add(creases.mul(0.0018)).add(pores.mul(0.0012).mul(float(1).sub(smoothstep(1, 6, positionView.z.negate())))).mul(float(1).sub(far));
  // Bump from the height's screen-space slope (perturbNormalArb, Mikkelsen 2010).
  material.normalNode = Fn(() => {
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
  return material;
}
