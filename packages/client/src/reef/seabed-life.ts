import * as THREE from 'three/webgpu';
import { attribute, cos, float, instancedDynamicBufferAttribute, mix, mx_noise_float, normalWorld, positionLocal, positionWorld, sin, smoothstep, texture, time, vec3, vertexColor } from 'three/tsl';
import { createRng, CRITTERS, CritterKind, critterPose, seabedCritters, WATER_LEVEL, waterClarity, type Critter, type CritterPose, type Land } from '@game/shared';
import type { AssetLibrary } from '../assets';
import { SEE_THROUGH } from '../underwater';
import { firstMesh } from './reef-view';
import { causticLight, throughWater } from './water-light';

/**
 * The seabed's small and slow life: blue crabs scuttling sideways over the wreck's decks and the sand round it, spiny
 * lobsters in its holds and at the foot of its hull, hermit crabs, sea stars, long-spined urchins, sea cucumbers, and
 * loggerhead turtles flapping through the water over the wreck and the reefs. Where each stands is shared
 * (`seabedCritters`) and its pose is a pure function of the clock, so nothing is sent and every client agrees.
 *
 * The scanned animals (assets/models/seabed) are static meshes: crabs' legs wiggle, antennae sway and flippers beat in
 * the vertex shader, weighted by a per-vertex `limb` factor worked out when the model loads. Each kind is one
 * instanced mesh; only animals in range are drawn, and nothing loads until the camera first comes near one.
 */

/** How the critters are drawn on a tier: how many are kept (1 = all), how far out, and whether they show through the surface from above. */
export interface CritterQuality {
  keep: number;
  range: number;
  fromAbove: boolean;
}

export function critterQuality(tier: 'low' | 'medium' | 'high', refraction: boolean): CritterQuality {
  if (tier === 'low') return { keep: 0.6, range: 26, fromAbove: false };
  if (tier === 'medium') return { keep: 1, range: 38, fromAbove: refraction };
  return { keep: 1, range: 52, fromAbove: refraction };
}

/** The scanned kinds' models and how big a metre of each is: the models are 1 unit along their longest axis, nose to -Z. */
const MODELS: Partial<Record<CritterKind, { id: string; size: number }>> = {
  [CritterKind.BlueCrab]: { id: 'seabed/blue-crab', size: 0.3 },
  [CritterKind.SpinyLobster]: { id: 'seabed/spiny-lobster', size: 0.75 },
  [CritterKind.HermitCrab]: { id: 'seabed/hermit-crab', size: 0.14 },
  [CritterKind.CushionStar]: { id: 'seabed/cushion-star', size: 0.2 },
  [CritterKind.Loggerhead]: { id: 'seabed/loggerhead', size: 1.25 },
};
/** The code-built kinds' sizes (their geometry is 1 unit long too). */
const BUILT_SIZE: Partial<Record<CritterKind, number>> = { [CritterKind.SeaUrchin]: 0.4, [CritterKind.SeaCucumber]: 0.3 };

/** Metres to the camera past which a kind of animal is skipped, by how big it is (a hermit crab is a speck past 12 m). */
const SEEN_FROM: Record<CritterKind, number> = {
  [CritterKind.BlueCrab]: 28,
  [CritterKind.SpinyLobster]: 34,
  [CritterKind.HermitCrab]: 14,
  [CritterKind.CushionStar]: 20,
  [CritterKind.SeaUrchin]: 24,
  [CritterKind.SeaCucumber]: 20,
  [CritterKind.Loggerhead]: 90,
};

const smoothstepJs = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * How far each vertex sits out on a limb, 0 on the body to 1 at the tip, from its place in the model (1 unit long,
 * nose to -Z): legs and claws of the crabs, antennae and legs of the lobster, flippers of the turtle.
 */
function limbWeights(kind: CritterKind, geometry: THREE.BufferGeometry, base: THREE.Matrix4): Float32Array {
  const pos = geometry.getAttribute('position');
  const out = new Float32Array(pos.count);
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(base);
    switch (kind) {
      case CritterKind.BlueCrab:
      case CritterKind.HermitCrab:
        out[i] = smoothstep01(0.2, 0.5, Math.hypot(v.x, v.z));
        break;
      case CritterKind.SpinyLobster:
        // Legs to the sides (the antennae have their own weight, `aux`).
        out[i] = smoothstep01(0.18, 0.5, Math.abs(v.x)) * (1 - smoothstep01(0.4, 0.5, -v.z));
        break;
      case CritterKind.Loggerhead:
        // Flippers: out past the shell's edge to the sides.
        out[i] = smoothstep01(0.14, 0.5, Math.abs(v.x)) ** 1.4;
        break;
      default:
        out[i] = 0;
    }
  }
  return out;
}
const smoothstep01 = smoothstepJs;

/** A second per-vertex weight: the lobster's antennae (out in front), the turtle's rear flippers (back, to the sides). */
function auxWeights(kind: CritterKind, geometry: THREE.BufferGeometry, base: THREE.Matrix4): Float32Array {
  const pos = geometry.getAttribute('position');
  const out = new Float32Array(pos.count);
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(base);
    if (kind === CritterKind.SpinyLobster) out[i] = smoothstep01(0.3, 0.5, -v.z);
    else if (kind === CritterKind.Loggerhead) out[i] = smoothstep01(0.05, 0.3, v.z);
  }
  return out;
}

/** A long-spined urchin (Diadema): a dark body bristling with thin spines, 1 unit across, resting on its spines. */
export function urchinGeometry(): THREE.BufferGeometry {
  const rng = createRng(0x0c1d);
  const pos: number[] = [];
  const col: number[] = [];
  const limb: number[] = [];
  const nor: number[] = [];
  const centre = new THREE.Vector3(0, 0.26, 0);
  const push = (p: THREE.Vector3, n: THREE.Vector3, c: readonly [number, number, number], l: number): void => {
    pos.push(p.x, p.y, p.z);
    nor.push(n.x, n.y, n.z);
    col.push(c[0], c[1], c[2]);
    limb.push(l);
  };
  /** A triangle wound so its face looks away from `inside`. */
  const face = (p: THREE.Vector3, q: THREE.Vector3, s: THREE.Vector3, inside: THREE.Vector3, cp: readonly [number, number, number], cq: readonly [number, number, number], cs: readonly [number, number, number], lp: number, lq: number, ls: number): void => {
    let n = new THREE.Vector3().subVectors(q, p).cross(new THREE.Vector3().subVectors(s, p));
    // The sphere's poles pinch some of its triangles to nothing.
    if (n.lengthSq() < 1e-12) return;
    n = n.normalize();
    const mid = p.clone().add(q).add(s).divideScalar(3);
    if (n.dot(mid.sub(inside)) < 0) {
      n = n.negate();
      push(p, n, cp, lp);
      push(s, n, cs, ls);
      push(q, n, cq, lq);
    } else {
      push(p, n, cp, lp);
      push(q, n, cq, lq);
      push(s, n, cs, ls);
    }
  };
  const BODY: readonly [number, number, number] = [0.05, 0.03, 0.06];
  // The test: a squashed sphere.
  const rows = 6;
  const cols = 10;
  const at = (r: number, k: number): THREE.Vector3 => {
    const a = (r / rows) * Math.PI;
    const b = (k / cols) * Math.PI * 2;
    return new THREE.Vector3(Math.sin(a) * Math.cos(b) * 0.17, Math.cos(a) * 0.12, Math.sin(a) * Math.sin(b) * 0.17).add(centre);
  };
  for (let r = 0; r < rows; r++) {
    for (let k = 0; k < cols; k++) {
      const a = at(r, k);
      const b = at(r, k + 1);
      const c = at(r + 1, k + 1);
      const d = at(r + 1, k);
      for (const [p, q, s] of [[a, b, c], [a, c, d]] as const) face(p, q, s, centre, BODY, BODY, BODY, 0, 0, 0);
    }
  }
  // Spines on a spiral over the sphere: long, thin, three-sided, swaying at the tips; those underneath are cut short at the ground.
  const spines = 70;
  for (let i = 0; i < spines; i++) {
    const y = 1 - (i + 0.5) / spines * 2;
    const rr = Math.sqrt(1 - y * y);
    const a = i * 2.39996;
    const dir = new THREE.Vector3(Math.cos(a) * rr, y, Math.sin(a) * rr);
    const root = dir.clone().multiplyScalar(0.16).multiply(new THREE.Vector3(1, 0.75, 1)).add(centre);
    let length = 0.2 + rng.next() * 0.1;
    // Down-pointing spines stop at the ground (y = 0).
    if (dir.y < -0.05) length = Math.min(length, Math.max(0.03, root.y / -dir.y));
    const tip = root.clone().addScaledVector(dir, length);
    const side = new THREE.Vector3().crossVectors(dir, Math.abs(dir.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0)).normalize().multiplyScalar(0.007);
    const side2 = new THREE.Vector3().crossVectors(dir, side).normalize().multiplyScalar(0.007);
    const base = [root.clone().add(side), root.clone().addScaledVector(side, -0.5).add(side2), root.clone().addScaledVector(side, -0.5).addScaledVector(side2, -1)];
    const banded = rng.next() < 0.3;
    const tipColour: readonly [number, number, number] = banded ? [0.55, 0.5, 0.45] : [0.14, 0.1, 0.18];
    for (let f = 0; f < 3; f++) {
      const p = base[f]!;
      const q = base[(f + 1) % 3]!;
      face(p, q, tip, root.clone().addScaledVector(dir, length * 0.4), BODY, BODY, tipColour, 0, 0, 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('limb', new THREE.Float32BufferAttribute(limb, 1));
  return g;
}

/** A sea cucumber: a lumpy sausage of leathery brown-black with warts, 1 unit long (nose to -Z), resting on the bottom. */
export function cucumberGeometry(): THREE.BufferGeometry {
  const rng = createRng(0x5ea0);
  const rings = 14;
  const sides = 9;
  const radius = 0.15;
  const wart: number[] = [];
  const P: THREE.Vector3[] = [];
  for (let r = 0; r <= rings; r++) {
    const t = r / rings;
    const z = -0.5 + t;
    // Tapering at both ends, a gentle bend in plan and a hump in the middle.
    const body = Math.sin(Math.min(1, Math.max(0, t)) * Math.PI) ** 0.55;
    const bend = Math.sin(t * 3) * 0.05;
    for (let s = 0; s < sides; s++) {
      const a = (s / sides) * Math.PI * 2;
      const w = 0.82 + rng.next() * 0.38;
      const rad = radius * body * w;
      wart.push(w);
      // Flattened on the bottom so it rests on the sand.
      const y = Math.max(-rad * 0.55, Math.cos(a) * rad * 0.9);
      P.push(new THREE.Vector3(Math.sin(a) * rad * 1.1 + bend, y + radius * 0.55, z));
    }
  }
  // Smooth-shaded: one vertex per ring point, normals from the faces round it.
  const col: number[] = [];
  const index: number[] = [];
  P.forEach((v, i) => {
    // Warts are paler; the underside lighter and sandier.
    const under = Math.min(1, Math.max(0, 0.5 - (v.y - radius * 0.55) / (radius * 2)));
    const k = 0.55 + (wart[i]! - 0.8) * 1.1;
    col.push((0.17 + under * 0.22) * k, (0.14 + under * 0.17) * k, (0.1 + under * 0.1) * k);
  });
  for (let r = 0; r < rings; r++) {
    for (let s = 0; s < sides; s++) {
      const a = r * sides + s;
      const b = r * sides + ((s + 1) % sides);
      // Wound to look out from the body's axis (the ring's order runs the other way round the body).
      index.push(a, a + sides, b, b, a + sides, b + sides);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P.flatMap((v) => [v.x, v.y, v.z]), 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('limb', new THREE.Float32BufferAttribute(new Float32Array(P.length), 1));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

interface Batch {
  kind: CritterKind;
  critters: Critter[];
  mesh?: THREE.InstancedMesh;
  /** Per instance: how busy its limbs are, and its gait phase. */
  move?: THREE.InstancedBufferAttribute;
  base: THREE.Matrix4;
  size: number;
}

const matrix = new THREE.Matrix4();
const placed = new THREE.Matrix4();
const pos = new THREE.Vector3();
const quat = new THREE.Quaternion();
const euler = new THREE.Euler(0, 0, 0, 'YXZ');
const scl = new THREE.Vector3();
const pose: CritterPose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, scale: 1, moving: 0, phase: 0 };

export class SeabedLife {
  readonly group = new THREE.Group();
  private batches: Batch[] = [];
  private materials: THREE.Material[] = [];
  private geometries: THREE.BufferGeometry[] = [];
  private requested = false;
  private disposed = false;
  private all: Critter[];
  /** Animals drawn last update (for tests and the debug hook). */
  drawn = 0;
  private clock = 0;
  /** Holds every animal at this clock (a slow screenshot harness aims at a pose that then stays put); null runs on. */
  frozen: number | null = null;

  constructor(
    private readonly assets: AssetLibrary | null,
    lands: readonly Land[],
    private readonly quality: CritterQuality,
  ) {
    this.group.name = 'seabed-life';
    this.group.visible = false;
    const step = Math.max(1, Math.round(1 / quality.keep));
    // Thin each kind evenly on low tiers (turtles are few and always kept).
    const seen = new Map<CritterKind, number>();
    this.all = seabedCritters(lands).filter((c) => {
      const n = seen.get(c.kind) ?? 0;
      seen.set(c.kind, n + 1);
      return c.kind === CritterKind.Loggerhead || n % step === 0 || step === 1;
    });
    for (const kind of Object.values(CritterKind)) {
      const critters = this.all.filter((c) => c.kind === kind);
      if (critters.length) this.batches.push({ kind, critters, base: new THREE.Matrix4(), size: MODELS[kind]?.size ?? BUILT_SIZE[kind] ?? 1 });
    }
  }

  /** Where the `n`th critter of a kind is at the last update's clock (for tests, and aiming a screenshot at one). */
  poseOf(kind: CritterKind, n = 0): (CritterPose & { site: string }) | null {
    const c = this.all.filter((a) => a.kind === kind)[n];
    return c ? { ...critterPose(c, this.clock, { ...pose }), site: c.site } : null;
  }

  /** The critters, for tests and the debug hook. */
  get critters(): readonly Critter[] {
    return this.all;
  }

  /** Each frame: seconds of animation time and the camera. */
  update(clock: number, camera: THREE.Camera): void {
    const seconds = this.frozen ?? clock;
    this.clock = seconds;
    const c = camera.position;
    const under = c.y < WATER_LEVEL;
    const range = this.quality.range;
    const near = this.all.some((a) => Math.hypot(a.x - c.x, a.z - c.z) < range + (a.kind === CritterKind.Loggerhead ? a.reach : 0));
    const visible = near && (under || (this.quality.fromAbove && c.y < WATER_LEVEL + 30 && waterClarity(c.x, c.z) > SEE_THROUGH));
    this.group.visible = visible;
    this.drawn = 0;
    if (!visible) return;
    if (!this.requested) this.load();
    for (const b of this.batches) {
      const mesh = b.mesh;
      if (!mesh) continue;
      const seenFrom = Math.min(range * (b.kind === CritterKind.Loggerhead ? 2.5 : 1), SEEN_FROM[b.kind] * (range / 38));
      const reach2 = seenFrom * seenFrom;
      const move = b.move!;
      let n = 0;
      for (const a of b.critters) {
        critterPose(a, seconds, pose);
        // A turtle's loop is wide: cull by where it is now.
        if ((pose.x - c.x) ** 2 + (pose.z - c.z) ** 2 > reach2) continue;
        quat.setFromEuler(euler.set(pose.pitch, pose.yaw, pose.roll));
        scl.setScalar(b.size * pose.scale);
        matrix.compose(pos.set(pose.x, pose.y, pose.z), quat, scl);
        mesh.setMatrixAt(n, placed.multiplyMatrices(matrix, b.base));
        move.setXY(n, pose.moving, pose.phase);
        n++;
      }
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = true;
      move.needsUpdate = true;
      this.drawn += n;
    }
  }

  private load(): void {
    this.requested = true;
    for (const b of this.batches) {
      if (b.kind === CritterKind.SeaUrchin || b.kind === CritterKind.SeaCucumber) {
        const g = b.kind === CritterKind.SeaUrchin ? urchinGeometry() : cucumberGeometry();
        this.geometries.push(g);
        this.attach(b, g, null);
        continue;
      }
      const model = MODELS[b.kind];
      if (!model || !this.assets || !this.assets.has(model.id)) continue;
      void this.assets
        .gltf(model.id, 0)
        .then((gltf) => {
          if (this.disposed) return;
          const src = firstMesh(gltf.scene);
          b.base.copy(src.matrixWorld);
          const geometry = src.geometry.clone();
          geometry.setAttribute('limb', new THREE.BufferAttribute(limbWeights(b.kind, geometry, b.base), 1));
          geometry.setAttribute('aux', new THREE.BufferAttribute(auxWeights(b.kind, geometry, b.base), 1));
          this.geometries.push(geometry);
          this.attach(b, geometry, src.material as THREE.MeshStandardMaterial);
        })
        .catch((e: unknown) => console.warn(`seabed model ${model.id} failed to load`, e));
    }
  }

  private attach(b: Batch, geometry: THREE.BufferGeometry, source: THREE.MeshStandardMaterial | null): void {
    b.move = new THREE.InstancedBufferAttribute(new Float32Array(b.critters.length * 2), 2).setUsage(THREE.DynamicDrawUsage);
    const material = critterMaterial(b.kind, source, geometry.hasAttribute('color'), b.move);
    this.materials.push(material);
    const mesh = new THREE.InstancedMesh(geometry, material, b.critters.length);
    mesh.name = `seabed-${CRITTERS[b.kind]!.name.toLowerCase().replace(/[^a-z]+/g, '-')}`;
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    b.mesh = mesh;
    this.group.add(mesh);
  }

  dispose(): void {
    this.disposed = true;
    for (const b of this.batches) b.mesh?.dispose();
    for (const m of this.materials) m.dispose();
    for (const g of this.geometries) g.dispose();
    this.group.clear();
    this.batches = [];
  }
}

/**
 * One kind's skin and motion. Colours come from the model's own texture or vertex colours, pushed toward the living
 * animal (the lobster scan is a dried specimen, the crab scan a pale grey), lit through the water with the caustics
 * playing over their upper faces. Motion offsets are in world axes (the instance matrix has already put the vertex in
 * world space): legs wiggle up and down with the gait, antennae sway sideways, flippers beat.
 */
export function critterMaterial(kind: CritterKind, source: THREE.MeshStandardMaterial | null, vertexColoured: boolean, moveAttr: THREE.InstancedBufferAttribute): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: kind === CritterKind.Loggerhead ? 0.55 : 0.7, metalness: 0 });
  const move = instancedDynamicBufferAttribute(moveAttr, 'vec2' as const);
  const moving = move.x;
  const phase = move.y;
  const limb = attribute('limb', 'float');
  const p = positionWorld;
  const grain = (s: number) => mx_noise_float(p.mul(s));
  const grey = (c: THREE.Node<'vec3'>) => c.dot(vec3(0.3, 0.55, 0.15));

  let base: THREE.Node<'vec3'>;
  const tex = source?.map ? texture(source.map).rgb : null;
  switch (kind) {
    case CritterKind.BlueCrab: {
      // Olive-blue shell, blue legs and claws, pale belly: the scan's grey-blue pushed darker and greener on top.
      const v = vertexColor().rgb;
      const top = smoothstep(0.1, 0.7, normalWorld.y);
      base = mix(v.mul(vec3(1.2, 1.2, 1.2)), v.mul(vec3(0.7, 0.98, 0.8)), top).mul(grain(60).mul(0.25).add(0.95));
      break;
    }
    case CritterKind.SpinyLobster: {
      // A live spiny lobster: reddish brown, the scan's pale yellow specimen colour pulled down and warmed, banded.
      const t = tex ?? vec3(0.5, 0.42, 0.3);
      const band = sin(p.x.mul(40).add(p.z.mul(40))).mul(0.5).add(0.5);
      base = t.mul(vec3(1.4, 0.95, 0.65)).mul(grain(70).mul(0.3).add(0.9)).mul(band.mul(0.12).add(0.9));
      break;
    }
    case CritterKind.HermitCrab:
      base = vertexColoured ? mix(vec3(grey(vertexColor().rgb)), vertexColor().rgb, 1.7).mul(vec3(1.5, 1.35, 1.2)) : vec3(0.5, 0.4, 0.3);
      break;
    case CritterKind.CushionStar: {
      // Cushion stars run from brick red to orange with paler, knobbly tips; the scan is one flat orange.
      const mottle = grain(26).mul(0.5).add(0.5);
      base = mix(vec3(0.62, 0.17, 0.09), vec3(0.8, 0.42, 0.2), mottle).mul(grain(90).mul(0.2).add(0.9));
      break;
    }
    case CritterKind.Loggerhead: {
      const t = tex ?? vec3(0.45, 0.25, 0.12);
      const g = grey(t);
      base = mix(vec3(g, g, g), t, 1.25).mul(1.2);
      break;
    }
    default:
      base = vertexColoured ? vertexColor().rgb : vec3(0.3, 0.3, 0.3);
  }
  m.colorNode = throughWater(base);
  m.emissiveNode = causticLight(0.7).mul(base).mul(normalWorld.y.max(0));

  // Motion, in world axes.
  const lp = positionLocal;
  switch (kind) {
    case CritterKind.BlueCrab:
    case CritterKind.HermitCrab: {
      // Legs stepping while it walks (lifting and swinging, each at its own offset), the body bobbing with the gait,
      // and the claws and legs twitching slowly when it stops.
      const step = sin(phase.add(lp.x.mul(53)).add(lp.z.mul(47)));
      const step2 = cos(phase.add(lp.x.mul(41)).add(lp.z.mul(59)));
      const idle = sin(time.mul(1.7).add(phase.mul(3.1)).add(lp.x.mul(37)));
      const idle2 = sin(time.mul(1.3).add(phase.mul(2.3)).add(lp.z.mul(31)));
      const amp = moving.mul(0.03);
      const lift = limb.mul(step.mul(amp).add(idle.mul(0.004))).max(limb.mul(-0.002));
      const swing = limb.mul(step2.mul(amp).mul(0.8).add(idle2.mul(0.01)));
      const bob = moving.mul(0.004).mul(sin(phase.mul(2)).abs());
      m.positionNode = positionLocal.add(vec3(swing, lift.add(bob), swing.mul(0.6)));
      break;
    }
    case CritterKind.SpinyLobster: {
      // Antennae sweeping (wider and quicker once it walks), legs stepping.
      const aux = attribute('aux', 'float');
      const rate = moving.mul(1.4).add(1);
      const a1 = sin(time.mul(rate).add(phase).add(lp.x.mul(9)));
      const a2 = sin(time.mul(rate.mul(0.8)).add(phase.mul(1.7)).add(lp.z.mul(11)));
      const step = sin(phase.add(lp.x.mul(47)).add(lp.z.mul(43)));
      const step2 = cos(phase.add(lp.x.mul(39)).add(lp.z.mul(53)));
      const leg = limb.mul(moving.mul(0.03).add(0.003));
      const sweep = aux.mul(aux).mul(moving.mul(0.05).add(0.05));
      m.positionNode = positionLocal.add(vec3(a1.mul(sweep).add(step2.mul(leg).mul(0.7)), a2.mul(sweep).mul(0.5).add(step.mul(leg)).max(0), a2.mul(sweep).mul(0.6)));
      break;
    }
    case CritterKind.Loggerhead: {
      // Front flippers sweep like wings (a down-stroke that lags toward the tip, a slower recovery), the rear pair
      // paddles out of step; gliding holds them out and slightly raised. `moving` is 0.12 in a glide, 1 mid-stroke.
      const aux = attribute('aux', 'float');
      const front = limb.mul(float(1).sub(aux));
      const lag = phase.sub(limb.mul(0.9));
      const stroke = sin(lag).add(sin(lag.mul(2).sub(0.6)).mul(0.3));
      const power = moving.sub(0.12).div(0.88);
      const rest = limb.mul(0.05);
      const rear = limb.mul(aux).mul(sin(phase.add(2.2)).mul(0.07).mul(power));
      m.positionNode = positionLocal.add(vec3(float(0), front.mul(stroke.mul(0.32).mul(power).add(0.03)).add(rear).add(rest), float(0)));
      break;
    }
    case CritterKind.SeaUrchin: {
      // Spine tips swaying slowly, each at its own pace.
      const sway = sin(time.mul(1.1).add(phase).add(lp.x.mul(31)));
      const sway2 = sin(time.mul(0.9).add(phase.mul(1.3)).add(lp.z.mul(29)));
      m.positionNode = positionLocal.add(vec3(sway.mul(limb).mul(0.012), float(0), sway2.mul(limb).mul(0.012)));
      break;
    }
    default:
      break;
  }
  m.side = kind === CritterKind.Loggerhead || kind === CritterKind.SpinyLobster || kind === CritterKind.SeaUrchin ? THREE.DoubleSide : THREE.FrontSide;
  return m;
}
