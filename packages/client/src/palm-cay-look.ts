import * as THREE from 'three/webgpu';
import { texture } from 'three/tsl';
import type { AssetLibrary } from './assets';

/**
 * The texture sets Palm Cay and its Sunbreak Caves are drawn with (assets/materials, from Poly Haven, CC0): coral
 * limestone for the ironshore, outcrops and the caves' rims, a cracked rock face for the caves' walls, coral grit for
 * their floor, and leaf litter for the ground under the scrub. Fetched once, when the key first comes near (never at the
 * spawn), and swapped into every node that asked for them; a flat colour stands in until then.
 */
export type PalmSet = 'ironshore' | 'cave-rock' | 'coral-grit' | 'leaf-litter' | 'sawgrass-mat';

const FLAT: Record<PalmSet, [number, number, number]> = {
  ironshore: [150, 140, 122],
  'cave-rock': [140, 124, 104],
  'coral-grit': [176, 160, 132],
  'leaf-litter': [104, 82, 60],
  // Neutral grey: its mean, so the shell keeps its colour until the blades arrive.
  'sawgrass-mat': [128, 128, 128],
};

export class PalmCayTextures {
  private readonly flat = new Map<string, THREE.DataTexture>();
  /** Nodes per set and map ('ironshore' is the colour map, 'ironshore:normal' the normal map). */
  private readonly nodes = new Map<string, THREE.TextureNode[]>();
  private readonly held: THREE.Texture[] = [];
  private requested = false;
  private disposed = false;

  constructor(
    private readonly assets: AssetLibrary | null,
    private readonly tier: 'low' | 'medium' | 'high',
  ) {}

  /** A texture node over `set`'s colour map at `uv` (metres over the set's tile, as the caller scales it). */
  node(set: PalmSet, uv: Parameters<typeof texture>[1]) {
    return this.make(set, set, FLAT[set], true, uv);
  }

  /** A texture node over `set`'s normal map (OpenGL convention, linear), flat until it arrives. */
  normalNode(set: PalmSet, uv: Parameters<typeof texture>[1]) {
    return this.make(`${set}:normal`, set, [128, 128, 255], false, uv);
  }

  private make(key: string, set: PalmSet, rgb: [number, number, number], srgb: boolean, uv: Parameters<typeof texture>[1]) {
    void set;
    let flat = this.flat.get(key);
    if (!flat) {
      const [r, g, b] = rgb;
      flat = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1, THREE.RGBAFormat);
      flat.wrapS = flat.wrapT = THREE.RepeatWrapping;
      if (srgb) flat.colorSpace = THREE.SRGBColorSpace;
      flat.needsUpdate = true;
      this.flat.set(key, flat);
    }
    const n = texture(flat, uv);
    const list = this.nodes.get(key) ?? [];
    list.push(n);
    this.nodes.set(key, list);
    return n;
  }

  /** Fetches every set asked for so far (once). */
  load(): void {
    if (this.requested || !this.assets) return;
    this.requested = true;
    const assets = this.assets;
    for (const [key, nodes] of this.nodes) {
      const [set, map] = key.split(':') as [PalmSet, string | undefined];
      const entry = assets.material(set);
      if (!entry) continue;
      const maps = assets.setMaps(entry, this.tier === 'low' ? 512 : 1024);
      const file = map === 'normal' ? maps.normal : maps.color;
      if (!file) continue;
      void assets.setTexture(file, { srgb: map !== 'normal', tile: 1, anisotropy: this.tier === 'low' ? 2 : 8 }).then((t) => {
        if (this.disposed) {
          assets.releaseTexture(t);
          return;
        }
        this.held.push(t);
        for (const n of nodes) n.value = t;
      }, () => undefined);
    }
  }

  dispose(): void {
    this.disposed = true;
    for (const t of this.held) this.assets?.releaseTexture(t);
    this.held.length = 0;
    for (const t of this.flat.values()) t.dispose();
    this.flat.clear();
    this.nodes.clear();
  }
}
