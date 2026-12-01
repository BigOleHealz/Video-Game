import * as THREE from 'three/webgpu';
import { withSyncPipelines } from './async-pipelines';

/** The private PMREMGenerator steps a bake is split into (three r187; see SkyLight.step for the fallback). */
interface PmremInternals {
  _renderCube(target: THREE.CubeRenderTarget, lod: number, material: THREE.Material): void;
  _applyPMREM(target: THREE.CubeRenderTarget): void;
}

/**
 * The prefilter levels each frame of a spread bake draws, after a frame that renders the sky itself. Level 1 (the
 * sharpest blurred level, 128 px a face, 256 samples a texel) is about half the work on its own; the rough levels are
 * small. Any level not listed (a different PMREM size) goes in the last frame.
 */
const LOD_GROUPS: readonly (readonly number[])[] = [[1], [0, 2], [3], [4, 5]];

/**
 * The sky baked into image-based lighting (a PMREM), always in the same render target. Keeping the target matters more
 * than anything else here: a new target is a new environment texture, which changes the cache key of every lit
 * material, and the next frame rebuilt the node shader of everything in view (about 90 materials and a second of
 * main-thread work on Low, every few minutes of the day).
 *
 * A small change of sky is baked over five frames (`request`, then `step` each frame) so no single frame pays for the
 * whole prefilter; for those frames the image light mixes the old and new sky's levels, which differ too little to see.
 * A first bake or a jump in the hour is done at once (`bakeNow`).
 */
export class SkyLight {
  private readonly pmrem: THREE.PMREMGenerator;
  private readonly scene = new THREE.Scene();
  private target: THREE.CubeRenderTarget | null = null;
  /** Which prefilter levels `_renderCube` may draw right now, or null for all of them. */
  private allowed: ReadonlySet<number> | null = null;
  /** The next stage of a spread bake: 0 renders the sky, 1.. the LOD_GROUPS; -1 when idle. */
  private stage = -1;
  /** The sky changed again during a spread bake: start another once this one is done. */
  private again = false;
  private readonly internals: PmremInternals | null;

  constructor(private readonly renderer: THREE.WebGPURenderer, sky: THREE.Mesh) {
    // Its own generator: the shared one's source cube is reused by other captures (the resort tower's reflection)
    // that could land between two stages.
    this.pmrem = new THREE.PMREMGenerator(renderer);
    // A clone sharing the sky's material, so it follows every uniform the live sky gets.
    this.scene.add(sky.clone());
    const p = this.pmrem as unknown as Partial<PmremInternals>;
    if (typeof p._renderCube === 'function' && typeof p._applyPMREM === 'function') {
      const render = p._renderCube.bind(this.pmrem);
      p._renderCube = (target, lod, material) => {
        if (this.allowed === null || this.allowed.has(lod)) render(target, lod, material);
      };
      this.internals = p as PmremInternals;
    } else {
      this.internals = null;
    }
  }

  /** The environment texture: the same object for the life of this SkyLight once the first bake has run. */
  get texture(): THREE.Texture | null {
    return this.target?.texture ?? null;
  }

  /** True while a spread bake is part done. */
  get baking(): boolean {
    return this.stage >= 0;
  }

  /** Bakes the whole sky now. */
  bakeNow(): void {
    this.stage = -1;
    this.again = false;
    this.allowed = null;
    // Synchronous compiles: a background one skips the sky and bakes a black environment (async-pipelines.ts).
    this.target = withSyncPipelines(this.renderer, () => this.pmrem.fromScene(this.scene, 0, 0.1, 100, { renderTarget: this.target }));
  }

  /**
   * Starts a bake spread over the next frames' `step` calls. During one, the sky is baked again after it: restarting
   * would never finish while the sky changes faster than a bake takes (the fast `?cycle` day under a slow renderer).
   */
  request(): void {
    if (!this.target || !this.internals) this.bakeNow();
    else if (this.stage > 0) this.again = true;
    else this.stage = 0;
  }

  /** Runs the next stage of a spread bake, if one is under way. Call once a frame. */
  step(): void {
    if (this.stage < 0 || !this.target || !this.internals) return;
    withSyncPipelines(this.renderer, () => this.runStage());
    if (this.stage < LOD_GROUPS.length) this.stage++;
    else {
      this.stage = this.again ? 0 : -1;
      this.again = false;
    }
  }

  /** Draws the current stage of a spread bake. */
  private runStage(): void {
    if (!this.target || !this.internals) return;
    try {
      if (this.stage === 0) {
        // The sky into the source cube only: every prefilter level is held back.
        this.allowed = new Set();
        this.pmrem.fromScene(this.scene, 0, 0.1, 100, { renderTarget: this.target });
      } else {
        const last = this.stage === LOD_GROUPS.length;
        const group = new Set(LOD_GROUPS[this.stage - 1]);
        if (last) {
          const levels = this.target.texture.mipmaps.length;
          for (let lod = 0; lod < levels; lod++) if (!LOD_GROUPS.some((g) => g.includes(lod))) group.add(lod);
        }
        this.allowed = group;
        this.internals._applyPMREM(this.target);
      }
    } finally {
      this.allowed = null;
    }
  }

  dispose(): void {
    this.target?.dispose();
    this.target = null;
    this.pmrem.dispose();
  }
}
