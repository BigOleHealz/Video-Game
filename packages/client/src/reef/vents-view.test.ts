import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { VENT_SITE, VENTS } from '@game/shared';
import { SHOW_RANGE, VentsView, ventsQuality } from './vents-view';

describe('the bubble vents drawn', () => {
  it('streams more bubbles on higher tiers, from every vent, in one draw', () => {
    const counts = (['low', 'medium', 'high'] as const).map((t) => {
      const v = new VentsView(ventsQuality(t));
      const n = v.bubbleCount;
      expect(v.group.children.filter((c) => c instanceof THREE.Sprite)).toHaveLength(1);
      v.dispose();
      return n;
    });
    expect(counts[0]).toBeGreaterThanOrEqual(VENTS.length * 6);
    expect(counts[1]).toBeGreaterThan(counts[0]!);
    expect(counts[2]).toBeGreaterThan(counts[1]!);
    expect(counts[2]).toBeLessThan(6000);
  });

  it('shows only near the field and tears down', () => {
    const v = new VentsView();
    v.update(VENT_SITE.x + 10, VENT_SITE.z);
    expect(v.group.visible).toBe(true);
    v.update(VENT_SITE.x + SHOW_RANGE + 5, VENT_SITE.z);
    expect(v.group.visible).toBe(false);
    v.dispose();
    expect(v.group.children).toHaveLength(0);
  });
});
