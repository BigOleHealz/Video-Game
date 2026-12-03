import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { CITY, Destruction, glassEntry, glazedDoors, HOUSES, GlassMap, PANE_GONE, PANE_HOLED, PANE_WEBBED } from '@game/shared';
import { collapse, GLASS_FX, GlassView, glassSpots, measurePane, paneMiddle, paneVertices, paneWallChunks, restorePositions, savePositions } from './glass-view';

const map = new GlassMap(CITY);

/** A pane's glass as the kit draws it: a quad 0.1 m in from the facade, set inside its cell. */
function quad(id: number): number[] {
  const r = map.rect(id)!;
  const at = (a: number, h: number) => [r.x + r.dx * a * r.width - r.nx * 0.1, r.y + h * r.height, r.z + r.dz * a * r.width - r.nz * 0.1];
  return [...at(0.2, 0.2), ...at(0.8, 0.2), ...at(0.8, 0.7), ...at(0.2, 0.7)];
}

describe('glass view', () => {
  const [a, b] = map.ids();

  it('finds each pane’s vertices in an indexed mesh and in a triangle soup', () => {
    const positions = new Float32Array([...quad(a!), ...quad(b!)]);
    const index = [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7];
    const indexed = paneVertices(map, positions, 3, 0, index);
    expect([...indexed.get(a!)!].sort()).toEqual([0, 1, 2, 3]);
    expect([...indexed.get(b!)!].sort()).toEqual([4, 5, 6, 7]);
    // The same quads unrolled into an interleaved soup (stride 11, position first).
    const soup = new Float32Array(index.length * 11);
    index.forEach((v, i) => soup.set(positions.subarray(v * 3, v * 3 + 3), i * 11));
    const unrolled = paneVertices(map, soup, 11, 0, null);
    expect(unrolled.get(a!)!.length).toBe(6);
    expect(unrolled.get(b!)!.length).toBe(6);
  });

  it('collapsing a pane leaves its triangles with no area and its neighbour untouched', () => {
    const positions = new Float32Array([...quad(a!), ...quad(b!)]);
    const index = [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7];
    const panes = paneVertices(map, positions, 3, 0, index);
    const before = positions.slice(12);
    collapse(positions, 3, 0, panes.get(a!)!);
    for (let i = 1; i < 4; i++) expect([...positions.subarray(i * 3, i * 3 + 3)]).toEqual([...positions.subarray(0, 3)]);
    expect([...positions.slice(12)]).toEqual([...before]);
  });

  it('ignores glass that is off every facade', () => {
    const far = new Float32Array([5000, 1, 5000, 5001, 1, 5000, 5001, 2, 5000]);
    expect(paneVertices(map, far, 3, 0, null).size).toBe(0);
  });

  it('groups a blast’s panes into a few sound spots, and a lone pane into one', () => {
    const m = paneMiddle(map.rect(a!)!);
    const near = map.panesNear(m.x, m.y, m.z, 9);
    expect(near.length).toBeGreaterThan(3);
    const spots = glassSpots(map, near);
    expect(spots.length).toBeLessThan(near.length);
    expect(spots.reduce((n, s) => n + s.panes, 0)).toBe(near.length);
    expect(glassSpots(map, [a!])).toEqual([{ ...m, panes: 1 }]);
  });

  it('throws fewer shards on cheaper tiers', () => {
    expect(GLASS_FX.low.maxShards).toBeLessThan(GLASS_FX.medium.maxShards);
    expect(GLASS_FX.medium.maxShards).toBeLessThan(GLASS_FX.high.maxShards);
    expect(GLASS_FX.low.shards).toBeLessThan(GLASS_FX.high.shards);
  });

  it('measures a pane’s glass from its vertices, and a mended pane gets its exact positions back', () => {
    const positions = new Float32Array([...quad(a!), ...quad(b!)]);
    const panes = paneVertices(map, positions, 3, 0, [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
    const r = map.rect(a!)!;
    const m = measurePane(r, positions, 3, 0, panes.get(a!)!);
    expect(m.a0).toBeCloseTo(r.width * 0.2, 4);
    expect(m.a1).toBeCloseTo(r.width * 0.8, 4);
    expect(m.y0).toBeCloseTo(r.y + r.height * 0.2, 4);
    expect(m.out).toBeCloseTo(-0.1, 4);
    const original = positions.slice();
    const saved = savePositions(positions, 3, 0, panes.get(a!)!);
    collapse(positions, 3, 0, panes.get(a!)!);
    restorePositions(positions, 3, 0, panes.get(a!)!, saved);
    expect([...positions]).toEqual([...original]);
  });

  it("shows a walk-in's painted storefront rooms only while its real rooms are too far away to draw", () => {
    const view = new GlassView(map, 'medium');
    // A tower's lobby storefront (walk-in now) in the kit city's merged mesh.
    const panes = map.ids().filter((id) => map.buildingOf(id) === 'hero-maravela' && map.clear(id));
    expect(panes.length).toBeGreaterThan(1);
    expect(panes.every((id) => map.farRoom(id) && !map.hollow(id))).toBe(true);
    const group = new THREE.Group();
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(panes.flatMap(quad)), 3));
    geometry.setIndex(panes.flatMap((_, i) => [0, 1, 2, 0, 2, 3].map((k) => k + i * 4)));
    const mesh = new THREE.Mesh(geometry);
    mesh.name = 'kit:shopglass';
    group.add(mesh);
    view.attach(group);
    view.update(0.016);
    const far = view.drawn.rooms;
    expect(far).toBeGreaterThan(0);
    view.setNear(new Set(['hero-maravela']));
    view.update(0.016);
    expect(view.drawn.rooms).toBe(0);
    view.setNear(new Set());
    view.update(0.016);
    expect(view.drawn.rooms).toBe(far);
  });

  it('stops painting rooms behind panes whose walls have fallen', () => {
    // Regression: a collapsed building kept its far painted storefront rooms, a brown band hanging in the air.
    const view = new GlassView(map, 'medium');
    const panes = map.ids().filter((id) => map.buildingOf(id) === 'hero-maravela' && map.clear(id));
    const group = new THREE.Group();
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(panes.flatMap(quad)), 3));
    geometry.setIndex(panes.flatMap((_, i) => [0, 1, 2, 0, 2, 3].map((k) => k + i * 4)));
    const mesh = new THREE.Mesh(geometry);
    mesh.name = 'kit:shopglass';
    group.add(mesh);
    view.attach(group);
    let down = false;
    view.setStanding(() => !down);
    view.update(0.016);
    const far = view.drawn.rooms;
    expect(far).toBeGreaterThan(0);
    down = true;
    view.wallsChanged();
    view.update(0.016);
    expect(view.drawn.rooms).toBe(0);
    down = false;
    view.wallsChanged();
    view.update(0.016);
    expect(view.drawn.rooms).toBe(far);
  });

  it('holes a pane where rounds land, webs it, drops its marks when it goes, and puts it back when mended', () => {
    const view = new GlassView(map, 'medium');
    const group = new THREE.Group();
    const positions = new Float32Array([...quad(a!), ...quad(b!)]);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
    const mesh = new THREE.Mesh(geometry);
    mesh.name = 'kit:glass';
    group.add(mesh);
    view.attach(group);
    // Storefront rooms show behind the shop glass that's drawn; a broken mirrored window gets its own room while gone.
    const shopRooms = [a!, b!].filter((id) => map.hollow(id) && map.clear(id)).length;
    view.update(0.016);
    expect(view.drawn.rooms).toBe(shopRooms);
    const r = map.rect(a!)!;
    const m = paneMiddle(r);
    // A round stopping on the wall's collider a little proud of the glass.
    expect(view.shots([{ to: [m.x + r.nx * 0.2, m.y, m.z + r.nz * 0.2], target: 0 }])).toBe(1);
    expect(view.shots([{ to: [m.x, m.y, m.z], target: 3 }])).toBe(0);
    let heard = view.apply([glassEntry(a!, PANE_HOLED)]);
    expect(view.drawn.holes).toBe(1);
    expect(heard.cracks.length).toBe(1);
    expect(heard.breaks).toEqual([]);
    // Webbed without a second round seen (it came in while we weren't looking): a seeded hole and the web.
    view.apply([glassEntry(a!, PANE_WEBBED)]);
    expect(view.drawn).toMatchObject({ holes: 2, webs: 1 });
    const original = positions.slice(0, 12);
    heard = view.apply([glassEntry(a!, PANE_GONE)]);
    expect(heard.breaks.length).toBe(1);
    expect(view.isBroken(a!)).toBe(true);
    expect(view.drawn).toMatchObject({ holes: 0, webs: 0, rims: 1 });
    view.update(0.016);
    expect(view.drawn.rooms).toBe(shopRooms + (map.hollow(a!) && !map.clear(a!) ? 1 : 0));
    expect(view.liveShards).toBe(GLASS_FX.medium.shards);
    expect(positions[3]).toBe(positions[0]);
    // A round through the hole leaves no mark.
    expect(view.shots([{ to: [m.x + r.nx * 0.2, m.y, m.z + r.nz * 0.2], target: 0 }])).toBe(0);
    view.apply([glassEntry(a!, 0)]);
    view.update(0.016);
    expect(view.isBroken(a!)).toBe(false);
    expect(view.drawn).toMatchObject({ holes: 0, webs: 0, rims: 0, rooms: shopRooms });
    expect([...positions.slice(0, 12)]).toEqual([...original]);
    view.detach(group);
    view.update(0.016);
    expect(view.drawn.rooms).toBe(0);
    view.dispose();
  });

  it('gives a joiner the panes broken before they came with no shards or sound', () => {
    const view = new GlassView(map, 'low');
    const heard = view.apply([glassEntry(a!, PANE_GONE), glassEntry(b!, PANE_HOLED)], false);
    expect(heard).toEqual({ breaks: [], cracks: [] });
    expect(view.liveShards).toBe(0);
    expect(view.drawn).toMatchObject({ holes: 1, rims: 1 });
    view.dispose();
  });

  it('ties every pane of a destructible building to the wall chunks it sits in', () => {
    const destruction = new Destruction(CITY);
    const walls = paneWallChunks(map, destruction.chunks);
    const ids = new Set(destruction.buildings.map((x) => x.id));
    // The kit's panes (hand-placed ones, the mansions' doors among them, stand in doorways or in chunks of their own).
    const panes = map.ids().filter((id) => ids.has(map.buildingOf(id)!) && !map.exact(id));
    expect(panes.length).toBeGreaterThan(20);
    for (const id of panes) {
      const chunks = walls.get(id);
      expect(chunks?.length, `pane ${id} of ${map.buildingOf(id)}`).toBeGreaterThan(0);
      for (const c of chunks!) {
        expect(destruction.chunks[c]!.kind).toBe('wall');
        expect(destruction.chunks[c]!.building).toBe(map.buildingOf(id));
      }
    }
    // A mansion's glass walls are chunks themselves: their panes sit in them.
    expect(map.ids().filter((id) => map.buildingOf(id) === 'estate-casa-luma' && walls.has(id)).length).toBeGreaterThan(10);
    // Hand-placed glass too (mansion doors, the bank, the cafés): every pane goes with
    // some chunk of its own building, so none is left hanging when the storey round it falls.
    for (const id of map.ids().filter((x) => ids.has(map.buildingOf(x)!) && map.exact(x))) {
      const chunks = walls.get(id);
      expect(chunks?.length, `pane ${id} of ${map.buildingOf(id)}`).toBeGreaterThan(0);
      for (const c of chunks!) expect(destruction.chunks[c]!.building).toBe(map.buildingOf(id));
    }
    // The kit city's panes have no chunks: they never fall.
    expect(map.ids().filter((id) => !ids.has(map.buildingOf(id)!)).some((id) => walls.has(id))).toBe(false);
  });

  it('ties a mansion’s upstairs glass doors to the floor under them (regression: rims floated over Palazzo Mare)', () => {
    const destruction = new Destruction(CITY);
    const walls = paneWallChunks(map, destruction.chunks);
    // Palazzo Mare's upstairs glazed doors, in openings no chunk covers (found at their middles, as main.ts does).
    const house = HOUSES.find((h) => h.id === 'palazzo')!;
    const doors = glazedDoors(house)
      .filter((d) => (d.bottom ?? 0) > 3)
      .map((d) => map.paneAt(d.x, (d.bottom ?? 0) + d.height / 2, d.z)!);
    expect(doors.length).toBeGreaterThan(0);
    for (const id of doors) {
      const kinds = (walls.get(id) ?? []).map((c) => destruction.chunks[c]!.kind);
      expect(kinds, `door pane ${id}`).toContain('slab');
    }
  });

  it('draws no rim or cracks on a pane whose wall has fallen, and brings them back when the wall stands again', () => {
    // Regression: after an RPG blew a shop's wall out, the jagged rims of its broken windows hung in the air.
    const destruction = new Destruction(CITY);
    const walls = paneWallChunks(map, destruction.chunks);
    const gone = [...walls.keys()][0]!;
    const holed = [...walls.keys()].find((id) => id !== gone && map.buildingOf(id) === map.buildingOf(gone));
    const view = new GlassView(map, 'low');
    view.setStanding((id) => (walls.get(id) ?? []).every((c) => destruction.isAlive(c)));
    view.apply([glassEntry(gone!, PANE_GONE), glassEntry(holed!, PANE_HOLED)], false);
    view.update(0.016);
    expect(view.drawn).toMatchObject({ holes: 1, rims: 1 });
    destruction.destroy([...walls.get(gone!)!, ...walls.get(holed!)!]);
    view.wallsChanged();
    view.update(0.016);
    expect(view.drawn).toMatchObject({ holes: 0, webs: 0, rims: 0 });
    const b = destruction.buildingOf(walls.get(gone!)![0]!);
    destruction.restore(b.index);
    view.wallsChanged();
    view.update(0.016);
    expect(view.drawn).toMatchObject({ holes: 1, rims: 1 });
    view.dispose();
  });
});
