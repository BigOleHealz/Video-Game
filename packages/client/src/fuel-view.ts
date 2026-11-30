import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { DOCK_PUMP_STATICS, FUEL_STATICS, PELICAN_PUMPS, PUMP_ISLANDS_X } from '@game/shared';

const std = (color: number, roughness: number, metalness = 0): THREE.MeshStandardNodeMaterial => new THREE.MeshStandardNodeMaterial({ color, roughness, metalness });

const box = (w: number, h: number, d: number, x: number, y: number, z: number): THREE.BufferGeometry => new THREE.BoxGeometry(w, h, d).translate(x, y, z);

/** Canopy over both islands: 11 × 8 m, its underside 4.6 m up (clear of a van). */
const CANOPY = { w: 11, d: 8, y: 4.6, slab: 0.45 };

/**
 * Pelican Fuel's forecourt: two pump islands (matching the server's collision in FUEL_STATICS), a pump
 * on each, and a canopy on two columns per island with a lit underside. Placeholder dressing like the
 * market stalls; four draws, built once.
 */
export class FuelView {
  readonly group = new THREE.Group();
  private readonly materials: THREE.Material[] = [];

  constructor(shadows: boolean) {
    this.group.name = 'pelican-fuel';
    const { x: cx, z: cz } = PELICAN_PUMPS;
    const concrete: THREE.BufferGeometry[] = [];
    const white: THREE.BufferGeometry[] = [];
    const red: THREE.BufferGeometry[] = [];
    const dark: THREE.BufferGeometry[] = [];
    for (const b of FUEL_STATICS) {
      if (b.hy < 0.2) concrete.push(box(b.hx * 2, b.hy * 2, b.hz * 2, b.x, b.y, b.z));
      else {
        // Pump: a white cabinet with a red crown and a dark display and nozzle holster on each face.
        white.push(box(b.hx * 2, b.hy * 2 - 0.3, b.hz * 2, b.x, b.y - 0.15, b.z));
        red.push(box(b.hx * 2 + 0.04, 0.3, b.hz * 2 + 0.04, b.x, b.y + b.hy - 0.15, b.z));
        for (const side of [-1, 1]) {
          dark.push(box(0.03, 0.32, 0.6, b.x + side * (b.hx + 0.015), b.y + 0.35, b.z));
          dark.push(box(0.08, 0.3, 0.12, b.x + side * (b.hx + 0.04), b.y - 0.15, b.z + 0.32));
        }
      }
    }
    // The East Quay fuel dock: one pump post on the jetty head, the same white cabinet and red crown.
    for (const b of DOCK_PUMP_STATICS) {
      white.push(box(b.hx * 2, b.hy * 2 - 0.25, b.hz * 2, b.x, b.y - 0.125, b.z));
      red.push(box(b.hx * 2 + 0.04, 0.25, b.hz * 2 + 0.04, b.x, b.y + b.hy - 0.125, b.z));
      dark.push(box(0.3, 0.26, 0.03, b.x, b.y + 0.3, b.z - b.hz - 0.015));
    }
    // Columns stand on the islands, beyond the pumps, so they need no collision of their own.
    for (const x of PUMP_ISLANDS_X) {
      for (const dz of [-1.0, 1.0]) white.push(box(0.26, CANOPY.y - 0.18, 0.26, x, 0.18 + (CANOPY.y - 0.18) / 2, cz + dz));
    }
    white.push(box(CANOPY.w, CANOPY.slab, CANOPY.d, cx, CANOPY.y + CANOPY.slab / 2, cz));
    // A red fascia band round the canopy edge.
    const band = 0.5;
    const top = CANOPY.y + CANOPY.slab / 2;
    red.push(box(CANOPY.w + 0.1, band, 0.06, cx, top, cz - CANOPY.d / 2 - 0.03), box(CANOPY.w + 0.1, band, 0.06, cx, top, cz + CANOPY.d / 2 + 0.03));
    red.push(box(0.06, band, CANOPY.d, cx - CANOPY.w / 2 - 0.03, top, cz), box(0.06, band, CANOPY.d, cx + CANOPY.w / 2 + 0.03, top, cz));
    // The lit panels under the canopy.
    const light = new THREE.PlaneGeometry(CANOPY.w - 2, CANOPY.d - 2).rotateX(Math.PI / 2).translate(cx, CANOPY.y - 0.01, cz);
    const glow = new THREE.MeshStandardNodeMaterial({ color: 0xffffff, emissive: 0xfff3dc, emissiveIntensity: 1.6, roughness: 0.6 });
    const parts: [THREE.BufferGeometry[], THREE.Material][] = [
      [concrete, std(0x9c9a93, 0.9)],
      [white, std(0xe9e7e1, 0.55)],
      [red, std(0xc2342b, 0.5)],
      [dark, std(0x1c1f22, 0.4, 0.3)],
      [[light], glow],
    ];
    for (const [geos, mat] of parts) {
      const merged = mergeGeometries(geos, false)!;
      for (const g of geos) g.dispose();
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = shadows && mat !== glow;
      mesh.receiveShadow = true;
      this.group.add(mesh);
      this.materials.push(mat);
    }
  }

  dispose(): void {
    this.group.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    for (const m of this.materials) m.dispose();
    this.group.removeFromParent();
  }
}
