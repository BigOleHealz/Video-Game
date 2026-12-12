import * as THREE from 'three/webgpu';
import { attribute, instanceColor, mix, texture, uniform, uv, vec3 } from 'three/tsl';
import { miamiCellKey, miamiCellOf, miamiGroundY, type MiamiGroundField } from '@game/shared';
import { MIAMI_FURNITURE_KINDS, MIAMI_NEWS_COLOURS, type MiamiFurnitureKind, type MiamiFurnitureRecords } from '@game/shared/miami-tables';
import type { AssetLibrary } from '../assets';
import { KIT_BUILDERS, LOW_KIT_BUILDERS, NEWS_TINT, shelterGlass } from './furniture-kit';
import { furnitureAtlas } from './furniture-atlas';

/**
 * Real Miami's small street furniture (#1442): the `miami/furniture` table's ~37k items drawn round the camera, in the
 * StreetFurnitureView pattern (street-furniture.ts): one instanced mesh a kind (a model's one mesh, at the tier's LOD),
 * its instances picked again from the 64 m cells in range whenever the camera has moved a few metres. The bench, bin,
 * hydrant and parking meter are the city's own models (props/street, reused); the bus shelter, sign post, pay station,
 * newspaper box and bike rack are built in code (furniture-kit.ts) and share one material and one small atlas
 * (furniture-atlas.ts). Draws: the kinds in range, one each (the shelter two: its glass is transparent); no shadows on
 * Low. At night the shelters' ad panels and ceiling strips glow (an emissive attribute times a night uniform): no real
 * light joins the scene.
 *
 * Ranges: the tier's furnitureRange (Low 50, Medium 120; High's unlimited range capped at HIGH_RANGE here: the city's
 * few hundred items can all draw, Miami's tens of thousands can't), the shelters 150 on Low and 300 up (they're big),
 * and the meters 30 on Low and 60 up (one every 6.7 m along a block face, where they're switched on). Low draws its
 * meters and hydrants from the kit (about 50 and 90 triangles) in place of the models' 600 and 1,300.
 *
 * Tints: the bins take Miami's dark green or black street-bin paint per instance (the reused galvanised model, its lid
 * that leans against it moved on top: binLidOn), the newspaper boxes their livery colour on the body and lid only.
 *
 * Everything it makes (instanced meshes, the kit's geometries, its material, the atlas) is freed by dispose(); the
 * models' geometries and materials are the asset library's.
 */

/** The models reused for four kinds (manifest ids): LOD 0 on High, LOD 1 below (the city's dressing does the same). */
const MODELS: Partial<Record<MiamiFurnitureKind, string>> = {
  bench: 'props/street/bench',
  bin: 'props/street/bin',
  hydrant: 'props/street/hydrant',
  'parking-meter': 'props/street/parking-meter',
};
/** Turns the models need so their front (the bench's seat, the model's +z) faces the record's local -z (the street). */
const MODEL_TURN: Partial<Record<MiamiFurnitureKind, number>> = { bench: Math.PI };

/** A shelter draws this far (m): Low, then Medium and up (the ticket's). */
const SHELTER_RANGE = { low: 150, other: 300 } as const;
/** Meters draw only this near (m): Low (kit-built there), then Medium and up (the most numerous small item). */
const METER_RANGE = { low: 30, other: 60 } as const;
/** High's furniture range here (m): its own is unlimited. */
const HIGH_RANGE = 250;
/** The instances are picked again once the camera has moved this far (m). */
const REPICK = 4;
/** The shelters' ad panels and ceiling strips at full night (times the atlas colour). */
const GLOW = 1.6;
/**
 * The bins' paint, multiplying the galvanised model's grey (sRGB multipliers): Miami's dark green street bins, and black
 * ones, picked per bin from its position.
 */
export const BIN_TINTS = [0x6f9a78, 0x6f9a78, 0x7a7d80] as const;

/** A bin's tint index from its position (stable: the same bin keeps its colour as the camera moves). */
export function binTint(x: number, z: number): number {
  const h = Math.imul(Math.round(x * 10) ^ Math.imul(Math.round(z * 10), 0x9e3779b1), 0x85ebca6b) >>> 0;
  return (h >>> 16) % BIN_TINTS.length;
}

/**
 * The bin model with its lid on: the galvanised can's lid leans against its side (a part of its one mesh); this finds the
 * lid's pieces (the connected parts wholly beside the can, below its handles), turns them flat onto the can's rim and
 * centres the can on the item. Returns a new geometry in the item's frame (feet at y 0), or null if no lid is found.
 */
export function binLidOn(src: THREE.BufferGeometry, local: THREE.Matrix4): THREE.BufferGeometry | null {
  const pos = src.attributes.position!;
  const nor = src.attributes.normal;
  const tex = src.attributes.uv;
  const n = pos.count;
  const p = new Float32Array(n * 3);
  const nn = new Float32Array(n * 3);
  const v = new THREE.Vector3();
  const normalMatrix = new THREE.Matrix3().getNormalMatrix(local);
  for (let i = 0; i < n; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(local);
    p.set([v.x, v.y, v.z], i * 3);
    if (nor) {
      v.fromBufferAttribute(nor, i).applyMatrix3(normalMatrix).normalize();
      nn.set([v.x, v.y, v.z], i * 3);
    }
  }
  const index = src.index ? Array.from({ length: src.index.count }, (_, i) => src.index!.getX(i)) : Array.from({ length: n }, (_, i) => i);
  // Parts: vertices joined by a triangle or by sharing a position.
  const parent = Array.from({ length: n }, (_, i) => i);
  const root = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]!]!;
    return i;
  };
  const at = new Map<string, number>();
  for (let i = 0; i < n; i++) {
    const key = `${Math.round(p[i * 3]! * 1e4)},${Math.round(p[i * 3 + 1]! * 1e4)},${Math.round(p[i * 3 + 2]! * 1e4)}`;
    const k = at.get(key);
    if (k === undefined) at.set(key, i);
    else parent[root(i)] = root(k);
  }
  for (let t = 0; t < index.length; t += 3) {
    parent[root(index[t + 1]!)] = root(index[t]!);
    parent[root(index[t + 2]!)] = root(index[t]!);
  }
  const boxes = new Map<number, THREE.Box3>();
  for (let i = 0; i < n; i++) {
    const r = root(i);
    (boxes.get(r) ?? boxes.set(r, new THREE.Box3()).get(r)!).expandByPoint(v.set(p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!));
  }
  const all = new THREE.Box3();
  for (const b of boxes.values()) all.union(b);
  // The lid: parts wholly on the can's -x side (past a fifth of its width from that edge) and below 0.62 of its height.
  const edge = all.min.x + (all.max.x - all.min.x) * 0.25;
  const lid = new Set<number>();
  const lidBox = new THREE.Box3();
  const can = new THREE.Box3();
  for (const [r, b] of boxes) {
    if (b.max.x < edge && b.max.y < all.max.y * 0.62) {
      lid.add(r);
      lidBox.union(b);
    } else can.union(b);
  }
  if (!lid.size || lidBox.max.y - lidBox.min.y < 0.2) return null;
  const canX = (can.min.x + can.max.x) / 2;
  const canZ = (can.min.z + can.max.z) / 2;
  const lidY = (lidBox.min.y + lidBox.max.y) / 2;
  const lidZ = (lidBox.min.z + lidBox.max.z) / 2;
  for (let i = 0; i < n; i++) {
    let x = p[i * 3]!;
    let y = p[i * 3 + 1]!;
    let z = p[i * 3 + 2]!;
    if (lid.has(root(i))) {
      // Turned a quarter about z ((x, y) to (y, -x): its outer face up), its inner face on the rim, centred on the can.
      [x, y] = [y - lidY + canX, -x + lidBox.max.x + can.max.y];
      z = z - lidZ + canZ;
      const [nx, ny] = [nn[i * 3]!, nn[i * 3 + 1]!];
      nn[i * 3] = ny;
      nn[i * 3 + 1] = -nx;
    }
    p.set([x - canX, y, z - canZ], i * 3);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(p, 3));
  if (nor) out.setAttribute('normal', new THREE.BufferAttribute(nn, 3));
  if (tex) {
    const t = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) t.set([tex.getX(i), tex.getY(i)], i * 2);
    out.setAttribute('uv', new THREE.BufferAttribute(t, 2));
  }
  out.setIndex(index);
  out.computeBoundingSphere();
  return out;
}

interface KindMesh {
  kind: MiamiFurnitureKind;
  meshes: { mesh: THREE.InstancedMesh; local: THREE.Matrix4 }[];
  range: number;
  capacity: number;
}

export interface FurnitureViewQuality {
  tier: string;
  /** The tier's furniture range (quality.ts furnitureRange: Low 50, Medium 120, High Infinity). */
  furnitureRange: number;
  propShadows: boolean;
}

export class MiamiFurnitureView {
  readonly group = new THREE.Group();
  private readonly kinds = new Map<MiamiFurnitureKind, KindMesh>();
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private atlas: THREE.CanvasTexture | null = null;
  private readonly night = uniform(0);
  private readonly from = new THREE.Vector2(Infinity, Infinity);
  /** Models still loading (ready once 0 and a pick has run). */
  private pending = 0;
  private picked = false;
  private disposed = false;
  private readonly maxRange: number;
  private readonly m = new THREE.Matrix4();
  private readonly m2 = new THREE.Matrix4();
  private readonly at = new THREE.Vector3();
  private readonly turn = new THREE.Quaternion();
  private readonly one = new THREE.Vector3(1, 1, 1);
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly colour = new THREE.Color();
  /** Items drawn now, by kind and in all (tests, the debug readout). */
  readonly counts: Record<string, number> = {};
  /** Items in range by kind, drawn or not (a model still loading, or none: tests). */
  readonly inRange: Record<string, number> = {};
  drawn = 0;

  constructor(
    private readonly records: MiamiFurnitureRecords,
    private readonly field: MiamiGroundField | null,
    private readonly assets: AssetLibrary | null,
    private readonly quality: FurnitureViewQuality,
  ) {
    this.group.name = 'miami-furniture';
    const low = quality.tier === 'low';
    const base = Math.min(quality.furnitureRange, HIGH_RANGE);
    const rangeOf = (k: MiamiFurnitureKind): number => (k === 'bus-shelter' ? (low ? SHELTER_RANGE.low : SHELTER_RANGE.other) : k === 'parking-meter' ? Math.min(base, low ? METER_RANGE.low : METER_RANGE.other) : base);
    this.maxRange = Math.max(...MIAMI_FURNITURE_KINDS.map(rangeOf));
    // The kit-built kinds: one material over the atlas, glowing where the geometry says at night (the newspaper boxes their
    // own, tinted where the geometry says).
    const kitMaterial = this.kitMaterial();
    const newsMaterial = this.newsMaterial();
    for (const kind of MIAMI_FURNITURE_KINDS) {
      const k: KindMesh = { kind, meshes: [], range: rangeOf(kind), capacity: 0 };
      this.kinds.set(kind, k);
      const build = KIT_BUILDERS[kind] ?? (low ? LOW_KIT_BUILDERS[kind] : undefined);
      if (build) {
        const g = build();
        this.geometries.push(g);
        k.meshes.push({ mesh: this.instanced(g, kind === 'newspaper-box' ? newsMaterial : kitMaterial, kind), local: new THREE.Matrix4() });
        if (kind === 'bus-shelter') {
          const glass = shelterGlass();
          this.geometries.push(glass);
          const m = new THREE.MeshStandardNodeMaterial({ name: 'miami-shelter-glass', transparent: true, opacity: 0.32, roughness: 0.08, metalness: 0.1, color: 0xcfe3e8, depthWrite: false });
          this.materials.push(m);
          const mesh = this.instanced(glass, m, kind);
          mesh.castShadow = false;
          k.meshes.push({ mesh, local: new THREE.Matrix4() });
        }
      }
    }
    // The reused models, fetched now (they're small and the city has them cached when it has drawn its own).
    for (const [kind, id] of Object.entries(MODELS) as [MiamiFurnitureKind, string][]) {
      if (!assets?.has(id) || (low && LOW_KIT_BUILDERS[kind])) continue;
      this.pending++;
      void assets
        .gltf(id, quality.tier === 'high' ? 0 : 1)
        .then((gltf) => {
          if (this.disposed) return;
          gltf.scene.updateMatrixWorld(true);
          const k = this.kinds.get(kind)!;
          const turn = new THREE.Matrix4().makeRotationY(MODEL_TURN[kind] ?? 0);
          gltf.scene.traverse((o) => {
            const src = o as THREE.Mesh;
            if (!src.isMesh) return;
            const local = turn.clone().multiply(src.matrixWorld);
            // The bin with its lid on (a geometry of ours); otherwise geometry and material stay the asset library's and
            // only the instance buffer is ours.
            const lidded = kind === 'bin' ? binLidOn(src.geometry, local) : null;
            if (lidded) this.geometries.push(lidded);
            k.meshes.push({ mesh: this.instanced(lidded ?? src.geometry, src.material as THREE.Material, kind), local: lidded ? new THREE.Matrix4() : local });
          });
          this.from.set(Infinity, Infinity);
        })
        .catch((e: unknown) => console.warn(`Miami furniture: ${id}`, e))
        .finally(() => this.pending--);
    }
  }

  /** True once the models are in (or found missing) and the items round the camera are picked. */
  get ready(): boolean {
    return this.pending === 0 && this.picked;
  }

  /** Draw calls a pass (the debug readout): a mesh with anything in it. */
  get draws(): number {
    let n = 0;
    for (const k of this.kinds.values()) for (const { mesh } of k.meshes) if (mesh.visible && mesh.count > 0) n++;
    return n;
  }

  /** Triangles a pass (the debug readout; three's own count also takes the shadow pass). */
  get triangles(): number {
    let n = 0;
    for (const k of this.kinds.values()) {
      for (const { mesh } of k.meshes) {
        if (!mesh.visible) continue;
        const g = mesh.geometry;
        n += ((g.index ? g.index.count : g.attributes.position!.count) / 3) * mesh.count;
      }
    }
    return n;
  }

  private kitMaterial(): THREE.MeshStandardNodeMaterial {
    const m = new THREE.MeshStandardNodeMaterial({ name: 'miami-furniture-kit', vertexColors: true, roughness: 0.6, metalness: 0.25 });
    if (typeof document !== 'undefined') {
      this.atlas = furnitureAtlas();
      if (this.atlas) {
        m.map = this.atlas;
        m.emissiveNode = texture(this.atlas, uv()).rgb.mul(attribute('glow', 'float')).mul(this.night).mul(GLOW);
      }
    }
    this.materials.push(m);
    return m;
  }

  /**
   * The newspaper boxes' material: the kit's, without the glow, its per-instance livery colour on the parts marked
   * NEWS_TINT only (three multiplies the whole colour by the instance colour: the other parts divide it back out; no
   * livery is dark enough for that to lose precision).
   */
  private newsMaterial(): THREE.MeshStandardNodeMaterial {
    const m = new THREE.MeshStandardNodeMaterial({ name: 'miami-furniture-news', vertexColors: true, roughness: 0.5, metalness: 0.2 });
    const base = this.atlas ? texture(this.atlas, uv()).rgb : vec3(1);
    m.colorNode = base.mul(mix(vec3(1).div(instanceColor), vec3(1), attribute('glow', 'float').mul(1 / NEWS_TINT)));
    this.materials.push(m);
    return m;
  }

  private instanced(g: THREE.BufferGeometry, material: THREE.Material, kind: MiamiFurnitureKind, capacity = 64): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(g, material, capacity);
    mesh.name = `miami-furniture-${kind}`;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.count = 0;
    mesh.visible = false;
    mesh.castShadow = this.quality.propShadows;
    mesh.receiveShadow = true;
    if (kind === 'newspaper-box' || kind === 'bin') mesh.setColorAt(0, new THREE.Color(1, 1, 1));
    this.group.add(mesh);
    return mesh;
  }

  setNight(night: number): void {
    this.night.value = night;
  }

  /** Once a frame: picks the items in range again once the camera has moved a few metres (or a model came in). */
  update(x: number, z: number): void {
    if (this.disposed) return;
    if (Math.hypot(x - this.from.x, z - this.from.y) < REPICK) return;
    this.pick(x, z);
  }

  private pick(x: number, z: number): void {
    this.from.set(x, z);
    const r = this.records;
    // Each kind's chosen records, from the 64 m cells the widest range reaches.
    const chosen = new Map<MiamiFurnitureKind, number[]>();
    for (const k of this.kinds.keys()) chosen.set(k, []);
    const reach = this.maxRange + REPICK;
    const c0 = miamiCellOf(x - reach, z - reach);
    const c1 = miamiCellOf(x + reach, z + reach);
    for (let cx = c0.cx; cx <= c1.cx; cx++) {
      for (let cz = c0.cz; cz <= c1.cz; cz++) {
        const range = r.cells.get(miamiCellKey(cx, cz));
        if (!range) continue;
        for (let i = range[0]; i < range[1]; i++) {
          const kind = MIAMI_FURNITURE_KINDS[r.kind[i]!]!;
          const k = this.kinds.get(kind)!;
          if (Math.hypot(r.x[i]! - x, r.z[i]! - z) > k.range + REPICK) continue;
          chosen.get(kind)!.push(i);
        }
      }
    }
    let drawn = 0;
    for (const k of this.kinds.values()) {
      const list = chosen.get(k.kind)!;
      this.counts[k.kind] = k.meshes.length ? list.length : 0;
      this.inRange[k.kind] = list.length;
      if (!k.meshes.length) continue;
      if (list.length > k.meshes[0]!.mesh.instanceMatrix.count) this.grow(k, list.length);
      for (let n = 0; n < list.length; n++) {
        const i = list[n]!;
        const wx = r.x[i]!;
        const wz = r.z[i]!;
        const world = this.m.compose(this.at.set(wx, miamiGroundY(wx, wz, this.field), wz), this.turn.setFromAxisAngle(this.up, r.yaw[i]!), this.one);
        for (const { mesh, local } of k.meshes) {
          mesh.setMatrixAt(n, this.m2.multiplyMatrices(world, local));
          if (mesh.instanceColor) mesh.setColorAt(n, this.colour.setHex(k.kind === 'bin' ? BIN_TINTS[binTint(wx, wz)]! : MIAMI_NEWS_COLOURS[r.variant[i]! % MIAMI_NEWS_COLOURS.length]!, THREE.SRGBColorSpace));
        }
      }
      for (const { mesh } of k.meshes) {
        mesh.count = list.length;
        mesh.visible = list.length > 0;
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        if (list.length) mesh.computeBoundingSphere();
      }
      drawn += list.length;
    }
    this.drawn = drawn;
    this.picked = true;
  }

  /** A kind's meshes made bigger (twice what's needed now): new instanced meshes over the same geometry and material. */
  private grow(k: KindMesh, need: number): void {
    const capacity = Math.max(64, 2 ** Math.ceil(Math.log2(need * 1.5)));
    k.meshes = k.meshes.map(({ mesh, local }) => {
      const next = this.instanced(mesh.geometry, mesh.material as THREE.Material, k.kind, capacity);
      next.castShadow = mesh.castShadow;
      mesh.removeFromParent();
      mesh.dispose();
      return { mesh: next, local };
    });
  }

  dispose(): void {
    this.disposed = true;
    this.group.removeFromParent();
    for (const k of this.kinds.values()) for (const { mesh } of k.meshes) mesh.dispose();
    this.kinds.clear();
    for (const g of this.geometries) g.dispose();
    this.geometries.length = 0;
    for (const m of this.materials) m.dispose();
    this.materials.length = 0;
    this.atlas?.dispose();
    this.atlas = null;
  }
}
