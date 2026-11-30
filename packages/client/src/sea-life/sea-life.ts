import * as THREE from 'three/webgpu';
import { MarinePhase, marineScale, Species, SPECIES, WATER_LEVEL, type MarineSnapshot } from '@game/shared';
import type { AssetLibrary } from '../assets';
import { createManatee, disposeManatees, strokeManatee, type ManateeRig } from './manatee';

/**
 * Sea life as drawn: the great white shark and common dolphin models with their swim clips, and
 * the manatee built in code. The server sends where each animal is and what it's doing; this
 * picks the nearest few for the quality tier, poses them, times their strokes to their speed,
 * opens a shark's jaws for a bite, rolls the dead belly up, and puts blood in the water.
 */

export const SHARK_MODEL = 'great-white-shark';
export const DOLPHIN_MODEL = 'common-dolphin';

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
}

const ALL_SPECIES: readonly Species[] = [Species.Shark, Species.Dolphin, Species.Manatee];

const LOOKS: Partial<Record<Species, Look>> = {
  // Nose at +Z in the file (the pectoral fins are ahead of the dorsal), so turned half round.
  [Species.Shark]: { model: SHARK_MODEL, length: 2.49, yaw: Math.PI, lift: -0.6, swim: 'Swim', pace: 1.3 },
  // Nose at +X in the file.
  [Species.Dolphin]: { model: DOLPHIN_MODEL, length: 11.97, yaw: Math.PI / 2, lift: -4.15, swim: 'dolphinRig|Take 001|BaseLayer', pace: 3.2 },
};

export interface SeaLifeOptions {
  /** Most animals drawn at once, and how far from the camera (m). */
  count: number;
  range: number;
  /** Model LOD to load (dolphins have a lighter LOD1). */
  lod: number;
}

interface View {
  id: number;
  species: Species;
  root: THREE.Group;
  /** Holds the model, turned and lifted to the animal's frame. */
  body: THREE.Group;
  mixer: THREE.AnimationMixer | null;
  swim: THREE.AnimationAction | null;
  bite: THREE.AnimationAction | null;
  manatee: ManateeRig | null;
  loading: boolean;
  /** Smoothed speed from the drawn positions (m/s), and the last position. */
  speed: number;
  last: THREE.Vector3 | null;
  phase: MarinePhase;
  /** Belly-up roll of the dead, and the jaws' open amount. */
  roll: number;
  jaw: number;
  stroke: number;
}

const FORWARD = new THREE.Vector3();

export class SeaLife {
  readonly group = new THREE.Group();
  private views = new Map<number, View>();
  private clips = new Map<string, Promise<THREE.AnimationClip[]>>();
  private camPos = new THREE.Vector3();
  private disposed = false;
  private readonly warmed = new Set<Species>();
  drawn = 0;
  /** Bites seen (for tests), and where blood goes. */
  bites = 0;
  /** Seconds drawn, for the feeding shake. */
  private time = 0;
  onBlood?: (x: number, y: number, z: number, amount: number) => void;

  constructor(
    private assets: AssetLibrary | null,
    private options: SeaLifeOptions,
  ) {
    this.group.name = 'sea-life';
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
    const assets = this.assets;
    const holder = new THREE.Group();
    for (const s of todo) {
      const look = LOOKS[s];
      if (!look || !assets?.has(look.model)) continue;
      const model = await assets.instantiate(look.model, this.lod(look)).catch(() => null);
      await this.animations(look.model, this.lod(look));
      if (model) holder.add(model);
    }
    if (todo.includes(Species.Manatee)) holder.add(createManatee(3).root);
    holder.traverse((o) => { o.frustumCulled = false; });
    if (this.disposed) return;
    await renderer.compileAsync(holder, camera, scene).catch((e: unknown) => console.warn('sea life warm-up failed', e));
    holder.traverse((o) => (o as THREE.SkinnedMesh).skeleton?.dispose());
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
    return look.model === DOLPHIN_MODEL ? this.options.lod : 0;
  }

  private animations(id: string, lod: number): Promise<THREE.AnimationClip[]> {
    let p = this.clips.get(id);
    if (!p) {
      p = (this.assets?.gltf(id, lod) ?? Promise.reject(new Error('no assets'))).then((g) => g.animations).catch(() => []);
      this.clips.set(id, p);
    }
    return p;
  }

  private create(a: MarineSnapshot): View {
    const root = new THREE.Group();
    const body = new THREE.Group();
    root.add(body);
    root.rotation.order = 'YXZ';
    this.group.add(root);
    const view: View = { id: a.id, species: a.species, root, body, mixer: null, swim: null, bite: null, manatee: null, loading: true, speed: 0, last: null, phase: a.phase, roll: 0, jaw: 0, stroke: a.id };
    this.views.set(a.id, view);
    const length = SPECIES[a.species].length * marineScale(a.id);
    const look = LOOKS[a.species];
    if (a.species === Species.Manatee || !look || !this.assets?.has(look.model)) {
      // The manatee (and a stand-in for a missing model): built in code.
      view.manatee = createManatee(a.species === Species.Manatee ? length : length * 0.9);
      body.add(view.manatee.root);
      view.loading = false;
      return view;
    }
    const lod = this.lod(look);
    void Promise.all([this.assets.instantiate(look.model, lod), this.animations(look.model, lod)])
      .then(([model, clips]) => {
        if (this.views.get(a.id) !== view) {
          model.traverse((o) => (o as THREE.SkinnedMesh).skeleton?.dispose());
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
        view.mixer = new THREE.AnimationMixer(model);
        const swim = clips.find((c) => c.name === look.swim) ?? clips[0];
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
    view.root.traverse((o) => (o as THREE.SkinnedMesh).skeleton?.dispose());
    this.views.delete(id);
  }

  update(animals: readonly MarineSnapshot[], camera: THREE.Camera, dt: number): void {
    camera.getWorldPosition(this.camPos);
    this.time += dt;
    const near = animals
      .map((a) => ({ a, d: Math.hypot(a.x - this.camPos.x, a.y - this.camPos.y, a.z - this.camPos.z) }))
      .filter((e) => e.d < this.options.range)
      .sort((x, y) => x.d - y.d)
      .slice(0, this.options.count);
    const keep = new Set(near.map((e) => e.a.id));
    for (const id of [...this.views.keys()]) if (!keep.has(id)) this.remove(id);
    for (const { a } of near) {
      const view = this.views.get(a.id) ?? this.create(a);
      this.pose(view, a, dt);
    }
    this.drawn = near.length;
  }

  private pose(v: View, a: MarineSnapshot, dt: number): void {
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
      if (a.phase === MarinePhase.Bite || (a.phase === MarinePhase.Feed && v.phase !== MarinePhase.Bite)) this.blood(a, 1);
      if (a.phase === MarinePhase.Feed) this.blood(a, 2.5);
      v.phase = a.phase;
    }
    const dead = a.phase === MarinePhase.Dead;
    v.roll += ((dead ? Math.PI : 0) - v.roll) * Math.min(1, dt * (dead ? 0.6 : 3));
    // Body: heading, nose up or down, a little bank into turns (from the yaw rate), belly up when dead.
    v.root.rotation.set(a.pitch * (dead ? 0 : 1), a.yaw, v.roll, 'YXZ');
    // A shark that has a kill shakes it hard side to side (the body in its jaws goes with the head).
    if (a.phase === MarinePhase.Feed) {
      v.root.rotation.y += Math.sin(this.time * 13 + a.id) * 0.38;
      v.root.rotation.z += Math.sin(this.time * 9.5 + a.id) * 0.22;
    }
    const look = LOOKS[a.species];
    const pace = look?.pace ?? SPECIES[a.species].speed;
    const effort = Math.max(0, Math.min(1, v.speed / (pace * 2)));
    const feeding = a.phase === MarinePhase.Feed;
    if (v.mixer) {
      if (v.swim) {
        // Strokes follow speed; a feeding shark thrashes; a leaping dolphin glides; the dead are still.
        const rate = dead ? 0 : feeding ? 2.6 : a.phase === MarinePhase.Leap ? 0.35 : Math.max(0.5, Math.min(2.6, v.speed / pace));
        v.swim.timeScale = rate;
      }
      if (v.bite) {
        const open = a.phase === MarinePhase.Charge && v.speed > 4 ? 1 : 0;
        const shut = a.phase === MarinePhase.Bite || feeding;
        v.jaw += ((shut ? 0.35 : open) - v.jaw) * Math.min(1, dt * 10);
        v.bite.setEffectiveWeight(v.jaw);
      }
      v.mixer.update(dt);
    } else if (v.manatee) {
      v.stroke += dt * (dead ? 0 : 1.5 + 2.5 * effort);
      strokeManatee(v.manatee, v.stroke, effort);
    }
  }

  private blood(a: MarineSnapshot, amount: number): void {
    this.bites++;
    const out = this.mouth(a, FORWARD);
    // Only under water: a bite at the surface clouds just below it.
    this.onBlood?.(out.x, Math.min(out.y, WATER_LEVEL - 0.2), out.z, amount);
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

  dispose(): void {
    this.disposed = true;
    for (const id of [...this.views.keys()]) this.remove(id);
    disposeManatees();
  }
}
