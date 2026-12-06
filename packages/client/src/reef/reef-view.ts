import * as THREE from 'three/webgpu';
import { attribute, cos, float, mix, normalWorld, positionLocal, sin, smoothstep, texture, time, uv, vec3, vertexColor } from 'three/tsl';
import { CoralKind, CORAL_KINDS, REEF_SITES, reefPieces, seabedY, treasureSpots, WATER_LEVEL, waterClarity, WRECKS, type Land, type ReefPiece } from '@game/shared';
import type { AssetLibrary } from '../assets';
import { causticLight, throughWater } from './water-light';
import { seaFan, seaFanTexture, seaRod, staghorn, tubeSponge } from './soft-corals';
import { SEE_THROUGH } from '../underwater';

/** The scanned kinds' models (assets/models/reef), by CoralKind. */
export const REEF_MODELS: Partial<Record<CoralKind, string>> = {
  [CoralKind.BrainCoral]: 'reef/brain-coral',
  [CoralKind.BoulderStar]: 'reef/boulder-star',
  [CoralKind.LobedStar]: 'reef/lobed-star',
  [CoralKind.Elkhorn]: 'reef/elkhorn',
  [CoralKind.BarrelSponge]: 'reef/barrel-sponge',
};

/** Code-built variants per kind (instances pick one by their index). */
const VARIANTS = 3;

/** How the reef is drawn on a tier: pieces kept (1 = all), how far out, and where the full-detail scans give way. */
export interface ReefQuality {
  keep: number;
  range: number;
  lod0: number;
  /** Seen through the surface from a boat or the shore (only tiers whose water refracts show the bottom). */
  fromAbove: boolean;
}

export function reefQuality(tier: 'low' | 'medium' | 'high', refraction: boolean): ReefQuality {
  if (tier === 'low') return { keep: 0.5, range: 32, lod0: 0, fromAbove: false };
  if (tier === 'medium') return { keep: 1, range: 46, lod0: 12, fromAbove: refraction };
  return { keep: 1, range: 60, lod0: 20, fromAbove: refraction };
}

interface Batch {
  /** Pieces drawn by this batch, with their matrices. */
  pieces: ReefPiece[];
  matrices: THREE.Matrix4[];
  /** One instanced mesh per LOD (code-built kinds have one). Filled when loaded. */
  meshes: THREE.InstancedMesh[];
  /** Per mesh: the model's own node transform (quantized glTF positions are scaled back to metres by it). */
  bases: THREE.Matrix4[];
  model?: string | undefined;
}

const q = new THREE.Quaternion();
const tiltQ = new THREE.Quaternion();
const axis = new THREE.Vector3();
const pos = new THREE.Vector3();
const placed = new THREE.Matrix4();
const scl = new THREE.Vector3();

/**
 * The reefs as drawn: photogrammetry coral heads and sponges (instanced, two levels of detail), code-built sea fans,
 * rods, staghorn and tube sponges swaying in the current, and the wreck. Nothing is loaded until the camera first
 * comes near a reef under water (or low over one on tiers that see through the surface), and only pieces in range
 * are drawn.
 */
export class ReefView {
  readonly group = new THREE.Group();
  private batches: Batch[] = [];
  private materials: THREE.Material[] = [];
  private geometries: THREE.BufferGeometry[] = [];
  private textures: THREE.Texture[] = [];
  private requested = false;
  private disposed = false;
  private last = new THREE.Vector3(Infinity, 0, 0);
  private wrecks: THREE.Mesh[] = [];
  /** Pieces drawn last update (for tests and the debug hook). */
  drawn = 0;
  readonly pieces: ReefPiece[];

  constructor(
    private readonly assets: AssetLibrary | null,
    private readonly lands: readonly Land[],
    private readonly quality: ReefQuality,
  ) {
    this.group.name = 'reefs';
    this.group.visible = false;
    const all = reefPieces(lands, treasureSpots(lands));
    // Thin evenly on low tiers: keep every n-th piece of each site.
    const step = Math.max(1, Math.round(1 / quality.keep));
    this.pieces = all.filter((_p, i) => i % step === 0);
    for (let k = 0; k < CORAL_KINDS; k++) {
      const scanned = REEF_MODELS[k as CoralKind];
      const variants = scanned ? 1 : VARIANTS;
      for (let v = 0; v < variants; v++) {
        const pieces = this.pieces.filter((p, i) => p.kind === k && (scanned ? true : i % VARIANTS === v));
        if (!pieces.length) continue;
        this.batches.push({ pieces, matrices: pieces.map(matrixOf), meshes: [], bases: [], model: scanned });
      }
    }
  }

  /** The reef site nearest (x, z), and how far outside its edge that is (negative inside). */
  static nearestSite(x: number, z: number): number {
    let best = Infinity;
    for (const s of REEF_SITES) best = Math.min(best, Math.hypot(s.x - x, s.z - z) - s.radius);
    return best;
  }

  /** Each frame with the camera. */
  update(camera: THREE.Camera): void {
    const c = camera.position;
    const under = c.y < WATER_LEVEL;
    const nearSite = ReefView.nearestSite(c.x, c.z) < this.quality.range;
    // From above only where the water is clear enough to see the bed (never through the murk off the city).
    const visible = nearSite && (under || (this.quality.fromAbove && c.y < WATER_LEVEL + 30 && waterClarity(c.x, c.z) > SEE_THROUGH));
    this.group.visible = visible;
    if (!visible) {
      this.drawn = 0;
      return;
    }
    if (!this.requested) this.load();
    if (c.distanceToSquared(this.last) < 1.5 * 1.5) return;
    this.last.copy(c);
    this.rebucket(c);
  }

  /** Puts each batch's pieces in range into its near or far mesh. */
  private rebucket(c: THREE.Vector3): void {
    const range2 = this.quality.range ** 2;
    const lod02 = this.quality.lod0 ** 2;
    let drawn = 0;
    for (const b of this.batches) {
      if (!b.meshes.length) continue;
      const counts = b.meshes.map(() => 0);
      b.pieces.forEach((p, i) => {
        const d2 = (p.x - c.x) ** 2 + (p.z - c.z) ** 2;
        if (d2 > range2) return;
        const lod = b.meshes.length > 1 && d2 > lod02 ? 1 : 0;
        b.meshes[lod]!.setMatrixAt(counts[lod]!++, placed.multiplyMatrices(b.matrices[i]!, b.bases[lod]!));
      });
      b.meshes.forEach((m, k) => {
        m.count = counts[k]!;
        m.instanceMatrix.needsUpdate = true;
        drawn += counts[k]!;
      });
    }
    this.drawn = drawn;
  }

  private load(): void {
    this.requested = true;
    // Code-built pieces: ready at once.
    const fanTexture = seaFanTexture();
    this.textures.push(fanTexture);
    let variantIndex = 0;
    let lastKind = -1;
    for (const b of this.batches) {
      if (b.model) continue;
      const kind = b.pieces[0]!.kind;
      variantIndex = kind === lastKind ? variantIndex + 1 : 0;
      lastKind = kind;
      const seed = 101 + kind * 31 + variantIndex * 7;
      const geometry = kind === CoralKind.SeaFan ? seaFan(seed) : kind === CoralKind.SeaRod ? seaRod(seed) : kind === CoralKind.Staghorn ? staghorn(seed) : tubeSponge(seed);
      this.geometries.push(geometry);
      const material = softMaterial(kind, kind === CoralKind.SeaFan ? fanTexture : null);
      this.materials.push(material);
      this.addMeshes(b, [geometry], material, [new THREE.Matrix4()]);
    }
    if (!this.assets) return;
    for (const b of this.batches) {
      const id = b.model;
      if (!id || !this.assets.has(id)) continue;
      const lods = this.quality.lod0 > 0 ? [0, 1] : [1];
      void Promise.all(lods.map((l) => this.assets!.gltf(id, l)))
        .then((gltfs) => {
          if (this.disposed) return;
          const meshes = gltfs.map((g) => firstMesh(g.scene));
          const material = scanMaterial(meshes[0]!.material as THREE.MeshStandardMaterial);
          this.materials.push(material);
          this.addMeshes(b, meshes.map((m) => m.geometry), material, meshes.map((m) => m.matrixWorld.clone()));
          this.last.set(Infinity, 0, 0);
        })
        .catch((e: unknown) => console.warn(`reef model ${id} failed to load`, e));
    }
    for (const w of WRECKS) {
      const id = `reef/${w.model}`;
      if (!this.assets.has(id)) continue;
      void this.assets
        .gltf(id, this.quality.lod0 > 0 ? 0 : 1)
        .then((g) => {
          if (this.disposed) return;
          const src = firstMesh(g.scene);
          const material = scanMaterial(src.material as THREE.MeshStandardMaterial);
          this.materials.push(material);
          const mesh = new THREE.Mesh(src.geometry, material);
          mesh.name = w.model;
          // The scan's own sand sits at its origin; settle it a little into ours so only the timbers stand proud.
          const at = new THREE.Matrix4().compose(new THREE.Vector3(w.x, seabedY(this.lands, w.x, w.z) - 0.55, w.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), w.yaw), new THREE.Vector3(1, 1, 1));
          mesh.matrixAutoUpdate = false;
          mesh.matrix.multiplyMatrices(at, src.matrixWorld);
          this.wrecks.push(mesh);
          this.group.add(mesh);
        })
        .catch((e: unknown) => console.warn('wreck failed to load', e));
    }
  }

  private addMeshes(b: Batch, geometries: THREE.BufferGeometry[], material: THREE.Material, bases: THREE.Matrix4[]): void {
    b.bases = bases;
    b.meshes = geometries.map((g, lod) => {
      const m = new THREE.InstancedMesh(g, material, b.pieces.length);
      m.name = `reef-${b.model ?? `kind-${b.pieces[0]!.kind}`}-lod${lod}`;
      m.count = 0;
      m.frustumCulled = false;
      m.castShadow = false;
      m.receiveShadow = false;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.group.add(m);
      return m;
    });
  }

  dispose(): void {
    this.disposed = true;
    for (const b of this.batches) for (const m of b.meshes) m.dispose();
    for (const m of this.materials) m.dispose();
    for (const g of this.geometries) g.dispose();
    for (const t of this.textures) t.dispose();
    this.group.clear();
    this.batches = [];
    this.wrecks = [];
  }
}

function matrixOf(p: ReefPiece): THREE.Matrix4 {
  q.setFromAxisAngle(axis.set(0, 1, 0), p.yaw);
  tiltQ.setFromAxisAngle(axis.set(Math.cos(p.tiltYaw), 0, Math.sin(p.tiltYaw)), p.tilt);
  q.premultiply(tiltQ);
  return new THREE.Matrix4().compose(pos.set(p.x, p.y, p.z), q, scl.setScalar(p.scale));
}

export function firstMesh(root: THREE.Object3D): THREE.Mesh {
  root.updateMatrixWorld(true);
  let found: THREE.Mesh | null = null;
  root.traverse((o) => {
    if (!found && (o as THREE.Mesh).isMesh) found = o as THREE.Mesh;
  });
  if (!found) throw new Error('reef model has no mesh');
  return found;
}

/** A scanned coral: its photo texture, lit through the water, with the caustics playing over its upper faces. */
export function scanMaterial(source: THREE.MeshStandardMaterial): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.85, metalness: 0 });
  const base = source.map ? texture(source.map).rgb : vec3(0.5, 0.45, 0.4);
  // The scans were shot by ambient light under water, so they're already blue: give back some of the warm colour a
  // diver's eye (and the game's own water tint) takes out, and a little saturation.
  const grey = base.dot(vec3(0.3, 0.55, 0.15));
  const warmed = mix(vec3(grey), base, 1.35).mul(vec3(1.3, 1.02, 0.82)).max(0);
  // Texels the scan's water left blue-grey (bluer than red: few reef corals are) go to the tan and gold of living coral
  // at the same lightness; the sea's own blue comes back from throughWater, by depth, as for everything else.
  const cast = smoothstep(0.0, 0.12, base.z.sub(base.x));
  const restored = mix(warmed, vec3(grey).mul(vec3(1.32, 1.04, 0.66)), cast.mul(0.75));
  m.colorNode = throughWater(restored);
  m.emissiveNode = causticLight(0.9).mul(restored).mul(normalWorld.y.max(0));
  return m;
}

/** Colours of the code-built kinds (multiplied over their vertex colours). */
const SOFT_TINT: Partial<Record<CoralKind, number>> = {
  [CoralKind.SeaFan]: 0x8a3f9e,
  [CoralKind.SeaRod]: 0xffffff,
  [CoralKind.Staghorn]: 0xffffff,
  [CoralKind.TubeSponge]: 0xffffff,
};
/** How far the current bends each kind's tips (m). */
const SWAY: Partial<Record<CoralKind, number>> = {
  [CoralKind.SeaFan]: 0.07,
  [CoralKind.SeaRod]: 0.12,
  [CoralKind.Staghorn]: 0,
  [CoralKind.TubeSponge]: 0.01,
};

/** The code-built kinds' material (shared with the outcrops' growth). */
export function softMaterial(kind: CoralKind, fan: THREE.Texture | null): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, metalness: 0 });
  const tint = new THREE.Color(SOFT_TINT[kind] ?? 0xffffff);
  const base = vertexColor().rgb.mul(vec3(tint.r, tint.g, tint.b));
  m.colorNode = throughWater(base);
  m.emissiveNode = causticLight(0.7).mul(base).mul(normalWorld.y.abs());
  const amp = SWAY[kind] ?? 0;
  if (amp > 0) {
    // The surge rocks the tips to and fro; the instance matrix has already put positionLocal in world space.
    const w = attribute('sway', 'float');
    const phase = positionLocal.x.mul(0.31).add(positionLocal.z.mul(0.23));
    const bend = w.mul(w).mul(amp);
    m.positionNode = positionLocal.add(vec3(sin(time.mul(0.9).add(phase)).mul(bend), float(0), cos(time.mul(0.7).add(phase)).mul(bend).mul(0.6)));
  }
  if (fan) {
    m.opacityNode = texture(fan, uv()).a;
    m.alphaTest = 0.5;
    m.side = THREE.DoubleSide;
  }
  if (kind === CoralKind.TubeSponge) m.side = THREE.DoubleSide;
  return m;
}
