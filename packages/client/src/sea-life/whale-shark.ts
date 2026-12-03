import * as THREE from 'three/webgpu';
import { abs, attribute, color, cos, dot, float, Fn, fract, instancedDynamicBufferAttribute, mix, mx_noise_float, mx_worley_noise_float, normalGeometry, normalLocal, normalWorld, positionGeometry, sin, smoothstep, vec2, vec3 } from 'three/tsl';
import { WATER_LEVEL, WHALE_SHARK, whaleSharkPose, type WhaleSharkPose } from '@game/shared';
import { causticLight, throughWater } from '../reef/water-light';

/**
 * The whale shark, built in code: a broad, flat head with the wide mouth straight across its front, a body thickest
 * behind the gills with ridges running down its back, the tall first dorsal fin and a small second one, long swept
 * pectorals, a keeled tail stock and the crescent tail with its taller upper lobe. Two remoras ride under its belly.
 * Its skin is shaded from body coordinates: slate blue-grey above with the checkerboard of pale spots and thin pale
 * stripes that every whale shark carries (each one's own), smaller and denser spots on the head, a white belly, and
 * the five gill slits on each side.
 *
 * One mesh, 1 unit long nose (-Z) to tail; the vertex stage swims it: a wave of sideways bend running back along the
 * body, growing towards the tail, and the pectorals rising and falling a little.
 */

/** Per vertex `shark`: how far back along the body (0 nose .. 1 tail tip), angle round the body (rad, 0 on top), part, top-or-under. */
const Part = { Body: 0, Fin: 1, Pectoral: 2, Remora: 3 } as const;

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
  vertex(x: number, y: number, z: number, t: number, ang: number, part: number, top: number): number {
    this.pos.push(x, y, z);
    this.att.push(t, ang, part, top);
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
        row.push(b.vertex(p.x, p.y, p.z, Math.min(1, Math.max(0, p.z + 0.5)), 0, part, 1));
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
      row.push(b.vertex(x, cy + y, t - 0.5, t, a, Part.Body, sy > -0.25 ? 1 : 0));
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
  const nose = b.vertex(0, ny, -0.502, 0, 0, Part.Body, 1);
  for (let k = 0; k < around; k++) b.index.push(nose, rows[0]![k]!, rows[0]![(k + 1) % around]!);
  const last = rows.at(-1)!;
  const [, , ty] = station(0.96);
  const tail = b.vertex(0, ty, 0.462, 0.96, 0, Part.Body, 1);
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
  // Two remoras under the belly: slim grey fish, heads forward, pressed to the skin.
  for (const [x, z] of [[0.025, -0.18], [-0.03, -0.06]] as const) {
    const [, h, cy] = station(z + 0.5);
    const r: number[][] = [];
    for (let i = 0; i <= 6; i++) {
      const q = i / 6;
      const rad = 0.008 * Math.sin(Math.PI * Math.min(1, q * 1.15 + 0.08)) + 0.001;
      const row: number[] = [];
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        row.push(b.vertex(x + Math.cos(a) * rad, cy - h - 0.009 + Math.sin(a) * rad * 0.8, z + q * 0.055, z + 0.5, a, Part.Remora, Math.sin(a) > 0 ? 1 : 0));
      }
      r.push(row);
    }
    for (let i = 0; i < 6; i++) for (let k = 0; k < 6; k++) b.quad(r[i]![k]!, r[i]![(k + 1) % 6]!, r[i + 1]![(k + 1) % 6]!, r[i + 1]![k]!);
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
  g.setAttribute('shark', new THREE.Float32BufferAttribute(b.att, 4));
  g.setIndex(b.index);
  g.computeVertexNormals();
  return g;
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
  private source?: THREE.BufferGeometry;
  private material?: THREE.Material;
  private rows = [0, 1, 2].map(() => new THREE.InstancedBufferAttribute(new Float32Array(4), 4).setUsage(THREE.DynamicDrawUsage));
  private poseAttr = new THREE.InstancedBufferAttribute(new Float32Array(4), 4).setUsage(THREE.DynamicDrawUsage);
  private pose: WhaleSharkPose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, phase: 0 };
  drawn = 0;
  frozen: number | null = null;
  private clock = 0;

  constructor(private readonly range: number) {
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
    quat.setFromEuler(euler.set(p.pitch, p.yaw, p.roll));
    matrix.compose(at.set(p.x, p.y, p.z), quat, scl.setScalar(WHALE_SHARK.length));
    const e = matrix.elements;
    for (let k = 0; k < 3; k++) this.rows[k]!.setXYZW(0, e[k]!, e[k + 4]!, e[k + 8]!, e[k + 12]!);
    this.poseAttr.setXYZW(0, p.phase, seconds % 3600, 0, 0);
    for (const a of [...this.rows, this.poseAttr]) a.needsUpdate = true;
  }

  private build(): void {
    const source = whaleSharkGeometry();
    this.source = source;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', source.getAttribute('position'));
    g.setAttribute('normal', source.getAttribute('normal'));
    g.setAttribute('shark', source.getAttribute('shark'));
    g.setIndex(source.getIndex());
    g.setAttribute('mRow0', this.rows[0]!);
    g.setAttribute('mRow1', this.rows[1]!);
    g.setAttribute('mRow2', this.rows[2]!);
    g.setAttribute('mPose', this.poseAttr);
    g.instanceCount = 1;
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    this.geometry = g;
    this.material = whaleSharkMaterial(this.rows, this.poseAttr);
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.name = 'whale-shark';
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.group.add(this.mesh);
  }

  dispose(): void {
    this.geometry?.dispose();
    this.source?.dispose();
    this.material?.dispose();
    this.group.clear();
  }
}

type F = THREE.Node<'float'>;

/** The sideways bend at body position t (0 nose .. 1 tail tip) for stroke phase `phase`. */
const bend = (t: F, phase: F): F => smoothstep(0.25, 1.05, t).pow(1.6).mul(0.075).mul(sin(phase.sub(t.mul(5.2)))).add(sin(phase.sub(1.2)).mul(0.006));

export function whaleSharkMaterial(rows: THREE.InstancedBufferAttribute[], poseAttr: THREE.InstancedBufferAttribute): THREE.MeshStandardNodeMaterial {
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
    const pect = float(1).sub(att.z.sub(Part.Pectoral).abs().min(1));
    const flap = pect.mul(abs(p.x).sub(0.08).max(0)).mul(sin(clock.mul(0.5)).mul(0.25));
    const local = vec3(p.x.add(dx), p.y.add(flap), p.z);
    const nl = vec3(n.x, n.y, n.z.sub(slope.mul(n.x)));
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
  const part = a.z;
  // Round the body: angle from the top (0) down each flank (pi at the belly); unrolled, it's the spot grid's other axis.
  const ang = abs(a.y.sub(Math.PI)).negate().add(Math.PI);
  const isBody = float(1).sub(part.min(1));
  const isRemora = float(1).sub(part.sub(Part.Remora).abs().min(1));
  const isPect = float(1).sub(part.sub(Part.Pectoral).abs().min(1));
  // Slate blue-grey on top, the belly white, the line between them low on the flank and soft.
  const back = color(0x3a4a58).mul(mx_noise_float(p.mul(14)).mul(0.08).add(0.96));
  const belly = color(0xe4e2dc);
  const under = smoothstep(0.3, 0.65, up.negate()).mul(isBody.add(isRemora).min(1));
  // The checkerboard: rows of pale spots between thin pale bars across the body and lines along it; on the head
  // the spots crowd smaller and closer.
  const head = float(1).sub(smoothstep(0.08, 0.2, t));
  const density = mix(float(55), float(110), head);
  const uv = vec2(t.mul(density), ang.mul(density.mul(0.085)));
  const cell = mx_worley_noise_float(uv.add(vec2(3.1, 7.7)));
  const spot = float(1).sub(smoothstep(0.18, 0.3, cell));
  const bars = float(1).sub(smoothstep(0.02, 0.05, abs(fract(t.mul(26).add(mx_noise_float(p.mul(9)).mul(0.25))).sub(0.5)))).mul(smoothstep(0.12, 0.2, t)).mul(float(1).sub(smoothstep(0.7, 0.8, t)));
  const lines = float(1).sub(smoothstep(0.015, 0.04, abs(fract(ang.mul(1.15)).sub(0.5)))).mul(smoothstep(0.12, 0.2, t)).mul(float(1).sub(smoothstep(0.75, 0.85, t)));
  const marks = spot.max(bars.mul(0.7)).max(lines.mul(0.55)).mul(float(1).sub(under));
  let col: THREE.Node<'vec3'> = mix(back, belly, under);
  // Fins: the back's colour (spotted on top, but no bars or lines), a pectoral's underside paler.
  const finSpot = float(1).sub(smoothstep(0.15, 0.27, mx_worley_noise_float(p.xz.add(p.yy).mul(70))));
  const marked = mix(marks, finSpot.mul(0.7).mul(float(1).sub(isPect.mul(smoothstep(0.1, 0.4, up.negate())))), float(1).sub(isBody));
  col = mix(col, color(0xd9dcd8), marked.mul(float(1).sub(isRemora)));
  col = mix(col, belly.mul(0.85), isPect.mul(smoothstep(0.2, 0.6, up.negate())));
  // Gill slits: five tall dark lines down each flank behind the head.
  const gillT = float(1).sub(smoothstep(0.0016, 0.0034, abs(fract(t.sub(0.155).div(0.017)).sub(0.5).mul(0.017)))).mul(smoothstep(0.15, 0.155, t)).mul(float(1).sub(smoothstep(0.235, 0.24, t)));
  const gills = gillT.mul(smoothstep(1.0, 1.25, ang)).mul(float(1).sub(smoothstep(1.85, 2.1, ang))).mul(isBody).mul(0.75);
  // The mouth: a dark line straight across the front of the head.
  // (Across the front at the head's mid-height, curving back a little at the corners.)
  const mouthY = p.y.add(0.004).sub(abs(p.x).mul(0.12));
  const mouth = float(1).sub(smoothstep(0.003, 0.006, abs(mouthY))).mul(float(1).sub(smoothstep(0.012, 0.03, t))).mul(isBody);
  // Eyes: small, dark, low on the head's sides.
  const eyeD = vec2(t.sub(0.06), ang.sub(1.45).mul(0.08)).length();
  const eye = float(1).sub(smoothstep(0.004, 0.007, eyeD)).mul(isBody);
  col = mix(col, color(0x1a1f24), gills.mul(0.8).max(mouth.mul(0.9)).max(eye));
  // Remoras: grey, a darker stripe along each side.
  col = mix(col, mix(color(0x6d6f70), color(0x3a3c3e), smoothstep(0.6, 0.9, abs(cos(a.y)))), isRemora);
  m.colorNode = throughWater(col);
  m.emissiveNode = causticLight(0.5).mul(col).mul(normalWorld.y.max(0)).add(throughWater(col).mul(normalWorld.y.negate().max(0)).mul(0.18));
  m.side = THREE.DoubleSide;
  return m;
}
