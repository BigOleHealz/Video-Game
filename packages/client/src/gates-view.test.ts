import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import type { Gate } from '@game/shared';
import { GatesView, gateMatrix } from './gates-view';

const gate = (over: Partial<Gate> = {}): Gate => ({ x: 10, y: 5, z: -3, nx: 0, ny: 0, nz: 1, radius: 6, ...over });

describe('gateMatrix', () => {
  it('centres the ring on the gate and scales it to the radius', () => {
    const m = gateMatrix(gate());
    const pos = new THREE.Vector3().setFromMatrixPosition(m);
    expect([pos.x, pos.y, pos.z]).toEqual([10, 5, -3]);
    expect(new THREE.Vector3().setFromMatrixScale(m).x).toBeCloseTo(6, 6);
  });

  it('turns the ring so its axis follows the normal', () => {
    const m = gateMatrix(gate({ nx: 1, nz: 0 }));
    const axis = new THREE.Vector3(0, 0, 1).transformDirection(m);
    expect(axis.x).toBeCloseTo(1, 6);
    expect(axis.z).toBeCloseTo(0, 6);
  });
});

describe('GatesView', () => {
  it('draws only what it is given, skips taken gates and caps at its capacity', () => {
    const view = new GatesView(2);
    expect(view.group.visible).toBe(true);
    view.set([{ gate: gate(), style: 'taken' }]);
    expect(view.count).toBe(0);
    view.set([
      { gate: gate(), style: 'next' },
      { gate: gate({ x: 40 }), style: 'later' },
      { gate: gate({ x: 80 }), style: 'later' },
    ]);
    expect(view.count).toBe(2);
    view.set([]);
    expect(view.count).toBe(0);
    view.dispose();
  });
});
