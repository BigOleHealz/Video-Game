import { FORT_GUN_REACH, fortGunAt, type MannedGun } from '@game/shared';
import { control, pressHint } from './input-hints';

interface Walker {
  x: number;
  y?: number;
  z: number;
  vehicle: number;
  health?: number;
  down?: boolean;
}

/**
 * The line for someone at one of Fort Boomer's guns (world/fort-guns.ts): working one, how to fire it and leave it;
 * standing at a free gun's spot, how to man it. A little short of the server's reach, so it never offers what the press
 * won't do. Pure, for tests.
 */
export function fortGunPrompt(me: Walker | null | undefined, manned: readonly MannedGun[], self: number, touch: boolean): string | null {
  if (!me || me.vehicle || me.down || (me.health !== undefined && me.health <= 0)) return null;
  if (manned.some((m) => m.gunner === self)) return `${pressHint('fire', touch)} to fire the cannon · ${control('use', touch)} to leave it`;
  const gun = fortGunAt(me.x, me.y ?? 0, me.z, FORT_GUN_REACH - 0.15);
  if (gun < 0) return null;
  if (manned.some((m) => m.gun === gun)) return null;
  return `${pressHint('use', touch)} to man the cannon`;
}
