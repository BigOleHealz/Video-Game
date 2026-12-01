import * as THREE from 'three/webgpu';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';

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
}

export interface MaterialEntry {
  tile: number;
  sizes: Record<512 | 1024, { color: string; normal: string; orm: string }>;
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

  constructor(renderer: THREE.WebGPURenderer) {
    this.ktx2 = new KTX2Loader().setTranscoderPath(`${import.meta.env.BASE_URL}basis/`);
    this.ktx2.detectSupport(renderer);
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

  /** A model's triangles at `lod` (the simplest it has past its last), from the manifest; 0 if it isn't there. */
  triangles(id: string, lod = 0): number {
    const lods = this.manifest?.models[id]?.lods;
    return lods?.[Math.min(lod, lods.length - 1)]?.triangles ?? 0;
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

  /** The loaded glTF itself (shared, not cloned), for assets read as data such as the building kit. */
  gltf(id: string, lod = 0): Promise<GLTF> {
    const entry = this.manifest?.models[id];
    const file = entry?.lods[Math.min(lod, entry.lods.length - 1)]?.file;
    if (!file) return Promise.reject(new Error(`asset ${id} is not in the manifest`));
    let gltf = this.cache.get(file);
    if (!gltf) {
      gltf = this.loader.loadAsync(BASE + file);
      this.cache.set(file, gltf);
    }
    return gltf;
  }

  /** Loads a model's chosen LOD once and returns a fresh clone of its scene. */
  async instantiate(id: string, lod = 0): Promise<THREE.Object3D> {
    const entry = this.manifest?.models[id];
    const file = entry?.lods[Math.min(lod, entry.lods.length - 1)]?.file;
    if (!file) throw new Error(`asset ${id} is not in the manifest`);
    let gltf = this.cache.get(file);
    if (!gltf) {
      gltf = this.loader.loadAsync(BASE + file);
      this.cache.set(file, gltf);
    }
    const { scene } = await gltf;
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
    this.ktx2.dispose();
  }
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
