import * as THREE from 'three/webgpu';
import { abs, attribute, cameraPosition, float, instanceIndex, mix, mx_noise_float, normalView, positionLocal, positionViewDirection, positionWorld, sin, smoothstep, time, vec3 } from 'three/tsl';
import type { AssetLibrary } from './assets';
import { releaseClone } from './release';
import {
  sunbreakFlood, sunbreakGuideline, sunbreakLayout, sunbreakPlan, sunbreakPropsIn, type SunbreakProp, type SunbreakPropKind, SUNBREAK_BOUNDS, WATER_LEVEL,
} from '@game/shared';

/**
 * The Sunbreak Caves' detail drawn round the camera (shared world/sunbreak-props.ts places it all): stalactites, soda
 * straws, stalagmites and columns, flowstone, fallen blocks, rubble, calcite crystals, hanging roots and driftwood in
 * the dry labyrinth; drowned formations and the diving guideline in the flooded level; shafts of daylight with dust
 * in them under the skylights; water dripping off the stalactites into the pools; and bats.
 *
 * There are thousands of props, so each kind is one instanced draw holding only the ones within its range of the
 * camera, refilled as the camera moves (NEAR_STEP). Nothing here is a light: the formations are lit by what lights the
 * rock (the sky through the openings, the head torch and dive lights), and the shafts are additive meshes.
 */

export interface SunbreakDetailMaterials {
  rock: THREE.Material;
  formation: THREE.Material;
  crystal: THREE.Material;
  root: THREE.Material;
}

interface KindDef {
  model: string;
  material: keyof SunbreakDetailMaterials | 'own';
  /** Drawn within this (m) of the camera (Low: LOW_RANGE of it). */
  range: number;
  /** Hangs from its origin (the model's top goes to the origin), turned upside down (roots). */
  hang?: 'top' | 'flip';
  /** Most drawn at once. */
  cap: number;
  /** A lighter model drawn past `beyond` m (and everywhere on Low). */
  far?: { model: string; beyond: number };
}

const KINDS: Record<SunbreakPropKind, KindDef> = {
  stalactite: { model: 'cays/stalactite', material: 'formation', range: 30, hang: 'top', cap: 700, far: { model: 'cays/stalactite-lite', beyond: 8 } },
  straw: { model: 'cays/straw', material: 'crystal', range: 12, hang: 'top', cap: 900 },
  stalagmite: { model: 'cays/stalagmite', material: 'formation', range: 30, cap: 300, far: { model: 'cays/stalagmite-lite', beyond: 8 } },
  flowstone: { model: 'cays/calcite-flowstone', material: 'formation', range: 28, cap: 120 },
  block: { model: 'cays/limestone-boulder', material: 'rock', range: 30, cap: 160, far: { model: 'cays/rubble', beyond: 9 } },
  rubble: { model: 'cays/rubble', material: 'rock', range: 13, cap: 900 },
  crystal: { model: 'cays/calcite-druse', material: 'crystal', range: 20, cap: 80, far: { model: 'cays/calcite-druse-lite', beyond: 6 } },
  roots: { model: 'cays/roots', material: 'root', range: 30, hang: 'flip', cap: 160 },
  driftwood: { model: 'cays/driftwood', material: 'own', range: 34, cap: 40 },
};
const LOW_RANGE = 0.65;
/** How far (m) the camera moves before the props in range are gathered again. */
const NEAR_STEP = 2.5;
const Y_AXIS = new THREE.Vector3(0, 1, 0);

/** One model of a kind: the full one near, or the light one past `from` m. */
interface Level {
  model: string;
  from: number;
  to: number;
  mesh: THREE.InstancedMesh | null;
}

interface Draw {
  def: KindDef;
  kind: SunbreakPropKind;
  levels: Level[];
}

export class SunbreakDetail {
  readonly group = new THREE.Group();
  private readonly draws: Draw[];
  private loading = false;
  private disposed = false;
  private readonly owned: { dispose(): void }[] = [];
  private last = { x: Infinity, y: Infinity, z: Infinity, dry: false, drowned: false };
  private readonly shafts: SkylightShafts;
  private readonly drips: Drips;
  private readonly bats: Bats;
  private readonly line: Guideline;

  constructor(
    private readonly assets: AssetLibrary | null,
    private readonly materials: SunbreakDetailMaterials,
    private readonly ground: (x: number, z: number) => number,
    private readonly low: boolean,
    daylight: THREE.UniformNode<'float', number>,
  ) {
    this.group.name = 'sunbreak detail';
    this.draws = (Object.keys(KINDS) as SunbreakPropKind[]).map((kind) => {
      const def = KINDS[kind];
      const range = def.range * (low ? LOW_RANGE : 1);
      // Low draws the light model all the way.
      const split = def.far ? (low ? 0 : def.far.beyond) : range;
      const levels: Level[] = [];
      if (split > 0) levels.push({ model: def.model, from: 0, to: split, mesh: null });
      if (def.far) levels.push({ model: def.far.model, from: split, to: range, mesh: null });
      return { def, kind, levels };
    });
    this.shafts = new SkylightShafts(daylight, low);
    this.drips = new Drips(low);
    this.bats = new Bats(assets, low);
    this.line = new Guideline();
    this.group.add(this.shafts.group, this.drips.group, this.bats.group, this.line.group);
  }

  /** Props drawn now, per kind (tests). */
  get counts(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const d of this.draws) out[d.kind] = d.levels.reduce((n, l) => n + (l.mesh?.visible ? l.mesh.count : 0), 0);
    out.bats = this.bats.drawn;
    out.drips = this.drips.drawn;
    out.shafts = this.shafts.drawn;
    out.line = this.line.drawn ? 1 : 0;
    return out;
  }

  /** Triangles drawn now. */
  get triangles(): number {
    let n = 0;
    for (const d of this.draws) for (const l of d.levels) if (l.mesh?.visible) n += (l.mesh.geometry.index!.count / 3) * l.mesh.count;
    return n + this.bats.triangles + this.line.triangles;
  }

  /**
   * Shows what's round the camera: `dry` when it could see into the dry labyrinth, `drowned` when it's down in the
   * flooded level (or by a sump looking down it).
   */
  update(x: number, y: number, z: number, dry: boolean, drowned: boolean, dt: number): void {
    if (this.disposed) return;
    if ((dry || drowned) && !this.loading) this.load();
    const l = this.last;
    if (Math.hypot(x - l.x, y - l.y, z - l.z) > NEAR_STEP || dry !== l.dry || drowned !== l.drowned) {
      this.last = { x, y, z, dry, drowned };
      for (const d of this.draws) for (const l of d.levels) this.fill(d, l, x, z, dry, drowned);
    }
    this.shafts.update(x, z, dry && y > WATER_LEVEL - 1);
    this.drips.update(x, y, z, dry && y > WATER_LEVEL - 1, dt, this.ground);
    this.bats.update(x, y, z, dry && y > WATER_LEVEL - 1, dt);
    this.line.update(x, z, drowned);
  }

  private fill(d: Draw, level: Level, x: number, z: number, dry: boolean, drowned: boolean): void {
    const mesh = level.mesh;
    if (!mesh) return;
    let n = 0;
    if (dry || drowned) {
      const range = level.to;
      const list = sunbreakPropsIn(this.ground, x - range, z - range, x + range, z + range);
      const near: { p: SunbreakProp; d: number }[] = [];
      for (const p of list) {
        if (p.kind !== d.kind || (p.drowned ? !drowned : !dry)) continue;
        const dd = Math.hypot(p.x - x, p.z - z);
        if (dd >= level.from && dd < range) near.push({ p, d: dd });
      }
      // Over the cap: the nearest.
      if (near.length > d.def.cap) near.sort((a, b) => a.d - b.d);
      const q = new THREE.Quaternion();
      const flip = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI);
      const m = new THREE.Matrix4();
      const pos = new THREE.Vector3();
      const scale = new THREE.Vector3();
      for (const { p } of near) {
        if (n >= d.def.cap) break;
        q.setFromAxisAngle(Y_AXIS, p.yaw);
        if (d.def.hang === 'flip') q.multiply(flip);
        scale.set(p.scale, p.scale * p.stretch, p.scale);
        m.compose(pos.set(p.x, p.y, p.z), q, scale);
        mesh.setMatrixAt(n, m);
        n++;
      }
    }
    mesh.count = n;
    mesh.visible = n > 0;
    if (n > 0) {
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
    }
  }

  /** Fetches every kind's model (once, the first time the caves are looked into). */
  private load(): void {
    this.loading = true;
    const assets = this.assets;
    if (!assets) return;
    for (const d of this.draws) for (const level of d.levels) {
      if (!assets.has(level.model)) continue;
      void assets.gltf(level.model, 0).then((gltf) => {
        if (this.disposed) return;
        gltf.scene.updateMatrixWorld(true);
        const parts: THREE.Mesh[] = [];
        gltf.scene.traverse((o) => { if ((o as THREE.Mesh).isMesh) parts.push(o as THREE.Mesh); });
        if (!parts.length) return;
        const own = d.def.material === 'own';
        const src = parts[0]!;
        const g = new THREE.BufferGeometry();
        const from = src.geometry.clone().applyMatrix4(src.matrixWorld);
        g.setAttribute('position', from.getAttribute('position'));
        if (own && from.getAttribute('uv')) g.setAttribute('uv', from.getAttribute('uv'));
        if (own && from.getAttribute('normal')) g.setAttribute('normal', from.getAttribute('normal'));
        g.setIndex(from.getIndex());
        from.dispose();
        if (!g.getAttribute('normal')) g.computeVertexNormals();
        g.computeBoundingBox();
        // Hung by its top: the origin at the top (a stalactite's base, in the roof); roots stand on theirs and are turned over.
        if (d.def.hang === 'top') g.translate(0, -g.boundingBox!.max.y, 0);
        else g.translate(0, -g.boundingBox!.min.y, 0);
        const material = own ? (src.material as THREE.Material) : this.materials[d.def.material as keyof SunbreakDetailMaterials];
        const mesh = new THREE.InstancedMesh(g, material, d.def.cap);
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        mesh.count = 0;
        mesh.visible = false;
        mesh.name = `sunbreak ${d.kind}${level.from > 0 ? ' far' : ''}`;
        mesh.castShadow = false;
        mesh.receiveShadow = d.kind !== 'straw' && d.kind !== 'rubble';
        level.mesh = mesh;
        this.owned.push(g);
        this.group.add(mesh);
        // Fill it now where the camera is.
        const l = this.last;
        this.fill(d, level, l.x, l.z, l.dry, l.drowned);
      }, () => undefined);
    }
  }

  dispose(): void {
    this.disposed = true;
    for (const d of this.draws) for (const l of d.levels) if (l.mesh) {
      l.mesh.dispose();
      releaseClone(l.mesh);
    }
    for (const o of this.owned) o.dispose();
    this.shafts.dispose();
    this.drips.dispose();
    this.bats.dispose();
    this.line.dispose();
    this.group.removeFromParent();
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Shafts of daylight under the skylights

/** How near (m) a skylight's shaft draws. */
const SHAFT_RANGE = 60;

/**
 * Under each skylight a shaft of daylight comes down to the floor: an additive cone, faint, brightest in the middle of
 * its depth and soft at its edges seen side on, with slow drifting dust motes (the brightest specks catch the light
 * as they turn). It fades with the daylight. No light source: the floor under it is lit by the sky already.
 */
class SkylightShafts {
  readonly group = new THREE.Group();
  private readonly shafts: { mesh: THREE.Mesh; motes: THREE.Mesh; x: number; z: number }[] = [];
  private readonly owned: { dispose(): void }[] = [];

  constructor(daylight: THREE.UniformNode<'float', number>, low: boolean) {
    this.group.name = 'sunbreak daylight shafts';
    const ground = (x: number, z: number) => sunbreakPlan(x, z).floor;
    const material = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
    material.colorNode = vec3(1.0, 0.95, 0.82);
    const h = positionLocal.y;
    // Up the shaft (local y 0 at the floor, 1 at the opening): strongest just under the opening, fading toward the floor.
    const along = smoothstep(0, 0.35, h).mul(smoothstep(1.02, 0.8, h).mul(0.4).add(0.6));
    const edge = normalView.dot(positionViewDirection).abs();
    // Slow churning dust in the beam.
    const churn = mx_noise_float(vec3(positionWorld.x.mul(0.8), positionWorld.y.mul(0.5).sub(time.mul(0.12)), positionWorld.z.mul(0.8))).mul(0.35).add(0.75);
    material.opacityNode = edge.pow(2.2).mul(along).mul(churn).mul(daylight).mul(0.085);
    this.owned.push(material);
    // Dust motes: tiny quads spread through the shaft, each drifting on its own slow loop, glinting.
    const moteMaterial = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
    moteMaterial.colorNode = vec3(1, 0.96, 0.85);
    const phase = attribute<'float'>('phase', 'float');
    const glint = sin(time.mul(1.7).add(phase.mul(40))).mul(0.5).add(0.5);
    moteMaterial.opacityNode = glint.pow(3).mul(0.8).add(0.12).mul(daylight).mul(0.5);
    const drift = vec3(sin(time.mul(0.21).add(phase.mul(17))).mul(0.25), sin(time.mul(0.13).add(phase.mul(9))).mul(0.35), sin(time.mul(0.17).add(phase.mul(23))).mul(0.25));
    moteMaterial.positionNode = positionLocal.add(drift);
    this.owned.push(moteMaterial);
    for (const s of sunbreakLayout().skylights) {
      const floor = ground(s.x, s.z);
      const top = floor + 4.5;
      const height = top - floor;
      const g = new THREE.CylinderGeometry(s.r * 0.95, s.r * 1.25, 1, 20, 6, true).translate(0, 0.5, 0);
      const mesh = new THREE.Mesh(g, material);
      mesh.position.set(s.x, floor, s.z);
      mesh.scale.set(1, height, 1);
      // Leant a little with the afternoon sun.
      mesh.rotation.set(0.08, 0, -0.1);
      mesh.renderOrder = 2;
      mesh.name = 'sunbreak daylight shaft';
      mesh.visible = false;
      // Motes: a few hundred quads (a single draw), in the shaft's volume.
      const count = low ? 90 : 220;
      const pos: number[] = [];
      const phases: number[] = [];
      const idx: number[] = [];
      for (let i = 0; i < count; i++) {
        const a = (i * 2.399) % (Math.PI * 2);
        const rr = Math.sqrt(((i * 0.618) % 1)) * s.r * 1.05;
        const [cx, cy, cz] = [Math.cos(a) * rr, 0.3 + ((i * 0.377) % 1) * (height - 0.6), Math.sin(a) * rr];
        const size = 0.006 + ((i * 0.733) % 1) * 0.01;
        const b = pos.length / 3;
        pos.push(cx - size, cy - size, cz, cx + size, cy - size, cz, cx + size, cy + size, cz, cx - size, cy + size, cz);
        const ph = (i * 0.1234) % 1;
        phases.push(ph, ph, ph, ph);
        idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
      }
      const mg = new THREE.BufferGeometry();
      mg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      mg.setAttribute('phase', new THREE.Float32BufferAttribute(phases, 1));
      mg.setIndex(idx);
      const motes = new THREE.Mesh(mg, moteMaterial);
      motes.position.set(s.x, floor, s.z);
      motes.renderOrder = 2;
      motes.frustumCulled = false;
      motes.visible = false;
      motes.name = 'sunbreak dust motes';
      this.owned.push(g, mg);
      this.group.add(mesh, motes);
      this.shafts.push({ mesh, motes, x: s.x, z: s.z });
    }
  }

  get drawn(): number {
    return this.shafts.filter((s) => s.mesh.visible).length;
  }

  update(x: number, z: number, on: boolean): void {
    for (const s of this.shafts) {
      const d = Math.hypot(s.x - x, s.z - z);
      s.mesh.visible = on && d < SHAFT_RANGE;
      s.motes.visible = on && d < 22;
    }
  }

  dispose(): void {
    for (const o of this.owned) o.dispose();
    this.group.clear();
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Drips

const DROPS = 28;
/** How near (m) the stalactites dripping are. */
const DRIP_RANGE = 11;
const GRAVITY = 9.81;

/**
 * Water dripping off the stalactites round the camera: a drop falls from a tip, and where it lands in a pool a ring
 * spreads on the water; on dry rock it just goes. Client-only and unsynced (Math.random is fine here).
 */
class Drips {
  readonly group = new THREE.Group();
  private readonly drops: THREE.InstancedMesh;
  private readonly rings: THREE.InstancedMesh;
  private readonly live: { x: number; y: number; z: number; v: number; floor: number; wet: boolean }[] = [];
  private readonly ripples: { x: number; y: number; z: number; age: number }[] = [];
  private readonly owned: { dispose(): void }[] = [];
  private tips: { x: number; y: number; z: number }[] = [];
  private tipsAt = { x: Infinity, z: Infinity };
  private wait = 0;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly s = new THREE.Vector3();
  private readonly p = new THREE.Vector3();

  constructor(private readonly low: boolean) {
    this.group.name = 'sunbreak drips';
    const dropMaterial = new THREE.MeshStandardNodeMaterial({ color: 0xdfe8ea, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.75 });
    const dropGeometry = new THREE.SphereGeometry(0.012, 6, 4).scale(1, 2.6, 1);
    this.drops = new THREE.InstancedMesh(dropGeometry, dropMaterial, DROPS);
    this.drops.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.drops.count = 0;
    this.drops.frustumCulled = false;
    this.drops.name = 'sunbreak drops';
    // A ring on the water: an annulus whose rim fades as it spreads (its age per instance in the colour's red).
    const ringMaterial = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false });
    ringMaterial.colorNode = vec3(0.75, 0.8, 0.8);
    const r = positionLocal.xz.length();
    const rim = smoothstep(0.62, 0.9, r).mul(smoothstep(1.0, 0.9, r));
    ringMaterial.opacityNode = rim.mul(0.35);
    const ringGeometry = new THREE.RingGeometry(0.55, 1, 24).rotateX(-Math.PI / 2);
    this.rings = new THREE.InstancedMesh(ringGeometry, ringMaterial, DROPS);
    this.rings.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.rings.count = 0;
    this.rings.frustumCulled = false;
    this.rings.renderOrder = 2;
    this.rings.name = 'sunbreak ripples';
    this.owned.push(dropMaterial, dropGeometry, ringMaterial, ringGeometry);
    this.group.add(this.drops, this.rings);
  }

  get drawn(): number {
    return this.drops.count + this.rings.count;
  }

  update(x: number, _y: number, z: number, on: boolean, dt: number, ground: (x: number, z: number) => number): void {
    if (!on) {
      this.drops.count = this.rings.count = 0;
      this.live.length = this.ripples.length = 0;
      return;
    }
    if (Math.hypot(x - this.tipsAt.x, z - this.tipsAt.z) > 3) {
      this.tipsAt = { x, z };
      this.tips = sunbreakPropsIn(ground, x - DRIP_RANGE, z - DRIP_RANGE, x + DRIP_RANGE, z + DRIP_RANGE)
        .filter((p) => (p.kind === 'stalactite' || p.kind === 'straw') && !p.drowned)
        .map((p) => ({ x: p.x, y: p.y - p.scale * p.stretch, z: p.z }));
    }
    this.wait -= dt;
    const most = this.low ? DROPS / 2 : DROPS;
    if (this.wait <= 0 && this.tips.length && this.live.length < most) {
      this.wait = 0.08 + Math.random() * 0.25;
      const t = this.tips[Math.floor(Math.random() * this.tips.length)]!;
      const plan = sunbreakPlan(t.x, t.z);
      const floor = Math.min(plan.floor, plan.dip);
      const wet = floor < WATER_LEVEL + 0.08;
      this.live.push({ x: t.x, y: t.y, z: t.z, v: 0, floor: wet ? WATER_LEVEL + 0.12 : floor, wet });
    }
    let n = 0;
    for (let i = this.live.length - 1; i >= 0; i--) {
      const d = this.live[i]!;
      d.v += GRAVITY * dt;
      d.y -= d.v * dt;
      if (d.y <= d.floor) {
        if (d.wet && this.ripples.length < DROPS) this.ripples.push({ x: d.x, y: d.floor + 0.003, z: d.z, age: 0 });
        this.live.splice(i, 1);
        continue;
      }
      this.m.compose(this.p.set(d.x, d.y, d.z), this.q.identity(), this.s.set(1, 1 + Math.min(1.5, d.v * 0.25), 1));
      this.drops.setMatrixAt(n++, this.m);
    }
    this.drops.count = n;
    if (n) this.drops.instanceMatrix.needsUpdate = true;
    let k = 0;
    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const r = this.ripples[i]!;
      r.age += dt;
      if (r.age > 1.1) {
        this.ripples.splice(i, 1);
        continue;
      }
      const size = 0.04 + r.age * 0.32;
      this.m.compose(this.p.set(r.x, r.y, r.z), this.q.identity(), this.s.set(size, 1, size));
      this.rings.setMatrixAt(k++, this.m);
    }
    this.rings.count = k;
    if (k) this.rings.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.drops.dispose();
    this.rings.dispose();
    for (const o of this.owned) o.dispose();
    this.group.clear();
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Bats

/** How near (m) a roost's bats draw and fly. */
const BAT_RANGE = 36;
const BATS_PER_ROOST = 9;

interface Roost {
  x: number;
  z: number;
  roof: number;
  floor: number;
  r: number;
}

/**
 * Bats: a colony to each skylit chamber (they come and go by the skylight), a few in flight on loose loops under the
 * roof and the rest hanging in a clump from it. One instanced draw; the wings beat in the vertex shader (each vertex
 * turned about the body's long axis by how far out along the wing it is), folded for the hanging ones.
 */
/** Wingspan (m). */
const BAT_SPAN = 0.3;

class Bats {
  readonly group = new THREE.Group();
  private mesh: THREE.InstancedMesh | null = null;
  private fold: THREE.InstancedBufferAttribute | null = null;
  private readonly roosts: Roost[] = [];
  private readonly owned: { dispose(): void }[] = [];
  private loading = false;
  private t = 0;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly s = new THREE.Vector3();
  private readonly p = new THREE.Vector3();

  constructor(private readonly assets: AssetLibrary | null, private readonly low: boolean) {
    this.group.name = 'sunbreak bats';
    const l = sunbreakLayout();
    // The front's skylit chamber and every maze chamber under a skylight, plus the darkest chambers (roosts only).
    for (const s of l.skylights) {
      const p = sunbreakPlan(s.x, s.z);
      this.roosts.push({ x: s.x, z: s.z, roof: p.floor + p.head * 0.95, floor: p.floor, r: Math.max(2.5, p.r) });
    }
  }

  get drawn(): number {
    return this.mesh?.visible ? this.mesh.count : 0;
  }

  get triangles(): number {
    return this.mesh?.visible ? (this.mesh.geometry.index!.count / 3) * this.mesh.count : 0;
  }

  private load(): void {
    this.loading = true;
    const assets = this.assets;
    if (!assets || !assets.has('cays/bat')) return;
    void assets.gltf('cays/bat', 0).then((gltf) => {
      gltf.scene.updateMatrixWorld(true);
      const geoms: THREE.BufferGeometry[] = [];
      gltf.scene.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        const g = new THREE.BufferGeometry();
        const from = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
        g.setAttribute('position', from.getAttribute('position'));
        g.setIndex(from.getIndex() ?? null);
        from.dispose();
        geoms.push(g.index ? g : g.toNonIndexed());
      });
      if (!geoms.length) return;
      // One geometry: every part's positions and triangles.
      const pos: number[] = [];
      const idx: number[] = [];
      for (const g of geoms) {
        const base = pos.length / 3;
        // (Through getX: the pipeline stores positions quantized, so the raw array isn't metres.)
        const at = g.getAttribute('position');
        for (let i = 0; i < at.count; i++) pos.push(at.getX(i), at.getY(i), at.getZ(i));
        const index = g.index!.array;
        for (let i = 0; i < index.length; i++) idx.push(base + index[i]!);
        g.dispose();
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      g.computeBoundingBox();
      const c = g.boundingBox!.getCenter(new THREE.Vector3());
      g.translate(-c.x, -c.y, -c.z);
      // A cave bat's wingspan, about 30 cm, whatever size the scan came in at.
      const width = g.boundingBox!.max.x - g.boundingBox!.min.x;
      g.scale(BAT_SPAN / width, BAT_SPAN / width, BAT_SPAN / width);
      g.computeBoundingBox();
      const span = BAT_SPAN / 2;
      const material = new THREE.MeshStandardNodeMaterial({ roughness: 0.75, metalness: 0, side: THREE.DoubleSide });
      // Dark brown fur, the membranes a little lighter and thinner looking toward the tips.
      const out = abs(positionLocal.x).div(span);
      material.colorNode = mix(vec3(0.07, 0.055, 0.045), vec3(0.16, 0.11, 0.09), smoothstep(0.15, 0.9, out));
      // The beat: each wing vertex turned about the body's axis (local z) by an angle growing out along the wing.
      const fold = attribute<'float'>('fold', 'float');
      const beat = sin(time.mul(15).add(float(instanceIndex).mul(1.7)));
      const angle = mix(beat.mul(0.85), float(-1.35), fold).mul(smoothstep(0.08, 0.5, out));
      const x = positionLocal.x.mul(mix(angle.cos(), float(0.35), fold));
      const y = positionLocal.y.add(abs(positionLocal.x).mul(angle.sin()).mul(mix(float(1), float(0.4), fold)));
      material.positionNode = vec3(x, y, positionLocal.z);
      const count = this.roosts.length * BATS_PER_ROOST;
      const mesh = new THREE.InstancedMesh(g, material, count);
      const foldAttr = new THREE.InstancedBufferAttribute(new Float32Array(count), 1);
      g.setAttribute('fold', foldAttr);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.count = 0;
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.castShadow = false;
      mesh.name = 'sunbreak bats';
      this.owned.push(g, material);
      this.mesh = mesh;
      this.fold = foldAttr;
      this.group.add(mesh);
    }, () => undefined);
  }

  update(x: number, _y: number, z: number, on: boolean, dt: number): void {
    const near = on ? this.roosts.filter((r) => Math.hypot(r.x - x, r.z - z) < BAT_RANGE) : [];
    if (near.length && !this.loading) this.load();
    const mesh = this.mesh;
    if (!mesh || !this.fold) return;
    this.t += dt;
    let n = 0;
    const flying = this.low ? 3 : 5;
    for (const r of near) {
      const seed = r.x * 0.37 + r.z * 0.11;
      for (let i = 0; i < BATS_PER_ROOST; i++) {
        const k = seed + i * 1.618;
        if (i < flying) {
          // A loose loop under the roof, each its own size, speed and wobble.
          const w = 0.9 + (k % 0.5);
          const a = this.t * w + k * 3;
          const rad = r.r * (0.45 + ((k * 7) % 0.4));
          const px = r.x + Math.cos(a) * rad + Math.sin(a * 2.3) * 0.6;
          const pz = r.z + Math.sin(a) * rad;
          const py = r.roof - 0.8 - (Math.sin(a * 1.7 + k) * 0.5 + 0.5) * Math.min(1.2, (r.roof - r.floor) * 0.3);
          // Facing along the loop (the model's nose on +z), banked into the turn.
          const yaw = Math.atan2(-Math.sin(a), Math.cos(a));
          this.e.set(0, yaw, 0.45);
          this.m.compose(this.p.set(px, py, pz), this.q.setFromEuler(this.e), this.s.setScalar(1));
          this.fold.setX(n, 0);
        } else {
          // Hanging in a clump from the roof by the chamber's wall, upside down.
          const a = k * 2.1;
          const rad = r.r * 0.8 + ((k * 3) % 0.4);
          this.e.set(Math.PI, k, 0);
          this.m.compose(this.p.set(r.x + Math.cos(a) * rad, r.roof - 0.12, r.z + Math.sin(a) * rad), this.q.setFromEuler(this.e), this.s.setScalar(0.9));
          this.fold.setX(n, 1);
        }
        mesh.setMatrixAt(n++, this.m);
      }
    }
    mesh.count = n;
    mesh.visible = n > 0;
    if (n) {
      mesh.instanceMatrix.needsUpdate = true;
      this.fold.needsUpdate = true;
    }
  }

  dispose(): void {
    if (this.mesh) {
      this.mesh.dispose();
      releaseClone(this.mesh);
    }
    for (const o of this.owned) o.dispose();
    this.group.clear();
  }
}

// ---------------------------------------------------------------------------------------------------------------
// The diving guideline

/**
 * The guideline through the flooded level (shared sunbreakGuideline): a thin white line on the tunnels, tied off at
 * each point, with a line arrow at every tie-off pointing the way out (toward the nearest sump by the line). One mesh,
 * built the first time a diver comes down; shown only from the flooded level.
 */
class Guideline {
  readonly group = new THREE.Group();
  private mesh: THREE.Mesh | null = null;
  private readonly owned: { dispose(): void }[] = [];

  constructor() {
    this.group.name = 'sunbreak guideline';
  }

  get drawn(): boolean {
    return !!this.mesh?.visible;
  }

  get triangles(): number {
    return this.mesh?.visible ? this.mesh.geometry.index!.count / 3 : 0;
  }

  private build(): void {
    const lines = sunbreakGuideline();
    const sumps = sunbreakFlood().sumps;
    const pos: number[] = [];
    const idx: number[] = [];
    const R = 0.012;
    const tube = (a: readonly number[], b: readonly number[], r: number) => {
      const d = new THREE.Vector3(b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!);
      const len = d.length();
      if (len < 1e-3) return;
      d.divideScalar(len);
      const side = new THREE.Vector3().crossVectors(d, Math.abs(d.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : Y_AXIS).normalize();
      const up = new THREE.Vector3().crossVectors(side, d).normalize();
      const base = pos.length / 3;
      for (const p of [a, b]) for (let k = 0; k < 3; k++) {
        const ang = (k / 3) * Math.PI * 2;
        pos.push(p[0]! + (side.x * Math.cos(ang) + up.x * Math.sin(ang)) * r, p[1]! + (side.y * Math.cos(ang) + up.y * Math.sin(ang)) * r, p[2]! + (side.z * Math.cos(ang) + up.z * Math.sin(ang)) * r);
      }
      for (let k = 0; k < 3; k++) {
        const k2 = (k + 1) % 3;
        idx.push(base + k, base + k2, base + 3 + k, base + k2, base + 3 + k2, base + 3 + k);
      }
    };
    for (const line of lines) {
      for (let i = 0; i + 1 < line.length; i++) tube(line[i]!, line[i + 1]!, R);
      // Which end is the way out: the one nearer a sump's foot.
      const near = (p: readonly number[]) => Math.min(...sumps.map((s) => Math.hypot(p[0]! - s.x, p[2]! - s.z)));
      const outAtStart = near(line[0]!) < near(line[line.length - 1]!);
      for (let i = 1; i + 1 < line.length; i++) {
        // A line arrow: a small flat triangle on the line pointing home.
        const [p, q] = outAtStart ? [line[i]!, line[i - 1]!] : [line[i]!, line[i + 1]!];
        const d = new THREE.Vector3(q[0]! - p[0]!, q[1]! - p[1]!, q[2]! - p[2]!).normalize();
        const side = new THREE.Vector3().crossVectors(d, Y_AXIS).normalize();
        const tip = [p[0]! + d.x * 0.09, p[1]! + d.y * 0.09, p[2]! + d.z * 0.09];
        const base = pos.length / 3;
        pos.push(tip[0]!, tip[1]!, tip[2]!, p[0]! + side.x * 0.035, p[1]!, p[2]! + side.z * 0.035, p[0]! - side.x * 0.035, p[1]!, p[2]! - side.z * 0.035);
        idx.push(base, base + 1, base + 2);
        // The tie-off: a short drop of line to the rock below.
        tube(p, [p[0]!, p[1]! - 0.5, p[2]!], R * 0.8);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    g.computeBoundingSphere();
    const material = new THREE.MeshStandardNodeMaterial({ color: 0xe9e4d4, roughness: 0.7, metalness: 0, side: THREE.DoubleSide });
    // (Kept readable a little way off in a dive light: the faint sheen of a nylon line.)
    material.emissiveNode = vec3(0.012, 0.011, 0.009).mul(smoothstep(12, 2, cameraPosition.sub(positionWorld).length()));
    // Cut away right at the camera: a line passing a hand's breadth from the lens drew as a seam down the whole screen.
    material.opacityNode = smoothstep(0.3, 0.7, cameraPosition.sub(positionWorld).length());
    material.alphaTest = 0.5;
    const mesh = new THREE.Mesh(g, material);
    mesh.name = 'sunbreak guideline';
    mesh.castShadow = mesh.receiveShadow = false;
    mesh.visible = false;
    this.owned.push(g, material);
    this.mesh = mesh;
    this.group.add(mesh);
  }

  update(x: number, z: number, on: boolean): void {
    const b = SUNBREAK_BOUNDS;
    const inside = x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1;
    if (on && inside && !this.mesh) this.build();
    if (this.mesh) this.mesh.visible = on && inside;
  }

  dispose(): void {
    for (const o of this.owned) o.dispose();
    this.group.clear();
  }
}
