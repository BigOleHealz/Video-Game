import * as THREE from 'three/webgpu';
import { outsideShelf, waterClarity, OCEAN_CLEARS } from '@game/shared';

/**
 * The colour of the water as it looks lit by the sun (sRGB, not the shader's dark albedo): silty green-teal off the city,
 * clearing to a bright blue-green over the reefs and to a deeper blue in the open sea. Spray takes its colour from this,
 * so a splash looks like the water it was thrown up from. Keep in step with the shader's clarity() mix in water/water.ts.
 */
const SILTY = new THREE.Color(0x4f8f8c);
const CLEAR = new THREE.Color(0x3b9fb8);
const OPEN_SEA = new THREE.Color(0x2c6fb4);

const scratch = new THREE.Color();

/** Writes into `out` the colour of the water at (x, z). */
export function waterColour(x: number, z: number, out: THREE.Color): THREE.Color {
  out.copy(SILTY).lerp(CLEAR, waterClarity(x, z));
  const sea = Math.min(1, outsideShelf(x, z) / OCEAN_CLEARS);
  return out.lerp(OPEN_SEA, sea);
}

/**
 * A splash puff's colour at (x, z): the water's own colour lifted toward white by `foam` (0 is water, 1 is white foam),
 * then brightened by `boost` the way white water was (the puff texture shades its belly like smoke). Writes into `out`.
 */
export function sprayColour(x: number, z: number, foam: number, boost: number, out: THREE.Color): THREE.Color {
  waterColour(x, z, scratch);
  return out.copy(scratch).lerp(WHITE, foam).multiplyScalar(boost);
}

const WHITE = new THREE.Color(1, 1, 1);
