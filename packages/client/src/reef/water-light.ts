import type * as THREE from 'three/webgpu';
import { abs, clamp, exp, float, length, max, mix, mx_noise_float, positionWorld, pow, time, uniform, vec2, vec3 } from 'three/tsl';
import { OCEAN_CLEARS, REEF_SITES, SHELF_BOUNDS, WATER_LEVEL } from '@game/shared';

type Vec3Node = THREE.Node<'vec3'>;
type FloatNode = THREE.Node<'float'>;

/**
 * Light under the bay, shared by the sand, the corals and the grass so they all sit in the same water.
 *
 * Sunlight loses its reds first on the way down (a few metres takes most of them), then greens, so a coral that
 * is orange in a strobe photo is brown-green at 8 m. And the waves focus it into a moving web of caustics,
 * brightest in the shallows.
 */

/**
 * How much sun there is to focus (1 by day, a moonlit trace at night). Caustics are sunlight; without this the
 * shallows' sand and reefs glowed with a bright daytime web under a night sky, and the water over them read turquoise.
 * The frame loop sets it from the day's darkness (setCausticSun).
 */
const CAUSTIC_SUN = uniform(1);
/** Sets the caustics' sunlight from how dark it is (0 day .. 1 night). */
export function setCausticSun(night: number): void {
  CAUSTIC_SUN.value = 1 - 0.94 * Math.min(1, Math.max(0, night));
}

/** Per-channel absorption of down-welling light, per metre (coastal water: red goes fast, blue lasts). */
const ABSORB = vec3(0.22, 0.07, 0.05);
/** Out in the open ocean past the plateau (clear blue water): the blues and greens carry on down the drop-off. */
const ABSORB_OCEAN = vec3(0.3, 0.045, 0.024);

/** Depth below the surface at this fragment, metres (0 at or above it). */
export const depthBelow = (): FloatNode => float(WATER_LEVEL).sub(positionWorld.y).max(0);

/** The colour of a surface lit through the water from above: tinted by how far the light came down. */
export function throughWater(color: Vec3Node): Vec3Node {
  return color.mul(exp(mix(ABSORB, ABSORB_OCEAN, ocean()).mul(depthBelow()).negate()));
}

/**
 * The caustic web at this point, 0..1-ish: the bright ridges of two drifting noise fields multiplied together, so
 * they break into the cells real caustics make. Fainter with depth (the focus blurs out).
 */
export function caustics(scale = 1): FloatNode {
  const p = positionWorld.xz;
  const web = (s: number, k: number) => pow(float(1).sub(abs(mx_noise_float(vec2(p.x.mul(s * scale).add(time.mul(0.25 * k)), p.y.mul(s * scale).sub(time.mul(0.18 * k)))))), 10);
  // (A faint web lingers on the bay floor; down the drop-off it's gone by 30 m.)
  const fade = float(1).sub(depthBelow().div(14)).clamp(0.12, 1).mul(float(1).sub(depthBelow().sub(14).div(16)).clamp(0, 1));
  return web(0.45, 1).mul(web(0.62, -1.3)).mul(fade).mul(CAUSTIC_SUN);
}

/** The caustics' colour: sunlight after the water above has taken its share. */
export function causticLight(strength: number): Vec3Node {
  return throughWater(vec3(1.0, 0.95, 0.85)).mul(caustics()).mul(strength);
}

/** 0 on the bay's plateau, rising to 1 OCEAN_CLEARS metres past its edge (shared outsideShelf): the open sea. */
export function ocean(): FloatNode {
  const p = positionWorld.xz;
  const b = SHELF_BOUNDS;
  const out = vec2(max(max(float(b.west).sub(p.x), p.x.sub(b.east)), 0), max(max(float(b.north).sub(p.y), p.y.sub(b.south)), 0));
  return clamp(length(out).div(OCEAN_CLEARS), 0, 1);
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
  return clamp(north.mul(0.75).add(reef.mul(0.35)).add(ocean()), 0, 1);
}
