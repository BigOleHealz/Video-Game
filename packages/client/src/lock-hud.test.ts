import { describe, expect, it } from 'vitest';
import { RocketKind } from '@game/shared';
import { missileIncoming } from './lock-hud';

describe('missile warning', () => {
  const me = { x: 0, y: 30, z: 0 };
  it('warns of a missile pointed at us, not one flying past, an unguided rocket, or one far off', () => {
    const at = { x: 0, y: 30, z: -600 };
    expect(missileIncoming({ kind: RocketKind.Missile, dx: 0, dy: 0, dz: 1 }, at, me)).toBe(true);
    expect(missileIncoming({ kind: RocketKind.Missile, dx: 1, dy: 0, dz: 0 }, at, me)).toBe(false);
    expect(missileIncoming({ kind: RocketKind.Hydra, dx: 0, dy: 0, dz: 1 }, at, me)).toBe(false);
    expect(missileIncoming({ kind: RocketKind.Missile, dx: 0, dy: 0, dz: 1 }, { x: 0, y: 30, z: -3000 }, me)).toBe(false);
  });
});
