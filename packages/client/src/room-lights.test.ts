import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { RoomLights } from './room-lights';

describe('streamed room lighting', () => {
  it('keeps streamed lamps out of the outdoor light set and rebuilds only room materials', () => {
    const sun = new THREE.DirectionalLight();
    const lighting = new RoomLights([sun]);
    const roomMaterial = new THREE.MeshStandardNodeMaterial();
    const streetMaterial = new THREE.MeshStandardNodeMaterial();
    const room = new THREE.Group();
    room.add(new THREE.Mesh(new THREE.BoxGeometry(), roomMaterial));
    lighting.own(room);
    const roomVersion = roomMaterial.version;
    const streetVersion = streetMaterial.version;
    const lamp = new THREE.PointLight();
    room.add(lamp);
    lighting.setRoom([lamp]);
    const camera = new THREE.PerspectiveCamera();
    expect(camera.layers.test(lamp.layers)).toBe(false);
    expect(camera.layers.test(sun.layers)).toBe(true);
    expect(roomMaterial.lightsNode).toBe(lighting.node);
    expect(roomMaterial.version).toBeGreaterThan(roomVersion);
    expect(streetMaterial.lightsNode).toBeNull();
    expect(streetMaterial.version).toBe(streetVersion);
    lighting.setRoom([]);
    expect(streetMaterial.version).toBe(streetVersion);
  });

  it('copies asset materials without changing other instances and stops retaining disposed copies', () => {
    const lighting = new RoomLights([]);
    const source = new THREE.MeshStandardNodeMaterial();
    const model = new THREE.Group();
    const first = new THREE.Mesh(new THREE.BoxGeometry(), source);
    const second = new THREE.Mesh(first.geometry, source);
    model.add(first, second);
    const owned: THREE.Material[] = [];
    lighting.shared(model, owned);
    expect(first.material).toBe(second.material);
    expect(first.material).not.toBe(source);
    expect(source.lightsNode).toBeNull();
    expect(owned).toHaveLength(1);
    const version = first.material.version;
    first.material.dispose();
    lighting.setRoom([new THREE.PointLight()]);
    expect(first.material.version).toBe(version);
  });

  it('keeps owned materials intact so animated properties and late textures still update the room', () => {
    const lighting = new RoomLights([]);
    const material = new THREE.MeshStandardNodeMaterial();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), material);
    lighting.own(mesh);
    material.emissiveIntensity = 3;
    material.map = new THREE.Texture();
    expect(mesh.material).toBe(material);
    expect(mesh.material.emissiveIntensity).toBe(3);
    expect(mesh.material.map).toBe(material.map);
  });
});
