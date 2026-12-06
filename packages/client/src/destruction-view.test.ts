import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { CITY_WITH_BASE, Destruction } from '@game/shared';
import { brokenBlock, DestructionView } from './destruction-view';

describe('debris', () => {
  it('is a lump of broken masonry, not a box: corners knocked in, faceted, textured, inside its metre', () => {
    const g = brokenBlock();
    const pos = g.getAttribute('position');
    expect(g.getAttribute('uv')).toBeDefined();
    expect(g.getAttribute('normal')).toBeDefined();
    // Three by three quads a face (a rougher break than two by two, which read as crystals): 108 triangles, about 65k
    // at High's 600 pieces, and only once something has been blown apart.
    expect(pos.count).toBe(108 * 3);
    let corner = 0;
    const box = new THREE.Box3().setFromBufferAttribute(pos as THREE.BufferAttribute);
    for (let i = 0; i < pos.count; i++) corner = Math.max(corner, Math.abs(pos.getX(i)) + Math.abs(pos.getY(i)) + Math.abs(pos.getZ(i)));
    // A cube's corner sits at 1.5 on this measure; knocked off, no vertex gets near it.
    expect(corner).toBeLessThan(1.3);
    expect(box.max.x).toBeLessThan(0.56);
    expect(box.min.y).toBeGreaterThan(-0.56);
    // Closed: every edge is shared by exactly two triangles (no cracks between the faces' copies of a vertex).
    const edges = new Map<string, number>();
    const key = (i: number) => [pos.getX(i), pos.getY(i), pos.getZ(i)].map((v) => v.toFixed(4)).join(',');
    for (let t = 0; t < pos.count; t += 3) {
      for (const [a, b] of [[t, t + 1], [t + 1, t + 2], [t + 2, t]] as const) {
        const e = [key(a), key(b)].sort().join('|');
        edges.set(e, (edges.get(e) ?? 0) + 1);
      }
    }
    expect([...edges.values()].every((n) => n === 2)).toBe(true);
    g.dispose();
  });
});

describe('plain boxes (no kit, as in CI)', () => {
  it("draw no box over a mansion's chunks, which its own view draws, before and after a rebuild", () => {
    const d = new Destruction(CITY_WITH_BASE);
    const view = new DestructionView(d, 16);
    const scale = (id: number) => (view.drawsBox(id) ? 1 : 0);
    const kit = d.buildings.find((b) => !b.house)!;
    expect(scale(kit.first)).toBeGreaterThan(0);
    for (const b of d.buildings.filter((x) => x.house)) {
      const ids = Array.from({ length: b.count }, (_, i) => b.first + i);
      expect(ids.filter((id) => scale(id) > 0), b.id).toEqual([]);
      view.restore(b.id, ids, (c) => c);
      expect(ids.filter((id) => scale(id) > 0), b.id).toEqual([]);
    }
    view.dispose();
  });
});

describe('plain boxes for a tower (no kit, as in CI)', () => {
  // Since towers were cut into chunks storey by storey (#659), a box per chunk made CI's software-rendered frame at the
  // spawn 50% slower and pushed e2e specs past their timeouts. An intact building is one box; a broken one its shell.
  it('draws an intact tower as one box, its standing walls once a chunk falls, and one box again after its rebuild', () => {
    const d = new Destruction(CITY_WITH_BASE);
    const view = new DestructionView(d, 16);
    const tower = d.buildings.reduce((a, b) => (b.count > a.count ? b : a));
    const ids = Array.from({ length: tower.count }, (_, i) => tower.first + i);
    const shells = view.group.children.find((c) => (c as THREE.InstancedMesh).count === new Set(d.chunks.filter((c) => view.drawsBox(c.id)).map((c) => c.building)).size);
    expect(shells, 'one instance per building drawn in plain boxes').toBeDefined();
    const intact = view.group.children[0] as THREE.InstancedMesh;
    const walls = ids.filter((id) => d.chunks[id]!.kind === 'wall' || d.chunks[id]!.kind === 'roof');
    // Floors and partitions are inside the shell: never a box of their own.
    expect(intact.count).toBeLessThan(d.chunks.length * 0.75);
    expect(ids.every((id) => view.drawsBox(id) === walls.includes(id))).toBe(true);
    const shown = () => {
      let n = 0;
      const m = new THREE.Matrix4();
      for (let i = 0; i < intact.count; i++) {
        intact.getMatrixAt(i, m);
        if (m.getMaxScaleOnAxis() > 0) n++;
      }
      return n;
    };
    expect(shown(), 'every building intact: no chunk box at all').toBe(0);
    const hit = walls[0]!;
    d.apply([hit]);
    view.update(1 / 30, []);
    view.update(1 / 30, []);
    expect(view.drawsBox(hit)).toBe(false);
    expect(shown()).toBe(walls.length - 1);
    const { ids: back, remap } = d.restore(tower.index);
    view.restore(tower.id, back, remap);
    expect(shown()).toBe(0);
    expect(view.drawsBox(hit)).toBe(true);
    view.dispose();
  });
});

describe('a rebuild', () => {
  it("clears away the building's debris, so no lump lies in its rooms or through its walls; others' debris stays", () => {
    const d = new Destruction(CITY_WITH_BASE);
    const view = new DestructionView(d, 400);
    const [a, b] = ['deco-w1', 'market-1'].map((id) => d.buildings.find((x) => x.id === id)!);
    for (const x of [a!, b!]) d.apply(Array.from({ length: Math.min(10, x.count) }, (_, i) => x.first + i));
    view.update(1 / 60, []);
    for (let i = 0; i < 300; i++) view.update(1 / 30, []);
    const before = view.debrisCount;
    expect(before).toBeGreaterThan(0);
    const { ids, remap } = d.restore(a!.index);
    view.restore(a!.id, ids, remap);
    const debris = view.group.children[1] as THREE.InstancedMesh;
    expect(view.debrisCount).toBeGreaterThan(0);
    expect(view.debrisCount).toBeLessThan(before);
    expect(debris.count).toBe(view.debrisCount);
    view.dispose();
  });
});

describe('settled debris', () => {
  it('lies on a broad face, never balanced on its edge like a crystal', () => {
    const d = new Destruction(CITY_WITH_BASE);
    const view = new DestructionView(d, 600);
    // Every wall panel of a shop front comes down; its lumps are thin slabs of wall.
    const b = d.buildings.find((x) => x.id === 'shops-c1')!;
    const walls = Array.from({ length: b.count }, (_, i) => b.first + i).filter((id) => d.chunks[id]!.kind === 'wall' && d.chunks[id]!.storey === 0);
    d.apply(walls.slice(0, 6));
    view.update(1 / 60, []);
    for (let i = 0; i < 600; i++) view.update(1 / 30, []);
    const debris = view.group.children[1] as THREE.InstancedMesh;
    const m = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const q = new THREE.Quaternion();
    const size = new THREE.Vector3();
    let thin = 0;
    for (let i = 0; i < debris.count; i++) {
      debris.getMatrixAt(i, m);
      m.decompose(pos, q, size);
      const k = size.x <= size.y && size.x <= size.z ? 0 : size.y <= size.z ? 1 : 2;
      // Only pieces clearly thinner one way than the others have a face to lie on.
      const sorted = [size.x, size.y, size.z].sort((a, b) => a - b);
      if (sorted[0]! > sorted[1]! * 0.7) continue;
      thin++;
      const axis = new THREE.Vector3().setFromMatrixColumn(new THREE.Matrix4().makeRotationFromQuaternion(q), k);
      expect(Math.abs(axis.y)).toBeGreaterThan(0.95);
    }
    expect(thin).toBeGreaterThan(5);
    view.dispose();
  });
});
