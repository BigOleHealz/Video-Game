import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import type { DrawObserver } from './deferred-builds';
import { WarmupDraws } from './warmup-draws';

function fixture() {
  let draw: DrawObserver = () => {};
  const unsubscribe = vi.fn();
  const observeDraws = vi.fn((observer: DrawObserver) => { draw = observer; return unsubscribe; });
  const camera = new THREE.PerspectiveCamera();
  const warm = new WarmupDraws({ observeDraws }, camera);
  return { warm, camera, unsubscribe, observeDraws, draw: (...args: Parameters<DrawObserver>) => draw(...args) };
}

describe('warm-up draw completion', () => {
  it('requires the original material and main camera, not a shadow or reflection draw', () => {
    const f = fixture();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    expect(f.warm.ready(mesh)).toBe(false);
    f.draw(mesh, mesh.material, new THREE.PerspectiveCamera());
    f.draw(mesh, new THREE.MeshBasicMaterial(), f.camera);
    expect(f.warm.ready(mesh)).toBe(false);
    f.draw(mesh, mesh.material, f.camera);
    expect(f.warm.ready(mesh)).toBe(true);
    expect(f.unsubscribe).toHaveBeenCalledOnce();
  });

  it('waits for all visible material groups, ignores hidden children, and can watch later roots', () => {
    const f = fixture();
    const material = [new THREE.MeshBasicMaterial(), new THREE.MeshBasicMaterial()] as const;
    const geometry = new THREE.BufferGeometry();
    geometry.addGroup(0, 3, 0);
    geometry.addGroup(3, 3, 1);
    const mesh = new THREE.Mesh(geometry, [...material]);
    const root = new THREE.Group();
    const hidden = new THREE.Group();
    hidden.visible = false;
    hidden.add(new THREE.Mesh(new THREE.BoxGeometry(), material[0]));
    root.add(mesh, hidden);
    expect(f.warm.ready(root)).toBe(false);
    f.draw(mesh, material[0], f.camera);
    expect(f.warm.ready(root)).toBe(false);
    f.draw(mesh, material[1], f.camera);
    expect(f.warm.ready(root)).toBe(true);
    const later = new THREE.Mesh(new THREE.BoxGeometry(), material[0]);
    expect(f.warm.ready(later)).toBe(false);
    expect(f.observeDraws).toHaveBeenCalledTimes(2);
    f.draw(later, material[0], f.camera);
    expect(f.warm.ready(later)).toBe(true);
  });

  it('releases pending clones on disposal and falls back when draw observation is unsupported', () => {
    const f = fixture();
    const mesh = new THREE.Mesh();
    expect(f.warm.ready(mesh)).toBe(false);
    f.warm.dispose();
    expect(f.unsubscribe).toHaveBeenCalledOnce();
    expect(f.warm.ready(mesh)).toBe(true);
    const unsupported = new WarmupDraws({ observeDraws: () => null }, f.camera);
    expect(unsupported.ready(mesh)).toBe(true);
  });
});
