import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { laneAttribute, roadWearMaterial } from './road-wear';

const quad = (x0: number, x1: number, z0: number, z1: number) =>
  new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([x0, 0, z1, x1, 0, z1, x1, 0, z0, x0, 0, z0], 3));

describe('road wear', () => {
  it('gives a straight road its distance across and along, its half width and the straight flag', () => {
    const g = laneAttribute(quad(-5, 5, -40, 10), { axis: 'ns', at: 0, width: 10 });
    const lane = g.getAttribute('lane');
    expect([lane.getX(0), lane.getY(0), lane.getZ(0), lane.getW(0)]).toEqual([-5, 10, 5, 1]);
    expect([lane.getX(2), lane.getY(2)]).toEqual([5, -40]);
    const ew = laneAttribute(quad(20, 60, -14, -4), { axis: 'ew', at: -9, width: 10 }).getAttribute('lane');
    expect([ew.getX(0), ew.getY(0)]).toEqual([5, 20]);
  });

  it('leaves junction fills and circles off the lane wear', () => {
    const lane = laneAttribute(quad(0, 4, 0, 4), null).getAttribute('lane');
    for (let i = 0; i < lane.count; i++) expect(lane.getW(i)).toBe(0);
  });

  it('wears a clone, leaving the kit asphalt (causeway, airport, highway) as it was', () => {
    const kit = new THREE.MeshStandardNodeMaterial();
    const worn = roadWearMaterial(kit);
    expect(worn).not.toBe(kit);
    expect(worn.colorNode).toBeTruthy();
    expect(kit.colorNode).toBeNull();
  });
});
