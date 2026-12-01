import * as THREE from 'three/webgpu';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import type { AssetLibrary } from './assets';
import { withSyncPipelines } from './async-pipelines';

/**
 * Image-based light for pocket interiors: an equirectangular HDR of a real lit hall (assets/environments), prefiltered
 * once into a PMREM so polished marble, gold and glass pick up chandeliers and warm walls. Loaded the first time a room
 * asks for it and kept for the world session (about 1.6 MB download, a few MB of GPU memory), freed with the world.
 */
export class InteriorLight {
  private readonly cache = new Map<string, Promise<THREE.Texture | null>>();
  private readonly targets: THREE.RenderTarget[] = [];
  private disposed = false;

  constructor(
    private readonly renderer: THREE.WebGPURenderer,
    private readonly pmrem: THREE.PMREMGenerator,
    private readonly assets: AssetLibrary | null,
  ) {}

  load(name: string): Promise<THREE.Texture | null> {
    let p = this.cache.get(name);
    if (p) return p;
    const file = this.assets?.environment(name);
    if (!file || !this.assets) p = Promise.resolve(null);
    else {
      p = new RGBELoader()
        .loadAsync(this.assets.url(file))
        .then((hdr) => {
          if (this.disposed) {
            hdr.dispose();
            return null;
          }
          hdr.mapping = THREE.EquirectangularReflectionMapping;
          // Kept, not redrawn: compile synchronously or the bake can come out black (async-pipelines.ts).
          const target = withSyncPipelines(this.renderer, () => this.pmrem.fromEquirectangular(hdr));
          hdr.dispose();
          this.targets.push(target);
          return target.texture;
        })
        .catch((e: unknown) => {
          console.warn(`interior light ${name} failed to load`, e);
          return null;
        });
    }
    this.cache.set(name, p);
    return p;
  }

  dispose(): void {
    this.disposed = true;
    for (const t of this.targets) t.dispose();
    this.targets.length = 0;
    this.cache.clear();
  }
}
