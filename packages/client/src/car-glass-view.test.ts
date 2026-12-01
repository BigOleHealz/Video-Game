import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { CABINS, Pane, paneAt, POLICE_CABIN, withPane } from '@game/shared';
import { glassChanges, panePoint } from './car-glass-view';
import { withPanes } from './car-fleet';
import { cabinFor, POLICE_STYLE, STYLES } from './car-styles';

describe('car glass view', () => {
  it('points seeded on a pane are on that pane, facing out of the car', () => {
    for (const c of [...CABINS, POLICE_CABIN]) {
      for (let pane = 0; pane < 6; pane++) {
        for (const [u, v] of [[0, 0], [1, 1], [0.5, 0.5], [0.2, 0.9]] as const) {
          const { p, n } = panePoint(c, pane, u, v);
          expect(paneAt(c, ...p)).toBe(pane);
          // Outward: away from the middle of the cabin.
          const mid = [0, (c.belt + c.roof) / 2, (c.frontLow + c.rearLow) / 2];
          expect((p[0] - mid[0]!) * n[0] + (p[1] - mid[1]!) * n[1] + (p[2] - mid[2]!) * n[2]).toBeGreaterThan(0);
        }
      }
    }
  });

  it('reads which panes changed between two glass words', () => {
    const before = withPane(0, Pane.Rear, 1);
    const after = withPane(withPane(before, Pane.Rear, 3), Pane.FrontLeft, 2);
    expect(glassChanges(before, after)).toEqual([
      { pane: Pane.Rear, from: 1, to: 3 },
      { pane: Pane.FrontLeft, from: 0, to: 2 },
    ]);
    expect(glassChanges(after, after)).toEqual([]);
  });

  it('every style draws with its car class\'s glasshouse, the cruiser with its own', () => {
    STYLES.forEach((style, i) => expect(cabinFor(style)).toBe(CABINS[i]));
    expect(cabinFor(POLICE_STYLE)).toBe(POLICE_CABIN);
  });

  it('tags each glass triangle with its pane, and lights below the beltline with none', () => {
    const c = CABINS[1]!;
    const side = panePoint(c, Pane.RearRight, 0.5, 0.5).p;
    const screen = panePoint(c, Pane.Windscreen, 0.5, 0.5).p;
    // A small triangle lying in the pane's plane (across it and up it).
    const tri = (p: readonly number[], across: readonly number[], up: readonly number[]) => [p[0]!, p[1]!, p[2]!, p[0]! + across[0]! * 0.03, p[1]! + across[1]! * 0.03, p[2]! + across[2]! * 0.03, p[0]! + up[0]! * 0.03, p[1]! + up[1]! * 0.03, p[2]! + up[2]! * 0.03];
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([...tri(side, [0, 0, 1], [0, 1, 0]), ...tri(screen, [1, 0, 0], [0, 1, 0.5]), ...tri([0.5, 0.5, -2.1], [1, 0, 0], [0, 1, 0])], 3));
    g.setIndex([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    const tagged = withPanes(g, c);
    expect(Array.from(tagged.getAttribute('carPane').array)).toEqual([Pane.RearRight, Pane.RearRight, Pane.RearRight, Pane.Windscreen, Pane.Windscreen, Pane.Windscreen, -1, -1, -1]);
  });
});
