import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { WATER_LEVEL } from '@game/shared';
import { MarineGrowth, stampSeabed } from './marine-growth';
import { HighwayView } from '../highway-view';

describe('marine growth', () => {
  it('stamps the floor under each vertex near the water, and none far above it', () => {
    const g = new THREE.BoxGeometry(2, 20, 2).translate(5, WATER_LEVEL - 5, 0);
    stampSeabed(g, (x) => -10 - x);
    const pos = g.getAttribute('position');
    const bed = g.getAttribute('bed');
    for (let i = 0; i < pos.count; i++) {
      if (pos.getY(i) < WATER_LEVEL + 1) expect(bed.getX(i)).toBeCloseTo(-10 - pos.getX(i));
      else expect(bed.getX(i)).toBeLessThan(-500);
    }
    g.dispose();
  });

  it('paints a copy of the kit material, leaving the original (the dry buildings) untouched', () => {
    const growth = new MarineGrowth(null);
    const kit = new THREE.MeshStandardNodeMaterial({ roughness: 0.9 });
    kit.name = 'concrete';
    const wet = growth.material(kit, 'concrete', WATER_LEVEL - 6);
    expect(wet).not.toBe(kit);
    expect(wet.colorNode).toBeTruthy();
    expect(wet.roughnessNode).toBeTruthy();
    expect(kit.colorNode).toBeNull();
    growth.dispose();
  });

  it('keeps the highway structure within WebGPU\'s eight vertex buffers with the seabed stamped on', () => {
    const growth = new MarineGrowth(null);
    const view = new HighwayView({ asphalt: new THREE.MeshStandardNodeMaterial(), concrete: new THREE.MeshStandardNodeMaterial() }, () => WATER_LEVEL - 8, 450, [], () => false, false, growth);
    let structures = 0;
    view.group.traverse((o) => {
      if (!(o instanceof THREE.Mesh) || o.name !== 'structure') return;
      structures++;
      expect(o.geometry.getAttribute('bed')).toBeTruthy();
      expect(Object.keys(o.geometry.attributes).length).toBeLessThanOrEqual(8);
    });
    expect(structures).toBeGreaterThan(0);
    view.dispose();
    growth.dispose();
  });
});

describe('marine growth shaders', () => {
  // The seawall and the causeway stand on different floors. Baked in as a constant, the floor gave each its own ~35 KB
  // shader (among the costliest for SwiftShader to build at the spawn); as a uniform they generate the same code.
  it('takes a numeric floor as a uniform, not a constant baked into the shader', () => {
    const growth = new MarineGrowth(null);
    const wall = growth.material(new THREE.MeshStandardNodeMaterial(), 'concrete', -3.25);
    const found = { uniform: false, constant: false };
    (wall.colorNode as THREE.Node).traverse((n) => {
      const v = (n as { value?: unknown }).value;
      if (v !== -3.25) return;
      if ((n as { isUniformNode?: boolean }).isUniformNode) found.uniform = true;
      else if ((n as { isConstNode?: boolean }).isConstNode) found.constant = true;
    });
    expect(found).toEqual({ uniform: true, constant: false });
    growth.dispose();
  });
});
