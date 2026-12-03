import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { BankBuildingView } from './bank-building';

/** The bank paints its lettering on a canvas: a 2D context that ignores every call is enough here. */
const ctx2d: object = new Proxy({}, { get: (_t, k) => (k === 'measureText' ? () => ({ width: 10 }) : () => ctx2d), set: () => true });

describe("BankBuildingView interior", () => {
  beforeEach(() => vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => ctx2d }) }));
  afterEach(() => vi.unstubAllGlobals());

  it("never touches the shell's materials when the interior builds or frees, so the bank never vanishes on the way in", async () => {
    // A changed material re-keys its shader and the mesh skips drawing while it rebuilds (deferred-builds.ts): the whole
    // bank blinked out crossing onto Harbor Key when the room's lamps were swapped into the shell's own lights node.
    // The sun as main.ts once passed it (`outdoor`): the old code then gave the shell a lights node of its own.
    const opts = { drawDistance: 200, lights: 2, shadows: false, textureSize: 512 as const, outdoor: [new THREE.DirectionalLight()] };
    const view = new BankBuildingView(null, opts);
    const mats = new Map<THREE.Material, number>();
    view.group.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) mats.set(m, m.version);
    });
    expect(mats.size).toBeGreaterThan(0);
    for (const m of mats.keys()) expect((m as THREE.NodeMaterial).lightsNode ?? null).toBeNull();
    const near = new THREE.Vector3(-18, 1.7, -160);
    const far = new THREE.Vector3(-18, 1.7, -60);
    view.update(0.016, near, []);
    await Promise.resolve();
    expect(view.near).toBe(true);
    // The room's lamps are plain point lights on the camera's layer: the point light pool lights the city with them.
    const lamps: THREE.PointLight[] = [];
    view.group.traverse((o) => {
      if ((o as THREE.PointLight).isPointLight) lamps.push(o as THREE.PointLight);
    });
    expect(lamps.length).toBeGreaterThan(0);
    for (const l of lamps) expect(l.layers.isEnabled(0)).toBe(true);
    view.update(0.016, far, []);
    expect(view.near).toBe(false);
    view.update(0.016, near, []);
    for (const [m, v] of mats) expect(m.version).toBe(v);
    view.dispose();
  });

  it('builds the shell meshes wearing the late-loading finishes at once, so the granite plinth never blinks out', () => {
    const urgent: THREE.Object3D[] = [];
    const view = new BankBuildingView(null, { drawDistance: 400, lights: 1, shadows: false, textureSize: 512, urgent: (m) => urgent.push(m) });
    view.update(0.016, new THREE.Vector3(0, 2, 40), []);
    expect(urgent).toHaveLength(0);
    view.update(0.016, new THREE.Vector3(0, 2, -100), []);
    expect(urgent.length).toBeGreaterThan(0);
    const n = urgent.length;
    view.update(0.016, new THREE.Vector3(0, 2, -100), []);
    expect(urgent).toHaveLength(n);
    view.dispose();
  });
});
