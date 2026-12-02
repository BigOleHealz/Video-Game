import { WATER_LEVEL, type Simulation } from '@game/shared';
import { describe, expect, it } from 'vitest';
import type { Combat } from './combat';
import { SUNK_TICKS, WeaponPickups } from './pickups';

function make(groundY: number) {
  const sim = { players: new Map(), physics: { carGround: () => ({ y: groundY }) } } as unknown as Simulation;
  const combat = { give: () => true } as unknown as Combat;
  return new WeaponPickups(sim, combat);
}

describe('weapons dropped over the bay', () => {
  it('sink at once, are not lying where a swimmer could take them, and are gone in seconds', () => {
    const p = make(-3);
    p.drop(1, 10, WATER_LEVEL, 10, 100);
    const [k] = p.list().filter((x) => x.id >= 1000);
    expect(k!.y).toBeLessThan(WATER_LEVEL);
    p.step(100 + SUNK_TICKS + 1);
    expect(p.list().filter((x) => x.id >= 1000)).toHaveLength(0);
  });
  it('lie where they fell on land', () => {
    const p = make(0);
    p.drop(1, 10, 0, 10, 100);
    expect(p.list().filter((x) => x.id >= 1000)[0]!.y).toBe(0);
  });
});
