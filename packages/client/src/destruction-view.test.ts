import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { CITY_WITH_BASE, decodeBlockout, Destruction, POLY_INDEX, rubbleBox, RUBBLE_HEIGHT, type DestructibleBuilding } from '@game/shared';
import { MIAMI_BLOCKOUT_DATA } from '@game/shared/miami-blockout';
import { polySource } from '@game/shared/miami-poly';
import { brokenBlock, DestructionView, HEAP_TRIANGLES, lumpyHeap, lumpyTriangles, plainHeap } from './destruction-view';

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

describe("real Miami's polygon buildings (F6 #1574)", () => {
  const miami = decodeBlockout(MIAMI_BLOCKOUT_DATA);
  const source = polySource(miami, null);
  const TURNED = 'bk-w640369108'; // a rectangle 22.8 x 14.3 m, two storeys, standing 37 degrees to the axes
  const index = POLY_INDEX + miami.ids.indexOf(TURNED);
  const make = () => {
    const d = new Destruction(CITY_WITH_BASE);
    d.setPolySource(source);
    const view = new DestructionView(d, 64);
    const [, debris, rubble] = view.group.children as [THREE.InstancedMesh, THREE.InstancedMesh, THREE.Mesh];
    return { d, view, debris, rubble };
  };

  it('throws their debris in the massing\'s tone and lays their heaps turned with their chunks, with no plain box of its own', () => {
    const { d, view, debris, rubble } = make();
    view.polyTint = (b) => (b.id === TURNED ? 0x2040ff : 0xffffff);
    view.update(1 / 30, []);
    const b = d.ensureBuilding(index)!;
    const wall = d.chunksOf(b).find((c) => c.kind === 'wall' && c.storey === 0)!;
    expect(Math.abs(Math.sin(wall.yaw! * 2))).toBeGreaterThan(0.5);
    expect(view.drawsBox(wall.id)).toBe(false);
    d.apply([wall.id]);
    view.update(1 / 30, []);
    expect(view.drawsBox(wall.id)).toBe(false);
    expect(view.debrisCount).toBeGreaterThan(0);
    // Some lumps are the wall's paint (the tone given, dulled), the rest the broken core: blue ones here.
    const colours = debris.instanceColor!.array;
    let painted = 0;
    for (let i = 0; i < view.debrisCount; i++) if (colours[i * 3 + 2]! > colours[i * 3]! * 2) painted++;
    expect(painted).toBeGreaterThan(0);
    expect(painted).toBeLessThan(view.debrisCount);
    // The broken core is the darker concrete of its heaps, not the kit's pale core (which read as ice on a pale massing).
    const concrete = new THREE.Color().setHex(0x8e867a, THREE.SRGBColorSpace);
    let cores = 0;
    for (let i = 0; i < view.debrisCount; i++) if (Math.abs(colours[i * 3]! - concrete.r) < 1e-4 && Math.abs(colours[i * 3 + 2]! - concrete.b) < 1e-4) cores++;
    expect(cores).toBe(view.debrisCount - painted);
    // Its heap: the shared rubble box, turned by the chunk's yaw about its middle (a corner of its foot is where the
    // turn puts it, not where the world's axes would).
    const pos = rubble.geometry.getAttribute('position');
    const box = rubbleBox(wall);
    const [cos, sin] = [Math.cos(wall.yaw!), Math.sin(wall.yaw!)];
    const corner = [box.x - box.hx * cos - box.hz * sin, box.z + box.hx * sin - box.hz * cos];
    let near = Infinity;
    let onAxes = Infinity;
    for (let i = 0; i < pos.count; i++) {
      if (pos.getY(i) > 0.01) continue;
      near = Math.min(near, Math.hypot(pos.getX(i) - corner[0]!, pos.getZ(i) - corner[1]!));
      onAxes = Math.min(onAxes, Math.hypot(pos.getX(i) - (box.x - box.hx), pos.getZ(i) - (box.z - box.hz)));
    }
    expect(near).toBeLessThan(1e-3);
    expect(onAxes).toBeGreaterThan(0.2);
    view.dispose();
  });

  it('draws their heaps as low lumpy rubble in their own tone once given a material, in a mesh of their own, and clears it', () => {
    const { d, view, rubble } = make();
    const material = new THREE.MeshBasicNodeMaterial();
    view.usePolyRubble(material);
    const heaps = view.group.children.find((m) => m.name === 'poly-rubble') as THREE.Mesh;
    expect(heaps.material).toBe(material);
    expect(heaps.visible).toBe(false);
    view.polyTint = () => 0x2040ff;
    view.update(1 / 30, []);
    const b = d.ensureBuilding(index)!;
    const wall = d.chunksOf(b).find((c) => c.kind === 'wall' && c.storey === 0)!;
    const core = d.chunks.find((c) => c.kind === 'wall')!;
    d.apply([wall.id, core.id]);
    view.update(1 / 30, []);
    // The kit's heap keeps the kit's slab; the polygon building's is in the other mesh.
    expect(rubble.visible).toBe(true);
    expect(rubble.geometry.getAttribute('position').count).toBe(30);
    expect(heaps.visible).toBe(true);
    const pos = heaps.geometry.getAttribute('position');
    const col = heaps.geometry.getAttribute('color');
    expect(pos.count).toBeGreaterThan(30);
    expect(heaps.geometry.getAttribute('normal').count).toBe(pos.count);
    // Within its collision shape's footprint, turned with the wall (a hair of slack), never a storey tall, and not flat.
    const box = rubbleBox(wall);
    const [cos, sin] = [Math.cos(wall.yaw!), Math.sin(wall.yaw!)];
    const heights = new Set<number>();
    let [blue, grey] = [0, 0];
    for (let i = 0; i < pos.count; i++) {
      const [dx, dz] = [pos.getX(i) - box.x, pos.getZ(i) - box.z];
      expect(Math.abs(dx * cos - dz * sin)).toBeLessThanOrEqual(box.hx + 0.02);
      expect(Math.abs(dx * sin + dz * cos)).toBeLessThanOrEqual(box.hz + 0.02);
      expect(pos.getY(i)).toBeLessThan(RUBBLE_HEIGHT + 0.2);
      expect(pos.getY(i)).toBeGreaterThan(-0.1);
      heights.add(Math.round(pos.getY(i) * 100));
      if (col.getZ(i) > col.getX(i) * 1.5) blue++;
      else grey++;
    }
    expect(heights.size).toBeGreaterThan(3);
    // Some of it the building's tone (blue here), most of it broken concrete.
    expect(blue).toBeGreaterThan(0);
    expect(grey).toBeGreaterThan(0);
    // The rebuild clears it; the kit's heap stays.
    const { ids, remap } = d.restore(index);
    d.freePoly(index);
    view.restore(b.id, ids, remap);
    view.update(1 / 30, []);
    expect(heaps.visible).toBe(false);
    expect(rubble.visible).toBe(true);
    const freed = vi.spyOn(heaps.geometry, 'dispose');
    view.dispose();
    expect(freed).toHaveBeenCalled();
    material.dispose();
  });

  it('clears a rebuilt polygon building away though its chunks are gone, and sees the next blast', () => {
    const { d, view, rubble } = make();
    view.update(1 / 30, []);
    const b = d.ensureBuilding(index)!;
    const walls = d.chunksOf(b).filter((c) => c.kind === 'wall');
    d.apply([walls[0]!.id, walls[1]!.id]);
    view.update(1 / 30, []);
    // The rebuild: stood up, then freed (Simulation.restoreBuilding does both).
    const { ids, remap } = d.restore(index);
    expect(d.freePoly(index)).toBe(b);
    expect(() => view.restore(b.id, ids, remap)).not.toThrow();
    view.update(1 / 30, []);
    expect(view.debrisCount).toBe(0);
    expect(rubble.visible).toBe(false);
    const core = d.chunks.find((c) => c.kind === 'wall')!;
    d.apply([core.id]);
    view.update(1 / 30, []);
    expect(view.debrisCount).toBeGreaterThan(0);
    view.dispose();
  });

  it('forgets them when they are taken out of the destruction state, keeps its place in the log, and takes them back as old damage', () => {
    const { d, view, rubble } = make();
    view.update(1 / 30, []);
    const b = d.ensureBuilding(index)!;
    const wall = d.chunksOf(b).find((c) => c.kind === 'wall' && c.storey === 0)!;
    const core = d.chunks.filter((c) => c.kind === 'wall');
    // A core wall, the polygon wall, another core wall: the polygon one is in the middle of the log.
    d.apply([core[0]!.id, wall.id, core[1]!.id]);
    view.update(1 / 30, []);
    const heaps = rubble.geometry.getAttribute('position').count;
    const before = d.order.slice();
    d.setPolySource(null);
    expect(d.order.length).toBe(before.length - 1);
    view.forgetPoly(before);
    view.update(1 / 30, []);
    // Its heap is gone, the core's two stay; a core chunk that falls next is seen (the cursor moved back by one).
    expect(rubble.geometry.getAttribute('position').count).toBe(heaps - 5 * 6);
    const pieces = view.debrisCount;
    d.apply([core[2]!.id]);
    view.update(1 / 30, []);
    expect(view.debrisCount).toBeGreaterThan(pieces);
    // The source back: its chunk is down again, taken in as old damage: its heap, nothing thrown, nothing told.
    let told = 0;
    view.onFall = () => told++;
    const count = view.debrisCount;
    expect(d.setPolySource(source)).toEqual([wall.id]);
    view.absorb();
    view.update(1 / 30, []);
    expect(told).toBe(0);
    expect(view.debrisCount).toBeLessThanOrEqual(count);
    expect(rubble.geometry.getAttribute('position').count).toBe(heaps + 5 * 6);
    view.dispose();
  });
});

describe('the rubble heaps of a bombarded Miami block', () => {
  const miami = decodeBlockout(MIAMI_BLOCKOUT_DATA);
  const source = polySource(miami);
  const TOWER = 'bk-w294683622';
  /** Every chunk of every building within 90 m of the 30 m tower down (perf:bombard's block, flattened), as old damage. */
  const flatten = () => {
    const tower = miami.ids.indexOf(TOWER);
    const mid = { x: (source.bounds[tower * 4]! + source.bounds[tower * 4 + 2]!) / 2, z: (source.bounds[tower * 4 + 1]! + source.bounds[tower * 4 + 3]!) / 2 };
    const d = new Destruction(CITY_WITH_BASE);
    d.setPolySource(source);
    const view = new DestructionView(d, 64);
    const material = new THREE.MeshBasicNodeMaterial();
    view.usePolyRubble(material);
    view.update(1 / 30, []);
    const built: DestructibleBuilding[] = [];
    for (const b of source.near(mid.x, mid.z, 90)) {
      const building = d.ensureBuilding(POLY_INDEX + b);
      if (!building) continue;
      built.push(building);
      d.apply(d.chunksOf(building).map((c) => c.id));
    }
    view.absorb();
    view.update(1 / 30, []);
    const mesh = view.group.children.find((m) => m.name === 'poly-rubble') as THREE.Mesh;
    return { d, view, mesh, material, built };
  };

  it(`keeps the lumpy heaps within HEAP_TRIANGLES (${HEAP_TRIANGLES}); the rest are the plain hull, in the same mesh, the same on every client`, () => {
    const { view, mesh, material } = flatten();
    const counts = view.heapCounts;
    // 14 buildings, 2,478 chunks: 1,251 heaps, which all lumpy were 131,664 triangles.
    expect(counts.poly).toBeGreaterThan(1000);
    expect(counts.lumpy).toBeGreaterThan(100);
    expect(counts.lumpy).toBeLessThan(counts.poly);
    const lumpyTris = counts.polyTriangles - (counts.poly - counts.lumpy) * 10;
    expect(lumpyTris).toBeLessThanOrEqual(HEAP_TRIANGLES);
    expect(lumpyTris).toBeGreaterThan(HEAP_TRIANGLES - 400);
    expect(mesh.geometry.getAttribute('position').count).toBe(counts.polyTriangles * 3);
    expect(mesh.geometry.getAttribute('normal').count).toBe(counts.polyTriangles * 3);
    expect(mesh.geometry.getAttribute('color').count).toBe(counts.polyTriangles * 3);
    // Deterministic: another client given the same damage draws the very same heaps.
    const again = flatten();
    expect(Array.from(again.mesh.geometry.getAttribute('position').array)).toEqual(Array.from(mesh.geometry.getAttribute('position').array));
    expect(Array.from(again.mesh.geometry.getAttribute('color').array)).toEqual(Array.from(mesh.geometry.getAttribute('color').array));
    again.view.dispose();
    again.material.dispose();
    view.dispose();
    material.dispose();
  });

  it('counts a lumpy heap\'s triangles without making it, and draws a plain one as the kit\'s ten in broken concrete', () => {
    const tint = new THREE.Color(0.2, 0.3, 0.9);
    for (const [hx, hz, yaw] of [[0.6, 0.6, 0], [1.75, 0.6, 0.6], [3, 3, 1.2], [0.15, 2, -0.3]] as const) {
      const r = { x: 10, y: 0, z: -4, hx, hz, yaw };
      const pos: number[] = [];
      lumpyHeap(r, tint, pos, [], []);
      expect(pos.length / 9).toBe(lumpyTriangles(r));
      const plain: number[] = [];
      const col: number[] = [];
      plainHeap(r, tint, plain, [], col);
      expect(plain.length / 9).toBe(10);
      // Greyer than the tone: broken concrete with a little of the building's.
      for (let i = 0; i < col.length; i += 3) expect(col[i + 2]!).toBeLessThan(col[i]! * 1.5);
    }
  });

  it('gives a rebuilt building\'s budget to the heaps laid after it, and a heap keeps what it was drawn as while it lies', () => {
    const { d, view, built, material } = flatten();
    const before = view.heapCounts;
    // The rebuild of the first building laid: its heaps go, and nothing still lying changes from plain to lumpy.
    const first = built[0]!;
    const { ids, remap } = d.restore(first.index);
    d.freePoly(first.index);
    view.restore(first.id, ids, remap);
    view.update(1 / 30, []);
    const after = view.heapCounts;
    expect(after.poly).toBeLessThan(before.poly);
    expect(after.lumpy).toBeLessThan(before.lumpy);
    // Knocked down again, it is laid last: lumpy only while the budget its heaps gave back lasts.
    d.apply(d.chunksOf(d.ensureBuilding(first.index)!).map((c) => c.id));
    view.absorb();
    view.update(1 / 30, []);
    const again = view.heapCounts;
    expect(again.poly).toBe(before.poly);
    expect(again.lumpy).toBe(before.lumpy);
    expect(again.polyTriangles - (again.poly - again.lumpy) * 10).toBeLessThanOrEqual(HEAP_TRIANGLES);
    view.dispose();
    material.dispose();
  });
});
