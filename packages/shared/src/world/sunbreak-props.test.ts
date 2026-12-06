import { describe, expect, it } from 'vitest';
import { cayNaturalHeight, PALM_CAY } from './cays';
import { sunbreakFinds, sunbreakGuideline, sunbreakPropBox, sunbreakProps, sunbreakPropsIn, WALK_HEAD } from './sunbreak-props';
import { sunbreakCache, sunbreakColumn, sunbreakLayout } from './sunbreak';
import { sunbreakFloodBore } from './sunbreak-flood';

const ground = (x: number, z: number) => cayNaturalHeight(PALM_CAY, x, z);

function segDist(x: number, z: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(x - ax - dx * t, z - az - dz * t);
}

describe('Sunbreak Caves detail', () => {
  const props = sunbreakProps(ground);
  const l = sunbreakLayout();
  /** How far a point is from the nearest way through (an edge's centre line). */
  const offPath = (x: number, z: number) => {
    let best = Infinity;
    for (const [a, b] of l.edges) best = Math.min(best, segDist(x, z, l.nodes[a]!.x, l.nodes[a]!.z, l.nodes[b]!.x, l.nodes[b]!.z));
    return best;
  };

  it('fills the whole labyrinth with every kind of detail', () => {
    const count = (k: string) => props.filter((p) => p.kind === k && !p.drowned).length;
    expect(count('stalactite')).toBeGreaterThan(300);
    expect(count('straw')).toBeGreaterThan(500);
    expect(count('rubble')).toBeGreaterThan(1000);
    for (const k of ['stalagmite', 'flowstone', 'block', 'crystal', 'roots', 'driftwood']) expect(count(k), k).toBeGreaterThan(5);
    expect(props.filter((p) => p.drowned).length).toBeGreaterThan(20);
    // Every chamber of the maze has something hanging in it.
    for (const c of l.chambers.map((i) => l.nodes[i]!)) expect(sunbreakPropsIn(ground, c.x - 6, c.z - 6, c.x + 6, c.z + 6).some((p) => p.kind === 'stalactite' || p.kind === 'straw'), `chamber ${c.x},${c.z}`).toBe(true);
  });

  it('keeps every hanging tip over head height along the ways through, and solid props off them', () => {
    const near = props.filter((p) => !p.drowned && offPath(p.x, p.z) < 0.6);
    for (const p of near) {
      const floor = sunbreakColumn(p.x, p.z, ground(p.x, p.z)).floor;
      if (p.kind === 'stalactite') expect(p.y - p.scale * p.stretch - floor, `stalactite ${p.x.toFixed(1)},${p.z.toFixed(1)}`).toBeGreaterThan(WALK_HEAD - 0.05);
      // Roots are soft (a walker brushes through their ends) and may come a little lower.
      if (p.kind === 'roots') expect(p.y - 0.64 * p.scale * p.stretch - floor, `roots ${p.x.toFixed(1)},${p.z.toFixed(1)}`).toBeGreaterThan(WALK_HEAD - 0.25);
    }
    // Nothing solid stands on a centre line.
    for (const p of props) {
      const box = sunbreakPropBox(p);
      if (!box || p.drowned) continue;
      expect(offPath(p.x, p.z), `${p.kind} at ${p.x.toFixed(1)},${p.z.toFixed(1)}`).toBeGreaterThan(Math.min(box.hx, box.hz));
    }
  });

  it('hides finds in far dead ends, dry and flooded, apart from each other and the cache', () => {
    const finds = sunbreakFinds();
    const dry = finds.filter((f) => !f.drowned);
    const wet = finds.filter((f) => f.drowned);
    expect(dry.length).toBeGreaterThanOrEqual(4);
    expect(wet.length).toBeGreaterThanOrEqual(3);
    const cache = sunbreakCache();
    for (const f of dry) {
      expect(Math.hypot(f.x - cache.x, f.z - cache.z)).toBeGreaterThan(29);
      for (const g of dry) if (g !== f) expect(Math.hypot(f.x - g.x, f.z - g.z)).toBeGreaterThan(29);
      expect(sunbreakColumn(f.x, f.z, ground(f.x, f.z)).inside).toBe(true);
    }
    // A diver's find lies in the water of the flooded level.
    for (const f of wet) expect(sunbreakFloodBore(f.x, f.y + 0.3, f.z)).toBeLessThan(0);
  });

  it('runs the dive line through the flooded level, in the water and never straight up a shaft', () => {
    const lines = sunbreakGuideline();
    expect(lines.length).toBeGreaterThan(5);
    for (const line of lines) {
      for (const p of line) expect(sunbreakFloodBore(p[0], p[1], p[2])).toBeLessThan(0.05);
      const [a, b] = [line[0]!, line[line.length - 1]!];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      expect(Math.abs(b[1] - a[1])).toBeLessThanOrEqual(0.6 * len + 1.5);
    }
  });
});
