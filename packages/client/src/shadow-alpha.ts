import * as THREE from 'three/webgpu';
import { vec4 } from 'three/tsl';

/**
 * A material's colour as the shadow pass reads it: only its alpha is used there (for cut-outs), so an opaque colour
 * (three components) stands in as plain opaque black. A four-component colour is passed through untouched.
 */
export class ShadowAlphaNode extends THREE.Node {
  static get type(): string {
    return 'ShadowAlphaNode';
  }

  constructor(readonly color: THREE.Node) {
    super('vec4');
  }

  override setup(builder: THREE.NodeBuilder): THREE.Node {
    const length = (builder as unknown as { getTypeLength(type: string): number }).getTypeLength(this.color.getNodeType(builder));
    return length === 4 ? this.color : vec4(0, 0, 0, 1);
  }
}

interface ShadowNodesHost {
  _getShadowNodes?: (material: THREE.Material) => unknown;
}

/**
 * Keeps an opaque `colorNode` out of shadow-pass shaders.
 *
 * three r187's shadow pass takes a caster's alpha from `material.colorNode.a` whenever a material has a colour node
 * (Renderer._getShadowNodes). For a three-component colour that alpha is the constant 1, but the generated shader still
 * evaluates the whole colour to get it: the marine growth on the causeway and seawall (two dozen noise lookups) went
 * into each of their shadow programs, ~0.9 s apiece for SwiftShader to compile at the spawn, and every such caster got
 * a shadow program of its own instead of sharing the plain one. Here the shadow pass sees {@link ShadowAlphaNode}
 * instead, which builds to an opaque constant for such colours: the same alpha (1), without the colour's code.
 *
 * Reaches into a private renderer method; if a three.js upgrade renames it, this does nothing (shadows build as before)
 * and logs once. Returns the undo.
 */
export function cheapShadowAlpha(renderer: object): () => void {
  const host = renderer as ShadowNodesHost;
  const original = host._getShadowNodes;
  if (typeof original !== 'function') {
    console.warn('shadow alpha: renderer internals changed, shadow shaders keep material colours');
    return () => {};
  }
  const proxies = new WeakMap<THREE.Node, ShadowAlphaNode>();
  const patched = function (this: unknown, material: THREE.Material): unknown {
    const m = material as THREE.Material & { colorNode?: THREE.Node | null };
    const color = m.colorNode;
    if (!color || !(color as { isNode?: boolean }).isNode || color instanceof ShadowAlphaNode) return original.call(this, material);
    let proxy = proxies.get(color);
    if (!proxy) proxies.set(color, (proxy = new ShadowAlphaNode(color)));
    m.colorNode = proxy;
    try {
      return original.call(this, material);
    } finally {
      m.colorNode = color;
    }
  };
  host._getShadowNodes = patched;
  return () => {
    if (host._getShadowNodes === patched) host._getShadowNodes = original;
  };
}
