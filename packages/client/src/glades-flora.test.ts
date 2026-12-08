import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { gladeField, gladeZoneAt, GladeZone, GLADES_LANDS, GLADE_BOX, GLADE_STEP, GUMBO_LIMBO, isleField, isleFieldAt, WATER_LEVEL } from '@game/shared';
import { gladeTreeTone, GladesFlora, GLADE_REACH, shellReach, treeMaterial } from './glades-flora';
import { bedTile, canopyTile } from './glades-view';

describe('Sawgrass Island plants', () => {
  it('plants every kind round the island, the same each time', () => {
    const a = new GladesFlora(null, 'low');
    a.plantNow(1600, -1800);
    const counts = a.planted();
    // The prairie round Gumbo Limbo: sawgrass by the thousand, cypress domes and hammock trees within reach.
    expect(counts.sawgrass).toBeGreaterThan(20000);
    for (const k of ['cypress', 'oak', 'palm']) expect(counts[k], k).toBeGreaterThan(10);
    const b = new GladesFlora(null, 'low');
    b.plantNow(1600, -1800);
    expect(b.planted()).toEqual(counts);
    a.dispose();
    b.dispose();
  });

  it('plants nothing out at sea or in the city', () => {
    const f = new GladesFlora(null, 'low');
    f.plantNow(0, 0);
    expect(Object.values(f.planted()).every((n) => n === 0)).toBe(true);
    f.dispose();
  });

  it('hands the canopy shell over a little inside each kind\'s last ring', () => {
    for (const tier of ['low', 'medium', 'high'] as const) {
      const r = shellReach(tier);
      expect(r.grass).toBeLessThan(GLADE_REACH[tier].grass[1]);
      expect(r.mangrove).toBeLessThan(GLADE_REACH[tier].mangrove[2]);
      expect(r.cypress).toBeLessThan(GLADE_REACH[tier].cypress[1]);
    }
  });

  it('raises the shell over the sawgrass and leaves the open water bare', () => {
    // The tile holding the prairie by Gumbo Limbo, on the 2 m field.
    const i0 = Math.floor((1600 - 480) / 2 / 128) * 128;
    const j0 = Math.floor((-1800 + 3340) / 2 / 128) * 128;
    const g = canopyTile(i0, j0, 128, 4, shellReach('low'), [])!;
    expect(g).not.toBeNull();
    const pos = g.getAttribute('position');
    const reach = g.getAttribute('reach');
    let grass = 0;
    for (let v = 0; v < pos.count; v++) {
      if (gladeZoneAt(pos.getX(v), pos.getZ(v)) !== GladeZone.Sawgrass || pos.getY(v) < WATER_LEVEL) continue;
      grass++;
      // Lower at a stand's edge, where it thins toward open water, but always standing out of it.
      expect(pos.getY(v)).toBeGreaterThan(WATER_LEVEL + 0.4);
      expect(reach.getX(v)).toBeCloseTo(shellReach('low').grass, 3);
    }
    expect(grass).toBeGreaterThan(100);
    // No corner the shell reaches is drawn right at the camera: a bare corner touching the plants only across a
    // diagonal used to keep reach 0, and its quad showed as a grey slab over open water beside the viewer.
    for (let v = 0; v < reach.count; v++) expect(reach.getX(v)).toBeGreaterThan(0);
    // Within WebGPU's eight vertex buffers.
    expect(Object.keys(g.attributes).length).toBeLessThanOrEqual(8);
  });

  it('gives every corner of the shell a fade distance, so no slope shows close up', () => {
    // Regression: a cell with one growing corner kept a reach of 0 at the opposite (bare) corner, and the slope down to
    // it drew at any distance: dark fins standing out of the water along the mangrove belt.
    const f = gladeField();
    const reach = shellReach('medium');
    const least = Math.min(reach.grass, reach.mangrove, reach.cypress, reach.hammock);
    let tiles = 0;
    for (let j0 = 0; j0 < f.nz - 1; j0 += 128) {
      for (let i0 = 0; i0 < f.nx - 1; i0 += 128) {
        const g = canopyTile(i0, j0, 128, 2, reach, []);
        if (!g) continue;
        tiles++;
        const r = g.getAttribute('reach');
        for (let v = 0; v < r.count; v++) expect(r.getX(v)).toBeGreaterThanOrEqual(least);
        g.dispose();
      }
    }
    expect(tiles).toBeGreaterThan(10);
  });

  it('shades the bed the same on both sides of a tile seam', () => {
    // Regression: the skirt shared the edge vertices, its sideways faces bent their normals, and every seam drew as a
    // dark dashed line across the water (x 1504 north of the keys).
    const i0 = (1504 - 480) / 2;
    const j0 = Math.floor((-1100 + 3340) / 2 / 128) * 128;
    const west = bedTile(i0 - 128, j0, 128, 1)!;
    const east = bedTile(i0, j0, 128, 1)!;
    const edge = (g: typeof west) => {
      const pos = g.getAttribute('position');
      const nrm = g.getAttribute('normal');
      const out = new Map<string, [number, number, number]>();
      for (let v = 0; v < pos.count; v++) {
        if (Math.abs(pos.getX(v) - 1504) > 0.01) continue;
        const key = `${pos.getZ(v)}`;
        if (out.has(key)) continue;
        out.set(key, [nrm.getX(v), nrm.getY(v), nrm.getZ(v)]);
      }
      return out;
    };
    const a = edge(west);
    const b = edge(east);
    expect(a.size).toBe(129);
    for (const [z, n] of a) {
      const m = b.get(z)!;
      expect(n[1]).toBeGreaterThan(0.5);
      for (let k = 0; k < 3; k++) expect(m[k]).toBeCloseTo(n[k]!, 4);
    }
  });

  it('domes each hammock: its crowns rise from a low rim to the tallest in its middle, no flat-topped cliff', () => {
    // Regression: the hammock shell stood 8.5 m over the ground right to the shore, so from the air every tree island
    // was a mesa with sheer sides.
    const land = GLADES_LANDS[0]!;
    const field = isleField(land);
    const cx = (land.west + land.east) / 2;
    const cz = (land.north + land.south) / 2;
    const i0 = Math.floor((cx - GLADE_BOX.west) / GLADE_STEP / 128) * 128;
    const j0 = Math.floor((cz - GLADE_BOX.north) / GLADE_STEP / 128) * 128;
    const g = canopyTile(i0, j0, 128, 2, shellReach('medium'), [land])!;
    const pos = g.getAttribute('position');
    let rim = -Infinity;
    let rimGround = 0;
    let top = -Infinity;
    for (let v = 0; v < pos.count; v++) {
      const ground = isleFieldAt(field, pos.getX(v), pos.getZ(v));
      if (ground == null || ground <= WATER_LEVEL + 0.25) continue;
      const over = pos.getY(v) - ground;
      top = Math.max(top, over);
      // Points a step or two inside the shore.
      const shore = [6, -6].some((d) => (isleFieldAt(field, pos.getX(v) + d, pos.getZ(v)) ?? -9) <= WATER_LEVEL + 0.25 || (isleFieldAt(field, pos.getX(v), pos.getZ(v) + d) ?? -9) <= WATER_LEVEL + 0.25);
      if (shore && over > rim) { rim = over; rimGround = ground; }
    }
    expect(rimGround).toBeGreaterThan(WATER_LEVEL);
    expect(top).toBeGreaterThan(8);
    expect(rim).toBeLessThan(top - 3);
  });

  it('keeps the prairie under the drawn sawgrass and marks which corners are grass and where tree cards start', () => {
    // Regression: the shell vanished inside the grass's reach, so from the tower a bare ring of sky-blue water showed
    // round the camera. Grass corners now carry `grassy` (they stay, lowered to the mat); trees carry `cards`.
    const land = GLADES_LANDS[0]!;
    const cx = (land.west + land.east) / 2;
    const cz = (land.north + land.south) / 2;
    const i0 = Math.floor((cx - GLADE_BOX.west) / GLADE_STEP / 128) * 128;
    const j0 = Math.floor((cz - GLADE_BOX.north) / GLADE_STEP / 128) * 128;
    const reach = shellReach('medium');
    const g = canopyTile(i0, j0, 128, 2, reach, [land])!;
    const pos = g.getAttribute('position');
    const grassy = g.getAttribute('grassy');
    const cards = g.getAttribute('cards');
    expect(grassy).toBeDefined();
    let grass = 0;
    let trees = 0;
    for (let v = 0; v < pos.count; v++) {
      const x = pos.getX(v);
      const z = pos.getZ(v);
      const ground = isleFieldAt(isleField(land), x, z) ?? -9;
      // A hammock's crowns (a bare corner at its shore, nudged off the grid, takes a neighbour's kind instead).
      const inBox = x >= land.west && x <= land.east && z >= land.north && z <= land.south;
      if (inBox && ground > WATER_LEVEL + 0.25 && pos.getY(v) > ground + 1.5) {
        trees++;
        expect(grassy.getX(v)).toBe(0);
        expect(cards.getX(v)).toBe(reach.hammockCards);
      }
    }
    expect(trees).toBeGreaterThan(20);
    // The prairie by Gumbo Limbo: every corner of a stand standing out of the water is grass.
    const pg = canopyTile(Math.floor((1600 - 480) / 2 / 128) * 128, Math.floor((-1800 + 3340) / 2 / 128) * 128, 128, 4, shellReach('low'), [])!;
    const pp = pg.getAttribute('position');
    const pgrassy = pg.getAttribute('grassy');
    for (let v = 0; v < pp.count; v++) {
      if (gladeZoneAt(pp.getX(v), pp.getZ(v)) !== GladeZone.Sawgrass || pp.getY(v) < WATER_LEVEL) continue;
      grass++;
      expect(pgrassy.getX(v)).toBe(1);
    }
    expect(grass).toBeGreaterThan(100);
    expect(Object.keys(g.attributes).length).toBeLessThanOrEqual(8);
  });

  it('tones the trees: moss keeps its dark colour factor, leaves and bark lose the sky sheen', () => {
    // Regression: the cypress's Spanish moss carries a 0.39 colour factor the cut-out material dropped, so it drew
    // near-white, and the PBR leaves turned cyan under the blue sky light.
    const map = new THREE.DataTexture(new Uint8Array([200, 200, 200, 255]), 1, 1);
    const moss = new THREE.MeshStandardMaterial({ map, alphaTest: 0.5, color: new THREE.Color(0.39, 0.39, 0.39), name: 'CypresChauve_mousse_D' });
    const toned = treeMaterial(moss, false, gladeTreeTone);
    expect(toned).toBeInstanceOf(THREE.MeshLambertNodeMaterial);
    expect(gladeTreeTone(moss.name)!.cut).toBeGreaterThan(0.5);
    const bark = new THREE.MeshStandardMaterial({ map, name: 'cypreschauve_bark_D' });
    expect(treeMaterial(bark, false, gladeTreeTone)).toBeInstanceOf(THREE.MeshLambertNodeMaterial);
    // Regression: the live oak's trunk material isn't called bark, so it stayed PBR and every hammock trunk frosted blue-white.
    const oak = new THREE.MeshStandardMaterial({ map, name: 'GraffitiTree3LOW' });
    expect(treeMaterial(oak, false, gladeTreeTone)).toBeInstanceOf(THREE.MeshLambertNodeMaterial);
    // Elsewhere (Palm Cay, Isla Larga) without a tone the bark comes back as it was.
    expect(treeMaterial(bark, false)).toBe(bark);
    for (const name of ['cypreschauve_needles_D', 'LiveOakLeaves', 'hammock-oak-far']) expect(gladeTreeTone(name)!.tint[2]).toBeLessThan(0.7);
    // Regression (#912): the hammocks' palms kept their PBR trunks and fronds, and drew pale blue-white among the oaks.
    for (const name of ['Tree_0Mat', 'Tree_2Mat', 'Tree_3Mat']) expect(treeMaterial(new THREE.MeshStandardMaterial({ map, name }), false, gladeTreeTone), name).toBeInstanceOf(THREE.MeshLambertNodeMaterial);
    expect(treeMaterial(new THREE.MeshStandardMaterial({ map, name: 'Tree_1Mat', alphaTest: 0.2 }), false, gladeTreeTone)).toBeInstanceOf(THREE.MeshLambertNodeMaterial);
    expect(treeMaterial(new THREE.MeshStandardMaterial({ map, name: 'fern_02', alphaTest: 0.5 }), false, gladeTreeTone)).toBeInstanceOf(THREE.MeshLambertNodeMaterial);
    map.dispose();
  });

  it('carpets the hammocks\' floor with ferns and understory shrubs, and nowhere else', () => {
    // Regression (#912): under Gumbo Limbo's oaks the floor was bare ground, no ferns, litter or undergrowth.
    const f = new GladesFlora(null, 'low');
    f.plantNow(GUMBO_LIMBO.x, GUMBO_LIMBO.z);
    const counts = f.planted();
    expect(counts['fern-b']! + counts['fern-c']!).toBeGreaterThan(300);
    expect(counts['understory-a']! + counts['understory-c']!).toBeGreaterThan(40);
    // Seeded: the same each visit.
    const g = new GladesFlora(null, 'low');
    g.plantNow(GUMBO_LIMBO.x, GUMBO_LIMBO.z);
    expect(g.planted()).toEqual(counts);
    // None round the ranger station: its mound is mown, and the prairie and water round it bare of them.
    const station = new GladesFlora(null, 'low');
    station.plantNow(1810, -1070);
    const there = station.planted();
    expect(there.oak).toBeGreaterThan(0);
    for (const k of ['fern-b', 'fern-c', 'understory-a', 'understory-c']) expect(there[k], k).toBe(0);
    station.dispose();
    f.dispose();
    g.dispose();
  });
});
