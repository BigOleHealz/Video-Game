import * as THREE from 'three/webgpu';

/** Casts a ray and returns the distance to the first thing it hits, or null when it hits nothing within `max`. */
export type SightRay = (ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number) => number | null;

/** The screen grid the sight casts through: columns and rows of rays across the view. */
export const SIGHT_GRID = { cols: 32, rows: 18 } as const;
/** Rays cast a frame: the whole grid is swept every few frames (32 x 18 = 576 rays, every 6 frames). */
export const SIGHT_RAYS_PER_FRAME = 96;
/**
 * Frames the water counts as in sight after a ray last reached it. Longer than a sweep, so a sliver one sweep catches
 * and the next misses doesn't switch the reflection on and off.
 */
export const SIGHT_HOLD = 30;

/**
 * Whether any open water is in view: rays from the camera through a grid of points on the screen, each to where it
 * meets the water's surface. A ray that gets there without hitting anything (the ground, a building, a seawall, a deck)
 * sees water. The planar reflection is a second draw of the city from below the surface (Medium and High), so at street
 * level among buildings, where none of the bay shows, it was all cost: at the perf spawn 168 draws and 0.95M triangles
 * for two pixels of water at the end of the street.
 *
 * Errs towards seeing water: anything the physics doesn't know (palms, people, cars, isles not yet built) lets the ray
 * through. A sliver narrower than the grid's spacing can be missed; the water there then reflects the sky's image
 * lighting alone (Water.setReflectionSeen), which is what a few pixels of planar reflection look like anyway.
 */
export class WaterSight {
  private cursor = 0;
  private frame = 0;
  private lastSeen = -Infinity;
  private readonly ndc = new THREE.Vector3();
  private readonly dir = new THREE.Vector3();
  private readonly eye = new THREE.Vector3();

  constructor(
    private readonly ray: SightRay,
    private readonly grid: { cols: number; rows: number } = SIGHT_GRID,
    private readonly perFrame = SIGHT_RAYS_PER_FRAME,
    private readonly hold = SIGHT_HOLD,
  ) {}

  /** Whether water was in sight within the last {@link SIGHT_HOLD} frames. True until the first sweep says otherwise. */
  get seen(): boolean {
    return this.frame === 0 || this.frame - this.lastSeen <= this.hold;
  }

  /** Casts this frame's share of the grid from `camera` (its matrices up to date) to the water at height `level`. */
  update(camera: THREE.Camera, level: number, far = Infinity): boolean {
    this.frame++;
    camera.getWorldPosition(this.eye);
    // Under the surface, or on it: the reflection's own rules apply (it isn't drawn from below anyway).
    if (this.eye.y <= level + 0.05) {
      this.lastSeen = this.frame;
      return true;
    }
    const { cols, rows } = this.grid;
    const total = cols * rows;
    // While no water is in sight, the whole grid every frame: water coming into view gets its reflection the frame it
    // shows, not up to a sweep later. Cheap next to the reflection pass it saves, and in sight the first hit ends it.
    const rays = this.seen ? this.perFrame : total;
    for (let n = 0; n < rays; n++) {
      const cell = this.cursor;
      this.cursor = (this.cursor + 1) % total;
      const i = cell % cols;
      const j = Math.floor(cell / cols);
      this.ndc.set(((i + 0.5) / cols) * 2 - 1, ((j + 0.5) / rows) * 2 - 1, 0.5).unproject(camera);
      const d = this.dir.copy(this.ndc).sub(this.eye).normalize();
      // Level with the horizon or above it: never meets the water.
      if (d.y > -1e-4) continue;
      const toWater = (this.eye.y - level) / -d.y;
      if (toWater > far) continue;
      if (this.ray(this.eye.x, this.eye.y, this.eye.z, d.x, d.y, d.z, toWater) === null) {
        this.lastSeen = this.frame;
        // Seen this frame: the rest of the grid can wait for the next sweep.
        break;
      }
    }
    return this.seen;
  }
}
