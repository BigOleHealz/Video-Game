import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { sprayColour, waterColour } from './water-spray';

describe('water spray colour', () => {
  it('is bluer in the open sea than in the silty bay', () => {
    const bay = waterColour(71, -421.5, new THREE.Color());
    const sea = waterColour(-60, -900, new THREE.Color());
    expect(sea.b - sea.g).toBeGreaterThan(bay.b - bay.g);
  });

  it('keeps a hint of the water in the spray and goes whiter with more foam', () => {
    const water = waterColour(71, -421.5, new THREE.Color());
    const mist = sprayColour(71, -421.5, 0.2, 1, new THREE.Color());
    const foam = sprayColour(71, -421.5, 0.8, 1, new THREE.Color());
    expect(foam.r).toBeGreaterThan(mist.r);
    expect(foam.r).toBeGreaterThan(water.r);
    expect(mist.r).toBeLessThan(mist.g);
  });

  it('scales with the boost', () => {
    const a = sprayColour(0, 0, 0.5, 1, new THREE.Color());
    const b = sprayColour(0, 0, 0.5, 2, new THREE.Color());
    expect(b.g).toBeCloseTo(a.g * 2, 5);
  });
});
