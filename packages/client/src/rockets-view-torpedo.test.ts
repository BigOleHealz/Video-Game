import { describe, expect, it } from 'vitest';
import { RocketKind, WATER_LEVEL, type Rocket } from '@game/shared';
import type { Effects } from './fx';
import { RocketsView } from './rockets-view';

/** A stand-in for the effects: counts splashes (and where), ignores the rest. */
function fakeFx() {
  const splashes: { x: number; z: number; size: number }[] = [];
  const fx = new Proxy({}, { get: (_, k) => (k === 'splash' ? (x: number, z: number, size: number) => splashes.push({ x, z, size }) : () => {}) }) as unknown as Effects;
  return { fx, splashes };
}

// Dropped from a tube 7.6 m up, heading down into the sea at 20 m/s.
const torpedo = (tick: number): Rocket => ({ id: 5, shooter: 2, x: 0, y: WATER_LEVEL + 7.6, z: 0, dx: 0, dy: -0.6, dz: -0.8, tick, kind: RocketKind.Torpedo });

describe('torpedo launch splash and wake', () => {
  it('splashes once where it goes in, and lays a wake once under', () => {
    const { fx, splashes } = fakeFx();
    const view = new RocketsView(fx, () => null, () => {});
    view.sync([torpedo(100)], 1);
    // Drawn every frame at 60 fps for two seconds.
    for (let f = 0; f <= 120; f++) view.update(100 + f / 2, 1 / 60);
    expect(splashes.length).toBe(1);
    // In at about 12.7 m along its line: 10 m ahead (-z) of the tube.
    expect(Math.abs(splashes[0]!.z + 10.1)).toBeLessThan(1);
    expect(view.wakes.count).toBe(1);
    expect(view.torpedoRuns.length).toBe(1);
    view.dispose();
  });

  it('still splashes at the entry point when a slow frame first draws it already under', () => {
    const { fx, splashes } = fakeFx();
    const view = new RocketsView(fx, () => null, () => {});
    view.sync([torpedo(100)], 1);
    // The first frame comes 1.5 s (45 ticks) later: it's 30 m along, well under.
    view.update(145, 1.5);
    expect(splashes.length).toBe(1);
    expect(Math.abs(splashes[0]!.z + 10.1)).toBeLessThan(1);
    view.dispose();
  });
});
