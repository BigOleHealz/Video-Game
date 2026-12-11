import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import { miamiToWorld } from '@game/shared';
import { checkFacade, faceFrames, placeFacade, placeFootprint, recordRoofM, type FacadeRecord, type Feature, type WindowKind } from '@game/shared/miami-heroes';
import { buildDeco, DecoBuilder, DECO_SLOTS, defaultDayPaint, frontFace, SHOP_LIT, type DecoPart } from './deco-kit';
import { DecoHeroesView, layoutAtlas, loadFacadeRecords, loadHeroFootprints, partGeometry, SignAtlas, type HeroFootprint } from './deco-heroes-view';
import sample from './__fixtures__/deco-sample.json';

/**
 * The Cardozo's footprint (assets/miami/hero-footprints.json sb-w380861903), which the fixture is written for: as
 * shipped, in packet-local metres. The kit's tests read it placed (FOOTPRINT, world metres), as the view does.
 */
const SHIPPED_FOOTPRINT: HeroFootprint = {
  id: 'sb-w380861903',
  outline: [
    [183.64, -1064.55],
    [145.61, -1069.76],
    [142.25, -1045.54],
    [154.61, -1043.85],
    [156.26, -1055.75],
    [166.43, -1054.36],
    [164.34, -1039.24],
    [179.83, -1037.1],
  ],
  roofM: 11.57,
};
const FOOTPRINT = placeFootprint(SHIPPED_FOOTPRINT);
/** The fixture as shipped (its site in packet-local metres) and placed in the world (what the kit reads). */
const shipped = sample as unknown as FacadeRecord;
const record = placeFacade(shipped);
/** A packet-local point in the world (x, z), and as a pair. */
const at = (x: number, z: number) => miamiToWorld(x, z);
const pt = (x: number, z: number): [number, number] => [at(x, z).x, at(x, z).z];
const footprints = async () => new Map([[SHIPPED_FOOTPRINT.id, SHIPPED_FOOTPRINT]]);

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
    expect(new Set(record.site?.map((s) => s.type))).toEqual(new Set(['pool', 'deck', 'bar', 'wall', 'palm', 'umbrella', 'canopy']));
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
    expect(lit.has(100 * (SHOP_LIT + 1))).toBe(true);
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
  const block: [number, number][] = [pt(148, -1064), pt(152, -1064), pt(152, -1060), pt(148, -1060)];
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
    const bc = pt(150, -1062);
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
    return { made, source: { material: mat, night: uniform(0) } };
  };

  it('merges every hero into one mesh per slot and frees all it made on dispose', async () => {
    const { made, source } = kit();
    const view = new DecoHeroesView({ kit: source, tier: 'low', bloom: false }, { records: [shipped], footprints, canvas: false, pause: async () => {} });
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
    const early = new DecoHeroesView({ kit: source, tier: 'medium', bloom: true }, { records: [shipped], footprints, canvas: false });
    early.dispose();
    await early.ready;
    expect(early.drawCalls).toBe(0);
  });

  it("plants the site's palms from the game's palm model (two parts on Low), and frees only its instances", async () => {
    const { source } = kit();
    // A stand-in palm model: four parts, as the real one (fronds, trunk, and two small ones), 10 m tall.
    const scene = new THREE.Group();
    // Fronds (most triangles), a trunk (the tallest of the rest), leaf bases, coconuts.
    const geos = [[400, 8], [60, 10], [300, 6], [30, 2]].map(([tris, tall], i) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(tris! * 9).map((_, k) => (k % 3 === 1 ? (k / (tris! * 9 - 2)) * tall! : 0)), 3));
      g.setIndex(Array.from({ length: tris! * 3 }, (_, k) => k));
      const m = new THREE.Mesh(g, new THREE.MeshStandardNodeMaterial());
      m.name = `part${i}`;
      scene.add(m);
      return g;
    });
    const asked: string[] = [];
    const models = { has: () => true, gltf: async (id: string) => (asked.push(id), { scene }) };
    const withPalms = { ...shipped, site: [...(shipped.site ?? []), { type: 'palm', x: 170, z: -1030, h: 12 }] } as FacadeRecord;
    for (const [tier, parts] of [['low', 2], ['medium', 4]] as const) {
      const view = new DecoHeroesView({ kit: source, tier, bloom: tier !== 'low', models }, { records: [withPalms], footprints, canvas: false, pause: async () => {} });
      await view.ready;
      const palms: THREE.InstancedMesh[] = [];
      view.group.traverse((o) => {
        if ((o as THREE.InstancedMesh).isInstancedMesh) palms.push(o as THREE.InstancedMesh);
      });
      expect(palms).toHaveLength(parts);
      // The fixture's palm and this one; the 12 m palm is scaled from the 10 m model.
      expect(palms[0]!.count).toBe(2);
      const m = new THREE.Matrix4();
      palms[0]!.getMatrixAt(1, m);
      expect(new THREE.Vector3().setFromMatrixScale(m).y).toBeCloseTo(1.2, 3);
      // Low draws the fronds and the trunk.
      if (tier === 'low') expect(palms.map((p) => p.geometry)).toEqual([geos[0], geos[1]]);
      expect(view.drawCalls).toBe(view.group.children.length);
      let freedInstances = 0;
      for (const p of palms) p.addEventListener('dispose', () => freedInstances++);
      let freedModel = 0;
      for (const g of geos) g.addEventListener('dispose', () => freedModel++);
      view.dispose();
      expect(freedInstances).toBe(parts);
      expect(freedModel).toBe(0);
    }
    expect(asked).toEqual(['marina-palm-far', 'marina-palm']);
  });

  it('loads only hero records from assets/miami/facades', () => {
    for (const r of loadFacadeRecords()) expect(r.key).not.toBe('deco-sample');
  });
});

/** Vertex i of a part as [x, y, z]. */
const vtx = (p: DecoPart, i: number): [number, number, number] => [p.position[i * 3]!, p.position[i * 3 + 1]!, p.position[i * 3 + 2]!];
const nrm = (p: DecoPart, i: number): [number, number, number] => [p.normal[i * 3]!, p.normal[i * 3 + 1]!, p.normal[i * 3 + 2]!];
const col = (p: DecoPart, i: number): [number, number, number] => [p.color[i * 3]!, p.color[i * 3 + 1]!, p.color[i * 3 + 2]!];
const count = (p: DecoPart) => p.position.length / 3;

describe('the Deco kit, MI5 review 2 (day look, neon, dressing)', () => {
  // A bare record on the fixture's footprint: the front (edge 7) plain, with only what a test adds.
  const bare = (over: Partial<FacadeRecord>): FacadeRecord =>
    ({ ...record, faces: [], corners: [], site: [], defaultFace: undefined, rooftop: { units: 0, bulkhead: false }, ...over }) as unknown as FacadeRecord;
  const front = faceFrames(FOOTPRINT.outline)[7]!;
  /** A point on the front face's plane at (u, y), out o. */
  const onFront = (u: number, o: number): [number, number] => [front.x + front.ux * u + front.nx * o, front.z + front.uz * u + front.nz * o];
  /** The wall colour's brightness (sum) at the front face's plane, nearest (u, y). */
  const wallAt = (p: DecoPart, u: number, y: number): number => {
    const [x, z] = onFront(u, 0);
    let best = Infinity;
    let k = 0;
    for (let i = 0; i < count(p); i++) {
      const [px, py, pz] = vtx(p, i);
      const n = nrm(p, i);
      if (Math.abs(n[0] - front.nx) > 1e-3 || Math.abs(n[2] - front.nz) > 1e-3) continue;
      // On the wall plane (not a slab's front edge, which also faces out).
      if (Math.abs((px - front.x) * front.nx + (pz - front.z) * front.nz) > 0.01) continue;
      const d = Math.hypot(px - x, pz - z) + Math.abs(py - y) * 4;
      if (d < best) {
        best = d;
        const c = col(p, i);
        k = c[0] + c[1] + c[2];
      }
    }
    return k;
  };

  it('bakes shading into the stucco: grime at the foot, a shadow under an eyebrow, undersides darker', () => {
    const r = bare({ faces: [{ edge: 7, windows: 'none', features: [{ type: 'eyebrow', y: [7.5], out: 0.8, thick: 0.12 }] }] });
    const wall = buildDeco(r, FOOTPRINT.outline).get('wall')!;
    const u = 6;
    const clear = wallAt(wall, u, 5.0);
    expect(wallAt(wall, u, 7.5)).toBeLessThan(clear * 0.85); // just under the eyebrow
    expect(wallAt(wall, u, 0)).toBeLessThan(clear * 0.9); // the grime at the ground
    expect(wallAt(wall, u, 7.5 - 1.3)).toBeCloseTo(clear, 2); // the eyebrow's shadow is gone 1.2 m down
    // The eyebrow's underside (facing down) is darker than its top.
    let top = 0;
    let under = 0;
    for (let i = 0; i < count(wall); i++) {
      const [, y] = vtx(wall, i);
      if (Math.abs(y - 7.5) < 1e-3 && nrm(wall, i)[1] < -0.99) under = Math.max(under, col(wall, i)[0]);
      if (Math.abs(y - 7.62) < 1e-3 && nrm(wall, i)[1] > 0.99) top = Math.max(top, col(wall, i)[0]);
    }
    expect(under).toBeGreaterThan(0);
    expect(under).toBeLessThan(top * 0.7);
  });

  it('jitters each face a little, the same way every time', () => {
    const r = bare({});
    const a = buildDeco(r, FOOTPRINT.outline).get('wall')!;
    const b = buildDeco(r, FOOTPRINT.outline).get('wall')!;
    expect(b.color).toEqual(a.color);
    // Two faces of one wall colour differ by a few percent at mid-height, never more than the jitter allows.
    const mid = (e: number) => {
      const f = faceFrames(FOOTPRINT.outline)[e]!;
      for (let i = 0; i < count(a); i++) {
        const n = nrm(a, i);
        const [x, y, z] = vtx(a, i);
        if (Math.abs(n[0] - f.nx) < 1e-3 && Math.abs(n[2] - f.nz) < 1e-3 && y > 3 && y < 4 && Math.abs((x - f.x) * f.nx + (z - f.z) * f.nz) < 0.01) return col(a, i);
      }
      throw new Error(`no wall on edge ${e}`);
    };
    const [c7, c1] = [mid(7), mid(1)];
    expect(c7).not.toEqual(c1);
    for (let k = 0; k < 3; k++) expect(Math.abs(c7[k]! / c1[k]! - 1)).toBeLessThan(0.12);
  });

  it('puts fin letters on the flanks, the front edge or both', () => {
    const fin = (signFace?: 'flanks' | 'front' | 'both') =>
      bare({ faces: [{ edge: 7, features: [{ type: 'fin', u: 10, w: 1, out: 1.2, y0: 5, y1: 11, sign: { text: 'AB', colour: 'neon' }, ...(signFace ? { signFace } : {}) }] }] });
    /** Sign-art quads (glow attribute's second channel 1) by the way they face: [toward the street, sideways]. */
    const faces = (r: FacadeRecord): [number, number] => {
      const neon = buildDeco(r, FOOTPRINT.outline).get('neon')!;
      let street = 0;
      let side = 0;
      for (let i = 0; i < count(neon); i += 4) {
        if (neon.extra![i * 2 + 1] !== 1) continue;
        const n = nrm(neon, i);
        if (Math.abs(n[0] - front.nx) < 1e-3 && Math.abs(n[2] - front.nz) < 1e-3) street++;
        else side++;
      }
      return [street, side];
    };
    expect(faces(fin())).toEqual([0, 2]);
    expect(faces(fin('flanks'))).toEqual([0, 2]);
    expect(faces(fin('front'))).toEqual([1, 0]);
    expect(faces(fin('both'))).toEqual([1, 2]);
  });

  it("gives sign letters a day paint apart from the tube's glow, and keeps the neon's colour in the vertex", () => {
    expect(defaultDayPaint('#35e4ff', 'letters', 3)).not.toBe('#35e4ff');
    // Channel letters by day are a deep shade of the neon; on a panel, a pale tint; unlit lettering is its colour.
    const lum = (hex: string) => [16, 8, 0].reduce((s, k) => s + ((parseInt(hex.slice(1), 16) >> k) & 255), 0);
    expect(lum(defaultDayPaint('#35e4ff', 'letters', 3))).toBeLessThan(lum('#35e4ff') * 0.6);
    expect(lum(defaultDayPaint('#1f4f9e', 'panel', 3))).toBeGreaterThan(lum('#1f4f9e'));
    expect(defaultDayPaint('#1d3b57', 'letters', 0)).toBe('#1d3b57');
    const r = bare({ faces: [{ edge: 7, features: [{ type: 'sign', u: 10, y: 6, w: 4, h: 1, sign: { text: 'AB', colour: '#ff0000' } }] }] });
    const neon = buildDeco(r, FOOTPRINT.outline).get('neon')!;
    // The sign quad's vertex colour is the neon's (what glows), flagged as sign art.
    expect(col(neon, 0)[0]).toBeCloseTo(1, 3);
    expect(col(neon, 0)[1]).toBeCloseTo(0, 3);
    expect(neon.extra![1]).toBe(1);
  });

  it('wraps a porch round a rounded corner and onto the next face, with café umbrellas over its tables', () => {
    const r = bare({
      corners: [{ at: 7, radius: 3 }],
      faces: [{ edge: 7, features: [{ type: 'porch', out: 3, h: 0.45, cafe: 6, umbrellas: 3, wrap: 9 }] }],
    });
    const parts = buildDeco(r, FOOTPRINT.outline);
    const tile = parts.get('tile')!;
    // The terrace's floor runs round the corner (an arc 3 to 6 m from its centre) and on along edge 6.
    const [vx, vz] = FOOTPRINT.outline[7]!;
    let onArc = 0;
    let onLeg = 0;
    const side = faceFrames(FOOTPRINT.outline)[6]!;
    for (let i = 0; i < count(tile); i++) {
      const [x, y, z] = vtx(tile, i);
      if (Math.abs(y - 0.45) > 1e-3) continue;
      const dv = Math.hypot(x - vx, z - vz);
      const out = (x - side.x) * side.nx + (z - side.z) * side.nz;
      if (dv < 4.5 && out > 0.5) onArc++;
      // Along edge 6, 4 to 9 m from the corner, out from its wall.
      if (dv > 4 && dv < 9 && out > 0.5 && out < 3.2) onLeg++;
    }
    expect(onArc).toBeGreaterThan(8);
    expect(onLeg).toBeGreaterThan(0);
    // Three umbrellas: their apexes stand over the porch, under the ground floor's top.
    const paint = parts.get('paint')!;
    const apexes = new Set<string>();
    for (let i = 0; i < count(paint); i++) {
      const [x, y, z] = vtx(paint, i);
      if (y > 3 && y < r.groundM) apexes.add(`${x.toFixed(2)},${y.toFixed(2)},${z.toFixed(2)}`);
    }
    expect(apexes.size).toBeGreaterThanOrEqual(3);
  });

  it('glazes the ground floor round a rounded corner, and builds unlit portholes as metal discs', () => {
    const r = bare({
      corners: [{ at: 7, radius: 3 }],
      faces: [
        {
          edge: 7,
          bays: [{ w: 5, windows: ['corner', 'none'] }, { w: 0, windows: 'none' }],
          features: [
            { type: 'porthole', u: 12, y: 6, r: 0.4, lit: false },
            { type: 'porthole', u: 16, y: 6, r: 0.4 },
          ],
        },
      ],
    });
    const parts = buildDeco(r, FOOTPRINT.outline);
    const glass = parts.get('glass')!;
    const [vx, vz] = FOOTPRINT.outline[7]!;
    let curved = 0;
    for (let i = 0; i < count(glass); i++) {
      const [x, y, z] = vtx(glass, i);
      if (Math.hypot(x - vx, z - vz) < 2 && y > 0.4 && y < r.groundM) curved++;
    }
    expect(curved).toBeGreaterThan(8);
    const near = (p: DecoPart, u: number) => {
      const [x, z] = onFront(u, 0);
      let n = 0;
      for (let i = 0; i < count(p); i++) {
        const [px, py, pz] = vtx(p, i);
        if (Math.hypot(px - x, pz - z) < 0.6 && Math.abs(py - 6) < 0.6) n++;
      }
      return n;
    };
    expect(near(glass, 12)).toBe(0);
    expect(near(parts.get('metal')!, 12)).toBeGreaterThan(16);
    expect(near(glass, 16)).toBeGreaterThan(0);
  });

  it('stands palms, umbrellas, bar canopies and glass-block bars on the deck', () => {
    const deck: [number, number][] = [pt(156.6, -1055), pt(165.9, -1053.7), pt(164, -1040), pt(155, -1041.5)];
    const [c0, c1, bar] = [at(157, -1048), at(160, -1045), at(162, -1043)];
    const r = bare({
      site: [
        { type: 'deck', outline: deck, h: 0.45 },
        { type: 'palm', ...at(160, -1050), h: 10 },
        { type: 'palm', ...at(170, -1030) },
        { type: 'umbrella', ...at(161, -1045), colour: 'accent', table: true },
        { type: 'canopy', outline: [pt(157, -1048), pt(160, -1048), pt(160, -1045), pt(157, -1045)], h: 3 },
        { type: 'bar', ...bar, w: 3, d: 0.8, yaw: 0, front: 'glassblock' },
      ],
    });
    const b = new DecoBuilder();
    b.add(r, FOOTPRINT.outline);
    // Palms are placed (the view instances the game's palm), on the deck or the ground, at their height.
    expect(b.palms).toHaveLength(2);
    expect(b.palms[0]).toMatchObject({ ...at(160, -1050), h: 10 });
    expect(b.palms[0]!.y).toBeCloseTo(0.45, 5);
    expect(b.palms[1]!.y).toBeCloseTo(0, 5);
    expect(b.palms[1]!.h).toBe(9);
    const parts = b.finish();
    // The canopy's roof stands 3 m over the deck.
    const paint = parts.get('paint')!;
    let roof = 0;
    for (let i = 0; i < count(paint); i++) {
      const [x, y, z] = vtx(paint, i);
      if (x > c0.x - 0.1 && x < c1.x + 0.1 && z > c0.z - 0.1 && z < c1.z + 0.1 && Math.abs(y - 3.45) < 1e-3) roof++;
    }
    expect(roof).toBeGreaterThan(0);
    // The glass-block bar's sides are lit glass round its box.
    const glass = parts.get('glass')!;
    let block = 0;
    for (let i = 0; i < count(glass); i++) {
      const [x, , z] = vtx(glass, i);
      if (Math.abs(x - bar.x) < 1.6 && Math.abs(z - bar.z) < 0.5) {
        block++;
        expect(col(glass, i)[0]).toBeCloseTo(0.8, 5);
      }
    }
    expect(block).toBe(16);
    expect(checkFacade(r, FOOTPRINT.outline, FOOTPRINT.roofM)).toEqual([]);
  });

  it('runs a pylon back by its depth and stacks its stepped top', () => {
    const r = bare({ faces: [{ edge: 7, features: [{ type: 'pylon', u0: 10, u1: 14, y1: 14, out: 0.3, depth: 2, steps: [{ inset: 0.5, h: 0.8 }, { inset: 0.5, h: 0.6 }] }] }] });
    const wall = buildDeco(r, FOOTPRINT.outline).get('wall')!;
    let top = -Infinity;
    let back = Infinity;
    for (let i = 0; i < count(wall); i++) {
      const [x, y, z] = vtx(wall, i);
      const o = (x - front.x) * front.nx + (z - front.z) * front.nz;
      const u = (x - front.x) * front.ux + (z - front.z) * front.uz;
      if (u < 9.9 || u > 14.1) continue;
      top = Math.max(top, y);
      if (y > 13) back = Math.min(back, o);
    }
    // 14 m, its 0.12 m coping, two steps and their 0.08 m copings.
    expect(top).toBeCloseTo(14 + 0.12 + 0.8 + 0.08 + 0.6 + 0.08, 3);
    expect(back).toBeLessThan(-2);
  });
});

describe('the shipped hero records (assets/miami/facades) through the kit', () => {
  it('builds each on its footprint: finite, wound to its normals, inside the triangle budget, its signs packed', async () => {
    const records = loadFacadeRecords();
    expect(records.length).toBeGreaterThanOrEqual(4);
    const shippedFootprints = await loadHeroFootprints(records.map((r) => r.buildingId));
    const atlas = new SignAtlas();
    const b = new DecoBuilder();
    for (const shippedRecord of records) {
      // Placed in the world as the view places them (both are packet-local as shipped).
      const r = placeFacade(shippedRecord);
      const local = shippedFootprints.get(r.buildingId);
      expect(local, `${r.key}: no footprint ${r.buildingId} in hero-footprints.json`).toBeDefined();
      const fp = placeFootprint(local!);
      expect(checkFacade(r, fp.outline, fp.roofM)).toEqual([]);
      b.add(r, fp.outline, { atlas, halos: true });
    }
    const parts = b.finish();
    let tris = 0;
    for (const [slot, p] of parts) {
      for (const a of [p.position, p.normal, p.uv, p.color, ...(p.extra ? [p.extra] : [])]) expect(finite(a), `${slot}: a value is not finite`).toBe(true);
      tris += p.index.length / 3;
      // Every triangle faces the way its vertex normals do (degenerate ones, a pane fan's doubled corner, aside).
      let against = 0;
      for (let t = 0; t < p.index.length; t += 3) {
        const [ia, ib, ic] = [p.index[t]!, p.index[t + 1]!, p.index[t + 2]!];
        const v = (i: number) => new THREE.Vector3(p.position[i * 3]!, p.position[i * 3 + 1]!, p.position[i * 3 + 2]!);
        const n = (i: number) => new THREE.Vector3(p.normal[i * 3]!, p.normal[i * 3 + 1]!, p.normal[i * 3 + 2]!);
        const face = v(ib).sub(v(ia)).cross(v(ic).sub(v(ia)));
        if (face.length() < 1e-6) continue;
        if (face.dot(n(ia).add(n(ib)).add(n(ic))) < 0) against++;
      }
      expect(against, `${slot}: ${against} triangles wound against their normals`).toBe(0);
    }
    // All four heroes, detail included (what Low draws within 150 m): under 80k triangles.
    expect(tris).toBeLessThan(80_000);
    // The palms stand on the site, a sane number at a palm's height.
    expect(b.palms.length).toBeLessThanOrEqual(24);
    for (const p of b.palms) {
      expect(Number.isFinite(p.x + p.y + p.z + p.yaw)).toBe(true);
      expect(p.h).toBeGreaterThan(3);
      expect(p.h).toBeLessThan(20);
    }
    // Every sign fits the one atlas at full size: none shrunk, none left out.
    expect(atlas.signs).toBeGreaterThan(4);
    const layout = atlas.layout();
    expect(layout.dropped).toEqual([]);

    expect(layout.scale).toBe(1);
  });

  it('shrinks the signs to fit the atlas, and past that leaves out only the signs that still do not fit', () => {
    const fixed: [number, number][] = [[32, 32], [256, 64], [128, 128], [8, 8]];
    // Shrinks: eight 500 px signs don't fit 1024 px at full size.
    const shrunk = layoutAtlas([...fixed, ...Array.from({ length: 8 }, (): [number, number] => [500, 300])], 4);
    expect(shrunk.scale).toBeLessThan(1);
    expect(shrunk.dropped).toEqual([]);
    // Far too many: the fixed items and most signs stay, the rest are dropped (never a throw).
    const many = layoutAtlas([...fixed, [900, 900], ...Array.from({ length: 300 }, (): [number, number] => [400, 200])], 4);
    expect(many.dropped.length).toBeGreaterThan(0);
    expect(many.dropped.every((i) => i >= 4)).toBe(true);
    expect(many.rects.slice(0, 4).every((r) => r !== null)).toBe(true);
    expect(many.rects.filter((r) => r !== null).length).toBeGreaterThan(20);
    // Placed rects stay inside the atlas and never overlap.
    const placed = many.rects.filter((r): r is [number, number, number, number] => r !== null);
    for (const [x, y, w, h] of placed) expect(x >= 0 && y >= 0 && x + w <= 1024 && y + h <= 1024).toBe(true);
    for (let i = 0; i < placed.length; i++)
      for (let j = i + 1; j < placed.length; j++) {
        const [a, c] = [placed[i]!, placed[j]!];
        expect(a[0] < c[0] + c[2] && c[0] < a[0] + a[2] && a[1] < c[1] + c[3] && c[1] < a[1] + a[3]).toBe(false);
      }
    // A sign left out maps to the blank cell, so its quads draw nothing.
    const atlas = new SignAtlas(512);
    const art = (text: string) => ({ text, colour: '#ff0000', style: 'letters' as const, glow: 3, vertical: false, panel: '#ffffff', day: '#800000' });
    const uvs = ['A', 'B', 'C', 'D', 'E'].map((t) => new Float32Array(atlas.sign(art(t), 10, 10).slice(0, 2)));
    const laid = atlas.layout();
    expect(atlas.dropped.length).toBeGreaterThan(0);
    expect(atlas.dropped.length).toBeLessThan(5);
    const blank = laid.rects[3]!;
    for (const [k, uv] of uvs.entries()) {
      atlas.remap(uv);
      const [x, y] = [uv[0]! * 512, (1 - uv[1]!) * 512];
      const inBlank = x >= blank[0] && x <= blank[0] + blank[2] && y >= blank[1] && y <= blank[1] + blank[3];
      expect(inBlank, `sign ${k}`).toBe(atlas.dropped.includes('ABCDE'[k]!));
    }
  });
});
