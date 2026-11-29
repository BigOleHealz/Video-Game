import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { BlockLayout } from '@game/shared';

/**
 * GREYBOX for the slice while the building kit is made: plain massing boxes,
 * roads and sidewalks, merged into a handful of draw calls. It matches the
 * collision exactly. Replaced by kit-built PBR buildings before the slice ships.
 */
export function buildBlockGreybox(layout: BlockLayout): { group: THREE.Group; dispose(): void } {
  const group = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const add = (parts: THREE.BufferGeometry[], material: THREE.Material, shadows: boolean) => {
    if (!parts.length) return;
    const merged = mergeGeometries(parts);
    for (const p of parts) p.dispose();
    const mesh = new THREE.Mesh(merged, material);
    mesh.castShadow = shadows;
    mesh.receiveShadow = true;
    group.add(mesh);
    geometries.push(merged);
    materials.push(material);
  };

  // Destructible buildings are drawn chunk by chunk by DestructionView.
  const buildings = layout.buildings.filter((b) => !b.destructible).map((b) => new THREE.BoxGeometry(b.w, b.h, b.d).translate(b.x, b.h / 2, b.z));
  add(buildings, new THREE.MeshStandardNodeMaterial({ color: 0xb9b2a6, roughness: 0.85 }), true);

  const span = layout.extent * 2;
  const roads = layout.roads.map((r) =>
    r.axis === 'ns'
      ? new THREE.PlaneGeometry(r.width, span).rotateX(-Math.PI / 2).translate(r.at, 0.005, 0)
      : new THREE.PlaneGeometry(span, r.width).rotateX(-Math.PI / 2).translate(0, 0.006, r.at),
  );
  add(roads, new THREE.MeshStandardNodeMaterial({ color: 0x2b2c2e, roughness: 0.95 }), false);

  const walks = layout.roads.flatMap((r) => {
    const off = r.width / 2 + layout.sidewalk / 2;
    return [-1, 1].map((side) =>
      r.axis === 'ns'
        ? new THREE.PlaneGeometry(layout.sidewalk, span).rotateX(-Math.PI / 2).translate(r.at + side * off, 0.003, 0)
        : new THREE.PlaneGeometry(span, layout.sidewalk).rotateX(-Math.PI / 2).translate(0, 0.004, r.at + side * off),
    );
  });
  add(walks, new THREE.MeshStandardNodeMaterial({ color: 0x9a968d, roughness: 0.9 }), false);

  return {
    group,
    dispose() {
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
    },
  };
}
