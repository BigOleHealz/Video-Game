import type { Node } from 'three/webgpu';
import { float, mix, positionWorld, smoothstep } from 'three/tsl';

/**
 * Covered shade for places without an AO pass (Medium): under a loggia, portico or cabana roof the surfaces see only
 * a sliver of sky, so their sky fill (three's aoNode: indirect diffuse and specular, never sunlight) is damped by
 * world position, deepest at the back wall. coverSky() is the same falloff on the CPU, for tests.
 *
 * A cover is its footprint, the height of its ceiling, the z of its open side, the sky fill at the open side and at
 * the back wall, and how far its sides fade (`feather`, default 0.5 m).
 */
export interface Cover { x0: number; x1: number; z0: number; z1: number; ceiling: number; open: number; front: number; back: number; feather?: number }

/** How much sky a point under a cover sees, as a factor on the sky fill (1 in the open), deeper toward the back wall. */
export function coverSky(c: Cover, x: number, y: number, z: number): number {
  const ss = (a: number, b: number, t: number) => {
    const u = Math.min(1, Math.max(0, (t - a) / (b - a)));
    return u * u * (3 - 2 * u);
  };
  const f = c.feather ?? 0.5;
  const inside = ss(c.x0 - f, c.x0 + f, x) * (1 - ss(c.x1 - f, c.x1 + f, x)) * ss(c.z0 - 0.3, c.z0 + 0.3, z) * (1 - ss(c.z1 - 0.3, c.z1 + 0.3, z)) * (1 - ss(c.ceiling + 0.02, c.ceiling + 0.2, y));
  const depth = ss(0, 1, Math.abs(z - c.open) / Math.abs(c.z1 - c.z0));
  const under = c.front + (c.back - c.front) * depth;
  return 1 + (under - 1) * inside;
}

/** coverSky() as a TSL node over the world position, for every cover in `covers` (an aoNode). */
export function coveredShade(covers: readonly Cover[]): Node {
  const p = positionWorld;
  let ao = float(1).mul(1);
  for (const c of covers) {
    const f = c.feather ?? 0.5;
    const inside = smoothstep(c.x0 - f, c.x0 + f, p.x).mul(float(1).sub(smoothstep(c.x1 - f, c.x1 + f, p.x)))
      .mul(smoothstep(c.z0 - 0.3, c.z0 + 0.3, p.z)).mul(float(1).sub(smoothstep(c.z1 - 0.3, c.z1 + 0.3, p.z)))
      .mul(float(1).sub(smoothstep(c.ceiling + 0.02, c.ceiling + 0.2, p.y)));
    const depth = smoothstep(0, 1, p.z.sub(c.open).abs().div(Math.abs(c.z1 - c.z0)));
    ao = ao.mul(mix(float(1), mix(float(c.front), float(c.back), depth), inside));
  }
  return ao;
}

