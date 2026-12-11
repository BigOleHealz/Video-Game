import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { blockoutTiles, CITY_WITH_BASE, decodeBlockout, MASSING_FOOT, miamiBaseY, miamiGroundY, MIAMI_LANDS, MIAMI_TILE, tileOf } from '@game/shared';
import { miamiTestHill } from '@game/shared/miami-ground';
import { MIAMI_BLOCKOUT_DATA } from '@game/shared/miami-blockout';
import { MiamiBlockoutView } from './miami-blockout-view';
import { MiamiFar } from './miami-far';
import { miamiGround } from './miami-ground';

const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
const material = () => new THREE.MeshBasicNodeMaterial();
const materials = () => ({ asphalt: material(), paving: material(), grass: material(), sand: material(), massing: material() });
const field = miamiTestHill();
const [key] = [...field.tiles.keys()] as [number];
const { tx, tz } = tileOf(key);
const [X0, Z0] = [tx * MIAMI_TILE, tz * MIAMI_TILE];
/** Strictly inside the hill's tile (its edges are shared with the neighbours, at the datum either way). */
const inTile = (x: number, z: number) => x > X0 + 0.01 && x < X0 + MIAMI_TILE - 0.01 && z > Z0 + 0.01 && z < Z0 + MIAMI_TILE - 0.01;

/** Each vertex of the meshes `name` names in the group: (x, y, z). */
function vertices(group: THREE.Object3D, name: string): [number, number, number][] {
  const out: [number, number, number][] = [];
  group.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || o.name !== name) return;
    const p = o.geometry.getAttribute('position');
    for (let i = 0; i < p.count; i++) out.push([p.getX(i), p.getY(i), p.getZ(i)]);
  });
  return out;
}

describe("Miami drawn on its one ground (F3 #1571, world/miami/ground.ts)", () => {
  it('lays the paving, streets, parks and massing on a test field, and draws as before with none', () => {
    // The ground: every paving vertex in the tile on the hill, a centimetre up.
    const parts = miamiGround(MIAMI_LANDS, CITY_WITH_BASE.lands, field);
    let paved = 0;
    let top = 0;
    for (const g of parts.paving) {
      const p = g.getAttribute('position');
      for (let i = 0; i < p.count; i++) {
        if (!inTile(p.getX(i), p.getZ(i))) continue;
        expect(p.getY(i) - 0.01).toBeCloseTo(miamiGroundY(p.getX(i), p.getZ(i), field), 3);
        top = Math.max(top, p.getY(i));
        paved++;
      }
    }
    expect(paved).toBeGreaterThan(500);
    expect(top).toBeGreaterThan(1.5);
    // Without a field: flat at a centimetre, as before.
    for (const g of miamiGround(MIAMI_LANDS, CITY_WITH_BASE.lands).paving) {
      const p = g.getAttribute('position');
      for (let i = 0; i < p.count; i += 7) expect(p.getY(i)).toBeCloseTo(0.01, 6);
    }

    // Streets and massing: the view on the field.
    const view = new MiamiBlockoutView(d, materials(), field);
    view.buildAll();
    let streets = 0;
    for (const [x, y, z] of vertices(view.group, 'miami-streets')) {
      if (!inTile(x, z)) continue;
      expect(y - 0.05).toBeCloseTo(miamiGroundY(x, z, field), 3);
      streets++;
    }
    expect(streets).toBeGreaterThan(100);
    // Every building of the tile: its walls' foot MASSING_FOOT under its base, the base under its ground.
    const buildings = blockoutTiles(d).get(key)!;
    let lowest = Infinity;
    for (const b of buildings) lowest = Math.min(lowest, miamiBaseY(d, b, field));
    const massing = vertices(view.group, 'miami-massing').filter(([x, , z]) => buildings.some((b) => near(b, x, z)));
    expect(massing.reduce((m, v) => Math.min(m, v[1]), Infinity)).toBeCloseTo(lowest + MASSING_FOOT, 3);
    view.dispose();

    // With no field, the massing's foot is MASSING_FOOT (the ground at y 0).
    const flat = new MiamiBlockoutView(d, materials());
    flat.buildAll();
    const flatMassing = vertices(flat.group, 'miami-massing');
    expect(flatMassing.reduce((m, v) => Math.min(m, v[1]), Infinity)).toBe(MASSING_FOOT);
    flat.dispose();

    // The far proxy too.
    const far = new MiamiFar(d, MIAMI_LANDS, field);
    far.buildAll();
    far.dispose();
  });
});

/** Whether (x, z) is one of building b's corners. */
function near(b: number, x: number, z: number): boolean {
  for (let p = d.buildingPrism[b]!; p < d.buildingPrism[b + 1]!; p++) {
    const k = d.prismRing[p]!;
    for (let v = d.ringStart[k]!; v < d.ringStart[k + 1]!; v++) if (Math.abs(d.xz[v * 2]! - x) < 1e-3 && Math.abs(d.xz[v * 2 + 1]! - z) < 1e-3) return true;
  }
  return false;
}
