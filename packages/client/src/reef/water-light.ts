import type * as THREE from 'three/webgpu';
import { abs, clamp, exp, float, length, max, mx_noise_float, positionWorld, pow, time, vec2, vec3 } from 'three/tsl';
import { REEF_SITES, WATER_LEVEL } from '@game/shared';

type Vec3Node = THREE.Node<'vec3'>;
type FloatNode = THREE.Node<'float'>;

/**
 * Light under the bay, shared by the sand, the corals and the grass so they all sit in the same water.
 *
 * Sunlight loses its reds first on the way down (a few metres takes most of them), then greens, so a coral that
 * is orange in a strobe photo is brown-green at 8 m. And the waves focus it into a moving web of caustics,
 * brightest in the shallows.
 */

/** Per-channel absorption of down-welling light, per metre (coastal water: red goes fast, blue lasts). */
const ABSORB = vec3(0.22, 0.07, 0.05);

/** Depth below the surface at this fragment, metres (0 at or above it). */
export const depthBelow = (): FloatNode => float(WATER_LEVEL).sub(positionWorld.y).max(0);

/** The colour of a surface lit through the water from above: tinted by how far the light came down. */
export function throughWater(color: Vec3Node): Vec3Node {
  return color.mul(exp(ABSORB.mul(depthBelow()).negate()));
}

/**
 * The caustic web at this point, 0..1-ish: the bright ridges of two drifting noise fields multiplied together, so
 * they break into the cells real caustics make. Fainter with depth (the focus blurs out).
 */
export function caustics(scale = 1): FloatNode {
  const p = positionWorld.xz;
  const web = (s: number, k: number) => pow(float(1).sub(abs(mx_noise_float(vec2(p.x.mul(s * scale).add(time.mul(0.25 * k)), p.y.mul(s * scale).sub(time.mul(0.18 * k)))))), 10);
  const fade = float(1).sub(depthBelow().div(14)).clamp(0.12, 1);
  return web(0.45, 1).mul(web(0.62, -1.3)).mul(fade);
}

/** The caustics' colour: sunlight after the water above has taken its share. */
export function causticLight(strength: number): Vec3Node {
  return throughWater(vec3(1.0, 0.95, 0.85)).mul(caustics()).mul(strength);
}

/**
 * The shader's copy of shared waterClarity at this fragment's (x, z): 0 silty off the city, 1 clear over the
 * northern reefs. Keep the two in step.
 */
export function clarity(): FloatNode {
  const p = positionWorld.xz;
  const north = clamp(p.y.negate().sub(40).div(300), 0, 1);
  let reef: FloatNode = float(0);
  for (const s of REEF_SITES) {
    if (s.style !== 'reef') continue;
    const d = length(p.sub(vec2(s.x, s.z))).sub(s.radius);
    reef = max(reef, float(1).sub(clamp(d.div(60), 0, 1)));
  }
  return clamp(north.mul(0.75).add(reef.mul(0.35)), 0, 1);
}
