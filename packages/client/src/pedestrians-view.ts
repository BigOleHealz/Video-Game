import * as THREE from 'three/webgpu';
import { POLICE_LOOK, ZOMBIE_LOOK, ZOMBIE_LUNGE_TICKS, ZOMBIE_POLICE_BODY, TICK_HZ, zombieBody, type PedSnapshot } from '@game/shared';
import { dropInfectedPose, infect, unposeInfected, poseInfected } from './infected';
import { GAITS, groundIdleClip, Locomotion, type HoopPose } from './locomotion';
import type { AssetLibrary } from './assets';
import type { Ragdolls } from './ragdoll/ragdolls';
import { setCasting, ViewShadowTest } from './shadow-casters';
import { releaseClone } from './release';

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

/**
 * Client-only staff and extras (never on the wire): a negative `look` -1, -2... indexes this. Club Lucero's bouncer
 * (security), valet (suit) and the two in its queue.
 */
export const STAFF_CAST: readonly { model: string; clips: 'rocketbox/female' | 'rocketbox/male' }[] = [
  { model: 'characters/civilian-25', clips: 'rocketbox/male' },
  { model: 'characters/civilian-9', clips: 'rocketbox/male' },
  { model: 'characters/civilian-24', clips: 'rocketbox/female' },
  { model: 'characters/civilian-17', clips: 'rocketbox/male' },
];

/** Officers wear a POLICE_LOOK body and carry a gun; the infected (ZOMBIE_LOOK and up) are neither. */
const isOfficer = (look: number): boolean => look >= POLICE_LOOK && look < ZOMBIE_LOOK;
const isInfected = (look: number): boolean => look >= ZOMBIE_LOOK;

/** Metres round a person kept in view for their shadow: a body's height plus a long evening shadow. */
const SHADOW_MARGIN = 6;

interface View {
  root: THREE.Group;
  loco: Locomotion | null;
  look: number;
  loading: boolean;
  /** The clip set this body plays (rocketbox/female or rocketbox/male). */
  clips: string;
  /** The basketball clips have been asked for. */
  hoops?: boolean;
  /** An infected body's state: its crawl clips (once loaded), how far into a lunge it is, and a per-body offset for its sway. */
  infected?: { seed: number; lunge: number; lastX?: number; lastZ?: number; crawl: { mixer: THREE.AnimationMixer; moving: THREE.AnimationAction; idle: THREE.AnimationAction } | null; clock: number };
  /** The body's shadow-casting meshes, whose shadows go off out of view when `offscreenShadows` is false. */
  casters: THREE.Object3D[];
  /** The loaded body (unset while loading, or for a dev capsule). */
  model?: THREE.Object3D;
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
  private shadowTest = new ViewShadowTest();
  drawn = 0;
  private disposed = false;
  /** Puts a sidearm in officers' hands (the players' gun poser); removed with the officer. */
  armed?: { pose(id: number, avatar: THREE.Object3D, dt: number): void; remove(id: number): void };
  /** What a court regular does with the basketball (Hoops.poseFor); their basketball clips load the first time it's asked. */
  hoop?: (id: number) => HoopPose | null;
  /** How far a dunking regular is drawn off where they stand (up to the rim and back), or null. */
  lift?: (id: number, at: { x: number; z: number }) => { x: number; y: number; z: number } | null;
  private hoopsSets = new Map<string, Promise<Map<string, THREE.AnimationClip> | null>>();
  ragdolls?: Ragdolls;
  /** Full gore: a crawling zombie has really lost its legs below the knee (stumps and all). */
  legless = false;

  constructor(
    private assets: AssetLibrary | null,
    private placeholderMaterial: THREE.Material,
    private limit: number,
    private range: number,
    private castSize = PED_CAST.length,
    private lod = 0,
    /** False (Low): people out of view cast no shadow. */
    private offscreenShadows = true,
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
    // Compiling builds the pipelines but uploads no buffers or textures: those wait for a body's first drawn frame,
    // which for a rare look (or a traffic driver, who shares the cast) can be minutes in, as a hitch and as GPU memory
    // that seems to grow. Draw the cast once, far under the world, so every body is on the GPU from the start.
    if (!this.disposed) {
      holder.position.y = -1000;
      scene.add(holder);
      await framesDrawn(renderer, 2);
      scene.remove(holder);
    }
    releaseClone(holder);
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

  /** Whether infected bodies cast sun shadows (off on Low). */
  infectedShadows = true;
  private zombieSets = new Map<string, Promise<Map<string, THREE.AnimationClip> | null>>();

  /** The crawl clips for a body's skeleton (loaded the first time an infected body is drawn, so a normal game never fetches them). */
  private zombieClips(id: string): Promise<Map<string, THREE.AnimationClip> | null> {
    let p = this.zombieSets.get(id);
    if (!p) {
      p = (this.assets?.clipSet(`${id}-zombie`) ?? Promise.resolve(null)).then((set) => (set?.clips.has('crawl') && set.clips.has('crawlIdle') ? set.clips : null)).catch(() => null);
      this.zombieSets.set(id, p);
    }
    return p;
  }

  private create(id: number, look: number): View {
    const root = new THREE.Group();
    // The infected wear the body the server names (the bitten person's own: a street body, or an officer's), sickly and tinted.
    const body = isInfected(look) ? zombieBody(look) : -1;
    const cast = isInfected(look)
      ? body >= ZOMBIE_POLICE_BODY ? POLICE_CAST[(body - ZOMBIE_POLICE_BODY) % POLICE_CAST.length]! : PED_CAST[body % this.castSize]!
      : isOfficer(look) ? POLICE_CAST[(look - POLICE_LOOK) % POLICE_CAST.length]! : look < 0 ? STAFF_CAST[(-look - 1) % STAFF_CAST.length]! : PED_CAST[look % this.castSize]!;
    const view: View = { root, loco: null, look, loading: true, clips: cast.clips, casters: [] };
    this.views.set(id, view);
    this.group.add(root);
    if (this.assets?.has(cast.model)) {
      void Promise.all([this.assets.instantiate(cast.model, this.lod), this.clips(cast.clips)])
        .then(([model, set]) => {
          if (this.views.get(id) !== view) return;
          model.traverse((o) => { o.castShadow = true; });
          view.model = model;
          if (isInfected(look)) this.infectView(id, view, model);
          model.traverse((o) => { if ((o as THREE.Mesh).isMesh && o.castShadow) view.casters.push(o); });
          root.add(model);
          if (set) view.loco = new Locomotion(model, set.clips.clips, set.info);
        })
        .catch((e: unknown) => console.warn('pedestrian failed to load', e))
        .finally(() => { view.loading = false; });
    } else {
      const mesh = new THREE.Mesh(this.capsule, this.placeholderMaterial);
      mesh.castShadow = true;
      view.casters.push(mesh);
      root.add(mesh);
      view.loading = false;
    }
    return view;
  }

  /** Gives a drawn body the infected skin, pose and crawl clips (a new zombie, or someone bitten who rises as one). */
  private infectView(id: number, view: View, model: THREE.Object3D): void {
    infect(model);
    // Infected on Low cast no shadows: a horde of them would double the shadow pass.
    if (!this.infectedShadows) {
      model.traverse((o) => { o.castShadow = false; });
      view.casters.length = 0;
    }
    view.infected = { seed: id % 7, lunge: 0, crawl: null, clock: 0 };
    void this.zombieClips(view.clips).then((set) => {
      const inf = view.infected;
      if (!set || !inf || this.views.get(id) !== view) return;
      const mixer = new THREE.AnimationMixer(model);
      const moving = mixer.clipAction(set.get('crawl')!);
      const idle = mixer.clipAction(groundIdleClip(set.get('crawlIdle')!, set.get('crawl')!));
      inf.crawl = { mixer, moving, idle };
    });
  }

  /**
   * Someone drawn as a person (a pedestrian or an officer) now has an infected look: they were bitten and rise as one of
   * the infected. The body they wear is kept, clothes and all, and turned in place; one still loading is drawn afresh.
   */
  private turn(id: number, view: View, look: number): View {
    if (!view.model) {
      this.remove(id);
      return this.create(id, look);
    }
    if (isOfficer(view.look)) this.armed?.remove(id);
    view.look = look;
    this.infectView(id, view, view.model);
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
    view.infected?.crawl?.mixer.stopAllAction();
    view.loco?.dispose();
    this.ragdolls?.forget(`n${id}`);
    releaseClone(view.root);
    this.views.delete(id);
  }

  /**
   * `tick` is the server tick the people are drawn at, to match deaths with the shots and blasts that caused them.
   * `crouched` picks the people who crouch (bank hostages); they crouch down and stand back up with the clips.
   */
  update(peds: readonly PedSnapshot[], camera: THREE.Camera, dt: number, tick = 0, crouched?: (id: number) => boolean): void {
    camera.getWorldPosition(this.camPos);
    if (!this.offscreenShadows) this.shadowTest.setCamera(camera);
    const near = peds
      .map((p) => ({ p, d: Math.hypot(p.x - this.camPos.x, p.z - this.camPos.z) }))
      .filter((e) => e.d < this.range)
      .sort((a, b) => a.d - b.d)
      .slice(0, this.limit);
    const keep = new Set(near.map((e) => e.p.id));
    for (const id of [...this.views.keys()]) if (!keep.has(id)) this.remove(id);
    for (const { p } of near) {
      let view = this.views.get(p.id) ?? this.create(p.id, p.look);
      if (isInfected(p.look) && !isInfected(view.look)) view = this.turn(p.id, view, p.look);
      view.root.position.set(p.x, p.y, p.z);
      view.root.rotation.set(0, p.yaw, 0);
      if (!this.offscreenShadows) setCasting(view.casters, this.shadowTest.inView(view.root.position, SHADOW_MARGIN));
      const key = `n${p.id}`;
      const mode = this.ragdolls
        ? this.ragdolls.track(key, view.root, { id: p.id, x: p.x, y: p.y, z: p.z, yaw: p.yaw, alive: p.health > 0, down: p.down, tick }, dt, () => view.loco?.getUp() ?? null)
        : p.health <= 0 ? 'limp' : 'anim';
      if (this.legless && p.crawl) {
        this.ragdolls?.sever(key, 'Lcalf', true);
        this.ragdolls?.sever(key, 'Rcalf', true);
      }
      if (mode === 'limp') {
        if (!this.ragdolls) {
          // No ragdolls: lie on the back, pivoting about the feet.
          view.root.rotation.set(-Math.PI / 2, p.yaw, 0, 'YXZ');
          view.root.position.y = p.y + 0.12;
        }
        view.loco?.reset();
        if (view.infected) dropInfectedPose(view.root);
        if (isOfficer(view.look)) this.armed?.remove(p.id);
        continue;
      }
      if (view.loco) {
        view.loco.crouch = (crouched?.(p.id) ?? false) || !!p.cower;
        view.loco.hoop = this.hoop?.(p.id) ?? null;
        if (view.loco.hoop && !view.loco.hasHoops) this.addHoops(view);
        const lift = view.loco.hoop?.dunk != null ? this.lift?.(p.id, view.root.position) : null;
        if (lift) view.root.position.set(p.x + lift.x, p.y + lift.y, p.z + lift.z);
      }
      const inf = view.infected;
      // Last frame's infected pose comes off before the clips run again (see unposeInfected).
      if (inf) unposeInfected(view.root);
      if (inf && p.crawl && inf.crawl) {
        // A zombie with its legs gone drags itself along: the crawl clips replace the walk.
        const moving = p.running || Math.hypot(view.root.position.x - (inf.lastX ?? p.x), view.root.position.z - (inf.lastZ ?? p.z)) > 0.001;
        inf.lastX = view.root.position.x;
        inf.lastZ = view.root.position.z;
        inf.crawl.moving.play().setEffectiveWeight(moving ? 1 : 0);
        inf.crawl.idle.play().setEffectiveWeight(moving ? 0 : 1);
        inf.crawl.mixer.update(dt);
      } else {
        view.loco?.update(dt, view.root.position);
      }
      this.ragdolls?.afterAnimation(key);
      if (inf && !(p.crawl && inf.crawl)) {
        inf.clock += dt;
        // The server flags a bite from the moment the lunge starts until it lands; ease in over that, and snap back after.
        const lunging = !!p.bite;
        inf.lunge = lunging ? Math.min(1, inf.lunge + dt / (ZOMBIE_LUNGE_TICKS / TICK_HZ)) : Math.max(0, inf.lunge - dt * 6);
        poseInfected(view.root, { yaw: p.yaw, time: inf.clock, seed: inf.seed, lunge: inf.lunge, running: p.running });
      }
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

/**
 * Resolves once the game loop has drawn `n` more frames. Counted by the renderer, not by
 * animation frames: under a software GPU one frame can take seconds. A hidden tab draws
 * nothing, so this waits until it is shown.
 */
export function framesDrawn(renderer: THREE.WebGPURenderer, n: number): Promise<void> {
  const until = renderer.info.frame + n;
  return new Promise((resolve) => {
    const check = (): void => { if (renderer.info.frame >= until) resolve(); else requestAnimationFrame(check); };
    requestAnimationFrame(check);
  });
}
