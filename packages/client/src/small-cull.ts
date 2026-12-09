import * as THREE from 'three/webgpu';

/** Hidden meshes keep this layer mask: no camera (view, shadow or reflection) draws them. */
const HIDDEN_MASK = 0;
/** A hidden mesh comes back once it's this much bigger on screen than the cut, so one at the edge doesn't flicker. */
const HYSTERESIS = 1.15;

/** The camera moves this far (m) before an instanced mesh's nearest instance is measured again. */
const INSTANCE_STEP = 4;

interface Culled {
  mask: number;
}

/** A detail range: metres from the camera, and which meshes under the root it covers (all, without `only`). */
interface Range {
  range: number;
  only?: ((mesh: THREE.Mesh) => boolean) | undefined;
}

/** An instanced mesh's distance to its nearest instance, and where the camera stood when it was measured. */
interface Nearest {
  d: number;
  x: number;
  y: number;
  z: number;
  count: number;
}

/**
 * Small-feature culling: meshes that would be only a few pixels on screen aren't drawn, in any
 * pass. Size on screen is the bounding sphere's radius over its distance from the camera, so a
 * kerbside bench goes at a few dozen metres and a building's merged mesh effectively never.
 *
 * Detail ranges ({@link addRange}): small dressing (plant beds, cleats, garden foliage) that is
 * instanced or merged has bounds too big for the size test, so a registered subtree is also hidden
 * past a range from the camera. An instanced mesh is measured by its nearest instance, so a bed of
 * plants goes as a whole once the camera is out of range of every plant in it.
 *
 * It works through layers, not `visible`, so it never fights the views that show and hide their
 * own meshes. It only touches what three would frustum-cull anyway (`frustumCulled`, not skinned:
 * those bounds are trusted), and checks a slice of the scene each frame to stay cheap.
 *
 * What lands under a registered root (a mansion's interior, Palazzo Mare's chairs, built as the camera nears) is checked
 * the moment it's added, from where the camera last stood, not at the next sweep: until then it drew in full, and at
 * SwiftShader's 0.7 fps on CI the sweep is 4 frames, about 7 s, away. The Low views check counted Palazzo Mare's rooms
 * and chairs from the street (895k triangles against 720k, #1129; its 802k reds were the chairs alone).
 */
export class SmallFeatureCull {
  private culled = new Map<THREE.Object3D, Culled>();
  private sphere = new THREE.Sphere();
  private camPos = new THREE.Vector3();
  private frame = 0;
  private ranges = new Map<THREE.Object3D, Range>();
  private nearest = new WeakMap<THREE.Object3D, Nearest>();
  /** Each registered root's `childadded` listener ({@link admit}). */
  private listeners = new Map<THREE.Object3D, (e: { child: THREE.Object3D | null }) => void>();
  /** Whether the camera has been seen yet: until then `camPos` is the origin, not where anyone stands. */
  private placed = false;
  private instanceMatrix = new THREE.Matrix4();
  private point = new THREE.Vector3();
  /** Meshes hidden after the last full sweep, for profiling. */
  hidden = 0;

  /**
   * `ratio`: smallest radius/distance drawn (0 turns the size test off). `every`: frames per full sweep of the scene.
   * `rangeScale`: multiplies every detail range (the tier's; Infinity turns detail ranges off).
   */
  constructor(private readonly root: THREE.Object3D, private ratio: number, private readonly every = 4, private readonly rangeScale = 1) {}

  /**
   * Hides every mesh under `object` (including ones added later; only those `only` picks, when given) once the nearest
   * of it is more than `range` metres (times the tier's scale) from the camera.
   */
  addRange(object: THREE.Object3D, range: number, only?: (mesh: THREE.Mesh) => boolean): void {
    const r = range * this.rangeScale;
    if (!Number.isFinite(r)) return;
    this.ranges.set(object, { range: r, only });
    if (this.listeners.has(object)) return;
    const listener = (e: { child: THREE.Object3D | null }): void => {
      if (e.child) this.admit(e.child, object);
    };
    this.listeners.set(object, listener);
    object.addEventListener('childadded', listener);
  }

  /** Checks what was just added under a registered root at once, so it never draws in full before the next sweep. */
  private admit(child: THREE.Object3D, root: THREE.Object3D): void {
    const rule = this.ranges.get(root);
    if (!rule || !this.placed || !this.inScene(root)) return;
    child.updateWorldMatrix(true, true);
    this.visit(child, rule);
    this.hidden = this.culled.size;
  }

  /** Changes a registered range (metres, before the tier's scale), e.g. as the camera goes in or out of a building. */
  setRange(object: THREE.Object3D, range: number): void {
    const rule = this.ranges.get(object);
    if (rule) rule.range = range * this.rangeScale;
  }

  removeRange(object: THREE.Object3D): void {
    this.ranges.delete(object);
    this.unlisten(object);
    for (const [o, c] of this.culled) {
      if (this.isUnder(o, object)) {
        o.layers.mask = c.mask;
        this.culled.delete(o);
      }
    }
  }

  update(camera: THREE.Camera): void {
    if (this.ratio <= 0 && !this.ranges.size) return;
    // Every frame, so what is added between sweeps is measured from where the camera is now.
    camera.getWorldPosition(this.camPos);
    this.placed = true;
    if (this.frame++ % this.every !== 0) return;
    if (this.ratio > 0) this.visit(this.root, null);
    // Without the size test only the detail ranges' subtrees need a visit.
    else for (const [o, rule] of this.ranges) if (this.inScene(o)) this.visit(o, rule);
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
    this.ranges.clear();
    for (const o of [...this.listeners.keys()]) this.unlisten(o);
  }

  private unlisten(object: THREE.Object3D): void {
    const listener = this.listeners.get(object);
    if (!listener) return;
    object.removeEventListener('childadded', listener);
    this.listeners.delete(object);
  }

  private visit(o: THREE.Object3D, rule: Range | null): void {
    if (!o.visible) return;
    rule = this.ranges.get(o) ?? rule;
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh && !(o as THREE.SkinnedMesh).isSkinnedMesh) {
      const range = rule && (!rule.only || rule.only(mesh)) ? rule.range : Infinity;
      // A registered range is trusted even where three's own culling is off (instanced plants are drawn unculled).
      if (o.frustumCulled || Number.isFinite(range)) this.check(mesh, range, o.frustumCulled ? this.ratio : 0);
    }
    for (const c of o.children) this.visit(c, rule);
  }

  private check(mesh: THREE.Mesh, range: number, ratio: number): void {
    const s = this.bounds(mesh);
    if (!s) return;
    const d = Math.max(1, s.center.distanceTo(this.camPos));
    const size = s.radius / d;
    const was = this.culled.get(mesh);
    const far = Number.isFinite(range) ? this.reach(mesh, s) : 0;
    if (!was && (size < ratio || far > range)) {
      this.culled.set(mesh, { mask: mesh.layers.mask });
      mesh.layers.mask = HIDDEN_MASK;
    } else if (was && size >= ratio * HYSTERESIS && far <= range / HYSTERESIS) {
      mesh.layers.mask = was.mask;
      this.culled.delete(mesh);
    }
  }

  /** How far the camera is from the nearest of the mesh (its sphere; an instanced mesh's nearest instance). */
  private reach(mesh: THREE.Mesh, s: THREE.Sphere): number {
    const inst = mesh as THREE.InstancedMesh;
    if (!inst.isInstancedMesh) return s.center.distanceTo(this.camPos) - s.radius;
    const c = this.camPos;
    const last = this.nearest.get(mesh);
    if (last && last.count === inst.count && Math.hypot(c.x - last.x, c.y - last.y, c.z - last.z) < INSTANCE_STEP) return last.d;
    const g = inst.geometry;
    if (!g.boundingSphere) g.computeBoundingSphere();
    const radius = g.boundingSphere?.radius ?? 0;
    let best = Infinity;
    const at = this.point;
    for (let i = 0; i < inst.count; i++) {
      inst.getMatrixAt(i, this.instanceMatrix);
      at.set(0, 0, 0).add(g.boundingSphere?.center ?? at).applyMatrix4(this.instanceMatrix.premultiply(mesh.matrixWorld));
      const scale = this.instanceMatrix.getMaxScaleOnAxis();
      best = Math.min(best, at.distanceTo(c) - radius * scale);
    }
    this.nearest.set(mesh, { d: best, x: c.x, y: c.y, z: c.z, count: inst.count });
    return best;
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
    return this.isUnder(o, this.root);
  }

  private isUnder(o: THREE.Object3D, root: THREE.Object3D): boolean {
    for (let x: THREE.Object3D | null = o; x; x = x.parent) if (x === root) return true;
    return false;
  }
}
