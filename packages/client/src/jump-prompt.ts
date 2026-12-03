import { nearestShore, type Land } from '@game/shared';
import { pressHint } from './input-hints';

/** Within this of a seawall (m in from the land's edge), facing the water, the prompt shows. */
const NEAR = 2;
/** Facing within about 60° of straight out. */
const FACING = 0.5;

/**
 * How to get into the bay, for a walker at the seawall looking out over it: every waterfront has a parapet,
 * and a jump at it goes over. Shown until the player has been in the water once. Pure, for tests.
 */
export function jumpInPrompt(p: { x: number; z: number; yaw: number; mode?: number }, onFoot: boolean, touch: boolean, lands: readonly Land[], beenIn: boolean): string | null {
  if (!onFoot || beenIn || p.mode) return null;
  const shore = nearestShore(lands, p.x, p.z, NEAR);
  if (!shore || shore.land.kind === 'bridge' || shore.distance > 0 || -shore.distance > NEAR) return null;
  const facing = -Math.sin(p.yaw) * shore.nx - Math.cos(p.yaw) * shore.nz;
  if (facing < FACING) return null;
  return `${pressHint('jump', touch)} to jump in`;
}
