import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { GATE_SHELTER, TERMINAL } from '@game/shared';
import { AirportTerminalView, DOOR_SENSE, leafOffset, SLIDING_DOORS, TERMINAL_SIGNS, terminalGlazing, terminalParts, terminalSigns } from './airport-terminal-view';

describe('the airport terminal view', () => {
  it('draws the hall and shelter, its sliding doors, its signs and its lit boards in four meshes and a few thousand triangles', () => {
    const view = new AirportTerminalView(false, 720);
    const meshes: THREE.Mesh[] = [];
    view.group.traverse((o) => (o as THREE.Mesh).isMesh && meshes.push(o as THREE.Mesh));
    expect(meshes.map((m) => m.name)).toEqual(['terminal-hall', 'terminal-doors', 'terminal-signs', 'terminal-boards']);
    const tris = meshes.reduce((n, m) => n + (m.geometry.index ? m.geometry.index.count : m.geometry.getAttribute('position').count) / 3, 0);
    expect(tris).toBeLessThan(4000);
    view.dispose();
  });

  it('cuts its windows out of the drawn walls, so the apron and the road show through from inside', () => {
    const { east, south } = terminalGlazing();
    expect(east.length).toBeGreaterThan(2);
    expect(south.length).toBe(2);
    const parts = terminalParts();
    for (const g of parts) g.computeBoundingBox();
    for (const [a0, a1, y0, y1] of east) {
      const [z, y] = [(a0 + a1) / 2, (y0 + y1) / 2];
      // Nothing thicker than a pane spans the opening's middle inside the east wall: no solid wall behind the glass.
      const blockers = parts.filter((g) => {
        const b = g.boundingBox!;
        return b.min.x < TERMINAL.east - 0.05 && b.max.x > TERMINAL.east - TERMINAL.wall + 0.05 && b.min.y < y && b.max.y > y && b.min.z < z && b.max.z > z && b.max.x - b.min.x > 0.1;
      });
      expect(blockers, `east opening at z ${z}`).toHaveLength(0);
    }
    for (const g of parts) g.dispose();
  });

  it("puts the walls, glass and floor on the kit's surfaces when it is given them", () => {
    const m = () => new THREE.MeshStandardNodeMaterial();
    const view = new AirportTerminalView(false, 720, { glass: m(), concrete: m(), plaster: m(), tile: m(), cladding: m() });
    const names: string[] = [];
    view.group.traverse((o) => (o as THREE.Mesh).isMesh && names.push(o.name));
    expect(names).toEqual(expect.arrayContaining(['terminal-plaster', 'terminal-glass', 'terminal-tile', 'terminal-rest']));
    view.dispose();
  });

  it('keeps every part over the hall, its canopy or the shelter', () => {
    const box = new THREE.Box3();
    for (const g of terminalParts()) {
      expect(g.index).toBeNull();
      g.computeBoundingBox();
      box.union(g.boundingBox!);
      g.dispose();
    }
    expect(box.min.x).toBeGreaterThan(TERMINAL.west - 0.5);
    expect(box.max.x).toBeLessThan(TERMINAL.east + 4);
    expect(box.min.z).toBeGreaterThan(TERMINAL.north - 0.5);
    expect(box.max.z).toBeLessThan(GATE_SHELTER.south + 1);
    expect(box.min.y).toBeCloseTo(0, 6);
    expect(box.max.y).toBeLessThan(TERMINAL.height + 3);
  });

  it('puts each board outside its wall, on its own part of the sheet', () => {
    const g = terminalSigns();
    const pos = g.getAttribute('position');
    const uv = g.getAttribute('uv');
    expect(pos.count).toBe(TERMINAL_SIGNS.length * 4);
    TERMINAL_SIGNS.forEach((sign, i) => {
      const us = [0, 1, 2, 3].map((k) => uv.getX(i * 4 + k));
      const vs = [0, 1, 2, 3].map((k) => uv.getY(i * 4 + k));
      expect([Math.min(...us), Math.min(...vs), Math.max(...us), Math.max(...vs)]).toEqual([...sign.uv]);
      if (sign.face === 'east') expect(pos.getX(i * 4)).toBeGreaterThan(TERMINAL.east);
      if (sign.face === 'south') expect(pos.getZ(i * 4)).toBeGreaterThan(TERMINAL.south);
      if (sign.face === 'shelter') expect(pos.getZ(i * 4)).toBeLessThan(GATE_SHELTER.north);
    });
  });

  it('hides past its draw distance and shows inside it', () => {
    const view = new AirportTerminalView(false, 300);
    view.update(new THREE.Vector3(TERMINAL.west - 301, 2, TERMINAL.north + 5));
    expect(view.group.visible).toBe(false);
    view.update(new THREE.Vector3(TERMINAL.west - 299, 2, TERMINAL.north + 5));
    expect(view.group.visible).toBe(true);
    view.dispose();
  });

  it('slides the glass of a doorway open for someone near it, and shut again once they have gone', () => {
    const view = new AirportTerminalView(false, 300);
    const cam = new THREE.Vector3(TERMINAL.east + 20, 2, TERMINAL.north);
    const [entrance, airside] = SLIDING_DOORS;
    const near = { x: entrance!.x + DOOR_SENSE - 0.5, y: 0, z: entrance!.z };
    for (let i = 0; i < 60; i++) view.update(cam, [near], 1 / 60);
    expect(view.open[0]).toBe(1);
    expect(view.open[1]).toBe(0);
    // Up on the roof over it doesn't count; nor does nobody.
    for (let i = 0; i < 60; i++) view.update(cam, [{ ...near, y: 12 }, undefined], 1 / 60);
    expect(view.open[0]).toBe(0);
    for (let i = 0; i < 60; i++) view.update(cam, [{ x: airside!.x, y: 0, z: airside!.z + 2 }], 1 / 60);
    expect(view.open[1]).toBe(1);
    // Open, each leaf slides almost its whole width clear of the opening.
    expect(leafOffset(1, 1) - TERMINAL.door / 4).toBeGreaterThan(TERMINAL.door / 2 - 0.2);
    expect(leafOffset(-1, 0)).toBe(-TERMINAL.door / 4);
    view.dispose();
  });
});
