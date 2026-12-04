import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { insideSubCabin, SUB_HULL, SUB_SEATS, SUB_SIZE } from '@game/shared';
import { buildSubGeometry, buildSubModel, SUB_LAMPS, subBounds, subMaterials, triangles, type SubDetail } from './sub-model';

const box = (g: THREE.BufferGeometry): THREE.Box3 => {
  g.computeBoundingBox();
  return g.boundingBox!;
};

describe('the research sub, modelled in code', () => {
  it('stays inside the size the simulation collides (shared SUB_SIZE), and nearly fills it', () => {
    const g = buildSubGeometry(0);
    const all = box(g.body).union(box(g.glass)).union(box(g.lamps));
    expect(subBounds().containsBox(all)).toBe(true);
    expect(all.max.x).toBeGreaterThan(SUB_SIZE.halfWidth - 0.25);
    expect(-all.min.z).toBeGreaterThan(SUB_SIZE.ahead - 0.3);
    expect(all.max.z).toBeGreaterThan(SUB_SIZE.astern - 0.5);
    expect(-all.min.y).toBeGreaterThan(SUB_SIZE.below - 0.1);
  });

  it('keeps each level of detail inside its triangle budget (20k, 6k, 1.5k), each lighter than the last', () => {
    const count = ([0, 1, 2] as SubDetail[]).map((d) => {
      const g = buildSubGeometry(d);
      return triangles(g.body) + triangles(g.glass) + triangles(g.lamps);
    });
    expect(count[0]).toBeLessThanOrEqual(20000);
    expect(count[1]).toBeLessThanOrEqual(6000);
    expect(count[2]).toBeLessThanOrEqual(1500);
    expect(count[0]).toBeGreaterThan(count[1]!);
    expect(count[1]).toBeGreaterThan(count[2]!);
  });

  it('is three draws: the painted body, the acrylic and the lamp lenses', () => {
    const materials = subMaterials();
    const model = buildSubModel(0, materials);
    const meshes = model.children.filter((c): c is THREE.Mesh => c instanceof THREE.Mesh);
    expect(meshes).toHaveLength(3);
    expect(new Set(meshes.map((m) => m.material)).size).toBe(3);
    for (const m of meshes) expect(m.geometry.index).toBeNull();
    expect(meshes[0]!.geometry.getAttribute('color')).toBeDefined();
  });

  it('has clean numbers and unit normals in every part', () => {
    for (const d of [0, 1, 2] as SubDetail[]) {
      const g = buildSubGeometry(d);
      for (const part of [g.body, g.glass, g.lamps]) {
        const p = part.getAttribute('position');
        const n = part.getAttribute('normal');
        expect(p.count % 3).toBe(0);
        expect(n.count).toBe(p.count);
        for (let i = 0; i < p.count; i += 7) {
          expect(Number.isFinite(p.getX(i) + p.getY(i) + p.getZ(i))).toBe(true);
          expect(Math.hypot(n.getX(i), n.getY(i), n.getZ(i))).toBeGreaterThan(0.9);
        }
      }
    }
  });

  it('has a dome of glass ahead of the flange that the pilot sits behind, and a glass viewport beside every passenger row', () => {
    const glass = buildSubGeometry(0).glass;
    const b = box(glass);
    expect(b.min.z).toBeCloseTo(SUB_HULL.bow - SUB_HULL.radius, 1);
    const p = glass.getAttribute('position');
    for (const s of SUB_SEATS.slice(1, 5)) {
      let seen = false;
      for (let i = 0; i < p.count && !seen; i++) seen = Math.sign(p.getX(i)) === Math.sign(s.x) && Math.abs(p.getX(i)) > 1 && Math.abs(p.getZ(i) - s.z) < 0.4;
      expect(seen).toBe(true);
    }
  });

  it('points every floodlight ahead from outside the cabin', () => {
    expect(SUB_LAMPS.length).toBe(6);
    for (const l of SUB_LAMPS) {
      expect(insideSubCabin(l.x, l.y, l.z)).toBe(false);
      expect(l.z).toBeLessThan(SUB_HULL.bow);
    }
  });
});
