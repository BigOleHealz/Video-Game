import * as THREE from 'three/webgpu';
import { attribute, color, instancedBufferAttribute, mix, step, uniform, vec3 } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RegionSlots } from './region-slots';
import { palmTrees, signalLight, signalPoses, type BlockLayout, type PropPose as FallPose } from '@game/shared';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import type { AssetLibrary } from './assets';
import { assemble } from './kit/assemble';
import type { Kit } from './kit/kit-view';
import type { Placement } from './kit/plan';
import { paintPalmCard, palmCardGeometry, PALM_CARD_RANGE } from './palm-card';
import { mergePalm } from './palm-merge';

export const PALM_MODEL = 'marina-palm';
/** The same palm with about 40% of its fronds, drawn past the tier's `palmNear`. */
export const PALM_FAR_MODEL = 'marina-palm-far';
/** The same palm with about 12% of its fronds (1,073 triangles), drawn past the tier's `palmDistant` (Low and Medium). */
export const PALM_DISTANT_MODEL = 'marina-palm-distant';

interface PalmPart {
  mesh: THREE.InstancedMesh;
  /** The sub-mesh's own transform inside the palm model. */
  src: THREE.Matrix4;
}

/**
 * How far out of view (m) a full palm is still drawn, for its shadow: a 12 m palm's shadow at 14:00 is under 10 m, and
 * the sun's shadow box is only 80 m across round the player (world.ts). Further off, at the Medium perf spawn, the full
 * palms behind the camera were ~190k triangles of the view pass and as many again in the water's reflection.
 */
export const PALM_SHADOW_REACH = 25;
/** A palm's sphere grown by the shadow reach (palmSets' scratch). */
const reach = new THREE.Sphere();

/**
 * Splits the palms (bounding spheres) into those drawn as the full model and as the lighter one, by distance from `eye`
 * on the ground plane: none past `range`; the full model within `near` (or everywhere, with no lighter model), whether in
 * view or not when `range` is unlimited, so its shadow can fall into view; the lighter model only in view, since it casts
 * no shadow. With an `out.distant` list, the lighter palms past `distant` go in it instead of `far` (the lightest model).
 * With a finite `shadowReach` (m), a full palm out of view is kept only if it stands within that of the view (its sphere
 * grown by it is in view): one further off can't throw its shadow into view, and was drawn for nothing, in the view pass
 * and again in the water's reflection.
 * Fills `out` (indices, in order) and returns it.
 */
export function palmSets<T extends { near: number[]; far: number[]; distant?: number[] }>(
  at: readonly THREE.Sphere[], eye: THREE.Vector3, range: number, near: number, lighter: boolean, inView: (palm: THREE.Sphere) => boolean,
  out: T, distant = Infinity, shadowReach = Infinity,
): T {
  out.near.length = 0;
  out.far.length = 0;
  if (out.distant) out.distant.length = 0;
  const limited = Number.isFinite(range);
  for (let i = 0; i < at.length; i++) {
    const palm = at[i]!;
    const d = Math.hypot(palm.center.x - eye.x, palm.center.z - eye.z);
    if (d > range) continue;
    if (!lighter || d <= near) {
      if (limited ? inView(palm) : shadowReach === Infinity || inView(reach.set(palm.center, palm.radius + shadowReach))) out.near.push(i);
    } else if (inView(palm)) (out.distant && d > distant ? out.distant : out.far).push(i);
  }
  return out;
}

/**
 * Street props drawn from the kit and our existing palm: traffic signals (one instanced mesh per kit material,
 * lamps lit by phase) and palms (one instanced mesh per palm sub-mesh). Both are knockable props (shared
 * props.ts): placeSignal and placePalm draw a felled one where its fall left it.
 */
export class StreetProps {
  readonly group = new THREE.Group();
  private disposables: { dispose(): void }[] = [];
  /** Lamp brightness per group: x = red, y = amber, z = green. */
  private phase = [uniform(new THREE.Vector3()), uniform(new THREE.Vector3())];

  /** Palm trunks' positions and, per palm sub-mesh, every palm's matrix (for culling by {@link cullPalms}). */
  private palms: { at: THREE.Sphere[]; scale: number[]; near: PalmPart[]; far: PalmPart[]; distant: PalmPart[] } = { at: [], scale: [], near: [], far: [], distant: [] };
  /** Each palm's current pose (standing, or where a fall left it), before a sub-mesh's own transform. */
  private palmBase: THREE.Matrix4[] = [];
  private palmsDirty = true;
  /** Low only: the painted palm cards past `palmRange` (palm-card.ts), one instanced draw, or null. */
  private palmCards: THREE.InstancedMesh | null = null;
  private sets = { near: [] as number[], far: [] as number[], distant: [] as number[] };
  private readonly lastEye = new THREE.Vector3(1e9, 0, 0);
  private readonly lastView = new THREE.Matrix4();
  /** The signals: one instanced mesh per kit material, and each signal's standing matrix. */
  private signals: { meshes: THREE.InstancedMesh[]; rest: THREE.Matrix4[]; lit: THREE.InstancedBufferAttribute | null } = { meshes: [], rest: [], lit: null };
  /**
   * The signals' instance slots by region (region-slots.ts): a far place's (the Strip's, Cayo Pilar's) are drawn only
   * while `limitSignals` shows it. Each signal's matrix now (standing or felled), phase group and power.
   */
  private signalSlots = new RegionSlots([]);
  private signalNow: { matrix: THREE.Matrix4; group: number; power: number }[] = [];
  /** Knocked palms waiting for the palm model (placed as it loads). */
  private pendingPalms = new Map<number, FallPose>();
  /** Each palm's standing pose (before the sub-mesh's own transform). */
  private palmRest: THREE.Matrix4[] = [];
  private frustum = new THREE.Frustum();
  private viewProj = new THREE.Matrix4();
  private eye = new THREE.Vector3();
  private readonly scratch = new THREE.Matrix4();
  private readonly turn = new THREE.Quaternion();
  private readonly at = new THREE.Vector3();
  private readonly size = new THREE.Vector3();
  private readonly up = new THREE.Vector3(0, 1, 0);

  constructor(kit: Kit, layout: BlockLayout, private quality: { propShadows: boolean; palmRange: number; palmNear: number; palmDistant: number }, region: (x: number, z: number) => number = () => 0) {
    this.group.name = 'street-props';
    const signals = signalPoses(layout);
    this.signalSlots = new RegionSlots(signals.map((s) => region(s.x, s.z)));
    const slot = this.signalSlots.slot;
    if (signals.length) {
      // One signal at the origin, drawn once per corner (instanced: a knocked one moves on its own). Each instance
      // carries its phase group (x) and whether it still has power (y: a felled signal goes dark).
      const one: Placement[] = [{ piece: 'traffic-signal', x: 0, y: 0, z: 0, yaw: 0, sx: 1, sy: 1, sz: 1, u: 0, v: 0, tint: 0xffffff, accent: 0x2b2d2f, lit: 0 }];
      const lit = new THREE.InstancedBufferAttribute(new Float32Array(signals.length * 2), 2);
      signals.forEach((s, i) => lit.setXY(slot[i]!, s.group, 1));
      this.signals.lit = lit;
      const up = new THREE.Vector3(0, 1, 0);
      this.signals.rest = signals.map((s) => new THREE.Matrix4().compose(new THREE.Vector3(s.x, 0, s.z), new THREE.Quaternion().setFromAxisAngle(up, s.yaw), new THREE.Vector3(1, 1, 1)));
      this.signalNow = signals.map((s, i) => ({ matrix: this.signals.rest[i]!.clone(), group: s.group, power: 1 }));
      // The three lamps and the backplates' yellow border share one mesh (one draw): each vertex knows its part
      // (0 red, 1 amber, 2 green, 3 border).
      const lamps = ['signal-red', 'signal-amber', 'signal-green', 'signal-border'];
      const state = instancedBufferAttribute(lit, 'vec2' as const);
      const lampParts: THREE.BufferGeometry[] = [];
      const add = (g: THREE.BufferGeometry, material: THREE.Material, name: string, shadows: boolean): void => {
        const mesh = new THREE.InstancedMesh(g, material, signals.length);
        this.signals.rest.forEach((m, i) => mesh.setMatrixAt(slot[i]!, m));
        mesh.count = this.signalSlots.count;
        mesh.name = `signals:${name}`;
        mesh.castShadow = shadows;
        mesh.receiveShadow = true;
        mesh.computeBoundingSphere();
        this.signals.meshes.push(mesh);
        this.disposables.push(mesh);
        this.group.add(mesh);
      };
      for (const [name, part] of assemble(kit.pieces, one)) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(part.position, 3));
        g.setAttribute('normal', new THREE.BufferAttribute(part.normal, 3));
        g.setAttribute('uv', new THREE.BufferAttribute(part.uv, 2));
        g.setAttribute('color', new THREE.BufferAttribute(part.color, 3));
        g.setIndex(new THREE.BufferAttribute(part.index, 1));
        const which = lamps.indexOf(name);
        if (which >= 0) {
          g.setAttribute('signalLamp', new THREE.BufferAttribute(new Float32Array(part.position.length / 3).fill(which), 1));
          lampParts.push(g);
          continue;
        }
        this.disposables.push(g);
        add(g, kit.material(name), name, quality.propShadows);
      }
      if (lampParts.length) {
        const g = mergeGeometries(lampParts);
        for (const p of lampParts) p.dispose();
        this.disposables.push(g);
        const m = new THREE.MeshStandardNodeMaterial({ color: 0x111111, roughness: 0.2 });
        // This instance's group picks its lamp state (a one-hot red, amber, green); a signal without power shows nothing.
        const id = attribute<'float'>('signalLamp', 'float');
        const which = vec3(step(id, 0.5), step(0.5, id).mul(step(id, 1.5)), step(1.5, id).mul(step(id, 2.5)));
        // The border is retroreflective yellow sheeting, never lit.
        m.colorNode = mix(color(0x111111), color(0xe8b400), step(2.5, id));
        const on = mix(this.phase[0]!, this.phase[1]!, state.x).mul(which).mul(state.y);
        m.emissiveNode = color(0xff2a12).mul(on.x).add(color(0xffa21a).mul(on.y)).add(color(0x2bff8a).mul(on.z)).mul(4);
        this.disposables.push(m);
        add(g, m, 'lamps', false);
      }
    }
  }

  /** Stands signal `i` (signalPoses order) back up (null) or lays it where its fall has it (a knocked prop's pose). */
  placeSignal(i: number, pose: FallPose | null): void {
    const rest = this.signals.rest[i];
    if (!rest || !this.signals.lit) return;
    const m = pose ? this.scratch.compose(this.at.set(pose.x, pose.y, pose.z), this.turn.set(pose.qx, pose.qy, pose.qz, pose.qw), this.size.set(1, 1, 1)) : rest;
    const k = this.signalSlots.slot[i]!;
    const now = this.signalNow[i]!;
    now.matrix.copy(m);
    now.power = pose ? 0 : 1;
    for (const mesh of this.signals.meshes) {
      mesh.setMatrixAt(k, m);
      mesh.instanceMatrix.needsUpdate = true;
      // A fallen mast can lie outside the old bounds.
      mesh.boundingSphere = null;
    }
    this.signals.lit.setY(k, now.power);
    this.signals.lit.needsUpdate = true;
  }

  /**
   * Draws the signals of the regions `mask` sets (bit r for region r; region 0 always) and leaves the rest out: an
   * instanced mesh draws every instance wherever it stands, so a far place's signals cost their triangles from anywhere.
   */
  limitSignals(mask: number): void {
    const lit = this.signals.lit;
    if (!lit || !this.signalSlots.show(mask)) return;
    this.signalNow.forEach((now, i) => {
      const k = this.signalSlots.slot[i]!;
      for (const mesh of this.signals.meshes) mesh.setMatrixAt(k, now.matrix);
      lit.setXY(k, now.group, now.power);
    });
    lit.needsUpdate = true;
    for (const mesh of this.signals.meshes) {
      mesh.count = this.signalSlots.count;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.boundingSphere = null;
    }
  }

  /** Whether signal `i` is drawn standing (tests). */
  signalStanding(i: number): boolean {
    const mesh = this.signals.meshes[0];
    if (!mesh) return false;
    mesh.getMatrixAt(this.signalSlots.slot[i]!, this.scratch);
    return this.scratch.elements[5]! > 0.9;
  }

  /** Stands palm `i` (palmTrees order) back up (null) or lays it where the tank left it. */
  placePalm(i: number, pose: FallPose | null): void {
    if (!this.palms.near.length) {
      if (pose) this.pendingPalms.set(i, { ...pose });
      else this.pendingPalms.delete(i);
      return;
    }
    const s = this.palms.scale[i];
    if (s === undefined) return;
    // The pose before the sub-mesh's own transform: standing, or where the fall left it.
    this.palmBase[i]!.copy(pose ? this.scratch.compose(this.at.set(pose.x, pose.y, pose.z), this.turn.set(pose.qx, pose.qy, pose.qz, pose.qw), this.size.set(s, s, s)) : this.palmRest[i]!);
    this.palmsDirty = true;
  }

  /** Whether palm `i` is drawn standing (tests). */
  palmStanding(i: number): boolean {
    const base = this.palmBase[i];
    const part = this.palms.near[0];
    if (!base || !part) return false;
    // The trunk's up axis, after the sub-mesh transform: standing palms keep it near vertical.
    const e = this.scratch.copy(base).multiply(part.src).elements;
    return e[5]! / Math.hypot(e[4]!, e[5]!, e[6]!) > 0.9;
  }

  /**
   * Adds palms once the palm model has loaded: the full model close up and, when the build has it, a lighter one
   * (`marina-palm-far`, the same palm with fewer fronds) further out. Every palm is solid and drawn (see cullPalms).
   */
  async addPalms(assets: AssetLibrary, layout: BlockLayout): Promise<void> {
    if (!assets.has(PALM_MODEL)) return;
    const poses = palmTrees(layout);
    if (!poses.length) return;
    const gltf = await assets.gltf(PALM_MODEL);
    const far = assets.has(PALM_FAR_MODEL) ? await assets.gltf(PALM_FAR_MODEL) : null;
    const distant = far && Number.isFinite(this.quality.palmDistant) && assets.has(PALM_DISTANT_MODEL) ? await assets.gltf(PALM_DISTANT_MODEL) : null;
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    this.palmRest = poses.map((p) => new THREE.Matrix4().compose(new THREE.Vector3(p.x, 0, p.z), q.setFromAxisAngle(up, p.yaw), new THREE.Vector3(p.scale, p.scale, p.scale)));
    this.palmBase = this.palmRest.map((m) => m.clone());
    this.palms.scale = poses.map((p) => p.scale);
    const parts = (model: GLTF, into: PalmPart[], shadows: boolean): void => {
      model.scene.updateMatrixWorld(true);
      model.scene.traverse((o) => {
        const src = o as THREE.Mesh;
        if (!src.isMesh) return;
        const inst = new THREE.InstancedMesh(src.geometry, src.material, poses.length);
        inst.name = 'palms';
        inst.count = 0;
        into.push({ mesh: inst, src: src.matrixWorld.clone() });
        inst.castShadow = shadows;
        inst.receiveShadow = true;
        // Instances move between the two sets as the camera does: bound the whole map, not a stale subset.
        inst.frustumCulled = false;
        this.group.add(inst);
        // Geometry and material belong to the asset library's cache; only the instance buffer is ours.
        this.disposables.push(inst);
      });
    };
    parts(gltf, this.palms.near, this.quality.propShadows);
    // The lighter palms stand past `palmNear` (70 m on Medium, 110 m on High), beyond where a palm's shadow can reach
    // the sun's shadow box (40 m round the player): drawing them into the shadow map only cost triangles.
    // Each lighter model is one draw (palm-merge.ts), not one per sub-mesh: on Low the spawn sees all three sets at once.
    const merged = (model: GLTF, into: PalmPart[]): void => {
      const palm = mergePalm(model.scene);
      if (!palm) return parts(model, into, false);
      const inst = new THREE.InstancedMesh(palm.geometry, palm.material, poses.length);
      inst.name = 'palms';
      inst.count = 0;
      inst.castShadow = false;
      inst.receiveShadow = true;
      inst.frustumCulled = false;
      into.push({ mesh: inst, src: new THREE.Matrix4() });
      this.group.add(inst);
      this.disposables.push(inst, palm.geometry, palm.material, palm.map);
    };
    if (far) merged(far, this.palms.far);
    // Low's street views take in dozens of palms past 60 m (60 at 145k triangles off Palazzo Mare): the lightest there.
    if (distant) merged(distant, this.palms.distant);
    // The palm's bounds, placed and scaled like each palm (yaw only turns it about its trunk, so the sphere holds).
    const bounds = new THREE.Box3().setFromObject(gltf.scene).getBoundingSphere(new THREE.Sphere());
    this.palms.at = poses.map((p) => new THREE.Sphere(new THREE.Vector3(p.x, bounds.center.y * p.scale, p.z), (bounds.radius + Math.hypot(bounds.center.x, bounds.center.z)) * p.scale));
    // Low draws no palm model past `palmRange`, which left its beaches and parks bare from the air (#935): out there each
    // palm is a painted card turned to the camera instead (two triangles, one draw for all of them).
    if (Number.isFinite(this.quality.palmRange)) {
      const height = bounds.center.y * 2;
      const geometry = palmCardGeometry(height * 0.5, height);
      const map = paintPalmCard();
      const material = new THREE.MeshStandardNodeMaterial({ map, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 1, metalness: 0 });
      const cards = new THREE.InstancedMesh(geometry, material, poses.length);
      cards.name = 'palm-cards';
      cards.count = 0;
      cards.frustumCulled = false;
      this.group.add(cards);
      this.palmCards = cards;
      this.disposables.push(geometry, material, map, cards);
    }
    for (const [i, pose] of this.pendingPalms) this.placePalm(i, pose);
    this.pendingPalms.clear();
    this.palmsDirty = true;
  }

  /**
   * Chooses what each palm is drawn as, from the camera: the full model within the tier's `palmNear`, the lighter one
   * beyond it, and (Low) nothing past `palmRange`. Lighter palms out of view are never drawn: they cast no shadow, so
   * off-screen they were all cost (179 of them, 435k triangles, at the spawn). Full palms out of view still are (except
   * on Low) within PALM_SHADOW_REACH of the view, so their shadows fall into view. Redone when the camera has moved a few metres, a palm was knocked, or the
   * view turned. Call once a frame.
   */
  cullPalms(camera: THREE.Camera): void {
    if (!this.palms.near.length) return;
    const range = this.quality.palmRange;
    const eye = camera.getWorldPosition(this.eye);
    const limited = Number.isFinite(range);
    const lighter = this.palms.far.length > 0;
    camera.updateMatrixWorld();
    const view = this.viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    const turned = (limited || lighter) && !this.lastView.equals(view);
    if (!this.palmsDirty && !turned && this.lastEye.distanceToSquared(eye) < 4) return;
    this.palmsDirty = false;
    this.lastEye.copy(eye);
    this.lastView.copy(view);
    this.frustum.setFromProjectionMatrix(view, camera.coordinateSystem);
    const sets = palmSets(this.palms.at, eye, range, this.quality.palmNear, lighter, (palm) => this.frustum.intersectsSphere(palm), this.sets, this.palms.distant.length ? this.quality.palmDistant : Infinity, PALM_SHADOW_REACH);
    sets.near.forEach((i, n) => { for (const part of this.palms.near) part.mesh.setMatrixAt(n, this.scratch.copy(this.palmBase[i]!).multiply(part.src)); });
    sets.far.forEach((i, n) => { for (const part of this.palms.far) part.mesh.setMatrixAt(n, this.scratch.copy(this.palmBase[i]!).multiply(part.src)); });
    sets.distant.forEach((i, n) => { for (const part of this.palms.distant) part.mesh.setMatrixAt(n, this.scratch.copy(this.palmBase[i]!).multiply(part.src)); });
    for (const part of this.palms.distant) {
      part.mesh.count = sets.distant.length;
      part.mesh.instanceMatrix.needsUpdate = true;
    }
    const nearCount = sets.near.length;
    const farCount = sets.far.length;
    for (const part of this.palms.near) {
      part.mesh.count = nearCount;
      part.mesh.instanceMatrix.needsUpdate = true;
    }
    for (const part of this.palms.far) {
      part.mesh.count = farCount;
      part.mesh.instanceMatrix.needsUpdate = true;
    }
    const cards = this.palmCards;
    if (cards) {
      let n = 0;
      for (let i = 0; i < this.palms.at.length; i++) {
        const palm = this.palms.at[i]!;
        const d = Math.hypot(palm.center.x - eye.x, palm.center.z - eye.z);
        // Standing palms past the models' range, in view; a knocked one lies as a model only up close.
        if (d <= range || d > PALM_CARD_RANGE || !this.palmBase[i]!.equals(this.palmRest[i]!) || !this.frustum.intersectsSphere(palm)) continue;
        const s = this.palms.scale[i]!;
        this.turn.setFromAxisAngle(this.up, Math.atan2(eye.x - palm.center.x, eye.z - palm.center.z));
        cards.setMatrixAt(n++, this.scratch.compose(this.at.set(palm.center.x, 0, palm.center.z), this.turn, this.size.set(s, s, s)));
      }
      cards.count = n;
      cards.instanceMatrix.needsUpdate = true;
    }
  }

  /** Signal phases from shared game time (seconds), so every client shows the same lights. */
  update(seconds: number): void {
    for (const group of [0, 1] as const) {
      // The same lights the server's traffic obeys.
      const light = signalLight(group, seconds);
      this.phase[group]!.value.set(light === 'red' ? 1 : 0, light === 'amber' ? 1 : 0, light === 'green' ? 1 : 0);
    }
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}
