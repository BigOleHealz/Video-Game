import type * as THREE from 'three/webgpu';
import { cameraFar, cameraNear, perspectiveDepthToViewZ, viewportDepthTexture } from 'three/tsl';

type Vec2Node = THREE.Node<'vec2'>;

/**
 * The one copy of the frame's depth that every material reads (soft smoke and fire, water refraction). Each
 * `viewportDepthTexture()` call keeps its own copy of the depth buffer, a full-screen texture (3.7 MB at 720p) copied
 * every frame, so seven calls held seven copies. Samples of one base node share its copy.
 */
let base: ReturnType<typeof viewportDepthTexture> | null = null;

/** View-space Z of what is already drawn at `uv` (screen space), from the shared depth copy. */
export function sceneViewZ(uv: Vec2Node): THREE.Node<'float'> {
  base ??= viewportDepthTexture();
  return perspectiveDepthToViewZ(base.sample(uv).r, cameraNear, cameraFar) as unknown as THREE.Node<'float'>;
}
