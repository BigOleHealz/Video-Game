import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { CITY_WITH_BASE, decodeBlockout, Destruction, frameToWorld, POLY_INDEX } from '@game/shared';
import { MIAMI_BLOCKOUT_DATA } from '@game/shared/miami-blockout';
import { polySource } from '@game/shared/miami-poly';
import { CollapseView, moundGeometry, SMOULDER_SECONDS, smoulderStrength, smoulderVents } from './collapse-view';

describe('collapsed heaps smoulder', () => {
  it('smoke at full, thinning, then out after a couple of minutes', () => {
    expect(smoulderStrength(0)).toBe(1);
    expect(smoulderStrength(60)).toBe(1);
    expect(smoulderStrength(SMOULDER_SECONDS - 30)).toBeCloseTo(0.5);
    expect(smoulderStrength(SMOULDER_SECONDS)).toBe(0);
  });

  it('a live collapse smokes from vents on its heap until it is out or rebuilt; a joiner catching up sees none', () => {
    const destruction = new Destruction(CITY_WITH_BASE);
    const b = destruction.buildings.find((x) => x.id === 'deco-w1')!;
    const calls: { key: number; y: number; strength: number }[] = [];
    const view = new CollapseView(destruction, new THREE.MeshBasicMaterial(), {
      dust: () => {},
      smoulder: (key, _x, y, _z, strength) => calls.push({ key, y, strength }),
    });
    const ids = Array.from({ length: b.count }, (_, i) => b.first + i);
    destruction.apply(ids);
    view.fell(ids, false);
    expect(view.smouldering).toBe(0);
    view.fell(ids, true);
    expect(view.smouldering).toBe(1);
    view.update(1 / 60);
    const m = destruction.mound(b)!;
    expect(calls.length).toBe(smoulderVents(m, b.index).length);
    expect(calls.every((c) => c.y === m.y + m.h && c.strength === 1)).toBe(true);
    // Out after SMOULDER_SECONDS: each vent told to stop.
    calls.length = 0;
    for (let t = 0; t < SMOULDER_SECONDS + 1; t += 1) view.update(1);
    expect(view.smouldering).toBe(0);
    expect(calls.at(-1)!.strength).toBe(0);
    // A rebuild stops it at once.
    view.fell(ids, true);
    destruction.restore(b.index);
    view.restore(b.index);
    expect(view.smouldering).toBe(0);
    view.dispose();
  });
});

describe('the drawn heap', () => {
  it("follows the collision hull, lumpy on its sides as well as its top, its foot on the ground; walls in the building's paint", () => {
    const m = { x: 10, y: 0, z: -5, hx: 6, hz: 4, h: 2, spread: 3 };
    const g = moundGeometry(m, 3, 0x2040ff);
    const pos = g.getAttribute('position');
    const col = g.getAttribute('color');
    const bx = m.hx + m.spread;
    const bz = m.hz + m.spread;
    const hull = (x: number, z: number) => m.h * Math.max(0, Math.min(1, (bx - Math.abs(x - m.x)) / m.spread, (bz - Math.abs(z - m.z)) / m.spread));
    let sideOff = 0;
    let blue = 0;
    // The heap's own grid comes first (the strewn pieces after it): 6 vertices a cell.
    const cells = 6 * Math.max(4, Math.min(28, Math.round(bx * 1.3))) * Math.max(4, Math.min(28, Math.round(bz * 1.3)));
    for (let i = 0; i < cells; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const y = pos.getY(i);
      expect(Math.abs(x - m.x)).toBeLessThan(bx + 0.31);
      expect(Math.abs(z - m.z)).toBeLessThan(bz + 0.31);
      expect(Math.abs(y - hull(x, z))).toBeLessThan(0.9);
      const onSide = Math.abs(x - m.x) > m.hx + 0.5 || Math.abs(z - m.z) > m.hz + 0.5;
      if (onSide && y > 0.05) sideOff = Math.max(sideOff, Math.abs(y - hull(x, z)));
      if (col.getZ(i) > col.getX(i) * 1.5) blue++;
    }
    // Not four smooth ramps: the sides wander off the plane.
    expect(sideOff).toBeGreaterThan(0.1);
    // Some faces show the building's (here blue) paint, most the concrete.
    expect(blue).toBeGreaterThan(cells * 0.1);
    expect(blue).toBeLessThan(cells * 0.6);
    g.dispose();
  });
});

describe("a Miami polygon building's heap (F6 #1574)", () => {
  const miami = decodeBlockout(MIAMI_BLOCKOUT_DATA);
  const source = polySource(miami, null);
  const TURNED = 'bk-w640369108'; // a rectangle 22.8 x 14.3 m, two storeys, standing 37 degrees to the axes
  const index = POLY_INDEX + miami.ids.indexOf(TURNED);

  it('lies turned with the building, in its massing\'s tone, with its dust over where it stood, and goes at the rebuild', () => {
    const destruction = new Destruction(CITY_WITH_BASE);
    destruction.setPolySource(source);
    const dust: number[][] = [];
    const vents: number[][] = [];
    const view = new CollapseView(destruction, new THREE.MeshBasicMaterial(), { dust: (...box) => dust.push(box), smoulder: (_key, x, y, z, strength) => strength > 0 && vents.push([x, y, z]) });
    const tints: string[] = [];
    view.polyTint = (b) => {
      tints.push(b.id);
      return 0x8090a0;
    };
    const b = destruction.ensureBuilding(index)!;
    const ids = Array.from({ length: b.count }, (_, i) => b.first + i);
    destruction.apply(ids);
    view.fell(ids, true);
    const m = destruction.mound(b)!;
    expect(m.yaw).toBeCloseTo(b.poly!.frame.yaw, 9);
    expect(Math.abs(Math.sin(2 * m.yaw!))).toBeGreaterThan(0.5);
    const mesh = view.group.children.find((c) => c.name === `mound:${TURNED}`) as THREE.Mesh;
    // Made about its own middle, put where the mound is and turned by its yaw: its foot's corners are the turned hull's.
    expect(mesh.position.toArray()).toEqual([m.x, m.y, m.z]);
    expect(mesh.rotation.y).toBe(m.yaw);
    mesh.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromBufferAttribute(mesh.geometry.getAttribute('position') as THREE.BufferAttribute);
    expect(box.max.x).toBeCloseTo(m.hx + m.spread, 0);
    expect(box.max.z).toBeCloseTo(m.hz + m.spread, 0);
    expect(tints).toEqual([TURNED]);
    // Its dust is over the building's box in the world (wider than its own turned box either way), not its frame's.
    const f = b.footprint;
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([su, sv]) => frameToWorld(b.poly!.frame, f.x + (su! * f.w) / 2, f.z + (sv! * f.d) / 2));
    const [x0, x1, z0, z1] = dust[0]!;
    expect(x0!).toBeLessThan(Math.min(...corners.map((c) => c.x)) + 0.5);
    expect(x1!).toBeGreaterThan(Math.max(...corners.map((c) => c.x)) - 0.5);
    expect(z0!).toBeLessThan(Math.min(...corners.map((c) => c.z)) + 0.5);
    expect(z1!).toBeGreaterThan(Math.max(...corners.map((c) => c.z)) - 0.5);
    // Its smoke rises from inside the turned heap.
    view.update(1 / 60);
    expect(vents.length).toBeGreaterThan(0);
    for (const [x, , z] of vents) {
      const [dx, dz] = [x! - m.x, z! - m.z];
      const [lx, lz] = [dx * Math.cos(m.yaw!) - dz * Math.sin(m.yaw!), dx * Math.sin(m.yaw!) + dz * Math.cos(m.yaw!)];
      expect(Math.abs(lx)).toBeLessThanOrEqual(m.hx);
      expect(Math.abs(lz)).toBeLessThanOrEqual(m.hz);
    }
    // The rebuild frees the building: its mound and its smoke go though the building is no longer there to ask.
    let disposed = 0;
    mesh.geometry.addEventListener('dispose', () => disposed++);
    destruction.restore(index);
    destruction.freePoly(index);
    view.restore(index);
    expect(view.count).toBe(0);
    expect(view.smouldering).toBe(0);
    expect(disposed).toBe(1);
    view.dispose();
  });
});
