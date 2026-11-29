import * as THREE from 'three/webgpu';
import type { PedSnapshot } from '@game/shared';
import { GAITS, Locomotion } from './locomotion';
import type { AssetLibrary } from './assets';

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

interface View {
  root: THREE.Group;
  loco: Locomotion | null;
  look: number;
  loading: boolean;
}

/**
 * Draws the server's pedestrians with the scanned bodies and the shared locomotion clips. Only the
 * nearest `limit` within `range` are drawn (a quality setting); the rest are dropped, freeing their
 * mixers. The dead lie flat until ragdolls arrive.
 */
export class PedestrianView {
  readonly group = new THREE.Group();
  private views = new Map<number, View>();
  private clipSets = new Map<string, Promise<{ clips: ClipSet; info: GaitInfo } | null>>();
  private capsule = new THREE.CapsuleGeometry(0.28, 1.15, 4, 8).translate(0, 0.86, 0);
  private camPos = new THREE.Vector3();
  drawn = 0;

  constructor(
    private assets: AssetLibrary | null,
    private placeholderMaterial: THREE.Material,
    private limit: number,
    private range: number,
  ) {
    this.group.name = 'pedestrians';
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
    const view: View = { root, loco: null, look, loading: true };
    this.views.set(id, view);
    this.group.add(root);
    const cast = PED_CAST[look % PED_CAST.length]!;
    if (this.assets?.has(cast.model)) {
      void Promise.all([this.assets.instantiate(cast.model), this.clips(cast.clips)])
        .then(([model, set]) => {
          if (this.views.get(id) !== view) return;
          model.traverse((o) => { o.castShadow = true; });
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

  private remove(id: number): void {
    const view = this.views.get(id);
    if (!view) return;
    this.group.remove(view.root);
    view.loco?.dispose();
    this.views.delete(id);
  }

  update(peds: readonly PedSnapshot[], camera: THREE.Camera, dt: number): void {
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
      view.root.position.set(p.x, 0, p.z);
      view.root.rotation.set(0, p.yaw, 0);
      if (p.health <= 0) {
        // Lying on their back until ragdolls: pivot about the feet, body along the old facing.
        view.root.rotation.set(-Math.PI / 2, p.yaw, 0, 'YXZ');
        view.root.position.y = 0.12;
        view.loco?.reset();
        continue;
      }
      view.loco?.update(dt, view.root.position);
    }
    this.drawn = near.length;
  }

  dispose(): void {
    for (const id of [...this.views.keys()]) this.remove(id);
    this.capsule.dispose();
  }
}
