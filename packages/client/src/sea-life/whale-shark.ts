import * as THREE from 'three/webgpu';
import { abs, attribute, bumpMap, instancedBufferAttribute, color, dot, float, Fn, fract, instancedDynamicBufferAttribute, length, mix, mx_fractal_noise_float, mx_noise_float, mx_worley_noise_float, normalGeometry, normalLocal, normalWorld, positionGeometry, positionView, sin, smoothstep, uniform, vec2, vec3 } from 'three/tsl';
import { WATER_LEVEL, WHALE_SHARK, whaleSharkPose, type WhaleSharkPose } from '@game/shared';
import type { AssetLibrary } from '../assets';
import { causticLight, throughWater } from '../reef/water-light';
import { fishGeometry } from '../reef/ambient-fish';

/**
 * The whale shark. Its body is CanYuTsai's sculpt (CC BY, reduced by tools/assets/src/make-whale-shark.ts): the broad,
 * flat head with the wide mouth straight across its front, small eyes low behind the mouth's corners, the gill slits,
 * the ridges down the back, the tall first dorsal and small second one, long pectorals and the crescent tail with its
 * taller upper lobe. The build bakes ambient occlusion, the angle round the body and which parts are fins into its
 * vertex colours. Without the asset build a lofted stand-in of the same proportions is used, with the mouth and gill
 * slits painted on.
 *
 * Its skin is shaded from body coordinates: dark grey above with the checkerboard of pale spots and broken pale bars
 * that every whale shark carries (each one's own), pale lines along the three raised ridges down each side, smaller and
 * denser spots on the head, a dull grey-white belly, five gill slits ahead of the pectorals, and dark eyes. A shoal of
 * young golden trevally swims at its mouth and remoras ride its belly (`Escorts`).
 *
 * One mesh, 1 unit long nose (-Z) to tail; the vertex stage swims it: a wave of sideways bend running back along the
 * body, growing towards the tail, and the pectorals rising and falling a little.
 */

export const WHALE_SHARK_MODEL = 'whale-shark';

/** Where the model's eyes are (one side; the other is mirrored), in its 1-unit body space. */
const MODEL_EYE = new THREE.Vector3(0.0805, -0.016, -0.4387);
/** The height of the model's lips (its mouth's line across the front). */
const MOUTH_Y = -0.022;
/** The stand-in's eyes. */
const STAND_IN_EYE = new THREE.Vector3(0.079, 0.017, -0.44);

/**
 * Per vertex `shark` (the model's COLOR_0): ambient occlusion (1 open .. 0 shut in), the angle round the body from
 * the back (0) to the belly (1), how much of a fin it is (0..1), and whether it's a pectoral (0..1).
 */
const Part = { Body: 0, Fin: 1, Pectoral: 2 } as const;

/** Stations along the body: t (0 nose .. 1 tail tip), half-width, half-height, centre height (shares of the length). */
const BODY: readonly (readonly [number, number, number, number])[] = [
  [0, 0.05, 0.022, 0],
  [0.012, 0.064, 0.034, 0],
  [0.04, 0.076, 0.048, 0.004],
  [0.1, 0.085, 0.064, 0.008],
  [0.2, 0.09, 0.08, 0.012],
  [0.32, 0.088, 0.088, 0.014],
  [0.45, 0.078, 0.084, 0.014],
  [0.58, 0.06, 0.07, 0.012],
  [0.7, 0.04, 0.052, 0.01],
  [0.8, 0.026, 0.036, 0.008],
  [0.87, 0.02, 0.028, 0.008],
  [0.92, 0.016, 0.024, 0.009],
  [0.96, 0.012, 0.02, 0.01],
];

function station(t: number): [number, number, number] {
  for (let i = 1; i < BODY.length; i++) {
    const a = BODY[i - 1]!;
    const b = BODY[i]!;
    if (t <= b[0]) {
      const k = (t - a[0]) / (b[0] - a[0]);
      const s = k * k * (3 - 2 * k);
      return [a[1] + (b[1] - a[1]) * s, a[2] + (b[2] - a[2]) * s, a[3] + (b[3] - a[3]) * s];
    }
  }
  const l = BODY.at(-1)!;
  return [l[1], l[2], l[3]];
}

class Builder {
  pos: number[] = [];
  att: number[] = [];
  index: number[] = [];
  vertex(x: number, y: number, z: number, ang: number, part: number): number {
    this.pos.push(x, y, z);
    // The angle folded to the back-to-belly half turn (both flanks alike), as a share of it.
    const folded = (Math.PI - Math.abs((((ang % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) - Math.PI)) / Math.PI;
    this.att.push(1, folded, part === Part.Body ? 0 : 1, part === Part.Pectoral ? 1 : 0);
    return this.pos.length / 3 - 1;
  }
  quad(a: number, b: number, c: number, d: number): void {
    this.index.push(a, b, c, a, c, d);
  }
}

/**
 * A flat fin: an outline from root to tip in its own plane, extruded thin. `at(u, v)` maps the fin's (u along the
 * root 0..1, v out to the tip 0..1) to a point; `thick` is its half thickness at the root.
 */
function fin(b: Builder, part: number, at: (u: number, v: number) => THREE.Vector3, normal: THREE.Vector3, thick: number, nu = 5, nv = 5): void {
  const sides: number[][][] = [[], []];
  for (const [si, sign] of [[0, 1], [1, -1]] as const) {
    for (let i = 0; i <= nv; i++) {
      const v = i / nv;
      const row: number[] = [];
      for (let k = 0; k <= nu; k++) {
        const u = k / nu;
        const p = at(u, v).addScaledVector(normal, sign * thick * (1 - v) * Math.sin(Math.PI * Math.min(1, Math.max(0, u))) + sign * 0.0006);
        row.push(b.vertex(p.x, p.y, p.z, 0, part));
      }
      sides[si]!.push(row);
    }
  }
  for (let i = 0; i < nv; i++) {
    for (let k = 0; k < nu; k++) {
      const [a, c] = [sides[0]!, sides[1]!];
      b.quad(a[i]![k]!, a[i]![k + 1]!, a[i + 1]![k + 1]!, a[i + 1]![k]!);
      b.quad(c[i]![k]!, c[i + 1]![k]!, c[i + 1]![k + 1]!, c[i]![k + 1]!);
    }
  }
}

/** The lofted stand-in, used until (or without) the model. */
export function whaleSharkGeometry(): THREE.BufferGeometry {
  const b = new Builder();
  const around = 20;
  const ts: number[] = [];
  for (let i = 0; i <= 40; i++) ts.push((i / 40) ** 1.1 * 0.96);
  const rows: number[][] = [];
  for (const t of ts) {
    const [w, h, cy] = station(t);
    const row: number[] = [];
    for (let k = 0; k < around; k++) {
      const a = (k / around) * Math.PI * 2;
      // A rounded box of a section, flatter underneath; the head is flatter still and wider.
      const sx = Math.sin(a);
      const sy = Math.cos(a);
      const pw = 0.6;
      const x = Math.sign(sx) * Math.abs(sx) ** pw * w;
      let y = Math.sign(sy) * Math.abs(sy) ** (sy < 0 ? 0.5 : pw) * h;
      // Ridges down the back: low keels along each side of the top, fading onto the tail.
      const ridge = Math.exp(-(((Math.abs(a - Math.PI) - Math.PI + 0.55) / 0.08) ** 2)) * h * 0.06 * (t > 0.1 && t < 0.8 ? 1 : 0);
      y += ridge;
      row.push(b.vertex(x, cy + y, t - 0.5, a, Part.Body));
    }
    rows.push(row);
  }
  for (let r = 0; r < rows.length - 1; r++) {
    for (let k = 0; k < around; k++) {
      const k2 = (k + 1) % around;
      b.quad(rows[r]![k]!, rows[r + 1]![k]!, rows[r + 1]![k2]!, rows[r]![k2]!);
    }
  }
  // Close the nose and the tail stock.
  const [, , ny] = station(0);
  const nose = b.vertex(0, ny, -0.502, 0, Part.Body);
  for (let k = 0; k < around; k++) b.index.push(nose, rows[0]![k]!, rows[0]![(k + 1) % around]!);
  const last = rows.at(-1)!;
  const [, , ty] = station(0.96);
  const tail = b.vertex(0, ty, 0.462, 0, Part.Body);
  for (let k = 0; k < around; k++) b.index.push(tail, last[(k + 1) % around]!, last[k]!);

  const side = new THREE.Vector3(1, 0, 0);
  // First dorsal: tall, raked back.
  fin(b, Part.Fin, (u, v) => {
    const z0 = -0.5 + 0.46 + u * 0.13 * (1 - v * 0.75) + v * 0.07;
    const [, h, cy] = station(z0 + 0.5);
    return new THREE.Vector3(0, cy + h * 0.92 + v * 0.085, z0);
  }, side, 0.006);
  // Second dorsal: small, far back.
  fin(b, Part.Fin, (u, v) => {
    const z0 = -0.5 + 0.74 + u * 0.05 * (1 - v * 0.7) + v * 0.025;
    const [, h, cy] = station(z0 + 0.5);
    return new THREE.Vector3(0, cy + h * 0.9 + v * 0.03, z0);
  }, side, 0.003);
  // Anal fin: small, under the tail stock.
  fin(b, Part.Fin, (u, v) => {
    const z0 = -0.5 + 0.75 + u * 0.045 * (1 - v * 0.7) + v * 0.025;
    const [, h, cy] = station(z0 + 0.5);
    return new THREE.Vector3(0, cy - h * 0.9 - v * 0.028, z0);
  }, side, 0.003);
  // The tail: a crescent, the upper lobe longer and raked back, the lower shorter.
  fin(b, Part.Fin, (u, v) => {
    // u runs along the tail's root (0 lower lobe .. 1 upper lobe), v out to the trailing edge.
    const ang = -0.95 + u * 2.15;
    const len = 0.11 + 0.11 * Math.max(0, u - 0.4) + (u < 0.4 ? 0.02 * (0.4 - u) * 10 : 0);
    const r = v * len * (1 - 0.35 * Math.abs(Math.sin(u * Math.PI)) * v);
    const [, , cy] = station(0.95);
    return new THREE.Vector3(0, cy + Math.sin(ang) * r + (u - 0.45) * 0.03, 0.45 + Math.cos(ang) * r * 0.75 + (1 - v) * 0.012);
  }, side, 0.007, 8, 5);
  // Pectorals: long, swept back and angled down, one each side.
  for (const s of [-1, 1]) {
    fin(b, Part.Pectoral, (u, v) => {
      const z0 = -0.5 + 0.2 + u * 0.08 * (1 - v * 0.7) + v * 0.07;
      const [w, h, cy] = station(z0 + 0.5);
      return new THREE.Vector3(s * (w * 0.9 + v * 0.16), cy - h * 0.55 - v * 0.085 - v * v * 0.02, z0 + v * v * 0.03);
    }, new THREE.Vector3(0, 1, 0), 0.006, 5, 6);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
  g.setAttribute('shark', new THREE.Float32BufferAttribute(b.att, 4));
  g.setIndex(b.index);
  g.computeVertexNormals();
  return g;
}

/**
 * The sculpt's body from the loaded model, in the 1-unit space the shader draws in, and its baked colours as the
 * `shark` attribute. The build quantises positions to the unit cube and puts the scale back on the node (a 1-unit
 * body comes in as -1..1 under a half scale), so the node's transform is baked into the positions; the colours
 * arrive quantised too, and the shader reads plain floats like the stand-in's.
 */
export function sculptedBody(scene: THREE.Object3D): { body: THREE.BufferGeometry; shark: THREE.BufferAttribute } {
  let found: THREE.Mesh | null = null;
  scene.traverse((o) => {
    if (!found && (o as THREE.Mesh).isMesh) found = o as THREE.Mesh;
  });
  const mesh = found as THREE.Mesh | null;
  const baked = mesh?.geometry.getAttribute('color');
  if (!mesh || !baked || baked.itemSize !== 4) throw new Error('whale shark model has no baked COLOR_0');
  mesh.updateWorldMatrix(true, false);
  const quantised = mesh.geometry.getAttribute('position');
  const v = new THREE.Vector3();
  const positions = new Float32Array(quantised.count * 3);
  for (let i = 0; i < quantised.count; i++) v.fromBufferAttribute(quantised, i).applyMatrix4(mesh.matrixWorld).toArray(positions, i * 3);
  const body = new THREE.BufferGeometry();
  body.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  body.setAttribute('normal', mesh.geometry.getAttribute('normal'));
  body.setIndex(mesh.geometry.getIndex());
  const shark = new Float32Array(baked.count * 4);
  for (let i = 0; i < baked.count; i++) for (let k = 0; k < 4; k++) shark[i * 4 + k] = baked.getComponent(i, k);
  return { body, shark: new THREE.BufferAttribute(shark, 4) };
}

/** Metres within which it's drawn (it's big and seen from far off in clear water). */
export const whaleSharkRange = (tier: 'low' | 'medium' | 'high'): number => (tier === 'low' ? 60 : tier === 'medium' ? 85 : 110);

const matrix = new THREE.Matrix4();
const quat = new THREE.Quaternion();
const euler = new THREE.Euler(0, 0, 0, 'YXZ');
const at = new THREE.Vector3();
const scl = new THREE.Vector3();

export class WhaleSharkView {
  readonly group = new THREE.Group();
  private mesh?: THREE.Mesh;
  private geometry?: THREE.InstancedBufferGeometry;
  private source: THREE.BufferGeometry | undefined;
  private material?: THREE.Material;
  private sculpt?: WhaleSharkLook;
  private escorts?: Escorts;
  private loading = false;
  private disposed = false;
  private rows = [0, 1, 2].map(() => new THREE.InstancedBufferAttribute(new Float32Array(4), 4).setUsage(THREE.DynamicDrawUsage));
  private poseAttr = new THREE.InstancedBufferAttribute(new Float32Array(4), 4).setUsage(THREE.DynamicDrawUsage);
  private pose: WhaleSharkPose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, phase: 0, gape: 0 };
  drawn = 0;
  frozen: number | null = null;
  private clock = 0;

  constructor(
    private readonly range: number,
    private readonly assets: AssetLibrary | null = null,
  ) {
    this.group.name = 'whale-shark';
    this.group.visible = false;
  }

  get where(): WhaleSharkPose {
    return whaleSharkPose(this.clock);
  }

  update(clock: number, camera: THREE.Camera): void {
    const seconds = this.frozen ?? clock;
    this.clock = seconds;
    const c = camera.position;
    const p = whaleSharkPose(seconds, this.pose);
    const visible = c.y < WATER_LEVEL && (p.x - c.x) ** 2 + (p.y - c.y) ** 2 + (p.z - c.z) ** 2 < this.range * this.range;
    this.group.visible = visible;
    this.drawn = visible ? 1 : 0;
    if (!visible) return;
    if (!this.mesh) this.build();
    if (!this.loading) this.load();
    quat.setFromEuler(euler.set(p.pitch, p.yaw, p.roll));
    matrix.compose(at.set(p.x, p.y, p.z), quat, scl.setScalar(WHALE_SHARK.length));
    const e = matrix.elements;
    for (let k = 0; k < 3; k++) this.rows[k]!.setXYZW(0, e[k]!, e[k + 4]!, e[k + 8]!, e[k + 12]!);
    this.poseAttr.setXYZW(0, p.phase, seconds % 3600, p.gape, 0);
    for (const a of [...this.rows, this.poseAttr]) a.needsUpdate = true;
    this.escorts?.update(p, seconds);
  }

  /** Whether the sculpted body has replaced the stand-in. */
  get sculpted(): boolean {
    return this.sculpt?.sculpted.value === 1;
  }

  private build(): void {
    const source = whaleSharkGeometry();
    this.source = source;
    this.geometry = this.wrap(source, source.getAttribute('shark') as THREE.BufferAttribute);
    this.sculpt = { sculpted: uniform(0), eye: uniform(STAND_IN_EYE.clone()) };
    this.material = whaleSharkMaterial(this.rows, this.poseAttr, this.sculpt);
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.name = 'whale-shark';
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.group.add(this.mesh);
    this.escorts = new Escorts();
    this.group.add(this.escorts.mesh);
  }

  /** Downloads the sculpted body (once, the first time it's in range) and swaps it in for the stand-in. */
  private load(): void {
    this.loading = true;
    const assets = this.assets;
    if (!assets?.has(WHALE_SHARK_MODEL)) return;
    assets
      .gltf(WHALE_SHARK_MODEL)
      .then((gltf) => {
        if (this.disposed || !this.mesh) return;
        const { body: source, shark } = sculptedBody(gltf.scene);
        const old = this.geometry!;
        this.geometry = this.wrap(source, shark);
        this.mesh.geometry = this.geometry;
        old.dispose();
        this.source?.dispose();
        this.source = source;
        this.sculpt!.sculpted.value = 1;
        this.sculpt!.eye.value.copy(MODEL_EYE);
        this.escorts?.seat(source);
      })
      .catch((e: unknown) => console.warn('whale shark failed to load', e));
  }

  private wrap(source: THREE.BufferGeometry, shark: THREE.BufferAttribute): THREE.InstancedBufferGeometry {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', source.getAttribute('position'));
    g.setAttribute('normal', source.getAttribute('normal'));
    g.setAttribute('shark', shark);
    g.setIndex(source.getIndex());
    g.setAttribute('mRow0', this.rows[0]!);
    g.setAttribute('mRow1', this.rows[1]!);
    g.setAttribute('mRow2', this.rows[2]!);
    g.setAttribute('mPose', this.poseAttr);
    g.instanceCount = 1;
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    return g;
  }

  dispose(): void {
    this.disposed = true;
    this.geometry?.dispose();
    this.source?.dispose();
    this.material?.dispose();
    this.escorts?.dispose();
    this.group.clear();
  }
}

type F = THREE.Node<'float'>;

/** The body's sideways bend (in body lengths) at t (0 nose .. 1 tail tip) for stroke phase `phase`: the shader's `bend`. */
export function bendAt(t: number, phase: number): number {
  const k = Math.max(0, Math.min(1, (t - 0.25) / 0.8));
  return (k * k * (3 - 2 * k)) ** 1.6 * 0.075 * Math.sin(phase - t * 5.2) + Math.sin(phase - 1.2) * 0.006;
}

/**
 * Its company: the young golden trevally that swim in a loose shoal just ahead of and under its mouth (they ride its
 * pressure wave), and remoras stuck to its belly and flank, riding the body's bend. Built from the reef's fish body,
 * one instanced draw, posed on the CPU in the shark's frame.
 */
const TREVALLY = 16;
/**
 * Remoras: where each rides on the body (m, shark frame: x right, y up, z towards the tail), its length and roll (they
 * hold on by the sucker on top of the head, so they ride upside down under the belly, back to the skin).
 */
const REMORAS: readonly { x: number; y: number; z: number; length: number; roll: number }[] = [
  { x: 0.22, y: -1.0, z: -0.9, length: 0.75, roll: Math.PI },
  { x: -0.3, y: -0.98, z: 0.5, length: 0.65, roll: Math.PI },
  { x: 0.7, y: -0.42, z: 0.4, length: 0.6, roll: 2.0 },
];
const escortM = new THREE.Matrix4();
const sharkM = new THREE.Matrix4();
const ePos = new THREE.Vector3();
const eQuat = new THREE.Quaternion();
const eEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const eScl = new THREE.Vector3();
const ONE = new THREE.Vector3(1, 1, 1);

export class Escorts {
  readonly mesh: THREE.InstancedMesh;
  private readonly geometry = fishGeometry('fork');
  private readonly material: THREE.MeshStandardNodeMaterial;
  readonly count = TREVALLY + REMORAS.length;

  constructor() {
    const kind = new THREE.InstancedBufferAttribute(new Float32Array(this.count * 4), 4);
    for (let i = 0; i < this.count; i++) {
      const remora = i >= TREVALLY;
      // Trevally: gold with dark bars, yellow fins. Remora: dark grey-brown with a darker stripe down the side.
      const c = new THREE.Color(remora ? 0x3d3a36 : 0xb39538).multiplyScalar(0.9 + ((i * 0.618) % 1) * 0.2);
      kind.setXYZW(i, c.r, c.g, c.b, remora ? 2 : 1);
    }
    this.geometry.setAttribute('escort', kind);
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.4, metalness: 0.1, side: THREE.DoubleSide });
    const e = instancedBufferAttribute(kind, 'vec4' as const);
    const p = positionGeometry;
    const shadeV = attribute('color', 'vec3');
    const finMask = attribute('fin', 'float');
    const bars = smoothstep(0.6, 0.85, sin(p.z.mul(24)).abs().oneMinus()).mul(e.w.equal(1).select(float(1), float(0))).mul(smoothstep(-0.05, 0.1, p.y));
    const stripe = float(1).sub(smoothstep(0.03, 0.08, abs(p.y.sub(0.01)))).mul(e.w.equal(2).select(float(1), float(0)));
    const eye = smoothstep(0.045, 0.02, p.z.add(0.43).abs().add(p.y.sub(0.07).abs().mul(0.8))).mul(smoothstep(0.02, 0.05, p.x.abs()));
    const body = e.xyz.mul(shadeV).mul(float(1).sub(bars.mul(0.55)).sub(stripe.mul(0.6))).mul(float(1).sub(eye.mul(0.9)));
    const fins = mix(body, e.xyz.mul(vec3(1.1, 1.05, 0.6)), finMask.mul(e.w.equal(1).select(float(0.7), float(0))));
    m.colorNode = throughWater(fins);
    m.emissiveNode = causticLight(0.6).mul(fins).mul(normalWorld.y.max(0)).add(fins.mul(0.05));
    this.material = m;
    this.mesh = new THREE.InstancedMesh(this.geometry, m, this.count);
    this.mesh.name = 'whale-shark-escorts';
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  }

  /** Where each remora's back touches the skin: the table's guess until `seat` fits them to the body. */
  private seats = REMORAS.map((r) => ({ x: r.x, y: r.y }));

  /**
   * Sits each remora on the body (`body`: nose -Z, 1 unit long): a ray in from where the table puts it, along the way
   * its back faces, to the skin. Its centre sits half its depth off it.
   */
  seat(body: THREE.BufferGeometry): void {
    const L = WHALE_SHARK.length;
    const mesh = new THREE.Mesh(body, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    const ray = new THREE.Raycaster();
    REMORAS.forEach((r, i) => {
      // The way its back faces (up rolled by its roll), and the ray from 0.4 m out on the far side towards the body.
      const back = new THREE.Vector3(-Math.sin(r.roll), Math.cos(r.roll), 0);
      const from = new THREE.Vector3(r.x, r.y, r.z).divideScalar(L).addScaledVector(back, -0.4 / L);
      ray.set(from, back);
      const hit = ray.intersectObject(mesh, false)[0];
      if (!hit) return;
      const half = (r.length * 0.16 * 0.25) / L;
      const p = hit.point.addScaledVector(back, -half).multiplyScalar(L);
      this.seats[i] = { x: p.x, y: p.y };
    });
    (mesh.material as THREE.Material).dispose();
  }

  update(shark: WhaleSharkPose, seconds: number): void {
    const L = WHALE_SHARK.length;
    sharkM.compose(ePos.set(shark.x, shark.y, shark.z), eQuat.setFromEuler(eEuler.set(shark.pitch, shark.yaw, shark.roll)), ONE);
    for (let i = 0; i < this.count; i++) {
      let x: number;
      let y: number;
      let z: number;
      let yaw: number;
      let roll = 0;
      let size: number;
      if (i < TREVALLY) {
        // A loose ball ahead of and under the mouth, each fish weaving its own slow figure in it.
        const f = (i * 0.618034) % 1;
        const g = (i * 0.754877) % 1;
        const w = seconds * (0.5 + f * 0.4) + i * 2.4;
        // While it feeds they open out round the gape (above and to the sides, a little further ahead), clear of the
        // water pouring in.
        const g2 = shark.gape;
        x = (f - 0.5) * (1.5 + g2 * 1.6) + Math.sign(f - 0.5) * g2 * 0.5 + Math.sin(w) * 0.25;
        y = -0.35 + (g - 0.5) * 0.9 + g2 * 0.75 + Math.sin(w * 0.7 + 1) * 0.12;
        z = -L / 2 - 0.35 - g * 0.9 - g2 * 0.5 + Math.cos(w * 0.9) * 0.2;
        yaw = Math.sin(w * 1.3) * 0.25 + Math.sin(seconds * (6 + (i % 4)) + i) * 0.12;
        size = 0.26 + f * 0.14;
      } else {
        // Stuck on: carried by the body's bend where it rides (a little tail waggle of its own).
        const r = REMORAS[i - TREVALLY]!;
        const seat = this.seats[i - TREVALLY]!;
        const t = r.z / L + 0.5;
        x = seat.x + bendAt(t, shark.phase) * L;
        y = seat.y;
        z = r.z;
        yaw = -(bendAt(t + 0.02, shark.phase) - bendAt(t - 0.02, shark.phase)) / 0.04 + Math.sin(seconds * 2 + i) * 0.05;
        roll = r.roll;
        size = r.length;
      }
      const remora = i >= TREVALLY;
      eQuat.setFromEuler(eEuler.set(0, yaw, roll));
      escortM.compose(ePos.set(x, y, z), eQuat, eScl.set(size, size * (remora ? 0.16 : 0.36), size));
      this.mesh.setMatrixAt(i, escortM.premultiply(sharkM));
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    this.mesh.dispose();
  }
}

/** The sideways bend at body position t (0 nose .. 1 tail tip) for stroke phase `phase`. */
const bend = (t: F, phase: F): F => smoothstep(0.25, 1.05, t).pow(1.6).mul(0.075).mul(sin(phase.sub(t.mul(5.2)))).add(sin(phase.sub(1.2)).mul(0.006));

/** The lower jaw's hinge (z, behind the mouth's corners) and how far (rad) it drops wide open. */
const JAW_HINGE = -0.425;
const JAW_OPEN = 0.6;
/** How much of the jaw's drop a point takes: all of it under the lips ahead of the corners, none above or behind. */
const jawBelow = (p: THREE.Node<'vec3'>): F => float(1).sub(smoothstep(MOUTH_Y - 0.003, MOUTH_Y + 0.001, p.y));
const jawShare = (p: THREE.Node<'vec3'>): F => float(1).sub(smoothstep(-0.455, JAW_HINGE, p.z)).mul(jawBelow(p));

/** What differs between the sculpt and the stand-in: whether the face is sculpted (else painted on), and where the eye is. */
export interface WhaleSharkLook {
  sculpted: THREE.UniformNode<'float', number>;
  eye: THREE.UniformNode<'vec3', THREE.Vector3>;
}

export function whaleSharkMaterial(rows: THREE.InstancedBufferAttribute[], poseAttr: THREE.InstancedBufferAttribute, look: WhaleSharkLook): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.62, metalness: 0 });
  const r0 = instancedDynamicBufferAttribute(rows[0]!, 'vec4' as const);
  const r1 = instancedDynamicBufferAttribute(rows[1]!, 'vec4' as const);
  const r2 = instancedDynamicBufferAttribute(rows[2]!, 'vec4' as const);
  const state = instancedDynamicBufferAttribute(poseAttr, 'vec4' as const);
  const phase = state.x;
  const clock = state.y;
  const att = attribute('shark', 'vec4');

  m.positionNode = Fn(() => {
    const p = positionGeometry;
    const n = normalGeometry;
    const t = p.z.add(0.5);
    const dx = bend(t, phase);
    const slope = bend(t.add(0.01), phase).sub(bend(t.sub(0.01), phase)).div(0.02);
    // Pectorals rise and fall slowly as it cruises.
    const flap = att.w.mul(abs(p.x).sub(0.08).max(0)).mul(sin(clock.mul(0.5)).mul(0.25));
    // Feeding, the lower jaw drops: everything under the lips ahead of the hinge (behind the mouth's corners) turns
    // down about it, the cheeks stretching between. The stretched skin across the gape is shaded as the open mouth.
    const drop = jawShare(p).mul(state.z).mul(look.sculpted).mul(JAW_OPEN);
    const cj = drop.cos();
    const sj = drop.sin();
    const hy = p.y.sub(MOUTH_Y);
    const hz = p.z.sub(JAW_HINGE);
    const jy = hy.mul(cj).add(hz.mul(sj)).add(MOUTH_Y);
    const jz = hz.mul(cj).sub(hy.mul(sj)).add(JAW_HINGE);
    const local = vec3(p.x.add(dx), jy.add(flap), jz);
    const nl = vec3(n.x, n.y.mul(cj).add(n.z.mul(sj)), n.z.mul(cj).sub(n.y.mul(sj)).sub(slope.mul(n.x)));
    const kx = dot(r0.xyz, r0.xyz);
    const ky = dot(r1.xyz, r1.xyz);
    const kz = dot(r2.xyz, r2.xyz);
    normalLocal.assign(vec3(dot(r0.xyz, nl).div(kx), dot(r1.xyz, nl).div(ky), dot(r2.xyz, nl).div(kz)).normalize());
    return vec3(dot(r0.xyz, local).add(r0.w), dot(r1.xyz, local).add(r1.w), dot(r2.xyz, local).add(r2.w));
  })();

  const p = positionGeometry.toVarying('vWsP');
  const a = att.toVarying('vWsA');
  const t = p.z.add(0.5);
  const up = normalGeometry.y.toVarying('vWsUp');
  // Round the body: angle from the top (0) down each flank (pi at the belly); unrolled, it's the spot grid's other axis.
  const ang = a.y.mul(Math.PI);
  const ao = a.x;
  const isBody = float(1).sub(a.z);
  const isPect = a.w;
  // Noise in body space at a few scales (1 unit is the whole 12 m animal), shared by the colour and the relief.
  const n1 = mx_noise_float(p.mul(9));
  const n2 = mx_noise_float(p.mul(37).add(11.3));
  const n3 = mx_noise_float(p.mul(140).add(4.7));
  // Dark grey with a brown cast on top, not blue (the water adds the blue), mottled in broad patches, darkest
  // along the spine; the belly an off-white that greys towards the flanks. The line between them sits low on the
  // flank and wanders (on the body by the angle round it, so the inside of the mouth isn't lit as belly; on the fins
  // by which way they face).
  const mottle = mx_fractal_noise_float(p.mul(6), 3, 2, 0.5).mul(0.5).add(0.5);
  const spine = float(1).sub(smoothstep(0.02, 0.3, a.y)).mul(isBody);
  const back = mix(color(0x2a3033), color(0x434745), mottle).mul(n2.mul(0.06).add(n3.mul(0.035)).add(1)).mul(float(1).sub(spine.mul(0.2)));
  // The belly is a dull grey-white, never bright: it greys and mottles towards the flanks and the tail.
  const belly = mix(color(0xaeb0aa), color(0x8e9391), smoothstep(0.88, 0.62, a.y).mul(0.7).add(n1.mul(0.18)).add(smoothstep(0.55, 0.95, t).mul(0.3)).clamp(0, 1));
  const head = float(1).sub(smoothstep(0.08, 0.2, t));
  // At the front of the sculpt's head the line is the mouth: dark upper jaw, white lower jaw.
  const jaw = float(1).sub(smoothstep(-0.45, -0.41, p.z)).mul(look.sculpted);
  const flankLine = a.y.add(n1.mul(0.035)).add(n2.mul(0.012));
  const bodyUnder = mix(smoothstep(mix(float(0.64), float(0.56), head), mix(float(0.73), float(0.76), head), flankLine), float(1).sub(smoothstep(MOUTH_Y - 0.004, MOUTH_Y + 0.0005, p.y)), jaw);
  const under = mix(smoothstep(0.3, 0.65, up.negate()), bodyUnder, isBody);
  // The three ridges down each side of the back: the top one from behind the head to the first dorsal, the middle one
  // along the upper flank, the lowest along the mid flank and on to the keel at the root of the tail. They wander a
  // little, are raised a few centimetres (in the relief below) and carry the pale lines of the pattern.
  const wander = n1.mul(0.012);
  const ridgeAt = (c: number, from: number, fadeIn: number, to: number, fadeOut: number, w: number): F =>
    float(1).sub(smoothstep(0, w, abs(a.y.add(wander).sub(c)))).mul(smoothstep(from, from + fadeIn, t)).mul(float(1).sub(smoothstep(to - fadeOut, to, t))).mul(isBody);
  const ridgeTall = ridgeAt(0.14, 0.13, 0.06, 0.52, 0.08, 0.05).add(ridgeAt(0.27, 0.13, 0.06, 0.74, 0.1, 0.05)).add(ridgeAt(0.41, 0.18, 0.06, 0.93, 0.06, 0.05).mul(1.2));
  const ridgeLine = ridgeAt(0.14, 0.13, 0.06, 0.52, 0.08, 0.012).add(ridgeAt(0.27, 0.13, 0.06, 0.74, 0.1, 0.012)).add(ridgeAt(0.41, 0.18, 0.06, 0.9, 0.06, 0.014)).clamp(0, 1);
  // The checkerboard: rows of pale spots between pale bars across the body, and pale lines along the ridges, each
  // animal's own. Nothing in it is regular: the grid is warped, the spots vary in size and brightness and have ragged
  // edges, the bars are spots run together (they wave, thin out and break), and the lines come and go. On the head the
  // spots crowd smaller; on the flanks between the bars they're biggest; towards the belly they thin out.
  const density = mix(float(78), float(150), head);
  const warp = vec2(mx_noise_float(p.mul(28)), mx_noise_float(p.mul(28).add(19.1))).mul(0.22);
  // Spots from cells in 3D, so they stay round over the snout and round the fins' roots where the body's own
  // coordinates bunch up.
  const cell = mx_worley_noise_float(p.mul(density.mul(0.95)).add(vec3(warp, 0)).add(vec3(3.1, 7.7, 1.3))).add(n3.mul(0.05));
  const flank = smoothstep(0.15, 0.35, a.y).mul(float(1).sub(smoothstep(0.55, 0.7, a.y))).mul(float(1).sub(head));
  const radius = n2.mul(0.07).add(0.23).add(flank.mul(0.05)).sub(smoothstep(0.5, 0.7, a.y).mul(0.06));
  const ragged = mx_noise_float(p.mul(420).add(6.6)).mul(0.035);
  const spot = float(1).sub(smoothstep(radius.sub(0.035), radius.add(0.02), cell.add(ragged))).mul(mx_noise_float(p.mul(61).add(2.2)).mul(0.2).add(0.8));
  const body = smoothstep(0.12, 0.2, t).mul(float(1).sub(smoothstep(0.74, 0.86, t)));
  const barX = abs(fract(t.mul(25).add(n1.mul(0.35)).add(n2.mul(0.12))).sub(0.5));
  const barW = mx_noise_float(p.mul(15).add(5.5)).mul(0.018).add(0.04).add(ragged.mul(0.6));
  const barBreak = smoothstep(-0.4, 0.1, mx_noise_float(p.mul(19).add(8.8)));
  // The bars fade out above the top ridge (the back is spotted only) and below the lowest one.
  const barBand = smoothstep(0.1, 0.2, a.y).mul(float(1).sub(smoothstep(0.5, 0.62, a.y)));
  // Broken into the run-together spots they're made of: dashes and blobs, not painted strokes.
  const beads = float(1).sub(smoothstep(0.32, 0.5, mx_worley_noise_float(p.mul(vec3(140, 60, 140)).add(1.7)).add(n3.mul(0.08))));
  const bars = float(1).sub(smoothstep(barW.sub(0.02), barW, barX)).mul(body).mul(barBreak).mul(barBand).mul(beads.mul(0.75).add(0.25));
  const lines = ridgeLine.mul(smoothstep(-0.3, 0.2, mx_noise_float(p.mul(13).add(3.3)))).mul(body.max(0.4)).mul(beads.mul(0.6).add(0.4));
  // The pectorals carry spots only, even where they join the body.
  const striped = float(1).sub(isPect);
  const marks = spot.max(bars.mul(0.62).mul(striped)).max(lines.mul(0.45).mul(striped)).mul(float(1).sub(under.mul(0.95)));
  let col: THREE.Node<'vec3'> = mix(back, belly, under);
  // Fins: the back's colour, spotted (no bars or lines), a pectoral's underside paler.
  const finSpot = float(1).sub(smoothstep(0.14, 0.26, mx_worley_noise_float(p.xz.add(p.yy).mul(70).add(warp)).add(n3.mul(0.05))));
  const marked = mix(marks, finSpot.mul(0.6).mul(float(1).sub(isPect.mul(smoothstep(0.1, 0.4, up.negate())))), float(1).sub(isBody));
  // The spots are a dull cream-grey, a little uneven, never white (in the blue they'd glow).
  const spotColour = mix(color(0xa8a196), color(0xcfc4b0), mx_noise_float(p.mul(48)).mul(0.5).add(0.5));
  col = mix(col, spotColour, marked.mul(0.85));
  col = mix(col, belly.mul(0.85), isPect.mul(smoothstep(0.2, 0.6, up.negate())));
  // Old scars: a few thin pale scratches and nicks, the kind boats and rough water leave, faint.
  const scratch = float(1).sub(smoothstep(0.0, 0.03, abs(mx_noise_float(p.mul(vec3(5, 26, 3)).add(31.7))))).mul(smoothstep(0.55, 0.75, mx_noise_float(p.mul(4).add(12.1)))).mul(isBody);
  col = mix(col, color(0x8f9592), scratch.mul(0.3).mul(float(1).sub(under)));
  // The gill slits: five long slits down each flank just ahead of the pectorals, each a dark crease leaning back at
  // its foot, with the flap behind it overlapping (its edge catches the light). The sculpt only hints at them; the
  // stand-in has its own painted set below.
  const sculpted = look.sculpted;
  const gillSpan = smoothstep(0.24, 0.3, a.y).mul(float(1).sub(smoothstep(0.66, 0.72, a.y))).mul(isBody).mul(sculpted);
  const gillZ = p.z.sub(a.y.sub(0.45).mul(0.022)).add(0.337);
  const gillK = gillZ.div(0.0205);
  const gillD = fract(gillK).sub(0.5).mul(0.0205);
  const gillIn = smoothstep(-0.6, -0.4, gillK).mul(float(1).sub(smoothstep(4.4, 4.6, gillK)));
  // The last slits are shorter, ending above the pectoral's root.
  const gillLen = float(1).sub(smoothstep(0.58, 0.66, a.y).mul(smoothstep(2.5, 4, gillK)));
  const gillSlit = float(1).sub(smoothstep(0.0009, 0.0024, abs(gillD.add(0.002)))).mul(gillSpan).mul(gillIn).mul(gillLen);
  const gillLip = smoothstep(-0.0015, 0.0005, gillD).mul(float(1).sub(smoothstep(0.0015, 0.0055, gillD))).mul(gillSpan).mul(gillIn).mul(gillLen);
  col = mix(col, col.mul(1.25).add(0.03), gillLip.mul(0.5));
  col = mix(col, color(0x0d1013), gillSlit.mul(0.92));
  // The stand-in's face is painted: five gill slits down each flank behind the head, and the mouth, a dark line
  // straight across the front.
  const painted = float(1).sub(sculpted);
  const gillT = float(1).sub(smoothstep(0.0016, 0.0034, abs(fract(t.sub(0.155).div(0.017)).sub(0.5).mul(0.017)))).mul(smoothstep(0.15, 0.155, t)).mul(float(1).sub(smoothstep(0.235, 0.24, t)));
  const gills = gillT.mul(smoothstep(1.0, 1.25, ang)).mul(float(1).sub(smoothstep(1.85, 2.1, ang))).mul(isBody).mul(0.75);
  const mouthY = p.y.add(0.004).sub(abs(p.x).mul(0.12));
  const mouth = float(1).sub(smoothstep(0.003, 0.006, abs(mouthY))).mul(float(1).sub(smoothstep(0.012, 0.03, t))).mul(isBody);
  // Eyes: small and dark, low on the head's sides behind the mouth's corners, with a paler rim of skin.
  const eyeD = length(vec3(abs(p.x), p.y, p.z).sub(look.eye));
  const eye = float(1).sub(smoothstep(0.0028, 0.0036, eyeD));
  const rim = float(1).sub(smoothstep(0.0036, 0.0052, eyeD)).sub(eye);
  col = mix(col, color(0x7d878c), rim.mul(0.5));
  col = mix(col, color(0x161a1e), gills.mul(0.8).max(mouth.mul(0.9)).mul(painted).max(eye));
  // Creases (the mouth's gape, the gill slits, round the fins' roots) darken with the baked occlusion; the mouth's
  // gape goes nearly black.
  col = col.mul(smoothstep(0.45, 0.97, ao).mul(0.75).add(0.25));
  col = mix(col, color(0x14181c), float(1).sub(smoothstep(0.62, 0.88, ao)).mul(0.85));
  // The sculpt's gape is a shallow groove: a dark line along it, straight across the front at the lips' height and
  // round to the corners, so the mouth reads from any side.
  const gape = float(1).sub(smoothstep(0.0012, 0.003, abs(p.y.sub(MOUTH_Y)))).mul(float(1).sub(smoothstep(-0.466, -0.458, p.z))).mul(sculpted);
  col = mix(col, color(0x101316), gape.mul(0.9));
  // Open, the gape (the skin stretched from lip to jaw) is the mouth's dark inside: a hint of the gill rakers' grey
  // striping deep in it, nothing lit.
  const gaping = state.z.toVarying('vWsGape');
  // Per vertex 0 (upper head) or 1 (jaw), interpolated: in between only on the triangles that span the gape.
  const across = jawBelow(positionGeometry).toVarying('vWsJaw');
  const inside = smoothstep(0.005, 0.03, across).mul(float(1).sub(smoothstep(0.97, 0.997, across))).mul(float(1).sub(smoothstep(-0.46, -0.43, p.z))).mul(smoothstep(0.05, 0.2, gaping)).mul(sculpted);
  const rakers = smoothstep(0.3, 0.9, sin(p.x.mul(900)).mul(0.5).add(0.5)).mul(0.25).add(0.75);
  col = mix(col, color(0x2a2224).mul(rakers), inside);
  m.colorNode = throughWater(col);
  // The skin's relief, in metres: thick, rough hide, finely pitted, with shallow folds, the ridges standing a few
  // centimetres proud, the gill flaps overlapping and the scratches pressed in. The fine detail fades out with
  // distance before it can shimmer; the ridges and gills stay.
  const near = float(1).sub(smoothstep(8, 30, positionView.z.negate()));
  const pits = mx_worley_noise_float(p.mul(800)).mul(0.002);
  const folds = n2.mul(0.008).add(n3.mul(0.003));
  const gillStep = smoothstep(-0.002, 0.0005, gillD).mul(float(1).sub(smoothstep(0.002, 0.009, gillD))).mul(gillSpan).mul(gillIn).mul(gillLen).mul(0.012);
  const relief = pits.add(folds).sub(scratch.mul(0.002)).mul(near).add(ridgeTall.mul(0.035)).add(gillStep);
  m.normalNode = bumpMap(relief, float(1));
  // Wet but not glossy: denticles keep the hide fairly matte, a little shinier where it's smoother.
  m.roughnessNode = n2.mul(0.06).add(0.52).sub(scratch.mul(0.05)).max(inside);
  m.emissiveNode = causticLight(0.5).mul(col).mul(normalWorld.y.max(0)).add(throughWater(col).mul(normalWorld.y.negate().max(0)).mul(0.08));
  m.side = THREE.DoubleSide;
  return m;
}
