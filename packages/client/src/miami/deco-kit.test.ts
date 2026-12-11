import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import { checkFacade, faceFrames, recordRoofM, type FacadeRecord, type Feature, type WindowKind } from '@game/shared';
import { buildDeco, DECO_SLOTS, frontFace, type DecoPart } from './deco-kit';
import { DecoHeroesView, loadFacadeRecords, partGeometry, type HeroFootprint } from './deco-heroes-view';
import sample from './__fixtures__/deco-sample.json';

/** The Cardozo's footprint (assets/miami/buildings.json sb-w380861903), which the fixture is written for. */
const FOOTPRINT: HeroFootprint = {
  id: 'sb-w380861903',
  outline: [
    [4683.64, 3035.45],
    [4645.61, 3030.24],
    [4642.25, 3054.46],
    [4654.61, 3056.15],
    [4656.26, 3044.25],
    [4666.43, 3045.64],
    [4664.34, 3060.76],
    [4679.83, 3062.9],
  ],
  roofM: 11.57,
};
const record = sample as unknown as FacadeRecord;

const finite = (a: Float32Array) => a.every((v) => Number.isFinite(v));

function bounds(p: DecoPart): { min: number[]; max: number[] } {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.position.length; i += 3)
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k]!, p.position[i + k]!);
      max[k] = Math.max(max[k]!, p.position[i + k]!);
    }
  return { min, max };
}

describe('the Deco kit (deco-kit.ts)', () => {
  it('has a fixture that uses every feature type and window kind, and passes checkFacade', () => {
    const features = new Set<Feature['type']>();
    const windows = new Set<WindowKind>();
    for (const f of record.faces ?? []) {
      for (const ft of f.features ?? []) features.add(ft.type);
      const add = (w: WindowKind | WindowKind[] | undefined) => (Array.isArray(w) ? w : w ? [w] : []).forEach((k) => windows.add(k));
      add(f.windows);
      for (const b of f.bays ?? []) add(b.windows);
    }
    const allFeatures: Feature['type'][] = ['eyebrow', 'band', 'fin', 'pylon', 'sign', 'canopy', 'awning', 'porch', 'porthole', 'glassblock', 'neonLine', 'crown', 'rail'];
    const allWindows: WindowKind[] = ['none', 'single', 'pair', 'triple', 'wide', 'ribbon', 'corner', 'porthole', 'glassblock', 'door', 'shopfront', 'arch'];
    expect([...features].sort()).toEqual([...allFeatures].sort());
    expect([...windows].sort()).toEqual([...allWindows].sort());
    expect(new Set(record.site?.map((s) => s.type))).toEqual(new Set(['pool', 'deck', 'bar', 'wall']));
    expect(checkFacade(record, FOOTPRINT.outline, FOOTPRINT.roofM)).toEqual([]);
  });

  it('builds every slot as finite, non-empty, indexed geometry on the footprint, up to the record roof', () => {
    const parts = buildDeco(record, FOOTPRINT.outline, { halos: true });
    for (const slot of DECO_SLOTS) {
      const p = parts.get(slot);
      expect(p, slot).toBeDefined();
      expect(p!.index.length, slot).toBeGreaterThan(0);
      expect(p!.index.length % 3).toBe(0);
      expect(finite(p!.position) && finite(p!.normal) && finite(p!.uv) && finite(p!.color), slot).toBe(true);
      const verts = p!.position.length / 3;
      expect(Math.max(...p!.index)).toBeLessThan(verts);
      expect(p!.baseCount).toBeLessThanOrEqual(p!.index.length);
      // Normals are unit length.
      for (let i = 0; i < p!.normal.length; i += 3) expect(Math.hypot(p!.normal[i]!, p!.normal[i + 1]!, p!.normal[i + 2]!)).toBeCloseTo(1, 3);
    }
    // The walls stand on the footprint, from just under the ground to the record's roof (plus the tower bay and fin).
    const wall = bounds(parts.get('wall')!);
    const xs = FOOTPRINT.outline.map((p) => p[0]);
    expect(wall.min[1]).toBeCloseTo(-0.3, 3);
    expect(wall.max[1]).toBeGreaterThan(recordRoofM(record));
    expect(wall.min[0]).toBeGreaterThan(Math.min(...xs) - 4);
    expect(wall.max[0]).toBeLessThan(Math.max(...xs) + 4);
    // Glass is set into the wall: every pane vertex lies inside the outline's box, none floats in front of a face.
    const glass = bounds(parts.get('glass')!);
    expect(glass.min[0]).toBeGreaterThan(Math.min(...xs) - 0.05);
    expect(glass.max[0]).toBeLessThan(Math.max(...xs) + 0.05);
    // Detail (frames, rails, furniture, rooftop units) is split off for the far view.
    expect(parts.get('metal')!.baseCount).toBeLessThan(parts.get('metal')!.index.length);
    // Some windows are lit at night, some dark; the café's shopfronts are lit.
    const lit = new Set<number>();
    const col = parts.get('glass')!.color;
    for (let i = 0; i < col.length; i += 3) lit.add(Math.round(col[i]! * 100));
    expect(lit.has(0)).toBe(true);
    expect(lit.has(100)).toBe(true);
  });

  it('is deterministic for a building id', () => {
    const a = buildDeco(record, FOOTPRINT.outline);
    const b = buildDeco(record, FOOTPRINT.outline);
    for (const slot of a.keys()) expect(b.get(slot)!.position).toEqual(a.get(slot)!.position);
    expect(a.has('halo')).toBe(true); // light pools are drawn on every tier
  });

  it('builds plain walls and punched windows for a bare record on either winding', () => {
    const bare: FacadeRecord = { ...record, faces: [], corners: [], site: [], defaultFace: undefined, windowPattern: 'punched' } as unknown as FacadeRecord;
    for (const ring of [FOOTPRINT.outline, [...FOOTPRINT.outline].reverse()]) {
      const parts = buildDeco(bare, ring);
      expect(parts.get('wall')!.index.length).toBeGreaterThan(0);
      expect(parts.get('glass')!.index.length).toBeGreaterThan(0);
      expect(parts.has('neon')).toBe(false);
    }
  });

  it("frames the hero's front as the face looking nearest east", () => {
    const f = frontFace(FOOTPRINT.outline);
    expect(f.edge).toBe(7);
    expect(f.facing).toBeGreaterThan(80);
    expect(f.facing).toBeLessThan(110);
    expect(faceFrames(FOOTPRINT.outline)[7]!.length).toBeCloseTo(27.71, 1);
  });

  it('keeps each slot mesh within WebGPU’s 8 vertex buffers', () => {
    const parts = buildDeco(record, FOOTPRINT.outline, { halos: true });
    for (const [slot, p] of parts) {
      const g = partGeometry(slot, p);
      expect(Object.keys(g.attributes).length, slot).toBeLessThanOrEqual(8);
      g.dispose();
    }
  });
});

describe('stacked massing in the Deco kit (volumes)', () => {
  // The fixture's footprint, bare: a wing over its east leg (edges 5 to 7) two storeys taller than the main roof, and a
  // block on the main roof over the west leg one storey up.
  const block: [number, number][] = [
    [4648, 3036],
    [4652, 3036],
    [4652, 3040],
    [4648, 3040],
  ];
  const stacked = {
    ...record,
    faces: [],
    corners: [],
    site: [],
    defaultFace: undefined,
    rooftop: { units: 0, bulkhead: false },
    volumes: [
      { from: 5, to: 0, floors: 5 },
      { outline: block, floors: 4 },
    ],
  } as unknown as FacadeRecord;
  const mainRoof = recordRoofM(record);
  const wingRoof = mainRoof + 2 * record.floorToFloorM;
  /** The highest vertex of a slot within `r` metres (in plan) of (x, z). */
  const topNear = (p: DecoPart, x: number, z: number, r: number) => {
    let top = -Infinity;
    for (let i = 0; i < p.position.length; i += 3) if (Math.hypot(p.position[i]! - x, p.position[i + 2]! - z) < r) top = Math.max(top, p.position[i + 1]!);
    return top;
  };
  const mid = (e: number): [number, number] => {
    const o = FOOTPRINT.outline;
    const [a, b] = [o[e]!, o[(e + 1) % o.length]!];
    return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  };

  it('passes checkFacade on the tallest roof, the wing', () => {
    expect(checkFacade(stacked, FOOTPRINT.outline, wingRoof)).toEqual([]);
    expect(checkFacade(stacked, FOOTPRINT.outline, mainRoof).join()).toMatch(/roof/);
  });

  it("raises the wing's faces to its own roof, keeps the main faces at the main roof, and walls the chord with windows", () => {
    const parts = buildDeco(stacked, FOOTPRINT.outline);
    const wall = parts.get('wall')!;
    const glass = parts.get('glass')!;
    // A wall's top is its roof, give or take the coping (7 cm proud).
    const atRoof = (y: number, roof: number) => expect(Math.abs(y - roof)).toBeLessThan(0.08);
    atRoof(bounds(wall).max[1]!, wingRoof);
    atRoof(topNear(wall, ...mid(6), 0.4), wingRoof);
    atRoof(topNear(wall, ...mid(1), 0.4), mainRoof);
    // The chord (vertex 0 to 5) carries the wing's wall over the main roof, with the top storey's windows in it.
    const [c0, c5] = [FOOTPRINT.outline[0]!, FOOTPRINT.outline[5]!];
    const chordMid: [number, number] = [(c0[0] + c5[0]) / 2, (c0[1] + c5[1]) / 2];
    atRoof(topNear(wall, ...chordMid, 0.4), wingRoof);
    expect(topNear(glass, ...chordMid, 3)).toBeGreaterThan(mainRoof);
    // The block stands on the main roof with windows above it.
    const bc: [number, number] = [4650, 3038];
    atRoof(topNear(wall, ...bc, 3), mainRoof + record.floorToFloorM);
    expect(topNear(glass, ...bc, 3)).toBeGreaterThan(mainRoof);
    for (const p of parts.values()) expect(finite(p.position) && finite(p.normal)).toBe(true);
  });
});

describe('the hero view (deco-heroes-view.ts)', () => {
  const kit = () => {
    const made: THREE.Material[] = [];
    const mat = (name: string) => {
      const m = new THREE.MeshStandardNodeMaterial();
      m.name = name;
      made.push(m);
      return m;
    };
    return { made, source: { material: mat, roomMaterial: mat, night: uniform(0) } };
  };

  it('merges every hero into one mesh per slot and frees all it made on dispose', async () => {
    const { made, source } = kit();
    const view = new DecoHeroesView({ kit: source, tier: 'low', bloom: false }, { records: [record], footprints: async () => new Map([[FOOTPRINT.id, FOOTPRINT]]), canvas: false, pause: async () => {} });
    await view.ready;
    expect(view.problems).toEqual([]);
    expect(view.heroes).toBe(1);
    // One draw per material on Low, halos included; nothing over the budget the plan set (about 8 for all four heroes).
    expect(view.drawCalls).toBeLessThanOrEqual(8);
    expect(view.triangles).toBeGreaterThan(1000);
    const meshes: THREE.Mesh[] = [];
    view.group.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
    });
    expect(meshes.length).toBe(view.drawCalls);
    // Far away, only the base geometry draws.
    view.update(FOOTPRINT.outline[0]![0] + 1000, FOOTPRINT.outline[0]![1]);
    expect(meshes.some((m) => m.geometry.drawRange.count < m.geometry.index!.count)).toBe(true);
    view.update(FOOTPRINT.outline[0]![0] + 20, FOOTPRINT.outline[0]![1]);
    expect(meshes.every((m) => m.geometry.drawRange.count >= m.geometry.index!.count)).toBe(true);
    // Dispose frees every geometry and every material and texture the view made itself; the kit's are left alone.
    const freed = new Set<object>();
    const kitMats = new Set<THREE.Material>(made);
    const ownMats = new Set<THREE.Material>();
    const textures = new Set<THREE.Texture>();
    for (const m of meshes) {
      m.geometry.addEventListener('dispose', () => freed.add(m.geometry));
      const mat = m.material as THREE.MeshStandardNodeMaterial;
      if (!kitMats.has(mat)) {
        ownMats.add(mat);
        mat.addEventListener('dispose', () => freed.add(mat));
      }
    }
    for (const m of ownMats) {
      const t = (m as unknown as { colorNode?: { value?: THREE.Texture } }).colorNode;
      if (t?.value instanceof THREE.Texture) textures.add(t.value);
    }
    let kitDisposed = 0;
    for (const m of kitMats) m.addEventListener('dispose', () => kitDisposed++);
    view.dispose();
    for (const m of meshes) expect(freed.has(m.geometry)).toBe(true);
    for (const m of ownMats) expect(freed.has(m)).toBe(true);
    expect(ownMats.size).toBeGreaterThanOrEqual(3); // glass, neon, halo, water
    expect(kitDisposed).toBe(0);
    expect(view.group.children.length).toBe(0);
    expect(view.group.parent).toBeNull();
  });

  it('builds nothing (and fails nothing) with no records, and stops if disposed mid-build', async () => {
    const { source } = kit();
    const empty = new DecoHeroesView({ kit: source, tier: 'medium', bloom: true }, { records: [], canvas: false });
    await empty.ready;
    expect(empty.drawCalls).toBe(0);
    empty.dispose();
    const early = new DecoHeroesView({ kit: source, tier: 'medium', bloom: true }, { records: [record], footprints: async () => new Map([[FOOTPRINT.id, FOOTPRINT]]), canvas: false });
    early.dispose();
    await early.ready;
    expect(early.drawCalls).toBe(0);
  });

  it('loads only hero records from assets/miami/facades', () => {
    for (const r of loadFacadeRecords()) expect(r.key).not.toBe('deco-sample');
  });
});
