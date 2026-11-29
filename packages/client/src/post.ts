import * as THREE from 'three/webgpu';
import { mix, mrt, normalView, output, pass, renderOutput, vec4 } from 'three/tsl';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { smaa } from 'three/addons/tsl/display/SMAANode.js';
import type { QualityProfile } from './quality';

/** How much of the ambient occlusion term reaches the image. Full strength also darkens direct sun. */
const AO_STRENGTH = 0.75;

export interface Frame {
  render(): void;
  dispose(): void;
}

/**
 * The frame: scene pass, then GTAO, bloom and SMAA as the quality tier allows. With every
 * effect off (Low) it renders straight to the canvas with no extra passes.
 */
export function createFrame(renderer: THREE.WebGPURenderer, scene: THREE.Scene, camera: THREE.Camera, profile: QualityProfile): Frame {
  if (!profile.ssao && !profile.bloom && !profile.antialias) {
    return { render: () => renderer.render(scene, camera), dispose: () => {} };
  }
  const pipeline = new THREE.RenderPipeline(renderer);
  const scenePass = pass(scene, camera);
  const disposables: { dispose(): void }[] = [scenePass];
  let color = scenePass.getTextureNode('output');
  let image: THREE.Node<'vec4'> = color;
  if (profile.ssao) {
    scenePass.setMRT(mrt({ output, normal: normalView }));
    color = scenePass.getTextureNode('output');
    const aoPass = ao(scenePass.getTextureNode('depth'), scenePass.getTextureNode('normal'), camera);
    aoPass.resolutionScale = 0.5;
    disposables.push(aoPass);
    const occlusion = mix(1, aoPass.getTextureNode().r, AO_STRENGTH);
    image = vec4(color.rgb.mul(occlusion), color.a);
  }
  if (profile.bloom) {
    // Threshold above 1 in linear HDR: only lamps, the sun's glints and emissives bloom.
    const glow = bloom(image, 0.25, 0.4, 1.2);
    disposables.push(glow);
    image = vec4(image.rgb.add(glow.rgb), image.a);
  }
  if (profile.antialias) {
    // SMAA works on the display image, so tone map and convert first.
    pipeline.outputColorTransform = false;
    const aa = smaa(renderOutput(image));
    disposables.push(aa);
    pipeline.outputNode = aa;
  } else {
    pipeline.outputNode = image;
  }
  return {
    render: () => pipeline.render(),
    dispose: () => {
      for (const d of disposables) d.dispose();
      pipeline.dispose();
    },
  };
}
