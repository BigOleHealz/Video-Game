import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { listClipSets } from './animations';

describe('clip sets', () => {
  it('ship the player locomotion clips with ground speeds in gait order', () => {
    const set = listClipSets(join(import.meta.dirname, '../../../assets/animations')).find((s) => s.id === 'rocketbox/female');
    expect(set).toBeDefined();
    const { idle, walk, jog, sprint } = set!.clips;
    expect(idle?.groundSpeed).toBe(0);
    // The client blends between neighbouring gaits, so speeds must rise walk → jog → sprint.
    expect(walk!.groundSpeed).toBeGreaterThan(0.8);
    expect(jog!.groundSpeed).toBeGreaterThan(walk!.groundSpeed);
    expect(sprint!.groundSpeed).toBeGreaterThan(jog!.groundSpeed);
  });
});
