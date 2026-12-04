import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BlockLayout } from '@game/shared';
import { bakeMap } from './map-bake';

afterEach(() => vi.unstubAllGlobals());

describe('map coast outline', () => {
  it('fills an irregular coast path while retaining the old rectangle path', () => {
    const operations: string[] = [];
    const ctx = {
      fillStyle: '', strokeStyle: '', lineWidth: 0, lineJoin: '',
      fillRect: (...args: number[]) => operations.push(`rect:${args.join(',')}`),
      setTransform: () => {},
      beginPath: () => operations.push('begin'),
      moveTo: (x: number, z: number) => operations.push(`move:${x},${z}`),
      lineTo: (x: number, z: number) => operations.push(`line:${x},${z}`),
      closePath: () => operations.push('close'),
      fill: () => operations.push('fill'),
      stroke: () => operations.push('stroke'),
    };
    const canvas = { width: 0, height: 0, getContext: () => ctx };
    vi.stubGlobal('document', { createElement: () => canvas });
    const layout: BlockLayout = {
      bounds: { west: 0, east: 40, north: 0, south: 20 },
      lands: [
        { name: 'cove', kind: 'land', west: 0, east: 10, north: 0, south: 10, coast: { vertices: [
          { x: 0, z: 0, edge: 'sand' }, { x: 10, z: 0, edge: 'limestone' },
          { x: 10, z: 10, edge: 'limestone' }, { x: 7, z: 10, edge: 'sand' },
          { x: 7, z: 4, edge: 'sand' }, { x: 0, z: 4, edge: 'sand' },
        ] } },
        { name: 'old island', kind: 'land', west: 20, east: 30, north: 0, south: 10 },
      ],
      roads: [], buildings: [], spawn: { x: 0, z: 0, yaw: 0 }, vehicles: [], lamps: [], sidewalk: 2,
    };
    bakeMap(layout);
    expect(operations.filter((x) => x === 'move:0,0')).toHaveLength(2);
    expect(operations).toContain('line:7,4');
    expect(operations).toContain('stroke');
    expect(operations).toContain('rect:17,-3,16,16');
    expect(operations).toContain('rect:20,0,10,10');
    expect(operations).not.toContain('rect:0,0,10,10');
  });
});
