import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { color, vec4 } from 'three/tsl';
import { cheapShadowAlpha, ShadowAlphaNode } from './shadow-alpha';

/** A node builder stand-in: the type lengths three uses. */
const builder = { getTypeLength: (type: string) => ({ float: 1, vec2: 2, vec3: 3, color: 3, vec4: 4 } as Record<string, number>)[type] ?? 0 } as unknown as THREE.NodeBuilder;

describe('shadow alpha', () => {
  it('builds an opaque colour to a constant, and passes a colour with alpha through', () => {
    const opaque = color(0x808080);
    opaque.getNodeType = () => 'color';
    const constant = new ShadowAlphaNode(opaque).setup(builder) as THREE.Node & { value?: unknown };
    expect(constant).not.toBe(opaque);
    const withAlpha = vec4(1, 0, 0, 0.5);
    withAlpha.getNodeType = () => 'vec4';
    expect(new ShadowAlphaNode(withAlpha).setup(builder)).toBe(withAlpha);
  });

  // The causeway's marine growth went whole into its shadow programs, only for an alpha of 1.
  it("gives the shadow pass a stand-in for the material's colour and puts the colour back", () => {
    const seen: unknown[] = [];
    const renderer = { _getShadowNodes: (m: THREE.Material) => { seen.push((m as THREE.MeshStandardNodeMaterial).colorNode); return {}; } };
    const undo = cheapShadowAlpha(renderer);
    const material = new THREE.MeshStandardNodeMaterial();
    const c = color(0xff0000);
    material.colorNode = c;
    renderer._getShadowNodes(material);
    expect(seen[0]).toBeInstanceOf(ShadowAlphaNode);
    expect((seen[0] as ShadowAlphaNode).color).toBe(c);
    expect(material.colorNode).toBe(c);
    // The same stand-in each time, and a material without a colour node is untouched.
    renderer._getShadowNodes(material);
    expect(seen[1]).toBe(seen[0]);
    const plain = new THREE.MeshStandardNodeMaterial();
    renderer._getShadowNodes(plain);
    expect(seen[2]).toBeNull();
    undo();
    renderer._getShadowNodes(material);
    expect(seen[3]).toBe(c);
  });
});
