import * as THREE from 'three/webgpu';
import { abs, attribute, bumpMap, color, float, Fn, fract, length, max, mix, mx_noise_float, mx_worley_noise_float, normalWorld, positionGeometry, positionView, sin, smoothstep, uniform, vec2, vec3 } from 'three/tsl';
import { GIANT_SQUID, SQUID_SCALE, squidFight, type WhalePose } from '@game/shared';
import { causticLight, throughWater } from '../reef/water-light';
import { armRadius, clubFlatten, newChains, poseArms, SQUID_ARMS, type ArmChain } from './squid-rig';

/**
 * The giant squid (Architeuthis), built here rather than downloaded: no CC model has a real one's anatomy with arms
 * that can be posed, and its arms have to wrap the sperm whale. Two draws:
 *
 * - The body, in metres, mantle tip to -Z: a long mantle tapering to a point, the pair of rounded fins at its tip, the
 *   collar, a narrow neck, the head with its eyes (the largest of any animal, a quarter of a metre across) bulging out
 *   at the sides, the funnel under it, and the crown the arms leave from. The mantle squeezes with each jet and the fins
 *   ripple, in the vertex stage.
 * - The arms and tentacles: a tube along each bone chain squid-rig.ts grows every frame (world space, rebuilt on the
 *   CPU only while it's in view: about 3,000 vertices).
 *
 * The skin: deep red-maroon chromatophores, a couple of centimetres apart, over a silvery pink under-layer that shows
 * through on the belly and between them; in the fight they flash, dark waves running down the mantle. The arms' inner
 * faces are pale and lined with two rows of sucker cups (four on the tentacles' clubs).
 */

/** The body is modelled at its base size (metres below) and the mesh scaled up by SQUID_SCALE. */
const BODY = GIANT_SQUID.body / SQUID_SCALE;
const MANTLE = GIANT_SQUID.mantle / SQUID_SCALE;
/** Where the eyes are, from the mantle tip (m), and their radius on the skin. */
const EYE_AT = 2.42;
const EYE_R = 0.125;
/** Vertices round each arm ring. */
const AROUND = 8;
const COS = Array.from({ length: AROUND }, (_, k) => Math.cos((k / AROUND) * Math.PI * 2));
const SIN = Array.from({ length: AROUND }, (_, k) => Math.sin((k / AROUND) * Math.PI * 2));

const smooth = (e0: number, e1: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/** Radius (m) of the body `d` metres from the mantle tip (before the eyes' bulge). */
export function bodyRadius(d: number): number {
  if (d <= MANTLE - 0.04) {
    const grow = 1 - Math.pow(1 - Math.min(d / 0.95, 1), 2.2);
    return 0.235 * Math.pow(Math.max(0, grow), 0.85) * (1 - 0.06 * smooth(1.2, MANTLE, d));
  }
  const knots: [number, number][] = [[MANTLE - 0.04, 0.2209], [MANTLE + 0.02, 0.226], [MANTLE + 0.1, 0.168], [MANTLE + 0.2, 0.18], [2.42, 0.19], [2.62, 0.168], [BODY, 0.112]];
  for (let i = 1; i < knots.length; i++) {
    const [d1, r1] = knots[i]!;
    const [d0, r0] = knots[i - 1]!;
    if (d <= d1) return r0 + (r1 - r0) * smooth(d0, d1, d);
  }
  return knots[knots.length - 1]![1];
}

const wrapAngle = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
/** How far (in eye radii) a point on the head is from the nearer eye's centre (the eyes look out sideways, a little up). */
function eyeDistance(d: number, phi: number): number {
  const off = Math.min(Math.abs(wrapAngle(phi - 0.12)), Math.abs(wrapAngle(phi - Math.PI + 0.12)));
  return Math.hypot((d - EYE_AT) / EYE_R, (off * 0.19) / EYE_R);
}

/** How far up the mantle the fins run from its tip (m): about a third of its length. */
const FIN_LENGTH = 0.75;
/**
 * Fin span (m) out from the mantle side, `d` metres from the tip: small rounded lobes, broadest a little under halfway
 * along, together a blunt heart about as wide as it is long.
 */
export function finSpan(d: number): number {
  const u = (d - 0.03) / FIN_LENGTH;
  if (u <= 0 || u >= 1) return 0;
  return 0.25 * Math.pow(Math.sin(Math.PI * Math.pow(u, 0.75)), 0.7);
}

/**
 * The body: lathe, fins, funnel. Attribute `sq`: metres from the mantle tip, fin (0 .. 1 out along its span, 0 off
 * it), eye (1 on the eye), funnel (1 on it).
 */
export function squidBodyGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const sq: number[] = [];
  const idx: number[] = [];
  const RINGS = 64;
  const AROUND = 32;
  // The lathe: rings from the tip (a point) to the crown.
  const base = 0;
  for (let i = 0; i <= RINGS; i++) {
    const d = (i / RINGS) * BODY;
    for (let k = 0; k < AROUND; k++) {
      const phi = (k / AROUND) * Math.PI * 2;
      const e = eyeDistance(d, phi);
      const bulge = 0.07 * Math.exp(-e * e * 0.45);
      const r = bodyRadius(d) + bulge * smooth(MANTLE + 0.1, MANTLE + 0.25, d);
      pos.push(Math.cos(phi) * r, Math.sin(phi) * r, d - BODY);
      sq.push(d, 0, 1 - smooth(0.82, 1, e), 0);
    }
  }
  for (let i = 0; i < RINGS; i++)
    for (let k = 0; k < AROUND; k++) {
      const a = base + i * AROUND + k;
      const b = base + i * AROUND + ((k + 1) % AROUND);
      idx.push(a, a + AROUND, b, b, a + AROUND, b + AROUND);
    }
  // The fins: a top and an underside, each a grid out from the mantle side to the rim.
  const FD = 18;
  const FW = 8;
  for (const side of [1, -1])
    for (const face of [1, -1]) {
      const start = pos.length / 3;
      for (let i = 0; i <= FD; i++) {
        const d = 0.03 + (i / FD) * FIN_LENGTH;
        const span = finSpan(d);
        const root = bodyRadius(d) * 0.92;
        for (let j = 0; j <= FW; j++) {
          const w = j / FW;
          const thick = (0.022 * Math.pow(1 - w, 0.7) + 0.0015) * Math.min(1, span / 0.06);
          pos.push(side * (root + w * span), face * thick, d - BODY);
          sq.push(d, w * (span > 0 ? 1 : 0), 0, 0);
        }
      }
      for (let i = 0; i < FD; i++)
        for (let j = 0; j < FW; j++) {
          const a = start + i * (FW + 1) + j;
          const b = a + FW + 1;
          if (side * face > 0) idx.push(a, a + 1, b, b, a + 1, b + 1);
          else idx.push(a, b, a + 1, a + 1, b, b + 1);
        }
    }
  // The funnel: a short tapering tube under the head, its mouth forward, just showing below the collar.
  const FR = 8;
  const FA = 12;
  const fstart = pos.length / 3;
  for (let i = 0; i <= FR; i++) {
    const u = i / FR;
    const d = MANTLE - 0.12 + u * 0.4;
    const r = 0.075 - 0.04 * u;
    const cy = -(bodyRadius(d) - r * 0.55);
    for (let k = 0; k < FA; k++) {
      const a = (k / FA) * Math.PI * 2;
      pos.push(Math.cos(a) * r, cy + Math.sin(a) * r * 0.8, d - BODY);
      sq.push(d, 0, 0, 1);
    }
  }
  for (let i = 0; i < FR; i++)
    for (let k = 0; k < FA; k++) {
      const a = fstart + i * FA + k;
      const b = fstart + i * FA + ((k + 1) % FA);
      idx.push(a, a + FA, b, b, a + FA, b + FA);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('sq', new THREE.Float32BufferAttribute(sq, 4));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

type F = THREE.Node<'float'>;
type V3 = THREE.Node<'vec3'>;

/**
 * Chromatophore skin at `q` (m, any frame that stays with the skin): red-maroon pigment cells over a silvery pink
 * under-layer. `pale` (0 .. 1) thins the pigment (the belly, the arms' inner faces); `flash` darkens in waves.
 */
function chromatophores(q: V3, pale: F, flash: F): V3 {
  const cells = mx_worley_noise_float(q.mul(48));
  const patch = mx_noise_float(q.mul(2.3)).mul(0.5).add(0.5);
  const expand = patch.mul(0.25).add(0.7).add(flash.mul(0.3)).mul(float(1).sub(pale.mul(0.6)));
  // Expanded cells crowd together: most of the skin is pigment, the under-layer showing in the gaps.
  const dots = smoothstep(expand.mul(0.75).add(0.08), expand.mul(0.75).sub(0.06), cells);
  const under = mix(color(0x7a4a40), color(0xb8968a), pale);
  const pigment = mix(color(0x3e0c0a), color(0x6e1a12), mx_noise_float(q.mul(7.1).add(3.3)).mul(0.5).add(0.5));
  // Far off the dots blur into their average (a deep maroon, paler underneath); close to, they show, softly.
  const near = float(1).sub(smoothstep(3, 12, positionView.z.negate())).mul(0.6);
  const blend = mix(expand.clamp(0, 1), dots, near);
  return mix(under, pigment, blend);
}

/**
 * Lit through the water above, like every other animal down here; the emissive term adds caustics on top. Sunlight
 * 30 m down has lost all its red, which would leave a red animal a featureless blue-black: a share of its own colour
 * is kept (as a diver's eye and a torch-lit photo both see it), so it reads as the deep maroon it is.
 */
function finish(m: THREE.MeshStandardNodeMaterial, col: V3, relief: F, rough: F): void {
  m.colorNode = mix(throughWater(col), col.mul(vec3(0.6, 0.42, 0.46)), 0.4);
  m.normalNode = bumpMap(relief, float(1));
  m.roughnessNode = rough;
  m.emissiveNode = causticLight(0.5).mul(col).mul(normalWorld.y.max(0)).add(throughWater(col).mul(normalWorld.y.negate().max(0)).mul(0.08));
}

interface SquidUniforms {
  phase: THREE.UniformNode<'float', number>;
  stroke: THREE.UniformNode<'float', number>;
  fight: THREE.UniformNode<'float', number>;
  clock: THREE.UniformNode<'float', number>;
}

function bodyMaterial(u: SquidUniforms): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.5, metalness: 0 });
  const sq = attribute('sq', 'vec4');
  m.positionNode = Fn(() => {
    const p = positionGeometry;
    const d = sq.x;
    // Each jet: the mantle squeezes (most in its middle, the collar and the pointed tip least), then refills.
    const mantle = float(1).sub(smoothstep(MANTLE - 0.15, MANTLE, d)).mul(smoothstep(0.15, 0.7, d));
    const pulse = sin(u.phase).mul(0.055).mul(u.stroke.add(0.2)).mul(mantle).mul(float(1).sub(sq.y.sign()));
    // The fins ripple: a wave running back along them, bigger towards the rim; harder when it's swimming.
    const wave = sin(u.clock.mul(u.stroke.mul(4).add(2.4)).sub(d.mul(9))).mul(sq.y.pow(1.3)).mul(u.stroke.mul(0.07).add(0.06));
    return vec3(p.x.mul(pulse.add(1)), p.y.mul(pulse.add(1)).add(wave), p.z);
  })();
  const p = positionGeometry.toVarying('vSqP');
  const a = sq.toVarying('vSqA');
  const d = a.x;
  const eye = a.z;
  const belly = smoothstep(0.05, -0.15, p.y.div(p.xy.length().max(0.01)));
  // Dark waves sweep the mantle when it's fighting (the passing-cloud display).
  const flash = sin(d.mul(6).add(u.clock.mul(7))).mul(0.5).add(0.5).mul(u.fight);
  let col = chromatophores(p, belly.mul(0.85).add(a.w), flash);
  // The fins a touch darker at the rim; the funnel pale.
  col = mix(col, col.mul(0.75), a.y.mul(0.5));
  // The eye: black pupil, a silver-blue iris ring round it, a pale lid ring.
  const lid = eye.mul(float(1).sub(smoothstep(0.3, 0.6, eye)));
  const iris = smoothstep(0.55, 0.75, eye).mul(float(1).sub(smoothstep(0.85, 0.95, eye)));
  const pupil = smoothstep(0.88, 0.97, eye);
  col = mix(col, color(0xc9a79a), lid.mul(0.6));
  col = mix(col, color(0x404c52), iris.mul(0.8));
  col = mix(col, color(0x030304), pupil);
  const pores = mx_worley_noise_float(p.mul(48));
  const relief = smoothstep(0.1, 0.4, pores).mul(0.0012).mul(float(1).sub(eye)).add(eye.mul(0.004));
  finish(m, col, relief, float(0.48).sub(eye.mul(0.4)));
  m.side = THREE.DoubleSide;
  return m;
}

function armsMaterial(u: SquidUniforms): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.5, metalness: 0 });
  const arm = attribute('arm', 'vec4').toVarying('vSqArm');
  const along = arm.x;
  const radius = arm.y;
  const oral = arm.z;
  const club = arm.w.fract();
  const id = arm.w.floor();
  const q = vec3(along, oral.mul(radius), id.mul(3.7));
  const face = smoothstep(1.35, 0.75, abs(oral));
  const flash = sin(along.mul(4).sub(u.clock.mul(6))).mul(0.5).add(0.5).mul(u.fight).mul(0.7);
  let col = chromatophores(q, face, flash);
  // Sucker cups down the inner face: two staggered rows on an arm, four on a club, none on a tentacle's bare stalk.
  const tentacle = smoothstep(7.5, 8.5, id);
  const rows = mix(float(2), float(4), club);
  const across = oral.div(0.9).add(1).mul(rows.mul(0.5));
  const row = across.floor();
  const spacing = max(radius.mul(mix(float(1.15), float(0.7), club)), 0.006);
  const cellU = fract(along.div(spacing).add(row.mul(0.5))).sub(0.5);
  const cellV = fract(across).sub(0.5);
  const dist = length(vec2(cellU, cellV.mul(1.2)));
  const show = smoothstep(1.0, 0.85, abs(oral)).mul(mix(float(1), club, tentacle));
  const rim = smoothstep(0.42, 0.33, dist).mul(float(1).sub(smoothstep(0.24, 0.16, dist))).mul(show);
  const cup = smoothstep(0.24, 0.16, dist).mul(show);
  col = mix(col, color(0xe6d3c4), rim);
  col = mix(col, color(0x5a3a33), cup.mul(0.85));
  const relief = rim.mul(radius.mul(0.06)).sub(cup.mul(radius.mul(0.04)));
  finish(m, col, relief, float(0.46).sub(rim.mul(0.1)));
  return m;
}

/** The squid as drawn: body and arms, posed each frame it's in view. */
export class SquidView {
  readonly group = new THREE.Group();
  private readonly body: THREE.Mesh;
  private readonly arms: THREE.Mesh;
  private readonly armGeometry: THREE.BufferGeometry;
  private readonly armPos: THREE.BufferAttribute;
  private readonly armNor: THREE.BufferAttribute;
  private readonly chains: ArmChain[] = newChains();
  private readonly u: SquidUniforms = { phase: uniform(0), stroke: uniform(0), fight: uniform(0), clock: uniform(0) };
  /** Ring centres pushed out of the whale on the last pose (tests: should stay 0). */
  pushed = 0;
  drawn = false;

  constructor() {
    this.group.name = 'giant-squid';
    this.body = new THREE.Mesh(squidBodyGeometry(), bodyMaterial(this.u));
    this.body.name = 'giant-squid-body';
    this.body.frustumCulled = false;
    this.body.scale.setScalar(SQUID_SCALE);
    // The arm tubes: AROUND vertices per ring, the attribute `arm` fixed (along, radius, angle from the sucker face,
    // club + 10 x arm index), positions and normals rewritten each frame.
    let verts = 0;
    for (const a of SQUID_ARMS) verts += (a.bones + 1) * AROUND;
    this.armPos = new THREE.BufferAttribute(new Float32Array(verts * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.armNor = new THREE.BufferAttribute(new Float32Array(verts * 3), 3).setUsage(THREE.DynamicDrawUsage);
    const att = new Float32Array(verts * 4);
    const idx: number[] = [];
    let v = 0;
    SQUID_ARMS.forEach((a, i) => {
      const start = v;
      for (let j = 0; j <= a.bones; j++) {
        const s = j / a.bones;
        const club = a.tentacle ? smooth(0.8, 0.86, s) * (1 - smooth(0.96, 1, s)) : 0;
        for (let k = 0; k < AROUND; k++) {
          const th = (k / AROUND) * Math.PI * 2;
          att.set([s * a.length, armRadius(a, s), Math.atan2(Math.sin(th - Math.PI), Math.cos(th - Math.PI)), i + Math.min(0.99, club)], v * 4);
          v++;
        }
      }
      for (let j = 0; j < a.bones; j++)
        for (let k = 0; k < AROUND; k++) {
          const p = start + j * AROUND + k;
          const q = start + j * AROUND + ((k + 1) % AROUND);
          idx.push(p, q, p + AROUND, q, q + AROUND, p + AROUND);
        }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', this.armPos);
    g.setAttribute('normal', this.armNor);
    g.setAttribute('arm', new THREE.BufferAttribute(att, 4));
    g.setIndex(idx);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    this.armGeometry = g;
    this.arms = new THREE.Mesh(g, armsMaterial(this.u));
    this.arms.name = 'giant-squid-arms';
    this.arms.frustumCulled = false;
    this.group.add(this.body, this.arms);
    this.group.visible = false;
  }

  /** Poses it at `seconds` (or hides it): `whale` is the sperm whale it fights. */
  update(pose: WhalePose | null, whale: WhalePose, seconds: number): void {
    this.drawn = !!pose;
    this.group.visible = !!pose;
    if (!pose) return;
    const fight = squidFight(seconds);
    this.body.position.set(pose.x, pose.y, pose.z);
    this.body.rotation.set(pose.pitch, pose.yaw, pose.roll, 'YXZ');
    this.u.phase.value = pose.phase % (Math.PI * 2000);
    this.u.stroke.value = pose.stroke;
    this.u.fight.value = pose.fight;
    this.u.clock.value = seconds % 1000;
    const swim = fight.release > 0 ? fight.release : fight.f > 0 && fight.f < 8 ? 0.35 : 0.05;
    this.pushed = poseArms(pose, { clock: seconds % 1000, swim, fight: pose.fight, grip: fight.grip, whale }, this.chains);
    this.writeArms();
  }

  private writeArms(): void {
    const P = this.armPos.array as Float32Array;
    const Nn = this.armNor.array as Float32Array;
    let v = 0;
    SQUID_ARMS.forEach((a, i) => {
      const c = this.chains[i]!;
      for (let j = 0; j <= a.bones; j++) {
        const s = j / a.bones;
        const r = armRadius(a, s);
        const flat = clubFlatten(a, s);
        const k3 = j * 3;
        for (let k = 0; k < AROUND; k++) {
          const cs = COS[k]!;
          const sn = SIN[k]!;
          for (let e = 0; e < 3; e++) {
            const nx = c.n[k3 + e]! * cs + c.b[k3 + e]! * sn;
            P[v * 3 + e] = c.p[k3 + e]! + (c.n[k3 + e]! * cs * flat + c.b[k3 + e]! * sn) * r;
            Nn[v * 3 + e] = nx;
          }
          v++;
        }
      }
    });
    this.armPos.needsUpdate = true;
    this.armNor.needsUpdate = true;
  }

  /** Arm ring centres (world), for tests: chain i's ring j. */
  ring(i: number, j: number): [number, number, number] {
    const p = this.chains[i]!.p;
    return [p[j * 3]!, p[j * 3 + 1]!, p[j * 3 + 2]!];
  }

  dispose(): void {
    this.body.geometry.dispose();
    (this.body.material as THREE.Material).dispose();
    this.armGeometry.dispose();
    (this.arms.material as THREE.Material).dispose();
    this.group.clear();
  }
}

