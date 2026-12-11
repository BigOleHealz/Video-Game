import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { CAY_ISLES, CAYS, CITY, isleField, isleFieldAt, NORTH_POINT, NORTH_POINT_ISLE, STRIP_BEACH, STRIP_BLOCKS, WATER_LEVEL } from '@game/shared';
import { bankGeometry, CaysView, coverAt, groundBuild, trailRibbon } from './cays-view';

const run = <T>(g: Generator<void, T>): T => {
  let r = g.next();
  while (!r.done) r = g.next();
  return r.value;
};

describe('the keys drawn', () => {
  it("builds a key's proxy only as the camera nears its range, the coarse proxy standing in from the spawn", () => {
    const mat = () => new THREE.MeshStandardNodeMaterial();
    const view = new CaysView(CITY.lands, { sand: mat(), grass: mat() }, 'low');
    const mesh = (name: string) => view.farGroup.getObjectByName(name) as THREE.Mesh;
    // From the spawn every key is a kilometre or more off: nothing but coarse proxies is built or shown.
    view.update(6.5, 36);
    for (const c of CAYS) {
      expect(mesh(`cay-${c.id}-far`).geometry.getAttribute('position')).toBeUndefined();
      expect(mesh(`cay-${c.id}-far`).visible).toBe(false);
      expect(view.coarseShown(c.id)).toBe(true);
      // All in one draw, not a draw each.
      expect(mesh(`cay-${c.id}-far-coarse`).visible).toBe(false);
    }
    expect(mesh('cays-far-coarse').visible).toBe(true);
    // 500 m off Palm Cay (inside Low's proxy range): its proxy builds over a few frames, then takes over from the coarse.
    const palm = CAY_ISLES[0]!;
    const [x, z] = [palm.west - 500, (palm.north + palm.south) / 2];
    for (let i = 0; i < 40 && !mesh('cay-palm-cay-far').visible; i++) view.update(x, z);
    expect(mesh('cay-palm-cay-far').geometry.getAttribute('position').count).toBeGreaterThan(100);
    expect(mesh('cay-palm-cay-far').visible).toBe(true);
    expect(view.coarseShown('palm-cay')).toBe(false);
    // The other keys' coarse proxies still draw, together in one draw.
    expect(CAYS.filter((c) => c.id !== 'palm-cay').every((c) => view.coarseShown(c.id))).toBe(true);
    view.dispose();
  });

  it("draws each key's ground on the collider's own heights, above the water as ground and under it as seabed", () => {
    for (let k = 0; k < CAYS.length; k++) {
      const field = isleField(CAY_ISLES[k]!);
      const { land, seabed } = run(groundBuild(CAYS[k]!, field, 1));
      const pos = land.getAttribute('position');
      expect(pos.count).toBeGreaterThan(1000);
      // At most 8 vertex buffers on WebGPU: position, normal, cover.
      expect(Object.keys(land.attributes).length).toBeLessThanOrEqual(3);
      // Float32 positions: x and z out past 1,000 m are only good to about 1e-4 m, so the height read back there can be
      // a slope's worth of that off.
      for (let i = 0; i < pos.count; i += 97) expect(Math.abs(pos.getY(i) - isleFieldAt(field, pos.getX(i), pos.getZ(i))!)).toBeLessThan(2e-4);
      // Faces up.
      const n = land.getAttribute('normal');
      let up = 0;
      for (let i = 0; i < n.count; i++) if (n.getY(i) > 0) up++;
      expect(up / n.count).toBeGreaterThan(0.99);
      const sp = seabed.getAttribute('position');
      for (let i = 0; i < sp.count; i += 31) expect(sp.getY(i)).toBeLessThan(WATER_LEVEL + 0.5);
      const cover = land.getAttribute('cover');
      for (let i = 0; i < cover.count; i += 53) expect(cover.getX(i) + cover.getY(i) + cover.getZ(i) + cover.getW(i)).toBeCloseTo(1, 4);
      land.dispose();
      seabed.dispose();
    }
  });

  it('covers a beach in sand, a rocky shore in limestone, a mangrove shore in mud, and the inland in scrub', () => {
    const [palm, mangrove] = CAYS;
    // The cove's beach at Palm Cay's landing, a few metres back from the coast.
    expect(coverAt(palm!, 1112, -300, 0.2, 4, 0.05).sand).toBeGreaterThan(0.8);
    // Palm Cay's north shore is ironshore.
    expect(coverAt(palm!, 1100, -455, 0.4, 1.5, 0.1).rock).toBeGreaterThan(0.6);
    // Mangrove Key's east shore is mangrove.
    expect(coverAt(mangrove!, 1834, -440, 0.2, 2, 0.05).mud).toBeGreaterThan(0.6);
    // Inland, on gentle ground: scrub.
    expect(coverAt(palm!, 1220, -300, 1.4, 60, 0.05).scrub).toBeGreaterThan(0.6);
  });

  it('lays each trail as a ribbon on the ground, and the bank round the keys without covering them', () => {
    const field = isleField(CAY_ISLES[0]!);
    const ribbon = trailRibbon(CAYS[0]!.trails[0]!, field);
    const p = ribbon.getAttribute('position');
    for (let i = 0; i < p.count; i += 7) expect(p.getY(i) - isleFieldAt(field, p.getX(i), p.getZ(i))!).toBeCloseTo(0.03, 2);
    expect(ribbon.getAttribute('normal').getY(0)).toBeGreaterThan(0);
    const bank = bankGeometry(CITY.lands, CAY_ISLES.map(isleField), 10);
    for (const part of [bank.open, ...bank.under]) {
      const b = part.getAttribute('position');
      for (let i = 0; i < b.count; i++) expect(b.getY(i)).toBeLessThan(WATER_LEVEL - 1);
    }
    // A stand-in under each key's skirt for while only its proxy draws.
    expect(bank.under).toHaveLength(3);
    for (const u of bank.under) expect(u.index!.count).toBeGreaterThan(0);
    const tris = [bank.open, ...bank.under].reduce((n, g) => n + g.index!.count / 3, 0);
    expect(tris).toBeLessThan(30000);
  });

  it('shows a key in full only near it, a proxy far off, and frees everything it made', () => {
    const mat = () => new THREE.MeshStandardNodeMaterial();
    const view = new CaysView(CITY.lands, { sand: mat(), grass: mat() }, 'low');
    view.update(0, 0);
    expect(view.nearKeys()).toEqual([]);
    // From the mainland, 1 to 2 km off, only the coarse proxies draw, and they cost a few hundred triangles each.
    const drawn = () => {
      let tris = 0;
      view.group.traverseVisible((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) tris += (m.geometry.index?.count ?? m.geometry.getAttribute('position').count) / 3;
      });
      return tris;
    };
    expect(drawn()).toBeGreaterThan(300);
    expect(drawn()).toBeLessThan(2500);
    view.buildAll();
    view.update(1200, -300);
    expect(view.nearKeys()).toContain('palm-cay');
    expect(view.nearKeys()).not.toContain('turtle-rocks');
    view.dispose();
    expect(view.group.parent).toBeNull();
  });
});

describe("the Strip's made ground on North Point's isle", () => {
  it('leaves a hole in the near ground under each block, and fills it flat under street level, lawn-coloured, in the proxy', () => {
    const land = NORTH_POINT_ISLE;
    const f = isleField(land);
    const b = STRIP_BLOCKS[3]!;
    const inside = (x: number, z: number) => x > b.west + 6 && x < b.east - 6 && z > b.north + 6 && z < b.south - 6;
    const t0 = performance.now();
    const near = run(groundBuild(NORTH_POINT, f, 2)).land;
    // (A slip once ran the proxy's fill loop once per ground point here: tens of seconds for this one isle.)
    expect(performance.now() - t0).toBeLessThan(8000);
    const pos = near.getAttribute('position');
    const index = near.index!;
    let holed = 0;
    for (let t = 0; t < index.count; t += 3) {
      const [x, z] = [0, 1, 2].reduce(([sx, sz], k) => [sx + pos.getX(index.getX(t + k)) / 3, sz + pos.getZ(index.getX(t + k)) / 3], [0, 0]);
      if (inside(x!, z!)) holed++;
    }
    expect(holed).toBe(0);
    const proxy = run(groundBuild(NORTH_POINT, f, 2, Infinity, true)).land;
    const pp = proxy.getAttribute('position');
    const cover = proxy.getAttribute('cover');
    let filled = 0;
    for (let v = 0; v < pp.count; v++) {
      if (!inside(pp.getX(v), pp.getZ(v))) continue;
      filled++;
      expect(pp.getY(v)).toBeCloseTo(-0.15, 5);
      expect(cover.getY(v)).toBeGreaterThan(cover.getX(v));
    }
    expect(filled).toBeGreaterThan(100);
    near.dispose();
    proxy.dispose();
  });
});

describe('a long isle drawn in bands (North Point with the Strip)', () => {
  it('draws only the bands of ground near the camera, and the coarse proxy just where they are not', () => {
    const mat = () => new THREE.MeshStandardNodeMaterial();
    const view = new CaysView(CITY.lands, { sand: mat(), grass: mat() }, 'low');
    view.buildAll();
    // On the Strip's avenue, half way down the isle.
    view.update(4775, -1500);
    const near: THREE.Mesh[] = [];
    const coarse: THREE.Mesh[] = [];
    view.group.traverse((o) => {
      if (o.name === 'cay-north-point-ground') near.push(o as THREE.Mesh);
      if (o.name === 'cay-north-point-far-coarse-band') coarse.push(o as THREE.Mesh);
    });
    expect(near.length).toBeGreaterThan(8);
    const zOf = (m: THREE.Mesh) => {
      m.geometry.computeBoundingBox();
      const b = m.geometry.boundingBox!;
      return { north: b.min.z, south: b.max.z };
    };
    const shown = near.filter((m) => m.visible);
    expect(shown.length).toBeGreaterThan(0);
    expect(shown.length).toBeLessThan(near.length / 2);
    // Every shown band lies near the camera; North Point's own north end (2.5 km off) is the coarse proxy's.
    for (const m of shown) expect(Math.max(0, zOf(m).north - -1500, -1500 - zOf(m).south)).toBeLessThan(500);
    // (Triangles straddling a band line go with their centre, so a band reaches a grid cell past it.)
    for (const c of coarse.filter((m) => m.visible)) for (const m of shown) expect(zOf(c).north >= zOf(m).south - 20 || zOf(c).south <= zOf(m).north + 20).toBe(true);
    expect(coarse.some((m) => m.visible && zOf(m).north < -2800)).toBe(true);
    view.dispose();
  });
});

describe("the isle's ground meeting the Strip's made ground", () => {
  it("leaves no slit between a block's edge and the isle's ground on Low's 4 m grid", () => {
    const f = isleField(NORTH_POINT_ISLE);
    const land = run(groundBuild(NORTH_POINT, f, 2)).land;
    const pos = land.getAttribute('position');
    const index = land.index!;
    // Every point just outside the beach's east edge (where the dunes meet it) lies under a drawn triangle.
    const covered = (x: number, z: number) => {
      for (let t = 0; t < index.count; t += 3) {
        const [a, b, c] = [index.getX(t), index.getX(t + 1), index.getX(t + 2)].map((v) => [pos.getX(v), pos.getZ(v)] as const);
        const side = (p: readonly [number, number], q: readonly [number, number]) => (q[0] - p[0]) * (z - p[1]) - (q[1] - p[1]) * (x - p[0]);
        const [s1, s2, s3] = [side(a!, b!), side(b!, c!), side(c!, a!)];
        if ((s1 >= 0 && s2 >= 0 && s3 >= 0) || (s1 <= 0 && s2 <= 0 && s3 <= 0)) return true;
      }
      return false;
    };
    for (let z = -1500; z > -1560; z -= 7) expect(covered(STRIP_BEACH.east + 0.5, z), `${z}`).toBe(true);
    land.dispose();
  });
});
