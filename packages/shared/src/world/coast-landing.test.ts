import { describe, expect, it } from 'vitest';
import type { Land } from './block';
import { coastLandingIssues, type CoastLanding } from './coast-landing';

const island: Land = {
  name: 'test landing key', kind: 'land', west: 500, east: 520, north: -200, south: -180,
  coast: { vertices: [
    { x: 500, z: -200, edge: 'limestone' }, { x: 520, z: -200, edge: 'limestone' },
    { x: 520, z: -180, edge: 'sand' }, { x: 500, z: -180, edge: 'sand' },
  ] },
};
const landing: CoastLanding = {
  approach: [{ x: 510, z: -120 }, { x: 510, z: -165 }],
  turn: { x: 510, z: -150 },
  exit: { x: 510, z: -181 },
};

describe('lee-side boat landing checks', () => {
  it('accepts a 45 m approach with 12 m width, 20 m turn area and a sand exit', () => {
    expect(coastLandingIssues(island, [island], landing)).toEqual([]);
  });

  it('detects shallows, an obstruction and a stop beyond swimming reach', () => {
    const shallow = { ...landing, approach: [{ x: 510, z: -120 }, { x: 510, z: -174 }] };
    expect(coastLandingIssues(island, [island], shallow).some((i) => i.subject === 'approach/turn minimum depth')).toBe(true);
    const obstruction: Land = { name: 'rock', kind: 'land', west: 508, east: 512, north: -150, south: -140 };
    expect(coastLandingIssues(island, [island, obstruction], landing).some((i) => i.subject === 'approach/turn blocked samples')).toBe(true);
    const remote = { ...landing, exit: { x: 510, z: -195 } };
    expect(coastLandingIssues(island, [island], remote).some((i) => i.subject === 'sand exit shore')).toBe(true);
  });
});
