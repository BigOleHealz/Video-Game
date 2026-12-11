import * as THREE from 'three/webgpu';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import type { MiamiTableEntry, MiamiTableId } from '@game/shared/miami-tables';

/** Written by tools/assets (`pnpm assets`). Assets are referenced by id, never by path. */
export interface AssetManifest {
  version: number;
  models: Record<string, ModelEntry>;
  /** Clip sets by id, e.g. "rocketbox/female": in-place clips for one skeleton (see tools/rig). */
  clips?: Record<string, { file: string; clips: Record<string, { duration: number; groundSpeed: number }> }>;
  /** PBR texture sets by name; `tile` is the metres one repeat covers. */
  materials?: Record<string, MaterialEntry>;
  /** Equirectangular HDR environments for interiors, as built file names. */
  environments?: Record<string, string>;
  /** Real Miami's data tables by id (`miami/ground`, ...), read only by the lazy Miami chunk (miami/miami-tables.ts). */
  miami?: Record<string, MiamiTableEntry>;
}

export interface MaterialEntry {
  tile: number;
  /** `normal` is left out for a set whose normal map is flat (it would bend no light, only cost memory). */
  sizes: Record<512 | 1024, { color: string; normal?: string; orm: string }>;
}

/** How a texture-set map is sampled. Everyone asking for the same file with the same settings shares one texture. */
export interface SetTextureOptions {
  srgb: boolean;
  /** Metres one repeat covers (the set's `tile`); 1 leaves the UVs as they are. */
  tile?: number;
  anisotropy: number;
}

export interface ModelEntry {
  /** LOD0 first, then progressively simpler. Paths relative to the manifest. */
  lods: { file: string; triangles: number; bytes: number }[];
}

const BASE = `${import.meta.env.BASE_URL}game-assets/`;

export class AssetLibrary {
  private loader: GLTFLoader;
  private ktx2: KTX2Loader;
  private manifest: AssetManifest | null = null;
  private cache = new Map<string, Promise<GLTF>>();
  /** The models loaded so far (what `cache` has resolved to). */
  private loaded: GLTF[] = [];
  /** Model textures by picture and sampling (`shareTextures`), so a picture in several files uploads once. */
  private pictures = new Map<string, THREE.Texture>();
  /** Texture-set maps by file and sampling, with how many holders each has (`setTexture` / `releaseTexture`). */
  private shared = new Map<string, { texture: Promise<THREE.Texture>; holders: number }>();
  private sharedKeys = new WeakMap<THREE.Texture, string>();
  private textureLoader = new THREE.TextureLoader();
  /** KTX2 transcodes queued now, and each finished one's wait plus transcode time (ms). */
  readonly transcodes = { pending: 0, ms: [] as number[] };
  /** How long each texture-set map took from request to a texture (download plus transcode), for perf reports. */
  readonly mapLoads: { file: string; ms: number }[] = [];
  /** Largest ORM (roughness/AO) map side the tier draws (QualityProfile.ormTextureSize). */
  ormSize: 512 | 1024 = 1024;

  constructor(renderer: THREE.WebGPURenderer) {
    // The loader defaults to 4 transcoder threads. ETC1S transcodes in ~10 ms a map, so one or two keep up, and four
    // (per client) starved the main thread on small CPUs: two e2e clients on a CI runner fell behind on snapshots.
    const cores = typeof navigator === 'undefined' ? 4 : navigator.hardwareConcurrency || 4;
    this.ktx2 = new KTX2Loader().setTranscoderPath(`${import.meta.env.BASE_URL}basis/`).setWorkerLimit(cores >= 8 ? 2 : 1);
    this.ktx2.detectSupport(renderer);
    // Counts transcodes (material sets and the KTX2 textures inside models) for perf reports: how many are queued, and
    // how long each waited plus transcoded.
    const parse = this.ktx2.parse.bind(this.ktx2);
    this.ktx2.parse = (buffer, onLoad, onError) => {
      const started = performance.now();
      this.transcodes.pending++;
      const done = (): void => { this.transcodes.pending--; this.transcodes.ms.push(performance.now() - started); };
      return parse(buffer, (t) => { done(); onLoad?.(t); }, (e) => { done(); onError?.(e); });
    };
    this.loader = new GLTFLoader().setKTX2Loader(this.ktx2).setMeshoptDecoder(MeshoptDecoder);
  }

  /** Loads the manifest. Resolves false when the asset build hasn't been run (dev without `pnpm assets`). */
  async init(): Promise<boolean> {
    try {
      // Always revalidate: the manifest keeps its name across builds, and older servers sent it as
      // immutable, so a phone could hold a year-old copy that predates the building kit.
      const res = await fetch(`${BASE}manifest.json`, { cache: 'no-cache' });
      if (!res.ok) return false;
      this.manifest = (await res.json()) as AssetManifest;
      return true;
    } catch {
      return false;
    }
  }

  has(id: string): boolean {
    return !!this.manifest?.models[id];
  }

  /** How many LODs a model has (0 if it isn't in the manifest). */
  lods(id: string): number {
    return this.manifest?.models[id]?.lods.length ?? 0;
  }

  /** A model's triangles at `lod` (the simplest it has past its last), from the manifest; 0 if it isn't there. */
  triangles(id: string, lod = 0): number {
    const lods = this.manifest?.models[id]?.lods;
    return lods?.[Math.min(lod, lods.length - 1)]?.triangles ?? 0;
  }

  /** A Miami data table's manifest entry and URL by id (#1551), or null when the build has none. */
  miamiTable(id: MiamiTableId): { url: string; entry: MiamiTableEntry } | null {
    const entry = this.manifest?.miami?.[id];
    return entry ? { url: `${BASE}${entry.file}`, entry } : null;
  }

  material(name: string): MaterialEntry | null {
    return this.manifest?.materials?.[name] ?? null;
  }

  /** The built file of an interior lighting environment, or null without the asset build. */
  environment(name: string): string | null {
    return this.manifest?.environments?.[name] ?? null;
  }

  /** URL of a built file named in the manifest. */
  url(file: string): string {
    return BASE + file;
  }

  /** A texture set's map files at `size`, with its ORM map no larger than the tier's `ormSize`. */
  setMaps(entry: MaterialEntry, size: 512 | 1024): { color: string; normal: string | undefined; orm: string } {
    const maps = entry.sizes[size];
    const orm = (entry.sizes[Math.min(size, this.ormSize) as 512 | 1024] ?? maps).orm;
    return { color: maps.color, normal: maps.normal, orm };
  }

  /**
   * A texture-set map (manifest `materials`), shared: the kit, every interior and the foliage ask for the same sets, and
   * each used to upload its own copy (the roof set twice at spawn, 17 MB). Give each one back with `releaseTexture`; the
   * last holder's release frees it.
   */
  setTexture(file: string, o: SetTextureOptions): Promise<THREE.Texture> {
    const key = `${file}|${o.srgb ? 's' : 'l'}|${o.tile ?? 1}|${o.anisotropy}`;
    let entry = this.shared.get(key);
    if (!entry) {
      // Material sets are built as KTX2 (tools/assets/src/ktx2.ts): they stay block-compressed on the GPU, a quarter to an
      // eighth of the RGBA8 an image unpacks to. The transcode runs in the loader's workers, off the main thread.
      const started = performance.now();
      const load = file.endsWith('.ktx2') ? this.ktx2.loadAsync(BASE + file) : this.textureLoader.loadAsync(BASE + file);
      const texture = load.then((t) => {
        this.mapLoads.push({ file, ms: performance.now() - started });
        t.name = file;
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.repeat.setScalar(1 / (o.tile ?? 1));
        t.anisotropy = o.anisotropy;
        // Built files carry their own colour space too (sRGB colour maps, linear data maps); this keeps both kinds right.
        t.colorSpace = o.srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        this.sharedKeys.set(t, key);
        return t;
      });
      entry = { texture, holders: 0 };
      this.shared.set(key, entry);
      // A failed load isn't kept: the next ask tries again.
      texture.catch(() => { if (this.shared.get(key) === entry) this.shared.delete(key); });
    }
    entry.holders++;
    return entry.texture;
  }

  /** Gives back a texture from `setTexture`; the last holder's release frees it on the GPU. */
  releaseTexture(texture: THREE.Texture): void {
    const key = this.sharedKeys.get(texture);
    const entry = key === undefined ? undefined : this.shared.get(key);
    if (!entry || key === undefined) return;
    if (--entry.holders > 0) return;
    this.shared.delete(key);
    this.sharedKeys.delete(texture);
    texture.dispose();
  }

  /** The loaded glTF itself (shared, not cloned), for assets read as data such as the building kit. */
  gltf(id: string, lod = 0): Promise<GLTF> {
    const entry = this.manifest?.models[id];
    const file = entry?.lods[Math.min(lod, entry.lods.length - 1)]?.file;
    if (!file) return Promise.reject(new Error(`asset ${id} is not in the manifest`));
    return this.loadModel(file);
  }

  private loadModel(file: string): Promise<GLTF> {
    let gltf = this.cache.get(file);
    if (!gltf) {
      gltf = this.loader.loadAsync(BASE + file).then((g) => {
        frontFaceCards(g.scene);
        shareTextures(g.scene, this.pictures);
        this.loaded.push(g);
        return g;
      });
      this.cache.set(file, gltf);
    }
    return gltf;
  }

  /**
   * Every geometry and texture of the models loaded so far. Each model file loads once and its clones share these, so
   * they are bounded by the manifest and freed only with the library: the perf soak counts them apart from the rest,
   * since which ones a walk happens to draw first (a body, a stool, a fish) is not a leak.
   */
  modelResources(): { geometries: Set<THREE.BufferGeometry>; textures: Set<THREE.Texture> } {
    const geometries = new Set<THREE.BufferGeometry>();
    const textures = new Set<THREE.Texture>();
    for (const g of this.loaded) g.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.geometry) geometries.add(mesh.geometry);
      for (const m of (Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : []) as unknown as Record<string, unknown>[]) {
        for (const v of Object.values(m)) if ((v as THREE.Texture | null)?.isTexture) textures.add(v as THREE.Texture);
      }
    });
    return { geometries, textures };
  }

  /** Loads a model's chosen LOD once and returns a fresh clone of its scene. */
  async instantiate(id: string, lod = 0): Promise<THREE.Object3D> {
    const entry = this.manifest?.models[id];
    const file = entry?.lods[Math.min(lod, entry.lods.length - 1)]?.file;
    if (!file) throw new Error(`asset ${id} is not in the manifest`);
    const { scene } = await this.loadModel(file);
    return clone(scene);
  }

  /** Loads a clip set. Resolves null when the build doesn't have it. */
  async clipSet(id: string): Promise<{ clips: Map<string, THREE.AnimationClip>; info: Record<string, { duration: number; groundSpeed: number }> } | null> {
    const entry = this.manifest?.clips?.[id];
    if (!entry) return null;
    let gltf = this.cache.get(entry.file);
    if (!gltf) {
      gltf = this.loader.loadAsync(BASE + entry.file);
      this.cache.set(entry.file, gltf);
    }
    const { animations } = await gltf;
    return { clips: new Map(animations.map((clip) => [clip.name, clip])), info: entry.clips };
  }

  /** Frees every loaded geometry and texture. Clones share them, so call this only when nothing uses them. */
  async dispose(): Promise<void> {
    for (const pending of this.cache.values()) {
      const gltf = await pending.catch(() => null);
      gltf?.scene.traverse((object) => disposeObject(object));
    }
    this.cache.clear();
    this.loaded = [];
    this.pictures.clear();
    for (const { texture } of this.shared.values()) void texture.then((t) => t.dispose(), () => {});
    this.shared.clear();
    this.ktx2.dispose();
  }
}

/**
 * A Rocketbox character's alpha cards (hair, lashes, beards; material `<model>_opacity`) drawn front side only. Drawn
 * double-sided, the back of every card behind the scalp lit black through the gaps in the front ones: dark flecks
 * all over the hair up close.
 */
export function frontFaceCards(scene: THREE.Object3D): void {
  scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) if (m.name.endsWith('_opacity')) m.side = THREE.FrontSide;
  });
}

/** Texture names the asset pipeline gives by content (tools/assets/src/texture-names.ts). */
const CONTENT_NAME_PREFIX = 'content:';

/** A texture's picture and everything about how it is sampled: two textures with the same key draw the same. */
export function pictureKey(t: THREE.Texture): string | null {
  if (!t.name.startsWith(CONTENT_NAME_PREFIX)) return null;
  return [
    t.name,
    t.colorSpace,
    t.flipY,
    t.wrapS,
    t.wrapT,
    t.magFilter,
    t.minFilter,
    t.channel,
    t.offset.x,
    t.offset.y,
    t.repeat.x,
    t.repeat.y,
    t.rotation,
    t.center.x,
    t.center.y,
  ].join('|');
}

/**
 * Points every material in a freshly loaded model at the first loaded texture with the same picture and sampling. A
 * model's LODs keep the full-size texture wherever the source is already smaller than the LOD's cap (and a few models
 * share pictures), so without this one picture uploaded once per file: three copies of a supercar's paint at once.
 * Runs before anything renders the model, so the duplicates were never uploaded and are simply dropped.
 */
export function shareTextures(scene: THREE.Object3D, pictures: Map<string, THREE.Texture>): void {
  scene.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      const slots = material as unknown as Record<string, unknown>;
      for (const [slot, value] of Object.entries(slots)) {
        if (!(value instanceof THREE.Texture)) continue;
        const key = pictureKey(value);
        if (key === null) continue;
        const first = pictures.get(key);
        if (!first) pictures.set(key, value);
        else if (first !== value) slots[slot] = first;
      }
    }
  });
}

export function disposeObject(object: THREE.Object3D): void {
  const mesh = object as THREE.Mesh;
  if (!mesh.isMesh) return;
  mesh.geometry.dispose();
  const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  for (const material of materials) {
    for (const value of Object.values(material)) if (value instanceof THREE.Texture) value.dispose();
    material.dispose();
  }
}
