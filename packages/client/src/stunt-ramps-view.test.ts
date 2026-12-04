import { describe, expect, it } from 'vitest';
import { RAMP_HEIGHT, RAMP_WIDTH, STUNT_RAMPS } from '@game/shared';
import { buildRampGeometry, StuntRampsView } from './stunt-ramps-view';

describe('ramp mesh', () => {
  it('covers the ramp footprint and rises to the lip height, in a few hundred triangles', () => {
    const g = buildRampGeometry(STUNT_RAMPS[0]!);
    g.computeBoundingBox();
    const box = g.boundingBox!;
    expect(box.min.y).toBeCloseTo(0, 6);
    expect(box.max.y).toBeCloseTo(RAMP_HEIGHT, 5);
    const r = STUNT_RAMPS[0]!;
    // Pointing along z: the width runs across x.
    expect(box.max.x - box.min.x).toBeCloseTo(r.dx === 0 ? RAMP_WIDTH : 8, 5);
    expect(g.getAttribute('position').count / 3).toBeLessThan(200);
    g.dispose();
  });

  it('one mesh per ramp, all the ramps under the Low budget, and it frees what it built', () => {
    const view = new StuntRampsView(STUNT_RAMPS);
    expect(view.group.children).toHaveLength(STUNT_RAMPS.length);
    expect(view.triangles).toBeLessThan(2000);
    view.dispose();
    expect(view.group.parent).toBeNull();
  });
});
