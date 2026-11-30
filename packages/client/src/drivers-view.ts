import * as THREE from 'three/webgpu';
import type { AssetLibrary } from './assets';
import { DRIVER_SEAT, type CarPose } from './car-fleet';
import { POLICE_LOOK } from '@game/shared';
import { PED_CAST, POLICE_CAST } from './pedestrians-view';
import { seatBody } from './seated-pose';

interface Seated {
  root: THREE.Group;
  look: number;
  loading: boolean;
}

/**
 * The people at the wheel of traffic cars: a street-cast body posed in the driving seat once (no
 * animation mixer), then carried with the car body each frame, so a driver costs a matrix update.
 * Only the nearest `limit` within `range` are drawn. The body and pose come from the same cast as
 * the pedestrians, so the person pulled out of a car is the one who was driving it.
 */
export class DriversView {
  readonly group = new THREE.Group();
  private seated = new Map<number, Seated>();
  private camPos = new THREE.Vector3();
  private m = new THREE.Matrix4();
  private capsule = new THREE.CapsuleGeometry(0.22, 0.5, 4, 8).rotateX(-0.5).translate(0, 0.35, 0.12);
  drawn = 0;

  constructor(
    private assets: AssetLibrary | null,
    private placeholderMaterial: THREE.Material,
    private limit: number,
    private range: number,
    private castSize = PED_CAST.length,
    private lod = 0,
    /** Car and body matrices: the fleet's, so drivers move exactly with the drawn car. */
    private bodyMatrix: (car: CarPose, out: THREE.Matrix4) => THREE.Matrix4,
  ) {
    this.group.name = 'drivers';
    this.castSize = Math.max(1, Math.min(PED_CAST.length, castSize));
  }

  private create(id: number, look: number): Seated {
    const root = new THREE.Group();
    root.matrixAutoUpdate = false;
    const seat: Seated = { root, look, loading: true };
    this.seated.set(id, seat);
    this.group.add(root);
    const cast = look >= POLICE_LOOK ? POLICE_CAST[(look - POLICE_LOOK) % POLICE_CAST.length]! : PED_CAST[look % this.castSize]!;
    if (this.assets?.has(cast.model)) {
      void this.assets
        .instantiate(cast.model, this.lod)
        .then((model) => {
          if (this.seated.get(id) !== seat) return;
          const hip = seatBody(model);
          if (!hip) return;
          model.position.copy(DRIVER_SEAT).sub(hip);
          model.traverse((o) => { o.castShadow = true; });
          root.add(model);
        })
        .catch((e: unknown) => console.warn('driver failed to load', e))
        .finally(() => { seat.loading = false; });
    } else {
      const mesh = new THREE.Mesh(this.capsule, this.placeholderMaterial);
      mesh.position.copy(DRIVER_SEAT).setY(DRIVER_SEAT.y - 0.1);
      root.add(mesh);
      seat.loading = false;
    }
    return seat;
  }

  private remove(id: number): void {
    const seat = this.seated.get(id);
    if (!seat) return;
    this.group.remove(seat.root);
    seat.root.traverse((o) => (o as THREE.SkinnedMesh).skeleton?.dispose());
    this.seated.delete(id);
  }

  /** `cars` are the drawn car poses; those with an occupant and no wreck get a driver. */
  update(cars: readonly CarPose[], camera: THREE.Camera): void {
    camera.getWorldPosition(this.camPos);
    const near = cars
      .filter((c) => (c.occupant ?? 0) > 0 && !c.wrecked)
      .map((c) => ({ c, d: Math.hypot(c.x - this.camPos.x, c.z - this.camPos.z) }))
      .filter((e) => e.d < this.range)
      .sort((a, b) => a.d - b.d)
      .slice(0, this.limit);
    const keep = new Set(near.map((e) => e.c.id));
    for (const [id, seat] of [...this.seated]) {
      // A car that changed hands keeps its id but not its driver's body.
      const car = near.find((e) => e.c.id === id)?.c;
      if (!keep.has(id) || (car && car.occupant! - 1 !== seat.look)) this.remove(id);
    }
    for (const { c } of near) {
      const seat = this.seated.get(c.id) ?? this.create(c.id, c.occupant! - 1);
      this.bodyMatrix(c, this.m);
      seat.root.matrix.copy(this.m);
      seat.root.matrixWorldNeedsUpdate = true;
    }
    this.drawn = near.length;
  }

  dispose(): void {
    for (const id of [...this.seated.keys()]) this.remove(id);
    this.capsule.dispose();
  }
}
