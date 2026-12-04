import * as THREE from 'three/webgpu';
import { coastCliffPanels, type Land } from '@game/shared';

/** Limestone faces follow coast edges and leave shared cave-mouth gaps open. */
export function coastCliffParts(lands: readonly Land[], footY: number): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  for (const land of lands) for (const panel of coastCliffPanels(land, footY)) {
    const dx = panel.x1 - panel.x0;
    const dz = panel.z1 - panel.z0;
    const length = Math.hypot(dx, dz);
    const height = panel.topY - panel.bottomY;
    const angle = -Math.atan2(dz, dx);
    const g = new THREE.BoxGeometry(length, height, 0.5)
      .rotateY(angle)
      .translate((panel.x0 + panel.x1) / 2, (panel.bottomY + panel.topY) / 2, (panel.z0 + panel.z1) / 2);
    const pos = g.getAttribute('position');
    const uv = g.getAttribute('uv');
    const nx = -dz / length;
    const nz = dx / length;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      uv.setXY(i, x * dx / length + z * dz / length, y + (x * nx + z * nz) * 0.02);
    }
    out.push(g);
  }
  return out;
}
