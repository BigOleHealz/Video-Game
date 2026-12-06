import * as THREE from 'three/webgpu';
import { abs, attribute, exp, float, floor, fract, materialColor, mix, mx_noise_float, positionWorld, sin, smoothstep, step, vec2 } from 'three/tsl';
import type { Road } from '@game/shared';

/**
 * Worn city asphalt (the streets were one clean, even tone from kerb to kerb). Over the asphalt texture:
 *
 * - darker wheel paths in each lane, polished by tyres, and an oil-drip strip down each lane's middle;
 * - patches: rectangles of newer, darker asphalt (and a few older, paler ones) cut across a lane every so often;
 * - grime in the gutters along each kerb, and broad blotches of tone everywhere.
 *
 * The lanes come from a per-vertex `lane` attribute (`laneAttribute`): the signed distance across the road from its
 * centre line, the distance along it, its half width, and 1 on a straight run (0 on junction fills, turning circles
 * and aprons, which get only the blotches). It interpolates linearly across a road's quad, so the shader knows where
 * it is in the lane anywhere on it.
 */

/** Each lane's wheel paths are this far either side of its middle (a car's track is about 1.6 m). */
export const WHEEL_PATH = 0.82;
/** Patch cells: this long along the road, one lane wide. */
export const PATCH_LENGTH = 7;
/** Share of patch cells with a patch. */
export const PATCH_SHARE = 0.2;

/** Writes the `lane` attribute on a straight road's geometry (positions in world space). */
export function laneAttribute(g: THREE.BufferGeometry, road: Pick<Road, 'axis' | 'at' | 'width'> | null): THREE.BufferGeometry {
  const pos = g.getAttribute('position');
  const lane = new Float32Array(pos.count * 4);
  for (let i = 0; i < pos.count; i++) {
    if (!road) continue;
    const x = pos.getX(i), z = pos.getZ(i);
    lane.set(road.axis === 'ns' ? [x - road.at, z, road.width / 2, 1] : [z - road.at, x, road.width / 2, 1], i * 4);
  }
  g.setAttribute('lane', new THREE.BufferAttribute(lane, 4));
  return g;
}

/** The streets' asphalt: a clone of the kit's, worn as described above. */
export function roadWearMaterial(asphalt: THREE.Material): THREE.MeshStandardNodeMaterial {
  const m = (asphalt as THREE.MeshStandardNodeMaterial).clone();
  m.name = 'asphalt-worn';
  const lane = attribute<'vec4'>('lane', 'vec4');
  const across = lane.x;
  const along = lane.y;
  const half = lane.z.max(0.5);
  const straight = lane.w;
  // Two-way streets: a lane each side of the centre line, its middle halfway to the kerb.
  const mid = half.mul(0.5);
  const inLane = abs(abs(across).sub(mid));
  const band = (d: typeof inLane, w: number) => exp(d.mul(d).div(-2 * w * w));
  const p = positionWorld;
  const breakup = mx_noise_float(vec2(along.mul(0.35), across.mul(0.5))).mul(0.5).add(0.5);
  const wheels = band(inLane.sub(WHEEL_PATH), 0.3).mul(0.17);
  const oil = band(inLane, 0.24).mul(breakup).mul(0.3);
  // Patches: one lane wide, PATCH_LENGTH long, offset per lane so they don't line up across the road.
  const side = step(0, across);
  const cell = vec2(floor(along.div(PATCH_LENGTH).add(side.mul(0.5))), side);
  // A sine hash of the cell (TSL's hash barely varies over small integers).
  const h = fract(sin(cell.x.mul(127.1).add(cell.y.mul(311.7))).mul(43758.5453));
  const inCell = fract(along.div(PATCH_LENGTH).add(side.mul(0.5)));
  const length = h.mul(7.3).fract().mul(0.5).add(0.3);
  const lengthMask = smoothstep(0.02, 0.04, inCell).mul(float(1).sub(smoothstep(length, length.add(0.02), inCell)));
  const widthMask = float(1).sub(smoothstep(mid.mul(0.75), mid.mul(0.75).add(0.05), inLane));
  const patch = step(1 - PATCH_SHARE, h).mul(lengthMask).mul(widthMask);
  // A band of black crack sealant round each patch's cut edge, about 6 cm wide.
  const seal = 0.06 / PATCH_LENGTH;
  const innerLength = smoothstep(0.02 + seal, 0.04 + seal, inCell).mul(float(1).sub(smoothstep(length.sub(seal), length.sub(seal).add(0.02), inCell)));
  const innerWidth = float(1).sub(smoothstep(mid.mul(0.75).sub(0.06), mid.mul(0.75).sub(0.01), inLane));
  const sealant = patch.sub(step(1 - PATCH_SHARE, h).mul(innerLength).mul(innerWidth)).clamp(0, 1);
  const fresh = step(0.4, h.mul(13.1).fract());
  const patchTone = mix(float(1.2), float(0.68), fresh);
  // Gutter grime along each kerb.
  const gutter = smoothstep(half.sub(0.9), half, abs(across)).mul(0.25);
  const laneWear = float(1).sub(wheels).sub(oil).sub(gutter).mul(mix(float(1), patchTone, patch)).mul(float(1).sub(sealant.mul(0.5)));
  const blotch = mx_noise_float(p.xz.mul(0.07)).mul(0.12).add(mx_noise_float(p.xz.mul(0.6)).mul(0.035)).add(1);
  m.colorNode = materialColor.mul(mix(float(1), laneWear, straight).mul(blotch));
  return m;
}
