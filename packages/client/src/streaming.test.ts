import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { CellStreamer, type CellContent } from './streaming';

/** Fake cells that count live geometries, the way renderer.info.memory would. */
function counting() {
  const live = new Set<THREE.BufferGeometry>();
  const builds: string[] = [];
  const build = (cx: number, cz: number): CellContent | null => {
    builds.push(`${cx},${cz}`);
    if (cx === 5) return null; // an empty cell
    const geometry = new THREE.BoxGeometry();
    live.add(geometry);
    const group = new THREE.Group();
    group.add(new THREE.Mesh(geometry));
    return { group, dispose: () => { geometry.dispose(); live.delete(geometry); } };
  };
  return { live, builds, build };
}

describe('CellStreamer', () => {
  it('loads nearest cells first, a few per update, and stops once the radius is covered', () => {
    const { builds, build } = counting();
    const s = new CellStreamer(build, 20, 32, 1);
    expect(s.update(10, 10)).toBe(1);
    expect(builds).toEqual(['0,0']);
    while (s.update(10, 10)) { /* drain */ }
    expect(s.loaded.sort()).toEqual(['-1,-1', '-1,0', '0,-1', '0,0']);
    expect(s.update(10, 10)).toBe(0);
  });

  it('keeps cells inside the slack and unloads them past it', () => {
    const { live, build } = counting();
    const s = new CellStreamer(build, 0, 32, 10);
    s.update(32, 32);
    expect(s.loaded).toEqual(['0,0']);
    s.update(80, 32); // 16 m into cell 1: cell 0 is within radius 0 + slack 32
    expect(s.loaded.sort()).toEqual(['0,0', '1,0']);
    s.update(120, 32); // 56 m past cell 0's edge
    expect(s.loaded).toEqual(['1,0']);
    expect(live.size).toBe(1);
  });

  it('returns every resource on unload, through repeated load cycles, empty cells included', () => {
    const { live, build } = counting();
    const s = new CellStreamer(build, 100, 32, 100);
    s.update(320, 0);
    const full = live.size;
    expect(full).toBeGreaterThan(0);
    expect(s.loaded).toContain('5,0');
    for (let i = 0; i < 3; i++) {
      s.radius = -1;
      s.update(320, 0);
      expect(s.loaded).toEqual([]);
      expect(live.size).toBe(0);
      expect(s.group.children.length).toBe(0);
      s.radius = 100;
      s.update(320, 0);
      expect(live.size).toBe(full);
    }
    s.dispose();
    expect(live.size).toBe(0);
  });

  it('settles everything at once around the last position, ignoring the per-update budget', () => {
    const { build } = counting();
    const s = new CellStreamer(build, 20, 32, 1);
    s.settle(); // no position yet: nothing
    expect(s.loaded).toEqual([]);
    s.update(10, 10);
    s.settle();
    expect(s.loaded.length).toBe(4);
    s.radius = -1;
    s.settle();
    expect(s.loaded).toEqual([]);
  });
  it('tells each loaded cell its distance every update, for level of detail', () => {
    const seen = new Map<string, number>();
    const s = new CellStreamer((cx, cz) => ({ group: new THREE.Group(), dispose: () => {}, update: (d: number) => seen.set(`${cx},${cz}`, d) }), 100, 32, 10);
    s.update(32, 32);
    s.settle();
    expect(seen.get('0,0')).toBe(0);
    expect(seen.get('1,0')).toBe(32);
    s.update(32, 32 + 64);
    expect(seen.get('0,1')).toBe(0);
    expect(seen.get('0,0')).toBe(32);
    expect(seen.get('0,-1')).toBe(96);
  });
});
