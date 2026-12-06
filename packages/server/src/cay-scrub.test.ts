import { describe, expect, it } from 'vitest';
import { cayScrubDrag, prepareCayScrub, TURTLE_ROCKS } from '@game/shared';

describe("the keys' scrub drag on the server", () => {
  prepareCayScrub();

  it('costs little per call (it runs per walker per tick on a half-CPU server)', () => {
    const t = TURTLE_ROCKS.landing;
    const pts: [number, number, number][] = [];
    for (let i = 0; i < 1000; i++) {
      // Half on the keys (Palm Cay's interior and Turtle Rocks), half across the rest of the bay.
      if (i % 2) pts.push([1050 + (i % 37) * 7.1, 1.2, -460 + (i % 41) * 5.3]);
      else pts.push(i % 4 ? [t.x + (i % 13) * 4, 1.5, t.z - (i % 11) * 4] : [(i % 50) * 30 - 600, 0.5, (i % 29) * 40 - 500]);
    }
    let sum = 0;
    const run = () => {
      for (let i = 0; i < 100_000; i++) {
        const p = pts[i % 1000]!;
        sum += cayScrubDrag(p[0], p[2], p[1]);
      }
    };
    run();
    const start = performance.now();
    run();
    const ms = performance.now() - start;
    expect(sum).toBeGreaterThan(0);
    console.log(`cayScrubDrag: ${((ms / 100_000) * 1e6).toFixed(0)} ns a call`);
    expect(ms).toBeLessThan(50);
  });
});
