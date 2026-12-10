import * as THREE from 'three/webgpu';
import { carcassBites, carcassLeft, isManatee, manateeStroke, MarinePhase, marineScale, Species, SPECIES, TICK_DT, WATER_LEVEL, type MarineSnapshot } from '@game/shared';
import type { AssetLibrary } from '../assets';
import { MANATEE_MODEL, Manatees, type ManateePose } from './manatee';
import { releaseClone } from '../release';
import type { Hurry } from '../deferred-builds';
import { framesDrawn } from '../pedestrians-view';
import { newMount, type Mount } from '../speargun';
import { gatorPose, rollAngle, rollEffort, type GatorPose } from './gator-pose';

/**
 * Sea life as drawn: the great white shark and common dolphin models with their swim clips, and
 * the manatees and their calves in one instanced draw (manatee.ts). The server sends where each animal is and what
 * it's doing; this picks the nearest few for the quality tier, poses them, times their strokes to their speed (a
 * manatee's to the same stroke-and-glide rhythm the server swims it by), dips a grazing manatee's head, opens a
 * shark's jaws for a bite, rolls the dead belly up, and puts blood in the water. A floating body the sharks feed on
 * shrinks by each chunk the server says was torn off it, jerks in the jaws of the shark tearing at it, and is gone
 * when nothing is left.
 */

export const SHARK_MODEL = 'great-white-shark';
export const DOLPHIN_MODEL = 'common-dolphin';
export const HAMMERHEAD_MODEL = 'hammerhead-shark';
/** Sawgrass Island's alligator (tools/assets/src/make-alligator.ts): 1 m long, nose to -Z, centred, with its own small skeleton. */
export const ALLIGATOR_MODEL = 'glades/alligator';

interface Look {
  model: string;
  /** The model's length along its body axis, in its own units. */
  length: number;
  /** Turns the model so its nose points down -Z. */
  yaw: number;
  /** Lifts the model so the body's axis passes through the root. */
  lift: number;
  /** The swim clip, and the stroke rate's reference speed (m/s). */
  swim: string;
  pace: number;
  /** Plays only these frames of the swim clip (at `fps`), whole tail beats, so it loops without a hitch. */
  loop?: { from: number; to: number; fps: number };
}

// (Not the alligator: it lives far up at Sawgrass Island and warms when one is first in range, like the rest.)
const ALL_SPECIES: readonly Species[] = [Species.Shark, Species.Dolphin, Species.Manatee, Species.ManateeCalf, Species.Hammerhead];

const LOOKS: Partial<Record<Species, Look>> = {
  // Nose at +Z in the file (the pectoral fins are ahead of the dorsal), so turned half round.
  [Species.Shark]: { model: SHARK_MODEL, length: 2.49, yaw: Math.PI, lift: -0.6, swim: 'Swim', pace: 1.3 },
  // Nose at +X in the file.
  [Species.Dolphin]: { model: DOLPHIN_MODEL, length: 11.97, yaw: Math.PI / 2, lift: -4.15, swim: 'dolphinRig|Take 001|BaseLayer', pace: 3.2 },
  // Nose at +X in the file. Its 40 s swim is a steady 1.8 s tail beat: 22 beats loop clean.
  [Species.Hammerhead]: { model: HAMMERHEAD_MODEL, length: 11.33, yaw: Math.PI / 2, lift: -3.0, swim: 'Swim', pace: 1.2, loop: { from: 0, to: 990, fps: 25 } },
  // No clips: its tail, jaw and neck are posed here from what it's doing (poseGator).
  [Species.Alligator]: { model: ALLIGATOR_MODEL, length: 1, yaw: 0, lift: 0, swim: '', pace: 1.2 },
};

/** An alligator's bones, posed in code. */
interface GatorBones {
  jaw: THREE.Object3D | null;
  neck: THREE.Object3D | null;
  tail: THREE.Object3D[];
  /** Front left, front right, hind left, hind right (missing from a model built before they were added). */
  legs: (THREE.Object3D | null)[];
}

/** What an alligator's view eases between frames: the roll drawn, the legs' tuck, the tail's bend, the lunge's rise. */
interface GatorState {
  spin: number;
  tuck: number;
  bend: number;
  rise: number;
  pitch: number;
  /** Seconds to the next burst of white water (or bubbles) while it rolls. */
  churn: number;
  pose: GatorPose | null;
}

/** Where a gator's teeth close on what it holds, in its model's units from the neck joint (1 m model: the hinge is at z -0.344, the snout's tip at -0.5). */
const GATOR_BITE_AT = new THREE.Vector3(0, -0.012, -0.22);
const TAU = Math.PI * 2;

export interface SeaLifeOptions {
  /** Most animals drawn at once (manatees aside), and how far from the camera (m). */
  count: number;
  /** Most manatees and calves drawn at once: they're one instanced draw however many, so a group shows whole. */
  manatees?: number;
  range: number;
  /** Model LOD to load (dolphins have a lighter LOD1). */
  lod: number;
}

/** A shot body leaks blood for this many seconds, a puff every BLEED_EVERY (the cloud pool is shared and capped, so this stays cheap). */
const BLEED_SECONDS = 14;
const BLEED_EVERY = 0.5;

interface View {
  id: number;
  species: Species;
  root: THREE.Group;
  /** Holds the model, turned and lifted to the animal's frame. */
  body: THREE.Group;
  mixer: THREE.AnimationMixer | null;
  swim: THREE.AnimationAction | null;
  bite: THREE.AnimationAction | null;
  /** Drawn by the instanced herd (manatees, and a stand-in for a missing model) rather than a model of its own. */
  herd: boolean;
  loading: boolean;
  /** Smoothed speed from the drawn positions (m/s), and the last position. */
  speed: number;
  last: THREE.Vector3 | null;
  phase: MarinePhase;
  /** Belly-up roll of the dead, and the jaws' open amount. */
  roll: number;
  jaw: number;
  stroke: number;
  /** A grazing manatee's head dip (0..1), eased. */
  nod: number;
  /** The nostrils were out of the water last frame. */
  surfaced: boolean;
  /** A frenzied shark: lunging now, and seconds to its next splash at the surface. */
  lunging: boolean;
  churn: number;
  /** Seconds since it died, while a shot or speared body leaks blood into the water (-1 when alive). */
  bleed: number;
  /** Seconds to the next puff of that leak. */
  bleedNext: number;
  /** Seconds since a charging shark was parried and jerked away (big while it isn't flinching). */
  flinch: number;
  /** The body's matrix for spears stuck in it. */
  mount: Mount;
  /** A floating body: chunks torn off it as last seen (-1 before the first look), and its drawn length and girth (1 whole). */
  bites: number;
  lengthK: number;
  girthK: number;
  /** A frenzied shark closing on a floating body: jaws wide. */
  gape: boolean;
  /** Seconds since a shark started tearing at a body (big while it isn't). */
  tear: number;
  /** An alligator's bones, once its model is in, and what its pose eases. */
  gator: GatorBones | null;
  gs: GatorState;
  /** Seconds since its phase last changed. */
  age: number;
}

/** A chunk torn off a floating body, for the effects (sea-gore drawTear). */
export interface TearEvent {
  id: number;
  species: Species;
  /** Where it tore: the jaws of the shark that took it. */
  x: number;
  y: number;
  z: number;
  /** Chunks torn off in this go (more than one when frames were missed), and whether that was the last of the body. */
  count: number;
  last: boolean;
}

/** How long a parried shark's jerk lasts (s), a little more than the server's flinch so the last shudder isn't cut off. */
export const FLINCH_SHOWN = 0.9;

const FORWARD = new THREE.Vector3();
const JAWS = new THREE.Vector3();
/** How far the jaws of a shark running at a body open, from its centre (m). */
const GAPE_RANGE = 4;
/** An eaten body at its smallest drawn size (length and girth) just before its last chunk goes. */
const EATEN_LENGTH = 0.38;
const EATEN_GIRTH = 0.62;
const UNIT = new THREE.Vector3(1, 1, 1);
const GRIP = { p: new THREE.Vector3(), q: new THREE.Quaternion(), s: new THREE.Vector3(), at: new THREE.Vector3() };
const BODY = new THREE.Matrix4();
const SIZE = new THREE.Matrix4();
const POSE: ManateePose = { matrix: new THREE.Matrix4(), stroke: 0, effort: 0, nod: 0, seed: 0 };

/** 0..1 from an animal's id, stable everywhere. */
function seedOf(id: number): number {
  return ((Math.imul(id + 0x51ed, 0x2c1b3c6d) >>> 8) % 1000) / 1000;
}

export class SeaLife {
  readonly group = new THREE.Group();
  private views = new Map<number, View>();
  private clips = new Map<string, Promise<THREE.AnimationClip[]>>();
  private cuts = new WeakMap<THREE.AnimationClip, THREE.AnimationClip>();
  private camPos = new THREE.Vector3();
  private disposed = false;
  private readonly warmed = new Set<Species>();
  /** Where each warm-up's time went, in ms: the download and decode, the compile (queued behind every other one), the herd. Read by the perf soak. */
  readonly warmTimes: { species: number; loadMs: number; compileMs: number; herdMs: number }[] = [];
  /** Manatees (and stand-ins), in one instanced draw; and the body model's load. */
  private readonly herd: Manatees;
  private body: Promise<void> | null = null;
  /** While upload() draws its frames: updates keep one manatee far under the world in the herd. */
  private herdPinned = false;
  drawn = 0;
  /** Bites seen (for tests), and where blood goes. */
  bites = 0;
  /** Seconds drawn, for the feeding shake. */
  private time = 0;
  onBlood?: (x: number, y: number, z: number, amount: number) => void;
  /** A bite on a swimmer (`amount` 1) or the killing bite (3): the bright cloud, surface stain and spray. */
  onBite?: (x: number, y: number, z: number, amount: number) => void;
  /** A manatee's nostrils broke the surface for a breath (for a splash and a puff). */
  onBreath?: (x: number, z: number, size: number) => void;
  /** An alligator's call: a growl as it lunges or starts its death roll, a hiss as it slides off its bank. */
  onGatorCall?: (at: { x: number; y: number; z: number }, kind: 'growl' | 'hiss') => void;
  /**
   * An alligator in the water: `surge` as it bursts out at someone (white water thrown both ways), `bow` each frame of
   * the lunge (the bow wave off its snout, `size` its speed in m/s, `dt` the frame), `strike` as its jaws slam shut at
   * the surface, `churn` through its roll (white water and blood, `size` how hard), `bubbles` as it takes a body under.
   */
  onGatorWater?: (kind: 'surge' | 'bow' | 'strike' | 'churn' | 'bubbles', x: number, y: number, z: number, yaw: number, size: number, dt: number) => void;
  /** A frenzied shark thrashing at the surface: white water at (x, z), `size` its scale. */
  onChurn?: (x: number, z: number, size: number) => void;
  /** A frenzied shark's jaws snapping through the blood (it takes what floats there). */
  onSnap?: (x: number, y: number, z: number) => void;
  /** A chunk torn off a floating body (pieces and blood where it tore). */
  onTear?: (e: TearEvent) => void;
  /** Chunks seen torn off bodies (for tests). */
  tears = 0;
  /** This frame: the shark tearing at each body (by the body's id), and the floating bodies the sharks can run at. */
  private tearing = new Map<number, MarineSnapshot>();
  private carcasses: MarineSnapshot[] = [];

  constructor(
    private assets: AssetLibrary | null,
    private options: SeaLifeOptions,
  ) {
    this.group.name = 'sea-life';
    this.herd = new Manatees(Math.max(1, (options.manatees ?? options.count) + options.count));
    this.group.add(this.herd.mesh);
  }

  /** Loads the manatee body (once) into the herd; without the asset build the stand-in stays. */
  private loadBody(): Promise<void> {
    if (!this.body) {
      const assets = this.assets;
      this.body = assets?.has(MANATEE_MODEL)
        ? assets
            .gltf(MANATEE_MODEL, this.options.lod)
            .then((g) => {
              if (this.disposed) return;
              let geometry: THREE.BufferGeometry | null = null;
              g.scene.traverse((o) => {
                if (!geometry && (o as THREE.Mesh).isMesh) geometry = (o as THREE.Mesh).geometry;
              });
              if (geometry) this.herd.setBody(geometry);
            })
            .catch((e: unknown) => console.warn('manatee failed to load', e))
        : Promise.resolve();
    }
    return this.body;
  }

  /**
   * Loads the models for `species` (all of them by default) and compiles them against `scene`, so the first shark
   * doesn't hitch. Each species warms once: the manatee is built in code and downloads nothing, so a manatee in range
   * doesn't pull the shark and dolphin models into the first download.
   */
  async warm(renderer: THREE.WebGPURenderer, scene: THREE.Scene, camera: THREE.Camera, species: readonly Species[] = ALL_SPECIES): Promise<void> {
    const todo = species.filter((s) => !this.warmed.has(s));
    if (todo.length === 0) return;
    for (const s of todo) this.warmed.add(s);
    // A manatee and its calf share the herd: one warm-up covers both.
    if (todo.some(isManatee)) for (const s of [Species.Manatee, Species.ManateeCalf]) this.warmed.add(s);
    const assets = this.assets;
    const holder = new THREE.Group();
    const started = performance.now();
    const times = { species: todo.length, loadMs: 0, compileMs: 0, herdMs: 0 };
    this.warmTimes.push(times);
    // The manatee body (built in code from a downloaded model) loads alongside the rest, not after their compile.
    const body = todo.some(isManatee) ? this.loadBody() : null;
    // Every species downloads and decodes at once rather than one after another: on a slow CPU the waits add up to
    // minutes (the soak's warm-up took 150-350 s on CI runners), and the decodes run off the main thread.
    const models = await Promise.all(todo.map(async (s) => {
      const look = LOOKS[s];
      if (!look || !assets?.has(look.model)) return null;
      const [model] = await Promise.all([assets.instantiate(look.model, this.lod(look)).catch(() => null), this.animations(look.model, this.lod(look))]);
      return model;
    }));
    for (const model of models) if (model) holder.add(model);
    holder.traverse((o) => { o.frustumCulled = false; });
    if (this.disposed) return;
    const loaded = performance.now();
    times.loadMs = Math.round(loaded - started);
    await renderer.compileAsync(holder, camera, scene).catch((e: unknown) => console.warn('sea life warm-up failed', e));
    const compiled = performance.now();
    times.compileMs = Math.round(compiled - loaded);
    releaseClone(holder);
    holder.clear();
    if (body) {
      // The herd's pipeline, with the real body and one instance so it has something to compile; drawn for real from
      // the next update.
      await body;
      if (this.disposed) return;
      const shown = this.herd.drawn;
      if (!shown) {
        this.herd.begin();
        this.herd.add({ ...POSE, matrix: POSE.matrix.makeTranslation(0, -1000, 0) });
        this.herd.end();
      }
      await renderer.compileAsync(this.herd.mesh, camera, scene).catch((e: unknown) => console.warn('manatee warm-up failed', e));
      if (!shown && !this.herd.drawn) {
        this.herd.begin();
        this.herd.end();
      }
      times.herdMs = Math.round(performance.now() - compiled);
    }
  }

  /**
   * Draws every species once, far under the world, so its geometry and textures are on the GPU now. `warm()` only
   * compiles (that builds pipelines but uploads nothing), so a species first drawn mid-game uploads then: in the perf
   * soak, a shark or dolphin first in range in lap 2 or 3 read as growth. Only tests that count GPU resources call this.
   */
  async upload(renderer: THREE.WebGPURenderer, scene: THREE.Scene, camera: THREE.Camera, hurry: Hurry = (draw) => draw()): Promise<void> {
    await this.warm(renderer, scene, camera);
    const assets = this.assets;
    if (!assets || this.disposed) return;
    const holder = new THREE.Group();
    const looks = ALL_SPECIES.map((s) => LOOKS[s]).filter((l): l is NonNullable<typeof l> => !!l && assets.has(l.model));
    const models = await Promise.all(looks.map((l) => assets.instantiate(l.model, this.lod(l)).catch(() => null)));
    for (const model of models) if (model) holder.add(model);
    holder.traverse((o) => { o.frustumCulled = false; });
    if (ALL_SPECIES.some(isManatee)) await this.loadBody();
    if (this.disposed) return releaseClone(holder);
    holder.position.y = -1000;
    scene.add(holder);
    this.herdPinned = true;
    this.herd.begin();
    this.herd.add({ ...POSE, matrix: POSE.matrix.makeTranslation(0, -1000, 0) });
    this.herd.end();
    await hurry(() => framesDrawn(renderer, 2));
    // The next update draws the herd as it is (without the pinned one).
    this.herdPinned = false;
    scene.remove(holder);
    releaseClone(holder);
    holder.clear();
  }

  /** `species` has been (or is being) warmed up. */
  isWarm(species: Species): boolean {
    return this.warmed.has(species);
  }

  /** Every species has been warmed up. */
  get allWarm(): boolean {
    return ALL_SPECIES.every((s) => this.warmed.has(s));
  }

  private lod(look: Look): number {
    return look.model === DOLPHIN_MODEL || look.model === ALLIGATOR_MODEL ? this.options.lod : 0;
  }

  private animations(id: string, lod: number): Promise<THREE.AnimationClip[]> {
    let p = this.clips.get(id);
    if (!p) {
      p = (this.assets?.gltf(id, lod) ?? Promise.reject(new Error('no assets'))).then((g) => g.animations).catch(() => []);
      this.clips.set(id, p);
    }
    return p;
  }

  /** A clip cut to whole cycles (once per clip: every animal of the species shares it). */
  private looped(clip: THREE.AnimationClip, loop: { from: number; to: number; fps: number }): THREE.AnimationClip {
    let cut = this.cuts.get(clip);
    if (!cut) {
      cut = THREE.AnimationUtils.subclip(clip, `${clip.name}-loop`, loop.from, loop.to, loop.fps);
      this.cuts.set(clip, cut);
    }
    return cut;
  }

  private create(a: MarineSnapshot): View {
    const root = new THREE.Group();
    const body = new THREE.Group();
    root.add(body);
    root.rotation.order = 'YXZ';
    this.group.add(root);
    const view: View = { id: a.id, species: a.species, root, body, mixer: null, swim: null, bite: null, herd: false, loading: true, speed: 0, last: null, phase: a.phase, roll: 0, jaw: 0, stroke: a.id, nod: 0, surfaced: false, lunging: false, churn: 0, bleed: -1, bleedNext: 0, flinch: 99, mount: newMount(), bites: -1, lengthK: 1, girthK: 1, gape: false, tear: 99, gator: null, gs: { spin: 0, tuck: 0, bend: 0, rise: 0, pitch: 0, churn: 0, pose: null }, age: 0 };
    this.views.set(a.id, view);
    const length = SPECIES[a.species].length * marineScale(a.id);
    const look = LOOKS[a.species];
    if (isManatee(a.species) || !look || !this.assets?.has(look.model)) {
      // Manatees (and a stand-in for a missing model) are drawn by the herd: the root only carries the pose.
      this.group.remove(root);
      view.herd = true;
      view.loading = false;
      void this.loadBody();
      return view;
    }
    const lod = this.lod(look);
    void Promise.all([this.assets.instantiate(look.model, lod), this.animations(look.model, lod)])
      .then(([model, clips]) => {
        if (this.views.get(a.id) !== view) {
          releaseClone(model);
          return;
        }
        const k = length / look.length;
        model.scale.setScalar(k);
        model.position.y = look.lift * k;
        model.rotation.y = look.yaw;
        model.traverse((o) => {
          o.castShadow = false;
          // Bones swing the mesh well outside its bind-pose bounds.
          o.frustumCulled = false;
        });
        body.add(model);
        if (a.species === Species.Alligator) {
          view.gator = { jaw: model.getObjectByName('jaw') ?? null, neck: model.getObjectByName('neck') ?? null, tail: [1, 2, 3, 4].map((k) => model.getObjectByName(`tail${k}`)).filter((b): b is THREE.Object3D => !!b), legs: ['legFL', 'legFR', 'legHL', 'legHR'].map((n) => model.getObjectByName(n) ?? null) };
          return;
        }
        view.mixer = new THREE.AnimationMixer(model);
        let swim = clips.find((c) => c.name === look.swim) ?? clips[0];
        if (swim && look.loop) swim = this.looped(swim, look.loop);
        if (swim) {
          view.swim = view.mixer.clipAction(swim);
          view.swim.time = (a.id * 0.37) % swim.duration;
          view.swim.play();
        }
        const bite = clips.find((c) => c.name === 'Bite');
        if (bite) {
          // A single held pose: blended in by weight.
          view.bite = view.mixer.clipAction(bite);
          view.bite.setEffectiveWeight(0);
          view.bite.play();
        }
      })
      .catch((e: unknown) => console.warn('sea life failed to load', e))
      .finally(() => { view.loading = false; });
    return view;
  }

  private remove(id: number): void {
    const view = this.views.get(id);
    if (!view) return;
    this.group.remove(view.root);
    view.mixer?.stopAllAction();
    view.mixer?.uncacheRoot(view.mixer.getRoot());
    releaseClone(view.root);
    this.views.delete(id);
  }

  /** `tick` is the (fractional) tick being drawn, which times the manatees' strokes as the server does. */
  update(animals: readonly MarineSnapshot[], camera: THREE.Camera, dt: number, tick?: number): void {
    camera.getWorldPosition(this.camPos);
    this.time += dt;
    const seconds = tick !== undefined ? tick * TICK_DT : this.time;
    const inRange = animals
      .map((a) => ({ a, d: Math.hypot(a.x - this.camPos.x, a.y - this.camPos.y, a.z - this.camPos.z) }))
      .filter((e) => e.d < this.options.range)
      .sort((x, y) => x.d - y.d);
    const near = [
      ...inRange.filter((e) => !isManatee(e.a.species)).slice(0, this.options.count),
      ...inRange.filter((e) => isManatee(e.a.species)).slice(0, this.options.manatees ?? this.options.count),
    ];
    this.tearing.clear();
    this.carcasses.length = 0;
    for (const { a } of near) {
      if (a.phase === MarinePhase.Tear && a.target) this.tearing.set(a.target, a);
      else if (a.phase === MarinePhase.Dead && a.target < carcassBites(a.species)) this.carcasses.push(a);
    }
    const keep = new Set(near.map((e) => e.a.id));
    for (const id of [...this.views.keys()]) if (!keep.has(id)) this.remove(id);
    this.herd.begin();
    for (const { a } of near) {
      const view = this.views.get(a.id) ?? this.create(a);
      this.pose(view, a, dt, seconds);
    }
    // upload(): one manatee far under the world while its frames draw, so the herd's body goes on the GPU.
    if (this.herdPinned) this.herd.add({ ...POSE, matrix: POSE.matrix.makeTranslation(0, -1000, 0) });
    this.herd.end();
    this.drawn = near.length;
  }

  /** The matrix spears stuck in animal `id` ride, or null while it isn't drawn. */
  mount(id: number): Mount | null {
    const v = this.views.get(id);
    return v?.mount.live ? v.mount : null;
  }

  private pose(v: View, a: MarineSnapshot, dt: number, seconds: number): void {
    this.poseBody(v, a, dt, seconds);
    v.mount.live = v.root.visible;
    if (v.mount.live) v.mount.matrix.compose(v.root.position, v.root.quaternion, UNIT);
  }

  private poseBody(v: View, a: MarineSnapshot, dt: number, seconds: number): void {
    const p = v.root.position;
    p.set(a.x, a.y, a.z);
    if (v.last && dt > 0) {
      const moved = v.last.distanceTo(p) / dt;
      // A jump (a respawn, or one brought in out of sight) isn't speed.
      if (moved < 30) v.speed += (moved - v.speed) * Math.min(1, dt * 4);
      v.last.copy(p);
    } else v.last = p.clone();
    // Blood in the water: a bite, and more when it kills and holds on.
    if (a.phase !== v.phase) {
      v.age = 0;
      if (a.species === Species.Alligator) {
        if (a.phase === MarinePhase.Charge || a.phase === MarinePhase.Feed) this.onGatorCall?.(a, 'growl');
        else if (a.phase === MarinePhase.Retreat && v.phase === MarinePhase.Bask) this.onGatorCall?.(a, 'hiss');
        const m = this.mouth(a, FORWARD);
        // Out of the water at them in a burst of spray; then the jaws slam shut on them in a gout of white water.
        if (a.phase === MarinePhase.Charge && a.y > WATER_LEVEL - 0.6) this.onGatorWater?.('surge', m.x, WATER_LEVEL, m.z, a.yaw, 1, 0);
        if (a.phase === MarinePhase.Bite || (a.phase === MarinePhase.Feed && v.phase !== MarinePhase.Bite)) this.onGatorWater?.('strike', m.x, WATER_LEVEL, m.z, a.yaw, 1, 0);
      }
      // A bite, and a bigger bloom when it kills and holds on (a kill's Bite may pass between two frames: then Feed makes both).
      if (a.phase === MarinePhase.Bite) this.bite(a, 1);
      // (An alligator's roll keeps the blood coming as it churns: a smaller first gout than a shark's kill.)
      if (a.phase === MarinePhase.Feed) this.bite(a, a.species === Species.Alligator ? 1.5 : v.phase === MarinePhase.Bite ? 3 : 4);
      if (a.phase === MarinePhase.Tear) {
        // Jaws shut in a floating body: a gout of blood and white water as it starts to shake.
        v.tear = 0;
        this.bite(a, 1.2);
        v.churn = 0.4;
        this.onChurn?.(a.x - Math.sin(a.yaw) * 1.6, a.z - Math.cos(a.yaw) * 1.6, 0.6);
      }
      if (a.phase === MarinePhase.Flinch) {
        // The spear lands: it jerks away in a burst of blood and spray.
        v.flinch = 0;
        this.bite(a, 1);
        this.onChurn?.(a.x, a.z, 1.4);
      }
      if (a.phase === MarinePhase.Dead) {
        // A body that was shot or speared, not blown apart: a thick cloud where it died, then it keeps bleeding.
        v.bleed = 0;
        v.bleedNext = BLEED_EVERY;
        this.onBlood?.(a.x, Math.min(a.y, WATER_LEVEL - 0.12), a.z, 1.6);
      } else v.bleed = -1;
      v.phase = a.phase;
    }
    v.age += dt;
    if (v.bleed >= 0 && v.bleed < BLEED_SECONDS) {
      v.bleed += dt;
      v.bleedNext -= dt;
      if (v.bleedNext <= 0) {
        v.bleedNext += BLEED_EVERY;
        this.onBlood?.(a.x, Math.min(a.y, WATER_LEVEL - 0.12), a.z, 0.7 * (1 - v.bleed / BLEED_SECONDS) + 0.1);
      }
    }
    const dead = a.phase === MarinePhase.Dead;
    if (dead) this.eaten(v, a);
    else if (v.bites >= 0) {
      v.bites = -1;
      v.lengthK = v.girthK = 1;
      v.body.scale.set(1, 1, 1);
    }
    // Blown apart, or eaten to the last: nothing left to draw (sea-gore throws the pieces).
    v.root.visible = a.phase !== MarinePhase.Burst && !(dead && a.target >= carcassBites(a.species));
    if (!v.root.visible) return;
    v.roll += ((dead ? Math.PI : 0) - v.roll) * Math.min(1, dt * (dead ? 0.6 : 3));
    // Body: heading, nose up or down, a little bank into turns (from the yaw rate), belly up when dead.
    v.root.rotation.set(a.pitch * (dead ? 0 : 1), a.yaw, v.roll, 'YXZ');
    // A shark that has a kill shakes it hard side to side (the body in its jaws goes with the head); an alligator rolls.
    if (a.species === Species.Alligator) this.gatorBody(v, a, dt);
    else if (a.phase === MarinePhase.Feed) {
      v.root.rotation.y += Math.sin(this.time * 13 + a.id) * 0.38;
      v.root.rotation.z += Math.sin(this.time * 9.5 + a.id) * 0.22;
    }
    // Tearing at a body: the head thrown hard side to side and the body rolling with it, sawing a chunk loose.
    if (a.phase === MarinePhase.Tear) {
      v.tear += dt;
      const ramp = Math.min(1, v.tear * 4);
      v.root.rotation.y += Math.sin(this.time * 15 + a.id) * 0.42 * ramp;
      v.root.rotation.z += Math.sin(this.time * 11 + a.id) * 0.4 * ramp;
      v.churn -= dt;
      if (v.churn <= 0) {
        // A burst of white water now and then as its head breaks the surface (not a constant boil).
        v.churn = 0.55;
        const m = this.mouth(a, FORWARD);
        this.onChurn?.(m.x, m.z, 0.4);
      }
    } else v.tear = 99;
    if (dead) this.tugged(v, a, dt);
    if (a.phase === MarinePhase.Flinch) {
      v.flinch += dt;
      // A hard snap (nose flung up, head and tail thrown to one side), then a shudder dying away as it veers off.
      const snap = Math.exp(-v.flinch * 7);
      const shudder = Math.max(0, 1 - v.flinch / FLINCH_SHOWN);
      const side = a.id % 2 ? 1 : -1;
      v.root.rotation.x += 0.5 * snap;
      v.root.rotation.y += side * 0.6 * snap + Math.sin(v.flinch * 32) * 0.3 * shudder;
      v.root.rotation.z += side * 0.7 * snap + Math.sin(v.flinch * 24) * 0.4 * shudder;
    } else v.flinch = 99;
    if (a.phase === MarinePhase.Frenzy) this.frenzy(v, a, dt);
    else v.lunging = false;
    const look = LOOKS[a.species];
    const pace = look?.pace ?? SPECIES[a.species].speed;
    const effort = Math.max(0, Math.min(1, v.speed / (pace * 2)));
    const feeding = a.phase === MarinePhase.Feed || a.phase === MarinePhase.Tear || v.lunging;
    const flinching = a.phase === MarinePhase.Flinch;
    if (v.gator) this.poseGator(v, v.gator, dt);
    else if (v.mixer) {
      if (v.swim) {
        // Strokes follow speed; a feeding shark thrashes; a leaping dolphin glides; the dead are still.
        const rate = dead ? 0 : feeding || flinching || a.phase === MarinePhase.Frenzy ? 2.6 : a.phase === MarinePhase.Leap ? 0.35 : Math.max(0.5, Math.min(2.6, v.speed / pace));
        v.swim.timeScale = rate;
      }
      if (v.bite) {
        // Snapping open and shut through a lunge.
        const snapping = v.lunging && Math.sin(this.time * 9 + a.id) > 0;
        const open = (a.phase === MarinePhase.Charge && v.speed > 4) || snapping || flinching || (v.gape && a.phase === MarinePhase.Frenzy) ? 1 : 0;
        const shut = a.phase === MarinePhase.Bite || (feeding && !snapping);
        v.jaw += ((shut ? 0.35 : open) - v.jaw) * Math.min(1, dt * 10);
        v.bite.setEffectiveWeight(v.jaw);
      }
      v.mixer.update(dt);
    } else if (v.herd) this.drawHerd(v, a, dt, seconds, effort);
  }

  /**
   * An alligator's body as a whole (gator-pose.ts): the lunge's rise out of the water, nose up; the death roll, in bursts
   * that stop on whole turns (and, if the hold ends mid-turn, carried on round to the nearest one rather than snapped
   * back); and the water it throws about: a bow wave through the lunge, white water and blood as it rolls at the
   * surface, bubbles as it takes a body down.
   */
  private gatorBody(v: View, a: MarineSnapshot, dt: number): void {
    const g = v.gs;
    const side = a.id % 2 ? 1 : -1;
    const afloat = a.phase !== MarinePhase.Bask && a.y > WATER_LEVEL - 0.4;
    const pace = LOOKS[Species.Alligator]!.pace;
    g.pose = gatorPose(a.phase, v.age, Math.max(0, Math.min(1, v.speed / (pace * 2))), side, afloat, this.time, a.id);
    const length = SPECIES[Species.Alligator].length * marineScale(a.id);
    const feeding = a.phase === MarinePhase.Feed;
    if (feeding) g.spin = side * rollAngle(v.age);
    else if (g.spin !== 0) {
      // On round to the nearest whole turn, then square.
      const square = Math.round(g.spin / TAU) * TAU;
      g.spin += (square - g.spin) * Math.min(1, dt * 6);
      if (Math.abs(square - g.spin) < 0.01) g.spin = 0;
    }
    const k = Math.min(1, dt * (a.phase === MarinePhase.Charge ? 14 : 4));
    g.rise += (g.pose.rise - g.rise) * k;
    g.pitch += (g.pose.pitch - g.pitch) * k;
    v.root.position.y += g.rise * length;
    v.root.rotation.x += g.pitch;
    v.root.rotation.z += g.spin;
    const m = this.mouth(a, FORWARD);
    if (a.phase === MarinePhase.Charge && afloat) this.onGatorWater?.('bow', m.x, WATER_LEVEL, m.z, a.yaw, v.speed, dt);
    if (!feeding) {
      g.churn = 0;
      return;
    }
    g.churn -= dt;
    if (g.churn > 0) return;
    const effort = rollEffort(v.age);
    if (a.y < WATER_LEVEL - 0.45) {
      // Under with it: a stream of bubbles where it went down.
      g.churn = 0.25;
      this.onGatorWater?.('bubbles', a.x, a.y, a.z, a.yaw, 3, 0);
      return;
    }
    // Rolling at the surface: bursts of white water, flank and tail breaking it in turn, and the blood with them.
    g.churn = effort > 0.15 ? 0.14 : 0.45;
    const along = (Math.random() - 0.3) * length * 0.5;
    this.onGatorWater?.('churn', a.x - Math.sin(a.yaw) * along, WATER_LEVEL, a.z - Math.cos(a.yaw) * along, a.yaw, 0.5 + 0.7 * effort, 0);
  }

  /**
   * An alligator's bones from the pose its body set this frame (gator-pose.ts): the jaws, the neck swung and raised, the
   * tail's sweep and bend, the legs folded flat along its sides as it swims and rolls.
   */
  private poseGator(v: View, bones: GatorBones, dt: number): void {
    const g = v.gs;
    const pose = g.pose;
    if (!pose) return;
    v.stroke += dt * pose.stroke;
    const snap = pose.jawRate > 10;
    g.bend += (pose.tailBend - g.bend) * Math.min(1, dt * 5);
    g.tuck += (pose.tuck - g.tuck) * Math.min(1, dt * (snap ? 10 : 3));
    bones.tail.forEach((b, k) => {
      b.rotation.y = g.bend * (0.8 + 0.2 * k) + pose.sweep * Math.sin(v.stroke - k * 0.95) * (0.6 + k * 0.25);
      // Floating, the tail rides up to lie along the surface; on the mud it rests as modelled.
      b.rotation.x += ((pose.tuck > 0 && pose.sweep < 0.5 ? -0.05 : 0) - b.rotation.x) * Math.min(1, dt * 3);
    });
    v.jaw += (pose.gape - v.jaw) * Math.min(1, dt * pose.jawRate);
    if (bones.jaw) bones.jaw.rotation.x = -v.jaw;
    if (bones.neck) {
      // The head swings a little against the tail's sweep; struck and rolling, it's flung hard to one side.
      const yaw = pose.neckYaw - pose.sweep * 0.35 * Math.sin(v.stroke + 0.6);
      bones.neck.rotation.y += (yaw - bones.neck.rotation.y) * Math.min(1, dt * (snap ? 24 : 6));
      bones.neck.rotation.x += (pose.neckPitch - bones.neck.rotation.x) * Math.min(1, dt * 8);
    }
    // Legs folded back and up against the flanks (left legs turn one way, right the other).
    bones.legs.forEach((b, k) => {
      if (!b) return;
      const s = k % 2 ? -1 : 1;
      b.rotation.set(0, s * 1.25 * g.tuck, -s * 0.35 * g.tuck);
    });
  }

  /** A manatee (or stand-in) into the herd: its tail stroke, head dip and body frame, and a splash when it breathes. */
  private drawHerd(v: View, a: MarineSnapshot, dt: number, seconds: number, effort: number): void {
    const dead = a.phase === MarinePhase.Dead;
    const calf = a.species === Species.ManateeCalf;
    let stroke = effort;
    if (isManatee(a.species)) {
      // The same stroke-and-glide rhythm the server swims it by; a calf beats harder and faster to keep up; a grazing
      // one sculls gently; a breathing one gives the odd small beat to hold itself up.
      const rhythm = manateeStroke(a.id, seconds);
      stroke = dead ? 0 : a.phase === MarinePhase.Graze ? 0.12 : a.phase === MarinePhase.Breathe ? 0.25 * rhythm : calf ? Math.max(rhythm, Math.min(1, v.speed / 0.8)) : rhythm;
    }
    // A beat takes about two seconds for an adult, faster for a calf; the idle sway runs on slowly while gliding.
    v.stroke += dt * (dead ? 0 : (calf ? 4.2 : 3) * (0.25 + 0.75 * stroke));
    const grazing = a.phase === MarinePhase.Graze && !calf;
    // Cropping seagrass: head down, working at it.
    const nodTo = grazing ? 0.75 + 0.25 * Math.sin(this.time * 2.3 + a.id) : 0;
    v.nod += (nodTo - v.nod) * Math.min(1, dt * 2);
    const length = SPECIES[a.species].length * marineScale(a.id) * (isManatee(a.species) ? 1 : 0.9);
    // Calves are chubbier for their length.
    const girth = calf ? 1.1 : 0.96 + seedOf(a.id) * 0.08;
    v.root.updateMatrix();
    BODY.copy(v.root.matrix);
    SIZE.makeScale(length * girth * v.girthK, length * girth * v.girthK, length * v.lengthK);
    POSE.matrix.multiplyMatrices(BODY, SIZE);
    POSE.stroke = v.stroke;
    POSE.effort = stroke;
    POSE.nod = v.nod;
    POSE.seed = seedOf(a.id);
    this.herd.add(POSE);
    // The nostrils at the tip of the nose break the surface: a little splash.
    if (isManatee(a.species)) {
      const half = length / 2;
      const noseY = a.y + Math.sin(a.pitch) * half + 0.12 * half;
      const up = a.phase === MarinePhase.Breathe && noseY > WATER_LEVEL - 0.06;
      if (up && !v.surfaced) {
        const reach = Math.cos(a.pitch) * half * 0.95;
        this.onBreath?.(a.x - Math.sin(a.yaw) * reach, a.z - Math.cos(a.yaw) * reach, calf ? 0.25 : 0.45);
      }
      v.surfaced = up;
    }
  }

  /** A frenzied shark: a lunge is its burst of speed; it thrashes its head, snaps, and churns the surface when up there. */
  private frenzy(v: View, a: MarineSnapshot, dt: number): void {
    // Closing on a floating body: jaws wide for the last few metres.
    const m0 = this.mouth(a, JAWS);
    v.gape = this.carcasses.some((c) => Math.hypot(c.x - m0.x, c.y - m0.y, c.z - m0.z) < GAPE_RANGE + SPECIES[c.species].length * 0.3);
    const lunging = v.speed > 5;
    if (lunging && !v.lunging) {
      const m = this.mouth(a, FORWARD);
      this.onSnap?.(m.x, m.y, m.z);
      // Blood stirred up where it bites, as a slick at the surface it's lunging up through (a cloud down deep reads as murk from above).
      this.bites++;
      this.onBlood?.(m.x, WATER_LEVEL - 0.12, m.z, 0.5);
    }
    v.lunging = lunging;
    if (lunging) {
      v.root.rotation.y += Math.sin(this.time * 11 + a.id) * 0.22;
      v.root.rotation.z += Math.sin(this.time * 8 + a.id) * 0.18;
    }
    // Thrashing at the surface through a lunge: white water (circling, only the fin cuts the surface).
    v.churn -= dt;
    if (!lunging || v.churn > 0 || a.y < WATER_LEVEL - 0.9) return;
    v.churn = 0.22;
    const m = this.mouth(a, FORWARD);
    this.onChurn?.(m.x, m.z, 1);
    this.onSnap?.(m.x, m.y, m.z);
  }

  /**
   * A floating body: when the server says more chunks have gone, throw them from the jaws of the shark that took them;
   * and draw it as much smaller as is left of it.
   */
  private eaten(v: View, a: MarineSnapshot): void {
    const bites = Math.min(a.target, carcassBites(a.species));
    if (v.bites >= 0 && bites > v.bites) {
      const by = this.tearing.get(a.id);
      const at = by ? this.mouth(by, JAWS) : JAWS.set(a.x, a.y, a.z);
      this.tears += bites - v.bites;
      this.onTear?.({ id: a.id, species: a.species, x: at.x, y: Math.min(at.y, WATER_LEVEL - 0.15), z: at.z, count: bites - v.bites, last: bites >= carcassBites(a.species) });
    }
    v.bites = bites;
    const left = carcassLeft(a.species, bites);
    // Each chunk takes it down a step at once (it's torn, not melting): no easing.
    v.lengthK = bites === 0 ? 1 : EATEN_LENGTH + (1 - EATEN_LENGTH) * left;
    v.girthK = bites === 0 ? 1 : EATEN_GIRTH + (1 - EATEN_GIRTH) * left;
    v.body.scale.set(v.girthK, v.girthK, v.lengthK);
  }

  /** A body in the jaws of a shark tearing at it: dragged to its mouth and thrown about with its head. */
  private tugged(v: View, a: MarineSnapshot, dt: number): void {
    const by = this.tearing.get(a.id);
    if (!by) return;
    const m = this.mouth(by, JAWS);
    const k = Math.min(1, 0.35 + dt);
    v.root.position.x += (m.x - v.root.position.x) * k * 0.5;
    v.root.position.z += (m.z - v.root.position.z) * k * 0.5;
    v.root.position.y += Math.sin(this.time * 15 + by.id) * 0.08;
    v.root.rotation.y += Math.sin(this.time * 15 + by.id + 0.4) * 0.35;
    v.root.rotation.x += Math.sin(this.time * 11 + by.id) * 0.25;
  }

  private bite(a: MarineSnapshot, amount: number): void {
    this.bites++;
    const out = this.mouth(a, FORWARD);
    // Only under water: a bite at the surface clouds just below it.
    const y = Math.min(out.y, WATER_LEVEL - 0.2);
    // An alligator's bite is a cloud in the water (its strike and roll throw the white water up, not red drops).
    if (a.species === Species.Alligator) this.onBlood?.(out.x, y, out.z, amount * 0.5);
    else if (this.onBite) this.onBite(out.x, y, out.z, amount);
    else this.onBlood?.(out.x, y, out.z, amount);
  }

  private mouth(a: MarineSnapshot, out: THREE.Vector3): THREE.Vector3 {
    const reach = (SPECIES[a.species].length / 2) * marineScale(a.id) * 0.92;
    const c = Math.cos(a.pitch);
    return out.set(a.x - Math.sin(a.yaw) * c * reach, a.y + Math.sin(a.pitch) * reach - 0.08, a.z - Math.cos(a.yaw) * c * reach);
  }

  /** Where a drawn animal's jaws are (a shark holding a body pulls it there), or null if it isn't drawn. */
  jaws(id: number, out: THREE.Vector3): THREE.Vector3 | null {
    const v = this.views.get(id);
    if (!v) return null;
    const reach = (SPECIES[v.species].length / 2) * marineScale(id) * 0.92;
    v.root.updateMatrixWorld();
    return out.set(0, -0.08, -reach).applyMatrix4(v.root.matrixWorld);
  }

  /**
   * Where an alligator's teeth hold what it has in its jaws, as a world matrix (no scale; +Z back along its head, +Y up
   * out of it), turning with its head and its roll; null if it isn't drawn with its bones.
   */
  gatorGrip(id: number, out: THREE.Matrix4): THREE.Matrix4 | null {
    const neck = this.views.get(id)?.gator?.neck;
    if (!neck) return null;
    this.views.get(id)!.root.updateMatrixWorld(true);
    neck.matrixWorld.decompose(GRIP.p, GRIP.q, GRIP.s);
    GRIP.at.copy(GATOR_BITE_AT).multiply(GRIP.s).applyQuaternion(GRIP.q).add(GRIP.p);
    return out.compose(GRIP.at, GRIP.q, UNIT);
  }

  dispose(): void {
    this.disposed = true;
    for (const id of [...this.views.keys()]) this.remove(id);
    this.herd.dispose();
  }
}
