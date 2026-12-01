import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { BankBuildingView } from './bank-building';

/** The bank paints its lettering on a canvas: a 2D context that ignores every call is enough here. */
const ctx2d: object = new Proxy({}, { get: (_t, k) => (k === 'measureText' ? () => ({ width: 10 }) : () => ctx2d), set: () => true });

describe('BankBuildingView room lights', () => {
  beforeEach(() => vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => ctx2d }) }));
  afterEach(() => vi.unstubAllGlobals());

  it("rebuilds the shell's materials when the room's lamps come and go, so the glass and stone see them", () => {
    const sun = new THREE.DirectionalLight();
    const view = new BankBuildingView(null, { drawDistance: 200, lights: 2, shadows: false, textureSize: 512, outdoor: [sun] });
    const mats = new Set<THREE.NodeMaterial>();
    view.group.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.NodeMaterial | undefined;
      if ((o as THREE.Mesh).isMesh && m?.isNodeMaterial) mats.add(m);
    });
    expect(mats.size).toBeGreaterThan(0);
    const lightsNode = [...mats][0]!.lightsNode;
    expect(lightsNode).toBeTruthy();
    for (const m of mats) expect(m.lightsNode).toBe(lightsNode);
    const before = [...mats].map((m) => m.version);
    const lamp = new THREE.PointLight();
    (view as unknown as { setRoomLights(l: THREE.Light[]): void }).setRoomLights([sun, lamp]);
    expect([...mats].every((m, i) => m.version > before[i]!)).toBe(true);
    view.dispose();
  });
});
