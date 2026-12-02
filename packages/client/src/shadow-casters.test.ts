import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { castCharacterShadows, enableShadowProxies, isCardMesh, mergeCasters, setCasting, SHADOW_ONLY_LAYER, shadowProxy, ViewShadowTest } from './shadow-casters';
import { PROFILES } from './quality';

// Two quads sharing an edge, given as separate parts (as two kit materials would be).
const quad = (x: number) => ({
  position: new Float32Array([x, 0, 0, x + 1, 0, 0, x + 1, 1, 0, x, 1, 0]),
  index: new Uint32Array([0, 1, 2, 0, 2, 3]),
});

describe('shadow casters', () => {
  it('merges parts into one position-only triangle list', () => {
    const merged = mergeCasters([quad(0), quad(1)]);
    expect(merged.position.length / 3).toBe(8);
    expect(merged.index.length).toBe(12);
    // Every triangle still points at its own corners: the second part's indices are offset past the first's.
    const at = (i: number) => [...merged.position.slice(merged.index[i]! * 3, merged.index[i]! * 3 + 3)];
    expect(at(6)).toEqual([1, 0, 0]);
    expect(at(8)).toEqual([2, 1, 0]);
  });

  it('puts the proxy on a layer only the shadow camera sees', () => {
    const proxy = shadowProxy([quad(0)], new THREE.MeshBasicMaterial());
    const view = new THREE.PerspectiveCamera();
    const shadow = new THREE.OrthographicCamera();
    enableShadowProxies(shadow);
    expect(proxy.castShadow).toBe(true);
    expect(proxy.layers.test(view.layers)).toBe(false);
    expect(proxy.layers.test(shadow.layers)).toBe(true);
    // The shadow camera still draws everything on the default layer.
    expect(new THREE.Mesh().layers.test(shadow.layers)).toBe(true);
    // three only uses a shadow camera's own layers when it has more than layer 0 (ShadowNode).
    expect(shadow.layers.mask & ~1).toBe(1 << SHADOW_ONLY_LAYER);
    proxy.geometry.dispose();
  });

  it('tests whether a character is in view, with a margin for its shadow', () => {
    const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 500);
    camera.position.set(0, 2, 0);
    camera.lookAt(0, 2, -10);
    const test = new ViewShadowTest();
    test.setCamera(camera);
    expect(test.inView(new THREE.Vector3(0, 0, -20), 6)).toBe(true);
    // Behind the camera, and well off to the side.
    expect(test.inView(new THREE.Vector3(0, 0, 20), 6)).toBe(false);
    expect(test.inView(new THREE.Vector3(60, 0, -10), 6)).toBe(false);
    // Just past the edge of the view: the shadow may still reach in.
    expect(test.inView(new THREE.Vector3(16, 0, -10), 6)).toBe(true);
  });

  it('switches casting only where it changed', () => {
    const a = new THREE.Mesh();
    const b = new THREE.Mesh();
    a.castShadow = true;
    setCasting([a, b], false);
    expect([a.castShadow, b.castShadow]).toEqual([false, false]);
  });

  it('leads the shadow box and drops offscreen character shadows on Low only', () => {
    expect(PROFILES.low.shadowLead).toBeGreaterThan(0);
    expect(PROFILES.low.offscreenCharacterShadows).toBe(false);
    for (const tier of ['medium', 'high'] as const) {
      expect(PROFILES[tier].shadowLead).toBe(0);
      expect(PROFILES[tier].offscreenCharacterShadows).toBe(true);
    }
  });
});

describe('character shadows', () => {
  it('leaves the alpha-card mesh out of the shadow pass when cards are off (Low), and keeps body and head', () => {
    const model = new THREE.Group();
    const mesh = (name: string) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
      (m.material as THREE.Material).name = name;
      model.add(m);
      return m;
    };
    const [body, head, cards] = [mesh('f020_body'), mesh('f020_head'), mesh('f020_opacity')];
    castCharacterShadows(model, false);
    expect([body.castShadow, head.castShadow, cards.castShadow]).toEqual([true, true, false]);
    expect(isCardMesh(cards)).toBe(true);
    castCharacterShadows(model, true);
    expect([body.castShadow, head.castShadow, cards.castShadow]).toEqual([true, true, true]);
  });
});
