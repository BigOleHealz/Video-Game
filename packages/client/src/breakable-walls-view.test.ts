import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { WallField, type WallRun } from '@game/shared';
import { BreakableWallsView } from './breakable-walls-view';

const run = (surface: string): WallRun => ({ owner: 'x', surface, alongX: true, line: 0, from: 0, to: 20, height: 2, thick: 0.4, strength: 18000 }) as WallRun;

function setup(surface: string) {
  const field = new WallField([run(surface)]);
  const heard: { panels: number }[] = [];
  const view = new BreakableWallsView(field, 'x', { material: () => new THREE.MeshBasicMaterial() }, { shadows: false, maxBlocks: 50, onBreak: (_at, panels) => heard.push({ panels }) });
  return { field, view, heard };
}

describe('breakable walls sound', () => {
  it('reports panels broken together as one collapse', () => {
    const { field, view, heard } = setup('travertine');
    for (const id of [2, 3, 4]) field.break(id, { at: 100, vx: 8, vz: 0 });
    view.sync(110);
    expect(heard).toEqual([{ panels: 3 }]);
  });

  it('stays quiet for rubble a late joiner is shown, and for hedges', () => {
    const late = setup('travertine');
    late.field.break(1, { at: 0, vx: 8, vz: 0 });
    late.view.sync(30 * 60);
    expect(late.heard).toEqual([]);
    const hedge = setup('hedge');
    hedge.field.break(1, { at: 100, vx: 8, vz: 0 });
    hedge.view.sync(105);
    expect(hedge.heard).toEqual([]);
  });
});
