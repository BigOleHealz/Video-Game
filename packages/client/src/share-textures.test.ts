import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { shareTextures } from './assets';

function picture(name: string): THREE.Texture {
  const t = new THREE.Texture();
  t.name = name;
  return t;
}

function model(material: THREE.MeshStandardMaterial): THREE.Object3D {
  const root = new THREE.Group();
  root.add(new THREE.Mesh(new THREE.BufferGeometry(), material));
  return root;
}

describe('shareTextures', () => {
  it('points a second file’s copy of a picture at the first one loaded', () => {
    const pictures = new Map<string, THREE.Texture>();
    const lod0 = new THREE.MeshStandardMaterial({ map: picture('content:aa'), normalMap: picture('content:bb') });
    const lod1 = new THREE.MeshStandardMaterial({ map: picture('content:aa'), normalMap: picture('content:cc') });
    shareTextures(model(lod0), pictures);
    shareTextures(model(lod1), pictures);
    expect(lod1.map).toBe(lod0.map);
    expect(lod1.normalMap).not.toBe(lod0.normalMap);
  });

  it('keeps copies apart when they are sampled differently or carry no content name', () => {
    const pictures = new Map<string, THREE.Texture>();
    const a = new THREE.MeshStandardMaterial({ map: picture('content:aa'), roughnessMap: picture('Image_0') });
    const srgb = picture('content:aa');
    srgb.colorSpace = THREE.SRGBColorSpace;
    const tiled = picture('content:aa');
    tiled.repeat.set(2, 2);
    const b = new THREE.MeshStandardMaterial({ map: srgb, emissiveMap: tiled, roughnessMap: picture('Image_0') });
    shareTextures(model(a), pictures);
    shareTextures(model(b), pictures);
    expect(b.map).not.toBe(a.map);
    expect(b.emissiveMap).not.toBe(a.map);
    expect(b.roughnessMap).not.toBe(a.roughnessMap);
  });
});
