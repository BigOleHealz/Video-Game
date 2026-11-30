import * as THREE from 'three/webgpu';

/** Hidden meshes keep this layer mask: no camera (view, shadow or reflection) draws them. */
const HIDDEN_MASK = 0;
/** A hidden mesh comes back once it's this much bigger on screen than the cut, so one at the edge doesn't flicker. */
const HYSTERESIS = 1.15;

interface Culled {
  mask: number;
}

/**
 * Small-feature culling: meshes that would be only a few pixels on screen aren't drawn, in any
 * pass. Size on screen is the bounding sphere's radius over its distance from the camera, so a
 * kerbside bench goes at a few dozen metres and a building's merged mesh effectively never.
 *
 * It works through layers, not `visible`, so it never fights the views that show and hide their
 * own meshes. It only touches what three would frustum-cull anyway (`frustumCulled`, not skinned:
 * those bounds are trusted), and checks a slice of the scene each frame to stay cheap.
 */
export class SmallFeatureCull {
  private culled = new Map<THREE.Object3D, Culled>();
  private sphere = new THREE.Sphere();
  private camPos = new THREE.Vector3();
  private frame = 0;
  /** Meshes hidden after the last full sweep, for profiling. */
  hidden = 0;

  /** `ratio`: smallest radius/distance drawn (0 turns culling off). `every`: frames per full sweep of the scene. */
  constructor(private readonly root: THREE.Object3D, private ratio: number, private readonly every = 4) {}

  update(camera: THREE.Camera): void {
    if (this.ratio <= 0) return;
    if (this.frame++ % this.every !== 0) return;
    camera.getWorldPosition(this.camPos);
    this.visit(this.root);
    // Forget meshes that left the scene, restoring their mask in case they come back.
    for (const [o, c] of this.culled) {
      if (!this.inScene(o)) {
        o.layers.mask = c.mask;
        this.culled.delete(o);
      }
    }
    this.hidden = this.culled.size;
  }

  /** Puts every culled mesh back, e.g. for a screenshot or when the tier changes. */
  reset(ratio = this.ratio): void {
    for (const [o, c] of this.culled) o.layers.mask = c.mask;
    this.culled.clear();
    this.ratio = ratio;
    this.hidden = 0;
  }

  dispose(): void {
    this.reset(0);
  }

  private visit(o: THREE.Object3D): void {
    if (!o.visible) return;
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh && o.frustumCulled && !(o as THREE.SkinnedMesh).isSkinnedMesh) this.check(mesh);
    for (const c of o.children) this.visit(c);
  }

  private check(mesh: THREE.Mesh): void {
    const s = this.bounds(mesh);
    if (!s) return;
    const d = Math.max(1, s.center.distanceTo(this.camPos));
    const size = s.radius / d;
    const was = this.culled.get(mesh);
    if (!was && size < this.ratio) {
      this.culled.set(mesh, { mask: mesh.layers.mask });
      mesh.layers.mask = HIDDEN_MASK;
    } else if (was && size >= this.ratio * HYSTERESIS) {
      mesh.layers.mask = was.mask;
      this.culled.delete(mesh);
    }
  }

  private bounds(mesh: THREE.Mesh): THREE.Sphere | null {
    const inst = mesh as THREE.InstancedMesh;
    if (inst.isInstancedMesh) {
      if (inst.count === 0) return null;
      if (!inst.boundingSphere) inst.computeBoundingSphere();
      this.sphere.copy(inst.boundingSphere!);
    } else {
      const g = mesh.geometry;
      if (!g.boundingSphere) g.computeBoundingSphere();
      if (!g.boundingSphere) return null;
      this.sphere.copy(g.boundingSphere);
    }
    return this.sphere.applyMatrix4(mesh.matrixWorld);
  }

  private inScene(o: THREE.Object3D): boolean {
    let x: THREE.Object3D | null = o;
    while (x) {
      if (x === this.root) return true;
      x = x.parent;
    }
    return false;
  }
}
