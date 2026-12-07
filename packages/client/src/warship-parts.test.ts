import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { carveParts, DESTROYER_PARTS, MK45_BARREL_PART, MK45_MATERIAL, MK45_MOUNT_PART, MK45_PARTS, swapInGun } from './warship-parts';

/** A model holding a tube of `segments` sides along the barrel's box and a block in the gunhouse's, both in the gun's material. */
function model(segments: number): THREE.Group {
  const root = new THREE.Group();
  const gunMaterial = new THREE.MeshStandardMaterial({ name: MK45_MATERIAL });
  const hullMaterial = new THREE.MeshStandardMaterial({ name: 'Mat_0' });
  const barrelBox = DESTROYER_PARTS.find((p) => p.name === MK45_BARREL_PART)!;
  const mountBox = DESTROYER_PARTS.find((p) => p.name === MK45_MOUNT_PART)!;
  const mid = (a: readonly number[], b: readonly number[]): number[] => a.map((v, i) => (v + b[i]!) / 2);
  const barrel = new THREE.CylinderGeometry(0.09, 0.09, 5, segments).rotateX(Math.PI / 2);
  const b = new THREE.Mesh(barrel, gunMaterial);
  b.position.fromArray(mid(barrelBox.min, barrelBox.max));
  const house = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 3), gunMaterial);
  house.position.fromArray(mid(mountBox.min, mountBox.max));
  // A hull-material piece inside the gunhouse's box (its deck ring): carved, but not swapped.
  const ring = new THREE.Mesh(new THREE.BoxGeometry(1, 0.2, 1), hullMaterial);
  ring.position.fromArray(mid(mountBox.min, mountBox.max));
  root.add(b, house, ring);
  return root;
}

const tris = (pivot: THREE.Object3D): number =>
  pivot.children.reduce((n, c) => n + ((c as THREE.Mesh).isMesh ? ((c as THREE.Mesh).geometry.index?.count ?? 0) / 3 : 0), 0);

describe('the destroyer gun swap', () => {
  it('hangs the full-detail gun on a simplified LOD whose barrel is nearly gone, keeping its hull-material pieces', () => {
    // The simplified LOD: a three-sided barrel. The full-detail gun: sixteen sides.
    const lod = model(3);
    carveParts(lod, DESTROYER_PARTS);
    const gun = model(16);
    carveParts(gun, MK45_PARTS);
    const barrel = lod.getObjectByName(MK45_BARREL_PART)!;
    const mount = lod.getObjectByName(MK45_MOUNT_PART)!;
    expect(tris(barrel)).toBeLessThan(tris(gun.getObjectByName(MK45_BARREL_PART)!));
    expect(swapInGun(lod, gun)).toBeGreaterThan(0);
    expect(tris(barrel)).toBe(tris(gun.getObjectByName(MK45_BARREL_PART)!));
    // The gunhouse keeps the barrel's pivot and its own deck ring, and gets the gun's gunhouse.
    expect(mount.children).toContain(barrel);
    const names = mount.children.filter((c) => (c as THREE.Mesh).isMesh).map((c) => ((c as THREE.Mesh).material as THREE.Material).name);
    expect(names.filter((n) => n === 'Mat_0')).toHaveLength(1);
    expect(names.filter((n) => n === MK45_MATERIAL).length).toBeGreaterThan(0);
  });

  it('leaves a LOD alone when the gun model is missing its parts', () => {
    const lod = model(8);
    carveParts(lod, DESTROYER_PARTS);
    const before = tris(lod.getObjectByName(MK45_BARREL_PART)!);
    expect(swapInGun(lod, new THREE.Group())).toBe(0);
    expect(tris(lod.getObjectByName(MK45_BARREL_PART)!)).toBe(before);
  });
});
