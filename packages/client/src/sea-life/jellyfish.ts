import * as THREE from 'three/webgpu';
import { abs, attribute, color, cos, dot, float, Fn, fract, instancedDynamicBufferAttribute, mix, mx_noise_float, normalGeometry, normalLocal, normalView, positionGeometry, positionView, sin, smoothstep, vec3 } from 'three/tsl';
import { JELLIES, JellyKind, jellyPose, seaJellies, WATER_LEVEL, waterClarity, type Jelly, type JellyPose, type Land } from '@game/shared';
import { SEE_THROUGH } from '../underwater';
import { depthBelow, throughWater } from '../reef/water-light';

/**
 * Jellyfish, built in code: a moon jelly's flat, milky saucer with its four violet horseshoe gonads showing through
 * and a fine fringe of short tentacles round the rim; an Atlantic sea nettle's amber, striped dome trailing long
 * maroon tentacles and frilly cream oral arms. Each is one translucent shell (outer bell, the subumbrella under it,
 * the tentacles as a hanging curtain whose threads are cut out in the shader, and the oral arms as crossed frilled
 * ribbons), one instanced draw per species.
 *
 * The vertex stage beats the bell (a quick contraction, the rim pulling in and the dome lifting, then a slow
 * relaxation) and sends the beat rippling down the tentacles, which sway in the water and trail away from the drift.
 * The shell is see-through, thickest at its silhouette (as the bell's rim is), with a faint glow in the deep water.
 */

/** Per vertex `jel`: part, how far along it (0 apex or root .. 1 rim or tip), angle round the bell (0..1), and spare. */
const Part = { Bell: 0, Under: 1, Tentacles: 2, Arms: 3 } as const;

interface Shape {
  /** Height of the bell over its rim, as a share of its diameter. */
  dome: number;
  /** Tentacle curtain: how far it hangs (share of the bell's diameter), how many threads, how far it draws in. */
  tentacles: number;
  threads: number;
  gather: number;
  /** Oral arms: length and width (share of the diameter). */
  arms: number;
  armWidth: number;
}

const SHAPES: Record<JellyKind, Shape> = {
  [JellyKind.Moon]: { dome: 0.17, tentacles: 0.09, threads: 150, gather: 0.05, arms: 0.42, armWidth: 0.07 },
  [JellyKind.SeaNettle]: { dome: 0.36, tentacles: 5.2, threads: 26, gather: 0.12, arms: 3.2, armWidth: 0.13 },
};

class Builder {
  pos: number[] = [];
  jel: number[] = [];
  index: number[] = [];
  vertex(x: number, y: number, z: number, part: number, t: number, a: number): number {
    this.pos.push(x, y, z);
    this.jel.push(part, t, a, 0);
    return this.pos.length / 3 - 1;
  }
  /** Rows of a surface of revolution (or any grid), `cols` round and wrapping. */
  grid(rows: number[][], wrap: boolean): void {
    for (let r = 0; r < rows.length - 1; r++) {
      const a = rows[r]!;
      const b = rows[r + 1]!;
      for (let k = 0; k < (wrap ? a.length : a.length - 1); k++) {
        const k2 = (k + 1) % a.length;
        this.index.push(a[k]!, b[k]!, b[k2]!, a[k]!, b[k2]!, a[k2]!);
      }
    }
  }
}

/** One species: 1 unit across the bell's rim, the rim at y = 0, apex up, tentacles and arms hanging down. */
export function jellyGeometry(kind: JellyKind): THREE.BufferGeometry {
  const s = SHAPES[kind];
  const b = new Builder();
  const around = 32;
  // The bell: a dome from the apex to the rim, the rim's edge curling in and down a little.
  const profile = (v: number): [number, number] => {
    const r = 0.5 * Math.sin((v * Math.PI) / 2) ** 0.85;
    let y = s.dome * Math.cos((v * Math.PI) / 2) ** 1.25;
    if (v > 0.88) y -= ((v - 0.88) / 0.12) ** 2 * 0.025;
    return [r, y];
  };
  const rings = 10;
  const outer: number[][] = [];
  const under: number[][] = [];
  for (let i = 0; i <= rings; i++) {
    const v = i / rings;
    const [r, y] = profile(v);
    const ro: number[] = [];
    const ru: number[] = [];
    for (let k = 0; k < around; k++) {
      const a = k / around;
      const c = Math.cos(a * Math.PI * 2);
      const sn = Math.sin(a * Math.PI * 2);
      ro.push(b.vertex(r * c, y, r * sn, Part.Bell, v, a));
      // The subumbrella: the bell's underside, a hollow a little inside the outer surface, meeting it at the rim.
      const ri = r * (0.97 - 0.05 * (1 - v));
      const yi = y - (s.dome * 0.45 + 0.02) * (1 - v) ** 0.8;
      ru.push(b.vertex(ri * c, yi, ri * sn, Part.Under, v, a));
    }
    outer.push(ro);
    under.push(ru);
  }
  b.grid(outer, true);
  b.grid(under.map((row) => [...row].reverse()), true);

  // The tentacles: a curtain hanging from the rim (its threads cut out in the shader), drawing in as it goes down.
  // (A moon jelly's fringe is short: a few rings do.)
  const drop = kind === JellyKind.Moon ? 3 : 12;
  const curtain: number[][] = [];
  const [rimR, rimY] = profile(1);
  for (let i = 0; i <= drop; i++) {
    const t = i / drop;
    const r = rimR * (1 - s.gather * t ** 0.7);
    const row: number[] = [];
    for (let k = 0; k < around * 2; k++) {
      const a = k / (around * 2);
      row.push(b.vertex(r * Math.cos(a * Math.PI * 2), rimY - 0.01 - t * s.tentacles, r * Math.sin(a * Math.PI * 2), Part.Tentacles, t, a));
    }
    curtain.push(row);
  }
  b.grid(curtain, true);

  // Oral arms: four ribbons from the middle of the underside, crossed in pairs, frilled in the shader.
  const armRows = 40;
  for (let arm = 0; arm < 4; arm++) {
    const ang = (arm / 4) * Math.PI * 2 + Math.PI / 4;
    const dx = Math.cos(ang);
    const dz = Math.sin(ang);
    const rows: number[][] = [];
    for (let i = 0; i <= armRows; i++) {
      const t = i / armRows;
      // A twisting, frilled ribbon: its width turns about the arm as it goes down and swells and narrows in frills.
      const w = s.armWidth * (1 - 0.55 * t) * 0.5 * (1 + 0.35 * Math.sin(t * 37 + arm));
      const twist = ang + Math.PI / 2 + t * 9 + arm * 0.7;
      const wx = Math.cos(twist) * w;
      const wz = Math.sin(twist) * w;
      // Each arm hangs a little out from the centre.
      const cx = dx * (0.05 + 0.05 * t);
      const cz = dz * (0.05 + 0.05 * t);
      const y = -s.dome * 0.35 - t * s.arms;
      rows.push([b.vertex(cx - wx, y, cz - wz, Part.Arms, t, arm / 4), b.vertex(cx + wx, y, cz + wz, Part.Arms, t, arm / 4 + 0.125)]);
    }
    b.grid(rows, false);
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
  g.setAttribute('jel', new THREE.Float32BufferAttribute(b.jel, 4));
  g.setIndex(b.index);
  g.computeVertexNormals();
  return g;
}

export interface JellyQuality {
  range: number;
  keep: number;
  fromAbove: boolean;
}

export function jellyQuality(tier: 'low' | 'medium' | 'high', refraction: boolean): JellyQuality {
  if (tier === 'low') return { range: 26, keep: 0.5, fromAbove: false };
  if (tier === 'medium') return { range: 38, keep: 1, fromAbove: refraction };
  return { range: 50, keep: 1, fromAbove: refraction };
}

interface Batch {
  kind: JellyKind;
  jellies: Jelly[];
  mesh?: THREE.Mesh;
  geometry?: THREE.InstancedBufferGeometry;
  rows: THREE.InstancedBufferAttribute[];
  pose: THREE.InstancedBufferAttribute;
}

const matrix = new THREE.Matrix4();
const quat = new THREE.Quaternion();
const axis = new THREE.Vector3();
const at = new THREE.Vector3();
const scl = new THREE.Vector3();
const pose: JellyPose = { x: 0, y: 0, z: 0, leanYaw: 0, lean: 0, scale: 1, pulse: 0, vx: 0, vz: 0 };

export class SeaJellies {
  readonly group = new THREE.Group();
  private batches: Batch[] = [];
  private materials: THREE.Material[] = [];
  private sources: THREE.BufferGeometry[] = [];
  private built = false;
  private all: Jelly[];
  drawn = 0;
  private clock = 0;
  frozen: number | null = null;

  constructor(lands: readonly Land[], private readonly quality: JellyQuality) {
    this.group.name = 'jellyfish';
    this.group.visible = false;
    const step = Math.max(1, Math.round(1 / quality.keep));
    let n = 0;
    this.all = seaJellies(lands).filter(() => n++ % step === 0);
    for (const kind of Object.values(JellyKind)) {
      const jellies = this.all.filter((j) => j.kind === kind);
      if (!jellies.length) continue;
      const rows = [0, 1, 2].map(() => new THREE.InstancedBufferAttribute(new Float32Array(jellies.length * 4), 4).setUsage(THREE.DynamicDrawUsage));
      const p = new THREE.InstancedBufferAttribute(new Float32Array(jellies.length * 4), 4).setUsage(THREE.DynamicDrawUsage);
      this.batches.push({ kind, jellies, rows, pose: p });
    }
  }

  get jellies(): readonly Jelly[] {
    return this.all;
  }

  poseOf(kind: JellyKind, n = 0): JellyPose | null {
    const j = this.all.filter((a) => a.kind === kind)[n];
    return j ? jellyPose(j, this.clock, { ...pose }) : null;
  }

  update(clock: number, camera: THREE.Camera): void {
    const seconds = this.frozen ?? clock;
    this.clock = seconds;
    const c = camera.position;
    const range = this.quality.range;
    const under = c.y < WATER_LEVEL;
    const near = this.all.some((j) => Math.hypot(j.x - c.x, j.z - c.z) < range + j.wander);
    const visible = near && (under || (this.quality.fromAbove && c.y < WATER_LEVEL + 20 && waterClarity(c.x, c.z) > SEE_THROUGH));
    this.group.visible = visible;
    this.drawn = 0;
    if (!visible) return;
    if (!this.built) this.build();
    const limit = range * range;
    for (const b of this.batches) {
      const spec = JELLIES[b.kind]!;
      let n = 0;
      for (const j of b.jellies) {
        jellyPose(j, seconds, pose);
        if ((pose.x - c.x) ** 2 + (pose.y - c.y) ** 2 + (pose.z - c.z) ** 2 > limit) continue;
        // Leaning: tipped `lean` about the horizontal axis square to `leanYaw`.
        quat.setFromAxisAngle(axis.set(Math.cos(pose.leanYaw), 0, -Math.sin(pose.leanYaw)), pose.lean);
        matrix.compose(at.set(pose.x, pose.y, pose.z), quat, scl.setScalar(spec.bell * pose.scale));
        const e = matrix.elements;
        for (let k = 0; k < 3; k++) b.rows[k]!.setXYZW(n, e[k]!, e[k + 4]!, e[k + 8]!, e[k + 12]!);
        b.pose.setXYZW(n, pose.pulse, j.seed, seconds % 3600, 0);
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
      const source = jellyGeometry(b.kind);
      this.sources.push(source);
      const g = new THREE.InstancedBufferGeometry();
      g.setAttribute('position', source.getAttribute('position'));
      g.setAttribute('normal', source.getAttribute('normal'));
      g.setAttribute('jel', source.getAttribute('jel'));
      g.setIndex(source.getIndex());
      g.setAttribute('mRow0', b.rows[0]!);
      g.setAttribute('mRow1', b.rows[1]!);
      g.setAttribute('mRow2', b.rows[2]!);
      g.setAttribute('mPose', b.pose);
      g.instanceCount = 0;
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
      const material = jellyMaterial(b.kind, b.rows, b.pose);
      this.materials.push(material);
      const mesh = new THREE.Mesh(g, material);
      mesh.name = `jelly-${JELLIES[b.kind]!.name.toLowerCase().replace(/[^a-z]+/g, '-')}`;
      mesh.frustumCulled = false;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.visible = false;
      // Drawn after the opaque world, like other see-through things.
      mesh.renderOrder = 2;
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

/** The bell's contraction through one beat: quick to close (the first 30%), slow to open. */
const contraction = (pulse: F): F => smoothstep(0, 0.3, pulse).mul(float(1).sub(smoothstep(0.3, 1, pulse)));

export function jellyMaterial(kind: JellyKind, rows: THREE.InstancedBufferAttribute[], poseAttr: THREE.InstancedBufferAttribute): THREE.MeshStandardNodeMaterial {
  const s = SHAPES[kind];
  const moon = kind === JellyKind.Moon;
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.25, metalness: 0, transparent: true, depthWrite: false, side: THREE.DoubleSide });
  const r0 = instancedDynamicBufferAttribute(rows[0]!, 'vec4' as const);
  const r1 = instancedDynamicBufferAttribute(rows[1]!, 'vec4' as const);
  const r2 = instancedDynamicBufferAttribute(rows[2]!, 'vec4' as const);
  const state = instancedDynamicBufferAttribute(poseAttr, 'vec4' as const);
  const pulse = state.x;
  const seed = state.y;
  const clock = state.z;
  const jel = attribute('jel', 'vec4');

  m.positionNode = Fn(() => {
    const p = positionGeometry;
    const n = normalGeometry;
    const part = jel.x;
    const t = jel.y;
    const a = jel.z.mul(Math.PI * 2);
    const hanging = smoothstep(1.5, 2, part);
    const bell = float(1).sub(hanging);
    const c = contraction(pulse);
    // The bell: the rim pulls in and the dome rises as it closes.
    const rim = smoothstep(0.1, 0.5, p.xz.length());
    const squeeze = float(1).sub(c.mul(0.2).mul(rim.mul(0.7).add(0.3)));
    // Hanging parts: the beat travels down them a moment late, and they sway and trail.
    const late = contraction(fract(pulse.sub(t.mul(0.35)).add(1)));
    const hang = float(1).sub(late.mul(0.16).mul(float(1).sub(t.mul(0.6))));
    const radial = mix(squeeze, hang, hanging);
    const lift = bell.mul(c).mul(p.y.max(0)).mul(0.35);
    const length = part.sub(2).abs().lessThan(0.5).select(float(s.tentacles), float(s.arms));
    const reach = t.pow(1.6).mul(length).mul(hanging);
    // Swaying together in the water (a wave running down from the bell), each thread a touch out of step with the next.
    const swayA = sin(clock.mul(0.8).add(seed.mul(40)).sub(t.mul(5))).add(sin(a.mul(5).add(clock.mul(1.3)).sub(t.mul(7))).mul(0.15));
    const swayB = cos(clock.mul(0.6).add(seed.mul(23)).sub(t.mul(4))).add(cos(a.mul(4).add(clock.mul(1.1)).sub(t.mul(6))).mul(0.15));
    // A frill along each oral arm: the ribbon's edge rippling.
    const frill = part.sub(3).abs().lessThan(0.5).select(sin(t.mul(60).add(clock.mul(2))).mul(0.012).mul(t.add(0.3)), float(0));
    const local = vec3(p.x.mul(radial).add(reach.mul(swayA).mul(0.09)).add(frill.mul(cos(a))), p.y.add(lift), p.z.mul(radial).add(reach.mul(swayB).mul(0.09)).add(frill.mul(sin(a))));
    const nl = n;
    const kx = dot(r0.xyz, r0.xyz);
    const ky = dot(r1.xyz, r1.xyz);
    const kz = dot(r2.xyz, r2.xyz);
    normalLocal.assign(vec3(dot(r0.xyz, nl).div(kx), dot(r1.xyz, nl).div(ky), dot(r2.xyz, nl).div(kz)).normalize());
    return vec3(dot(r0.xyz, local).add(r0.w), dot(r1.xyz, local).add(r1.w), dot(r2.xyz, local).add(r2.w));
  })();

  // --- Look ---
  const jv = jel.toVarying('vJel');
  const p = positionGeometry.toVarying('vJelP');
  const part = jv.x;
  const t = jv.y;
  const a = jv.z;
  const isBell = float(1).sub(smoothstep(0.5, 1, part.sub(0).abs()));
  const isUnder = float(1).sub(smoothstep(0.5, 1, part.sub(1).abs()));
  const isTent = float(1).sub(smoothstep(0.5, 1, part.sub(2).abs()));
  const isArm = float(1).sub(smoothstep(0.5, 1, part.sub(3).abs()));
  // How edge-on the surface is to the eye: a bell is clearest face-on and thickest at its silhouette.
  const facing = abs(dot(normalView, positionView.negate().normalize()));
  const edge = float(1).sub(facing).pow(1.6);
  const grain = mx_noise_float(p.mul(24).add(seed.mul(9)));

  let body: THREE.Node<'vec3'>;
  let alpha: F;
  if (moon) {
    // Milky blue-white glass; the four horseshoe gonads round the centre in violet-pink; a faint radial canal web.
    const glass = color(0xcfe3f0);
    const ang = a.mul(Math.PI * 2);
    const rr = p.xz.length();
    // Four horseshoes round the centre, each open towards the rim: rings round four centres on the diagonals.
    const q = fract(a.mul(4).add(0.5)).sub(0.5).mul(Math.PI / 2);
    const lx = rr.mul(cos(q)).sub(0.105);
    const lz = rr.mul(sin(q));
    const ringD = lx.mul(lx).add(lz.mul(lz)).sqrt();
    const open = smoothstep(0.55, 0.85, lx.div(ringD.max(0.001)));
    const shoe = smoothstep(0.016, 0.006, abs(ringD.sub(0.042))).mul(float(1).sub(open)).mul(isBell.add(isUnder).min(1));
    const canals = smoothstep(0.92, 0.99, abs(sin(ang.mul(16)))).mul(smoothstep(0.1, 0.3, rr)).mul(0.5);
    body = mix(glass, color(0xb98ac8), shoe.mul(0.85));
    const threads = smoothstep(0.75, 0.95, abs(sin(a.mul(Math.PI * s.threads)))).mul(float(1).sub(t.mul(0.6)));
    alpha = isBell.mul(float(0.06).add(edge.mul(0.5)).add(shoe.mul(0.6)).add(canals.mul(0.15)))
      .add(isUnder.mul(float(0.06).add(edge.mul(0.3)).add(shoe.mul(0.4))))
      .add(isTent.mul(threads.mul(0.3)))
      .add(isArm.mul(float(0.18).add(edge.mul(0.3)).mul(float(1).sub(t.mul(0.5)))));
    body = mix(body, color(0xe6eef5), isTent.add(isArm).min(1).mul(0.7));
  } else {
    // Amber-gold dome with sixteen darker rust stripes running out to the rim; maroon tentacles; cream frilled arms.
    const ang = a.mul(Math.PI * 2);
    const stripes = smoothstep(0.6, 0.95, abs(sin(ang.mul(8)))).mul(smoothstep(0.08, 0.3, p.xz.length()));
    const dome = mix(color(0xd99a52), color(0x8a3a1c), stripes.mul(0.75)).mul(grain.mul(0.12).add(0.95));
    // Thin threads, each its own length (some trail to the full reach, some stop short) and weight.
    const which = a.mul(s.threads).floor();
    const hash = fract(sin(which.mul(12.9898).add(seed.mul(78.233))).mul(43758.5453));
    const reach = hash.mul(0.55).add(0.45);
    const threads = smoothstep(0.88, 0.97, abs(sin(a.mul(Math.PI * s.threads)))).mul(float(1).sub(smoothstep(reach.sub(0.1), reach, t))).mul(hash.mul(0.5).add(0.5)).mul(float(1).sub(t.mul(0.4)));
    body = mix(dome, color(0x7a2418), isTent);
    body = mix(body, color(0xf0dcc0), isArm);
    body = mix(body, color(0xe0b880), isUnder.mul(0.5));
    const armFrill = smoothstep(0.2, 0.9, abs(sin(t.mul(70)))).mul(0.25).add(0.45);
    alpha = isBell.mul(float(0.3).add(edge.mul(0.5)).add(stripes.mul(0.15)))
      .add(isUnder.mul(float(0.12).add(edge.mul(0.3))))
      .add(isTent.mul(threads.mul(0.8)))
      .add(isArm.mul(armFrill.mul(float(1).sub(t.mul(0.6)))));
  }
  m.colorNode = throughWater(body);
  m.opacityNode = alpha.clamp(0, 0.95);
  // A soft glow at the silhouette, stronger down in the dim deep water, so they read against the blue.
  const deep = smoothstep(3, 18, depthBelow());
  m.emissiveNode = throughWater(body).mul(edge.mul(0.5).add(0.12)).add(vec3(0.35, 0.6, 0.85).mul(edge).mul(deep).mul(moon ? 0.35 : 0.2));
  return m;
}
