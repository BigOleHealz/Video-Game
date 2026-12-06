import * as THREE from 'three/webgpu';
import { float, materialOpacity, smoothstep, uv, vec2, vec3 } from 'three/tsl';

/**
 * A lamp's pool of light painted on the ground, as light rather than paint: it multiplies what is already drawn there
 * (out = ground × (1 + light)), so dark asphalt brightens to lit asphalt with its grain and markings, instead of the
 * flat beige disc an additive glow laid over it (from the air, a row of beige ovals down the highway). The falloff is
 * the soft inverse-square-like fade of a real lamp, stretched along the road the way street-light optics throw it.
 *
 * The material's `opacity` is the pool's strength (0 by day) unless a `strength` node is given.
 */
export function litPoolMaterial(options: { name: string; warmth?: THREE.Color; gain?: number; stretch?: number; strength?: THREE.Node<'float'> }): THREE.MeshBasicNodeMaterial {
  const warmth = options.warmth ?? new THREE.Color(1, 0.78, 0.55);
  const m = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    opacity: 0,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -12,
  });
  m.blending = THREE.CustomBlending;
  m.blendEquation = THREE.AddEquation;
  m.blendSrc = THREE.DstColorFactor;
  m.blendDst = THREE.OneFactor;
  m.blendSrcAlpha = THREE.ZeroFactor;
  m.blendDstAlpha = THREE.OneFactor;
  m.name = options.name;
  // Local x runs along the road: the pool reaches further along it than across.
  const d = uv().sub(0.5).mul(2).mul(vec2(1, options.stretch ?? 1)).length();
  const fall = smoothstep(float(1), float(0), d);
  const shape = fall.mul(fall.mul(0.6).add(0.4));
  m.colorNode = vec3(warmth.r, warmth.g, warmth.b).mul(shape).mul(options.strength ?? materialOpacity).mul(options.gain ?? LIT_POOL_GAIN);
  // Alpha is unused by this blend; keep it 1 so opacity only scales the light above.
  m.opacityNode = float(1);
  return m;
}

/** How many times its own ambient-lit brightness the ground under a lamp reaches at full strength (opacity 1). */
export const LIT_POOL_GAIN = 32;
