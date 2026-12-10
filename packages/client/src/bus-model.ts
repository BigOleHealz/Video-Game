import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BUS, BUS_AXLES } from '@game/shared';
import { paint } from './rental-shack-view';

/**
 * The airport shuttle bus (shared bus.ts), built in code: a white coach body with a dark glass band and a teal stripe,
 * doors on the right, on six wheels (one axle forward, two aft). Drawn by armor-view.ts with the other modelled land
 * vehicles, in the vehicle's frame (nose -Z, right +X, the road at y 0): one vertex-coloured mesh for the body and a
 * hub pivot per wheel, named as the wheeled models' are (Wh_FL ... Wh_RR) so they steer and roll the same way.
 */
const BODY = 0xf2f2ee;
const STRIPE = 0x1c6f8c;
const GLASS = 0x18262d;
const TYRE = 0x151617;
const HUB = 0x9a9ea1;
const YELLOW = 0xe2b62a;
/** The tyres' radius, m. */
export const BUS_TYRE = 0.5;

const solid = (g: THREE.BufferGeometry, color: number): THREE.BufferGeometry => paint(g.index ? g.toNonIndexed() : g, color);
const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, color: number): THREE.BufferGeometry =>
  solid(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), color);

/** The body without its wheels, drawn nose +X on its own middle (turned nose -Z by busBody). */
function bodyAlongX(): THREE.BufferGeometry[] {
  const [L, W, H] = [BUS.halfLength * 2, BUS.halfWidth * 2, BUS.halfHeight * 2];
  const [x0, x1, z0, z1] = [-L / 2, L / 2, -W / 2, W / 2];
  const out: THREE.BufferGeometry[] = [];
  out.push(box(x0, x1, 0.38, H - 0.22, z0, z1, BODY));
  // The roof's shoulders and the air-conditioning pod.
  out.push(box(x0 + 0.15, x1 - 0.15, H - 0.22, H - 0.08, z0 + 0.12, z1 - 0.12, BODY), box(-1.6, 1.2, H - 0.08, H + 0.18, -0.8, 0.8, HUB));
  // Glass: a band down each side, the windscreen and the rear window, standing just proud of the body.
  for (const zf of [z0 - 0.02, z1 - 0.02]) out.push(box(x0 + 0.5, x1 - 1.3, 1.45, 2.55, zf, zf + 0.04, GLASS));
  out.push(box(x1 - 0.02, x1 + 0.02, 1.25, 2.6, z0 + 0.15, z1 - 0.15, GLASS), box(x0 - 0.02, x0 + 0.02, 1.7, 2.5, z0 + 0.3, z1 - 0.3, GLASS));
  // Pillars between the side windows, the stripe under them, and the doors on the right (+Z here, +X once turned).
  for (let px = x0 + 1.9; px < x1 - 1.5; px += 1.4) for (const zf of [z0 - 0.03, z1 - 0.03]) out.push(box(px, px + 0.1, 1.45, 2.55, zf, zf + 0.06, BODY));
  for (const zf of [z0 - 0.02, z1 - 0.02]) out.push(box(x0, x1, 1.0, 1.28, zf, zf + 0.04, STRIPE));
  for (const dx of [x1 - 1.2, -0.6]) out.push(box(dx - 0.55, dx + 0.55, 0.45, 2.6, z1 - 0.02, z1 + 0.05, GLASS));
  // Bumpers, lamps and the destination blind.
  out.push(box(x1, x1 + 0.12, 0.38, 0.75, z0 + 0.05, z1 - 0.05, TYRE), box(x0 - 0.12, x0, 0.38, 0.75, z0 + 0.05, z1 - 0.05, TYRE));
  for (const lz of [z0 + 0.35, z1 - 0.35]) out.push(box(x1 + 0.01, x1 + 0.05, 0.85, 1.05, lz - 0.18, lz + 0.18, 0xf7f3d8), box(x0 - 0.05, x0 - 0.01, 0.9, 1.15, lz - 0.14, lz + 0.14, 0xb5271f));
  out.push(box(x1 + 0.01, x1 + 0.05, 2.68, 2.9, -0.8, 0.8, YELLOW));
  return out;
}

/** The body's parts in the vehicle's frame (nose -Z), non-indexed and vertex-coloured. */
export function busBody(): THREE.BufferGeometry[] {
  return bodyAlongX().map((g) => g.rotateY(Math.PI / 2));
}

/** One wheel about its hub (the axle along X): the tyre and a hub cap on its outer face (`side` -1 left, 1 right). */
export function busWheel(side: -1 | 1): THREE.BufferGeometry[] {
  return [
    solid(new THREE.CylinderGeometry(BUS_TYRE, BUS_TYRE, 0.3, 14).rotateZ(Math.PI / 2), TYRE),
    solid(new THREE.CylinderGeometry(0.26, 0.26, 0.04, 10).rotateZ(Math.PI / 2).translate(side * 0.16, 0, 0), HUB),
  ];
}

const WHEEL_NAMES = ['F', 'M', 'R'] as const;

/** The bus as a model (one body mesh and six hub pivots) and its geometries, for whoever owns them to dispose. */
export function busModel(material: THREE.Material): { model: THREE.Group; geometries: THREE.BufferGeometry[] } {
  const model = new THREE.Group();
  model.name = 'bus-model';
  const geometries: THREE.BufferGeometry[] = [];
  const merge = (parts: THREE.BufferGeometry[]): THREE.BufferGeometry => {
    const g = mergeGeometries(parts, false)!;
    for (const p of parts) p.dispose();
    geometries.push(g);
    return g;
  };
  const body = new THREE.Mesh(merge(busBody()), material);
  body.name = 'bus-body';
  model.add(body);
  const wheels = { [-1]: merge(busWheel(-1)), [1]: merge(busWheel(1)) } as Record<-1 | 1, THREE.BufferGeometry>;
  BUS_AXLES.forEach((z, i) => {
    for (const side of [-1, 1] as const) {
      const hub = new THREE.Group();
      hub.name = `Wh_${WHEEL_NAMES[i]}${side < 0 ? 'L' : 'R'}`;
      hub.position.set(side * (BUS.halfWidth - 0.16), BUS_TYRE, z);
      hub.add(new THREE.Mesh(wheels[side], material));
      model.add(hub);
    }
  });
  return { model, geometries };
}
