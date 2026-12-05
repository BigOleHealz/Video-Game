import * as THREE from 'three/webgpu';
import { texture } from 'three/tsl';
import type { AssetLibrary } from './assets';

/**
 * The texture sets Palm Cay and its Sunbreak Caves are drawn with (assets/materials, from Poly Haven, CC0): coral
 * limestone for the ironshore, outcrops and the caves' rims, a cracked rock face for the caves' walls, coral grit for
 * their floor, and leaf litter for the ground under the scrub. Fetched once, when the key first comes near (never at the
 * spawn), and swapped into every node that asked for them; a flat colour stands in until then.
 */
export type PalmSet = 'coral-rock' | 'cave-rock' | 'coral-grit' | 'leaf-litter';

const FLAT: Record<PalmSet, [number, number, number]> = {
  'coral-rock': [150, 140, 122],
  'cave-rock': [140, 124, 104],
  'coral-grit': [176, 160, 132],
  'leaf-litter': [104, 82, 60],
};

export class PalmCayTextures {
  private readonly flat = new Map<PalmSet, THREE.DataTexture>();
  private readonly nodes = new Map<PalmSet, THREE.TextureNode[]>();
  private readonly held: THREE.Texture[] = [];
  private requested = false;
  private disposed = false;

  constructor(
    private readonly assets: AssetLibrary | null,
    private readonly tier: 'low' | 'medium' | 'high',
  ) {}

  /** A texture node over `set`'s colour map at `uv` (metres over the set's tile, as the caller scales it). */
  node(set: PalmSet, uv: Parameters<typeof texture>[1]) {
    let flat = this.flat.get(set);
    if (!flat) {
      const [r, g, b] = FLAT[set];
      flat = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1, THREE.RGBAFormat);
      flat.wrapS = flat.wrapT = THREE.RepeatWrapping;
      flat.colorSpace = THREE.SRGBColorSpace;
      flat.needsUpdate = true;
      this.flat.set(set, flat);
    }
    const n = texture(flat, uv);
    const list = this.nodes.get(set) ?? [];
    list.push(n);
    this.nodes.set(set, list);
    return n;
  }

  /** Fetches every set asked for so far (once). */
  load(): void {
    if (this.requested || !this.assets) return;
    this.requested = true;
    const assets = this.assets;
    for (const [set, nodes] of this.nodes) {
      const entry = assets.material(set);
      if (!entry) continue;
      const file = assets.setMaps(entry, this.tier === 'low' ? 512 : 1024).color;
      void assets.setTexture(file, { srgb: true, tile: 1, anisotropy: this.tier === 'low' ? 2 : 8 }).then((t) => {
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
