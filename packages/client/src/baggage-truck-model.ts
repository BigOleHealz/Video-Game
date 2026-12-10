import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { BAG_SIZE, BAGGAGE_BED, BAGGAGE_TRUCK } from '@game/shared';
import { paint } from './rental-shack-view';

/**
 * The airport baggage truck (shared baggage-truck.ts), built in code in its frame (nose -Z, right +X, the road at y 0):
 * a low safety-yellow chassis, an open cab with a bench seat, a steering wheel and a flat roof on four posts, and a
 * flat bed with low side rails behind it; four wheels on hub pivots named as the wheeled models' (Wh_FL ... Wh_RR).
 * The suitcases are one instanced box, a colour each (bagGeometry, BAG_COLOURS), drawn by armor-view.ts as many as the
 * truck still carries, and thrown off by baggage-drops-view.ts.
 */
const YELLOW = 0xd9a21c;
const DARK = 0x26282a;
const GREY = 0x6d7175;
const SEAT = 0x2c3640;
const TYRE = 0x151617;
const HUB = 0x9a9ea1;
/** The tyres' radius, m. */
export const BAGGAGE_TYRE = 0.3;
/** The axles along it from its middle. */
const AXLES = [-1.45, 1.4] as const;

const solid = (g: THREE.BufferGeometry, color: number): THREE.BufferGeometry => paint(g.index ? g.toNonIndexed() : g, color);
const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, color: number): THREE.BufferGeometry =>
  solid(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), color);
/** A box with rounded edges (pressed steel and moulded plastic, not sawn blocks). */
const rbox = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, color: number, r = 0.05): THREE.BufferGeometry =>
  solid(new RoundedBoxGeometry(x1 - x0, y1 - y0, z1 - z0, 2, Math.min(r, (x1 - x0) / 2 - 0.001, (y1 - y0) / 2 - 0.001, (z1 - z0) / 2 - 0.001)).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), color);

/** The truck's body parts (no wheels, no bags), non-indexed and vertex-coloured. */
export function baggageTruckBody(): THREE.BufferGeometry[] {
  const { halfWidth: hw, halfLength: hl, halfHeight: hh } = BAGGAGE_TRUCK;
  const top = hh * 2;
  const bed = BAGGAGE_BED;
  const out: THREE.BufferGeometry[] = [];
  // Chassis, the bonnet over the motor at the front (rounded, with a grille), and rubber bumpers.
  out.push(box(-hw + 0.04, hw - 0.04, 0.32, 0.62, -hl + 0.05, hl - 0.05, DARK));
  out.push(rbox(-hw, hw, 0.55, 1.0, -hl, -1.58, YELLOW, 0.09));
  out.push(box(-hw + 0.25, hw - 0.25, 0.6, 0.86, -hl - 0.012, -hl + 0.02, 0x1d1f21));
  for (let y = 0.63; y < 0.85; y += 0.05) out.push(box(-hw + 0.27, hw - 0.27, y, y + 0.018, -hl - 0.02, -hl, GREY));
  out.push(rbox(-hw - 0.03, hw + 0.03, 0.28, 0.46, -hl - 0.12, -hl + 0.05, 0x1b1b1b, 0.06), rbox(-hw, hw, 0.28, 0.46, hl - 0.05, hl + 0.1, 0x1b1b1b, 0.06));
  // Black wheel arches over each tyre.
  for (const z of AXLES) for (const s of [-1, 1]) out.push(rbox(s * hw - (s > 0 ? 0.2 : 0.06), s * hw + (s > 0 ? 0.06 : 0.2), 0.62, 0.7, z - 0.4, z + 0.4, 0x1b1b1b, 0.03));
  // The cab: floor, a padded bench seat and its back, a dash with the wheel's column, the roof on four posts.
  out.push(box(-hw, hw, 0.62, 0.68, -1.6, -0.6, GREY));
  out.push(rbox(-0.7, 0.7, 0.68, 0.92, -1.3, -0.85, SEAT, 0.06), rbox(-0.7, 0.7, 0.92, 1.45, -0.85, -0.72, SEAT, 0.05));
  out.push(rbox(-hw, hw, 0.68, 1.12, -1.66, -1.5, YELLOW, 0.04));
  out.push(solid(new THREE.CylinderGeometry(0.03, 0.03, 0.45, 6).rotateX(-0.5).translate(-0.32, 1.12, -1.55), DARK));
  out.push(solid(new THREE.TorusGeometry(0.17, 0.02, 5, 14).rotateX(-1.07).translate(-0.32, 1.32, -1.47), DARK));
  for (const x of [-hw + 0.05, hw - 0.05]) for (const z of [-1.58, -0.66]) out.push(solid(new THREE.CylinderGeometry(0.035, 0.035, top - 0.74, 8).translate(x, (0.68 + top - 0.06) / 2, z), DARK));
  out.push(rbox(-hw - 0.03, hw + 0.03, top - 0.07, top, -1.72, -0.56, YELLOW, 0.03));
  // Mirrors on stalks off the front posts.
  for (const s of [-1, 1]) out.push(box(s * hw, s * (hw + 0.06), 1.35, 1.37, -1.6, -1.56, DARK), rbox(s * (hw + 0.045), s * (hw + 0.085), 1.28, 1.46, -1.63, -1.51, 0x111214, 0.015));
  // The bed: a deck behind the cab, a headboard of a frame and bars, and low rails along its sides and back.
  out.push(box(-bed.half, bed.half, 0.62, bed.top, bed.front, bed.back, GREY));
  const hb = bed.top + 0.7;
  out.push(box(-bed.half, bed.half, hb - 0.05, hb, bed.front - 0.06, bed.front, YELLOW), box(-bed.half, bed.half, bed.top, bed.top + 0.06, bed.front - 0.06, bed.front, YELLOW));
  for (let x = -bed.half; x <= bed.half + 0.001; x += (bed.half * 2) / 6) out.push(box(x - 0.02, x + 0.02, bed.top, hb, bed.front - 0.05, bed.front - 0.01, x === -bed.half || x > bed.half - 0.01 ? YELLOW : DARK));
  for (const s of [-1, 1]) out.push(box(s * bed.half - 0.03, s * bed.half + 0.03, bed.top, bed.top + 0.18, bed.front, bed.back, YELLOW));
  out.push(box(-bed.half, bed.half, bed.top, bed.top + 0.18, bed.back - 0.06, bed.back, YELLOW));
  // Amber beacon on the roof, lamps front and back, a black-and-yellow chevron on the tailgate.
  out.push(solid(new THREE.CylinderGeometry(0.07, 0.08, 0.12, 10).translate(0, top + 0.06, -1.15), 0xf29b18));
  for (const x of [-hw + 0.2, hw - 0.2]) out.push(rbox(x - 0.11, x + 0.11, 0.72, 0.88, -hl - 0.015, -hl + 0.02, 0xf7f3d8, 0.02), box(x - 0.08, x + 0.08, 0.36, 0.44, hl + 0.1, hl + 0.11, 0xb5271f));
  return out;
}

/** One wheel about its hub (axle along X), the hub cap on its outer face. */
function wheel(side: -1 | 1): THREE.BufferGeometry[] {
  return [
    solid(new THREE.CylinderGeometry(BAGGAGE_TYRE, BAGGAGE_TYRE, 0.22, 12).rotateZ(Math.PI / 2), TYRE),
    solid(new THREE.CylinderGeometry(0.15, 0.15, 0.03, 8).rotateZ(Math.PI / 2).translate(side * 0.12, 0, 0), HUB),
  ];
}

/** A suitcase: a box with its handle on top, lying flat, its length along Z. White, to be tinted per instance. */
export function bagGeometry(): THREE.BufferGeometry {
  const { length: l, width: w, height: h } = BAG_SIZE;
  const parts = [
    rbox(-w / 2, w / 2, -h / 2, h / 2, -l / 2, l / 2, 0xffffff, 0.045),
    // The carry handle on top, the zip line round its edge, corner feet and the trolley handle's housing at one end.
    rbox(-0.07, 0.07, h / 2 - 0.005, h / 2 + 0.03, -0.015, 0.015, 0x2a2a2a, 0.01),
    box(-w / 2 - 0.004, w / 2 + 0.004, -0.008, 0.008, -l / 2 + 0.04, l / 2 - 0.04, 0x4a4a4a),
    rbox(-w / 2 + 0.08, w / 2 - 0.08, -h / 2 + 0.05, h / 2 - 0.05, l / 2 - 0.005, l / 2 + 0.02, 0x2a2a2a, 0.01),
  ];
  const g = mergeGeometries(parts, false)!;
  for (const p of parts) p.dispose();
  return g;
}

/** Suitcase colours, picked by bag and truck so loads look mixed: navy, black, red, teal, grey, plum, tan, green. */
export const BAG_COLOURS = [0x1f2f5a, 0x1b1c1e, 0xa3262a, 0x1f7a7a, 0x8a8f94, 0x5a2b52, 0xb08a5a, 0x2f5c34] as const;
export const bagColour = (truck: number, bag: number): number => BAG_COLOURS[(bag * 5 + truck * 3) % BAG_COLOURS.length]!;

const WHEEL_NAMES = ['F', 'R'] as const;

/** The truck as a model (one body mesh and four hub pivots) and its geometries, for whoever owns them to dispose. */
export function baggageTruckModel(material: THREE.Material): { model: THREE.Group; geometries: THREE.BufferGeometry[] } {
  const model = new THREE.Group();
  model.name = 'baggage-truck-model';
  const geometries: THREE.BufferGeometry[] = [];
  const merge = (parts: THREE.BufferGeometry[]): THREE.BufferGeometry => {
    const g = mergeGeometries(parts, false)!;
    for (const p of parts) p.dispose();
    geometries.push(g);
    return g;
  };
  const body = new THREE.Mesh(merge(baggageTruckBody()), material);
  body.name = 'baggage-truck-body';
  model.add(body);
  const wheels = { [-1]: merge(wheel(-1)), [1]: merge(wheel(1)) } as Record<-1 | 1, THREE.BufferGeometry>;
  AXLES.forEach((z, i) => {
    for (const side of [-1, 1] as const) {
      const hub = new THREE.Group();
      hub.name = `Wh_${WHEEL_NAMES[i]}${side < 0 ? 'L' : 'R'}`;
      hub.position.set(side * (BAGGAGE_TRUCK.halfWidth - 0.11), BAGGAGE_TYRE, z);
      hub.add(new THREE.Mesh(wheels[side], material));
      model.add(hub);
    }
  });
  return { model, geometries };
}
