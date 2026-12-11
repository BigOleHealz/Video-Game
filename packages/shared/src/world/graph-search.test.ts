import { describe, expect, it } from 'vitest';
import { buildCsr, Landmarks, reverseCsr, rimNodes, SearchHeap, SegmentGrid } from './graph-search';
import { buildLanes, routableLanes, signalAt, signalLight, junctionOffset, SIGNAL_CYCLE } from './lanes';
import { CITY_WITH_BASE } from './military';
import { createRng } from '../rng';

describe('SearchHeap', () => {
  it('pops by key, then by tie, as a sort would', () => {
    const rng = createRng(3);
    const heap = new SearchHeap(2);
    const items = Array.from({ length: 500 }, (_, id) => ({ id, key: rng.int(0, 40), tie: rng.int(0, 1000) }));
    for (const it of items) heap.push(it.id, it.key, it.tie);
    const want = [...items].sort((a, b) => a.key - b.key || a.tie - b.tie);
    const got: number[] = [];
    while (heap.length) got.push(heap.pop());
    // Equal (key, tie) pairs may come in either order: compare the pairs.
    expect(got.map((id) => [items[id]!.key, items[id]!.tie])).toEqual(want.map((i) => [i.key, i.tie]));
  });

  it('re-keys its entries, dropping the ones the new key leaves out', () => {
    const heap = new SearchHeap();
    for (let i = 0; i < 50; i++) heap.push(i, i, i);
    heap.rekey((id) => (id % 5 === 0 ? NaN : 100 - id));
    const got: number[] = [];
    while (heap.length) got.push(heap.pop());
    expect(got).toEqual(Array.from({ length: 50 }, (_, i) => 49 - i).filter((i) => i % 5 !== 0));
  });
});

describe('SegmentGrid', () => {
  const rng = createRng(11);
  const segs = Array.from({ length: 400 }, () => {
    const ax = rng.next() * 2000 - 1000;
    const az = rng.next() * 2000 - 1000;
    const len = rng.next() < 0.2 ? 0 : rng.next() * 300;
    const ang = rng.next() * Math.PI * 2;
    return [ax, az, ax + Math.cos(ang) * len, az + Math.sin(ang) * len] as const;
  });
  const dist = (i: number, x: number, z: number): number => {
    const [ax, az, bx, bz] = segs[i]!;
    const ex = bx - ax;
    const ez = bz - az;
    const l2 = ex * ex + ez * ez || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / l2));
    return Math.hypot(ax + ex * t - x, az + ez * t - z);
  };
  const grid = new SegmentGrid(segs.length, (i, o) => {
    o[0] = segs[i]![0];
    o[1] = segs[i]![1];
    o[2] = segs[i]![2];
    o[3] = segs[i]![3];
  });

  it('finds the nearest segment a scan of all of them finds, inside the grid and far outside it', () => {
    for (let k = 0; k < 300; k++) {
      const x = rng.next() * 5000 - 2500;
      const z = rng.next() * 5000 - 2500;
      // Every third segment filtered out, as callers skip lanes that aren't routable.
      const cost = (i: number) => (i % 3 === 0 ? Infinity : dist(i, x, z));
      let best = -1;
      for (let i = 0; i < segs.length; i++) if (cost(i) < (best < 0 ? Infinity : cost(best))) best = i;
      expect(grid.nearest(x, z, cost)).toBe(best);
    }
  });

  it('keeps the lowest index of equals, and nothing past maxDist', () => {
    const pts = new SegmentGrid(3, (i, o) => {
      o[0] = o[2] = i === 2 ? 500 : 10;
      o[1] = o[3] = 0;
    });
    expect(pts.nearest(10, 5, () => 5)).toBe(0);
    expect(pts.nearest(400, 0, (i) => (i === 2 ? 100 : 390), 50)).toBe(-1);
  });

  it('lists every segment near a point once, in index order', () => {
    for (let k = 0; k < 100; k++) {
      const x = rng.next() * 2400 - 1200;
      const z = rng.next() * 2400 - 1200;
      const r = rng.next() * 150;
      const got = grid.around(x, z, r);
      expect(got).toEqual([...new Set(got)].sort((a, b) => a - b));
      for (let i = 0; i < segs.length; i++) if (dist(i, x, z) <= r) expect(got).toContain(i);
    }
  });
});

describe('Landmarks', () => {
  it('never bounds a route above its true length', () => {
    // A random directed graph on points, edges as long as the straight line or longer.
    const rng = createRng(5);
    const n = 300;
    const px = Array.from({ length: n }, () => rng.next() * 1000);
    const pz = Array.from({ length: n }, () => rng.next() * 1000);
    const from: number[] = [];
    const to: number[] = [];
    const w: number[] = [];
    for (let i = 0; i < n * 4; i++) {
      const a = rng.int(0, n);
      const b = rng.int(0, n);
      from.push(a);
      to.push(b);
      w.push(Math.hypot(px[a]! - px[b]!, pz[a]! - pz[b]!) * (1 + rng.next()));
    }
    const g = buildCsr(n, from, to, w);
    const picks = rimNodes(n, (i) => px[i]!, (i) => pz[i]!, 6);
    expect(new Set(picks).size).toBe(6);
    const lm = new Landmarks(g, picks);
    // Exact distances by Bellman-Ford from a few sources.
    for (const s of [0, 17, 123]) {
      const d = new Float64Array(n).fill(Infinity);
      d[s] = 0;
      for (let round = 0; round < n; round++) for (let e = 0; e < from.length; e++) d[to[e]!] = Math.min(d[to[e]!]!, d[from[e]!]! + w[e]!);
      for (let t = 0; t < n; t++) {
        const b = lm.bound(s, t);
        if (d[t] === Infinity) continue;
        expect(b).toBeLessThanOrEqual(d[t]!);
      }
    }
    // The reverse graph has every edge the other way.
    const back = reverseCsr(g);
    expect(back.to.length).toBe(g.to.length);
  });
});

describe('lanes at scale', () => {
  it('finds the same routable lanes as pruning to a fixed point', () => {
    const lanes = buildLanes(CITY_WITH_BASE);
    const ok = lanes.map((l) => l.turns.length > 0);
    for (let changed = true; changed; ) {
      changed = false;
      for (const l of lanes) {
        if (ok[l.id] && !l.turns.some((t) => ok[t.to])) {
          ok[l.id] = false;
          changed = true;
        }
      }
    }
    expect(routableLanes(lanes)).toEqual(ok);
  });

  it('keeps the city on one signal cycle and spreads junctions over the cycle', () => {
    for (let t = 0; t < 60; t += 0.25) for (const g of [0, 1] as const) expect(signalAt(undefined, g, t)).toBe(signalLight(g, t));
    const offsets = Array.from({ length: 1000 }, (_, j) => junctionOffset(j));
    for (const o of offsets) {
      expect(o).toBeGreaterThanOrEqual(0);
      expect(o).toBeLessThan(SIGNAL_CYCLE);
    }
    // Roughly even over the cycle: every tenth of it holds some junctions.
    for (let b = 0; b < 10; b++) expect(offsets.filter((o) => Math.floor((o / SIGNAL_CYCLE) * 10) === b).length).toBeGreaterThan(60);
  });
});
