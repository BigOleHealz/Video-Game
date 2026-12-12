import * as THREE from 'three/webgpu';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { float, vec3 } from 'three/tsl';
import { miamiGroundY, type MiamiGroundField } from '@game/shared';
import { MIAMI_TREE_SPECIES, MIAMI_TREE_SPECS, type MiamiTreeModel, type MiamiTreeRecords } from '@game/shared/miami-tables';
import { OAK_FAR_MODEL, OAK_MODEL, treeMaterial } from '../glades-flora';
import { SCRUB_MODEL, scrubCardMaterial } from '../cays-flora';
import { paintPalmCard, palmCardGeometry, PALM_CARD_RANGE } from '../palm-card';
import { mergePalm } from '../palm-merge';
import { PALM_DISTANT_MODEL, PALM_FAR_MODEL, PALM_MODEL } from '../props';
import type { QualityProfile } from '../quality';

/**
 * Real Miami's street trees and palms (#1445): the `miami/trees` table's ~30k trees drawn round the camera with the
 * existing models (CLAUDE.md rule 1), scaled, turned and leant per tree. One instanced mesh per model per level of
 * detail across all of Miami (the street lights' pattern), never one per tree or per cell: instances are picked again
 * from the tiles in reach whenever the camera has moved a few metres or turned.
 *
 * - Palms (coconut, royal): the full `marina-palm` within the tier's `palmNear`, `marina-palm-far` to `palmDistant`,
 *   `marina-palm-distant` to the model range, then the painted palm card (palm-card.ts) out to PALM_CARD_RANGE.
 * - Oaks (live oak, shade and ornamental trees): `glades/hammock-oak` near, its baked cards `hammock-oak-far` beyond.
 * - Sea grape: one thicket of `cays/scrub-cards`.
 *
 * Shadows: only the full models cast, and only where the tier's `propShadows` says (none on Low). Lighter models and
 * cards are drawn only in view.
 */

/**
 * How far the palm models draw before the card takes over (m), by tier. Miami's streets are lined with palms (a few
 * hundred in a street view, where the bay's streets show a few dozen), so Low's ranges are shorter than its palmNear
 * (32), palmDistant (60) and palmRange (130) to keep its flora within 80k triangles: the full palm to 25 m, the lighter
 * one to 40, the lightest to 90, then the card.
 */
const MODEL_RANGE = { low: 90, medium: 360, high: 520 } as const;
const PALM_NEAR_CAP = { low: 25, medium: Infinity, high: Infinity } as const;
const PALM_FAR_CAP = { low: 40, medium: Infinity, high: Infinity } as const;
/** The full oak's reach (m), by tier: it is ~8-10k triangles, so Low's is short (the keys' hammock's is 22, cays-flora.ts). */
const OAK_NEAR = { low: 14, medium: 50, high: 85 } as const;
/** The oak cards' and sea grape's reach (m). */
const OAK_CARDS = { low: 420, medium: 600, high: 700 } as const;
const SCRUB_RANGE = { low: 160, medium: 260, high: 340 } as const;
/** Instances are picked again once the camera has moved this far (m) or turned this much (radians). */
const REPICK = 4;
const RETURN = 0.12;
/** The near palms out of view still draw within this of the view (their shadows can fall into it). */
const SHADOW_REACH = 25;

export interface MiamiTreesOptions {
  /** A model by manifest id (null where the build hasn't it). */
  gltf: (id: string, lod?: number) => Promise<GLTF | null>;
  profile: QualityProfile;
}

interface Part {
  mesh: THREE.InstancedMesh;
  /** The sub-mesh's own transform inside its model. */
  src: THREE.Matrix4;
}

/** One level of detail of one model: its parts (one instanced mesh each), filled from 0 each pick. */
class Band {
  count = 0;
  constructor(
    readonly name: string,
    readonly parts: Part[],
    readonly capacity: number,
  ) {}
  put(m: THREE.Matrix4, scratch: THREE.Matrix4): void {
    if (this.count >= this.capacity) return;
    for (const p of this.parts) p.mesh.setMatrixAt(this.count, p.src.equals(IDENTITY) ? m : scratch.multiplyMatrices(m, p.src));
    this.count++;
  }
  finish(): void {
    for (const p of this.parts) {
      p.mesh.count = this.count;
      p.mesh.visible = this.count > 0;
      p.mesh.instanceMatrix.needsUpdate = true;
    }
  }
  get draws(): number {
    return this.count > 0 ? this.parts.length : 0;
  }
  get triangles(): number {
    let t = 0;
    for (const p of this.parts) {
      const g = p.mesh.geometry;
      t += ((g.index ? g.index.count : g.attributes.position!.count) / 3) * this.count;
    }
    return t;
  }
}

const IDENTITY = new THREE.Matrix4();

/**
 * The hammock oak's leaves as a Miami shade tree: its cool, dark live-oak green turned teal under the open sky (as on
 * the keys, cays-flora.ts), so warmed toward a street tree's olive and kept off the sky's fill inside the crown.
 */
function oakMaterial(src: THREE.MeshStandardMaterial, far: boolean): THREE.Material {
  const mat = treeMaterial(src, far);
  if (mat !== src) {
    const leaf = mat as THREE.MeshStandardNodeMaterial;
    if (leaf.colorNode) leaf.colorNode = (leaf.colorNode as THREE.Node<'vec3'>).mul(vec3(1.12, 1.06, 0.62));
    leaf.aoNode = float(0.72);
  }
  return mat;
}
const UP = new THREE.Vector3(0, 1, 0);

/** Whether a 2D canvas can be painted here (a browser; not Node, nor a test DOM without canvas support). */
function canPaint(): boolean {
  if (typeof document === 'undefined') return false;
  const canvas = document.createElement('canvas') as Partial<HTMLCanvasElement>;
  if (typeof canvas.getContext !== 'function') return false;
  try {
    return canvas.getContext('2d') !== null;
  } catch {
    return false;
  }
}

export class MiamiTreesView {
  readonly group = new THREE.Group();
  /** What is drawn now (tests and the debug readout): instances per band, draws and triangles. */
  readonly counts = { trees: 0, palmNear: 0, palmFar: 0, palmDistant: 0, palmCards: 0, oakNear: 0, oakCards: 0, scrub: 0, draws: 0, triangles: 0, ready: false };
  private readonly footY: Float32Array;
  private readonly owned: { dispose(): void }[] = [];
  private bands: { palm: Band[]; card: Band | null; oak: Band[]; scrub: Band | null } | null = null;
  /** Each model family's native height (m): a tree's scale is its height over this. */
  private native = { palm: 1, oak: 1, scrub: 1, card: 1 };
  private readonly model: MiamiTreeModel[];
  private readonly lastEye = new THREE.Vector3(Infinity, 0, 0);
  private readonly lastDir = new THREE.Vector3();
  private readonly dir = new THREE.Vector3();
  private readonly frustum = new THREE.Frustum();
  private readonly viewProj = new THREE.Matrix4();
  private readonly m = new THREE.Matrix4();
  private readonly scratch = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly qLean = new THREE.Quaternion();
  private readonly axis = new THREE.Vector3();
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly sphere = new THREE.Sphere();
  private disposed = false;
  private readonly tier: 'low' | 'medium' | 'high';

  constructor(
    private readonly r: MiamiTreeRecords,
    field: MiamiGroundField | null,
    private readonly options: MiamiTreesOptions,
  ) {
    this.group.name = 'miami-trees';
    this.tier = options.profile.tier;
    this.counts.trees = r.count;
    this.footY = new Float32Array(r.count);
    for (let i = 0; i < r.count; i++) this.footY[i] = miamiGroundY(r.x[i]!, r.z[i]!, field);
    this.model = MIAMI_TREE_SPECIES.map((s) => MIAMI_TREE_SPECS[s].model);
    this.ready = this.load();
  }

  /** Settles once the models are in and the view draws (tests). */
  readonly ready: Promise<void>;

  private async load(): Promise<void> {
    const { gltf, profile } = this.options;
    const lod = this.tier === 'high' ? 0 : 1;
    const [palm, palmFar, palmDistant, oak, oakFar, scrub] = await Promise.all([
      gltf(PALM_MODEL),
      gltf(PALM_FAR_MODEL),
      Number.isFinite(profile.palmDistant) ? gltf(PALM_DISTANT_MODEL) : Promise.resolve(null),
      gltf(OAK_MODEL, lod),
      gltf(OAK_FAR_MODEL),
      gltf(SCRUB_MODEL),
    ]);
    if (this.disposed || !palm) return;
    const per = { palm: 0, oak: 0, scrub: 0 };
    for (let i = 0; i < this.r.count; i++) per[this.model[this.r.species[i]!]!]++;
    const cap = (n: number, most: number) => Math.max(1, Math.min(n, most));
    const parts = (model: GLTF | null, name: string, capacity: number, shadows: boolean, material?: (src: THREE.MeshStandardMaterial) => THREE.Material): Part[] => {
      if (!model) return [];
      model.scene.updateMatrixWorld(true);
      const out: Part[] = [];
      const mats = new Map<THREE.Material, THREE.Material>();
      model.scene.traverse((o) => {
        const src = o as THREE.Mesh;
        if (!src.isMesh) return;
        let mat = src.material as THREE.Material;
        if (material) {
          const made = mats.get(mat) ?? material(mat as THREE.MeshStandardMaterial);
          if (made !== mat && !mats.has(mat)) this.owned.push(made);
          mats.set(mat, made);
          mat = made;
        }
        out.push(this.instanced(src.geometry, mat, capacity, name, shadows, src.matrixWorld.clone()));
      });
      return out;
    };
    /** A lighter palm as one draw (palm-merge.ts), or its parts where it won't merge. */
    const merged = (model: GLTF | null, name: string, capacity: number): Part[] => {
      if (!model) return [];
      const one = mergePalm(model.scene);
      if (!one) return parts(model, name, capacity, false);
      this.owned.push(one.geometry, one.material, one.map);
      return [this.instanced(one.geometry, one.material, capacity, name, false, new THREE.Matrix4())];
    };
    const shadows = profile.propShadows;
    const box = new THREE.Box3().setFromObject(palm.scene);
    this.native.palm = Math.max(0.1, box.max.y);
    const palmBands = [
      // Low draws its nearest palms as the lighter palm, one merged draw (the full palm is four, and Low's flora budget is
      // eight draws in all: with the oaks, their cards, the sea grape and the palm card there is no room for four).
      new Band('palm-near', shadows ? parts(palm, 'miami-palms', cap(per.palm, 384), shadows) : merged(palmFar ?? palm, 'miami-palms', cap(per.palm, 384)), cap(per.palm, 384)),
      new Band('palm-far', merged(palmFar, 'miami-palms-far', cap(per.palm, 1024)), cap(per.palm, 1024)),
      new Band('palm-distant', merged(palmDistant, 'miami-palms-distant', cap(per.palm, 3072)), cap(per.palm, 3072)),
    ];
    // The painted card past the models (Low's and Medium's far palms): two triangles a palm.
    const cardHeight = this.native.palm;
    const cardGeometry = palmCardGeometry(cardHeight * 0.5, cardHeight);
    // (No 2D canvas outside a browser, or in a test DOM without one: the cards are blank there.)
    const map = canPaint() ? paintPalmCard() : new THREE.Texture();
    const cardMaterial = new THREE.MeshStandardNodeMaterial({ map, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 1, metalness: 0 });
    cardMaterial.name = 'miami-palm-cards';
    this.owned.push(cardGeometry, map, cardMaterial);
    this.native.card = cardHeight;
    const card = new Band('palm-card', [this.instanced(cardGeometry, cardMaterial, cap(per.palm, 6144), 'miami-palm-cards', false, new THREE.Matrix4())], cap(per.palm, 6144));
    let oakBands: Band[] = [];
    if (oak) {
      const ob = new THREE.Box3().setFromObject(oak.scene);
      this.native.oak = Math.max(0.1, ob.max.y - ob.min.y);
      oakBands = [
        new Band('oak-near', parts(oak, 'miami-oaks', cap(per.oak, 256), shadows, (m) => oakMaterial(m, false)), cap(per.oak, 256)),
        new Band('oak-cards', parts(oakFar, 'miami-oaks-far', cap(per.oak, 6144), false, (m) => oakMaterial(m, true)), cap(per.oak, 6144)),
      ];
    }
    let scrubBand: Band | null = null;
    if (scrub) {
      // One thicket kind (the first, by name): one draw for every sea grape.
      scrub.scene.updateMatrixWorld(true);
      const kinds: THREE.Mesh[] = [];
      scrub.scene.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) kinds.push(o as THREE.Mesh);
      });
      kinds.sort((a, b) => a.name.localeCompare(b.name));
      const k = kinds[0];
      if (k) {
        const mat = scrubCardMaterial((k.material as THREE.MeshStandardMaterial).map, 'miami-seagrape');
        this.owned.push(mat);
        k.geometry.computeBoundingBox();
        const b = k.geometry.boundingBox!;
        this.native.scrub = Math.max(0.1, (b.max.y - b.min.y) * new THREE.Vector3().setFromMatrixScale(k.matrixWorld).y);
        scrubBand = new Band('scrub', [this.instanced(k.geometry, mat, cap(per.scrub, 2048), 'miami-seagrape', false, k.matrixWorld.clone())], cap(per.scrub, 2048));
      }
    }
    if (this.disposed) {
      this.dispose();
      return;
    }
    this.bands = { palm: palmBands, card, oak: oakBands, scrub: scrubBand };
    this.counts.ready = true;
    this.lastEye.set(Infinity, 0, 0);
  }

  private instanced(geometry: THREE.BufferGeometry, material: THREE.Material, capacity: number, name: string, shadows: boolean, src: THREE.Matrix4): Part {
    const mesh = new THREE.InstancedMesh(geometry, material, capacity);
    mesh.name = name;
    mesh.count = 0;
    mesh.visible = false;
    mesh.castShadow = shadows;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.group.add(mesh);
    // Geometry and material of a loaded model belong to the asset library's cache; the instance buffer is ours.
    this.owned.push(mesh);
    return { mesh, src };
  }

  /** Each frame: picks the trees round the camera again once it has moved a few metres or turned. */
  update(camera: THREE.Camera): void {
    const b = this.bands;
    if (!b) return;
    const eye = camera.getWorldPosition(this.p);
    camera.getWorldDirection(this.dir);
    if (this.lastEye.distanceToSquared(eye) < REPICK * REPICK && this.lastDir.angleTo(this.dir) < RETURN) return;
    this.lastEye.copy(eye);
    this.lastDir.copy(this.dir);
    camera.updateMatrixWorld();
    this.frustum.setFromProjectionMatrix(this.viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem);
    this.pick(eye.x, eye.z);
  }

  private pick(x: number, z: number): void {
    const b = this.bands!;
    const r = this.r;
    const prof = this.options.profile;
    const tier = this.tier;
    const palmNear = Math.min(prof.palmNear, PALM_NEAR_CAP[tier]);
    const palmDistant = Number.isFinite(prof.palmDistant) && b.palm[2]!.parts.length ? Math.min(prof.palmDistant, PALM_FAR_CAP[tier]) : Infinity;
    const modelRange = Math.min(prof.palmRange, MODEL_RANGE[tier]);
    const oakNear = Math.min(palmNear, OAK_NEAR[tier]);
    const reach = Math.max(PALM_CARD_RANGE, OAK_CARDS[tier]);
    const all = [...b.palm, b.card, ...b.oak, b.scrub];
    for (const band of all) if (band) band.count = 0;
    const r2 = reach * reach;
    for (const [, [a, e]] of r.tiles) {
      const dx0 = r.x[a]! - x;
      const dz0 = r.z[a]! - z;
      if (dx0 * dx0 + dz0 * dz0 > (reach + 400) * (reach + 400)) continue;
      for (let i = a; i < e; i++) {
        const dx = r.x[i]! - x;
        const dz = r.z[i]! - z;
        const d2 = dx * dx + dz * dz;
        if (d2 > r2) continue;
        const d = Math.sqrt(d2);
        const model = this.model[r.species[i]!]!;
        const h = r.height[i]!;
        const y = this.footY[i]!;
        const seen = this.frustum.intersectsSphere(this.sphere.set(this.p.set(r.x[i]!, y + h * 0.55, r.z[i]!), h * 0.6 + 1));
        if (model === 'palm') {
          let band: Band | null;
          if (d <= palmNear) band = seen || (prof.propShadows && d < SHADOW_REACH) ? b.palm[0]! : null;
          else if (!seen) band = null;
          else if (d <= Math.min(palmDistant, modelRange)) band = b.palm[1]!;
          else if (d <= modelRange) band = b.palm[2]!;
          else if (d <= PALM_CARD_RANGE) band = b.card;
          else band = null;
          if (!band) continue;
          if (band === b.card) {
            const s = h / this.native.card;
            this.q.setFromAxisAngle(UP, Math.atan2(-dx, -dz));
            this.m.compose(this.p.set(r.x[i]!, y - 0.1, r.z[i]!), this.q, this.s.set(s, s, s));
          } else this.palmMatrix(i, y);
          band.put(this.m, this.scratch);
        } else if (model === 'oak') {
          if (!b.oak.length) continue;
          const band = d <= oakNear ? (seen || (prof.propShadows && d < SHADOW_REACH) ? b.oak[0]! : null) : seen && d <= OAK_CARDS[tier] ? b.oak[1]! : null;
          if (!band) continue;
          const s = h / this.native.oak;
          this.q.setFromAxisAngle(UP, r.yaw[i]!);
          this.m.compose(this.p.set(r.x[i]!, y - 0.15, r.z[i]!), this.q, this.s.set(s, s, s));
          band.put(this.m, this.scratch);
        } else if (b.scrub && seen && d <= SCRUB_RANGE[tier]) {
          const s = h / this.native.scrub;
          this.q.setFromAxisAngle(UP, r.yaw[i]!);
          // A hedge: wider than tall.
          this.m.compose(this.p.set(r.x[i]!, y - 0.05, r.z[i]!), this.q, this.s.set(s * 1.4, s, s * 1.4));
          b.scrub.put(this.m, this.scratch);
        }
      }
    }
    let draws = 0;
    let triangles = 0;
    for (const band of all) {
      if (!band) continue;
      band.finish();
      draws += band.draws;
      triangles += band.triangles;
    }
    const c = this.counts;
    c.palmNear = b.palm[0]!.count;
    c.palmFar = b.palm[1]!.count;
    c.palmDistant = b.palm[2]!.count;
    c.palmCards = b.card?.count ?? 0;
    c.oakNear = b.oak[0]?.count ?? 0;
    c.oakCards = b.oak[1]?.count ?? 0;
    c.scrub = b.scrub?.count ?? 0;
    c.draws = draws;
    c.triangles = Math.round(triangles);
  }

  /** A palm's pose into this.m: turned about its trunk, leant, scaled to its height, standing on the ground. */
  private palmMatrix(i: number, y: number): void {
    const r = this.r;
    const s = r.height[i]! / this.native.palm;
    const ly = r.leanYaw[i]!;
    this.axis.set(Math.cos(ly), 0, -Math.sin(ly));
    this.qLean.setFromAxisAngle(this.axis, r.lean[i]!);
    this.q.setFromAxisAngle(UP, r.yaw[i]!);
    this.qLean.multiply(this.q);
    // Taller palms grow up more than out (a royal palm's 20 m trunk is barely wider than a coconut's 10 m): the width
    // scales with the root of the height's scale.
    const w = Math.sqrt(s);
    this.m.compose(this.p.set(r.x[i]!, y - 0.1, r.z[i]!), this.qLean, this.s.set(w, s, w));
  }

  dispose(): void {
    this.disposed = true;
    this.group.removeFromParent();
    for (const d of this.owned) d.dispose();
    this.owned.length = 0;
    this.bands = null;
  }
}
