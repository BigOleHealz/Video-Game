import * as THREE from 'three/webgpu';
import { mix, mrt, normalView, output, pass, renderOutput, saturation, uniform, vec4 } from 'three/tsl';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { smaa } from 'three/addons/tsl/display/SMAANode.js';
import type { QualityProfile } from './quality';

/**
 * The scene pass's outputs when ambient occlusion is on: the colour, and view-space normals for GTAO.
 *
 * Only opaque surfaces may write the normal. An MRT target that isn't the colour defaults to no blending, so every
 * transparent quad (mist puffs, water sheets, smoke, glass) used to overwrite the normals across its whole rectangle,
 * even where it is fully clear, while the depth under it stayed the ground's. GTAO then read the ground as a slope
 * facing the camera and stamped a dark square of occlusion wherever such a quad stood: the growing squares on the
 * casino fountain's pool were its mist puffs. So the normal is written with alpha 0 and the material's own blending:
 * opaque materials don't blend and write it as before, transparent ones blend it away to nothing.
 */
export function aoTargets(): ReturnType<typeof mrt> {
  return mrt({ output, normal: vec4(normalView, 0) }).setBlendMode('normal', new THREE.BlendMode(THREE.MaterialBlending));
}

/** How much of the ambient occlusion term reaches the image. Full strength also darkens direct sun. */
const AO_STRENGTH = 0.75;
const DAY_BLOOM_THRESHOLD = 20;
const NIGHT_BLOOM_THRESHOLD = 1.2;
/**
 * The daytime grade, applied to the display image after tone mapping: +15% saturation and slightly deeper midtones
 * (a gamma over 1). It fades out with the night factor so dusk and night keep their own colour (the lamps and the
 * night sky are already saturated). +30% was tried and turned the palms lime green.
 */
export const DAY_SATURATION = 1.15;
export const DAY_MIDTONE_GAMMA = 1.1;

/** The grade's saturation and gamma for a night factor (0 day .. 1 night). Neutral (1, 1) at full night. */
export function gradeFor(night: number): { saturation: number; gamma: number } {
  const day = 1 - Math.min(1, Math.max(0, night));
  return { saturation: 1 + (DAY_SATURATION - 1) * day, gamma: 1 + (DAY_MIDTONE_GAMMA - 1) * day };
}

export interface Frame {
  render(): void;
  /**
   * Compiles every pipeline the scene pass draws with, in parallel and a slice at a time (the page keeps answering), into
   * the same render target and buffers the frame renders to, so the first frame finds them ready.
   */
  compile(onProgress: (done: number) => void): Promise<void>;
  /** 0 by day, 1 at night: moves the bloom threshold so only lights bloom. */
  setNight(night: number): void;
  /**
   * Under water there are no contact shadows worth the name (the light is diffuse), and the water's own light shafts
   * and specks, transparent but in the normal buffer, would be shaded as dark slabs: ambient occlusion is off there.
   */
  setUnderwater(under: boolean): void;
  dispose(): void;
}

/**
 * The frame: scene pass, then GTAO, bloom and SMAA as the quality tier allows. With every
 * effect off (Low) it renders straight to the canvas with no extra passes.
 */
export function createFrame(renderer: THREE.WebGPURenderer, scene: THREE.Scene, camera: THREE.Camera, profile: QualityProfile): Frame {
  if (!profile.ssao && !profile.bloom && !profile.antialias) {
    const compile = async (onProgress: (done: number) => void): Promise<void> => {
      await renderer.compileAsync(scene, camera, null, (e: ProgressEvent) => { if (e.total) onProgress(e.loaded / e.total); });
    };
    return { render: () => renderer.render(scene, camera), compile, setNight: () => {}, setUnderwater: () => {}, dispose: () => {} };
  }
  const pipeline = new THREE.RenderPipeline(renderer);
  const scenePass = pass(scene, camera);
  const disposables: { dispose(): void }[] = [scenePass];
  let color = scenePass.getTextureNode('output');
  let image: THREE.Node<'vec4'> = color;
  const aoStrength = uniform(AO_STRENGTH);
  const gradeSat = uniform(DAY_SATURATION);
  const gradeGamma = uniform(DAY_MIDTONE_GAMMA);
  if (profile.ssao) {
    scenePass.setMRT(aoTargets());
    color = scenePass.getTextureNode('output');
    const aoPass = ao(scenePass.getTextureNode('depth'), scenePass.getTextureNode('normal'), camera);
    aoPass.resolutionScale = 0.5;
    disposables.push(aoPass);
    const occlusion = mix(1, aoPass.getTextureNode().r, aoStrength);
    image = vec4(color.rgb.mul(occlusion), color.a);
  }
  let glow: ReturnType<typeof bloom> | null = null;
  if (profile.bloom) {
    // Threshold in linear HDR. At night only lamps and lit windows pass 1.2. By day the sky and
    // sunlit walls are far brighter than that, and a low threshold veils the whole frame in haze.
    glow = bloom(image, 0.25, 0.4, DAY_BLOOM_THRESHOLD);
    disposables.push(glow);
    image = vec4(image.rgb.add(glow.rgb), image.a);
  }
  if (profile.antialias) {
    // SMAA works on the display image, so tone map and convert first.
    pipeline.outputColorTransform = false;
    const shown = renderOutput(image);
    const graded = vec4(saturation(shown.rgb, gradeSat).clamp(0, 1).pow(gradeGamma), shown.a);
    const aa = smaa(graded);
    disposables.push(aa);
    pipeline.outputNode = aa;
  } else {
    pipeline.outputNode = image;
  }
  return {
    render: () => pipeline.render(),
    compile: async (onProgress) => {
      // The pass sets up its own target and buffers (as its render does) and compiles through the renderer; the
      // renderer's progress is passed on for the length of it.
      const compileAsync = renderer.compileAsync;
      renderer.compileAsync = (s, c, target = null, progress = null) =>
        compileAsync.call(renderer, s, c, target, progress ?? ((e: ProgressEvent) => { if (e.total) onProgress(e.loaded / e.total); }));
      try {
        await scenePass.compileAsync(renderer);
      } finally {
        renderer.compileAsync = compileAsync;
      }
    },
    setUnderwater: (under: boolean) => {
      aoStrength.value = under ? 0 : AO_STRENGTH;
    },
    setNight: (night: number) => {
      const grade = gradeFor(night);
      gradeSat.value = grade.saturation;
      gradeGamma.value = grade.gamma;
      if (glow) glow.threshold.value = NIGHT_BLOOM_THRESHOLD + (DAY_BLOOM_THRESHOLD - NIGHT_BLOOM_THRESHOLD) * (1 - night);
    },
    dispose: () => {
      for (const d of disposables) d.dispose();
      pipeline.dispose();
    },
  };
}
