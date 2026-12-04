import { describe, expect, it } from 'vitest';
import { PALM_CAY } from '../../../shared/src/world/palm-cay';
import { PalmCayView } from './palm-cay-view';

describe('Palm Cay foliage', () => {
  it('instances varied palms and gates small understory by distance', () => {
    const view = new PalmCayView(PALM_CAY, 'low');
    expect(view.palmCount).toBeGreaterThan(20);
    expect(view.palmCount).toBeLessThanOrEqual(55);
    const draws = view.group.children.flatMap((g) => g.children);
    expect(draws).toHaveLength(3);
    view.update(1500, 1500);
    expect(view.group.children[0]!.visible).toBe(false);
    expect(view.group.children[1]!.visible).toBe(false);
    view.update(220, 130);
    expect(view.group.children[0]!.visible).toBe(true);
    expect(view.group.children[1]!.visible).toBe(true);
    view.dispose();
  });
});
