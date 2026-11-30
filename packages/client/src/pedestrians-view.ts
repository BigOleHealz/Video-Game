import * as THREE from 'three/webgpu';
import { POLICE_LOOK, ZOMBIE_LOOK, type PedSnapshot } from '@game/shared';
import { GAITS, Locomotion, type HoopPose } from './locomotion';
import type { AssetLibrary } from './assets';
import type { Ragdolls } from './ragdoll/ragdolls';

type ClipSet = NonNullable<Awaited<ReturnType<AssetLibrary['clipSet']>>>;
type GaitInfo = Record<(typeof GAITS)[number], { duration: number; groundSpeed: number }>;

/**
 * The street cast: everyday Rocketbox bodies (not the police, staff or sports casts), with the clip
 * set for their skeleton. The server's `look` indexes this list, so keep its length in step with
 * PED_LOOKS on the server.
 */
export const PED_CAST: readonly { model: string; clips: 'rocketbox/female' | 'rocketbox/male' }[] = [
  { model: 'characters/civilian-1', clips: 'rocketbox/female' },
  { model: 'characters/civilian-2', clips: 'rocketbox/male' },
  { model: 'characters/civilian-3', clips: 'rocketbox/female' },
  { model: 'characters/civilian-4', clips: 'rocketbox/male' },
  { model: 'characters/civilian-5', clips: 'rocketbox/female' },
  { model: 'characters/civilian-9', clips: 'rocketbox/male' },
  { model: 'characters/civilian-10', clips: 'rocketbox/female' },
  { model: 'characters/civilian-11', clips: 'rocketbox/female' },
  { model: 'characters/civilian-12', clips: 'rocketbox/female' },
  { model: 'characters/civilian-13', clips: 'rocketbox/male' },
  { model: 'characters/civilian-14', clips: 'rocketbox/female' },
  { model: 'characters/civilian-15', clips: 'rocketbox/female' },
  { model: 'characters/civilian-16', clips: 'rocketbox/female' },
  { model: 'characters/civilian-17', clips: 'rocketbox/male' },
  { model: 'characters/civilian-18', clips: 'rocketbox/male' },
];

/** Officers: the patrol and security scans. The server's officer `look` (from POLICE_LOOK up) indexes this; keep its length in step with POLICE_LOOKS on the server. */
export const POLICE_CAST: readonly { model: string; clips: 'rocketbox/female' | 'rocketbox/male' }[] = [
  { model: 'characters/civilian-6', clips: 'rocketbox/male' },
  { model: 'characters/civilian-7', clips: 'rocketbox/female' },
];

/** Officers wear a POLICE_LOOK body and carry a gun; the infected (ZOMBIE_LOOK and up) are neither. */
const isOfficer = (look: number): boolean => look >= POLICE_LOOK && look < ZOMBIE_LOOK;
const isInfected = (look: number): boolean => look >= ZOMBIE_LOOK;
/** What the infected's skin and clothes are multiplied by: sickly grey-green. */
const INFECTED_TINT = new THREE.Color(0.5, 0.82, 0.4);

/** Gives a body its own sickly-tinted copies of its materials; returns the copies so they can be freed. */
function infect(model: THREE.Object3D): THREE.Material[] {
  const copies: THREE.Material[] = [];
  model.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const tint = (m: THREE.Material): THREE.Material => {
      const copy = m.clone();
      (copy as THREE.MeshStandardMaterial).color?.multiply(INFECTED_TINT);
      copies.push(copy);
      return copy;
    };
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(tint) : tint(mesh.material);
  });
  return copies;
}

interface View {
  root: THREE.Group;
  loco: Locomotion | null;
  look: number;
  loading: boolean;
  /** The clip set this body plays (rocketbox/female or rocketbox/male). */
  clips: string;
  /** The basketball clips have been asked for. */
  hoops?: boolean;
  /** Tinted copies of the body's materials (the infected), freed with the view. */
  tinted?: THREE.Material[];
}

/**
 * Draws the server's pedestrians with the scanned bodies and the shared locomotion clips. Only the
 * nearest `limit` within `range` are drawn (a quality setting); the rest are dropped, freeing their
 * mixers. The dead and knocked down go limp as ragdolls (when `ragdolls` is set).
 *
 * Lower tiers use the first `castSize` bodies of the cast at a lower LOD, so a phone holds fewer
 * scans (a person may wear a different body there than on a desktop: cosmetic only). `warm()` loads
 * and compiles that whole cast up front, so a new person walking into view never stalls a frame on a
 * download or a shader, and GPU memory stays flat while people come and go.
 */
export class PedestrianView {
  readonly group = new THREE.Group();
  private views = new Map<number, View>();
  private clipSets = new Map<string, Promise<{ clips: ClipSet; info: GaitInfo } | null>>();
  private capsule = new THREE.CapsuleGeometry(0.28, 1.15, 4, 8).translate(0, 0.86, 0);
  private camPos = new THREE.Vector3();
  drawn = 0;
  private disposed = false;
  /** Puts a sidearm in officers' hands (the players' gun poser); removed with the officer. */
  armed?: { pose(id: number, avatar: THREE.Object3D, dt: number): void; remove(id: number): void };
  /** What a court regular does with the basketball (Hoops.poseFor); their basketball clips load the first time it's asked. */
  hoop?: (id: number) => HoopPose | null;
  private hoopsSets = new Map<string, Promise<Map<string, THREE.AnimationClip> | null>>();
  ragdolls?: Ragdolls;

  constructor(
    private assets: AssetLibrary | null,
    private placeholderMaterial: THREE.Material,
    private limit: number,
    private range: number,
    private castSize = PED_CAST.length,
    private lod = 0,
  ) {
    this.group.name = 'pedestrians';
    this.castSize = Math.max(1, Math.min(PED_CAST.length, castSize));
  }

  /** Loads the tier's cast and clip sets and compiles them against `scene`, ahead of the first person. */
  async warm(renderer: THREE.WebGPURenderer, scene: THREE.Scene, camera: THREE.Camera): Promise<void> {
    const assets = this.assets;
    if (!assets) return;
    const cast = [...PED_CAST.slice(0, this.castSize), ...POLICE_CAST].filter((c) => assets.has(c.model));
    const holder = new THREE.Group();
    const models = await Promise.all(cast.map((c) => assets.instantiate(c.model, this.lod).catch(() => null)));
    await Promise.all([...new Set(cast.map((c) => c.clips))].map((id) => this.clips(id)));
    for (const model of models) {
      if (!model) continue;
      model.traverse((o) => { o.frustumCulled = false; });
      holder.add(model);
    }
    if (this.disposed) return;
    await renderer.compileAsync(holder, camera, scene).catch((e: unknown) => console.warn('pedestrian warm-up failed', e));
    holder.traverse((o) => (o as THREE.SkinnedMesh).skeleton?.dispose());
    holder.clear();
  }

  private clips(id: string): Promise<{ clips: ClipSet; info: GaitInfo } | null> {
    let p = this.clipSets.get(id);
    if (!p) {
      p = (this.assets?.clipSet(id) ?? Promise.resolve(null))
        .then((set) => (set && GAITS.every((g) => set.info[g]) && set.clips.has('idle') ? { clips: set, info: set.info as GaitInfo } : null))
        .catch(() => null);
      this.clipSets.set(id, p);
    }
    return p;
  }

  private create(id: number, look: number): View {
    const root = new THREE.Group();
    // The infected wear the street's bodies (picked by id so a given one keeps its body), sickly and tinted.
    const cast = isInfected(look) ? PED_CAST[(id * 7) % this.castSize]! : isOfficer(look) ? POLICE_CAST[(look - POLICE_LOOK) % POLICE_CAST.length]! : PED_CAST[look % this.castSize]!;
    const view: View = { root, loco: null, look, loading: true, clips: cast.clips };
    this.views.set(id, view);
    this.group.add(root);
    if (this.assets?.has(cast.model)) {
      void Promise.all([this.assets.instantiate(cast.model, this.lod), this.clips(cast.clips)])
        .then(([model, set]) => {
          if (this.views.get(id) !== view) return;
          model.traverse((o) => { o.castShadow = true; });
          if (isInfected(look)) view.tinted = infect(model);
          root.add(model);
          if (set) view.loco = new Locomotion(model, set.clips.clips, set.info);
        })
        .catch((e: unknown) => console.warn('pedestrian failed to load', e))
        .finally(() => { view.loading = false; });
    } else {
      const mesh = new THREE.Mesh(this.capsule, this.placeholderMaterial);
      mesh.castShadow = true;
      root.add(mesh);
      view.loading = false;
    }
    return view;
  }

  /** Fetches the basketball clips for this body's skeleton (once per set) and gives them to its locomotion. */
  private addHoops(view: View): void {
    if (view.hoops) return;
    view.hoops = true;
    const id = `${view.clips}-hoops`;
    let p = this.hoopsSets.get(id);
    if (!p) {
      p = (this.assets?.clipSet(id) ?? Promise.resolve(null)).then((set) => set?.clips ?? null).catch(() => null);
      this.hoopsSets.set(id, p);
    }
    void p.then((clips) => {
      if (clips && view.loco && !this.disposed) view.loco.addHoopsClips(clips);
    });
  }

  /** A drawn person's body and locomotion (for the basketball in a regular's hands). */
  drawnAs(id: number): { root: THREE.Object3D; loco: Locomotion } | null {
    const v = this.views.get(id);
    return v?.loco ? { root: v.root, loco: v.loco } : null;
  }

  /** Someone hit by a punch or a melee blow: a flinch from the waist up. */
  flinch(id: number): void {
    this.views.get(id)?.loco?.flinch();
  }

  /** A fighter throwing a punch that lands `lead` seconds from now. */
  punch(id: number, lead: number): void {
    this.views.get(id)?.loco?.punch(lead);
  }

  private remove(id: number): void {
    const view = this.views.get(id);
    if (!view) return;
    this.group.remove(view.root);
    if (isOfficer(view.look)) this.armed?.remove(id);
    for (const m of view.tinted ?? []) m.dispose();
    view.loco?.dispose();
    this.ragdolls?.forget(`n${id}`);
    view.root.traverse((o) => (o as THREE.SkinnedMesh).skeleton?.dispose());
    this.views.delete(id);
  }

  /**
   * `tick` is the server tick the people are drawn at, to match deaths with the shots and blasts that caused them.
   * `crouched` picks the people who crouch (bank hostages); they crouch down and stand back up with the clips.
   */
  update(peds: readonly PedSnapshot[], camera: THREE.Camera, dt: number, tick = 0, crouched?: (id: number) => boolean): void {
    camera.getWorldPosition(this.camPos);
    const near = peds
      .map((p) => ({ p, d: Math.hypot(p.x - this.camPos.x, p.z - this.camPos.z) }))
      .filter((e) => e.d < this.range)
      .sort((a, b) => a.d - b.d)
      .slice(0, this.limit);
    const keep = new Set(near.map((e) => e.p.id));
    for (const id of [...this.views.keys()]) if (!keep.has(id)) this.remove(id);
    for (const { p } of near) {
      const view = this.views.get(p.id) ?? this.create(p.id, p.look);
      view.root.position.set(p.x, p.y, p.z);
      view.root.rotation.set(0, p.yaw, 0);
      const key = `n${p.id}`;
      const mode = this.ragdolls
        ? this.ragdolls.track(key, view.root, { id: p.id, x: p.x, y: p.y, z: p.z, yaw: p.yaw, alive: p.health > 0, down: p.down, tick }, dt, () => view.loco?.getUp() ?? null)
        : p.health <= 0 ? 'limp' : 'anim';
      if (mode === 'limp') {
        if (!this.ragdolls) {
          // No ragdolls: lie on the back, pivoting about the feet.
          view.root.rotation.set(-Math.PI / 2, p.yaw, 0, 'YXZ');
          view.root.position.y = p.y + 0.12;
        }
        view.loco?.reset();
        if (isOfficer(view.look)) this.armed?.remove(p.id);
        continue;
      }
      if (view.loco) {
        view.loco.crouch = (crouched?.(p.id) ?? false) || !!p.cower;
        view.loco.hoop = this.hoop?.(p.id) ?? null;
        if (view.loco.hoop && !view.loco.hasHoops) this.addHoops(view);
      }
      view.loco?.update(dt, view.root.position);
      this.ragdolls?.afterAnimation(key);
      if (isOfficer(view.look)) {
        if (view.loco && mode === 'anim') this.armed?.pose(p.id, view.root, dt);
        else this.armed?.remove(p.id);
      }
    }
    this.drawn = near.length;
  }

  dispose(): void {
    this.disposed = true;
    for (const id of [...this.views.keys()]) this.remove(id);
    this.capsule.dispose();
  }
}
